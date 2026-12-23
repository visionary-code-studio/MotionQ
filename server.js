import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { extname, resolve, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const root = resolve('.');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const port = Number(process.env.PORT || 4173);
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const pythonBin = process.env.PYTHON_EXECUTABLE || 'python';
const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg';

function checkFfmpeg() {
  try {
    const r = spawnSync(ffmpegBin, ['-version'], { windowsHide: true, stdio: 'ignore', timeout: 3000 });
    return r.status === 0;
  } catch {
    return false;
  }
}
const hasFfmpeg = checkFfmpeg();

const processor = spawn(
  pythonBin,
  ['-m', 'uvicorn', 'motionq_processing:app', '--host', '127.0.0.1', '--port', '8765'],
  { cwd: root, stdio: 'ignore', windowsHide: true }
);
processor.on('error', () => {});
const close = () => {
  try { processor.kill(); } catch {}
  process.exit(0);
};
process.on('SIGINT', close);
process.on('SIGTERM', close);

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function bodyJson(req, limit = 30 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}

function imagePayload(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!match || !imageTypes.has(match[1])) {
    throw Object.assign(new Error('Use a PNG, JPG, or WebP image for this operation.'), { status: 400 });
  }
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) {
    throw Object.assign(new Error('Image must be smaller than 20 MB.'), { status: 413 });
  }
  return { mimeType: match[1], data: match[2] };
}

async function callPython(route, payload, timeoutMs = 45_000) {
  const response = await fetch('http://127.0.0.1:8765/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await response.json().catch(() => ({ error: 'Python image processor returned an invalid response.' }));
  if (!response.ok) {
    throw Object.assign(new Error(data.detail || data.error || 'Image processing failed.'), { status: response.status });
  }
  return data;
}

async function callGemini(requestBody) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw Object.assign(new Error('GEMINI_API_KEY not configured'), { status: 503 });
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(45_000),
      }
    );
    if (response.ok || attempt === 1 || ![429, 500, 502, 503].includes(response.status)) break;
    await new Promise((r) => setTimeout(r, 1200));
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(result?.error?.message || 'Gemini could not complete this request.'), { status: 502 });
  }
  const text = result.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || result.output_text;
  if (!text) throw Object.assign(new Error('Gemini returned an empty response.'), { status: 502 });
  return { parsed: JSON.parse(text), model };
}

