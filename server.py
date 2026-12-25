from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import logging
import math
import os
import re
import time
from collections import OrderedDict, defaultdict, deque
from pathlib import Path

import torch
from autocorrect import Speller
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from optimum.onnxruntime import ORTModelForVision2Seq
from PIL import Image
from pydantic import BaseModel, Field
from transformers import TrOCRProcessor, VisionEncoderDecoderModel

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("easywrite")

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "5000"))
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "ALLOWED_ORIGINS",
        f"http://127.0.0.1:{PORT},http://localhost:{PORT}",
    ).split(",")
    if o.strip()
]

MODEL_ID = "microsoft/trocr-base-handwritten"
ONNX_INT8_DIR = Path("models/trocr_onnx_int8")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
CONFIDENCE_THRESHOLD = float(os.environ.get("OCR_CONFIDENCE_THRESHOLD", "0.40"))
CACHE_MAX_SIZE = 512

RATE_LIMIT_MAX = int(os.environ.get("RATE_LIMIT_MAX", "30"))
RATE_LIMIT_WINDOW_SEC = int(os.environ.get("RATE_LIMIT_WINDOW_SEC", "60"))
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)

app = FastAPI(title="Easy-Write OCR Engine", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class ImageRequest(BaseModel):
    image: str = Field(..., max_length=2_000_000)
    context: str | None = Field(default=None, max_length=200)


def rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _rate_buckets[client_ip]
    cutoff = now - RATE_LIMIT_WINDOW_SEC

    while bucket and bucket[0] < cutoff:
        bucket.popleft()

    if len(bucket) >= RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please wait a moment and try again.",
        )
    bucket.append(now)


class LRUCache:
    def __init__(self, max_size: int = 512):
        self.max_size = max_size
        self._store: OrderedDict[str, dict] = OrderedDict()

    def get(self, key: str) -> dict | None:
        if key not in self._store:
            return None
        self._store.move_to_end(key)
        return self._store[key]

    def set(self, key: str, value: dict) -> None:
        self._store[key] = value
        self._store.move_to_end(key)
        if len(self._store) > self.max_size:
            self._store.popitem(last=False)


cache = LRUCache(max_size=CACHE_MAX_SIZE)
metrics = {
    "text_requests": 0,
    "math_requests": 0,
    "cache_hits": 0,
    "llm_fallbacks": 0,
    "total_latency_ms": 0.0,
}

api_key = os.environ.get("GEMINI_API_KEY")
gemini_client = genai.Client(api_key=api_key) if api_key else None

MATH_CONFIG = types.GenerateContentConfig(
    system_instruction=(
        "You are an expert math OCR engine. Return ONLY the exact raw LaTeX string "
        "for the handwritten mathematics in the image. Never output markdown fences "
        "(like ```latex) or explanations."
    ),
)

TEXT_FALLBACK_CONFIG = types.GenerateContentConfig(
    system_instruction=(
        "You are a technical handwriting OCR corrector for STEM lecture notes. "
        "Given an image of handwritten text and a noisy OCR guess, return ONLY the "
        "exact corrected text. Preserve technical terms, variable names, and acronyms. "
        "No quotes, no explanations."
    ),
)


def load_ocr_engine():
    if os.environ.get("SKIP_MODEL_LOAD") == "1":
        return None, None, "mock"
    has_onnx_files = (
        (ONNX_INT8_DIR / "encoder_model.onnx").exists()
        and (ONNX_INT8_DIR / "decoder_model.onnx").exists()
        and (ONNX_INT8_DIR / "decoder_with_past_model.onnx").exists()
    )
    if has_onnx_files:
        logger.info("Loading quantized ONNX TrOCR from %s...", ONNX_INT8_DIR)
        proc = TrOCRProcessor.from_pretrained(ONNX_INT8_DIR)
        ort_mod = ORTModelForVision2Seq.from_pretrained(
            ONNX_INT8_DIR,
            encoder_file_name="encoder_model.onnx",
            decoder_file_name="decoder_model.onnx",
            decoder_with_past_file_name="decoder_with_past_model.onnx",
            use_cache=True,
        )
        return proc, ort_mod, "onnx-int8"

    logger.info("ONNX INT8 files not found; falling back to PyTorch FP32 (%s)...", MODEL_ID)
    proc = TrOCRProcessor.from_pretrained(MODEL_ID)
    pt_mod = VisionEncoderDecoderModel.from_pretrained(MODEL_ID).eval()
    return proc, pt_mod, "pytorch-fp32"


processor, ocr_model, BACKEND_ENGINE = load_ocr_engine()
spell = Speller(lang="en")
TECHNICAL_WHITELIST = {
    "API", "SQL", "HTTP", "TCP", "UDP", "CPU", "GPU", "LSTM", "CNN", "RNN",
    "EKF", "PID", "UAV", "ROS", "OCR", "LLM", "PDF", "ONNX", "JSON", "CUDA",
}


def decode_image(data_url: str) -> tuple[Image.Image, str]:
    encoded = data_url.split(",", 1)[1] if "," in data_url else data_url
    image_bytes = base64.b64decode(encoded)
    digest = hashlib.sha256(image_bytes).hexdigest()
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    return image, digest


def postprocess_text(text: str) -> str:
    corrected = []
    for word in text.split():
        clean = re.sub(r"[^\w]", "", word)
        if (clean.isupper() and len(clean) > 1) or clean.upper() in TECHNICAL_WHITELIST:
            corrected.append(word)
        else:
            corrected.append(spell(word))
    return " ".join(corrected)


