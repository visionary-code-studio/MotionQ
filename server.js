import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { extname, resolve, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';

const root = resolve('.');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT || 4173);
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const processor = spawn(process.env.PYTHON_EXECUTABLE || 'python', ['-m', 'uvicorn', 'motionq_processing:app', '--host', '127.0.0.1', '--port', '8765'], { cwd: root, stdio: 'ignore', windowsHide: true });
processor.on('error', () => {});
const close = () => { processor.kill(); process.exit(0); };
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

async function exportMp4(req, res) {
  const directory = await mkdtemp(join(tmpdir(), 'motionq-mp4-'));
  try {
    const chunks = []; let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 300 * 1024 * 1024) return json(res, 413, { error: 'MP4 export input is larger than 300 MB.' });
      chunks.push(chunk);
    }
    if (!size) return json(res, 400, { error: 'The recorded reel is empty.' });
    const input = join(directory, 'reel.webm'), output = join(directory, 'reel.mp4');
    await writeFile(input, Buffer.concat(chunks));
    const result = await new Promise((resolvePromise, rejectPromise) => {
      const ffmpeg = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
        '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'medium',
        '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart', output
      ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let error = '';
      ffmpeg.stderr.on('data', data => { error = (error + data.toString()).slice(-4000); });
      ffmpeg.on('error', () => rejectPromise(new Error('FFmpeg is unavailable. Install FFmpeg or set FFMPEG_PATH.')));
      ffmpeg.on('close', code => code === 0 ? resolvePromise(true) : rejectPromise(new Error(error || 'FFmpeg could not encode this reel.')));
    });
    if (!result) throw new Error('MP4 encoding failed.');
    const video = await readFile(output);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length, 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="motionq-reel.mp4"' });
    res.end(video);
  } catch (error) {
    if (!res.headersSent) json(res, 422, { error: error.message || 'MP4 export failed.' });
  } finally { await rm(directory, { recursive: true, force: true }).catch(() => {}); }
}

function imagePayload(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!match || !imageTypes.has(match[1])) throw Object.assign(new Error('Use a PNG, JPG, or WebP image for this operation.'), { status: 400 });
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw Object.assign(new Error('Image must be smaller than 20 MB.'), { status: 413 });
  return { mimeType: match[1], data: match[2] };
}

async function critique(req, res) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json(res, 503, { error: 'Gemini is not configured. Add GEMINI_API_KEY to .env.local and restart MotionQ.' });
  const body = await bodyJson(req);
  const image = imagePayload(body.image);
  const category = String(body.category || 'graphic design').slice(0, 80);
  const audience = String(body.audience || 'not specified').slice(0, 160);
  const schema = {
    type: 'object',
    properties: {
      score: { type: 'integer', minimum: 0, maximum: 100 },
      summary: { type: 'string' },
      suggestion: {
        type: 'object',
        properties: {
          priority: { type: 'string', enum: ['High impact', 'Consider'] },
          title: { type: 'string' },
          why: { type: 'string' },
          action: { type: 'string' }
        },
        required: ['priority', 'title', 'why', 'action']
      }
    },
    required: ['score', 'summary', 'suggestion']
  };
  const prompt = 'You are MotionQ, a practical graphic design critic. Inspect the uploaded design image itself. Evaluate the current execution as helpful heuristic guidance, never as objective artistic truth. Consider its stated category (' + category + ') and audience (' + audience + '). Return one overall score from 0 to 100, one concise summary of what is working now, and exactly ONE prioritized suggestion. The suggestion must name one actionable improvement and explain why it matters. Do not invent unreadable text or claim certainty about details you cannot see.';
  try {
    const requestBody = {
      contents: [{ role: 'user', parts: [
        { text: prompt },
        { inline_data: { mime_type: image.mimeType, data: image.data } }
      ] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            score: { type: 'INTEGER' }, summary: { type: 'STRING' },
            suggestion: { type: 'OBJECT', properties: {
              priority: { type: 'STRING', enum: ['High impact', 'Consider'] },
              title: { type: 'STRING' }, why: { type: 'STRING' }, action: { type: 'STRING' }
            }, required: ['priority', 'title', 'why', 'action'] }
          }, required: ['score', 'summary', 'suggestion']
        }
      }
    };
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(45_000)
      });
      if (response.ok || attempt === 1 || ![429, 500, 502, 503].includes(response.status)) break;
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = result?.error?.message || 'Gemini could not analyse this image.';
      return json(res, 502, { error: message.slice(0, 500) });
    }
    const text = result.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || result.output_text;
    if (!text) return json(res, 502, { error: 'Gemini returned an empty critique. Try again.' });
    const parsed = JSON.parse(text);
    const score = Math.round(Number(parsed.score));
    if (!Number.isFinite(score) || score < 0 || score > 100 || !parsed.suggestion?.title || !parsed.suggestion?.action) throw new Error('Critique did not match the expected shape.');
    return json(res, 200, { score, summary: String(parsed.summary || '').slice(0, 500), suggestion: {
      priority: parsed.suggestion.priority === 'High impact' ? 'High impact' : 'Consider',
      title: String(parsed.suggestion.title).slice(0, 180),
      why: String(parsed.suggestion.why || '').slice(0, 500),
      action: String(parsed.suggestion.action).slice(0, 500)
    }, model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' });
  } catch (error) {
    const message = error.name === 'TimeoutError' ? 'Gemini took too long to respond. Try again.' : (error.message || 'Gemini could not analyse this image.');
    return json(res, 502, { error: message.slice(0, 500) });
  }
}

async function motion(req, res) {
  const body = await bodyJson(req);
  const route = body.mode === 'epicycles' ? 'epicycles' : body.mode === 'line-art' ? 'line-art' : null;
  if (!route) return json(res, 400, { error: 'Choose line-art or epicycles processing.' });
  try {
    const response = await fetch('http://127.0.0.1:8765/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: route,
        image: body.image,
        drawing_mode: body.drawing_mode,
        detail: body.detail,
        smoothness: body.smoothness,
        outline_count: body.outline_count,
        inline_count: body.inline_count,
        epicycle_count: body.epicycle_count
      }), signal: AbortSignal.timeout(60_000)
    });
    const payload = await response.json().catch(() => ({ error: 'Python image processor returned an invalid response.' }));
    return json(res, response.status, payload);
  } catch {
    return json(res, 503, { error: 'The Python image processor is not available. Install requirements.txt and restart MotionQ.' });
  }
}

createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  try {
    if (req.method === 'POST' && pathname === '/api/critique') return await critique(req, res);
    if (req.method === 'POST' && pathname === '/api/motion') return await motion(req, res);
    if (req.method === 'POST' && pathname === '/api/export/mp4') return await exportMp4(req, res);
    if (req.method === 'GET' && pathname === '/api/status') return json(res, 200, { gemini: Boolean(process.env.GEMINI_API_KEY), motion: processor.exitCode === null });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });
    const requested = pathname === '/' ? '/index.html' : pathname.startsWith('/assets/') ? '/public' + pathname : pathname;
    const target = resolve(root, '.' + requested);
    if (!target.startsWith(root + sep) && target !== root) return res.writeHead(403).end();
    let body;
    try { body = await readFile(target); }
    catch {
      if (extname(target)) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      body = await readFile(resolve(root, 'index.html'));
    }
    res.writeHead(200, { 'Content-Type': types[extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    json(res, error.status || 500, { error: error.message || 'Request failed.' });
  }
}).listen(port, '127.0.0.1', () => console.log('MotionQ running at http://localhost:' + port));