function buildLocalDoctorReport(cv) {
  const s = cv.scores;
  const m = cv.metrics;
  const strengths = [];
  const weaknesses = [];
  const recommendations = [];

  if (s.colorHarmony >= 80) strengths.push(`${cv.harmony.type} palette holds strong visual cohesion (${cv.harmony.score}/100).`);
  else recommendations.push({ category: 'Color Harmony', priority: 'High impact', title: 'Tighten the palette to 2–3 core hues', action: 'Assign one dominant brand color, one supporting tone, and one high-contrast accent.', applyPatch: { strokeColor: cv.roles.primary, background: cv.metrics.isDark ? '#070812' : '#0b0e1f' } });

  if (m.contrastRatio >= 4.5) strengths.push(`Foreground-to-background contrast reaches ${m.contrastRatio}:1, supporting clear legibility.`);
  else {
    weaknesses.push(`Measured contrast ratio (${m.contrastRatio}:1) is below the WCAG AA 4.5:1 benchmark for text.`);
    recommendations.push({ category: 'Contrast', priority: 'High impact', title: 'Increase tonal separation against the backdrop', action: 'Deepen the background stage or lift the focal artwork brightness for stronger legibility.', applyPatch: { background: '#05060e' } });
  }

  if (m.marginBreathing >= 0.65) strengths.push('Outer margins provide healthy breathing room around the focal composition.');
  else {
    weaknesses.push('Elements sit close to the outer frame edges, leaving limited quiet margin.');
    recommendations.push({ category: 'Spacing', priority: 'Consider', title: 'Add generous motion framing padding', action: 'Keep the artwork scaled slightly inward inside the canvas stage during reveals.', applyPatch: { intensity: 48 } });
  }

  if (s.visualBalance >= 78) strengths.push(`Visual weight is well balanced (symmetry index ${Math.round(m.symmetry * 100)}%).`);
  else weaknesses.push('Weighted gradient mass leans off-center; deliberate counter-balance could sharpen the frame.');

  if (m.sharpness >= 0.55) strengths.push('Source artwork sharpness is crisp enough for 1080p motion scaling.');
  else {
    weaknesses.push('Edge sharpness is soft (low Laplacian variance); avoid aggressive zoom scaling.');
    recommendations.push({ category: 'Readability', priority: 'Consider', title: 'Use gentle scale motion to preserve crispness', action: 'Prefer smooth fade or subtle parallax instead of deep zoom moves.', applyPatch: { presetId: 'smooth-fade-in' } });
  }

  if (m.significantRegions > 9) {
    weaknesses.push(`Detected ${m.significantRegions} distinct high-contrast visual regions, which may compete for attention.`);
    recommendations.push({ category: 'Visual Hierarchy', priority: 'High impact', title: 'Calm the motion backdrop so the subject leads', action: 'Apply a minimal preset and dark vignette to focus viewer attention.', applyPatch: { presetId: 'cinematic-reveal' } });
  } else {
    strengths.push('Focused region count supports a readable primary focal hierarchy.');
  }

  if (!strengths.length) strengths.push('Image loaded cleanly and is ready for non-destructive motion styling.');
  if (!weaknesses.length) weaknesses.push('Minor refinements to motion pacing and outer framing can elevate perceived polish.');

  const colorCombos = [
    { name: 'Extracted Brand Core', colors: [cv.roles.background, cv.roles.primary, cv.roles.accent] },
    { name: 'MotionQ Electric', colors: ['#070812', '#2563EB', '#8B5CF6'] },
    { name: 'Neon Editorial', colors: ['#080912', '#8B5CF6', '#F43F5E'] },
  ];

  const typography =
    cv.mood === 'Luxury & Cinematic'
      ? ['Pair Space Grotesk or Playfair Display headlines with DM Sans body copy.', 'Use wide letter-spacing (+0.08em–0.14em) on uppercase kicker labels.']
      : cv.mood === 'Bold & Futuristic'
      ? ['Use Space Grotesk display titles paired with DM Mono metadata badges.', 'Keep body text clean at medium contrast for crisp readability on dark video frames.']
      : ['Anchor titles with Space Grotesk or Inter SemiBold; avoid mixing more than 2 font families.', 'Reserve bold weights for the focal line and keep supporting details airy.'];

  const motionStyles =
    cv.mood === 'Luxury & Cinematic'
      ? [
          { presetId: 'luxury-logo-reveal', reason: 'Matches moody contrast with slow golden-violet shimmer.' },
          { presetId: 'cinematic-reveal', reason: 'Adds depth framing and controlled camera settle.' },
        ]
      : cv.mood === 'Bold & Futuristic'
      ? [
          { presetId: 'neon-pulse', reason: 'Amplifies your saturated highlights with rhythmic aura.' },
          { presetId: 'holographic-reveal', reason: 'Pairs cleanly with dark digital color balance.' },
        ]
      : cv.mood === 'Clean & Minimal'
      ? [
          { presetId: 'smooth-entrance', reason: 'Preserves generous whitespace without clutter.' },
          { presetId: 'clean-typography-reveal', reason: 'Delivers crisp editorial wipe motion.' },
        ]
      : [
          { presetId: 'dynamic-zoom', reason: 'Energizes vibrant colors for short-form social impact.' },
          { presetId: 'liquid-motion', reason: 'Smooth organic drift keeps bold palettes fluid.' },
        ];

  return {
    source: 'opencv',
    engineLabel: 'OpenCV Pixel Analysis',
    overallScore: cv.overallScore,
    summary: `Measured a ${cv.mood.toLowerCase()} ${cv.dimensions.orientation} composition (${cv.dimensions.width}×${cv.dimensions.height}) with ${cv.harmony.type.toLowerCase()} color harmony and ${m.contrastRatio}:1 contrast ratio.`,
    scores: s,
    strengths,
    weaknesses,
    recommendations: recommendations.length
      ? recommendations
      : [{ category: 'Composition', priority: 'Consider', title: 'Add directional motion pacing', action: 'Try a gentle ease-out entrance followed by a calm hold.', applyPatch: { presetId: motionStyles[0].presetId } }],
    colorCombos,
    typographyRecommendations: typography,
    suggestedMotionStyles: motionStyles,
    cv,
    limitations: [
      ...cv.limitations,
      'Configure GEMINI_API_KEY in .env.local to combine these measured metrics with Vision AI semantic critique.',
    ],
  };
}

