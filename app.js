// MotionQ Creative Studio — Main Application Shell & State Coordinator
import { initStorage, saveProject, removeProject, saveBrandKit, removeBrandKit, saveMeta, makeThumbnail } from './js/storage.js';
import { MOTION_PRESETS, getPresetById, createKeyframesFromPreset } from './js/presets.js';
import { renderFrame } from './js/engine.js';
import { renderTimeline, bindTimeline, updateTimelinePlayhead } from './js/timeline.js';
import { renderComparePanel, bindCompareSlider } from './js/compare.js';
import { renderDoctorPage } from './js/doctor.js';
import { renderBrandKitsPage } from './js/brandkit.js';
import { renderProjectsPage } from './js/projects.js';
import { renderDirectorPage, renderAssistantChat } from './js/director.js';
import { renderPresetsPage, renderPresetCompactDrawer } from './js/presets_view.js';
import {
  SOCIAL_EXPORT_PRESETS,
  QUALITY_PROFILES,
  dimensionsFor,
  estimateFileSizeMB,
  renderAndExportVideo,
  exportStillFrame,
} from './js/export.js';
import { esc, safeId, ensureRasterDataUrl, getImageDimensions } from './js/utils.js';

const MASCOT_SRC = '/assets/brand/motionq-mascot.png';
const LOGO_SRC = '/assets/brand/motionq-logo.png';

const appEl = document.querySelector('#app');
const modalRoot = document.querySelector('#modal-root');

const DEFAULT_SETTINGS = {
  duration: 5,
  intensity: 65,
  easing: 'easeInOut',
  aspect: '16:9',
  resolutionTier: '1080p',
  fps: 30,
  format: 'mp4',
  quality: 'high',
  background: '#070812',
  backgroundMode: 'solid',
  strokeColor: '#3B82F6',
  accentColor: '#8B5CF6',
  theme: 'motionq',
  detail: 7,
  smoothness: 6,
  drawingMode: 'both',
  outlines: 80,
  inlines: 40,
  epicycleCount: 128,
  epicycleOriginalColors: true,
  epicycleRevealOriginal: false,
  visibleCircles: true,
  frequencyOrder: true,
  outlineShare: 45,
  hold: 1.5,
  watermark: '',
  brandWatermark: false,
  latexOverlay: false,
  audioMode: 'silent',
  pitch: 75,
  trackPitch: true,
};

const state = {
  route: location.pathname,
  studioTab: 'editor',
  projects: [],
  active: null,
  brandKits: [],
  activeBrandKitId: null,
  favoritePresets: ['cinematic-reveal', 'neon-pulse'],
  folders: ['Samples', 'Client Work', 'Social Reels'],
  storageMode: 'indexeddb',
  serverStatus: { gemini: false, motion: true, ffmpeg: true, analysis: true },

  // Engine state
  presetId: 'cinematic-reveal',
  motionMode: 'artwork',
  motionResult: null,
  motionBusy: false,
  motionError: '',
  settings: { ...DEFAULT_SETTINGS },
  keyframes: createKeyframesFromPreset('cinematic-reveal'),
  selectedKeyframeId: null,
  timelineZoom: 1,
  playing: false,
  seek: 0.35,
  historyPast: [],
  historyFuture: [],

  // Presets & Gallery filters
  presetFilter: 'All',
  projectFilter: 'All',
  projectFolder: 'All Folders',
  projectQuery: '',
  projectSort: 'recent',
  projectView: 'grid',

  // Compare
  compareMode: 'slider',
  compareSplit: 50,

  // Doctor
  doctorBusy: false,
  doctorError: '',
  doctorShowSuggestions: true,

  // Brand Kit
  brandBusy: false,
  brandError: '',
  pendingLogoKitId: null,

  // Director & Chat
  directorGoal: '',
  directorBusy: false,
  directorError: '',
  chosenConceptId: null,
  chatMessages: [],
  chatBusy: false,

  // Export
  exportPresetId: 'yt-video',
  exportBusy: false,
  exportProgress: 0,
  exportLabel: '',
  exportError: '',
  exportAbort: null,
};

let artworkImg = null;
let bgImg = null;
let rafId = 0;
let playStartMs = 0;
let toastTimer = null;

// Web Audio state
let audioFile = null;
let audioFileName = '';
let audioElement = null;
let audioContext = null;
let audioSource = null;
let audioSourceElement = null;
let audioDestination = null;
let waveOscillator = null;
let waveGain = null;

// Theme initialization
function initTheme() {
  const saved = localStorage.getItem('motionq.theme') || 'dark';
  document.documentElement.dataset.theme = saved;
}
initTheme();

function toast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function showConfirmModal(title, message, onConfirm, confirmLabel = 'Delete') {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        <p>${esc(message)}</p>
        <div class="btn-group" style="justify-content:flex-end">
          <button class="btn btn-quiet btn-small" id="modal-cancel">Cancel</button>
          <button class="btn btn-danger btn-small" id="modal-ok">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
  const close = () => { modalRoot.innerHTML = ''; };
  modalRoot.querySelector('#modal-cancel').onclick = close;
  modalRoot.querySelector('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') close(); };
  modalRoot.querySelector('#modal-ok').onclick = () => { close(); onConfirm(); };
}

function showPromptModal(title, placeholder, initialValue, onSubmit) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <form class="modal-card" id="modal-form" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        <input class="text-input" id="modal-input" placeholder="${esc(placeholder)}" value="${esc(initialValue || '')}" required />
        <div class="btn-group" style="justify-content:flex-end">
          <button type="button" class="btn btn-quiet btn-small" id="modal-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary btn-small">Save</button>
        </div>
      </form>
    </div>
  `;
  const close = () => { modalRoot.innerHTML = ''; };
  const input = modalRoot.querySelector('#modal-input');
  input.focus();
  input.select();
  modalRoot.querySelector('#modal-cancel').onclick = close;
  modalRoot.querySelector('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') close(); };
  modalRoot.querySelector('#modal-form').onsubmit = (e) => {
    e.preventDefault();
    const val = input.value.trim();
    close();
    if (val) onSubmit(val);
  };
}

function syncArtworkImage() {
  const src = state.active?.image || null;
  if (!src) {
    artworkImg = null;
    return;
  }
  if (artworkImg && artworkImg.datasetSrc === src) return;
  const img = new Image();
  img.datasetSrc = src;
  img.onload = () => {
    renderCanvasesOnce();
    if (state.active && !state.active.imageMeta) {
      state.active.imageMeta = { width: img.naturalWidth, height: img.naturalHeight };
      saveProject(state.active);
    }
  };
  img.src = src;
  artworkImg = img;
}

function pushUndoSnapshot() {
  const snap = JSON.stringify({
    presetId: state.presetId,
    keyframes: state.keyframes,
    settings: state.settings,
  });
  state.historyPast.push(snap);
  if (state.historyPast.length > 40) state.historyPast.shift();
  state.historyFuture = [];
}

function applySnapshot(snapJson) {
  try {
    const snap = JSON.parse(snapJson);
    state.presetId = snap.presetId;
    state.keyframes = snap.keyframes;
    state.settings = snap.settings;
    state.selectedKeyframeId = state.keyframes[0]?.id || null;
    persistActiveProjectState();
    render();
  } catch {}
}

function getEngineRenderState() {
  return {
    settings: state.settings,
    preset: getPresetById(state.presetId),
    keyframes: state.keyframes,
    artworkImage: artworkImg,
    backgroundImage: bgImg,
    motionResult: state.motionResult,
    motionMode: state.motionMode,
  };
}

function renderCanvasTo(canvasId, progress) {
  const canvas = document.querySelector(`#${canvasId}`);
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderFrame(ctx, rect.width, rect.height, progress, getEngineRenderState());
}

function renderCanvasesOnce() {
  renderCanvasTo('motion-canvas', state.seek);
  renderCanvasTo('compare-canvas', state.seek);
  renderCanvasTo('export-preview-canvas', state.seek);
}

function stopPlaybackLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function startPlaybackLoop() {
  stopPlaybackLoop();
  const durMs = Math.max(500, (Number(state.settings.duration) || 5) * 1000);
  playStartMs = performance.now() - state.seek * durMs;

  const tick = () => {
    if (!state.playing) return;
    const elapsed = performance.now() - playStartMs;
    state.seek = ((elapsed % durMs) / durMs);
    renderCanvasesOnce();
    updateTimelinePlayhead(state.seek, state.settings.duration, state.settings.fps);
    if (waveOscillator && state.settings.trackPitch) {
      waveOscillator.frequency.value = state.settings.pitch * (1 + Math.sin(state.seek * Math.PI * 2) * 0.12);
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

async function startStudioAudio() {
  if (state.settings.audioMode === 'silent') return;
  try {
    audioContext = audioContext || new AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
    audioDestination = audioContext.createMediaStreamDestination();
    if (state.settings.audioMode === 'upload' && audioElement) {
      if (audioSourceElement !== audioElement) {
        audioSource = audioContext.createMediaElementSource(audioElement);
        audioSourceElement = audioElement;
        audioSource.connect(audioContext.destination);
      }
      audioSource.connect(audioDestination);
      audioElement.currentTime = 0;
      await audioElement.play();
      return;
    }
    waveOscillator = audioContext.createOscillator();
    waveGain = audioContext.createGain();
    const real = new Float32Array([0, 0.7, 0.25, 0.1, 0.04, 0.02]);
    waveOscillator.setPeriodicWave(audioContext.createPeriodicWave(real, new Float32Array(real.length)));
    waveOscillator.frequency.value = state.settings.pitch;
    waveGain.gain.value = 0.065;
    waveOscillator.connect(waveGain);
    waveGain.connect(audioContext.destination);
    waveGain.connect(audioDestination);
    waveOscillator.start();
  } catch {
    toast('Audio preview is unavailable in this browser.');
  }
}

function stopStudioAudio() {
  try {
    audioElement?.pause();
    waveOscillator?.stop();
    audioDestination?.stream.getTracks().forEach((t) => t.stop());
  } catch {}
  waveOscillator = null;
  waveGain = null;
  audioDestination = null;
}

function applyPresetById(presetId, { resetColors = true, saveHistory = true } = {}) {
  const p = getPresetById(presetId);
  if (saveHistory) pushUndoSnapshot();
  state.presetId = p.id;
  state.keyframes = createKeyframesFromPreset(p.id);
  state.selectedKeyframeId = state.keyframes[0]?.id || null;
  state.settings.duration = p.duration;
  state.settings.intensity = p.intensity;
  state.settings.easing = p.easing;
  if (resetColors) {
    state.settings.background = p.background;
    state.settings.strokeColor = p.strokeColor;
    state.settings.accentColor = p.accentColor;
    state.settings.theme = p.strokeTheme || 'motionq';
  }
  state.seek = 0;
  persistActiveProjectState();
}

async function persistActiveProjectState() {
  if (!state.active) return;
  state.active.presetId = state.presetId;
  state.active.motionMode = state.motionMode;
  state.active.studioSettings = { ...state.settings };
  state.active.keyframes = state.keyframes.map((k) => ({ ...k }));
  const saved = await saveProject(state.active);
  const idx = state.projects.findIndex((p) => p.id === saved.id);
  if (idx >= 0) state.projects[idx] = saved;
}

function loadProjectIntoStudio(project) {
  state.active = project;
  state.motionResult = null;
  state.presetId = project.presetId || 'cinematic-reveal';
  state.motionMode = project.motionMode || 'artwork';
  state.settings = { ...DEFAULT_SETTINGS, ...(project.studioSettings || {}) };
  state.keyframes = Array.isArray(project.keyframes) && project.keyframes.length
    ? project.keyframes.map((k) => ({ ...k }))
    : createKeyframesFromPreset(state.presetId);
  state.selectedKeyframeId = state.keyframes[0]?.id || null;
  state.historyPast = [];
  state.historyFuture = [];
  syncArtworkImage();
}

function navLink(path, label) {
  const active = path === '/' ? state.route === '/' : state.route === path || (path === '/design-critic' && state.route === '/doctor');
  return `<a href="${path}" data-route="${path}" class="${active ? 'active' : ''}">${label}</a>`;
}

function renderNav() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  return `
    <nav class="topnav">
      <a class="brand" href="/" data-route="/"><img class="brand-mark" src="${LOGO_SRC}" alt="MotionQ logo"><span>motion<span class="gradient-text">Q</span></span></a>
      <div class="nav-links">
        ${navLink('/', 'Home')}
        ${navLink('/studio', 'Studio')}
        ${navLink('/presets', 'Presets')}
        ${navLink('/director', 'Director')}
        ${navLink('/design-critic', 'Doctor')}
        ${navLink('/projects', 'Projects')}
        ${navLink('/brand-kits', 'Brands')}
      </div>
      <div class="nav-actions">
        <button class="icon-btn" aria-label="Switch theme" data-action="theme">${isDark ? '☼' : '☾'}</button>
        <a class="btn btn-cta" href="/director" data-route="/director">AI Director ↗</a>
        <button class="menu-btn" aria-label="Open navigation" data-action="menu">☰</button>
      </div>
    </nav>
    <div class="mobile-nav" id="mobile-nav">
      ${navLink('/', 'Home')}
      ${navLink('/studio', 'Studio')}
      ${navLink('/presets', 'Presets')}
      ${navLink('/director', 'AI Director')}
      ${navLink('/design-critic', 'Design Doctor')}
      ${navLink('/compare', 'Before & After')}
      ${navLink('/projects', 'My Projects')}
      ${navLink('/brand-kits', 'Brand Kits')}
    </div>
  `;
}

function renderFooter() {
  return `
    <footer class="footer">
      <div class="shell footer-inner">
        <a class="brand" href="/" data-route="/"><img class="brand-mark" src="${LOGO_SRC}" alt=""><span>motion<span class="gradient-text">Q</span></span></a>
        <span>Your designs deserve to move.</span>
        <div class="footer-links">
          <a href="/studio" data-route="/studio">Studio</a>
          <a href="/presets" data-route="/presets">Presets</a>
          <a href="/director" data-route="/director">Director</a>
          <a href="/design-critic" data-route="/design-critic">Doctor</a>
          <a href="/brand-kits" data-route="/brand-kits">Brand Kits</a>
          <a href="/about" data-route="/about">About</a>
        </div>
      </div>
    </footer>
  `;
}

function renderHomePage() {
  return `
    <main>
      <section class="hero">
        <div class="hero-grid"></div>
        <div class="hero-content">
          <div class="hero-kicker"><i class="pulse"></i> AI-POWERED CREATIVE STUDIO</div>
          <h1>Your designs<br>deserve to <span class="gradient-text">move.</span></h1>
          <p class="hero-sub">Analyse, improve, animate, edit, brand, and export static artwork inside one intelligent motion graphics studio.</p>
          <div class="hero-actions">
            <a href="/director" data-route="/director" class="btn btn-primary">✦ Launch AI Director ↗</a>
            <a href="/studio" data-route="/studio" class="btn btn-quiet">Open Motion Studio</a>
          </div>
          <div class="mascot-wrap hero-mascot"><img src="${MASCOT_SRC}" alt="MotionQ mascot waving" fetchpriority="high"></div>
        </div>
        <div class="hero-explore" aria-hidden="true">Explore MotionQ <span>↓</span></div>
      </section>

      <section class="section">
        <div class="shell">
          <div class="story-panel">
            <div class="story-copy">
              <span class="eyebrow">01 — THE BEGINNING</span>
              <h2>Static is only<br>the <span class="gradient-text">starting point.</span></h2>
              <p>Upload a logo, poster, banner, or product shot. MotionQ measures its palette, contrast, and composition, directs three distinct concepts, and animates it live in your browser.</p>
              <a href="/design-critic" data-route="/design-critic" class="btn btn-quiet btn-small" style="align-self:flex-start;margin-top:12px">Try AI Design Doctor ↗</a>
            </div>
            <div class="poster-stage">
              <div class="orbit"></div>
              <div class="float-caption">A STATIC IDEA, READY TO MOVE</div>
              <div class="poster">
                <div class="poster-text"><small>AFTER HOURS · 2026</small><strong>MAKE<br>SOME<br>NOISE.</strong></div>
                <div class="poster-orb"></div>
                <div class="poster-caption">ART · SOUND · MOVEMENT</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section" style="padding-top:32px">
        <div class="shell">
          <div class="section-head">
            <span class="eyebrow">02 — YOUR CREATIVE ECOSYSTEM</span>
            <h2>Every tool a<br><span class="gradient-text">motion studio needs.</span></h2>
          </div>
          <div class="feature-layout">
            <a class="feature-card" href="/director" data-route="/director"><span class="eyebrow">SIGNATURE</span><h3>✦ AI Creative Director</h3><p>Generates 3 tailored animation concepts and includes a conversational assistant that edits your canvas live.</p><span class="badge">6-step workflow →</span></a>
            <a class="feature-card" href="/presets" data-route="/presets"><span class="eyebrow">20 PRESETS</span><h3>◈ Motion Preset Library</h3><p>Cinematic, Futuristic, Creative, and Minimal presets wired directly into the live keyframe &amp; FX engine.</p><span class="badge">Browse library →</span></a>
            <a class="feature-card" href="/design-critic" data-route="/design-critic"><span class="eyebrow">10 METRICS</span><h3>✚ AI Design Doctor</h3><p>Real OpenCV pixel analysis + optional Gemini Vision critique covering contrast, balance, harmony, and hierarchy.</p><span class="badge">Diagnose artwork →</span></a>
            <a class="feature-card" href="/compare" data-route="/compare"><span class="eyebrow">VISUAL PROOF</span><h3>⇄ Before &amp; After Studio</h3><p>Compare static source and animated result with side-by-side, split-screen, and interactive draggable slider.</p><span class="badge">Compare now →</span></a>
            <a class="feature-card" href="/brand-kits" data-route="/brand-kits"><span class="eyebrow">IDENTITY</span><h3>◩ AI Brand Kits</h3><p>Extract real HEX palettes via OpenCV K-means, edit swatches, get font pairings, and apply brand styling anywhere.</p><span class="badge">Manage brands →</span></a>
            <a class="feature-card" href="/studio" data-route="/studio"><span class="eyebrow">SOCIAL EXPORT</span><h3>↗ Export Studio</h3><p>7 platform presets (Reels, Shorts, YouTube, LinkedIn) with accurate offscreen 720p/1080p/4K MP4 &amp; WebM rendering.</p><span class="badge">Open editor →</span></a>
          </div>
        </div>
      </section>

      <section class="section" style="padding-top:32px">
        <div class="shell creator">
          <div class="creator-card"><div class="creator-initials">VS</div><span class="creator-label">VAIBHAV SHAW · CREATOR</span></div>
          <div class="creator-copy">
            <span class="eyebrow">03 — ABOUT THE CREATOR</span>
            <h2>Made with a<br><span class="gradient-text">creative itch.</span></h2>
            <p>I’m Vaibhav Shaw. MotionQ explores what happens when graphic design, real image intelligence, and motion graphics live in one seamless studio.</p>
            <div class="pill-row"><span class="pill">Graphic design</span><span class="pill">Creative AI</span><span class="pill">Motion graphics</span></div>
            <a href="/about" data-route="/about" class="btn btn-quiet btn-small">More about MotionQ ↗</a>
          </div>
        </div>
      </section>

      <section class="final-cta">
        <div class="mascot-wrap"><img src="${MASCOT_SRC}" alt="MotionQ mascot" loading="lazy"></div>
        <span class="eyebrow">THE NEXT FRAME IS YOURS</span>
        <h2>Your creativity.<br><span class="gradient-text">Without limits.</span></h2>
        <a class="btn btn-primary" href="/studio" data-route="/studio" style="margin-top:12px">Start creating ↗</a>
      </section>
    </main>
  `;
}

function renderAboutPage() {
  return `
    <main class="app-shell">
      <div class="shell">
        <div class="creator" style="padding-top:40px">
          <div class="creator-card" style="height:360px"><div class="creator-initials" style="width:165px;height:165px;font-size:52px">VS</div><span class="creator-label">VAIBHAV SHAW · CREATOR</span></div>
          <div class="creator-copy">
            <span class="eyebrow">ABOUT MOTIONQ</span>
            <h1 style="font-size:clamp(38px,5.5vw,64px);line-height:.98;letter-spacing:-.06em;margin:10px 0 14px">Design is a<br><span class="gradient-text">moving target.</span></h1>
            <p>MotionQ brings together OpenCV computer vision, FFT epicycles, keyframed motion presets, social export pipelines, and optional Gemini Vision art direction so static designs can come alive in seconds.</p>
            <div class="pill-row"><span class="pill">OpenCV + NumPy</span><span class="pill">Canvas 2D Engine</span><span class="pill">FFmpeg MP4</span><span class="pill">Gemini Vision</span></div>
            <a class="btn btn-primary" href="/studio" data-route="/studio">Open Motion Studio ↗</a>
          </div>
        </div>
      </div>
    </main>
  `;
}

function renderExportTab() {
  const preset = SOCIAL_EXPORT_PRESETS.find((p) => p.id === state.exportPresetId) || SOCIAL_EXPORT_PRESETS[3];
  const dims = dimensionsFor(state.settings.aspect || preset.aspect, state.settings.resolutionTier || '1080p');
  const estMb = estimateFileSizeMB(dims.width, dims.height, state.settings.fps, state.settings.duration, state.settings.quality, state.settings.format);
  const mp4Ok = Boolean(state.serverStatus?.ffmpeg);

  return `
    <div class="workspace-grid">
      <section class="panel" style="display:grid;gap:14px">
        <div class="canvas-top">
          <div>
            <div class="panel-title">Social Media Export Presets</div>
            <p class="panel-sub">Renders offscreen at the exact target resolution, aspect ratio, and frame rate.</p>
          </div>
          <span class="badge badge-blue">${dims.width}×${dims.height} · ${state.settings.fps} fps</span>
        </div>

        <div class="export-preset-grid">
          ${SOCIAL_EXPORT_PRESETS.map((p) => `
            <button type="button" class="export-preset-card ${p.id === state.exportPresetId ? 'selected' : ''}" data-action="export-preset" data-value="${p.id}">
              <strong>${esc(p.platform)}</strong>
              <span>${p.aspect} · ${p.format.toUpperCase()}</span>
              <span style="color:var(--text)">${p.width}×${p.height}</span>
            </button>
          `).join('')}
        </div>

        <div class="canvas-area" data-aspect="${state.settings.aspect}" style="max-height:360px">
          <canvas id="export-preview-canvas"></canvas>
        </div>

        ${state.exportBusy || state.exportProgress > 0 ? `
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px">
              <span>${esc(state.exportLabel || 'Exporting…')}</span>
              <strong>${state.exportProgress}%</strong>
            </div>
            <div class="progress-bar"><i style="width:${state.exportProgress}%"></i></div>
          </div>
        ` : ''}
        ${state.exportError ? `<div class="error-notice"><strong>Export error:</strong> ${esc(state.exportError)}</div>` : ''}
      </section>

      <aside class="side-stack">
        <section class="panel" style="display:grid;gap:6px">
          <div class="panel-title">Render Settings</div>
          <label class="control-label">Aspect Ratio</label>
          <select class="select" id="aspect-select">
            <option value="16:9" ${state.settings.aspect === '16:9' ? 'selected' : ''}>16:9 Landscape</option>
            <option value="9:16" ${state.settings.aspect === '9:16' ? 'selected' : ''}>9:16 Vertical (Reels / Shorts)</option>
            <option value="1:1" ${state.settings.aspect === '1:1' ? 'selected' : ''}>1:1 Square</option>
          </select>

          <label class="control-label">Resolution</label>
          <select class="select" id="export-tier">
            <option value="720p" ${state.settings.resolutionTier === '720p' ? 'selected' : ''}>720p HD</option>
            <option value="1080p" ${state.settings.resolutionTier === '1080p' ? 'selected' : ''}>1080p Full HD</option>
            <option value="4k" ${state.settings.resolutionTier === '4k' ? 'selected' : ''}>4K Ultra HD (browser dependent)</option>
          </select>

          <label class="control-label">Frame Rate</label>
          <select class="select" id="export-fps">
            <option value="24" ${state.settings.fps === 24 ? 'selected' : ''}>24 FPS (Cinematic)</option>
            <option value="30" ${state.settings.fps === 30 ? 'selected' : ''}>30 FPS (Standard)</option>
            <option value="60" ${state.settings.fps === 60 ? 'selected' : ''}>60 FPS (Smooth)</option>
          </select>

          <div class="range-row"><span>Duration</span><output id="exp-dur-out">${state.settings.duration}s</output></div>
          <input type="range" min="2" max="120" step="0.5" value="${state.settings.duration}" data-studio="duration" />

          <label class="control-label">Output Format</label>
          <select class="select" id="export-format">
            <option value="mp4" ${state.settings.format === 'mp4' ? 'selected' : ''} ${!mp4Ok ? 'disabled' : ''}>MP4 (H.264 + AAC) ${mp4Ok ? '· FFmpeg ready' : '· FFmpeg unavailable'}</option>
            <option value="webm" ${state.settings.format === 'webm' || !mp4Ok ? 'selected' : ''}>WebM (Browser native)</option>
          </select>

          <label class="control-label">Quality Profile</label>
          <select class="select" id="export-quality">
            ${Object.entries(QUALITY_PROFILES).map(([k, v]) => `<option value="${k}" ${state.settings.quality === k ? 'selected' : ''}>${v.label} (CRF ${v.crf})</option>`).join('')}
          </select>

          <div class="background-controls">
            <label class="stroke-picker">Background <input type="color" id="bg-color" value="${esc(state.settings.background)}" /></label>
            <span class="muted" style="font-size:11px">Est. size: ~${estMb} MB</span>
          </div>

          <div class="btn-group" style="margin-top:14px">
            <button class="btn btn-primary" style="flex:1" data-action="export-video" ${state.exportBusy ? 'disabled' : ''}>${state.exportBusy ? 'Exporting…' : `Export ${state.settings.format.toUpperCase()} (${dims.width}×${dims.height})`}</button>
            ${state.exportBusy ? `<button class="btn btn-danger btn-small" data-action="export-cancel">Cancel</button>` : ''}
          </div>
          <button class="btn btn-quiet btn-small" style="width:100%;margin-top:6px" data-action="export-frame">Export PNG Still (${dims.width}×${dims.height})</button>
          <p class="studio-hint">Note: Browser MediaRecorder renders in real time; 4K 60fps may take longer on slower GPUs.</p>
        </section>
      </aside>
    </div>
  `;
}

function renderStudioPage() {
  const preset = getPresetById(state.presetId);
  const tab = state.studioTab || 'editor';
  const tabs = [
    ['editor', 'Animation Editor'],
    ['presets', 'Motion Presets'],
    ['assistant', 'AI Assistant'],
    ['compare', 'Before & After'],
    ['export', 'Export'],
  ];

  const tabBar = `
    <div class="workspace-tabs">
      ${tabs.map(([id, label]) => `<button type="button" class="workspace-tab ${tab === id ? 'active' : ''}" data-action="studio-tab" data-value="${id}">${label}</button>`).join('')}
    </div>
  `;

  let bodyHtml = '';
  if (tab === 'compare') {
    bodyHtml = renderComparePanel(state, false);
  } else if (tab === 'export') {
    bodyHtml = renderExportTab();
  } else {
    const rightSidebar =
      tab === 'presets'
        ? renderPresetCompactDrawer(state)
        : tab === 'assistant'
        ? `<section class="panel" style="display:grid;gap:12px">${renderAssistantChat(state, true)}<p class="studio-hint">Commands immediately update your live canvas preset, duration, intensity, colors, or aspect ratio.</p></section>`
        : `
          <section class="panel">
            <div class="panel-title">Project &amp; Layer</div>
            <label class="control-label">Active project</label>
            <select class="select" id="project-select">
              ${state.projects.map((p) => `<option value="${esc(p.id)}" ${state.active?.id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
            <label class="control-label">Animation Engine Mode</label>
            <select class="select" id="motion-mode">
              <option value="artwork" ${state.motionMode === 'artwork' ? 'selected' : ''}>Direct Artwork Motion (Instant FX)</option>
              <option value="line-art" ${state.motionMode === 'line-art' ? 'selected' : ''}>OpenCV Line-Art Drawing Paths</option>
              <option value="epicycles" ${state.motionMode === 'epicycles' ? 'selected' : ''}>NumPy FFT Fourier Epicycles</option>
            </select>
            ${state.motionMode !== 'artwork' ? `
              ${state.motionMode === 'epicycles' ? `
                <div class="range-row"><span>Fourier harmonics</span><output id="epicycleCount-out">${state.settings.epicycleCount}</output></div>
                <input type="range" min="16" max="512" step="16" value="${state.settings.epicycleCount}" data-studio="epicycleCount" />
                <div class="range-row"><span>Detail sensitivity</span><output id="detail-out">${state.settings.detail}</output></div>
                <input type="range" min="1" max="10" step="1" value="${state.settings.detail}" data-studio="detail" />
                <div class="range-row"><span>Final hold</span><output id="hold-out">${state.settings.hold}s</output></div>
                <input type="range" min="0" max="10" step="0.5" value="${state.settings.hold}" data-studio="hold" />
                <label class="check-row"><input type="checkbox" id="epicycle-original-colors" ${state.settings.epicycleOriginalColors !== false ? 'checked' : ''} /> Use original artwork colours</label>
                <label class="check-row"><input type="checkbox" id="epicycle-reveal-original" ${state.settings.epicycleRevealOriginal ? 'checked' : ''} /> Fade in original image on hold</label>
              ` : `
                <div class="range-row"><span>Detail</span><output id="detail-out">${state.settings.detail}</output></div>
                <input type="range" min="1" max="10" step="1" value="${state.settings.detail}" data-studio="detail" />
                <div class="range-row"><span>Smoothness</span><output id="smoothness-out">${state.settings.smoothness}</output></div>
                <input type="range" min="1" max="10" step="1" value="${state.settings.smoothness}" data-studio="smoothness" />
              `}
              <button class="btn btn-primary btn-small" style="width:100%;margin-top:10px" data-action="generate-motion" ${state.motionBusy ? 'disabled' : ''}>
                ${state.motionBusy ? 'Processing with OpenCV…' : 'Generate Trace Geometry ↗'}
              </button>
              ${state.motionResult?.mode === 'epicycles' && state.motionResult?.contourCount ? `<p class="studio-hint">${state.motionResult.contourCount} contours · ${state.motionResult.totalTerms} FFT terms extracted.</p>` : ''}
              ${state.motionError ? `<div class="error-notice" style="margin-top:8px">${esc(state.motionError)}</div>` : ''}
            ` : ''}
          </section>

          <section class="panel">
            <div class="panel-title">Motion Controls</div>
            <div class="control-label">Active preset <a href="/presets" data-route="/presets" style="color:#a78bfa">Browse all 20 →</a></div>
            <select class="select" id="studio-preset-select">
              ${MOTION_PRESETS.map((p) => `<option value="${p.id}" ${p.id === state.presetId ? 'selected' : ''}>${esc(p.category)} · ${esc(p.name)}</option>`).join('')}
            </select>
            <div class="range-row"><span>Duration</span><output id="duration-out">${state.settings.duration}s</output></div>
            <input type="range" min="2" max="120" step="0.5" value="${state.settings.duration}" data-studio="duration" />
            <div class="range-row"><span>Motion intensity</span><output id="intensity-out">${state.settings.intensity}%</output></div>
            <input type="range" min="10" max="100" value="${state.settings.intensity}" data-studio="intensity" />
            <label class="control-label">Canvas Aspect Ratio</label>
            <select class="select" id="aspect-select">
              <option value="16:9" ${state.settings.aspect === '16:9' ? 'selected' : ''}>16:9 Landscape</option>
              <option value="1:1" ${state.settings.aspect === '1:1' ? 'selected' : ''}>1:1 Square</option>
              <option value="9:16" ${state.settings.aspect === '9:16' ? 'selected' : ''}>9:16 Vertical Reel</option>
            </select>
            <div class="background-controls">
              <label class="stroke-picker">Primary <input id="stroke-color" type="color" value="${esc(state.settings.strokeColor)}" /></label>
              <label class="stroke-picker">Accent <input id="accent-color" type="color" value="${esc(state.settings.accentColor)}" /></label>
              <label class="stroke-picker">BG <input id="bg-color" type="color" value="${esc(state.settings.background)}" /></label>
            </div>
            <div class="btn-group" style="margin-top:10px">
              <button class="btn btn-quiet btn-xs" data-action="background-upload">BG image</button>
              <button class="btn btn-quiet btn-xs" data-action="preset-reset">Reset preset</button>
            </div>
          </section>

          <section class="panel">
            <div class="panel-title">Audio &amp; Overlay</div>
            <div class="audio-mode-row">
              <button class="filter-chip ${state.settings.audioMode === 'wave' ? 'selected' : ''}" data-action="audio-mode" data-value="wave">Wavetable</button>
              <button class="filter-chip ${state.settings.audioMode === 'upload' ? 'selected' : ''}" data-action="audio-upload">Upload</button>
              <button class="filter-chip ${state.settings.audioMode === 'silent' ? 'selected' : ''}" data-action="audio-mode" data-value="silent">Silent</button>
            </div>
            ${state.settings.audioMode === 'wave' ? `<div class="range-row"><span>Fundamental pitch</span><output id="pitch-out">${state.settings.pitch} Hz</output></div><input type="range" min="40" max="440" value="${state.settings.pitch}" data-studio="pitch" />` : ''}
            <label class="control-label">Watermark (optional)</label>
            <input class="text-input" id="watermark" placeholder="@yourhandle" value="${esc(state.settings.watermark)}" />
            <label class="check-row"><input type="checkbox" id="brand-watermark" ${state.settings.brandWatermark ? 'checked' : ''} /> Show MotionQ badge</label>
            ${state.motionMode === 'epicycles' ? `<label class="check-row"><input type="checkbox" id="latex-overlay" ${state.settings.latexOverlay ? 'checked' : ''} /> LaTeX formula overlay</label><label class="check-row"><input type="checkbox" id="visible-circles" ${state.settings.visibleCircles ? 'checked' : ''} /> Visible Fourier circles</label>` : ''}
          </section>
        `;

    bodyHtml = `
      <div class="workspace-grid">
        <section class="panel canvas-panel">
          <div class="canvas-top">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="panel-title">Live Motion Preview</span>
              <span class="badge">${esc(preset.name)}</span>
              <span class="badge badge-blue">${state.motionMode === 'artwork' ? 'DIRECT FX' : state.motionMode === 'line-art' ? 'LINE ART' : 'EPICYCLES'}</span>
            </div>
            <span class="muted" style="font-size:11.5px">${state.active ? esc(state.active.name) : 'No project selected'}</span>
          </div>
          <div class="canvas-area" id="studio-canvas" data-aspect="${esc(state.settings.aspect)}">
            <canvas id="motion-canvas"></canvas>
          </div>
          <div class="canvas-actions">
            <div class="btn-group">
              <button class="btn btn-quiet btn-small" data-action="upload">${state.active?.image ? 'Replace artwork' : 'Upload design'}</button>
              <button class="btn btn-quiet btn-small" data-action="save">Save project</button>
            </div>
            <div class="btn-group">
              <button class="btn btn-quiet btn-small" data-action="studio-tab" data-value="compare">⇄ Compare</button>
              <button class="btn btn-primary btn-small" data-action="studio-tab" data-value="export">Export ↗</button>
            </div>
          </div>
          ${renderTimeline({
            settings: state.settings,
            keyframes: state.keyframes,
            selectedKeyframeId: state.selectedKeyframeId,
            timelineZoom: state.timelineZoom,
            seek: state.seek,
            playing: state.playing,
            motionMode: state.motionMode,
            canUndo: state.historyPast.length > 0,
            canRedo: state.historyFuture.length > 0,
          })}
        </section>
        <aside class="side-stack">${rightSidebar}</aside>
      </div>
    `;
  }

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / CREATIVE STUDIO</span>
            <h1>Give it a new <span class="gradient-text">dimension.</span></h1>
            <p>Presets, keyframes, live FX, AI assistant, Before &amp; After comparison, and social media exports in one unified workspace.</p>
          </div>
          <div class="head-actions">
            <a class="btn btn-quiet btn-small" href="/design-critic" data-route="/design-critic">✚ Design Doctor</a>
            <a class="btn btn-primary btn-small" href="/director" data-route="/director">✦ AI Director</a>
          </div>
        </div>
        ${tabBar}
        ${bodyHtml}
      </div>
    </main>
  `;
}

function renderComparePage() {
  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / BEFORE &amp; AFTER STUDIO</span>
            <h1>Static to <span class="gradient-text">animated.</span></h1>
            <p>Drag the comparison handle, switch to side-by-side or split-screen, or view in fullscreen.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-quiet btn-small" data-action="upload">${state.active?.image ? 'Replace artwork' : 'Upload design'}</button>
            <a class="btn btn-primary btn-small" href="/studio" data-route="/studio">Edit in Studio ↗</a>
          </div>
        </div>
        ${renderComparePanel(state, true)}
      </div>
    </main>
  `;
}

function render() {
  const titles = {
    '/': 'Your designs deserve to move',
    '/studio': 'Motion Studio',
    '/presets': 'Motion Preset Library',
    '/director': 'AI Creative Director',
    '/redesign': 'AI Creative Director',
    '/design-critic': 'AI Design Doctor',
    '/doctor': 'AI Design Doctor',
    '/compare': 'Before & After Studio',
    '/projects': 'My Projects',
    '/brand-kits': 'AI Brand Kits',
    '/about': 'About',
  };
  document.title = 'MotionQ — ' + (titles[state.route] || titles['/']);

  let pageHtml = '';
  switch (state.route) {
    case '/studio': pageHtml = renderStudioPage(); break;
    case '/presets': pageHtml = renderPresetsPage(state); break;
    case '/director':
    case '/redesign': pageHtml = renderDirectorPage(state); break;
    case '/design-critic':
    case '/doctor': pageHtml = renderDoctorPage(state); break;
    case '/compare': pageHtml = renderComparePage(); break;
    case '/projects': pageHtml = renderProjectsPage(state); break;
    case '/brand-kits': pageHtml = renderBrandKitsPage(state); break;
    case '/about': pageHtml = renderAboutPage(); break;
    default: pageHtml = renderHomePage();
  }

  appEl.innerHTML = renderNav() + pageHtml + renderFooter();
  bind();
  updateHeroScroll();
  requestAnimationFrame(renderCanvasesOnce);
  if (state.playing) startPlaybackLoop();
}

function go(path) {
  if (state.route === path) return;
  history.pushState({}, '', path);
  state.route = path;
  if (path !== '/studio' && path !== '/compare') {
    state.playing = false;
    stopPlaybackLoop();
    stopStudioAudio();
  }
  render();
  window.scrollTo(0, 0);
}

function updateHeroScroll() {
  const hero = document.querySelector('.hero');
  const mascot = document.querySelector('.hero-mascot');
  const label = document.querySelector('.hero-explore');
  if (!hero || !mascot || !label) return;
  const progress = Math.max(0, Math.min(1, window.scrollY / (hero.offsetHeight * 0.72)));
  mascot.style.setProperty('--hero-scale', (1.06 - progress * 0.5).toFixed(3));
  label.style.opacity = String(Math.max(0, Math.min(1, (progress - 0.12) * 3.2)));
}
window.addEventListener('scroll', updateHeroScroll, { passive: true });
window.addEventListener('resize', () => { updateHeroScroll(); renderCanvasesOnce(); });

function bind() {
  document.querySelectorAll('[data-route]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const p = a.getAttribute('href');
      if (!p || p.startsWith('http') || p === '#') return;
      e.preventDefault();
      document.querySelector('#mobile-nav')?.classList.remove('open');
      go(p);
    });
  });

  document.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', handleAction);
  });

  // Timeline binding
  if (document.querySelector('#smart-timeline')) {
    bindTimeline(appEl, {
      setSeek: (t) => {
        state.seek = t;
        if (state.playing) {
          state.playing = false;
          stopPlaybackLoop();
          stopStudioAudio();
        }
        updateTimelinePlayhead(t, state.settings.duration, state.settings.fps);
        renderCanvasesOnce();
      },
      selectKeyframe: (id) => {
        state.selectedKeyframeId = id;
        render();
      },
      moveKeyframe: (id, t, commit) => {
        const kf = state.keyframes.find((k) => k.id === id);
        if (!kf) return;
        if (t !== null) {
          kf.time = Math.max(0, Math.min(1, t));
          renderCanvasesOnce();
        }
        if (commit) {
          pushUndoSnapshot();
          state.keyframes.sort((a, b) => a.time - b.time);
          persistActiveProjectState();
          render();
        }
      },
      updateSelectedKeyframe: (field, value) => {
        const kf = state.keyframes.find((k) => k.id === state.selectedKeyframeId);
        if (!kf) return;
        pushUndoSnapshot();
        if (field === 'time') {
          kf.time = Math.max(0, Math.min(1, value / Math.max(0.5, state.settings.duration)));
          state.keyframes.sort((a, b) => a.time - b.time);
        } else if (field === 'easing') {
          kf.easing = value;
        } else {
          kf[field] = value;
        }
        persistActiveProjectState();
        render();
      },
    });
  }

  // Compare slider binding
  if (document.querySelector('#ba-divider')) {
    bindCompareSlider(appEl, {
      setCompareSplit: (pct) => { state.compareSplit = pct; },
      getCompareSplit: () => state.compareSplit,
    });
  }

  // Assistant chat form
  document.querySelector('#assistant-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.querySelector('#assistant-input');
    const msg = input?.value.trim();
    if (!msg) return;
    input.value = '';
    await sendAssistantMessage(msg);
  });

  // Studio selects & sliders
  document.querySelector('#project-select')?.addEventListener('change', (e) => {
    const found = state.projects.find((p) => p.id === e.target.value);
    if (found) { loadProjectIntoStudio(found); render(); }
  });
  document.querySelector('#studio-preset-select')?.addEventListener('change', (e) => {
    applyPresetById(e.target.value);
    render();
    toast(`Applied ${getPresetById(e.target.value).name}`);
  });
  document.querySelector('#motion-mode')?.addEventListener('change', (e) => {
    state.motionMode = e.target.value;
    state.motionResult = null;
    persistActiveProjectState();
    render();
  });
  document.querySelector('#aspect-select')?.addEventListener('change', (e) => {
    state.settings.aspect = e.target.value;
    persistActiveProjectState();
    render();
  });
  document.querySelector('#export-tier')?.addEventListener('change', (e) => {
    state.settings.resolutionTier = e.target.value;
    render();
  });
  document.querySelector('#export-fps')?.addEventListener('change', (e) => {
    state.settings.fps = Number(e.target.value) || 30;
    render();
  });
  document.querySelector('#export-format')?.addEventListener('change', (e) => {
    state.settings.format = e.target.value;
    render();
  });
  document.querySelector('#export-quality')?.addEventListener('change', (e) => {
    state.settings.quality = e.target.value;
    render();
  });
  document.querySelector('#director-goal')?.addEventListener('input', (e) => {
    state.directorGoal = e.target.value;
  });

  document.querySelectorAll('[data-studio]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.studio;
      const val = Number(input.value);
      state.settings[key] = val;
      const out = document.querySelector(`#${key}-out`) || (key === 'duration' ? document.querySelector('#exp-dur-out') : null);
      if (out) out.textContent = key === 'duration' || key === 'hold' ? `${val}s` : key === 'intensity' ? `${val}%` : key === 'pitch' ? `${val} Hz` : val;
      if (key === 'pitch' && waveOscillator) waveOscillator.frequency.value = val;
      renderCanvasesOnce();
    });
    input.addEventListener('change', () => persistActiveProjectState());
  });

  ['bg-color', 'stroke-color', 'accent-color'].forEach((id) => {
    document.querySelector(`#${id}`)?.addEventListener('input', (e) => {
      if (id === 'bg-color') state.settings.background = e.target.value;
      if (id === 'stroke-color') { state.settings.strokeColor = e.target.value; state.settings.theme = 'custom'; }
      if (id === 'accent-color') state.settings.accentColor = e.target.value;
      renderCanvasesOnce();
    });
    document.querySelector(`#${id}`)?.addEventListener('change', () => persistActiveProjectState());
  });

  document.querySelector('#watermark')?.addEventListener('input', (e) => {
    state.settings.watermark = e.target.value;
    renderCanvasesOnce();
  });
  document.querySelector('#brand-watermark')?.addEventListener('change', (e) => {
    state.settings.brandWatermark = e.target.checked;
    persistActiveProjectState();
    renderCanvasesOnce();
  });
  document.querySelector('#latex-overlay')?.addEventListener('change', (e) => {
    state.settings.latexOverlay = e.target.checked;
    renderCanvasesOnce();
  });
  document.querySelector('#visible-circles')?.addEventListener('change', (e) => {
    state.settings.visibleCircles = e.target.checked;
    renderCanvasesOnce();
  });
  document.querySelector('#epicycle-original-colors')?.addEventListener('change', (e) => {
    state.settings.epicycleOriginalColors = e.target.checked;
    persistActiveProjectState();
    renderCanvasesOnce();
  });
  document.querySelector('#epicycle-reveal-original')?.addEventListener('change', (e) => {
    state.settings.epicycleRevealOriginal = e.target.checked;
    persistActiveProjectState();
    renderCanvasesOnce();
  });

  // Brand kit color editors
  document.querySelectorAll('[data-brand-color]').forEach((input) => {
    input.addEventListener('change', async () => {
      const [kitId, role] = input.dataset.brandColor.split(':');
      const kit = state.brandKits.find((k) => k.id === kitId);
      if (!kit) return;
      kit.colors = { ...(kit.colors || {}), [role]: input.value.toUpperCase() };
      await saveBrandKit(kit);
      toast(`Updated ${role} colour to ${input.value.toUpperCase()}`);
      render();
    });
  });

  // Projects gallery controls
  document.querySelector('#search-projects')?.addEventListener('input', (e) => {
    state.projectQuery = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const next = document.querySelector('#search-projects');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  });
  document.querySelector('#sort-projects')?.addEventListener('change', (e) => {
    state.projectSort = e.target.value;
    render();
  });
  document.querySelectorAll('[data-proj-move]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const p = state.projects.find((x) => x.id === sel.dataset.projMove);
      if (!p) return;
      p.folder = sel.value;
      await saveProject(p);
      toast(sel.value ? `Moved to "${sel.value}"` : 'Removed from folder');
      render();
    });
  });
}

