# MotionQ — Development Roadmap

## Phase Execution Order

| Phase | Feature | Priority | Status |
|---|---|---|---|
| 0 | Codebase audit & documentation | Mandatory | Complete |
| 1 | Motion Preset Library (20 real presets, 4 categories) | Critical | Planned next |
| 2 | AI Design Doctor (10 categories, real OpenCV + Gemini) | Critical | Planned |
| 3 | Before & After Studio (Side-by-side, Split, Slider) | High | Planned |
| 4 | Smart Timeline & Keyframes (CRUD, Easing, Undo/Redo) | High | Planned |
| 5 | AI Brand Kit (Extraction, Multi-kit, Studio integration) | High | Planned |
| 6 | Social Media Export Presets (7 platforms, real resolution) | High | Planned |
| 7 | Creative Project Gallery (IndexedDB, Folders, Views) | High | Planned |
| 8 | AI Creative Director + Conversational Assistant | Highest Strategic | Planned |
| 9 | UI/UX & Design System Enhancement | Throughout | Planned |
| 10 | Navigation & Workspace Organisation | Throughout | Planned |
| 11 | Testing, Verification, Build & Changelog | Mandatory | Planned |

## Dependency Notes

- **Engine (`js/engine.js`)** must be upgraded first because Presets, Before & After, Timeline, Export, and AI Creative Director all render through it.
- **Storage (`js/storage.js`)** must be upgraded early so Projects, Brand Kits, favorite presets, and folders share reliable IndexedDB persistence.
- **Python CV Pipeline (`motionq_processing.py`)** unlocks real, honest Design Doctor, Brand Kit extraction, and Creative Director analysis both with and without `GEMINI_API_KEY`.
- **Server Parity (`server.js` + `main.py`)** keeps local development and Embarko production synchronized.

## Future Enhancements (Require External Services / Approval)

- Server-side user authentication & cloud database (e.g., Supabase/Postgres) for cross-device project sync.
- Cloud object storage (S3/R2) for large rendered video exports.
- Server-side headless rendering / GPU encoding for faster 4K 60fps batch exports and GIF optimization.
- Dedicated image-generation API for pixel-level AI redesigns.