function buildLocalDirectorConcepts(cv, goal = '') {
  const orientation = cv.dimensions.orientation;
  const aspectHint = orientation === 'portrait' ? '9:16' : orientation === 'square' ? '1:1' : '16:9';
  const lowGoal = String(goal || '').toLowerCase();
  const primary = cv.roles.primary;
  const accent = cv.roles.accent;
  const bg = cv.metrics.isDark ? cv.roles.background : '#070812';

  const concepts = [
    {
      id: 'concept-1',
      title: cv.mood === 'Luxury & Cinematic' ? 'Cinematic Luxury Reveal' : 'Signature Cinematic Reveal',
      style: 'Premium & elegant',
      description: `Controlled entrance with radial vignette and soft sheen sweep tailored to your ${cv.dimensions.orientation} artwork (${cv.harmony.type.toLowerCase()} palette).`,
      motion: 'Slow zoom settle, smooth opacity ramp, subtle light sweep',
      presetId: cv.mood === 'Luxury & Cinematic' ? 'luxury-logo-reveal' : 'cinematic-reveal',
      duration: 5,
      intensity: 58,
      easing: 'cubic',
      aspect: aspectHint,
      colorTreatment: { background: bg, strokeColor: primary, accentColor: '#8B5CF6' },
      bestFor: 'Luxury branding, hero showcases, portfolio pieces',
    },
    {
      id: 'concept-2',
      title: lowGoal.includes('reel') || lowGoal.includes('short') ? 'High-Energy Social Hook' : 'Futuristic Neon Experience',
      style: 'Modern & futuristic',
      description: `Rhythmic electric aura and crisp motion energy amplifying ${primary} highlights for instant scroll-stopping impact.`,
      motion: 'Neon glow pulse, orbital rings, energetic scale-in',
      presetId: cv.metrics.highSaturationShare > 0.25 ? 'neon-pulse' : 'holographic-reveal',
      duration: 4.5,
      intensity: 76,
      easing: 'easeInOut',
      aspect: lowGoal.includes('reel') || lowGoal.includes('short') ? '9:16' : aspectHint,
      colorTreatment: { background: '#050611', strokeColor: '#3B82F6', accentColor: '#EC4899' },
      bestFor: 'Tech brands, Instagram Reels, product launches',
    },
    {
      id: 'concept-3',
      title: 'Minimal Professional Motion',
      style: 'Clean & sophisticated',
      description: `Calm, distraction-free drift that protects your ${Math.round(cv.metrics.whitespaceRatio * 100)}% breathing space and keeps focal contrast razor sharp.`,
      motion: 'Gentle glide, soft fade, subtle depth parallax',
      presetId: cv.metrics.textBandRatio > 0.14 ? 'clean-typography-reveal' : 'subtle-parallax',
      duration: 4.5,
      intensity: 34,
      easing: 'easeOut',
      aspect: aspectHint,
      colorTreatment: { background: '#080912', strokeColor: '#F4F3FB', accentColor: accent },
      bestFor: 'Corporate branding, LinkedIn, executive decks',
    },
  ];

  return {
    source: 'cv-heuristic',
    engineLabel: 'OpenCV Creative Director',
    understanding: {
      designType: orientation === 'square' ? 'Social Graphic / Logo Mark' : orientation === 'portrait' ? 'Poster / Vertical Social Design' : 'Banner / Landscape Graphic',
      visualElements: `${cv.metrics.significantRegions} primary regions · ${Math.round(cv.metrics.edgeDensity * 100)}% edge detail · ${cv.hasAlpha ? 'Transparent cutout' : 'Solid backdrop'}`,
      palette: cv.palette.slice(0, 5).map((p) => p.hex),
      typographyNote: cv.metrics.textBandRatio > 0.12 ? 'Likely includes horizontal text bands — clean wipe/fade preserves readability.' : 'Graphic-forward focal composition — scale and glow reveals suit well.',
      brandPersonality: cv.mood,
      composition: `${cv.harmony.type} harmony · ${cv.metrics.contrastRatio}:1 contrast · ${Math.round(cv.metrics.whitespaceRatio * 100)}% quiet space`,
    },
    concepts,
    note: 'Concepts are grounded in measured OpenCV image features. Add GEMINI_API_KEY for full multimodal Vision AI art direction.',
  };
}

