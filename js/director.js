// Signature Feature: MotionQ AI Creative Director + Conversational Assistant
import { esc } from './utils.js';
import { getPresetById } from './presets.js';

export function renderAssistantChat(state, compact = false) {
  const msgs = state.chatMessages || [];
  const busy = state.chatBusy;
  const log = msgs
    .map((m) => `<div class="chat-msg ${m.role === 'user' ? 'user' : 'assistant'}">${esc(m.text)}</div>`)
    .join('');

  return `
    <div class="chat-box">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span class="panel-title">AI Creative Assistant</span>
        <span class="badge badge-blue">${state.serverStatus?.gemini ? 'GEMINI' : 'SMART INTENT'}</span>
      </div>
      <div class="chat-log" id="chat-log" ${compact ? 'style="max-height:200px"' : ''}>
        ${log || `<div class="chat-msg assistant">Tell me how you want this design to feel — e.g. “Make this logo reveal more cinematic”, “Give this poster a futuristic animation”, “Make it more subtle”, or “Format for Instagram Reels”.</div>`}
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap">
        <button class="filter-chip" data-action="chat-quick" data-value="Make this logo reveal more cinematic">Cinematic</button>
        <button class="filter-chip" data-action="chat-quick" data-value="Give this poster a futuristic neon animation">Futuristic</button>
        <button class="filter-chip" data-action="chat-quick" data-value="Make the motion more subtle">More subtle</button>
        <button class="filter-chip" data-action="chat-quick" data-value="Make this suitable for Instagram Reels">Instagram Reels</button>
      </div>
      <form class="chat-input-row" id="assistant-form">
        <input class="text-input" id="assistant-input" placeholder="Ask AI to adjust your animation…" ${busy ? 'disabled' : ''} />
        <button type="submit" class="btn btn-primary btn-small" ${busy ? 'disabled' : ''}>${busy ? '…' : 'Apply'}</button>
      </form>
    </div>
  `;
}

