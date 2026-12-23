from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import tempfile
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from motionq_processing import (
    ImageAnalysisRequest,
    MotionRequest,
    analyze_image_array,
    build_brand_profile,
    decode_image,
    epicycles,
    line_art,
)

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="MotionQ", docs_url=None, redoc_url=None)
app.mount("/assets", StaticFiles(directory=ROOT / "public" / "assets"), name="assets")

ALLOWED_PRESETS = [
    "cinematic-reveal", "luxury-logo-reveal", "smooth-fade-in", "dramatic-entrance", "professional-product-reveal",
    "neon-pulse", "cyber-glitch", "holographic-reveal", "digital-distortion", "futuristic-energy",
    "liquid-motion", "3d-pop", "elastic-bounce", "floating-elements", "dynamic-zoom",
    "smooth-entrance", "elegant-fade", "subtle-parallax", "clean-typography-reveal", "minimal-motion",
]


class CritiqueRequest(BaseModel):
    image: str
    category: str = "graphic design"
    audience: str = "not specified"


class DoctorRequest(BaseModel):
    image: str
    category: str = "graphic design"
    audience: str = "general audience"


class DirectorRequest(BaseModel):
    image: str
    goal: str = ""


class ChatRequest(BaseModel):
    message: str


def image_payload(data_url: str) -> tuple[str, str]:
    import base64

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


async def call_gemini_json(parts: list[dict], schema: dict) -> tuple[dict, str]:
    import urllib.request

    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(503, "GEMINI_API_KEY not configured")
    model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def _req():
        request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={
            "Content-Type": "application/json", "x-goog-api-key": api_key
        })
        with urllib.request.urlopen(request, timeout=45) as response:
            return json.loads(response.read())

    result = await asyncio.to_thread(_req)
    text = "".join(part.get("text", "") for part in result["candidates"][0]["content"]["parts"])
    return json.loads(text), model


def build_local_doctor_report(cv: dict) -> dict:
    s = cv["scores"]
    m = cv["metrics"]
    strengths, weaknesses, recs = [], [], []
    if s["colorHarmony"] >= 80:
        strengths.append(f"{cv['harmony']['type']} palette holds strong visual cohesion ({cv['harmony']['score']}/100).")
    else:
        recs.append({"category": "Color Harmony", "priority": "High impact", "title": "Tighten the palette to 2–3 core hues", "action": "Assign one dominant color, one supporting tone, and one accent.", "applyPatch": {"strokeColor": cv["roles"]["primary"], "background": "#070812"}})
    if m["contrastRatio"] >= 4.5:
        strengths.append(f"Foreground-to-background contrast reaches {m['contrastRatio']}:1, supporting clear legibility.")
    else:
        weaknesses.append(f"Measured contrast ratio ({m['contrastRatio']}:1) is below the WCAG AA 4.5:1 benchmark.")
        recs.append({"category": "Contrast", "priority": "High impact", "title": "Increase tonal separation against the backdrop", "action": "Deepen the stage background or lift focal brightness.", "applyPatch": {"background": "#05060e"}})
    if m["marginBreathing"] >= 0.65:
        strengths.append("Outer margins provide healthy breathing room around the focal composition.")
    else:
        weaknesses.append("Elements sit close to the outer frame edges.")
        recs.append({"category": "Spacing", "priority": "Consider", "title": "Add generous framing padding", "action": "Use moderated motion intensity inside the canvas.", "applyPatch": {"intensity": 48}})
    if s["visualBalance"] >= 78:
        strengths.append(f"Visual weight is well balanced (symmetry {round(m['symmetry']*100)}%).")
    else:
        weaknesses.append("Gradient mass leans off-center; deliberate counter-balance could sharpen the frame.")
    if m["sharpness"] >= 0.55:
        strengths.append("Source artwork sharpness is crisp for 1080p motion scaling.")
    else:
        weaknesses.append("Edge sharpness is soft; avoid aggressive zoom scaling.")
        recs.append({"category": "Readability", "priority": "Consider", "title": "Use gentle scale motion", "action": "Prefer smooth fade over deep zoom.", "applyPatch": {"presetId": "smooth-fade-in"}})
    if not strengths:
        strengths.append("Image loaded cleanly and is ready for non-destructive motion styling.")
    if not weaknesses:
        weaknesses.append("Minor refinements to pacing and framing can elevate perceived polish.")

    motion_styles = (
        [{"presetId": "luxury-logo-reveal", "reason": "Matches moody contrast with refined shimmer."}, {"presetId": "cinematic-reveal", "reason": "Adds depth framing and controlled settle."}]
        if cv["mood"] == "Luxury & Cinematic"
        else [{"presetId": "neon-pulse", "reason": "Amplifies saturated highlights."}, {"presetId": "holographic-reveal", "reason": "Pairs cleanly with dark digital tone."}]
        if cv["mood"] == "Bold & Futuristic"
        else [{"presetId": "smooth-entrance", "reason": "Preserves generous whitespace."}, {"presetId": "clean-typography-reveal", "reason": "Delivers crisp wipe motion."}]
    )
    return {
        "source": "opencv",
        "engineLabel": "OpenCV Pixel Analysis",
        "overallScore": cv["overallScore"],
        "summary": f"Measured a {cv['mood'].lower()} {cv['dimensions']['orientation']} composition ({cv['dimensions']['width']}×{cv['dimensions']['height']}) with {cv['harmony']['type'].lower()} harmony and {m['contrastRatio']}:1 contrast.",
        "scores": s,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "recommendations": recs or [{"category": "Composition", "priority": "Consider", "title": "Add directional motion pacing", "action": "Try an ease-out entrance followed by a calm hold.", "applyPatch": {"presetId": motion_styles[0]["presetId"]}}],
        "colorCombos": [
            {"name": "Extracted Brand Core", "colors": [cv["roles"]["background"], cv["roles"]["primary"], cv["roles"]["accent"]]},
            {"name": "MotionQ Electric", "colors": ["#070812", "#2563EB", "#8B5CF6"]},
            {"name": "Neon Editorial", "colors": ["#080912", "#8B5CF6", "#F43F5E"]},
        ],
        "typographyRecommendations": ["Pair Space Grotesk headlines with DM Sans body text.", "Use DM Mono with wide tracking for subtle labels."],
        "suggestedMotionStyles": motion_styles,
        "cv": cv,
        "limitations": [*cv["limitations"], "Configure GEMINI_API_KEY to combine these measured metrics with Vision AI semantic critique."],
    }


