// MotionQ Unified Rendering Engine
// Supports 3 real layers: direct artwork animation, OpenCV line-art pen paths, and NumPy FFT epicycles.
// Uses deterministic normalized progress t in [0..1] so live preview and offscreen exports match pixel-for-pixel.

export const EASINGS = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - Math.pow(1 - t, 3),
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  cubic: (t) => (t < 0.5 ? 16 * Math.pow(t, 5) : 1 - Math.pow(-2 * t + 2, 5) / 2),
  bounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
  elastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
};

export const EASING_LIST = [
  { id: 'linear', label: 'Linear' },
  { id: 'easeIn', label: 'Ease In' },
  { id: 'easeOut', label: 'Ease Out' },
  { id: 'easeInOut', label: 'Ease In-Out' },
  { id: 'cubic', label: 'Cubic' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'elastic', label: 'Elastic' },
];

export function evaluateEasing(name, t) {
  const fn = EASINGS[name] || EASINGS.easeInOut;
  return fn(Math.max(0, Math.min(1, t)));
}

export function sampleKeyframes(keyframes, progress, fallbackEasing = 'easeInOut') {
  const base = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  if (!Array.isArray(keyframes) || keyframes.length === 0) return base;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const t = Math.max(0, Math.min(1, progress));
  if (t <= sorted[0].time) {
    return {
      x: sorted[0].x ?? 0,
      y: sorted[0].y ?? 0,
      scale: sorted[0].scale ?? 1,
      rotation: sorted[0].rotation ?? 0,
      opacity: sorted[0].opacity ?? 1,
    };
  }
  const last = sorted[sorted.length - 1];
  if (t >= last.time) {
    return {
      x: last.x ?? 0,
      y: last.y ?? 0,
      scale: last.scale ?? 1,
      rotation: last.rotation ?? 0,
      opacity: last.opacity ?? 1,
    };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const local = (t - a.time) / span;
      const e = evaluateEasing(b.easing || a.easing || fallbackEasing, local);
      return {
        x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * e,
        y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * e,
        scale: (a.scale ?? 1) + ((b.scale ?? 1) - (a.scale ?? 1)) * e,
        rotation: (a.rotation ?? 0) + ((b.rotation ?? 0) - (a.rotation ?? 0)) * e,
        opacity: (a.opacity ?? 1) + ((b.opacity ?? 1) - (a.opacity ?? 1)) * e,
      };
    }
  }
  return base;
}