function parseLocalAssistantInstruction(message) {
  const m = String(message || '').toLowerCase();
  const patch = {};
  const notes = [];

  if (m.includes('cinematic') || m.includes('luxury') || m.includes('premium') || m.includes('elegant')) {
    patch.presetId = m.includes('logo') || m.includes('luxury') ? 'luxury-logo-reveal' : 'cinematic-reveal';
    patch.easing = 'cubic';
    notes.push(`switched preset to ${patch.presetId}`);
  } else if (m.includes('glitch') || m.includes('cyber')) {
    patch.presetId = 'cyber-glitch';
    patch.intensity = 86;
    notes.push('applied Cyber Glitch preset');
  } else if (m.includes('hologram') || m.includes('holographic')) {
    patch.presetId = 'holographic-reveal';
    notes.push('applied Holographic Reveal preset');
  } else if (m.includes('futuristic') || m.includes('neon') || m.includes('tech')) {
    patch.presetId = 'neon-pulse';
    patch.strokeColor = '#3B82F6';
    patch.accentColor = '#EC4899';
    notes.push('applied Neon Pulse futuristic styling');
  } else if (m.includes('bounce') || m.includes('playful') || m.includes('elastic')) {
    patch.presetId = 'elastic-bounce';
    patch.easing = 'elastic';
    notes.push('applied Elastic Bounce preset');
  } else if (m.includes('liquid') || m.includes('fluid')) {
    patch.presetId = 'liquid-motion';
    notes.push('applied Liquid Motion preset');
  } else if (m.includes('3d') || m.includes('pop')) {
    patch.presetId = '3d-pop';
    notes.push('applied 3D Pop preset');
  } else if (m.includes('float')) {
    patch.presetId = 'floating-elements';
    notes.push('applied Floating Elements preset');
  } else if (m.includes('minimal') || m.includes('corporate') || m.includes('clean')) {
    patch.presetId = m.includes('typo') || m.includes('text') ? 'clean-typography-reveal' : 'minimal-motion';
    patch.intensity = 28;
    notes.push('switched to Minimal corporate motion');
  }

  if (m.includes('subtle') || m.includes('calm') || m.includes('soft') || m.includes('gentle') || m.includes('less')) {
    patch.intensity = 32;
    notes.push('lowered motion intensity to 32%');
  } else if (m.includes('bold') || m.includes('strong') || m.includes('dramatic') || m.includes('energetic') || m.includes('more energy')) {
    patch.intensity = 85;
    notes.push('boosted motion intensity to 85%');
  }

  if (m.includes('faster') || m.includes('speed up') || m.includes('quick') || m.includes('shorter')) {
    patch.duration = 3.5;
    notes.push('shortened duration to 3.5s');
  } else if (m.includes('slower') || m.includes('slow') || m.includes('longer')) {
    patch.duration = 7;
    notes.push('extended duration to 7s');
  }

  if (m.includes('reel') || m.includes('story') || m.includes('stories') || m.includes('short') || m.includes('vertical') || m.includes('9:16')) {
    patch.aspect = '9:16';
    patch.resolution = '1080x1920';
    notes.push('formatted canvas to 9:16 vertical (1080×1920)');
  } else if (m.includes('youtube video') || m.includes('landscape') || m.includes('16:9') || m.includes('widescreen')) {
    patch.aspect = '16:9';
    patch.resolution = '1920x1080';
    notes.push('formatted canvas to 16:9 landscape (1920×1080)');
  } else if (m.includes('square') || m.includes('1:1') || m.includes('instagram post') || m.includes('linkedin post')) {
    patch.aspect = '1:1';
    patch.resolution = '1080x1080';
    notes.push('formatted canvas to 1:1 square (1080×1080)');
  }

  if (m.includes('60 fps') || m.includes('60fps') || m.includes('smooth')) {
    patch.fps = 60;
    notes.push('set target frame rate to 60 fps');
  }

  if (m.includes('red') || m.includes('crimson')) {
    patch.strokeColor = '#F43F5E';
    notes.push('updated primary accent to Neon Red (#F43F5E)');
  } else if (m.includes('blue')) {
    patch.strokeColor = '#2563EB';
    notes.push('updated primary accent to Electric Blue (#2563EB)');
  } else if (m.includes('violet') || m.includes('purple')) {
    patch.strokeColor = '#8B5CF6';
    notes.push('updated primary accent to Violet (#8B5CF6)');
  } else if (m.includes('pink') || m.includes('magenta')) {
    patch.strokeColor = '#EC4899';
    notes.push('updated primary accent to Magenta (#EC4899)');
  } else if (m.includes('gold')) {
    patch.strokeColor = '#E8C57B';
    notes.push('updated primary accent to Luxury Gold (#E8C57B)');
  }

  if (!notes.length) {
    patch.presetId = 'cinematic-reveal';
    patch.intensity = 60;
    return {
      source: 'local-intent',
      patch,
      reply: 'I applied a balanced Cinematic Reveal preset at 60% intensity. Try asking for things like “make this futuristic”, “more subtle”, “slower”, or “format for Instagram Reels”.',
    };
  }
  return {
    source: 'local-intent',
    patch,
    reply: 'Done — I ' + notes.join(', ') + '. Preview updated immediately in the studio canvas.',
  };
}