async function handleAction(e) {
  const btn = e.currentTarget;
  const action = btn.dataset.action;
  const val = btn.dataset.value;
  const idx = Number(btn.dataset.index);

  switch (action) {
    case 'theme': {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('motionq.theme', next);
      render();
      break;
    }
    case 'menu':
      document.querySelector('#mobile-nav')?.classList.toggle('open');
      break;
    case 'upload':
      document.querySelector('#file-input').click();
      break;
    case 'background-upload':
      document.querySelector('#background-input').click();
      break;
    case 'audio-upload':
      document.querySelector('#audio-input').click();
      break;
    case 'audio-mode':
      state.settings.audioMode = val;
      stopStudioAudio();
      persistActiveProjectState();
      render();
      break;
    case 'studio-tab':
      state.studioTab = val;
      if (state.route !== '/studio') go('/studio');
      else render();
      break;
    case 'play':
      if (state.playing) {
        state.playing = false;
        stopPlaybackLoop();
        stopStudioAudio();
      } else {
        state.playing = true;
        await startStudioAudio();
        startPlaybackLoop();
      }
      render();
      break;
    case 'replay':
      state.seek = 0;
      state.playing = true;
      startPlaybackLoop();
      render();
      break;
    case 'reset-play':
      state.playing = false;
      state.seek = 0;
      stopPlaybackLoop();
      stopStudioAudio();
      render();
      break;
    case 'tl-step-back': {
      state.playing = false;
      stopPlaybackLoop();
      const step = 1 / Math.max(1, state.settings.duration * state.settings.fps);
      state.seek = Math.max(0, state.seek - step);
      updateTimelinePlayhead(state.seek, state.settings.duration, state.settings.fps);
      renderCanvasesOnce();
      break;
    }
    case 'tl-step-fwd': {
      state.playing = false;
      stopPlaybackLoop();
      const step = 1 / Math.max(1, state.settings.duration * state.settings.fps);
      state.seek = Math.min(1, state.seek + step);
      updateTimelinePlayhead(state.seek, state.settings.duration, state.settings.fps);
      renderCanvasesOnce();
      break;
    }
    case 'tl-zoom-in':
      state.timelineZoom = Math.min(4, Math.round((state.timelineZoom + 0.5) * 10) / 10);
      render();
      break;
    case 'tl-zoom-out':
      state.timelineZoom = Math.max(1, Math.round((state.timelineZoom - 0.5) * 10) / 10);
      render();
      break;
    case 'kf-add': {
      pushUndoSnapshot();
      const id = safeId('kf');
      state.keyframes.push({ id, time: Number(state.seek.toFixed(3)), x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, easing: state.settings.easing || 'easeInOut' });
      state.keyframes.sort((a, b) => a.time - b.time);
      state.selectedKeyframeId = id;
      persistActiveProjectState();
      render();
      break;
    }
    case 'kf-dup': {
      const src = state.keyframes.find((k) => k.id === state.selectedKeyframeId);
      if (!src) break;
      pushUndoSnapshot();
      const copy = { ...src, id: safeId('kf'), time: Math.min(1, src.time + 0.08) };
      state.keyframes.push(copy);
      state.keyframes.sort((a, b) => a.time - b.time);
      state.selectedKeyframeId = copy.id;
      persistActiveProjectState();
      render();
      break;
    }
    case 'kf-del': {
      if (state.keyframes.length <= 1) break;
      pushUndoSnapshot();
      state.keyframes = state.keyframes.filter((k) => k.id !== state.selectedKeyframeId);
      state.selectedKeyframeId = state.keyframes[0]?.id || null;
      persistActiveProjectState();
      render();
      break;
    }
    case 'undo':
      if (!state.historyPast.length) break;
      state.historyFuture.push(JSON.stringify({ presetId: state.presetId, keyframes: state.keyframes, settings: state.settings }));
      applySnapshot(state.historyPast.pop());
      break;
    case 'redo':
      if (!state.historyFuture.length) break;
      state.historyPast.push(JSON.stringify({ presetId: state.presetId, keyframes: state.keyframes, settings: state.settings }));
      applySnapshot(state.historyFuture.pop());
      break;
    case 'preset-filter':
      state.presetFilter = val;
      render();
      break;
    case 'preset-fav': {
      e.stopPropagation();
      const set = new Set(state.favoritePresets);
      if (set.has(val)) set.delete(val);
      else set.add(val);
      state.favoritePresets = [...set];
      await saveMeta('favoritePresets', state.favoritePresets);
      render();
      break;
    }
    case 'apply-preset':
      applyPresetById(val);
      state.playing = true;
      toast(`Applied ${getPresetById(val).name}`);
      render();
      break;
    case 'apply-preset-open':
      applyPresetById(val);
      state.studioTab = 'editor';
      state.playing = true;
      go('/studio');
      toast(`Applied ${getPresetById(val).name}`);
      break;
    case 'preset-reset':
      applyPresetById(state.presetId);
      render();
      toast('Preset reset to defaults.');
      break;
    case 'generate-motion':
      await runPythonMotion();
      break;
    case 'save':
      if (!state.active) { toast('Upload a design first.'); break; }
      state.active.status = 'Motion saved';
      await persistActiveProjectState();
      toast('Project saved to browser IndexedDB.');
      break;
    case 'compare-mode':
      state.compareMode = val;
      render();
      break;
    case 'compare-reset':
      state.compareSplit = 50;
      render();
      break;
    case 'compare-fullscreen': {
      const stage = document.querySelector('#ba-stage');
      if (stage?.requestFullscreen) stage.requestFullscreen().catch(() => toast('Fullscreen unavailable.'));
      break;
    }
    case 'doctor-run':
      await runDesignDoctor();
      break;
    case 'doctor-toggle-sugg':
      state.doctorShowSuggestions = !state.doctorShowSuggestions;
      render();
      break;
    case 'doctor-apply-rec': {
      const rec = state.active?.critique?.recommendations?.[idx];
      if (!rec?.applyPatch) break;
      applyPatchToStudio(rec.applyPatch);
      toast(`Applied suggestion: ${rec.title}`);
      break;
    }
    case 'doctor-apply-palette': {
      const combo = state.active?.critique?.colorCombos?.[idx];
      if (!combo?.colors?.length) break;
      pushUndoSnapshot();
      state.settings.background = combo.colors[0];
      state.settings.strokeColor = combo.colors[1] || state.settings.strokeColor;
      state.settings.accentColor = combo.colors[2] || state.settings.accentColor;
      await persistActiveProjectState();
      toast(`Applied "${combo.name}" palette to Studio.`);
      break;
    }
    case 'doctor-improve': {
      const report = state.active?.critique;
      if (!report) break;
      const topMotion = report.suggestedMotionStyles?.[0]?.presetId;
      if (topMotion) applyPresetById(topMotion);
      if (report.cv?.roles) {
        state.settings.strokeColor = report.cv.roles.primary;
        state.settings.accentColor = report.cv.roles.accent;
      }
      state.active.status = 'Improved with Doctor';
      await persistActiveProjectState();
      state.studioTab = 'editor';
      state.playing = true;
      go('/studio');
      toast('Applied Design Doctor styling non-destructively.');
      break;
    }
    case 'brand-new':
      state.pendingLogoKitId = null;
      document.querySelector('#brand-logo-input').click();
      break;
    case 'brand-from-active':
      if (state.active?.image) await extractBrandFromDataUrl(state.active.image, `${state.active.name} Kit`);
      break;
    case 'brand-replace-logo':
      state.pendingLogoKitId = val;
      document.querySelector('#brand-logo-input').click();
      break;
    case 'brand-apply': {
      const kit = state.brandKits.find((k) => k.id === val);
      if (!kit) break;
      state.activeBrandKitId = kit.id;
      await saveMeta('activeBrandKitId', kit.id);
      if (kit.recommendedPresets?.[0]) applyPresetById(kit.recommendedPresets[0], { resetColors: false });
      state.settings.strokeColor = kit.colors.primary;
      state.settings.accentColor = kit.colors.accent;
      state.settings.background = kit.colors.background;
      if (state.active) state.active.brandKitId = kit.id;
      await persistActiveProjectState();
      state.studioTab = 'editor';
      go('/studio');
      toast(`Applied "${kit.name}" brand colours to Studio.`);
      break;
    }
    case 'apply-brand-preset': {
      const [kitId, presetId] = val.split(':');
      const kit = state.brandKits.find((k) => k.id === kitId);
      applyPresetById(presetId, { resetColors: false });
      if (kit) {
        state.settings.strokeColor = kit.colors.primary;
        state.settings.accentColor = kit.colors.accent;
        state.settings.background = kit.colors.background;
      }
      go('/studio');
      break;
    }
    case 'brand-rename': {
      const kit = state.brandKits.find((k) => k.id === val);
      if (!kit) break;
      showPromptModal('Rename Brand Kit', 'Brand kit name', kit.name, async (name) => {
        kit.name = name;
        await saveBrandKit(kit);
        render();
      });
      break;
    }
    case 'brand-delete': {
      const kit = state.brandKits.find((k) => k.id === val);
      if (!kit) break;
      showConfirmModal('Delete Brand Kit?', `Remove "${kit.name}" from this browser?`, async () => {
        await removeBrandKit(kit.id);
        state.brandKits = state.brandKits.filter((k) => k.id !== kit.id);
        render();
        toast('Brand Kit deleted.');
      });
      break;
    }
    case 'copy-hex':
      navigator.clipboard?.writeText(val).then(() => toast(`Copied ${val}`));
      break;
    case 'director-run':
      await runCreativeDirector();
      break;
    case 'director-choose': {
      const concept = state.active?.directorConcepts?.concepts?.[idx];
      if (!concept) break;
      state.chosenConceptId = concept.id;
      applyPresetById(concept.presetId, { resetColors: false });
      state.settings.duration = concept.duration;
      state.settings.intensity = concept.intensity;
      state.settings.aspect = concept.aspect || state.settings.aspect;
      if (concept.colorTreatment) {
        state.settings.background = concept.colorTreatment.background;
        state.settings.strokeColor = concept.colorTreatment.strokeColor;
        state.settings.accentColor = concept.colorTreatment.accentColor;
      }
      if (state.active) {
        state.active.type = 'Director';
        state.active.status = `Directed: ${concept.title}`;
      }
      await persistActiveProjectState();
      state.studioTab = 'editor';
      state.playing = true;
      go('/studio');
      toast(`Opened "${concept.title}" in Studio.`);
      break;
    }
    case 'chat-quick':
      await sendAssistantMessage(val);
      break;
    case 'export-preset': {
      const p = SOCIAL_EXPORT_PRESETS.find((x) => x.id === val);
      if (!p) break;
      state.exportPresetId = p.id;
      state.settings.aspect = p.aspect;
      state.settings.fps = p.fps;
      if (state.serverStatus?.ffmpeg) state.settings.format = p.format;
      render();
      break;
    }
    case 'export-video':
      await handleVideoExport();
      break;
    case 'export-cancel':
      state.exportAbort?.abort();
      break;
    case 'export-frame':
      try {
        await exportStillFrame(getEngineRenderState(), {
          aspect: state.settings.aspect,
          resolutionTier: state.settings.resolutionTier,
          progress: state.seek,
          filename: state.active?.name || 'motionq-frame',
        });
        toast('PNG still exported.');
      } catch (err) {
        toast(err.message);
      }
      break;
    case 'proj-filter': state.projectFilter = val; render(); break;
    case 'proj-folder-filter': state.projectFolder = val; render(); break;
    case 'proj-view': state.projectView = val; render(); break;
    case 'proj-new-folder':
      showPromptModal('Create Folder', 'Folder name', '', async (name) => {
        if (!state.folders.includes(name)) {
          state.folders.push(name);
          await saveMeta('folders', state.folders);
          render();
          toast(`Created folder "${name}".`);
        }
      });
      break;
    case 'proj-open': {
      const p = state.projects.find((x) => x.id === val);
      if (!p) break;
      loadProjectIntoStudio(p);
      state.studioTab = 'editor';
      go('/studio');
      break;
    }
    case 'proj-fav': {
      const p = state.projects.find((x) => x.id === val);
      if (!p) break;
      p.favorite = !p.favorite;
      await saveProject(p);
      render();
      break;
    }
    case 'proj-rename': {
      const p = state.projects.find((x) => x.id === val);
      if (!p) break;
      showPromptModal('Rename Project', 'Project name', p.name, async (name) => {
        p.name = name;
        await saveProject(p);
        render();
      });
      break;
    }
    case 'proj-dup': {
      const p = state.projects.find((x) => x.id === val);
      if (!p) break;
      const copy = await saveProject({ ...p, id: safeId('proj'), name: `${p.name} copy`, createdAt: new Date().toISOString() });
      state.projects.unshift(copy);
      render();
      toast('Project duplicated.');
      break;
    }
    case 'proj-delete': {
      const p = state.projects.find((x) => x.id === val);
      if (!p) break;
      showConfirmModal('Delete Project?', `Permanently delete "${p.name}" from this browser?`, async () => {
        await removeProject(p.id);
        state.projects = state.projects.filter((x) => x.id !== p.id);
        if (state.active?.id === p.id) state.active = state.projects[0] || null;
        syncArtworkImage();
        render();
        toast('Project deleted.');
      });
      break;
    }
  }
}

