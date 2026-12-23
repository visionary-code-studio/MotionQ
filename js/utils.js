// Shared helpers for MotionQ

export function esc(s) {
  return String(s ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[c]));
}

export function safeId(prefix = 'id') {
  return crypto.randomUUID ? crypto.randomUUID() : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Converts SVG data URLs to raster PNG data URLs so OpenCV / Gemini endpoints can inspect them cleanly.
export function ensureRasterDataUrl(dataUrl, maxDim = 1024) {
  return new Promise((resolve, reject) => {
    if (!dataUrl) return reject(new Error('No image provided.'));
    if (/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl)) {
      return resolve(dataUrl);
    }
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 800;
      const h = img.naturalHeight || 800;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(64, Math.round(w * scale));
      c.height = Math.max(64, Math.round(h * scale));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try {
        resolve(c.toDataURL('image/png'));
      } catch (err) {
        reject(new Error('Could not rasterize SVG for analysis.'));
      }
    };
    img.onerror = () => reject(new Error('Could not decode this image file.'));
    img.src = dataUrl;
  });
}

export function getImageDimensions(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve(null);
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
