# MotionQ — Features Inventory

## Baseline Features (Existing in Commit `87e64a0`)

- Responsive landing page with MotionQ brand assets and scroll-linked mascot reveal.
- Light / dark theme switcher persisted in `localStorage`.
- Static artwork upload (PNG, JPG, WebP, sanitized SVG up to 20 MB).
- Line-art drawing generation via OpenCV pencil sketch + Canny + adaptive threshold.
- Fourier epicycle generation via NumPy FFT on extracted silhouette contours.
- Interactive canvas preview with seek slider, play/pause/reset, background color/image, stroke themes, watermark, LaTeX math overlay.
- Web Audio API wavetable synthesis with pitch tracking and uploaded audio track support.
- WebM browser export, PNG still frame export, and FFmpeg MP4 transcoding via server.
- Gemini Design Critic (`/api/critique`) returning 0–100 score, summary, and one prioritized suggestion.
- Browser-local project library with search, filter, sort, rename, duplicate, and delete.

## Upgrade Features (Implementing Across Phases 1–11)

1. **Motion Preset Library (`/presets` + Studio drawer)** — 20 working presets across Cinematic, Futuristic, Creative, and Minimal categories with real animated previews, duration/intensity overrides, favorites, and instant application to the canvas engine.
2. **AI Design Doctor (`/design-critic` / `/doctor`)** — 10-category analysis dashboard backed by real OpenCV pixel analysis (`/api/analyze`) + optional Gemini Vision enrichment (`/api/doctor`), with strengths, improvements, palette/typography/motion suggestions, and non-destructive Apply actions.
3. **Before & After Studio (`/compare` + Studio tab)** — Original vs Animated comparison with Side-by-Side, Split-Screen, and Interactive Draggable Slider modes, fullscreen preview, replay, reset, and download.
4. **Smart Timeline & Keyframe Editor (Studio)** — Time ruler, zoom, playhead scrubbing, frame stepping, tracks, full keyframe CRUD (x, y, scale, rotation, opacity, easing), 7 easing curves, undo/redo, live preview sync.
5. **AI Brand Kit (`/brand-kits`)** — Multi-kit management in IndexedDB with real OpenCV K-means palette extraction (`/api/brand-extract`), editable HEX swatches, logo replacement, font pairing recommendations, motion style pairing, and one-click Apply to Studio.
6. **Social Media Export Presets (Studio Export tab)** — 7 platform presets (Instagram Reels/Stories/Post, YouTube Shorts/Video, LinkedIn Post/Video), accurate offscreen resolution rendering (720p, 1080p, 4K where supported), 24/30/60 FPS, quality presets, background modes, live preview, estimated file size, progress bar, FFmpeg capability check, and error handling.
7. **Creative Project Gallery (`/projects`)** — Upgraded gallery with IndexedDB storage, thumbnails, created/modified timestamps, folders, favorites, search/filter/sort, grid/list view, confirmation modal, loading/empty/error states.
8. **AI Creative Director (`/director` + Studio AI Assistant)** — 6-step guided workflow analyzing uploaded artwork, generating 3 distinct tailored concepts mapped to real engine presets & parameters, live previews, regeneration/modification, and a conversational assistant that mutates real studio settings.