def build_local_director_concepts(cv: dict, goal: str = "") -> dict:
    ori = cv["dimensions"]["orientation"]
    aspect = "9:16" if ori == "portrait" else "1:1" if ori == "square" else "16:9"
    primary, accent = cv["roles"]["primary"], cv["roles"]["accent"]
    bg = cv["roles"]["background"] if cv["metrics"]["isDark"] else "#070812"
    lg = goal.lower()
    return {
        "source": "cv-heuristic",
        "engineLabel": "OpenCV Creative Director",
        "understanding": {
            "designType": "Social Graphic / Logo Mark" if ori == "square" else "Poster / Vertical Design" if ori == "portrait" else "Banner / Landscape Graphic",
            "visualElements": f"{cv['metrics']['significantRegions']} primary regions · {round(cv['metrics']['edgeDensity']*100)}% edge detail",
            "palette": [p["hex"] for p in cv["palette"][:5]],
            "typographyNote": "Horizontal text-like bands detected; wipe/fade reveals protect readability." if cv["metrics"]["textBandRatio"] > 0.12 else "Graphic-forward composition suits scale and glow reveals.",
            "brandPersonality": cv["mood"],
            "composition": f"{cv['harmony']['type']} harmony · {cv['metrics']['contrastRatio']}:1 contrast · {round(cv['metrics']['whitespaceRatio']*100)}% quiet space",
        },
        "concepts": [
            {"id": "concept-1", "title": "Cinematic Luxury Reveal", "style": "Premium & elegant", "description": f"Controlled entrance with radial vignette tailored to your {cv['harmony']['type'].lower()} palette.", "motion": "Slow zoom settle, smooth opacity ramp, sheen sweep", "presetId": "luxury-logo-reveal" if cv["mood"] == "Luxury & Cinematic" else "cinematic-reveal", "duration": 5, "intensity": 58, "easing": "cubic", "aspect": aspect, "colorTreatment": {"background": bg, "strokeColor": primary, "accentColor": "#8B5CF6"}, "bestFor": "Luxury branding, hero showcases"},
            {"id": "concept-2", "title": "Futuristic Neon Experience", "style": "Modern & futuristic", "description": f"Rhythmic electric aura amplifying {primary} highlights for instant impact.", "motion": "Neon glow pulse, orbital rings, energetic scale-in", "presetId": "neon-pulse" if cv["metrics"]["highSaturationShare"] > 0.25 else "holographic-reveal", "duration": 4.5, "intensity": 76, "easing": "easeInOut", "aspect": "9:16" if ("reel" in lg or "short" in lg) else aspect, "colorTreatment": {"background": "#050611", "strokeColor": "#3B82F6", "accentColor": "#EC4899"}, "bestFor": "Tech brands, Instagram Reels, launches"},
            {"id": "concept-3", "title": "Minimal Professional Motion", "style": "Clean & sophisticated", "description": f"Distraction-free drift protecting your {round(cv['metrics']['whitespaceRatio']*100)}% breathing space.", "motion": "Gentle glide, soft fade, subtle parallax", "presetId": "clean-typography-reveal" if cv["metrics"]["textBandRatio"] > 0.14 else "subtle-parallax", "duration": 4.5, "intensity": 34, "easing": "easeOut", "aspect": aspect, "colorTreatment": {"background": "#080912", "strokeColor": "#F4F3FB", "accentColor": accent}, "bestFor": "Corporate branding, LinkedIn, decks"},
        ],
        "note": "Concepts are grounded in measured OpenCV image features. Add GEMINI_API_KEY for full multimodal Vision AI direction.",
    }


