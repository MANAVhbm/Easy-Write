import base64
import io
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

import server

client = TestClient(server.app)


def _make_blank_data_url() -> str:
    img = Image.new("RGB", (120, 60), color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return f"data:image/png;base64,{b64}"


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "engine" in body


def test_metrics_endpoint():
    res = client.get("/metrics")
    assert res.status_code == 200
    body = res.json()
    for key in ("text_requests", "math_requests", "cache_hits", "avg_latency_ms"):
        assert key in body


def test_recognize_text_and_lru_cache():
    payload = {"image": _make_blank_data_url()}
    with patch.object(server, "run_trocr_with_confidence", return_value=("PID controller", 0.94)):
        first = client.post("/recognize-text", json=payload)
        assert first.status_code == 200
        data1 = first.json()
        assert data1["text"] == "PID controller"
        assert data1["cached"] is False
        assert data1["routed_to_llm"] is False

        second = client.post("/recognize-text", json=payload)
        assert second.status_code == 200
        data2 = second.json()
        assert data2["cached"] is True
        assert data2["text"] == "PID controller"


def test_recognize_text_invalid_payload():
    res = client.post("/recognize-text", json={"image": "not-valid-base64!!!"})
    assert res.status_code == 400