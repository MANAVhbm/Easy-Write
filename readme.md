<div align="center">

# Easy-Write

**Real-time infinite canvas for handwritten lecture notes with local Hybrid-ONNX OCR, confidence-routed LaTeX math, Quadtree spatial indexing, and IndexedDB persistence.**

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Async-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-FP32%2FINT8-005CED?style=flat-square&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![JavaScript](https://img.shields.io/badge/Canvas_API-Quadtree-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](#architecture)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=flat-square&logo=docker&logoColor=white)](Dockerfile)

[Features](#features) • [Architecture](#architecture) • [Benchmarks](#verified-benchmarks) • [Quick Start](#quick-start) • [API Reference](#api-reference)

</div>

---

<!-- Drag-and-drop your .mp4 directly into GitHub's README editor, or uncomment below for a local GIF -->
<!-- <p align="center"><img src="docs/demo.gif" alt="Easy-Write Live Demo" width="90%" /></p> -->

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
        A --> C["Debounced IndexedDB<br/>Multi-Page + Command Undo/Redo"]
        A --> D["Non-Blocking OCR Queue<br/>Stroke Fingerprint + Prior Context"]
    end

    subgraph Server["Backend — Secured Async FastAPI"]
        R["Rate Limit + Payload Cap<br/>30 req/min · Same-Origin CORS"]
        E["SHA-256 LRU Cache<br/>512 Entries"]
        F["Hybrid ONNX TrOCR<br/>FP32 ViT Encoder + INT8 Decoder"]
        G{"Token Confidence<br/>≥ Threshold?"}
        H["Whitelisted Spellcheck<br/>STEM Acronyms Protected"]
        I["Gemini Flash-Lite<br/>Fallback Text & Math LaTeX"]
    end

    D -->|"POST /recognize-text"| R --> E
    D -->|"POST /recognize-math"| R --> I
    E -->|"Cache Hit"| A
    E -->|"Cache Miss"| F
    F --> G
    G -->|"Yes (Local)"| H --> A
    G -->|"No (Low Conf)"| I -->|"MathJax SVG / Text"| A