function applyPatchToStudio(patch) {
  pushUndoSnapshot();
  if (patch.presetId) applyPresetById(patch.presetId, { resetColors: false, saveHistory: false });
  if (patch.duration) state.settings.duration = Number(patch.duration);
  if (patch.intensity) state.settings.intensity = Number(patch.intensity);
  if (patch.easing) state.settings.easing = patch.easing;
  if (patch.aspect) state.settings.aspect = patch.aspect;
  if (patch.fps) state.settings.fps = Number(patch.fps);
  if (patch.strokeColor) state.settings.strokeColor = patch.strokeColor;
  if (patch.accentColor) state.settings.accentColor = patch.accentColor;
  if (patch.background) state.settings.background = patch.background;
  if (patch.resolution === '1080x1920') { state.settings.aspect = '9:16'; state.settings.resolutionTier = '1080p'; }
  if (patch.resolution === '1920x1080') { state.settings.aspect = '16:9'; state.settings.resolutionTier = '1080p'; }
  if (patch.resolution === '1080x1080') { state.settings.aspect = '1:1'; state.settings.resolutionTier = '1080p'; }
  persistActiveProjectState();
  render();
}

async function runPythonMotion() {
  if (!state.active?.image) { toast('Upload an image first.'); return; }
  state.motionBusy = true;
  state.motionError = '';
  render();
  try {
    const raster = await ensureRasterDataUrl(state.active.image, 1024);
    const res = await fetch('/api/motion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: state.motionMode,
        image: raster,
        drawing_mode: state.settings.drawingMode,
        detail: state.settings.detail,
        smoothness: state.settings.smoothness,
        outline_count: state.settings.outlines,
        inline_count: state.settings.inlines,
        epicycle_count: state.settings.epicycleCount,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.detail || 'Could not process geometry.');
    state.motionResult = data;
    state.playing = true;
    state.seek = 0;
    toast(`Generated ${state.motionMode} trace!`);
  } catch (err) {
    state.motionError = err.message || 'Image processor unavailable.';
  }
  state.motionBusy = false;
  render();
}

