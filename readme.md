<div align="center">

# Easy-Write

**Real-time infinite canvas for handwritten lecture notes with local Hybrid-ONNX OCR, confidence-routed LaTeX math, Quadtree spatial indexing, and IndexedDB persistence.**

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Async-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-FP32%2FINT8-005CED?style=flat-square&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![JavaScript](https://img.shields.io/badge/Canvas_API-Quadtree-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](#architecture)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=flat-square&logo=docker&logoColor=white)](Dockerfile)

[Demo](#demo) • [Features](#features) • [Keyboard Shortcuts](#keyboard-shortcuts) • [Architecture](#architecture) • [Benchmarks](#verified-benchmarks) • [Quick Start](#quick-start) • [API Reference](#api-reference)

</div>

---

## Demo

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

## Features

### 1. Real-Time Handwriting & Math OCR
* **Automatic Handwriting-to-Text:** Toggle **Auto-OCR** and write naturally. A spatial-temporal gap analyzer automatically crops and dispatches your strokes after a 1-second pause—or immediately when you start writing more than 50px away from the current word.
* **Non-Blocking, Race-Safe Queue:** Keep writing while earlier words transcribe in the background. Stroke fingerprinting verifies that strokes weren't erased or undone mid-flight before swapping them with recognized text.
* **Ink-Preserving Toggle:** Your original pen strokes are never permanently lost—double-click any recognized OCR word in **Select** mode (`V`) to switch back and forth between original handwriting and typeset text.
* **Dedicated Math Mode & MathJax SVG:** Toggle **Math Mode** (or simply hold **`M`** while writing) to send handwritten equations to `/recognize-math`. Returned LaTeX is rendered into crisp, self-contained **MathJax SVG** paths (`fontCache: 'none'`) that scale cleanly and persist across page reloads and PDF exports.
* **Context-Aware STEM Correction:** Low-confidence TrOCR predictions (`< 0.40`) automatically route to Gemini with your previously recognized text as lecture context. A built-in technical whitelist (`PID`, `EKF`, `LSTM`, `ONNX`, `ROS`, `CUDA`, `SQL`, etc.) prevents spellcheck from mangling acronyms.

### 2. Infinite Canvas & Drawing Engine
* **Pressure-Sensitive Ink & Smoothing:** Variable-width pen strokes using pointer pressure and quadratic Bezier curve smoothing on a High-DPI (`devicePixelRatio`) canvas.
* **Complete Annotation Toolset:**
  * **Pen & Highlighter** (blend-mode aware: `multiply` in light mode, `screen` in dark mode)
  * **Dual-Mode Eraser:** Quadtree-accelerated **Stroke Eraser** (instant whole-stroke removal) and **Pixel Eraser**
  * **Vector Shapes:** Rectangle, Circle/Ellipse, Diamond, Line, and Arrow
  * **Glowing Laser Pointer:** 60 FPS decaying trail (800ms fade) for live explanations and presentations
  * **Freehand Lasso & Select:** Ray-casting polygon selection to group-drag multiple items, plus 8-handle resizing for images, shapes, text, and OCR blocks
  * **Rich Text & Image Embeds:** Multi-line text boxes with selectable fonts (including cursive/handwriting styles) and drag-and-place image uploads
* **Quadtree Spatial Indexing:** `O(log N + K)` viewport culling and hit-testing keep panning, zooming (10%–500%), and erasing locked at **60 FPS** even with **10,000+ strokes** on a page.
* **Adaptive Themes & Backgrounds:** Cycle between **Ruled** (with margin line), **Dot Grid**, and **Blank** canvases per page, with a Light/Dark theme engine that automatically adapts default ink colors.

### 3. Multi-Page Notebook & Export
* **Multi-Page Sidebar:** Create unlimited pages, double-click titles to rename inline, and preserve each page's individual background mode and camera pan/zoom state.
* **Command-Based Undo/Redo:** Per-page command stacks cleanly undo and redo strokes, erasures, moves, resizes, and OCR conversions.
* **IndexedDB Auto-Save:** Debounced asynchronous storage handles large notebooks and embedded images without hitting the 5 MB `localStorage` limit, with automatic migration for legacy notes.
* **Multi-Page Searchable PDF Export:** Exports every page in the notebook via offscreen canvases (auto-fitted to each page's exact content bounds) with an aligned invisible text and LaTeX layer so `Ctrl + F` search works directly on handwritten notes and equations.
* **Read-Only Lock Mode:** Locks the canvas against accidental edits while keeping **Hand (Pan)** and **Laser Pointer** active for reviewing or presenting notes.

### 4. Production-Hardened Backend
* **Same-Origin Serving & Strict CORS:** FastAPI serves both the OCR API and static frontend from `http://127.0.0.1:5000`, restricting CORS to explicitly configured origins.
* **Abuse Protection & Reliability:** Sliding-window per-IP rate limiting (`30 req/min`), Pydantic payload size caps (`2,000,000` chars max), SHA-256 512-entry LRU caching, sanitized browser error messages, and graceful fallback to local TrOCR if Gemini is unavailable.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `P` / `E` / `T` | Switch to **Pen** / **Eraser** / **Text** |
| `V` / `H` | Switch to **Select** / **Hand (Pan)** |
| `R` / `O` / `L` | Draw **Rectangle** / **Circle** / **Line** |
| Hold `M` | Temporarily enable **Math Mode** while writing |
| Hold `Space` + Drag | Temporarily pan the canvas |
| `Ctrl + Scroll` | Zoom in / out around cursor |
| `Ctrl + Z` / `Ctrl + Y` | **Undo** / **Redo** *(also `Ctrl + Shift + Z`)* |
| `Delete` / `Backspace` | Delete selected object or lasso group |
| Double-click OCR text *(Select mode)* | Toggle between **original ink** and **typeset text** |
| Double-click page name *(Sidebar)* | Rename page inline |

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