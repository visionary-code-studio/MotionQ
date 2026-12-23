// MotionQ Storage Layer — IndexedDB with automatic migration from localStorage v1
const DB_NAME = 'motionq_db_v1';
const DB_VERSION = 1;
const LEGACY_KEY = 'motionq.projects.v1';

const SEED_PROJECTS = [
  {
    id: 'seed-afterglow',
    name: 'Afterglow — event poster',
    type: 'Motion',
    status: 'Ready to animate',
    folder: 'Samples',
    favorite: true,
    updated: 'Sample',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-20T14:00:00.000Z',
    presetId: 'cinematic-reveal',
    motionMode: 'artwork',
  },
  {
    id: 'seed-form',
    name: 'Form / light study',
    type: 'Critique',
    status: 'Ready for Doctor',
    folder: 'Samples',
    favorite: false,
    updated: 'Sample',
    createdAt: '2026-12-08T09:00:00.000Z',
    updatedAt: '2026-12-18T11:00:00.000Z',
    presetId: 'holographic-reveal',
    motionMode: 'artwork',
  },
  {
    id: 'seed-orbit',
    name: 'Orbit Coffee identity',
    type: 'Brand',
    status: 'Identity sample',
    folder: 'Samples',
    favorite: false,
    updated: 'Sample',
    createdAt: '2026-12-05T08:00:00.000Z',
    updatedAt: '2026-12-14T16:30:00.000Z',
    presetId: 'luxury-logo-reveal',
    motionMode: 'artwork',
  },
];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('brandKits')) {
        db.createObjectStore('brandKits', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqPromise(tx.objectStore(storeName).getAll());
}

async function putItem(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  await reqPromise(tx.objectStore(storeName).put(value));
}

async function deleteItem(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  await reqPromise(tx.objectStore(storeName).delete(key));
}

export function normalizeProject(raw) {
  const now = new Date().toISOString();
  return {
    id: raw.id || crypto.randomUUID(),
    name: String(raw.name || 'Untitled project'),
    type: raw.type || 'Motion',
    status: raw.status || 'Draft',
    folder: raw.folder || '',
    favorite: Boolean(raw.favorite),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    updated: raw.updated || 'Recently',
    image: raw.image || null,
    imageMeta: raw.imageMeta || null,
    thumbnail: raw.thumbnail || null,
    presetId: raw.presetId || 'cinematic-reveal',
    motionMode: raw.motionMode || 'artwork',
    studioSettings: raw.studioSettings || null,
    keyframes: Array.isArray(raw.keyframes) ? raw.keyframes : null,
    critique: raw.critique || null,
    directorConcepts: raw.directorConcepts || null,
    brandKitId: raw.brandKitId || null,
  };
}

export async function initStorage() {
  try {
    const db = await openDB();
    const tx = db.transaction('meta', 'readonly');
    const migrated = await reqPromise(tx.objectStore('meta').get('migratedV1'));
    if (!migrated) {
      let legacy = [];
      try {
        const raw = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
        if (Array.isArray(raw) && raw.length) legacy = raw;
      } catch {
        legacy = [];
      }
      const existing = await getAll('projects');
      if (!existing.length) {
        const toSeed = legacy.length ? legacy : SEED_PROJECTS;
        for (const item of toSeed) {
          await putItem('projects', normalizeProject(item));
        }
      }
      await putItem('meta', { key: 'migratedV1', value: true });
    }
    const projects = (await getAll('projects')).map(normalizeProject);
    projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const brandKits = await getAll('brandKits');
    brandKits.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const metaRows = await getAll('meta');
    const meta = {};
    for (const row of metaRows) meta[row.key] = row.value;
    return {
      projects,
      brandKits,
      favoritePresets: Array.isArray(meta.favoritePresets) ? meta.favoritePresets : ['cinematic-reveal', 'neon-pulse'],
      folders: Array.isArray(meta.folders) ? meta.folders : ['Samples', 'Client Work', 'Social Reels'],
      storageMode: 'indexeddb',
    };
  } catch {
    // Graceful fallback if IndexedDB is blocked in private mode
    let projects = [];
    try {
      const raw = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      projects = Array.isArray(raw) ? raw.map(normalizeProject) : SEED_PROJECTS.map(normalizeProject);
    } catch {
      projects = SEED_PROJECTS.map(normalizeProject);
    }
    return {
      projects,
      brandKits: [],
      favoritePresets: ['cinematic-reveal', 'neon-pulse'],
      folders: ['Samples', 'Client Work', 'Social Reels'],
      storageMode: 'localStorage',
    };
  }
}

export async function saveProject(project) {
  const normalized = normalizeProject({ ...project, updatedAt: new Date().toISOString(), updated: 'Just now' });
  try {
    await putItem('projects', normalized);
  } catch {
    // fallback silently handled by caller toast if needed
  }
  return normalized;
}

export async function removeProject(id) {
  try {
    await deleteItem('projects', id);
  } catch {
    // ignore
  }
}

export async function saveBrandKit(kit) {
  const now = new Date().toISOString();
  const normalized = { ...kit, id: kit.id || crypto.randomUUID(), createdAt: kit.createdAt || now, updatedAt: now };
  try {
    await putItem('brandKits', normalized);
  } catch {
    // ignore
  }
  return normalized;
}

export async function removeBrandKit(id) {
  try {
    await deleteItem('brandKits', id);
  } catch {
    // ignore
  }
}

export async function saveMeta(key, value) {
  try {
    await putItem('meta', { key, value });
  } catch {
    // ignore
  }
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function relativeTime(iso) {
  if (!iso) return 'Recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(iso);
}

export function makeThumbnail(dataUrl, maxSize = 360) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.width || 1) * scale));
      c.height = Math.max(1, Math.round((img.height || 1) * scale));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try {
        resolve(c.toDataURL('image/webp', 0.72));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
