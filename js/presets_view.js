// Motion Preset Library Page & Compact Studio Drawer
import { MOTION_PRESETS, PRESET_CATEGORIES } from './presets.js';
import { esc } from './utils.js';

export function renderPresetsPage(state) {
  const cat = state.presetFilter || 'All';
  const favs = new Set(state.favoritePresets || []);
  const activeId = state.presetId;

  const list = MOTION_PRESETS.filter((p) => {
    if (cat === 'Favorites') return favs.has(p.id);
    if (cat === 'All') return true;
    return p.category === cat;
  });

  const chips = [...PRESET_CATEGORIES, 'Favorites']
    .map((c) => `<button class="filter-chip ${cat === c ? 'selected' : ''}" data-action="preset-filter" data-value="${c}">${c === 'Favorites' ? `★ Favorites (${favs.size})` : c}</button>`)
    .join('');

  const cards = list.length
    ? list
        .map((p) => {
          const isFav = favs.has(p.id);
          const isSel = p.id === activeId;
          return `
            <article class="preset-card ${isSel ? 'selected' : ''}">
              <div class="preset-preview" style="background:${p.previewGradient}">
                <span class="preset-cat-tag">${esc(p.category)}</span>
                <button class="fav-btn ${isFav ? 'active' : ''}" data-action="preset-fav" data-value="${esc(p.id)}" title="${isFav ? 'Remove favourite' : 'Add to favourites'}">${isFav ? '★' : '☆'}</button>
                <div class="preset-preview-shape">
                  ${state.active?.image ? `<img src="${state.active.image}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:9px" />` : 'Q'}
                </div>
              </div>
              <div class="preset-body">
                <h3>${esc(p.name)}</h3>
                <p>${esc(p.description)}</p>
                <div class="preset-meta">
                  <span>⏱ ${p.duration}s</span>
                  <span>⚡ ${p.intensity}%</span>
                  <span>${esc(p.easing)}</span>
                </div>
                <div class="muted" style="font-size:10.5px">Best for: ${esc(p.bestFor)}</div>
                <button class="btn ${isSel ? 'btn-quiet' : 'btn-primary'} btn-small" data-action="apply-preset-open" data-value="${esc(p.id)}">${isSel ? 'Active · Open Studio ↗' : 'Apply Preset ↗'}</button>
              </div>
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state" style="grid-column:1/-1"><strong>No presets in this category yet.</strong><p>Star your favourite presets to save them here.</p></div>`;

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / MOTION PRESET LIBRARY</span>
            <h1>20 ready-to-use <span class="gradient-text">motions.</span></h1>
            <p>Every preset drives the live MotionQ animation engine with real keyframes, easing curves, lighting, and visual effects — while preserving your original artwork.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-quiet btn-small" data-action="upload">${state.active?.image ? 'Replace artwork' : 'Upload design'}</button>
            <a class="btn btn-primary btn-small" href="/studio" data-route="/studio">Open Studio ↗</a>
          </div>
        </div>
        <div class="filter-row">${chips}</div>
        <div class="preset-library-grid">${cards}</div>
      </div>
    </main>
  `;
}

export function renderPresetCompactDrawer(state) {
  const cat = state.presetFilter || 'All';
  const favs = new Set(state.favoritePresets || []);
  const list = MOTION_PRESETS.filter((p) => (cat === 'Favorites' ? favs.has(p.id) : cat === 'All' ? true : p.category === cat));
  return `
    <section class="panel" style="display:grid;gap:10px">
      <div class="panel-title">Motion Presets (${list.length})</div>
      <div class="filter-row" style="margin:0">
        ${['All', 'Cinematic', 'Futuristic', 'Creative', 'Minimal', 'Favorites']
          .map((c) => `<button class="filter-chip ${cat === c ? 'selected' : ''}" data-action="preset-filter" data-value="${c}" style="padding:5px 9px;font-size:10.5px">${c === 'Favorites' ? '★' : c}</button>`)
          .join('')}
      </div>
      <div class="preset-compact-grid">
        ${list
          .map((p) => `
            <button class="preset-mini ${p.id === state.presetId ? 'selected' : ''}" data-action="apply-preset" data-value="${esc(p.id)}">
              <strong>${esc(p.name)}</strong>
              <small>${esc(p.category)} · ${p.duration}s · ${p.intensity}%</small>
            </button>
          `)
          .join('')}
      </div>
    </section>
  `;
}