function seededRand(seed) {
  let x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function drawParticles(ctx, w, h, t, count, primary, accent, alphaScale = 1) {
  if (!count || count <= 0) return;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const bx = seededRand(i + 1);
    const by = seededRand(i + 97);
    const speed = 0.08 + seededRand(i + 211) * 0.14;
    const size = Math.max(1.2, (1.5 + seededRand(i + 401) * 3.2) * (Math.min(w, h) / 540));
    const px = ((bx + Math.sin(t * Math.PI * 2 + i) * 0.03) % 1 + 1) % 1 * w;
    const py = ((by - t * speed + 1) % 1 + 1) % 1 * h;
    const pulse = 0.25 + 0.75 * Math.pow(Math.sin((t + seededRand(i + 53)) * Math.PI * 2) * 0.5 + 0.5, 2);
    ctx.globalAlpha = pulse * 0.42 * alphaScale;
    ctx.fillStyle = i % 2 === 0 ? primary : accent;
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHexAlpha(hex, alpha) {
  const clean = (hex || '#8B5CF6').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 139;
  const g = parseInt(full.slice(2, 4), 16) || 92;
  const b = parseInt(full.slice(4, 6), 16) || 246;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export function renderFrame(ctx, w, h, progress, state) {
  const {
    settings = {},
    preset = {},
    keyframes = null,
    artworkImage = null,
    backgroundImage = null,
    motionResult = null,
    motionMode = 'artwork',
    transparentBg = false,
  } = state;

  const t = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const intensity = (settings.intensity ?? preset.intensity ?? 65) / 100;
  const bg = settings.background || preset.background || '#070812';
  const primary = settings.strokeColor || preset.strokeColor || '#3B82F6';
  const accent = settings.accentColor || preset.accentColor || '#8B5CF6';
  const effect = preset.effect || 'reveal';
  const vignette = preset.vignette ?? 0.45;
  const glowAmt = (preset.glow ?? 0.45) * (0.55 + intensity * 0.65);
  const particleCount = preset.particles ?? 12;

  ctx.clearRect(0, 0, w, h);

  // 1. Background fill
  if (!transparentBg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (settings.backgroundMode === 'image' && backgroundImage?.complete && backgroundImage.naturalWidth) {
      const s = Math.max(w / backgroundImage.naturalWidth, h / backgroundImage.naturalHeight);
      const bw = backgroundImage.naturalWidth * s;
      const bh = backgroundImage.naturalHeight * s;
      ctx.save();
      const pShift = effect === 'parallax' ? (t - 0.5) * w * 0.035 * intensity : 0;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(backgroundImage, (w - bw) / 2 + pShift, (h - bh) / 2, bw, bh);
      ctx.restore();
    }

    // Subtle animated ambient aura
    const gx = w * (0.5 + Math.sin(t * Math.PI * 2) * 0.08 * intensity);
    const gy = h * (0.5 + Math.cos(t * Math.PI * 2) * 0.06 * intensity);
    const aura = ctx.createRadialGradient(gx, gy, w * 0.02, gx, gy, Math.max(w, h) * 0.68);
    aura.addColorStop(0, drawHexAlpha(accent, 0.22 * glowAmt));
    aura.addColorStop(0.5, drawHexAlpha(primary, 0.1 * glowAmt));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Effect backdrop layers (hologram grid / energy rings / parallax grid)
  if (effect === 'hologram' || effect === 'parallax') {
    ctx.save();
    ctx.strokeStyle = drawHexAlpha(primary, effect === 'hologram' ? 0.14 : 0.07);
    ctx.lineWidth = Math.max(1, Math.min(w, h) / 700);
    const gridStep = Math.max(24, Math.round(Math.min(w, h) / 14));
    const shiftX = effect === 'parallax' ? (t - 0.5) * gridStep * 1.2 * intensity : 0;
    const shiftY = effect === 'hologram' ? (t * gridStep) % gridStep : 0;
    for (let x = -gridStep; x < w + gridStep; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x + shiftX, 0);
      ctx.lineTo(x + shiftX, h);
      ctx.stroke();
    }
    for (let y = -gridStep; y < h + gridStep; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y + shiftY);
      ctx.lineTo(w, y + shiftY);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (effect === 'energy' || effect === 'glow') {
    ctx.save();
    const ringCount = effect === 'energy' ? 3 : 2;
    for (let i = 0; i < ringCount; i++) {
      const rp = (t * 1.25 + i / ringCount) % 1;
      const radius = Math.min(w, h) * (0.14 + rp * 0.44);
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
      ctx.strokeStyle = drawHexAlpha(i % 2 === 0 ? primary : accent, (1 - rp) * 0.34 * glowAmt);
      ctx.lineWidth = Math.max(1.5, Math.min(w, h) / 300);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Background particles
  if (!transparentBg || effect === 'float') {
    drawParticles(ctx, w, h, t, particleCount, primary, accent, Math.min(1, 0.55 + intensity * 0.5));
  }

  // 3. Keyframe transform interpolation
  const kfList = Array.isArray(keyframes) && keyframes.length ? keyframes : null;
  const transform = kfList
    ? sampleKeyframes(kfList, t, settings.easing || preset.easing || 'easeInOut')
    : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

  // Subtle preset secondary micro-motion blended with intensity
  const unitScale = Math.min(w, h) / 520;
  let tx = (transform.x || 0) * unitScale * (0.55 + intensity * 0.6);
  let ty = (transform.y || 0) * unitScale * (0.55 + intensity * 0.6);
  let sc = 1 + ((transform.scale ?? 1) - 1) * (0.5 + intensity * 0.65);
  let rot = ((transform.rotation || 0) * Math.PI) / 180 * (0.5 + intensity * 0.6);
  let op = Math.max(0, Math.min(1, transform.opacity ?? 1));

  if (effect === 'float' || effect === 'liquid') {
    ty += Math.sin(t * Math.PI * 2) * 8 * unitScale * intensity;
    tx += Math.cos(t * Math.PI * 2) * (effect === 'liquid' ? 6 : 2) * unitScale * intensity;
  }
  if (effect === 'pop3d') {
    const tilt = Math.sin(t * Math.PI * 2) * 0.14 * intensity;
    ctx.save();
    // horizontal perspective illusion applied inside layer transform below
    ctx.restore();
    sc *= 1 + Math.abs(tilt) * 0.08;
  }
  const tiltX = effect === 'pop3d' ? Math.cos(t * Math.PI * 2) * 0.11 * intensity : 0;

  // 4. Primary Layer Rendering
  if (motionMode === 'line-art' && motionResult?.mode === 'line-art') {
    drawLineArtLayer(ctx, w, h, t, motionResult, settings, primary, accent, { tx, ty, sc, rot, op });
  } else if (motionMode === 'epicycles' && motionResult?.mode === 'epicycles') {
    drawEpicyclesLayer(ctx, w, h, t, motionResult, settings, primary, accent, artworkImage, { tx, ty, sc, rot, op });
  } else if (artworkImage?.complete && artworkImage.naturalWidth) {
    drawArtworkLayer(ctx, w, h, t, artworkImage, {
      tx, ty, sc, rot, op, tiltX, effect, intensity, primary, accent, glowAmt,
    });
  } else {
    // Clean studio placeholder card inside canvas if no artwork loaded yet
    ctx.save();
    ctx.translate(w / 2 + tx, h / 2 + ty);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    ctx.globalAlpha = op * 0.9;
    const cw = Math.min(w, h) * 0.42;
    const ch = cw * 1.15;
    const grad = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
    grad.addColorStop(0, primary);
    grad.addColorStop(1, accent);
    ctx.fillStyle = grad;
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, 16 * unitScale);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = `700 ${Math.round(24 * unitScale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MotionQ', 0, -8 * unitScale);
    ctx.font = `500 ${Math.round(11 * unitScale)}px "DM Mono", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('UPLOAD ARTWORK', 0, 18 * unitScale);
    ctx.restore();
  }

  // 5. Foreground FX overlays
  if (effect === 'glitch' || effect === 'distortion') {
    const glitchWindow = Math.sin(t * Math.PI * 12) > 0.72 || t < 0.14;
    if (glitchWindow) {
      ctx.save();
      const bands = effect === 'glitch' ? 5 : 3;
      for (let i = 0; i < bands; i++) {
        const by = seededRand(Math.floor(t * 24) * 13 + i) * h;
        const bh = (2 + seededRand(i + Math.floor(t * 18)) * 7) * unitScale;
        ctx.fillStyle = drawHexAlpha(i % 2 === 0 ? '#38bdf8' : '#F43F5E', 0.2 * intensity);
        ctx.fillRect(0, by, w, bh);
      }
      ctx.restore();
    }
    // Fine scanlines
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < h; y += Math.max(3, Math.round(4 * unitScale))) {
      ctx.fillRect(0, y, w, 1);
    }
    ctx.restore();
  }

  if (effect === 'luxury' || effect === 'reveal') {
    const sweepPos = ((t * 1.4) % 1.4) - 0.2;
    const sx = w * sweepPos;
    const sheen = ctx.createLinearGradient(sx - w * 0.18, 0, sx + w * 0.18, h * 0.6);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, drawHexAlpha('#FFFFFF', effect === 'luxury' ? 0.11 : 0.06));
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
  }

  if (vignette > 0 && !transparentBg) {
    const vGrad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.72);
    vGrad.addColorStop(0, 'rgba(0,0,0,0)');
    vGrad.addColorStop(1, `rgba(2,3,10,${(vignette * 0.62).toFixed(3)})`);
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);
  }

  // 6. Optional cinematic letterbox for luxury preset
  if (effect === 'luxury' && !transparentBg && h / w < 1.2) {
    const barH = h * 0.055;
    ctx.fillStyle = 'rgba(2,2,8,0.88)';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
  }

  // 7. Watermarks & LaTeX overlay
  if (settings.watermark || settings.brandWatermark || (settings.latexOverlay && motionMode === 'epicycles')) {
    ctx.save();
    const fontSize = Math.max(11, Math.round(Math.min(w, h) * 0.024));
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    if (settings.watermark) {
      ctx.font = `500 ${fontSize}px "DM Sans", sans-serif`;
      ctx.fillText(settings.watermark, w * 0.04, h - fontSize * 1.1);
    }
    if (settings.brandWatermark) {
      ctx.font = `700 ${Math.round(fontSize * 0.9)}px "DM Mono", monospace`;
      ctx.fillText('MOTIONQ', w * 0.04, fontSize * 1.5);
    }
    if (settings.latexOverlay && motionMode === 'epicycles') {
      ctx.font = `500 ${Math.round(fontSize * 0.95)}px "DM Mono", monospace`;
      ctx.fillText('f(t) = Σ cₙ eⁱⁿᵗ', w * 0.04, h - fontSize * 2.4);
    }
    ctx.restore();
  }
}

function drawArtworkLayer(ctx, w, h, t, img, opts) {
  const { tx, ty, sc, rot, op, tiltX, effect, intensity, primary, accent, glowAmt } = opts;
  const maxW = w * 0.78;
  const maxH = h * 0.78;
  const fit = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
  const dw = img.naturalWidth * fit;
  const dh = img.naturalHeight * fit;

  ctx.save();
  ctx.translate(w / 2 + tx, h / 2 + ty);
  ctx.rotate(rot);
  ctx.scale(sc * (1 - Math.abs(tiltX) * 0.25), sc);

  // Typography / mask wipe clip
  if (effect === 'typeReveal') {
    const wipe = evaluateEasing('cubic', Math.min(1, t / 0.45));
    ctx.beginPath();
    ctx.rect(-dw / 2 - 20, -dh / 2 - 20, (dw + 40) * wipe, dh + 40);
    ctx.clip();
  }

  // Chromatic RGB split for cyber glitch
  if (effect === 'glitch' && (Math.sin(t * Math.PI * 12) > 0.65 || t < 0.16)) {
    const shift = (8 + intensity * 14) * (Math.min(w, h) / 600);
    ctx.save();
    ctx.globalAlpha = op * 0.42;
    ctx.filter = 'hue-rotate(150deg) saturate(2)';
    ctx.drawImage(img, -dw / 2 - shift, -dh / 2, dw, dh);
    ctx.filter = 'hue-rotate(-40deg) saturate(2)';
    ctx.drawImage(img, -dw / 2 + shift, -dh / 2, dw, dh);
    ctx.restore();
  }

  // Dynamic glow shadow
  const pulseGlow = effect === 'glow' ? 0.65 + 0.55 * (Math.sin(t * Math.PI * 4) * 0.5 + 0.5) : 1;
  if (glowAmt > 0.08) {
    ctx.shadowColor = drawHexAlpha(effect === 'glow' ? accent : primary, 0.55 * glowAmt * pulseGlow);
    ctx.shadowBlur = Math.min(w, h) * 0.065 * glowAmt * pulseGlow;
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 24;
  }

  ctx.globalAlpha = op;
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);

  // Subtle holographic tint sweep across artwork
  if (effect === 'hologram') {
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'source-atop';
    const sx = ((t * 1.6) % 1.6 - 0.3) * dw;
    const holo = ctx.createLinearGradient(sx - dw * 0.25, -dh / 2, sx + dw * 0.25, dh / 2);
    holo.addColorStop(0, 'rgba(56,189,248,0)');
    holo.addColorStop(0.5, `rgba(139,92,246,${0.28 * intensity})`);
    holo.addColorStop(1, 'rgba(236,72,153,0)');
    ctx.fillStyle = holo;
    ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
  }
  ctx.restore();
}