def has_ffmpeg() -> bool:
    return bool(os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg"))


@app.get("/api/status")
async def status():
    return {
        "gemini": bool(os.getenv("GEMINI_API_KEY")),
        "motion": True,
        "ffmpeg": has_ffmpeg(),
        "analysis": True,
        "model": os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
    }


@app.get("/api/export/capabilities")
async def export_capabilities():
    return {"webm": True, "mp4": has_ffmpeg(), "png": True, "maxResolution": "4k"}


@app.post("/api/motion")
async def motion(body: MotionRequest):
    if body.mode == "line-art":
        return line_art(body)
    if body.mode == "epicycles":
        return epicycles(body)
    raise HTTPException(400, "Choose line-art or epicycles processing.")


@app.post("/api/analyze")
async def analyze(body: ImageAnalysisRequest):
    image_payload(body.image)
    return analyze_image_array(decode_image(body.image))


@app.post("/api/brand-extract")
async def brand_extract(body: ImageAnalysisRequest):
    image_payload(body.image)
    return build_brand_profile(analyze_image_array(decode_image(body.image)))


@app.post("/api/doctor")
async def doctor(body: DoctorRequest):
    mime, encoded = image_payload(body.image)
    cv = analyze_image_array(decode_image(body.image))
    local = build_local_doctor_report(cv)
    if not os.getenv("GEMINI_API_KEY"):
        return local
    try:
        prompt = f"You are MotionQ AI Design Doctor. Inspect the uploaded {body.category[:80]} (audience: {body.audience[:160]}). Measured OpenCV metrics: {json.dumps({'mood': cv['mood'], 'contrastRatio': cv['metrics']['contrastRatio'], 'harmony': cv['harmony'], 'palette': [p['hex'] for p in cv['palette'][:5]]})}. Return concise JSON."
        schema = {
            "type": "OBJECT",
            "properties": {
                "summary": {"type": "STRING"},
                "strengths": {"type": "ARRAY", "items": {"type": "STRING"}},
                "weaknesses": {"type": "ARRAY", "items": {"type": "STRING"}},
                "typographyRecommendations": {"type": "ARRAY", "items": {"type": "STRING"}},
                "recommendations": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {"category": {"type": "STRING"}, "priority": {"type": "STRING"}, "title": {"type": "STRING"}, "action": {"type": "STRING"}}, "required": ["category", "priority", "title", "action"]}},
            },
            "required": ["summary", "strengths", "weaknesses", "recommendations"],
        }
        parsed, model = await call_gemini_json([{"text": prompt}, {"inline_data": {"mime_type": mime, "data": encoded}}], schema)
        return {
            **local,
            "source": "gemini+opencv",
            "engineLabel": f"Gemini ({model}) + OpenCV",
            "summary": str(parsed.get("summary") or local["summary"])[:600],
            "strengths": (parsed.get("strengths") or local["strengths"])[:5],
            "weaknesses": (parsed.get("weaknesses") or local["weaknesses"])[:5],
            "typographyRecommendations": (parsed.get("typographyRecommendations") or local["typographyRecommendations"])[:4],
            "recommendations": parsed.get("recommendations", local["recommendations"])[:5],
        }
    except Exception:
        return local


