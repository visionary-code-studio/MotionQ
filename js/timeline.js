// Smart Timeline & Keyframe Editor
import { EASING_LIST } from './engine.js';
import { esc } from './utils.js';

export function formatTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${ms}`;
}

export function renderTimeline(state) {
  const duration = Number(state.settings.duration) || 5;
  const fps = Number(state.settings.fps) || 30;
  const zoom = Number(state.timelineZoom) || 1;
  const seek = Math.max(0, Math.min(1, Number(state.seek) || 0));
  const currentSec = seek * duration;
  const keyframes = Array.isArray(state.keyframes) ? state.keyframes : [];
  const selectedId = state.selectedKeyframeId || (keyframes[0]?.id ?? null);
  const selectedKf = keyframes.find((k) => k.id === selectedId) || null;

  const tickCount = Math.max(4, Math.min(12, Math.round(5 * zoom)));
  const ticks = [];
  for (let i = 0; i <= tickCount; i++) {
    ticks.push(`<span>${((duration * i) / tickCount).toFixed(1)}s</span>`);
  }

  const pct = (seek * 100).toFixed(3);
  const dots = keyframes
    .map((k) => {
      const left = (Math.max(0, Math.min(1, k.time)) * 100).toFixed(2);
      const isSel = k.id === selectedId;
      return `<button type="button" class="kf-dot ${isSel ? 'selected' : ''}" data-kf-id="${esc(k.id)}" style="left:${left}%" title="Keyframe @ ${(k.time * duration).toFixed(2)}s (${esc(k.easing || 'easeInOut')})"></button>`;
    })
    .join('');

  const inspector = selectedKf
    ? `<div class="kf-inspector">
        <label>Time (s)<input type="number" step="0.05" min="0" max="${duration}" data-kf-edit="time" value="${(selectedKf.time * duration).toFixed(2)}" /></label>
        <label>Pos X (px)<input type="number" step="2" min="-300" max="300" data-kf-edit="x" value="${Math.round(selectedKf.x ?? 0)}" /></label>
        <label>Pos Y (px)<input type="number" step="2" min="-300" max="300" data-kf-edit="y" value="${Math.round(selectedKf.y ?? 0)}" /></label>
        <label>Scale<input type="number" step="0.05" min="0.2" max="3" data-kf-edit="scale" value="${Number(selectedKf.scale ?? 1).toFixed(2)}" /></label>
        <label>Rotate (°)<input type="number" step="1" min="-180" max="180" data-kf-edit="rotation" value="${Math.round(selectedKf.rotation ?? 0)}" /></label>
        <label>Opacity<input type="number" step="0.05" min="0" max="1" data-kf-edit="opacity" value="${Number(selectedKf.opacity ?? 1).toFixed(2)}" /></label>
        <label style="grid-column:span 2">Easing curve
          <select data-kf-edit="easing">
            ${EASING_LIST.map((e) => `<option value="${e.id}" ${(selectedKf.easing || 'easeInOut') === e.id ? 'selected' : ''}>${e.label}</option>`).join('')}
          </select>
        </label>
        <div class="btn-group" style="grid-column:span 4;justify-content:flex-end">
          <button type="button" class="btn btn-quiet btn-xs" data-action="kf-add">＋ Add at playhead</button>
          <button type="button" class="btn btn-quiet btn-xs" data-action="kf-dup">Duplicate</button>
          <button type="button" class="btn btn-danger btn-xs" data-action="kf-del" ${keyframes.length <= 1 ? 'disabled' : ''}>Delete</button>
        </div>
      </div>`
    : `<div class="canvas-actions"><span class="muted" style="font-size:11.5px">No keyframes yet.</span><button type="button" class="btn btn-quiet btn-xs" data-action="kf-add">＋ Add keyframe</button></div>`;

  return `
    <div class="timeline-card" id="smart-timeline">
      <div class="timeline-toolbar">
        <div class="btn-group">
          <button type="button" class="btn btn-quiet btn-xs" data-action="tl-step-back" title="Previous frame">◀|</button>
          <button type="button" class="btn btn-primary btn-xs" data-action="play">${state.playing ? '❚❚ Pause' : '▶ Play'}</button>
          <button type="button" class="btn btn-quiet btn-xs" data-action="tl-step-fwd" title="Next frame">|▶</button>
          <button type="button" class="btn btn-quiet btn-xs" data-action="reset-play" title="Jump to start">↺</button>
        </div>
        <div class="timeline-meta">
          <span id="tl-timecode">${formatTimecode(currentSec)} / ${formatTimecode(duration)}</span>
          <span>${fps} fps</span>
          <span>F${Math.round(currentSec * fps)}</span>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-quiet btn-xs" data-action="undo" ${state.canUndo ? '' : 'disabled'} title="Undo">↶ Undo</button>
          <button type="button" class="btn btn-quiet btn-xs" data-action="redo" ${state.canRedo ? '' : 'disabled'} title="Redo">↷ Redo</button>
          <button type="button" class="btn btn-quiet btn-xs" data-action="tl-zoom-out" title="Zoom out">－</button>
          <span class="badge">${zoom.toFixed(1)}×</span>
          <button type="button" class="btn btn-quiet btn-xs" data-action="tl-zoom-in" title="Zoom in">＋</button>
        </div>
      </div>

      <div class="timeline-scroll">
        <div class="timeline-inner" style="width:${Math.round(zoom * 100)}%">
          <div class="tl-ruler" id="tl-ruler">${ticks.join('')}</div>
          <div class="tl-track-row">
            <span class="tl-label">Transform</span>
            <div class="tl-lane" id="tl-kf-lane">
              ${dots}
              <div class="tl-playhead" id="tl-playhead-1" style="left:${pct}%"></div>
            </div>
          </div>
          <div class="tl-track-row">
            <span class="tl-label">${state.motionMode === 'line-art' ? 'Pen Paths' : state.motionMode === 'epicycles' ? 'Epicycles' : 'Artwork'}</span>
            <div class="tl-lane" data-tl-scrub="1">
              <div class="tl-clip artwork"></div>
              <div class="tl-playhead" id="tl-playhead-2" style="left:${pct}%"></div>
            </div>
          </div>
          <div class="tl-track-row">
            <span class="tl-label">FX / Glow</span>
            <div class="tl-lane" data-tl-scrub="1">
              <div class="tl-clip fx"></div>
              <div class="tl-playhead" id="tl-playhead-3" style="left:${pct}%"></div>
            </div>
          </div>
          <div class="tl-track-row">
            <span class="tl-label">Audio</span>
            <div class="tl-lane" data-tl-scrub="1">
              <div class="tl-clip audio" style="opacity:${state.settings.audioMode === 'silent' ? '0.15' : '0.62'}"></div>
              <div class="tl-playhead" id="tl-playhead-4" style="left:${pct}%"></div>
            </div>
          </div>
        </div>
      </div>
      ${inspector}
    </div>
  `;
}

export function bindTimeline(root, ctx) {
  const scrubFromClientX = (el, clientX) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    ctx.setSeek(t);
  };

  root.querySelectorAll('#tl-ruler, [data-tl-scrub]').forEach((el) => {
    let dragging = false;
    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      el.setPointerCapture(e.pointerId);
      scrubFromClientX(el, e.clientX);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      scrubFromClientX(el, e.clientX);
    });
    el.addEventListener('pointerup', () => { dragging = false; });
  });

  const lane = root.querySelector('#tl-kf-lane');
  if (lane) {
    lane.addEventListener('pointerdown', (e) => {
      const dot = e.target.closest('[data-kf-id]');
      if (!dot) {
        scrubFromClientX(lane, e.clientX);
        return;
      }
      e.stopPropagation();
      const kfId = dot.dataset.kfId;
      ctx.selectKeyframe(kfId);
      let moved = false;
      dot.setPointerCapture(e.pointerId);
      const onMove = (mv) => {
        const rect = lane.getBoundingClientRect();
        if (!rect.width) return;
        moved = true;
        const t = Math.max(0, Math.min(1, (mv.clientX - rect.left) / rect.width));
        dot.style.left = `${(t * 100).toFixed(2)}%`;
        ctx.moveKeyframe(kfId, t, false);
      };
      const onUp = () => {
        dot.removeEventListener('pointermove', onMove);
        dot.removeEventListener('pointerup', onUp);
        if (moved) ctx.moveKeyframe(kfId, null, true);
      };
      dot.addEventListener('pointermove', onMove);
      dot.addEventListener('pointerup', onUp);
    });
  }

  root.querySelectorAll('[data-kf-edit]').forEach((input) => {
    input.addEventListener('change', () => {
      const field = input.dataset.kfEdit;
      ctx.updateSelectedKeyframe(field, field === 'easing' ? input.value : Number(input.value));
    });
  });
}

export function updateTimelinePlayhead(seek, duration, fps) {
  const pct = `${(Math.max(0, Math.min(1, seek)) * 100).toFixed(3)}%`;
  for (let i = 1; i <= 4; i++) {
    const el = document.querySelector(`#tl-playhead-${i}`);
    if (el) el.style.left = pct;
  }
  const tc = document.querySelector('#tl-timecode');
  if (tc) tc.textContent = `${formatTimecode(seek * duration)} / ${formatTimecode(duration)}`;
  const meta = document.querySelector('.timeline-meta span:last-child');
  if (meta) meta.textContent = `F${Math.round(seek * duration * fps)}`;
}
