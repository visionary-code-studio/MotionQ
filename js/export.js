// Social Media Export Presets & Real Offscreen Resolution Renderer
import { renderFrame } from './engine.js';
import { downloadBlob } from './utils.js';

export const SOCIAL_EXPORT_PRESETS = [
  { id: 'ig-reels', platform: 'Instagram Reels', format: 'mp4', aspect: '9:16', width: 1080, height: 1920, fps: 30, tag: 'Vertical' },
  { id: 'ig-stories', platform: 'Instagram Stories', format: 'mp4', aspect: '9:16', width: 1080, height: 1920, fps: 30, tag: 'Vertical' },
  { id: 'yt-shorts', platform: 'YouTube Shorts', format: 'mp4', aspect: '9:16', width: 1080, height: 1920, fps: 30, tag: 'Vertical' },
  { id: 'yt-video', platform: 'YouTube Video', format: 'mp4', aspect: '16:9', width: 1920, height: 1080, fps: 30, tag: 'Landscape' },
  { id: 'ig-post', platform: 'Instagram Post', format: 'mp4', aspect: '1:1', width: 1080, height: 1080, fps: 30, tag: 'Square' },
  { id: 'li-post', platform: 'LinkedIn Post', format: 'mp4', aspect: '1:1', width: 1080, height: 1080, fps: 30, tag: 'Square' },
  { id: 'li-video', platform: 'LinkedIn Video', format: 'mp4', aspect: '16:9', width: 1920, height: 1080, fps: 30, tag: 'Landscape' },
];

export const RESOLUTION_TIERS = {
  '720p': { label: '720p HD', shortSide: 720 },
  '1080p': { label: '1080p Full HD', shortSide: 1080 },
  '4k': { label: '4K Ultra HD', shortSide: 2160 },
};

export const QUALITY_PROFILES = {
  standard: { label: 'Standard', crf: 24, bitrateMbps: 4.5 },
  high: { label: 'High', crf: 20, bitrateMbps: 8.5 },
  ultra: { label: 'Ultra', crf: 16, bitrateMbps: 16.0 },
};

export function dimensionsFor(aspect, tier = '1080p') {
  const shortSide = (RESOLUTION_TIERS[tier] || RESOLUTION_TIERS['1080p']).shortSide;
  if (aspect === '9:16') {
    const w = shortSide;
    const h = Math.round((shortSide * 16) / 9);
    return { width: w - (w % 2), height: h - (h % 2) };
  }
  if (aspect === '1:1') {
    return { width: shortSide - (shortSide % 2), height: shortSide - (shortSide % 2) };
  }
  const h = shortSide;
  const w = Math.round((shortSide * 16) / 9);
  return { width: w - (w % 2), height: h - (h % 2) };
}

export function estimateFileSizeMB(width, height, fps, durationSec, qualityKey = 'high', format = 'mp4') {
  const profile = QUALITY_PROFILES[qualityKey] || QUALITY_PROFILES.high;
  const pixelScale = (width * height) / (1920 * 1080);
  const fpsScale = fps / 30;
  const formatFactor = format === 'webm' ? 0.85 : 1.0;
  const mbps = profile.bitrateMbps * Math.pow(pixelScale, 0.72) * Math.pow(fpsScale, 0.55) * formatFactor;
  const mb = (mbps * durationSec) / 8;
  return Math.max(0.2, Math.round(mb * 10) / 10);
}

export function exportStillFrame(state, opts = {}) {
  const { width, height } = dimensionsFor(opts.aspect || state.settings.aspect || '16:9', opts.resolutionTier || '1080p');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  renderFrame(ctx, width, height, opts.progress ?? 0.5, {
    ...state,
    transparentBg: Boolean(opts.transparentBg),
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Could not generate PNG image.'));
      const filename = `${(opts.filename || 'motionq-frame').replace(/[^\w-]+/g, '-')}-${width}x${height}.png`;
      downloadBlob(blob, filename);
      resolve({ blob, filename, width, height });
    }, 'image/png');
  });
}

