# MotionQ — Project Overview

**Product:** MotionQ — AI-Powered Creative Studio  
**Tagline:** Your Designs Deserve to Move.  
**Live Website:** https://motionq-creative-studio.embarko.app/  
**Repository:** https://github.com/visionary-code-studio/MotionQ

## Purpose

MotionQ transforms static graphic designs (logos, posters, flyers, banners, illustrations, social graphics) into animated motion studies with AI-assisted design critique.

## Baseline Repository Audit (Before Upgrade)

The baseline repository (commit `87e64a0`) contains:

- **Landing Page (`/`)**: Hero section with scroll-linked MotionQ mascot (`public/assets/brand/motionq-mascot.png`), story panel, 4-step workflow overview, ecosystem cards, creator note (Vaibhav Shaw), CTA, and footer.
- **Motion Studio (`/studio`)**: Upload PNG/JPG/WebP/SVG images (up to 20 MB), generate Python OpenCV line-art pen paths or NumPy FFT Fourier epicycles, preview on HTML5 `<canvas>`, basic timeline scrub slider, Web Audio wavetable / uploaded track sonification, solid or image background, watermark, basic stroke themes, and WebM/MP4/PNG export.
- **Design Critic (`/design-critic`)**: Sends an uploaded image to Google Gemini (`gemini-3.5-flash-lite` by default) via `/api/critique` to return a 0–100 score, summary, and one prioritized suggestion. Requires server-side `GEMINI_API_KEY`.
- **AI Redesign (`/redesign`)**: Interface-only mood study placeholders (no real image generation backend in baseline).
- **Projects (`/projects`)**: Local browser project list stored in `localStorage` under `motionq.projects.v1` with search, filter, sort, rename, duplicate, and delete.
- **About (`/about`)**: Creator and project story page.

## Brand Identity Assets (Preserved)

- Logo: `public/assets/brand/motionq-logo.png`
- Mascot: `public/assets/brand/motionq-mascot.png`
- Palette: Electric Blue `#2563EB`, Secondary Blue `#3B82F6`, Violet `#8B5CF6`, Deep Violet `#6D28D9`, Neon Red `#F43F5E`, Magenta `#EC4899`, Background `#070812` / `#080912`.

## Limitations Identified in Baseline Audit

1. No reusable motion preset configuration system (preset buttons did not drive real canvas animations).
2. No direct artwork animation mode (animation only worked after running OpenCV line-art or FFT epicycles).
3. Design Critic returned only a single overall score and one suggestion, with no local pixel-analysis pipeline when `GEMINI_API_KEY` is absent.
4. No Before & After comparison workspace.
5. Timeline was a static scrub slider with no keyframe CRUD, easing curves, zoom, frame stepping, or undo/redo.
6. No Brand Kit extraction or management.
7. Export used fixed preview recording logic without social platform presets, accurate resolution scaling, quality presets, or file size estimation.
8. Project storage relied solely on `localStorage` (~5 MB cap), causing quota failures when storing multiple uploaded images.
9. No AI Creative Director or conversational creative assistant.
10. Minor code bugs: duplicate `#sort-projects` / `#aspect-select` listeners in `app.js`, function reassignment (`critic = criticPage; studio = studioPage`), and mismatched upload size limits between `server.js` (300 MB) and `main.py` (80 MB).