def run_trocr_with_confidence(image: Image.Image) -> tuple[str, float]:
    pixel_values = processor(images=image, return_tensors="pt").pixel_values
    with torch.no_grad():
        try:
            outputs = ocr_model.generate(
                pixel_values,
                max_new_tokens=32,
                return_dict_in_generate=True,
                output_scores=True,
            )
            sequences = outputs.sequences
            scores = getattr(outputs, "scores", None)
        except Exception as e:
            logger.warning("output_scores unsupported on %s: %s", BACKEND_ENGINE, e)
            sequences = ocr_model.generate(pixel_values, max_new_tokens=32)
            scores = None

    raw_text = processor.batch_decode(sequences, skip_special_tokens=True)[0].strip()

    if scores:
        log_probs = []
        for step_logits in scores:
            prob = torch.softmax(step_logits[0], dim=-1).max().item()
            log_probs.append(math.log(max(prob, 1e-9)))
        confidence = math.exp(sum(log_probs) / len(log_probs))
    else:
        confidence = 1.0

    logger.info("[TrOCR] raw='%s' | conf=%.4f | has_scores=%s", raw_text, confidence, bool(scores))
    return raw_text, round(confidence, 4)


def run_gemini_text_fallback(image: Image.Image, raw_guess: str, context: str | None) -> str:
    prompt = f"Noisy OCR guess: '{raw_guess}'."
    if context:
        prompt += f" Surrounding lecture context: '{context}'."
    response = gemini_client.models.generate_content(
        model=GEMINI_MODEL,
        contents=[image, prompt],
        config=TEXT_FALLBACK_CONFIG,
    )
    return (response.text or "").strip()


def run_gemini_math(image: Image.Image) -> str:
    response = gemini_client.models.generate_content(
        model=GEMINI_MODEL,
        contents=image,
        config=MATH_CONFIG,
    )
    return (response.text or "").strip()


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "engine": BACKEND_ENGINE,
        "gemini_enabled": gemini_client is not None,
    }


@app.get("/metrics")
async def get_metrics():
    total = metrics["text_requests"] + metrics["math_requests"]
    avg_ms = round(metrics["total_latency_ms"] / total, 1) if total else 0.0
    fallback_rate = (
        round(metrics["llm_fallbacks"] / metrics["text_requests"] * 100, 1)
        if metrics["text_requests"]
        else 0.0
    )
    return {
        **metrics,
        "engine": BACKEND_ENGINE,
        "avg_latency_ms": avg_ms,
        "llm_fallback_rate_pct": fallback_rate,
    }


@app.post("/recognize-text", dependencies=[Depends(rate_limit)])
async def recognize_text(req: ImageRequest):
    t0 = time.perf_counter()
    metrics["text_requests"] += 1

    try:
        image, digest = decode_image(req.image)
    except Exception:
        logger.warning("Rejected invalid image payload on /recognize-text", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image payload.")

    cache_key = f"text:{digest}"
    cached = cache.get(cache_key)
    if cached:
        metrics["cache_hits"] += 1
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {**cached, "cached": True, "latency_ms": latency_ms}

    try:
        raw_text, confidence = await asyncio.to_thread(run_trocr_with_confidence, image)
        final_text = postprocess_text(raw_text)
        routed_to_llm = False

        if confidence < CONFIDENCE_THRESHOLD and gemini_client is not None:
            try:
                llm_text = await asyncio.to_thread(
                    run_gemini_text_fallback, image, raw_text, req.context
                )
                if llm_text:
                    final_text = llm_text
                    routed_to_llm = True
                    metrics["llm_fallbacks"] += 1
            except Exception:
                logger.exception("Gemini text fallback failed; returning local TrOCR result.")

        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        metrics["total_latency_ms"] += latency_ms

        result = {
            "raw_text": raw_text,
            "text": final_text,
            "confidence": confidence,
            "routed_to_llm": routed_to_llm,
            "engine": BACKEND_ENGINE,
        }
        cache.set(cache_key, result)
        return {**result, "cached": False, "latency_ms": latency_ms}
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in /recognize-text")
        raise HTTPException(status_code=500, detail="Text recognition failed. Please try again.")


@app.post("/recognize-math", dependencies=[Depends(rate_limit)])
async def recognize_math(req: ImageRequest):
    if gemini_client is None:
        raise HTTPException(status_code=503, detail="Math recognition service is unavailable.")

    t0 = time.perf_counter()
    metrics["math_requests"] += 1

    try:
        image, digest = decode_image(req.image)
    except Exception:
        logger.warning("Rejected invalid image payload on /recognize-math", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image payload.")

    cache_key = f"math:{digest}"
    cached = cache.get(cache_key)
    if cached:
        metrics["cache_hits"] += 1
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {**cached, "cached": True, "latency_ms": latency_ms}

    try:
        latex = await asyncio.to_thread(run_gemini_math, image)
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        metrics["total_latency_ms"] += latency_ms

        result = {"text": latex, "routed_to_llm": True}
        cache.set(cache_key, result)
        return {**result, "cached": False, "latency_ms": latency_ms}
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in /recognize-math")
        raise HTTPException(status_code=500, detail="Math recognition failed. Please try again.")


# --- SERVE FRONTEND FROM SAME ORIGIN ---
if Path("js").is_dir():
    app.mount("/js", StaticFiles(directory="js"), name="js")


@app.get("/")
async def serve_index():
    return FileResponse("index.html")


@app.get("/styles.css")
async def serve_css():
    return FileResponse("styles.css")


@app.get("/main.js")
async def serve_js():
    return FileResponse("main.js")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host=HOST, port=PORT)