async function exportMp4(req, res, url) {
  if (!hasFfmpeg) {
    return json(res, 503, { error: 'FFmpeg is unavailable on this server. Export as WebM instead.' });
  }
  const directory = await mkdtemp(join(tmpdir(), 'motionq-mp4-'));
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 120 * 1024 * 1024) return json(res, 413, { error: 'MP4 export input is larger than 120 MB.' });
      chunks.push(chunk);
    }
    if (!size) return json(res, 400, { error: 'The recorded reel is empty.' });

    const reqW = parseInt(url.searchParams.get('width') || '0', 10);
    const reqH = parseInt(url.searchParams.get('height') || '0', 10);
    const reqFps = parseInt(url.searchParams.get('fps') || '0', 10);
    const reqCrf = parseInt(url.searchParams.get('crf') || '20', 10);

    const input = join(directory, 'reel.webm');
    const output = join(directory, 'reel.mp4');
    await writeFile(input, Buffer.concat(chunks));

    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?'];
    if (reqW >= 256 && reqH >= 256 && reqW <= 4096 && reqH <= 4096) {
      const ew = reqW % 2 === 0 ? reqW : reqW - 1;
      const eh = reqH % 2 === 0 ? reqH : reqH - 1;
      args.push('-vf', `scale=${ew}:${eh}:flags=lanczos`);
    }
    if ([24, 30, 60].includes(reqFps)) args.push('-r', String(reqFps));
    const safeCrf = Math.max(14, Math.min(30, Number.isFinite(reqCrf) ? reqCrf : 20));
    args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(safeCrf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output);

    await new Promise((resolvePromise, rejectPromise) => {
      const ffmpeg = spawn(ffmpegBin, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let error = '';
      ffmpeg.stderr.on('data', (d) => { error = (error + d.toString()).slice(-4000); });
      ffmpeg.on('error', () => rejectPromise(new Error('FFmpeg is unavailable. Install FFmpeg or set FFMPEG_PATH.')));
      ffmpeg.on('close', (code) => (code === 0 ? resolvePromise(true) : rejectPromise(new Error(error || 'FFmpeg could not encode this reel.'))));
    });

    const video = await readFile(output);
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': video.length,
      'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="motionq-reel.mp4"',
    });
    res.end(video);
  } catch (error) {
    if (!res.headersSent) json(res, 422, { error: error.message || 'MP4 export failed.' });
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

async function critique(req, res) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json(res, 503, { error: 'Gemini is not configured. Add GEMINI_API_KEY to .env.local and restart MotionQ.' });
  const body = await bodyJson(req);
  const image = imagePayload(body.image);
  const category = String(body.category || 'graphic design').slice(0, 80);
  const audience = String(body.audience || 'not specified').slice(0, 160);
  const prompt = 'You are MotionQ, a practical graphic design critic. Inspect the uploaded design image itself. Evaluate the current execution as helpful heuristic guidance, never as objective artistic truth. Consider its stated category (' + category + ') and audience (' + audience + '). Return one overall score from 0 to 100, one concise summary of what is working now, and exactly ONE prioritized suggestion.';
  try {
    const { parsed, model } = await callGemini({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: image.mimeType, data: image.data } }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            score: { type: 'INTEGER' },
            summary: { type: 'STRING' },
            suggestion: {
              type: 'OBJECT',
              properties: {
                priority: { type: 'STRING', enum: ['High impact', 'Consider'] },
                title: { type: 'STRING' },
                why: { type: 'STRING' },
                action: { type: 'STRING' },
              },
              required: ['priority', 'title', 'why', 'action'],
            },
          },
          required: ['score', 'summary', 'suggestion'],
        },
      },
    });
    const score = Math.round(Number(parsed.score));
    return json(res, 200, {
      score: Math.max(0, Math.min(100, score)),
      summary: String(parsed.summary || '').slice(0, 500),
      suggestion: {
        priority: parsed.suggestion?.priority === 'High impact' ? 'High impact' : 'Consider',
        title: String(parsed.suggestion?.title || '').slice(0, 180),
        why: String(parsed.suggestion?.why || '').slice(0, 500),
        action: String(parsed.suggestion?.action || '').slice(0, 500),
      },
      model,
    });
  } catch (error) {
    return json(res, 502, { error: error.message || 'Gemini could not analyse this image.' });
  }
}