export async function renderAndExportVideo(state, opts, onProgress, abortSignal) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    throw new Error('This browser does not support video recording via MediaRecorder.');
  }

  const aspect = opts.aspect || state.settings.aspect || '16:9';
  const tier = opts.resolutionTier || '1080p';
  const { width, height } = dimensionsFor(aspect, tier);
  const fps = [24, 30, 60].includes(Number(opts.fps)) ? Number(opts.fps) : 30;
  const duration = Math.max(1, Math.min(120, Number(opts.duration) || state.settings.duration || 5));
  const format = opts.format === 'mp4' ? 'mp4' : 'webm';
  const quality = QUALITY_PROFILES[opts.quality] || QUALITY_PROFILES.high;
  const pixelScale = (width * height) / (1920 * 1080);
  const videoBitsPerSecond = Math.round(quality.bitrateMbps * 1_000_000 * Math.max(0.35, Math.min(2.6, pixelScale)));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Could not initialize export canvas at this resolution.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const stream = canvas.captureStream(fps);
  if (opts.audioStream) {
    opts.audioStream.getAudioTracks().forEach((track) => stream.addTrack(track));
  }

  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };

  const totalFrames = Math.max(1, Math.round(duration * fps));
  const frameIntervalMs = 1000 / fps;
  let frameIndex = 0;

  onProgress?.({ stage: 'rendering', percent: 2, label: `Preparing ${width}×${height} @ ${fps}fps…` });

  const webmBlob = await new Promise((resolve, reject) => {
    let cancelled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
    };

    const onAbort = () => {
      cancelled = true;
      if (recorder.state !== 'inactive') recorder.stop();
      cleanup();
      reject(new Error('Export cancelled.'));
    };

    abortSignal?.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = () => {
      cleanup();
      reject(new Error('MediaRecorder failed while encoding video.'));
    };

    recorder.onstop = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      cleanup();
      if (cancelled) return;
      resolve(new Blob(chunks, { type: 'video/webm' }));
    };

    const exportState = {
      ...state,
      settings: {
        ...state.settings,
        duration,
        background: opts.background || state.settings.background,
      },
      transparentBg: false,
    };

    // Draw frame 0 synchronously so first frame is never blank
    renderFrame(ctx, width, height, 0, exportState);
    recorder.start(200);

    const started = performance.now();
    const step = () => {
      if (cancelled) return;
      const t = Math.min(1, frameIndex / Math.max(1, totalFrames - 1));
      renderFrame(ctx, width, height, t, exportState);
      frameIndex++;
      const pct = Math.min(format === 'mp4' ? 76 : 96, Math.round((frameIndex / totalFrames) * (format === 'mp4' ? 74 : 94)));
      onProgress?.({ stage: 'rendering', percent: pct, label: `Rendering frame ${frameIndex} / ${totalFrames}` });

      if (frameIndex <= totalFrames) {
        const targetTime = started + frameIndex * frameIntervalMs;
        const delay = Math.max(4, targetTime - performance.now());
        timer = setTimeout(step, delay);
      } else {
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 120);
      }
    };
    timer = setTimeout(step, frameIntervalMs);
  });

  if (format === 'mp4') {
    onProgress?.({ stage: 'encoding', percent: 82, label: `Encoding MP4 (${width}×${height} @ ${fps}fps) with FFmpeg…` });
    const qs = new URLSearchParams({
      width: String(width),
      height: String(height),
      fps: String(fps),
      crf: String(quality.crf),
    });
    const res = await fetch('/api/export/mp4?' + qs.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'video/webm' },
      body: webmBlob,
      signal: abortSignal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Server FFmpeg MP4 encoding failed.');
    }
    const mp4Blob = await res.blob();
    const filename = `${(opts.filename || 'motionq-reel').replace(/[^\w-]+/g, '-')}-${width}x${height}.mp4`;
    downloadBlob(mp4Blob, filename);
    onProgress?.({ stage: 'done', percent: 100, label: `Downloaded ${filename}` });
    return { blob: mp4Blob, filename, width, height, format: 'mp4' };
  }

  const filename = `${(opts.filename || 'motionq-reel').replace(/[^\w-]+/g, '-')}-${width}x${height}.webm`;
  downloadBlob(webmBlob, filename);
  onProgress?.({ stage: 'done', percent: 100, label: `Downloaded ${filename}` });
  return { blob: webmBlob, filename, width, height, format: 'webm' };
}
