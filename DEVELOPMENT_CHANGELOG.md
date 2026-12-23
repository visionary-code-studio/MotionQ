# MotionQ — Development Changelog

## v0.2.0 — AI-Powered Creative Studio Upgrade

Upgraded the existing MotionQ repository (`87e64a0`) without rebuilding from scratch, preserving the zero-bundler ES-module frontend, dual backend parity (`server.js` + `main.py`), OpenCV/NumPy image processing (`motionq_processing.py`), Embarko deployment config, and all supplied MotionQ brand assets (`motionq-logo.png`, `motionq-mascot.png`).

### Summary of Implemented Features

1. **Phase 0 — Codebase Audit & Documentation**
   - Created `PROJECT_OVERVIEW.md`, `ARCHITECTURE.md`, `TECH_STACK.md`, `FEATURES.md`, `DATABASE_SCHEMA.md`, `API_DOCUMENTATION.md`, and `DEVELOPMENT_ROADMAP.md` grounded strictly in the actual repository.
2. **Phase 1 — Motion Preset Library (`/presets` + Studio drawer)**
   - Built scalable declarative preset system in `js/presets.js` with all **20 presets** across 4 categories (Cinematic, Futuristic, Creative, Minimal).
   - Every preset drives real keyframes, easing curves, duration, intensity, glow, vignette, particle, and FX parameters in `js/engine.js` while preserving original uploaded artwork.
   - Supports favourites persisted in IndexedDB, reset, switching, and animated previews.
3. **Phase 2 — AI Design Doctor (`/design-critic` & `/doctor`)**
   - Added real deterministic OpenCV/NumPy pixel analysis (`POST /analyze` → `/api/analyze`) measuring palette harmony, contrast ratio (WCAG-style), sharpness, edge density, symmetry, center-of-mass balance, whitespace/margin breathing, significant regions, and horizontal text-like bands.
   - Added `POST /api/doctor` combining OpenCV measurements with optional Gemini Vision critique (`GEMINI_API_KEY`).
   - Displays 0–100 score ring, all 10 category scores, strengths, weaknesses, actionable recommendations, clickable colour combinations, typography recommendations, suggested motion presets, and non-destructive Apply / Improve My Design actions.
4. **Phase 3 — Before & After Studio (`/compare` + Studio tab)**
   - Original static artwork (with natural dimensions) vs live animated canvas preview.
   - Modes: Side-by-Side, Split-Screen, and Interactive Draggable Before/After Slider (pointer + keyboard accessible).
   - Play/Pause, Replay, Reset slider, Fullscreen, and Download navigation.
5. **Phase 4 — Smart Timeline & Keyframe Editor (Studio)**
   - Interactive time ruler, zoom (`1×–4×`), draggable playhead scrubbing, frame stepping (`-1f`/`+1f`), multi-track lanes (Transform, Artwork/Paths/Epicycles, FX/Glow, Audio).
   - Draggable diamond keyframes with Add, Delete, Duplicate, and numeric Inspector editing (`time`, `x`, `y`, `scale`, `rotation`, `opacity`, `easing`).
   - 7 easing functions (`linear`, `easeIn`, `easeOut`, `easeInOut`, `cubic`, `bounce`, `elastic`) + Undo/Redo history stack (40 snapshots).
6. **Phase 5 — AI Brand Kit (`/brand-kits`)**
   - Real OpenCV K-means palette extraction (`POST /brand-extract` → `/api/brand-extract`) returning Primary, Secondary, Accent, Background, and Neutral HEX colours, mood, visual style, style-matched font pairings (transparently noting exact font names cannot be identified from pixels), and recommended motion presets.
   - Multi-kit IndexedDB management: Create, Edit HEX swatches, Copy HEX, Replace logo, Rename, Delete, and one-click Apply to Studio.
7. **Phase 6 — Social Media Export Presets (Studio Export tab)**
   - All 7 platform presets: Instagram Reels, Instagram Stories, YouTube Shorts (9:16), YouTube Video, LinkedIn Video (16:9), Instagram Post, LinkedIn Post (1:1).
   - Configurable Resolution (`720p`, `1080p`, `4K`), FPS (`24`, `30`, `60`), Duration, Format (`MP4` via FFmpeg when available, `WebM`, `PNG`), Quality profile (`Standard`, `High`, `Ultra`), Background colour, estimated file size, real progress indicator, and Cancel support.
   - Offscreen deterministic rendering guarantees exported files match exact target dimensions and FPS (not scaled preview dimensions).
   - Upgraded `/api/export/mp4` in both `server.js` and `main.py` to accept `width`, `height`, `fps`, and `crf` query parameters.
