// Before & After Studio — Side-by-side, Split-screen, Interactive Draggable Slider
import { esc } from './utils.js';

export function renderComparePanel(state, standalone = false) {
  const imgUrl = state.active?.image || '';
  const dims = state.active?.imageMeta
    ? `${state.active.imageMeta.width}×${state.active.imageMeta.height} px`
    : 'Static source';
  const mode = state.compareMode || 'slider';
  const split = Number.isFinite(state.compareSplit) ? state.compareSplit : 50;

  let bodyHtml = '';
  if (!imgUrl) {
    bodyHtml = `
      <div class="empty-state">
        <div class="upload-glyph">⇄</div>
        <strong>Upload a design to compare Before &amp; After</strong>
        <p>See your original static artwork side by side with the live MotionQ animated output.</p>
        <button class="btn btn-primary btn-small" data-action="upload">Upload artwork</button>
      </div>
    `;
  } else if (mode === 'side') {
    bodyHtml = `
      <div class="ba-side-grid" id="ba-stage">
        <div class="ba-stage-card">
          <div class="canvas-top"><span class="panel-title">Original Design</span><span class="badge">${esc(dims)}</span></div>
          <div class="ba-frame"><span class="ba-label">ORIGINAL</span><img src="${imgUrl}" alt="Original static artwork" /></div>
        </div>
        <div class="ba-stage-card">
          <div class="canvas-top"><span class="panel-title">Animated Result</span><span class="badge badge-blue">${esc(state.preset.name)}</span></div>
          <div class="ba-frame"><span class="ba-label right">ANIMATED</span><canvas id="compare-canvas"></canvas></div>
        </div>
      </div>
    `;
  } else if (mode === 'split') {
    bodyHtml = `
      <div class="ba-split-wrap" id="ba-stage">
        <div class="ba-split-half"><span class="ba-label">ORIGINAL · ${esc(dims)}</span><img src="${imgUrl}" alt="Original static artwork" /></div>
        <div class="ba-split-half"><span class="ba-label right">ANIMATED</span><canvas id="compare-canvas"></canvas></div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="ba-slider-wrap" id="ba-stage">
        <canvas id="compare-canvas"></canvas>
        <div class="ba-before-clip" id="ba-clip" style="clip-path:inset(0 ${100 - split}% 0 0)">
          <img src="${imgUrl}" alt="Original static artwork" />
        </div>
        <div class="ba-divider" id="ba-divider" style="left:${split}%" role="slider" tabindex="0" aria-label="Before and after comparison slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(split)}">
          <div class="ba-handle">⇄</div>
        </div>
        <span class="ba-label">ORIGINAL · ${esc(dims)}</span>
        <span class="ba-label right">ANIMATED</span>
      </div>
    `;
  }

  return `
    <section class="panel" style="display:grid;gap:14px">
      <div class="canvas-top">
        <div>
          <div class="panel-title">Before &amp; After Studio</div>
          <p class="panel-sub">${standalone ? 'Compare your original static design against the live animated result.' : 'Instant visual proof of static-to-motion transformation.'}</p>
        </div>
        <div class="ba-modes">
          <button type="button" class="filter-chip ${mode === 'slider' ? 'selected' : ''}" data-action="compare-mode" data-value="slider">Slider</button>
          <button type="button" class="filter-chip ${mode === 'side' ? 'selected' : ''}" data-action="compare-mode" data-value="side">Side-by-side</button>
          <button type="button" class="filter-chip ${mode === 'split' ? 'selected' : ''}" data-action="compare-mode" data-value="split">Split-screen</button>
        </div>
      </div>
      ${bodyHtml}
      <div class="canvas-actions">
        <div class="btn-group">
          <button type="button" class="btn btn-primary btn-small" data-action="play">${state.playing ? '❚❚ Pause' : '▶ Play'}</button>
          <button type="button" class="btn btn-quiet btn-small" data-action="replay">↺ Replay</button>
          <button type="button" class="btn btn-quiet btn-small" data-action="compare-reset">Reset slider</button>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-quiet btn-small" data-action="compare-fullscreen">⛶ Fullscreen</button>
          <button type="button" class="btn btn-primary btn-small" data-action="studio-tab" data-value="export">Download result ↗</button>
        </div>
      </div>
    </section>
  `;
}

export function bindCompareSlider(root, ctx) {
  const stage = root.querySelector('#ba-stage');
  const divider = root.querySelector('#ba-divider');
  const clip = root.querySelector('#ba-clip');
  if (!stage || !divider || !clip) return;

  const setSplit = (pct) => {
    const clamped = Math.max(0, Math.min(100, pct));
    clip.style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
    divider.style.left = `${clamped}%`;
    divider.setAttribute('aria-valuenow', String(Math.round(clamped)));
    ctx.setCompareSplit(clamped);
  };

  let dragging = false;
  const fromEvent = (e) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    setSplit(((e.clientX - rect.left) / rect.width) * 100);
  };
  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    stage.setPointerCapture(e.pointerId);
    fromEvent(e);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    fromEvent(e);
  });
  stage.addEventListener('pointerup', () => { dragging = false; });

  divider.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') setSplit((ctx.getCompareSplit() || 50) - 5);
    if (e.key === 'ArrowRight') setSplit((ctx.getCompareSplit() || 50) + 5);
  });
}
