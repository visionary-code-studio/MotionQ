# MotionQ — Database & Storage Schema

## Baseline Storage (Commit `87e64a0`)

MotionQ has **no server-side SQL/NoSQL database**. All user data is stored client-side in the browser:

- `localStorage['motionq.theme']`: `'dark' | 'light'`
- `localStorage['motionq.projects.v1']`: JSON array of project objects:
  ```json
  {
    "id": "string (uuid)",
    "name": "string",
    "type": "'Motion' | 'Critique' | 'Redesign'",
    "status": "string",
    "updated": "string",
    "image": "string (data URL, optional)",
    "critique": "object (optional Gemini response)"
  }
  ```

### Limitation

`localStorage` is capped at ~5 MB per origin, which fills quickly with uploaded base64 images.

## Upgraded Client Storage Schema (`IndexedDB`)

To preserve zero-dependency hosting (no external database service or paid tier required) while removing the 5 MB limit, the upgrade introduces **IndexedDB** (`motionq_db_v1`, version `1`) with automatic one-time migration from `localStorage['motionq.projects.v1']`:

### Object Stores

1. **`projects`** (keyPath: `id`)
   - `id`: UUID string
   - `name`: string
   - `type`: `'Motion' | 'Director' | 'Critique' | 'Brand' | 'Redesign'`
   - `status`: string (e.g. `'Ready to animate'`, `'Preset applied'`, `'Exported'`)
   - `folder`: string (`''` or folder name)
   - `favorite`: boolean
   - `createdAt`: ISO timestamp string
   - `updatedAt`: ISO timestamp string
   - `updated`: human-readable label (backward compatibility)
   - `image`: string (original uploaded data URL — never mutated by AI)
   - `imageMeta`: `{ width, height, mime, sizeBytes }`
   - `thumbnail`: optional compact data URL
   - `presetId`: string | null
   - `studioSettings`: snapshot of animation engine parameters
   - `keyframes`: array of keyframe objects (`{ id, time, x, y, scale, rotation, opacity, easing }`)
   - `motionMode`: `'artwork' | 'line-art' | 'epicycles'`
   - `critique`: Design Doctor analysis report object | null
   - `directorConcepts`: last generated Creative Director concepts | null
   - `brandKitId`: string | null

2. **`brandKits`** (keyPath: `id`)
   - `id`: UUID string
   - `name`: string
   - `logo`: string (data URL)
   - `colors`: `{ primary, secondary, accent, background, neutral }` (HEX strings)
   - `palette`: array of extracted swatches `{ hex, rgb, coverage, role }`
   - `typography`: `{ headingStyle, bodyStyle, pairings: string[], note: string }`
   - `mood`: string
   - `visualStyle`: string
   - `description`: string
   - `recommendedPresets`: string[] (preset IDs)
   - `createdAt`: ISO timestamp string
   - `updatedAt`: ISO timestamp string

3. **`meta`** (keyPath: `key`)
   - `favoritePresets`: string[] (preset IDs)
   - `folders`: string[] (custom project folder names)
   - `activeProjectId`: string | null
   - `activeBrandKitId`: string | null
   - `migratedV1`: boolean

### Migration Safety

- On startup, if `meta['migratedV1']` is not set, all existing entries from `localStorage['motionq.projects.v1']` are read, normalized with default `createdAt`/`updatedAt`/`favorite`/`folder` fields, and written into IndexedDB `projects`.
- `localStorage['motionq.projects.v1']` is preserved untouched as a backup until the user clears browser storage.
- `localStorage['motionq.theme']` remains unchanged.

### Note on Multi-User / Cloud Persistence

No server-side user authentication or cloud database exists in the repository. All projects and Brand Kits remain scoped to the current browser origin. Adding cloud auth/database persistence (e.g., Supabase/Postgres + S3/R2 object storage) would require new external infrastructure and approval.
