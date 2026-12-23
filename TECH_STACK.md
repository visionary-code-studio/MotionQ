# MotionQ — Tech Stack

Verified directly from the repository and local environment.

## Frontend

| Technology | Usage |
|---|---|
| HTML5 / CSS3 | Semantic SPA shell, CSS custom properties, Grid/Flexbox, dark/light theming |
| Vanilla JavaScript (ES Modules) | Zero-dependency client-side router, UI rendering, state management |
| HTML5 Canvas 2D API | Real-time motion preview, line-art & epicycle rendering, keyframe FX, export rendering |
| Web Audio API | Mathematical sonification (periodic wave oscillator + pitch tracking + uploaded audio) |
| MediaRecorder API | Client-side WebM video recording from `canvas.captureStream()` |
| History API | Clean SPA routes (`/`, `/studio`, `/design-critic`, `/projects`, etc.) |
| Web Storage / IndexedDB | Theme preference (`localStorage`) and upgraded project/brand-kit storage (`IndexedDB`) |
| Google Fonts | `DM Sans`, `Space Grotesk`, `DM Mono` |

## Local Development Server

| Technology | Version / Notes |
|---|---|
| Node.js | 22+ required (verified local: `v22.19.0`), zero npm dependencies |
| Built-in Node APIs | `node:http`, `node:fs/promises`, `node:child_process`, `node:path`, `node:os`, native `fetch` |

## Backend & Image Processing (Python)

| Package | Requirement | Verified Local | Purpose |
|---|---|---|---|
| Python | 3.10+ | `3.13.7` | Runtime for `main.py` and `motionq_processing.py` |
| `fastapi` | `>=0.115` | `0.128.0` | HTTP API framework and static serving (`main.py`) |
| `uvicorn[standard]` | `>=0.34` | `0.40.0` | ASGI server |
| `numpy` | `>=2.0` | `2.2.6` | FFT epicycles, numerical image analysis |
| `opencv-python-headless` | `>=4.10` | `4.12.0.88` (full `opencv-python` locally) | Contours, Canny edges, pencil sketch, K-means palette, sharpness |
| `pillow` | `>=11` | `12.0.0` | Image utilities |
| `pydantic` | transitive | `2.12.5` | Request validation |

## Media & AI Integrations

| Tool / Service | Requirement | Notes |
|---|---|---|
| FFmpeg | Optional CLI (`FFMPEG_PATH` or `PATH`) | Verified installed locally; transcodes WebM to H.264/AAC MP4 |
| Google Gemini API | Optional (`GEMINI_API_KEY`) | Default model: `gemini-3.5-flash-lite` (via `GEMINI_MODEL`). Server-side only |

## Hosting

- **Embarko** (`embarko.json`, `appId: cmxt0df3u0669xxug6njo7ovd`) running `main.py` as a single-process FastAPI server.
