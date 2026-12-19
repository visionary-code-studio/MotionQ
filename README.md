# MotionQ

MotionQ turns static artwork into motion studies with AI assisted design critique.

## Features

- Photo to drawing motion and Fourier epicycles using OpenCV and NumPy.
- Motion Studio controls for strokes, duration, color, audio, background, aspect ratio, and export settings.
- Gemini Design Critic with a score, current-state summary, and one prioritized suggestion.
- Projects, theme preference, and source artwork stored in the current browser.
- Responsive landing page and studio UI using the supplied MotionQ brand assets.

## Run locally

Requires Node.js 22+, Python 3.10+, and the packages in `requirements.txt`.

1. Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` to enable Gemini critique.
2. Install Python dependencies with `python -m pip install -r requirements.txt`.
3. Run `npm run dev` and open http://localhost:4173.

`npm run dev` runs the Node server and its local FastAPI image processor. The API key stays server-side. Image uploads support files up to 20 MB.

## Embarko hosting

`main.py` is the single-process FastAPI entry point used by Embarko. It serves the same website and image-processing API. Configure `GEMINI_API_KEY` as a server-side environment variable to enable Design Critic. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`.

The Gemini score is heuristic feedback, not an objective measure of artistic quality. Projects remain in each visitor's browser; they are not shared or backed up.
