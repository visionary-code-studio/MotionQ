# MotionQ — API Documentation

Both `server.js` (local development) and `main.py` (Embarko single-process production) expose identical API paths.

## Baseline Endpoints

### `GET /api/status`
Returns server capability flags.
- **Response `200`**: `{ "gemini": boolean, "motion": boolean, "ffmpeg": boolean, "analysis": boolean, "model": string }` (extended during upgrade; baseline returned `{ "gemini", "motion" }`).

### `POST /api/motion`
Processes an uploaded raster image into animation geometry via `motionq_processing.py`.
- **Body**:
  ```json
  {
    "mode": "line-art | epicycles",
    "image": "data:image/(png|jpeg|webp);base64,...",
    "drawing_mode": "outline | inline | both",
    "detail": 6,
    "smoothness": 6,
    "outline_count": 80,
    "inline_count": 40,
    "epicycle_count": 64
  }
  ```
- **Response `200` (`line-art`)**: `{ "mode": "line-art", "width", "height", "paths", "outlines", "inlines", "engine" }`
- **Response `200` (`epicycles`)**: `{ "mode": "epicycles", "width", "height", "terms", "engine" }`
- **Errors**: `400` invalid input, `413` >40 MP, `422` no strokes/silhouette found, `503` Python processor unavailable.

### `POST /api/critique`
Legacy single-suggestion Gemini Vision critique (preserved for backward compatibility).
- **Body**: `{ "image": "data:image/...;base64,...", "category": "string", "audience": "string" }`
- **Response `200`**: `{ "score": 0..100, "summary": "string", "suggestion": { "priority", "title", "why", "action" }, "model": "string" }`
- **Errors**: `503` missing `GEMINI_API_KEY`, `502` upstream Gemini error/timeout.

### `POST /api/export/mp4`
Transcodes a recorded WebM stream into H.264/AAC MP4 using FFmpeg (`libx264`, `yuv420p`, `+faststart`).
- **Headers**: `Content-Type: video/webm`
- **Optional Query Parameters (Upgrade)**: `width`, `height`, `fps`, `crf` (16–30)
- **Response `200`**: `video/mp4` binary with `Content-Disposition: attachment; filename="motionq-reel.mp4"`
- **Errors**: `400` empty body, `413` oversize, `422` encoding error, `503` FFmpeg unavailable.

## Upgrade Endpoints (Added by MotionQ Studio Upgrade)

### `POST /api/analyze` (Direct Python CV Pipeline)
Deterministic pixel-level analysis via OpenCV/NumPy/Pillow (no API key required).
- **Body**: `{ "image": "data:image/(png|jpeg|webp);base64,..." }`
- **Response `200`**: Dimensions, aspect ratio, alpha detection, K-means palette (HEX/RGB/coverage), color harmony, luminance/contrast/saturation metrics, visual balance, symmetry, whitespace ratio, edge density, sharpness, clutter estimate, detected horizontal text-like bands, mood classification, and explicit `limitations`.

### `POST /api/brand-extract` (Direct Python CV Pipeline)
Extracts brand palette roles (primary, secondary, accent, background, neutral), contrast-safe text recommendation, mood profile, visual style descriptors, font pairing recommendations, and recommended MotionQ preset IDs.

### `POST /api/doctor`
Runs the 10-category **AI Design Doctor** report combining OpenCV pixel metrics with Gemini Vision when `GEMINI_API_KEY` is configured. Returns `source: "gemini+opencv"` or `source: "opencv"` with transparent limitations.

### `POST /api/director`
Generates 3 distinct, actionable **AI Creative Director** concepts mapped directly to real MotionQ preset IDs and engine parameters. Uses Gemini Vision + OpenCV metrics when `GEMINI_API_KEY` is configured; falls back cleanly to deterministic OpenCV-grounded concept matching when absent (`source: "cv-heuristic"`).

### `POST /api/director/chat`
Interprets natural-language creative instructions and returns validated MotionQ parameter mutations (`presetId`, `duration`, `intensity`, `aspect`, `resolution`, `fps`, `easing`, `strokeColor`, `background`, `effect`, `explanation`). Uses Gemini when configured or deterministic intent parsing otherwise.