async function runDesignDoctor() {
  if (!state.active?.image) { toast('Upload a design first.'); return; }
  state.doctorBusy = true;
  state.doctorError = '';
  const category = document.querySelector('#doctor-category')?.value || 'graphic design';
  const audience = document.querySelector('#doctor-audience')?.value || '';
  render();
  try {
    const raster = await ensureRasterDataUrl(state.active.image, 1024);
    const res = await fetch('/api/doctor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: raster, category, audience }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.detail || 'Design Doctor failed.');
    state.active.critique = data;
    state.active.status = `Doctor: ${data.overallScore}/100`;
    await persistActiveProjectState();
  } catch (err) {
    state.doctorError = err.message;
  }
  state.doctorBusy = false;
  render();
}

async function extractBrandFromDataUrl(dataUrl, suggestedName) {
  state.brandBusy = true;
  state.brandError = '';
  render();
  try {
    const raster = await ensureRasterDataUrl(dataUrl, 960);
    const res = await fetch('/api/brand-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: raster }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.detail || 'Brand extraction failed.');
    const kit = await saveBrandKit({
      id: safeId('brand'),
      name: suggestedName || 'Extracted Brand Kit',
      logo: dataUrl,
      colors: data.roles,
      palette: data.palette,
      typography: data.typography,
      mood: data.mood,
      visualStyle: data.visualStyle,
      description: data.description,
      recommendedPresets: data.recommendedPresets,
    });
    state.brandKits.unshift(kit);
    state.activeBrandKitId = kit.id;
    toast(`Created Brand Kit "${kit.name}".`);
  } catch (err) {
    state.brandError = err.message;
  }
  state.brandBusy = false;
  render();
}

async function runCreativeDirector() {
  if (!state.active?.image) { toast('Upload a design first.'); return; }
  state.directorBusy = true;
  state.directorError = '';
  render();
  try {
    const raster = await ensureRasterDataUrl(state.active.image, 1024);
    const res = await fetch('/api/director', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: raster, goal: state.directorGoal || '' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.detail || 'Director failed.');
    state.active.directorConcepts = data;
    state.chosenConceptId = null;
    await persistActiveProjectState();
  } catch (err) {
    state.directorError = err.message;
  }
  state.directorBusy = false;
  render();
}

async function sendAssistantMessage(message) {
  state.chatMessages.push({ role: 'user', text: message });
  state.chatBusy = true;
  render();
  try {
    const res = await fetch('/api/director/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Assistant could not respond.');
    if (data.patch) applyPatchToStudio(data.patch);
    state.chatMessages.push({ role: 'assistant', text: data.reply || 'Updated your animation settings.' });
  } catch (err) {
    state.chatMessages.push({ role: 'assistant', text: err.message || 'Assistant unavailable.' });
  }
  state.chatBusy = false;
  render();
  const log = document.querySelector('#chat-log');
  if (log) log.scrollTop = log.scrollHeight;
}

async function handleVideoExport() {
  state.exportBusy = true;
  state.exportProgress = 2;
  state.exportError = '';
  state.exportLabel = 'Starting offscreen renderer…';
  state.exportAbort = new AbortController();
  render();
  try {
    const result = await renderAndExportVideo(
      getEngineRenderState(),
      {
        aspect: state.settings.aspect,
        resolutionTier: state.settings.resolutionTier,
        fps: state.settings.fps,
        duration: state.settings.duration,
        format: state.settings.format,
        quality: state.settings.quality,
        background: state.settings.background,
        filename: state.active?.name || 'motionq-reel',
      },
      (p) => {
        state.exportProgress = p.percent;
        state.exportLabel = p.label;
        const bar = document.querySelector('.progress-bar i');
        if (bar) bar.style.width = `${p.percent}%`;
        const lbl = document.querySelector('.progress-bar')?.previousElementSibling;
        if (lbl) {
          lbl.querySelector('span').textContent = p.label;
          lbl.querySelector('strong').textContent = `${p.percent}%`;
        }
      },
      state.exportAbort.signal
    );
    if (state.active) {
      state.active.status = `Exported ${result.format.toUpperCase()} (${result.width}×${result.height})`;
      await saveProject(state.active);
    }
    toast(`Exported ${result.filename}`);
  } catch (err) {
    state.exportError = err.message || 'Export failed.';
  }
  state.exportBusy = false;
  state.exportAbort = null;
  render();
}

// File inputs
document.querySelector('#file-input').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 20 * 1024 * 1024) { toast('File is over 20 MB. Try a smaller image.'); return; }
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(f.type)) {
    toast('Use a PNG, JPG, WebP, or SVG file.');
    return;
  }
  let dataUrl;
  if (f.type === 'image/svg+xml') {
    const raw = await f.text();
    if (/<script|on\w+\s*=|javascript:|<foreignObject/i.test(raw)) {
      toast('This SVG contains unsupported active content.');
      return;
    }
    dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(raw);
  } else {
    dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  }
  const dims = await getImageDimensions(dataUrl);
  const thumb = await makeThumbnail(dataUrl);
  const created = await saveProject({
    id: safeId('proj'),
    name: f.name.replace(/\.[^.]+$/, '') || 'Untitled design',
    type: 'Motion',
    status: 'Ready to animate',
    image: dataUrl,
    imageMeta: dims ? { ...dims, mime: f.type, sizeBytes: f.size } : null,
    thumbnail: thumb,
    presetId: state.presetId,
    motionMode: 'artwork',
    studioSettings: { ...state.settings },
    keyframes: state.keyframes,
    createdAt: new Date().toISOString(),
  });
  state.projects.unshift(created);
  loadProjectIntoStudio(created);
  state.playing = state.route === '/studio' || state.route === '/compare';
  render();
  toast('Artwork uploaded & saved to IndexedDB.');
});