8. **Phase 7 — Creative Project Gallery (`/projects`)**
   - Upgraded browser storage from ~5 MB `localStorage` to **IndexedDB** (`motionq_db_v1`) with automatic one-time migration preserving legacy `motionq.projects.v1` entries.
   - Cards & List view, thumbnails, created/modified timestamps, folders (create + move), favourites, search, type filter, sort, duplicate, rename, and custom delete confirmation modal.
9. **Phase 8 — Signature AI Creative Director (`/director` + Studio AI Assistant tab)**
   - 6-step guided workflow: Upload → Real CV Understanding → 3 Distinct Tailored Concepts → Choose / Regenerate → Live Studio Editor → Save.
   - Integrated conversational AI Creative Assistant translating natural-language prompts (e.g., *"Make this logo reveal more cinematic"*, *"Make this suitable for Instagram Reels"*, *"More subtle"*) into validated studio parameter mutations via `POST /api/director/chat`.
   - Uses Gemini Vision when `GEMINI_API_KEY` is configured and honest OpenCV/intent fallbacks when absent.
10. **Phases 9 & 10 — Unified UI/UX & Navigation**
    - Refined pill navigation (`Home`, `Studio`, `Presets`, `Director`, `Doctor`, `Projects`, `Brands` + Theme toggle + Mobile drawer) and Studio workspace tabs (`Editor`, `Presets`, `AI Assistant`, `Before & After`, `Export`).
    - Unified MotionQ dark palette (`#2563EB`, `#3B82F6`, `#8B5CF6`, `#6D28D9`, `#F43F5E`, `#EC4899`, `#070812`) with preserved light theme and mascot assets.

### Newly Created Files

- `js/storage.js`
- `js/presets.js`
- `js/presets_view.js`
- `js/engine.js`
- `js/timeline.js`
- `js/compare.js`
- `js/doctor.js`
- `js/brandkit.js`
- `js/export.js`
- `js/projects.js`
- `js/director.js`
- `js/utils.js`
- `PROJECT_OVERVIEW.md`
- `ARCHITECTURE.md`
- `TECH_STACK.md`
- `FEATURES.md`
- `DATABASE_SCHEMA.md`
- `API_DOCUMENTATION.md`
- `DEVELOPMENT_ROADMAP.md`
- `DEVELOPMENT_CHANGELOG.md`

### Modified Files

- `motionq_processing.py`
- `server.js`
- `main.py`
- `index.html`
- `app.css`
- `app.js`
- `package.json`

### Database / Storage Changes

- No server-side SQL database migration required.
- Added client-side IndexedDB schema `motionq_db_v1` (stores: `projects`, `brandKits`, `meta`) with non-destructive automatic migration from `localStorage['motionq.projects.v1']`.

### Environment Variables

No new required environment variables. Existing optional variables remain:
- `GEMINI_API_KEY` — enables Gemini Vision AI enrichment for `/api/critique`, `/api/doctor`, `/api/director`, and `/api/director/chat`.
- `GEMINI_MODEL` — defaults to `gemini-3.5-flash-lite`.
- `FFMPEG_PATH` — optional path to FFmpeg binary for MP4 encoding.
- `PYTHON_EXECUTABLE` — optional Python executable override for `server.js`.
- `PORT` — server port (default `4173` locally).

## v0.2.1 (Live Embarko `v7`–`v8`) — Hardening, 120s Duration & Multi-Contour FFT Epicycles

- **Cache-busting & Static Serving Hardening (`v7`)**:
  - Added `?v=2.1` query strings to `/app.css` and `/app.js` in `index.html`.
  - Added `Cache-Control: no-store, no-cache, must-revalidate, max-age=0` headers on HTML, CSS, and JS responses in `main.py`.
  - Restricted `main.py` static serving strictly to public frontend assets (`index.html`, `app.css`, `app.js`, `js/*.js`, and `/assets/*`) so server source files return `404`.
- **120-Second Duration Limit (`v8`)**:
  - Increased duration sliders and backend/export validation clamps from `20–30s` up to **`120s`** across `app.js`, `js/export.js`, `server.js`, and `main.py`.
- **Complete-Design Multi-Contour NumPy FFT Fourier Epicycles (`v8`)**:
  - Upgraded `/epicycles` in `motionq_processing.py` to extract up to **64 contours including inner holes** (`RETR_CCOMP` + Canny edge fallback + deduplication) in a single global coordinate frame so every piece lands at its exact original position.
  - Raised harmonics limit from `128` to **`512`**, added DC-first arm ordering, nearest-neighbor contour traversal, and per-contour RGB color sampling.
  - Updated `js/engine.js` with cached polyline reconstruction, original-colour rendering, final hold control, and optional *"Fade in original image on hold"* toggle.
  - Added `epicycleCount`, `detail`, `hold`, original-colour, and hold-reveal controls in `app.js`.