export function renderDirectorPage(state) {
  const active = state.active;
  const data = active?.directorConcepts || null;
  const busy = state.directorBusy;
  const err = state.directorError;
  const chosenId = state.chosenConceptId;

  const stepNum = !active?.image ? 1 : !data ? 2 : chosenId ? 5 : 3;
  const steps = ['1. Upload', '2. Understand', '3. 3 Concepts', '4. Choose', '5. Animate', '6. Assistant'];

  const understanding = data?.understanding
    ? `
      <section class="panel" style="display:grid;gap:12px">
        <div class="canvas-top">
          <div class="panel-title">AI Design Understanding</div>
          <span class="badge ${data.source === 'gemini+opencv' ? 'badge-green' : 'badge-blue'}">${esc(data.engineLabel || 'Analyzed')}</span>
        </div>
        <div class="doctor-lists" style="margin-top:0">
          <div class="finding-card" style="margin:0"><span class="eyebrow">Design Type</span><strong>${esc(data.understanding.designType)}</strong><p>${esc(data.understanding.visualElements)}</p></div>
          <div class="finding-card" style="margin:0"><span class="eyebrow">Brand Personality</span><strong>${esc(data.understanding.brandPersonality)}</strong><p>${esc(data.understanding.composition)}</p></div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="muted" style="font-size:11.5px">Measured palette:</span>
          <div class="swatch-dots">${(data.understanding.palette || []).map((hex) => `<span class="swatch-dot" style="background:${esc(hex)}" title="${esc(hex)}"></span>`).join('')}</div>
          <span class="muted" style="font-size:11.5px">· ${esc(data.understanding.typographyNote)}</span>
        </div>
      </section>
    `
    : '';

  const conceptsHtml = busy
    ? `<div class="panel" style="display:grid;place-items:center;min-height:200px;gap:12px;text-align:center"><span class="spinner"></span><strong>Directing 3 tailored animation concepts…</strong><p class="muted" style="margin:0;font-size:12.5px">Inspecting composition, colours, whitespace, and contrast to match real MotionQ presets.</p></div>`
    : data?.concepts?.length
    ? `
      <section class="panel" style="display:grid;gap:10px">
        <div class="canvas-top">
          <div>
            <div class="panel-title">Three Creative Concepts</div>
            <p class="panel-sub">${esc(data.note || '')}</p>
          </div>
          <div class="btn-group">
            <button class="btn btn-quiet btn-small" data-action="director-run">↻ Regenerate Concepts</button>
          </div>
        </div>
        <div class="concept-grid">
          ${data.concepts
            .map((c, idx) => {
              const preset = getPresetById(c.presetId);
              const isChosen = c.id === chosenId;
              return `
                <article class="concept-card ${isChosen ? 'chosen' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                    <span class="eyebrow">Concept ${idx + 1}</span>
                    <span class="badge">${esc(c.style)}</span>
                  </div>
                  <div class="concept-mini-preview" style="background:${preset.previewGradient}">
                    ${active?.image ? `<img src="${active.image}" alt="${esc(c.title)}" />` : `<strong style="color:#fff">${esc(preset.name)}</strong>`}
                  </div>
                  <h3 style="margin:0;font:600 17px 'Space Grotesk',sans-serif">${esc(c.title)}</h3>
                  <p style="margin:0;font-size:12.5px;color:var(--muted);line-height:1.5">${esc(c.description)}</p>
                  <div class="muted" style="font:500 11px 'DM Mono',monospace;display:grid;gap:4px">
                    <span>Preset: ${esc(preset.name)}</span>
                    <span>Duration: ${c.duration}s · Intensity: ${c.intensity}% · Ratio: ${esc(c.aspect || '16:9')}</span>
                    <span>Best for: ${esc(c.bestFor)}</span>
                  </div>
                  <div class="btn-group" style="margin-top:auto;padding-top:6px">
                    <button class="btn btn-primary btn-small" style="flex:1" data-action="director-choose" data-index="${idx}">Choose This Concept ↗</button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>
    `
    : `<div class="panel empty-state">
        <div class="upload-glyph">✦</div>
        <strong>Upload a design and let MotionQ direct it</strong>
        <p>The AI Creative Director analyses your logo, poster, banner, or product graphic and proposes 3 distinct, ready-to-animate concepts.</p>
        <div class="btn-group" style="justify-content:center">
          <button class="btn btn-quiet" data-action="upload">${active?.image ? 'Replace artwork' : 'Upload design'}</button>
          <button class="btn btn-primary" data-action="director-run" ${!active?.image ? 'disabled' : ''}>Generate 3 Concepts ↗</button>
        </div>
      </div>`;

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / SIGNATURE AI CREATIVE DIRECTOR</span>
            <h1>Your personal <span class="gradient-text">motion director.</span></h1>
            <p>Upload any static artwork. MotionQ understands the design, crafts 3 distinct animation concepts, and sends your chosen direction straight into the live editor.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-quiet btn-small" data-action="upload">${active?.image ? 'Replace artwork' : 'Upload design'}</button>
            <button class="btn btn-primary btn-small" data-action="director-run" ${busy || !active?.image ? 'disabled' : ''}>${busy ? 'Directing…' : data ? '↻ Regenerate Concepts' : '✦ Direct My Design'}</button>
          </div>
        </div>

        <div class="director-steps">
          ${steps.map((s, i) => `<span class="step-pill ${i + 1 < stepNum ? 'done' : i + 1 === stepNum ? 'current' : ''}">${s}</span>`).join('')}
        </div>

        ${err ? `<div class="error-notice" style="margin-bottom:14px"><strong>Director error:</strong> ${esc(err)}</div>` : ''}

        <section class="panel" style="margin-bottom:14px;display:flex;gap:12px;align-items:end;flex-wrap:wrap">
          <div style="flex:1;min-width:240px">
            <label class="control-label" for="director-goal" style="margin-top:0">Creative goal or target platform (optional)</label>
            <input class="text-input" id="director-goal" placeholder="e.g. Launch teaser for Instagram Reels, luxury brand reveal, LinkedIn intro…" value="${esc(state.directorGoal || '')}" />
          </div>
          <button class="btn btn-primary" data-action="director-run" ${busy || !active?.image ? 'disabled' : ''}>${data ? 'Ask AI for New Concepts' : 'Analyse & Generate 3 Concepts ↗'}</button>
        </section>

        <div style="display:grid;gap:16px">
          ${understanding}
          ${conceptsHtml}
          <div class="workspace-grid" style="grid-template-columns:1fr 340px">
            ${renderAssistantChat(state, false)}
            <section class="panel">
              <div class="panel-title">Active Artwork</div>
              <div class="canvas-area" style="min-height:190px;margin-top:10px">
                ${active?.image ? `<img src="${active.image}" alt="${esc(active.name)}" />` : `<div class="canvas-placeholder"><button class="btn btn-quiet btn-small" data-action="upload">Upload artwork</button></div>`}
              </div>
              ${active ? `<p class="studio-hint">${esc(active.name)} · Current preset: <strong>${esc(getPresetById(state.presetId).name)}</strong></p>` : ''}
            </section>
          </div>
        </div>
      </div>
    </main>
  `;
}