@app.post("/api/director")
async def director(body: DirectorRequest):
    mime, encoded = image_payload(body.image)
    cv = analyze_image_array(decode_image(body.image))
    local = build_local_director_concepts(cv, body.goal)
    if not os.getenv("GEMINI_API_KEY"):
        return local
    try:
        prompt = f"You are MotionQ AI Creative Director. Palette: {[p['hex'] for p in cv['palette'][:5]]}, mood: {cv['mood']}, goal: {body.goal[:180]}. Propose 3 distinct concepts using ONLY presetId from: {', '.join(ALLOWED_PRESETS)}."
        schema = {
            "type": "OBJECT",
            "properties": {"concepts": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "style": {"type": "STRING"}, "description": {"type": "STRING"}, "motion": {"type": "STRING"}, "presetId": {"type": "STRING"}, "duration": {"type": "NUMBER"}, "intensity": {"type": "INTEGER"}, "bestFor": {"type": "STRING"}}, "required": ["title", "style", "description", "motion", "presetId", "duration", "intensity", "bestFor"]}}},
            "required": ["concepts"],
        }
        parsed, model = await call_gemini_json([{"text": prompt}, {"inline_data": {"mime_type": mime, "data": encoded}}], schema)
        items = parsed.get("concepts") or []
        if len(items) >= 3:
            concepts = []
            for i, c in enumerate(items[:3]):
                pid = c.get("presetId") if c.get("presetId") in ALLOWED_PRESETS else local["concepts"][i]["presetId"]
                concepts.append({
                    "id": f"concept-{i+1}", "title": str(c["title"])[:80], "style": str(c["style"])[:60],
                    "description": str(c["description"])[:260], "motion": str(c["motion"])[:140], "presetId": pid,
                    "duration": max(2, min(120, float(c.get("duration") or 5))), "intensity": max(15, min(100, int(c.get("intensity") or 60))),
                    "easing": local["concepts"][i]["easing"], "aspect": local["concepts"][i]["aspect"],
                    "colorTreatment": local["concepts"][i]["colorTreatment"], "bestFor": str(c["bestFor"])[:120],
                })
            return {**local, "source": "gemini+opencv", "engineLabel": f"Gemini ({model}) + OpenCV", "concepts": concepts}
    except Exception:
        pass
    return local


@app.post("/api/director/chat")
async def director_chat(body: ChatRequest):
    m = body.message.strip().lower()[:500]
    if not m:
        raise HTTPException(400, "Enter an instruction for the AI Creative Assistant.")
    patch, notes = {}, []
    if any(w in m for w in ("cinematic", "luxury", "premium", "elegant")):
        patch["presetId"] = "luxury-logo-reveal" if ("logo" in m or "luxury" in m) else "cinematic-reveal"
        notes.append(f"switched preset to {patch['presetId']}")
    elif any(w in m for w in ("glitch", "cyber")):
        patch["presetId"], patch["intensity"] = "cyber-glitch", 86
        notes.append("applied Cyber Glitch")
    elif any(w in m for w in ("futuristic", "neon", "tech")):
        patch["presetId"], patch["strokeColor"], patch["accentColor"] = "neon-pulse", "#3B82F6", "#EC4899"
        notes.append("applied Neon Pulse styling")
    elif any(w in m for w in ("minimal", "corporate", "clean")):
        patch["presetId"], patch["intensity"] = "minimal-motion", 28
        notes.append("switched to minimal motion")
    if any(w in m for w in ("subtle", "calm", "soft", "gentle")):
        patch["intensity"] = 32
        notes.append("lowered intensity to 32%")
    if any(w in m for w in ("faster", "speed", "quick")):
        patch["duration"] = 3.5
        notes.append("shortened duration to 3.5s")
    elif any(w in m for w in ("slower", "longer")):
        patch["duration"] = 7
        notes.append("extended duration to 7s")
    if any(w in m for w in ("reel", "story", "stories", "short", "9:16", "vertical")):
        patch["aspect"], patch["resolution"] = "9:16", "1080x1920"
        notes.append("formatted for 9:16 vertical")
    elif any(w in m for w in ("16:9", "landscape", "youtube video")):
        patch["aspect"], patch["resolution"] = "16:9", "1920x1080"
        notes.append("formatted for 16:9 landscape")
    elif any(w in m for w in ("square", "1:1", "instagram post", "linkedin post")):
        patch["aspect"], patch["resolution"] = "1:1", "1080x1080"
        notes.append("formatted for 1:1 square")
    if not notes:
        patch["presetId"], patch["intensity"] = "cinematic-reveal", 60
        return {"source": "local-intent", "patch": patch, "reply": "Applied Cinematic Reveal at 60% intensity. Try asking for 'futuristic', 'subtle', 'slower', or 'Instagram Reels'."}
    return {"source": "local-intent", "patch": patch, "reply": "Done — I " + ", ".join(notes) + "."}


