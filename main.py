from __future__ import annotations

import asyncio
import json
import os
import shutil
import tempfile
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from motionq_processing import MotionRequest, epicycles, line_art

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="MotionQ", docs_url=None, redoc_url=None)
app.mount("/assets", StaticFiles(directory=ROOT / "public" / "assets"), name="assets")


class CritiqueRequest(BaseModel):
    image: str
    category: str = "graphic design"
    audience: str = "not specified"


def image_payload(data_url: str) -> tuple[str, str]:
    import base64
    import re

    match = re.fullmatch(r"data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)", data_url or "")
    if not match:
        raise HTTPException(400, "Use a PNG, JPG, or WebP image for this operation.")
    try:
        image = base64.b64decode(match.group(2), validate=True)
    except ValueError:
        raise HTTPException(400, "The uploaded image could not be decoded.")
    if not image or len(image) > 20 * 1024 * 1024:
        raise HTTPException(413, "Image must be smaller than 20 MB.")
    return match.group(1), match.group(2)


@app.get("/api/status")
async def status():
    return {"gemini": bool(os.getenv("GEMINI_API_KEY")), "motion": True}


@app.post("/api/motion")
async def motion(body: MotionRequest):
    if body.mode == "line-art":
        return line_art(body)
    if body.mode == "epicycles":
        return epicycles(body)
    raise HTTPException(400, "Choose line-art or epicycles processing.")


@app.post("/api/critique")
async def critique(body: CritiqueRequest):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(503, "Gemini Design Critic is awaiting server-side API configuration.")
    import base64
    import urllib.error
    import urllib.request

    mime, encoded = image_payload(body.image)
    category = body.category[:80]
    audience = body.audience[:160]
    model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    prompt = (
        "You are MotionQ, a practical graphic design critic. Inspect the uploaded design image itself. "
        "Evaluate the current execution as helpful heuristic guidance, never as objective artistic truth. "
        f"Consider its stated category ({category}) and audience ({audience}). Return one overall score from 0 to 100, "
        "one concise summary of what is working now, and exactly ONE prioritized suggestion. The suggestion must name "
        "one actionable improvement and explain why it matters. Do not invent unreadable text or claim certainty about details you cannot see."
    )
    payload = {
        "contents": [{"role": "user", "parts": [
            {"text": prompt}, {"inline_data": {"mime_type": mime, "data": encoded}}
        ]}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": {
            "type": "OBJECT", "properties": {
                "score": {"type": "INTEGER"}, "summary": {"type": "STRING"},
                "suggestion": {"type": "OBJECT", "properties": {
                    "priority": {"type": "STRING", "enum": ["High impact", "Consider"]},
                    "title": {"type": "STRING"}, "why": {"type": "STRING"}, "action": {"type": "STRING"}
                }, "required": ["priority", "title", "why", "action"]}
            }, "required": ["score", "summary", "suggestion"]
        }}
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def call_gemini():
        request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={
            "Content-Type": "application/json", "x-goog-api-key": api_key
        })
        with urllib.request.urlopen(request, timeout=45) as response:
            return json.loads(response.read())

    try:
        result = await asyncio.to_thread(call_gemini)
        text = "".join(part.get("text", "") for part in result["candidates"][0]["content"]["parts"])
        data = json.loads(text)
        score = int(data["score"])
        suggestion = data["suggestion"]
        if not 0 <= score <= 100 or not suggestion.get("title") or not suggestion.get("action"):
            raise ValueError("Critique did not match the expected shape.")
        return {"score": score, "summary": str(data.get("summary", ""))[:500], "suggestion": {
            "priority": "High impact" if suggestion.get("priority") == "High impact" else "Consider",
            "title": str(suggestion["title"])[:180], "why": str(suggestion.get("why", ""))[:500],
            "action": str(suggestion["action"])[:500]
        }, "model": model}
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:500]
        raise HTTPException(502, detail or "Gemini could not analyse this image.")
    except Exception as error:
        raise HTTPException(502, str(error)[:500] or "Gemini could not analyse this image.")


@app.post("/api/export/mp4")
async def export_mp4(request: Request):
    ffmpeg = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")
    if not ffmpeg:
        raise HTTPException(503, "MP4 encoding needs FFmpeg on the server. Export a WebM reel instead.")
    data = await request.body()
    if not data or len(data) > 80 * 1024 * 1024:
        raise HTTPException(413 if data else 400, "The recording is empty or larger than 80 MB.")
    with tempfile.TemporaryDirectory(prefix="motionq-") as folder:
        source, target = Path(folder) / "reel.webm", Path(folder) / "reel.mp4"
        source.write_bytes(data)
        process = await asyncio.create_subprocess_exec(
            ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
            "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "medium",
            "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", str(target), stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE
        )
        _, error = await process.communicate()
        if process.returncode != 0 or not target.exists():
            raise HTTPException(422, error.decode("utf-8", "replace")[-1000:] or "MP4 encoding failed.")
        return Response(target.read_bytes(), media_type="video/mp4", headers={
            "Content-Disposition": 'attachment; filename="motionq-reel.mp4"', "Cache-Control": "no-store"
        })


@app.get("/{path:path}")
async def pages(path: str):
    requested = (ROOT / path).resolve()
    if requested.is_relative_to(ROOT) and requested.is_file():
        return FileResponse(requested)
    if "." in Path(path).name:
        raise HTTPException(404, "Not found")
    return FileResponse(ROOT / "index.html", media_type="text/html")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ["PORT"]))