async function doctorEndpoint(req, res) {
  const body = await bodyJson(req);
  const image = imagePayload(body.image);
  const cv = await callPython('analyze', { image: body.image });
  const localReport = buildLocalDoctorReport(cv);

  if (!process.env.GEMINI_API_KEY) {
    return json(res, 200, localReport);
  }
  const category = String(body.category || 'graphic design').slice(0, 80);
  const audience = String(body.audience || 'general audience').slice(0, 160);
  const prompt = `You are MotionQ AI Design Doctor. Inspect the uploaded ${category} (audience: ${audience}). Combine visual inspection with these measured OpenCV metrics: ${JSON.stringify({ mood: cv.mood, contrastRatio: cv.metrics.contrastRatio, harmony: cv.harmony, palette: cv.palette.slice(0, 5).map((p) => p.hex), whitespaceRatio: cv.metrics.whitespaceRatio, symmetry: cv.metrics.symmetry })}. Return concise, practical JSON feedback with summary, 3 strengths, 3 weaknesses, 3 typographyRecommendations, and 3 concrete recommendations.`;
  try {
    const { parsed, model } = await callGemini({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: image.mimeType, data: image.data } }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING' },
            strengths: { type: 'ARRAY', items: { type: 'STRING' } },
            weaknesses: { type: 'ARRAY', items: { type: 'STRING' } },
            typographyRecommendations: { type: 'ARRAY', items: { type: 'STRING' } },
            recommendations: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  category: { type: 'STRING' },
                  priority: { type: 'STRING' },
                  title: { type: 'STRING' },
                  action: { type: 'STRING' },
                },
                required: ['category', 'priority', 'title', 'action'],
              },
            },
          },
          required: ['summary', 'strengths', 'weaknesses', 'recommendations'],
        },
      },
    });
    return json(res, 200, {
      ...localReport,
      source: 'gemini+opencv',
      engineLabel: `Gemini (${model}) + OpenCV`,
      summary: String(parsed.summary || localReport.summary).slice(0, 600),
      strengths: Array.isArray(parsed.strengths) && parsed.strengths.length ? parsed.strengths.slice(0, 5) : localReport.strengths,
      weaknesses: Array.isArray(parsed.weaknesses) && parsed.weaknesses.length ? parsed.weaknesses.slice(0, 5) : localReport.weaknesses,
      typographyRecommendations: Array.isArray(parsed.typographyRecommendations) && parsed.typographyRecommendations.length ? parsed.typographyRecommendations.slice(0, 4) : localReport.typographyRecommendations,
      recommendations: Array.isArray(parsed.recommendations) && parsed.recommendations.length
        ? parsed.recommendations.slice(0, 5).map((r, i) => ({ ...r, applyPatch: localReport.recommendations[i]?.applyPatch || null }))
        : localReport.recommendations,
      limitations: ['Scores combine deterministic OpenCV measurements with Gemini Vision heuristic critique. Exact font names cannot be guaranteed from raster pixels.'],
    });
  } catch {
    return json(res, 200, localReport);
  }
}

