# MotionQ — Architecture

## High-Level System Architecture

MotionQ uses a lightweight, zero-bundler architecture with dual backend parity for local development and Embarko cloud hosting.

```text
Browser (Vanilla ES Modules + HTML5 Canvas + Web Audio + MediaRecorder)
   │
   ├── Static Assets: index.html, app.css, app.js, public/assets/brand/*
   │
   ├── Local Dev Mode: server.js (Node.js 22 HTTP server on :4173)
   │       ├── Spawns uvicorn motionq_processing:app on 127.0.0.1:8765
   │       ├── /api/motion  ──────────► FastAPI motionq_processing.py
   │       ├── /api/critique ─────────► Google Gemini REST API
   │       ├── /api/export/mp4 ───────► Local FFmpeg CLI (libx264 + aac)
   │       └── /api/status  ──────────► Runtime health check
   │
   └── Production / Embarko Mode: main.py (Single-process FastAPI)
           ├── Serves static files & /assets
           ├── /api/motion  ──────────► Direct Python call into motionq_processing.py
           ├── /api/critique ─────────► Google Gemini REST API (urllib)
           ├── /api/export/mp4 ───────► Server FFmpeg CLI
           └── /api/status  ──────────► Runtime health check
```

## Baseline File Inventory

| File | Role |
|---|---|
| `index.html` | SPA shell, Google Fonts, hidden file inputs (`#file-input`, `#background-input`, `#audio-input`) |
| `app.css` | Design tokens, light/dark themes, responsive layout, pill navigation, hero & workspace styles |
| `app.js` | Client-side History API router, views, canvas animation loop, Web Audio synth, export, Gemini UI |
| `server.js` | Local Node.js dev server + Python processor launcher + API proxy + FFmpeg MP4 transcoding |
| `main.py` | Embarko single-process FastAPI production entry point |
| `motionq_processing.py` | FastAPI image processor (OpenCV pencil sketch + Canny + adaptive threshold; NumPy FFT epicycles) |
| `package.json` | Dev and syntax-check build scripts (`node --check`) |
| `requirements.txt` | Python dependencies |
| `embarko.json` | Embarko deployment configuration |
| `.env.example` | Environment variable template (`GEMINI_API_KEY`, `GEMINI_MODEL`) |
| `public/assets/brand/` | Brand logo and mascot PNG assets |

## Animation Pipeline (Baseline)

1. User uploads PNG/JPG/WebP/SVG (`<= 20 MB`, SVG sanitized against active script content).
2. `POST /api/motion` sends base64 data URL and extraction settings to Python.
3. **Line-Art Mode**: OpenCV `pencilSketch` → `bilateralFilter` → Canny outlines + adaptive Gaussian threshold inlines → `findContours` + `approxPolyDP` → arc-length resampled normalized `[0..1]` pen paths.
4. **Epicycles Mode**: Alpha mask or Otsu binary threshold → largest external contour → 512-point resample → complex signal → `np.fft.fft` → top-N Fourier frequency terms.
5. Browser `<canvas>` renders frames via `requestAnimationFrame` with optional Web Audio oscillator pitch tracking.
6. Export records `<canvas>.captureStream(fps)` via `MediaRecorder` (`video/webm`), optionally transcoding to H.264/AAC MP4 via FFmpeg.

## Upgrade Architecture Principles

- Preserve the zero-bundler ES-module frontend so both `server.js` and `main.py` remain directly deployable.
- Keep `server.js` and `main.py` strictly synchronized across all API endpoints.
- Add modular ES files under `js/` for each studio capability rather than bloating `app.js`.
- Extend `motionq_processing.py` with deterministic OpenCV/NumPy image analysis (`/analyze`, `/brand-extract`) so real pixel-level intelligence works locally and enhances Gemini prompts when `GEMINI_API_KEY` is configured.
- Upgrade client storage to **IndexedDB** with automatic migration from `localStorage['motionq.projects.v1']`.