document.querySelector('#background-input').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f || f.size > 20 * 1024 * 1024) return;
  const r = new FileReader();
  r.onload = () => {
    bgImg = new Image();
    bgImg.onload = () => { state.settings.backgroundMode = 'image'; renderCanvasesOnce(); toast('Background image applied.'); };
    bgImg.src = r.result;
  };
  r.readAsDataURL(f);
});

document.querySelector('#audio-input').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f || !f.type.startsWith('audio/')) return;
  if (audioElement) { audioElement.pause(); URL.revokeObjectURL(audioElement.src); }
  audioFile = f;
  audioFileName = f.name;
  audioElement = new Audio(URL.createObjectURL(f));
  audioElement.loop = true;
  state.settings.audioMode = 'upload';
  render();
  toast(`Audio loaded: ${audioFileName}`);
});

document.querySelector('#brand-logo-input').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 20 * 1024 * 1024) { toast('Image must be under 20 MB.'); return; }
  const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  if (state.pendingLogoKitId) {
    const kit = state.brandKits.find((k) => k.id === state.pendingLogoKitId);
    state.pendingLogoKitId = null;
    if (kit) {
      kit.logo = dataUrl;
      await saveBrandKit(kit);
      render();
      toast('Brand logo updated.');
      return;
    }
  }
  await extractBrandFromDataUrl(dataUrl, f.name.replace(/\.[^.]+$/, '') || 'Brand Kit');
});

window.addEventListener('popstate', () => {
  state.route = location.pathname;
  state.playing = false;
  stopPlaybackLoop();
  render();
});

// Boot sequence
(async function boot() {
  render();
  try {
    const loaded = await initStorage();
    state.projects = loaded.projects;
    state.brandKits = loaded.brandKits;
    state.favoritePresets = loaded.favoritePresets;
    state.folders = loaded.folders;
    state.storageMode = loaded.storageMode;
    if (state.projects.length) loadProjectIntoStudio(state.projects[0]);
  } catch {}
  try {
    const res = await fetch('/api/status');
    if (res.ok) {
      state.serverStatus = await res.json();
      if (!state.serverStatus.ffmpeg) state.settings.format = 'webm';
    }
  } catch {}
  render();
})();