async function directorEndpoint(req, res) {
  const body = await bodyJson(req);
  const image = imagePayload(body.image);
  const cv = await callPython('analyze', { image: body.image });
  const local = buildLocalDirectorConcepts(cv, body.goal || '');
  if (!process.env.GEMINI_API_KEY) return json(res, 200, local);

  const allowedPresets = [
    'cinematic-reveal', 'luxury-logo-reveal', 'smooth-fade-in', 'dramatic-entrance', 'professional-product-reveal',
    'neon-pulse', 'cyber-glitch', 'holographic-reveal', 'digital-distortion', 'futuristic-energy',
    'liquid-motion', '3d-pop', 'elastic-bounce', 'floating-elements', 'dynamic-zoom',
    'smooth-entrance', 'elegant-fade', 'subtle-parallax', 'clean-typography-reveal', 'minimal-motion',
  ];
  const prompt = `You are MotionQ AI Creative Director. Inspect the uploaded design and measured palette ${JSON.stringify(cv.palette.slice(0, 5).map((p) => p.hex))}, mood ${cv.mood}, goal "${String(body.goal || 'impactful motion').slice(0, 180)}". Propose exactly 3 distinct animation concepts using ONLY presetId values from: ${allowedPresets.join(', ')}.`;
  try {
    const { parsed, model } = await callGemini({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: image.mimeType, data: image.data } }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            concepts: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  title: { type: 'STRING' },
                  style: { type: 'STRING' },
                  description: { type: 'STRING' },
                  motion: { type: 'STRING' },
                  presetId: { type: 'STRING' },
                  duration: { type: 'NUMBER' },
                  intensity: { type: 'INTEGER' },
                  bestFor: { type: 'STRING' },
                },
                required: ['title', 'style', 'description', 'motion', 'presetId', 'duration', 'intensity', 'bestFor'],
              },
            },
          },
          required: ['concepts'],
        },
      },
    });
    if (Array.isArray(parsed.concepts) && parsed.concepts.length >= 3) {
      return json(res, 200, {
        ...local,
        source: 'gemini+opencv',
        engineLabel: `Gemini (${model}) + OpenCV`,
        concepts: parsed.concepts.slice(0, 3).map((c, i) => ({
          id: `concept-${i + 1}`,
          title: String(c.title).slice(0, 80),
          style: String(c.style).slice(0, 60),
          description: String(c.description).slice(0, 260),
          motion: String(c.motion).slice(0, 140),
          presetId: allowedPresets.includes(c.presetId) ? c.presetId : local.concepts[i].presetId,
          duration: Math.max(2, Math.min(120, Number(c.duration) || 5)),
          intensity: Math.max(15, Math.min(100, Math.round(Number(c.intensity) || 60))),
          easing: local.concepts[i].easing,
          aspect: local.concepts[i].aspect,
          colorTreatment: local.concepts[i].colorTreatment,
          bestFor: String(c.bestFor).slice(0, 120),
        })),
        note: `Tailored with Gemini Vision (${model}) and measured OpenCV color/composition features.`,
      });
    }
  } catch {
    // Graceful fallback to real CV-grounded concepts
  }
  return json(res, 200, local);
}