@app.post("/api/critique")
async def critique(body: CritiqueRequest):
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(503, "Gemini Design Critic is awaiting server-side API configuration.")
    mime, encoded = image_payload(body.image)
    prompt = f"You are MotionQ, a practical graphic design critic. Category: {body.category[:80]}, audience: {body.audience[:160]}. Return score 0-100, summary, and one prioritized suggestion."
    schema = {
        "type": "OBJECT",
        "properties": {
            "score": {"type": "INTEGER"}, "summary": {"type": "STRING"},
            "suggestion": {"type": "OBJECT", "properties": {"priority": {"type": "STRING", "enum": ["High impact", "Consider"]}, "title": {"type": "STRING"}, "why": {"type": "STRING"}, "action": {"type": "STRING"}}, "required": ["priority", "title", "why", "action"]},
        },
        "required": ["score", "summary", "suggestion"],
    }
    try:
        data, model = await call_gemini_json([{"text": prompt}, {"inline_data": {"mime_type": mime, "data": encoded}}], schema)
        score = int(data["score"])
        suggestion = data["suggestion"]
        return {"score": max(0, min(100, score)), "summary": str(data.get("summary", ""))[:500], "suggestion": {"priority": "High impact" if suggestion.get("priority") == "High impact" else "Consider", "title": str(suggestion["title"])[:180], "why": str(suggestion.get("why", ""))[:500], "action": str(suggestion.get("action", ""))[:500]}, "model": model}
    except Exception as error:
        raise HTTPException(502, str(error)[:500] or "Gemini could not analyse this image.")


@app.post("/api/export/mp4")
async def export_mp4(request: Request):
    ffmpeg = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")
    if not ffmpeg:
        raise HTTPException(503, "MP4 encoding needs FFmpeg on the server. Export a WebM reel instead.")
    data = await request.body()
    if not data or len(data) > 120 * 1024 * 1024:
        raise HTTPException(413 if data else 400, "The recording is empty or larger than 120 MB.")
    qp = request.query_params
    try:
        rw = int(qp.get("width", "0"))
        rh = int(qp.get("height", "0"))
        rfps = int(qp.get("fps", "0"))
        rcrf = max(14, min(30, int(qp.get("crf", "20"))))
    except ValueError:
        rw, rh, rfps, rcrf = 0, 0, 0, 20

    with tempfile.TemporaryDirectory(prefix="motionq-") as folder:
        source, target = Path(folder) / "reel.webm", Path(folder) / "reel.mp4"
        source.write_bytes(data)
        args = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?"]
        if 256 <= rw <= 4096 and 256 <= rh <= 4096:
            args += ["-vf", f"scale={rw - (rw % 2)}:{rh - (rh % 2)}:flags=lanczos"]
        if rfps in (24, 30, 60):
            args += ["-r", str(rfps)]
        args += ["-c:v", "libx264", "-preset", "medium", "-crf", str(rcrf), "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(target)]
        process = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        _, error = await process.communicate()
        if process.returncode != 0 or not target.exists():
            raise HTTPException(422, error.decode("utf-8", "replace")[-1000:] or "MP4 encoding failed.")
        return Response(target.read_bytes(), media_type="video/mp4", headers={"Content-Disposition": 'attachment; filename="motionq-reel.mp4"', "Cache-Control": "no-store"})


PUBLIC_FILES = {"index.html", "app.css", "app.js"}


@app.get("/{path:path}")
async def pages(path: str):
    clean = path.lstrip("/")
    requested = (ROOT / clean).resolve()
    no_cache = {"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"}
    if clean in PUBLIC_FILES and requested.is_relative_to(ROOT) and requested.is_file():
        return FileResponse(requested, headers=no_cache)
    if clean.startswith("js/") and requested.suffix == ".js" and requested.is_relative_to((ROOT / "js").resolve()) and requested.is_file():
        return FileResponse(requested, media_type="text/javascript; charset=utf-8", headers=no_cache)
    if "." in Path(clean).name:
        raise HTTPException(404, "Not found")
    return FileResponse(ROOT / "index.html", media_type="text/html", headers=no_cache)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ["PORT"]))
