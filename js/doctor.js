// AI Design Doctor — 10-category real OpenCV + optional Gemini Vision dashboard
import { esc } from './utils.js';
import { getPresetById } from './presets.js';

const SCORE_LABELS = [
  ['colorHarmony', 'Colour Harmony'],
  ['typography', 'Typography'],
  ['visualHierarchy', 'Visual Hierarchy'],
  ['alignment', 'Alignment'],
  ['spacing', 'Spacing'],
  ['contrast', 'Contrast'],
  ['composition', 'Composition'],
  ['readability', 'Readability'],
  ['brandingConsistency', 'Branding Consistency'],
  ['visualBalance', 'Overall Balance'],
];

export function renderDoctorPage(state) {
  const active = state.active;
  const report = active?.critique && active.critique.scores ? active.critique : null;
  const busy = state.doctorBusy;
  const err = state.doctorError;
  const showSuggestions = state.doctorShowSuggestions !== false;

  const imgHtml = active?.image
    ? `<img src="${active.image}" alt="${esc(active.name)}" />`
    : `<div class="canvas-placeholder"><div class="upload-glyph">✚</div><strong>Upload a design to diagnose</strong><p>PNG, JPG, WebP, or SVG · up to 20 MB</p><button class="btn btn-quiet btn-small" data-action="upload">Choose artwork</button></div>`;

  let dashboard = '';
  if (busy) {
    dashboard = `<div class="panel" style="display:grid;place-items:center;min-height:240px;text-align:center;gap:12px"><span class="spinner"></span><strong>Running AI Design Doctor…</strong><p class="muted" style="font-size:12.5px;margin:0">Measuring colour harmony, contrast, balance, sharpness, whitespace, and typography cues.</p></div>`;
  } else if (report) {
    const scoreBars = SCORE_LABELS.map(([key, label]) => {
      const val = Number(report.scores?.[key] ?? 0);
      return `<div class="dimension"><span class="dimension-name">${label}</span><span class="dimension-meter"><i style="width:${val}%"></i></span><strong>${val}</strong></div>`;
    }).join('');

    const strengths = (report.strengths || []).map((s) => `<li>✓ ${esc(s)}</li>`).join('');
    const weaknesses = (report.weaknesses || []).map((w) => `<li>! ${esc(w)}</li>`).join('');

    const recs = (report.recommendations || [])
      .map((r, idx) => `
        <div class="finding-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="eyebrow" style="color:${r.priority === 'High impact' ? '#fda4af' : '#c4b5fd'}">${esc(r.priority || 'Consider')} · ${esc(r.category || 'Design')}</span>
            ${r.applyPatch ? `<button class="btn btn-quiet btn-xs" data-action="doctor-apply-rec" data-index="${idx}">Apply to motion</button>` : ''}
          </div>
          <strong>${esc(r.title)}</strong>
          <p>${esc(r.action)}</p>
        </div>
      `)
      .join('');

    const combos = (report.colorCombos || [])
      .map((c, idx) => `
        <div class="swatch-combo">
          <div>
            <strong style="font-size:12.5px">${esc(c.name)}</strong>
            <div class="muted" style="font:500 10px 'DM Mono',monospace">${(c.colors || []).join(' · ')}</div>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <div class="swatch-dots">${(c.colors || []).map((hex) => `<span class="swatch-dot" style="background:${esc(hex)}" title="${esc(hex)}"></span>`).join('')}</div>
            <button class="btn btn-quiet btn-xs" data-action="doctor-apply-palette" data-index="${idx}">Use</button>
          </div>
        </div>
      `)
      .join('');

    const motionRecs = (report.suggestedMotionStyles || [])
      .map((ms) => {
        const p = getPresetById(ms.presetId);
        return `
          <div class="finding-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <strong>${esc(p.name)}</strong>
              <button class="btn btn-primary btn-xs" data-action="apply-preset-open" data-value="${esc(p.id)}">Apply preset ↗</button>
            </div>
            <p>${esc(ms.reason)}</p>
          </div>
        `;
      })
      .join('');

    const typo = (report.typographyRecommendations || []).map((t) => `<li>${esc(t)}</li>`).join('');
    const limitations = (report.limitations || []).map((l) => `<li>${esc(l)}</li>`).join('');

    dashboard = `
      <section class="panel" style="display:grid;gap:14px">
        <div class="doctor-score-row">
          <div class="score-ring-lg" style="--pct:${report.overallScore}"><span>${report.overallScore}</span></div>
          <div style="flex:1;min-width:220px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <strong style="font:600 18px 'Space Grotesk',sans-serif">Overall Design Score</strong>
              <span class="badge ${report.source === 'gemini+opencv' ? 'badge-green' : 'badge-blue'}">${esc(report.engineLabel || report.source)}</span>
            </div>
            <p style="margin:0;font-size:13px;color:var(--muted);line-height:1.55">${esc(report.summary)}</p>
          </div>
          <div class="btn-group">
            <button class="btn btn-primary btn-small" data-action="doctor-improve">✦ Improve My Design</button>
            <button class="btn btn-quiet btn-small" data-action="doctor-toggle-sugg">${showSuggestions ? 'Hide Suggestions' : 'Show Suggestions'}</button>
            <button class="btn btn-quiet btn-small" data-action="doctor-run">↻ Reanalyse Design</button>
          </div>
        </div>

        <div class="doctor-bars-grid">${scoreBars}</div>

        <div class="doctor-lists">
          <div>
            <div class="panel-title">Strengths</div>
            <ul class="doctor-list">${strengths}</ul>
          </div>
          <div>
            <div class="panel-title">Areas to Improve</div>
            <ul class="doctor-list">${weaknesses}</ul>
          </div>
        </div>

        ${showSuggestions ? `
          <div style="border-top:1px solid var(--line);padding-top:14px">
            <div class="panel-title">Specific Improvement Recommendations</div>
            <p class="panel-sub">Non-destructive: applying any recommendation updates your animation settings while preserving your original uploaded file.</p>
            ${recs}
          </div>
          <div class="doctor-lists">
            <div>
              <div class="panel-title">Suggested Colour Combinations</div>
              ${combos}
            </div>
            <div>
              <div class="panel-title">Typography Recommendations</div>
              <ul class="doctor-list">${typo}</ul>
              <div class="panel-title" style="margin-top:14px">Suggested Motion Styles</div>
              ${motionRecs}
            </div>
          </div>
        ` : ''}

        <div class="mode-notice">
          <strong>Analysis transparency:</strong>
          <ul style="margin:6px 0 0;padding-left:18px;font-size:11.5px">${limitations}</ul>
        </div>
      </section>
    `;
  } else {
    dashboard = `
      <div class="panel empty-state">
        <div class="upload-glyph">✚</div>
        <strong>Ready to inspect your artwork</strong>
        <p>Click <em>Analyse My Design</em> to run real OpenCV pixel analysis (palette harmony, WCAG contrast, symmetry, sharpness, spacing) plus Gemini Vision insights when configured.</p>
        <button class="btn btn-primary" data-action="doctor-run">Analyse My Design ↗</button>
      </div>
    `;
  }

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / AI DESIGN DOCTOR</span>
            <h1>Diagnose every <span class="gradient-text">pixel.</span></h1>
            <p>Actionable 10-category evaluation backed by real OpenCV measurements and optional Gemini Vision critique.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-quiet btn-small" data-action="upload">${active?.image ? 'Replace artwork' : 'Upload design'}</button>
            <button class="btn btn-primary btn-small" data-action="doctor-run" ${busy ? 'disabled' : ''}>${busy ? 'Analysing…' : report ? '↻ Reanalyse Design' : 'Analyse My Design'}</button>
          </div>
        </div>
        ${err ? `<div class="error-notice" style="margin-bottom:14px"><strong>Analysis error:</strong> ${esc(err)}</div>` : ''}
        <div class="workspace-grid">
          <div style="display:grid;gap:14px">${dashboard}</div>
          <aside class="side-stack">
            <section class="panel">
              <div class="panel-title">Artwork Preview</div>
              <div class="canvas-area" style="min-height:240px;margin-top:12px">${imgHtml}</div>
              ${active?.imageMeta ? `<p class="studio-hint">${active.imageMeta.width}×${active.imageMeta.height} px · ${esc(active.name)}</p>` : ''}
            </section>
            <section class="panel">
              <div class="panel-title">Design Context</div>
              <label class="control-label" for="doctor-category">Design category</label>
              <select class="select" id="doctor-category">
                <option>Poster</option><option>Logo</option><option>Social post</option>
                <option>Flyer</option><option>Banner</option><option>Product graphic</option>
              </select>
              <label class="control-label" for="doctor-audience">Target audience (optional)</label>
              <input class="text-input" id="doctor-audience" placeholder="e.g. luxury skincare buyers" />
              <button class="btn btn-primary btn-small" style="width:100%;margin-top:14px" data-action="doctor-run" ${busy ? 'disabled' : ''}>${busy ? 'Running…' : 'Analyse My Design ↗'}</button>
            </section>
            <div class="mode-notice">
              <strong>Original file protected:</strong> “Improve My Design” adjusts MotionQ canvas, backdrop, preset, and colour parameters without altering your uploaded image.
            </div>
          </aside>
        </div>
      </div>
    </main>
  `;
}