async function directorChatEndpoint(req, res) {
  const body = await bodyJson(req, 1024 * 1024);
  const message = String(body.message || '').slice(0, 500);
  if (!message.trim()) return json(res, 400, { error: 'Enter an instruction for the AI Creative Assistant.' });
  const local = parseLocalAssistantInstruction(message);
  if (!process.env.GEMINI_API_KEY) return json(res, 200, local);
  try {
    const { parsed, model } = await callGemini({
      contents: [{ role: 'user', parts: [{ text: `Translate this MotionQ creative instruction into JSON parameter updates. Allowed presetIds: cinematic-reveal, luxury-logo-reveal, smooth-fade-in, dramatic-entrance, professional-product-reveal, neon-pulse, cyber-glitch, holographic-reveal, digital-distortion, futuristic-energy, liquid-motion, 3d-pop, elastic-bounce, floating-elements, dynamic-zoom, smooth-entrance, elegant-fade, subtle-parallax, clean-typography-reveal, minimal-motion. Instruction: "${message}"` }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            reply: { type: 'STRING' },
            presetId: { type: 'STRING' },
            duration: { type: 'NUMBER' },
            intensity: { type: 'INTEGER' },
            aspect: { type: 'STRING' },
            resolution: { type: 'STRING' },
            fps: { type: 'INTEGER' },
            strokeColor: { type: 'STRING' },
            background: { type: 'STRING' },
          },
          required: ['reply'],
        },
      },
    });
    const patch = { ...local.patch };
    if (parsed.presetId) patch.presetId = parsed.presetId;
    if (parsed.duration) patch.duration = Math.max(2, Math.min(120, Number(parsed.duration)));
    if (parsed.intensity) patch.intensity = Math.max(10, Math.min(100, Math.round(Number(parsed.intensity))));
    if (['16:9', '1:1', '9:16'].includes(parsed.aspect)) patch.aspect = parsed.aspect;
    if (parsed.resolution && /^\d+x\d+$/.test(parsed.resolution)) patch.resolution = parsed.resolution;
    if ([24, 30, 60].includes(Number(parsed.fps))) patch.fps = Number(parsed.fps);
    if (parsed.strokeColor && /^#[0-9a-fA-F]{6}$/.test(parsed.strokeColor)) patch.strokeColor = parsed.strokeColor;
    if (parsed.background && /^#[0-9a-fA-F]{6}$/.test(parsed.background)) patch.background = parsed.background;
    return json(res, 200, { source: `gemini:${model}`, reply: String(parsed.reply).slice(0, 400), patch });
  } catch {
    return json(res, 200, local);
  }
}

async function motion(req, res) {
  const body = await bodyJson(req);
  const route = body.mode === 'epicycles' ? 'epicycles' : body.mode === 'line-art' ? 'line-art' : null;
  if (!route) return json(res, 400, { error: 'Choose line-art or epicycles processing.' });
  try {
    const payload = await callPython(route, {
      mode: route,
      image: body.image,
      drawing_mode: body.drawing_mode,
      detail: body.detail,
      smoothness: body.smoothness,
      outline_count: body.outline_count,
      inline_count: body.inline_count,
      epicycle_count: body.epicycle_count,
    }, 60_000);
    return json(res, 200, payload);
  } catch (err) {
    return json(res, err.status || 503, { error: err.message || 'The Python image processor is not available.' });
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'POST' && pathname === '/api/critique') return await critique(req, res);
    if (req.method === 'POST' && pathname === '/api/motion') return await motion(req, res);
    if (req.method === 'POST' && pathname === '/api/analyze') {
      const body = await bodyJson(req);
      imagePayload(body.image);
      return json(res, 200, await callPython('analyze', { image: body.image }));
    }
    if (req.method === 'POST' && pathname === '/api/brand-extract') {
      const body = await bodyJson(req);
      imagePayload(body.image);
      return json(res, 200, await callPython('brand-extract', { image: body.image }));
    }
    if (req.method === 'POST' && pathname === '/api/doctor') return await doctorEndpoint(req, res);
    if (req.method === 'POST' && pathname === '/api/director') return await directorEndpoint(req, res);
    if (req.method === 'POST' && pathname === '/api/director/chat') return await directorChatEndpoint(req, res);
    if (req.method === 'POST' && pathname === '/api/export/mp4') return await exportMp4(req, res, url);
    if (req.method === 'GET' && pathname === '/api/status') {
      return json(res, 200, {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        motion: processor.exitCode === null,
        ffmpeg: hasFfmpeg,
        analysis: processor.exitCode === null,
        model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      });
    }
    if (req.method === 'GET' && pathname === '/api/export/capabilities') {
      return json(res, 200, { webm: true, mp4: hasFfmpeg, png: true, maxResolution: '4k' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });

    const requested = pathname === '/' ? '/index.html' : pathname.startsWith('/assets/') ? '/public' + pathname : pathname;
    const target = resolve(root, '.' + requested);
    if (!target.startsWith(root + sep) && target !== root) return res.writeHead(403).end();
    let body;
    let servePath = target;
    try { body = await readFile(target); }
    catch {
      if (extname(target)) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      servePath = resolve(root, 'index.html');
      body = await readFile(servePath);
    }
    res.writeHead(200, { 'Content-Type': types[extname(servePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    json(res, error.status || 500, { error: error.message || 'Request failed.' });
  }
}).listen(port, '127.0.0.1', () => console.log('MotionQ running at http://localhost:' + port));