function drawLineArtLayer(ctx, w, h, t, motionResult, settings, primary, accent, tf) {
  const mw = motionResult.width || 1;
  const mh = motionResult.height || 1;
  const fit = Math.min(w / mw, h / mh) * 0.82;
  const paths = motionResult.paths || [];
  const outlinePaths = motionResult.outlines || 0;
  const outlineTotal = paths.slice(0, outlinePaths).reduce((n, p) => n + p.length, 0);
  const inlineTotal = paths.slice(outlinePaths).reduce((n, p) => n + p.length, 0);
  const dur = Math.max(0.5, settings.duration || 6);
  const hold = Math.min(dur * 0.7, settings.hold ?? 1.5);
  const drawProgress = Math.min(1, t / Math.max(0.08, 1 - hold / dur));
  const share = (settings.outlineShare ?? 45) / 100;
  const limit = Math.floor(
    drawProgress < share
      ? outlineTotal * (drawProgress / Math.max(0.01, share))
      : outlineTotal + inlineTotal * ((drawProgress - share) / Math.max(0.01, 1 - share))
  );

  ctx.save();
  ctx.translate(w / 2 + tf.tx, h / 2 + tf.ty);
  ctx.rotate(tf.rot);
  ctx.scale(tf.sc, tf.sc);
  ctx.globalAlpha = tf.op;
  const ox = -(mw * fit) / 2;
  const oy = -(mh * fit) / 2;
  ctx.lineWidth = Math.max(1.2, Math.min(w, h) / 400);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowBlur = 7;

  let drawn = 0;
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    if (drawn >= limit) break;
    const isOutline = i < outlinePaths;
    if (settings.theme === 'reference') {
      ctx.strokeStyle = isOutline ? '#ff805e' : '#70d8ca';
    } else if (settings.theme === 'mono') {
      ctx.strokeStyle = isOutline ? '#f8fafc' : '#94a3b8';
    } else {
      ctx.strokeStyle = isOutline ? primary : accent;
    }
    ctx.shadowColor = ctx.strokeStyle;
    const count = Math.min(path.length, limit - drawn);
    if (count < 2) {
      drawn += path.length;
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(ox + path[0][0] * mw * fit, oy + path[0][1] * mh * fit);
    for (let j = 1; j < count; j++) {
      ctx.lineTo(ox + path[j][0] * mw * fit, oy + path[j][1] * mh * fit);
    }
    ctx.stroke();
    if (t > 0.01 && t < 0.99 && drawn + count >= limit) {
      const pt = path[count - 1];
      ctx.beginPath();
      ctx.arc(ox + pt[0] * mw * fit, oy + pt[1] * mh * fit, Math.max(2.5, Math.min(w, h) / 180), 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    drawn += path.length;
  }
  ctx.restore();
}

function getEpicyclePolyline(comp) {
  if (comp._cachedPoly) return comp._cachedPoly;
  const terms = comp.terms || [];
  const sampleCount = Math.max(72, Math.min(480, comp.samples || 180));
  const poly = new Float32Array((sampleCount + 1) * 2);
  for (let s = 0; s <= sampleCount; s++) {
    const cy = s / sampleCount;
    let x = 0;
    let y = 0;
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      const angle = 2 * Math.PI * term.frequency * cy + term.phase;
      x += term.amplitude * Math.cos(angle);
      y += term.amplitude * Math.sin(angle);
    }
    poly[s * 2] = x;
    poly[s * 2 + 1] = y;
  }
  comp._cachedPoly = poly;
  return poly;
}

function drawEpicyclesLayer(ctx, w, h, t, motionResult, settings, primary, accent, artworkImage, tf) {
  // Support both upgraded multi-contour response AND legacy single-contour response
  const components = Array.isArray(motionResult.components) && motionResult.components.length
    ? motionResult.components
    : [{
        terms: (motionResult.terms || []).slice(0, settings.epicycleCount || 128),
        samples: 360,
        weight: 1,
        color: settings.theme === 'motionq' ? accent : '#fb6dab',
        isHole: false,
      }];

  const mw = motionResult.width || 1;
  const mh = motionResult.height || 1;
  const unit = Math.min(w * 0.82, h * 0.82) * (mw > mh ? 1.0 : 0.96);
  const dur = Math.max(1, Number(settings.duration) || 8);
  const holdFrac = Math.min(0.24, Math.max(0.06, (Number(settings.hold) || 1.5) / dur));
  const drawSpan = Math.max(0.2, 1 - holdFrac);
  const drawT = Math.min(1, t / drawSpan);
  const inHold = t >= drawSpan;
  const holdT = inHold ? Math.min(1, (t - drawSpan) / Math.max(0.001, holdFrac)) : 0;

  const totalWeight = components.reduce((sum, c) => sum + (c.weight || 1), 0) || 1;
  const useOriginalColors = settings.epicycleOriginalColors !== false;

  ctx.save();
  ctx.translate(w / 2 + tf.tx, h / 2 + tf.ty);
  ctx.rotate(tf.rot);
  ctx.scale(tf.sc, tf.sc);
  ctx.globalAlpha = tf.op;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Optional smooth reveal of the original uploaded artwork during the final hold
  if (settings.epicycleRevealOriginal && inHold && artworkImage?.complete && artworkImage.naturalWidth) {
    const fit = Math.min((w * 0.8) / artworkImage.naturalWidth, (h * 0.8) / artworkImage.naturalHeight);
    const dw = artworkImage.naturalWidth * fit;
    const dh = artworkImage.naturalHeight * fit;
    ctx.save();
    ctx.globalAlpha = tf.op * evaluateEasing('easeInOut', holdT) * 0.92;
    ctx.drawImage(artworkImage, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  let acc = 0;
  let activeComp = null;
  let activeLocalT = 0;
  const strokeWidth = Math.max(1.5, Math.min(w, h) / 310);

  for (let idx = 0; idx < components.length; idx++) {
    const comp = components[idx];
    const wNorm = (comp.weight || 1) / totalWeight;
    const start = acc;
    const end = idx === components.length - 1 ? 1 : acc + wNorm;
    acc = end;

    const strokeCol = useOriginalColors && comp.color
      ? comp.color
      : comp.isHole
      ? primary
      : settings.theme === 'mono'
      ? '#f8fafc'
      : settings.theme === 'reference'
      ? (comp.isHole ? '#70d8ca' : '#ff805e')
      : (idx % 2 === 0 ? primary : accent);

    if (drawT >= end) {
      // Already completed contour — draw crisp cached Fourier reconstruction
      const poly = getEpicyclePolyline(comp);
      const count = poly.length / 2;
      ctx.beginPath();
      ctx.moveTo(poly[0] * unit, poly[1] * unit);
      for (let s = 1; s < count; s++) {
        ctx.lineTo(poly[s * 2] * unit, poly[s * 2 + 1] * unit);
      }
      ctx.closePath();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = strokeWidth;
      ctx.shadowColor = strokeCol;
      ctx.shadowBlur = inHold ? 4 : 6;
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (drawT >= start && !activeComp) {
      activeComp = comp;
      activeLocalT = Math.max(0, Math.min(1, (drawT - start) / Math.max(0.0001, end - start)));
      // Partial trace of the active contour
      const poly = getEpicyclePolyline(comp);
      const maxIdx = Math.max(1, Math.floor(activeLocalT * (poly.length / 2 - 1)));
      ctx.beginPath();
      ctx.moveTo(poly[0] * unit, poly[1] * unit);
      for (let s = 1; s <= maxIdx; s++) {
        ctx.lineTo(poly[s * 2] * unit, poly[s * 2 + 1] * unit);
      }
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = strokeWidth * 1.15;
      ctx.shadowColor = strokeCol;
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
      break;
    }
  }

  // Draw live rotating Fourier epicycle arms & circles for the currently tracing contour
  if (activeComp && !inHold) {
    const terms = activeComp.terms || [];
    let x = 0;
    let y = 0;
    const armLimit = Math.min(terms.length, 96);
    ctx.lineWidth = Math.max(0.8, Math.min(w, h) / 680);
    for (let i = 0; i < armLimit; i++) {
      const term = terms[i];
      const a = term.amplitude * unit;
      const angle = 2 * Math.PI * term.frequency * activeLocalT + term.phase;
      const nx = x + a * Math.cos(angle);
      const ny = y + a * Math.sin(angle);
      // Skip giant DC locator circle so frame stays ultra-clean
      if (settings.visibleCircles !== false && term.frequency !== 0 && a > 1.2) {
        ctx.beginPath();
        ctx.arc(x, y, a, 0, Math.PI * 2);
        ctx.strokeStyle = i < 4 ? drawHexAlpha(primary, 0.42) : drawHexAlpha(accent, 0.2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.strokeStyle = term.frequency === 0 ? drawHexAlpha('#94a3b8', 0.3) : i < 4 ? '#91efe3' : drawHexAlpha(accent, 0.8);
      ctx.stroke();
      x = nx;
      y = ny;
    }
    // Include remaining fine harmonics so pen tip lands exactly on the traced curve
    for (let i = armLimit; i < terms.length; i++) {
      const term = terms[i];
      const angle = 2 * Math.PI * term.frequency * activeLocalT + term.phase;
      x += term.amplitude * unit * Math.cos(angle);
      y += term.amplitude * unit * Math.sin(angle);
    }
    ctx.beginPath();
    ctx.arc(x, y, Math.max(3, Math.min(w, h) / 160), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
