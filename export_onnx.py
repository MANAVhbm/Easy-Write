import shutil
import time
from pathlib import Path

import torch
from PIL import Image
from transformers import TrOCRProcessor, VisionEncoderDecoderModel
from optimum.onnxruntime import ORTModelForVision2Seq, ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig

MODEL_ID = "microsoft/trocr-base-handwritten"
FP32_DIR = Path("models/trocr_onnx_fp32")
INT8_DIR = Path("models/trocr_onnx_int8")


def export_and_quantize():
    print(f"1/3 Exporting {MODEL_ID} to ONNX (FP32)...")
    processor = TrOCRProcessor.from_pretrained(MODEL_ID)
    ort_model = ORTModelForVision2Seq.from_pretrained(MODEL_ID, export=True)
    ort_model.save_pretrained(FP32_DIR)
    processor.save_pretrained(FP32_DIR)

    print("2/3 Quantizing encoder & decoder to INT8 (dynamic AVX2)...")
    INT8_DIR.mkdir(parents=True, exist_ok=True)
    qconfig = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)

    for onnx_file in FP32_DIR.glob("*.onnx"):
        if "encoder" in onnx_file.name:
            print(f"   Keeping {onnx_file.name} in FP32 for visual accuracy...")
            shutil.copy2(onnx_file, INT8_DIR / onnx_file.name)
        else:
            print(f"   Quantizing {onnx_file.name} to INT8...")
            quantizer = ORTQuantizer.from_pretrained(FP32_DIR, file_name=onnx_file.name)
            quantizer.quantize(save_dir=INT8_DIR, quantization_config=qconfig)
    for q_file in INT8_DIR.glob("*_quantized.onnx"):
        target = INT8_DIR / q_file.name.replace("_quantized.onnx", ".onnx")
        shutil.move(str(q_file), str(target))

    processor.save_pretrained(INT8_DIR)
    print(f"Saved quantized INT8 model to {INT8_DIR}")


def benchmark():
    print("\n3/3 Benchmarking CPU inference (PyTorch FP32 vs ONNX INT8)...")
    processor = TrOCRProcessor.from_pretrained(INT8_DIR)
    dummy_img = Image.new("RGB", (384, 128), color="white")
    pixel_values = processor(images=dummy_img, return_tensors="pt").pixel_values

    pt_model = VisionEncoderDecoderModel.from_pretrained(MODEL_ID).eval()
    ort_model = ORTModelForVision2Seq.from_pretrained(INT8_DIR)

    with torch.no_grad():
        pt_model.generate(pixel_values, max_new_tokens=16)
    ort_model.generate(pixel_values, max_new_tokens=16)

    runs = 5
    t0 = time.perf_counter()
    with torch.no_grad():
        for _ in range(runs):
            pt_model.generate(pixel_values, max_new_tokens=16)
    pt_ms = (time.perf_counter() - t0) / runs * 1000

    t0 = time.perf_counter()
    for _ in range(runs):
        ort_model.generate(pixel_values, max_new_tokens=16)
    ort_ms = (time.perf_counter() - t0) / runs * 1000

    speedup = pt_ms / ort_ms if ort_ms > 0 else 0
    print(f"PyTorch FP32 avg: {pt_ms:.1f} ms")
    print(f"ONNX INT8    avg: {ort_ms:.1f} ms ({speedup:.2f}x faster)")


if __name__ == "__main__":
    export_and_quantize()
    benchmark()
