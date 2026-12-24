<div align="center">

# Easy-Write

**Real-time infinite canvas for handwritten lecture notes with local Hybrid-ONNX OCR, confidence-routed LaTeX math, Quadtree spatial indexing, and IndexedDB persistence.**

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Async-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-FP32%2FINT8-005CED?style=flat-square&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![JavaScript](https://img.shields.io/badge/Canvas_API-Quadtree-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](#architecture)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=flat-square&logo=docker&logoColor=white)](Dockerfile)

[Features](#-features) • [Architecture](#-architecture) • [Benchmarks](#-verified-benchmarks) • [Quick Start](#-quick-start) • [API Reference](#-api-reference)

</div>

---

<!-- Replace the placeholder below with a real screenshot or GIF of Easy-Write -->
<!-- <p align="center"><img src="assets/demo.gif" alt="Easy-Write Live Demo" width="90%" /></p> -->

<table>
  <tr>
    <td align="center" width="25%">
      <h3>523.5 ms</h3>
      <sub>Avg CPU OCR Latency<br/>(<b>1.85×</b> faster than PyTorch)</sub>
    </td>
    <td align="center" width="25%">
      <h3>0%</h3>
      <sub>LLM Fallbacks on Clean Ink<br/>(down from ~70% full INT8)</sub>
    </td>
    <td align="center" width="25%">
      <h3>0.14 ms</h3>
      <sub>Frame Time @ 10k Strokes<br/>(<b>60 FPS</b> via Quadtree)</sub>
    </td>
    <td align="center" width="25%">
      <h3>Uncapped</h3>
      <sub>Async IndexedDB Storage<br/>(replaces 5 MB localStorage)</sub>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend — HTML5 Canvas"]
        A["Infinite Canvas<br/>Pressure Ink + Shapes"] --> B["Quadtree Spatial Index<br/>O(log N + K) Culling & Erase"]
        A --> C["Debounced IndexedDB<br/>Multi-Page + Images"]
        A --> D["Non-Blocking Stroke Claim<br/>Base64 PNG + Prior Context"]
    end

    subgraph Server["Backend — Async FastAPI"]
        E["SHA-256 LRU Cache<br/>512 Entries"]
        F["Hybrid ONNX TrOCR<br/>FP32 ViT Encoder + INT8 Decoder"]
        G{"Token Confidence<br/>≥ Threshold?"}
        H["Whitelisted Spellcheck<br/>STEM Acronyms Protected"]
        I["Gemini Flash-Lite<br/>Fallback Text & Math LaTeX"]
    end

    D -->|"POST /recognize-text"| E
    D -->|"POST /recognize-math"| I
    E -->|"Cache Hit"| A
    E -->|"Cache Miss"| F
    F --> G
    G -->|"Yes (Local)"| H --> A
    G -->|"No (Low Conf)"| I -->|"KaTeX SVG / Text"| A
```

### Why Hybrid Quantization (FP32 Encoder + INT8 Decoder)?
Dynamic INT8 quantization across the full TrOCR model degraded ViT visual features on handwritten ink, pushing the Gemini fallback rate to **~70%**. Keeping the ViT encoder in **FP32** while quantizing only the autoregressive decoder to **INT8** preserved local accuracy (**0% fallback** on clean handwriting) while retaining a **1.85× CPU speedup**.

---

## Verified Benchmarks

| Subsystem | Baseline | Optimized | Result |
| :--- | :--- | :--- | :--- |
| **CPU OCR Inference (TrOCR)** | `969.9 ms` (PyTorch FP32) | **`523.5 ms`** (Hybrid ONNX) | **-46% latency (1.85× faster)** |
| **LLM Fallback Rate** | `~70%` (Full-model INT8) | **`0%`** on clean handwriting | Preserved ViT encoder in FP32 |
| **Canvas Render (10,000 strokes)** | `O(N)` full-history redraw | **`0.14 ms/frame` (~60 FPS)** | Quadtree `O(log N + K)` culling |
| **Client Persistence** | Sync `localStorage` (~5 MB cap) | **Async debounced IndexedDB** | Uncapped multi-page + image notes |

---

## Features

<table>
  <tr>
    <td valign="top" width="50%">
      <h4>AI & Recognition</h4>
      <ul>
        <li><b>Local-First Auto-OCR</b> with spatial-temporal gap detection and non-blocking stroke claiming</li>
        <li><b>Dedicated Math Mode</b> (toggle or hold <code>M</code>) converting equations to KaTeX-rendered SVGs</li>
        <li><b>STEM Acronym Protection</b> preventing autocorrect from mangling terms like <code>PID</code>, <code>EKF</code>, <code>ONNX</code>, or <code>ROS</code></li>
        <li><b>Searchable PDF Export</b> embedding an invisible text layer over canvas ink via jsPDF</li>
      </ul>
    </td>
    <td valign="top" width="50%">
      <h4>Canvas & Workflow</h4>
      <ul>
        <li><b>Infinite Canvas</b> with smooth pan/zoom, High-DPI scaling, and ruled/grid/blank backgrounds</li>
        <li><b>Full Toolset:</b> pressure-sensitive pen, highlighter, stroke & pixel erasers, glowing laser pointer, lasso select, vector shapes, text, and images</li>
        <li><b>Multi-Page Sidebar</b> with inline renaming, dark/light themes, undo/redo, and read-only lock mode</li>
        <li><b>Auto-Migration</b> seamlessly moving legacy <code>localStorage</code> notes into IndexedDB</li>
      </ul>
    </td>
  </tr>
</table>

---

## Quick Start

### 1. Backend Setup
```bash
git clone [https://github.com/](https://github.com/)<your-username>/handwriting-text.git
cd handwriting-text

python -m venv venv
# Windows
.\venv\Scripts\activate
# macOS / Linux
source venv/bin/activate

pip install -r requirements.txt
```

Create a `.env` file in the root directory *(optional for local text OCR; required for Math OCR and low-confidence fallback)*:
```env
GEMINI_API_KEY=your_api_key_here
```

Export and quantize TrOCR into the hybrid FP32/INT8 ONNX bundle, then start FastAPI:
```bash
python export_onnx.py
python server.py
```

### 2. Frontend
Open `index.html` in your browser (or launch via VS Code Live Server).

### 3. Docker & Tests
```bash
# Run API test suite without loading the full model
SKIP_MODEL_LOAD=1 python -m pytest -v

# Build and run container
docker build -t easy-write .
docker run -p 5000:5000 --env-file .env easy-write
```

---

## API Reference

<details>
<summary><b>Click to expand endpoints</b></summary>

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns service status, active inference engine (`onnx-int8` / `pytorch-fp32`), and Gemini availability |
| `GET` | `/metrics` | Returns request counts, cache hits, average latency (`ms`), and LLM fallback rate (`%`) |
| `POST` | `/recognize-text` | Accepts `{ "image": "<data_url>", "context": "<optional>" }`; runs local ONNX TrOCR with confidence-gated Gemini fallback |
| `POST` | `/recognize-math` | Accepts `{ "image": "<data_url>" }`; returns raw LaTeX via Gemini |

</details>

<details>
<summary><b>Project structure</b></summary>

```text
handwriting-text/
├── .github/workflows/ci.yml   # Automated pytest CI on push/PR
├── js/
│   ├── quadtree.js            # O(log N + K) spatial index for culling & erasing
│   └── storage.js             # Async debounced IndexedDB persistence layer
├── tests/
│   └── test_api.py            # FastAPI endpoint & LRU cache unit tests
├── Dockerfile                 # Production container image
├── export_onnx.py             # Hybrid FP32 encoder + INT8 decoder ONNX exporter
├── index.html                 # Notebook UI shell
├── main.js                    # Canvas engine, tools, OCR queue, PDF export
├── requirements.txt           # Python dependencies
├── server.py                  # Async FastAPI OCR & routing backend
└── styles.css                 # Light/dark theme & layout styles
```

</details>