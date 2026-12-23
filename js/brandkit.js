// AI Brand Kit — Extract real palette & identity profile via OpenCV K-means, edit, save, reuse
import { esc } from './utils.js';
import { getPresetById } from './presets.js';

export function renderBrandKitsPage(state) {
  const kits = state.brandKits || [];
  const busy = state.brandBusy;
  const err = state.brandError;
  const activeKitId = state.activeBrandKitId;

  const cards = kits.length
    ? kits
        .map((kit) => {
          const isActive = kit.id === activeKitId;
          const colors = kit.colors || {};
          const roleOrder = [
            ['primary', 'Primary'],
            ['secondary', 'Secondary'],
            ['accent', 'Accent'],
            ['background', 'Background'],
          ];
          const swatches = roleOrder
            .map(([role, label]) => {
              const hex = colors[role] || '#8B5CF6';
              return `
                <div class="palette-chip">
                  <div class="palette-swatch" style="background:${esc(hex)}" title="Click to edit ${label}">
                    <input type="color" value="${esc(hex)}" data-brand-color="${esc(kit.id)}:${role}" aria-label="${label} color" />
                  </div>
                  <span style="cursor:pointer" data-action="copy-hex" data-value="${esc(hex)}" title="Copy HEX">${esc(hex)}</span>
                  <small>${label}</small>
                </div>
              `;
            })
            .join('');

          const presetsHtml = (kit.recommendedPresets || [])
            .slice(0, 3)
            .map((pid) => {
              const p = getPresetById(pid);
              return `<button class="filter-chip" data-action="apply-brand-preset" data-value="${esc(kit.id)}:${esc(p.id)}">${esc(p.name)}</button>`;
            })
            .join('');

          return `
            <article class="brand-card ${isActive ? 'active' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <strong style="font:600 16px 'Space Grotesk',sans-serif">${esc(kit.name)}</strong>
                <span class="badge">${esc(kit.mood || 'Custom')}</span>
              </div>
              <div class="brand-logo-box">
                ${kit.logo ? `<img src="${kit.logo}" alt="${esc(kit.name)} logo" />` : `<span class="muted" style="font-size:12px">No logo uploaded</span>`}
              </div>
              <div class="palette-strip">${swatches}</div>
              <div style="font-size:12px;line-height:1.5;color:var(--muted)">
                <strong style="color:var(--text)">Style:</strong> ${esc(kit.visualStyle || 'Modern visual identity')}<br />
                <strong style="color:var(--text)">Typography recs:</strong> ${esc((kit.typography?.pairings || ['Space Grotesk + DM Sans']).slice(0, 2).join(' · '))}
              </div>
              <p class="studio-hint" style="margin:0">${esc(kit.typography?.note || 'Fonts are style-matched recommendations, not exact font recognition.')}</p>
              <div style="display:flex;gap:6px;flex-wrap:wrap">${presetsHtml}</div>
              <div class="project-actions" style="border-top:1px solid var(--line);padding-top:10px">
                <button class="btn btn-primary btn-xs" data-action="brand-apply" data-value="${esc(kit.id)}">Apply to Studio ↗</button>
                <button class="btn btn-quiet btn-xs" data-action="brand-replace-logo" data-value="${esc(kit.id)}">Replace logo</button>
                <button class="btn btn-quiet btn-xs" data-action="brand-rename" data-value="${esc(kit.id)}">Rename</button>
                <button class="btn btn-danger btn-xs" data-action="brand-delete" data-value="${esc(kit.id)}">Delete</button>
              </div>
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state" style="grid-column:1/-1">
        <div class="upload-glyph">◈</div>
        <strong>Create your first AI Brand Kit</strong>
        <p>Upload a brand logo, poster, or marketing graphic to extract dominant HEX colors, visual style, typography pairings, and matched motion presets.</p>
        <button class="btn btn-primary" data-action="brand-new">Upload logo / artwork ↗</button>
      </div>`;

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / AI BRAND KITS</span>
            <h1>Your identity, <span class="gradient-text">in motion.</span></h1>
            <p>Extract real HEX palettes via OpenCV K-means clustering, manage multiple Brand Kits, and reuse colours across every animation.</p>
          </div>
          <div class="head-actions">
            ${state.active?.image ? `<button class="btn btn-quiet btn-small" data-action="brand-from-active" ${busy ? 'disabled' : ''}>Extract from active artwork</button>` : ''}
            <button class="btn btn-primary btn-small" data-action="brand-new" ${busy ? 'disabled' : ''}>${busy ? 'Extracting…' : '＋ New Brand Kit'}</button>
          </div>
        </div>
        ${err ? `<div class="error-notice" style="margin-bottom:14px"><strong>Extraction error:</strong> ${esc(err)}</div>` : ''}
        ${busy ? `<div class="panel" style="display:flex;align-items:center;gap:12px;margin-bottom:14px"><span class="spinner"></span><span>Analysing pixels with OpenCV K-means clustering to extract primary, secondary, accent, and background colours…</span></div>` : ''}
        <div class="brand-grid">${cards}</div>
      </div>
    </main>
  `;
}
