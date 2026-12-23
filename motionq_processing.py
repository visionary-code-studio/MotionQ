from __future__ import annotations

import base64
import binascii
import colorsys
from typing import Literal

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="MotionQ image processing", docs_url=None, redoc_url=None)


class MotionRequest(BaseModel):
    image: str = Field(min_length=32, max_length=28_000_000)
    mode: Literal["line-art", "epicycles"]
    drawing_mode: Literal["outline", "inline", "both"] = "both"
    detail: int = Field(default=6, ge=1, le=10)
    smoothness: int = Field(default=6, ge=1, le=10)
    outline_count: int = Field(default=80, ge=1, le=160)
    inline_count: int = Field(default=40, ge=1, le=120)
    epicycle_count: int = Field(default=128, ge=16, le=512)


class ImageAnalysisRequest(BaseModel):
    image: str = Field(min_length=32, max_length=28_000_000)


def decode_image(value: str) -> np.ndarray:
    try:
        encoded = value.split(",", 1)[1] if value.startswith("data:") else value
        raw = base64.b64decode(encoded, validate=True)
        image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_UNCHANGED)
    except (ValueError, binascii.Error):
        image = None
    if image is None:
        raise HTTPException(status_code=400, detail="Could not decode this image.")
    if image.shape[1] * image.shape[0] > 40_000_000:
        raise HTTPException(status_code=413, detail="Image dimensions exceed the 40 megapixel limit.")
    return image


def resize(image: np.ndarray, maximum: int = 720) -> np.ndarray:
    height, width = image.shape[:2]
    scale = min(1.0, maximum / max(height, width))
    if scale < 1:
        image = cv2.resize(image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)
    return image


def sample_contour(contour: np.ndarray, count: int = 640) -> np.ndarray:
    points = contour[:, 0, :].astype(np.float32)
    if len(points) < 2:
        return points
    closed = np.vstack([points, points[:1]])
    lengths = np.sqrt(np.sum(np.diff(closed, axis=0) ** 2, axis=1))
    cumulative = np.concatenate([[0.0], np.cumsum(lengths)])
    if cumulative[-1] <= 0:
        return points[:1]
    targets = np.linspace(0, cumulative[-1], min(count, max(64, len(points))), endpoint=False)
    result = []
    for target in targets:
        segment = min(np.searchsorted(cumulative, target, side="right") - 1, len(points) - 1)
        length = lengths[segment]
        part = 0 if length == 0 else (target - cumulative[segment]) / length
        result.append(closed[segment] * (1 - part) + closed[segment + 1] * part)
    return np.asarray(result)


def to_bgr_and_alpha(image: np.ndarray) -> tuple[np.ndarray, np.ndarray | None, bool]:
    has_alpha = False
    alpha = None
    if image.ndim == 2:
        bgr = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    elif image.shape[2] == 4:
        alpha = image[:, :, 3]
        has_alpha = bool(np.count_nonzero(alpha < 245) > alpha.size * 0.01)
        bgra = image.astype(np.float32)
        a = bgra[:, :, 3:4] / 255.0
        bgr = (bgra[:, :, :3] * a + 12.0 * (1.0 - a)).astype(np.uint8)
    else:
        bgr = image[:, :, :3]
    return bgr, alpha, has_alpha


def rgb_to_hex(rgb: tuple[int, int, int] | list[int]) -> str:
    r, g, b = (max(0, min(255, int(c))) for c in rgb)
    return f"#{r:02X}{g:02X}{b:02X}"


def rel_luminance(rgb: tuple[int, int, int] | list[int]) -> float:
    def chan(v: int) -> float:
        x = v / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)


def contrast_ratio(rgb1: tuple[int, int, int], rgb2: tuple[int, int, int]) -> float:
    l1, l2 = rel_luminance(rgb1), rel_luminance(rgb2)
    bright, dark = max(l1, l2), min(l1, l2)
    return (bright + 0.05) / (dark + 0.05)


def extract_palette(bgr: np.ndarray, alpha: np.ndarray | None, k: int = 6) -> list[dict]:
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    if alpha is not None and np.count_nonzero(alpha > 32) > 200:
        pixels = rgb[alpha > 32].reshape(-1, 3)
    else:
        pixels = rgb.reshape(-1, 3)
    if len(pixels) == 0:
        return [{"hex": "#8B5CF6", "rgb": [139, 92, 246], "coverage": 100.0, "saturation": 0.63, "luminance": 0.2}]
    if len(pixels) > 12000:
        step = max(1, len(pixels) // 12000)
        pixels = pixels[::step]
    pixels_f = np.float32(pixels)
    actual_k = min(k, max(1, len(np.unique(pixels, axis=0))))
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 1.0)
    cv2.setRNGSeed(42)
    _, labels, centers = cv2.kmeans(pixels_f, actual_k, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.flatten(), minlength=actual_k)
    total = float(counts.sum()) or 1.0
    swatches = []
    for idx in np.argsort(counts)[::-1]:
        r, g, b = (int(round(float(v))) for v in centers[idx])
        h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        swatches.append({
            "hex": rgb_to_hex((r, g, b)),
            "rgb": [r, g, b],
            "coverage": round(float(counts[idx]) / total * 100.0, 1),
            "hue": round(h * 360.0, 1),
            "saturation": round(s, 3),
            "value": round(v, 3),
            "luminance": round(rel_luminance((r, g, b)), 3),
        })
    return swatches


def classify_harmony(palette: list[dict]) -> tuple[str, int]:
    saturated = [c for c in palette if c["saturation"] >= 0.18 and c["coverage"] >= 3.0]
    if len(saturated) <= 1:
        return "Monochromatic / Neutral", 86
    hues = [c["hue"] for c in saturated[:4]]
    diffs = []
    for i in range(len(hues)):
        for j in range(i + 1, len(hues)):
            d = abs(hues[i] - hues[j])
            diffs.append(min(d, 360.0 - d))
    max_diff = max(diffs)
    avg_diff = sum(diffs) / len(diffs)
    if max_diff <= 48:
        return "Analogous", 88
    if 150 <= max_diff <= 180 and len(saturated) <= 3:
        return "Complementary", 85
    if 105 <= max_diff <= 145 and len(saturated) >= 3:
        return "Triadic", 80
    if 130 <= max_diff <= 175 and avg_diff >= 60:
        return "Split-complementary", 82
    if len(saturated) >= 4 and max_diff > 100:
        return "Polychromatic / High variety", 68
    return "Balanced multi-tone", 78


def clamp_score(value: float) -> int:
    return int(round(max(20.0, min(98.0, value))))


def analyze_image_array(image: np.ndarray) -> dict:
    orig_h, orig_w = image.shape[:2]
    scaled = resize(image, 480)
    bgr, alpha, has_alpha = to_bgr_and_alpha(scaled)
    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)

    palette = extract_palette(bgr, alpha, k=6)
    harmony_name, harmony_score = classify_harmony(palette)

    # Luminance & contrast
    p5, p50, p95 = (float(x) for x in np.percentile(gray, [5, 50, 95]))
    dynamic_range = p95 - p5
    mean_brightness = float(np.mean(gray)) / 255.0
    mean_saturation = float(np.mean(hsv[:, :, 1])) / 255.0
    high_sat_share = float(np.mean(hsv[:, :, 1] > 140))

    # Dominant background color sampled from border pixels
    border = np.concatenate([bgr[0, :], bgr[-1, :], bgr[:, 0], bgr[:, -1]], axis=0)
    border_rgb = [int(round(float(x))) for x in np.median(border[:, ::-1], axis=0)]
    bg_hex = rgb_to_hex(tuple(border_rgb))

    # Foreground vs background contrast ratio using furthest-luminance palette swatch
    fg_swatch = max(palette, key=lambda c: contrast_ratio(tuple(c["rgb"]), tuple(border_rgb)))
    best_contrast = round(contrast_ratio(tuple(fg_swatch["rgb"]), tuple(border_rgb)), 2)

    # Edge density & sharpness
    edges = cv2.Canny(gray, 80, 180)
    edge_density = float(np.mean(edges > 0))
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    sharpness_norm = min(1.0, np.log1p(lap_var) / np.log1p(900.0))

    # Visual weight & balance using Sobel gradient magnitude
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    mag = cv2.magnitude(gx, gy)
    mag_sum = float(np.sum(mag)) + 1e-6
    ys, xs = np.mgrid[0:h, 0:w]
    com_x = float(np.sum(xs * mag) / mag_sum) / max(1, w - 1)
    com_y = float(np.sum(ys * mag) / mag_sum) / max(1, h - 1)
    center_offset = float(np.hypot(com_x - 0.5, com_y - 0.5))

    # Left/right bilateral symmetry
    half = w // 2
    left = gray[:, :half].astype(np.float32)
    right = cv2.flip(gray[:, w - half :], 1).astype(np.float32)
    symmetry = 1.0 - float(np.mean(np.abs(left - right))) / 255.0

    # Whitespace / quiet margin ratio (pixels close to border color)
    dist_bg = np.linalg.norm(bgr[:, :, ::-1].astype(np.float32) - np.array(border_rgb, dtype=np.float32), axis=2)
    whitespace_ratio = float(np.mean(dist_bg < 28.0))
    margin_pad_x = max(4, int(w * 0.06))
    margin_pad_y = max(4, int(h * 0.06))
    outer_mask = np.zeros((h, w), dtype=bool)
    outer_mask[:margin_pad_y, :] = True
    outer_mask[-margin_pad_y:, :] = True
    outer_mask[:, :margin_pad_x] = True
    outer_mask[:, -margin_pad_x:] = True
    margin_breathing = float(np.mean(dist_bg[outer_mask] < 30.0))

    # Rule-of-thirds focal alignment
    thirds_pts = [(1 / 3, 1 / 3), (2 / 3, 1 / 3), (1 / 3, 2 / 3), (2 / 3, 2 / 3), (0.5, 0.5)]
    nearest_focal = min(float(np.hypot(com_x - px, com_y - py)) for px, py in thirds_pts)

    # Estimate connected visual regions (hierarchy / clutter)
    _, bin_mask = cv2.threshold(edges, 0, 255, cv2.THRESH_BINARY)
    dilated = cv2.dilate(bin_mask, cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5)), iterations=1)
    num_labels, _, stats, _ = cv2.connectedComponentsWithStats(dilated)
    significant_regions = 0
    area_thresh = w * h * 0.0025
    for i in range(1, num_labels):
        if stats[i, cv2.CC_STAT_AREA] >= area_thresh:
            significant_regions += 1

    # Estimate horizontal text-like bands via morphological gradient
    grad_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    morph_grad = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, grad_kernel)
    _, text_bin = cv2.threshold(morph_grad, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    horiz = cv2.morphologyEx(text_bin, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (11, 2)))
    row_density = np.mean(horiz > 0, axis=1)
    text_bands = int(np.sum((row_density > 0.12) & (row_density < 0.72)))
    text_band_ratio = round(text_bands / max(1, h), 3)

    # Orientation & visual mood heuristic
    aspect = round(orig_w / max(1, orig_h), 3)
    orientation = "landscape" if aspect > 1.15 else "portrait" if aspect < 0.87 else "square"
    is_dark = mean_brightness < 0.42
    if is_dark and high_sat_share > 0.22:
        mood = "Bold & Futuristic"
    elif is_dark and mean_saturation < 0.28:
        mood = "Luxury & Cinematic"
    elif not is_dark and whitespace_ratio > 0.48 and edge_density < 0.09:
        mood = "Clean & Minimal"
    elif mean_saturation > 0.36:
        mood = "Vibrant & Creative"
    else:
        mood = "Editorial & Balanced"

    # Compute transparent, deterministic category scores (0-100)
    contrast_score = clamp_score(40 + min(best_contrast, 10.0) * 5.2 + (dynamic_range / 255.0) * 14)
    balance_score = clamp_score(96 - center_offset * 95 + symmetry * 8)
    alignment_score = clamp_score(52 + symmetry * 32 + (1 - min(nearest_focal * 2.5, 1.0)) * 16)
    spacing_score = clamp_score(44 + min(margin_breathing, 0.92) * 38 + (18 if 0.2 <= whitespace_ratio <= 0.72 else 8))
    composition_score = clamp_score(48 + (1 - min(nearest_focal * 2.2, 1.0)) * 28 + (20 if 0.03 <= edge_density <= 0.18 else 10))
    hierarchy_score = clamp_score(92 - abs(significant_regions - 5) * 4.5 + (dynamic_range / 255.0) * 10)
    readability_score = clamp_score(36 + sharpness_norm * 30 + min(best_contrast, 9.0) * 3.8)
    typography_score = clamp_score(56 + sharpness_norm * 20 + (14 if 0.03 <= text_band_ratio <= 0.55 else 4) + (contrast_score - 60) * 0.25)
    branding_score = clamp_score(harmony_score * 0.58 + (18 if len(palette) >= 2 else 8) + (18 if has_alpha or whitespace_ratio > 0.2 else 10))

    scores = {
        "colorHarmony": clamp_score(harmony_score),
        "typography": typography_score,
        "visualHierarchy": hierarchy_score,
        "alignment": alignment_score,
        "spacing": spacing_score,
        "contrast": contrast_score,
        "composition": composition_score,
        "readability": readability_score,
        "brandingConsistency": branding_score,
        "visualBalance": balance_score,
    }
    overall_score = int(round(sum(scores.values()) / len(scores)))

    # Pick primary, secondary, accent, background roles
    saturated_sorted = sorted(palette, key=lambda c: c["saturation"] * 0.7 + (c["coverage"] / 100.0) * 0.3, reverse=True)
    primary = saturated_sorted[0]["hex"]
    secondary = next((c["hex"] for c in palette if c["hex"] != primary and c["hex"] != bg_hex), palette[min(1, len(palette) - 1)]["hex"])
    accent = next((c["hex"] for c in saturated_sorted if c["hex"] not in (primary, secondary, bg_hex)), "#8B5CF6")
    neutral = min(palette, key=lambda c: c["saturation"])["hex"]

    return {
        "dimensions": {"width": orig_w, "height": orig_h, "aspectRatio": aspect, "orientation": orientation},
        "hasAlpha": has_alpha,
        "palette": palette,
        "roles": {
            "primary": primary,
            "secondary": secondary,
            "accent": accent,
            "background": bg_hex,
            "neutral": neutral,
            "textOnBackground": "#F4F3FB" if rel_luminance(tuple(border_rgb)) < 0.36 else "#111322",
        },
        "harmony": {"type": harmony_name, "score": harmony_score},
        "metrics": {
            "meanBrightness": round(mean_brightness, 3),
            "meanSaturation": round(mean_saturation, 3),
            "highSaturationShare": round(high_sat_share, 3),
            "dynamicRange": round(dynamic_range, 1),
            "contrastRatio": best_contrast,
            "edgeDensity": round(edge_density, 4),
            "sharpness": round(sharpness_norm, 3),
            "laplacianVariance": round(lap_var, 1),
            "symmetry": round(symmetry, 3),
            "whitespaceRatio": round(whitespace_ratio, 3),
            "marginBreathing": round(margin_breathing, 3),
            "centerOfMass": {"x": round(com_x, 3), "y": round(com_y, 3)},
            "significantRegions": significant_regions,
            "textBandRatio": text_band_ratio,
            "isDark": is_dark,
        },
        "mood": mood,
        "overallScore": overall_score,
        "scores": scores,
        "limitations": [
            "Pixel-level analysis (OpenCV + NumPy) accurately measures palette, contrast, balance, symmetry, sharpness, and whitespace.",
            "Exact font names, copywriting semantics, and brand intent cannot be identified from pixels alone.",
        ],
    }


def build_brand_profile(analysis: dict) -> dict:
    m = analysis["metrics"]
    mood = analysis["mood"]
    if mood == "Luxury & Cinematic":
        style = "Refined editorial minimalism with high-contrast drama"
        heading = "High-contrast serif or wide geometric grotesque"
        body = "Clean humanist sans-serif with generous tracking"
        pairings = ["Space Grotesk + DM Sans", "Playfair Display + Inter", "Cormorant Garamond + DM Sans"]
        presets = ["luxury-logo-reveal", "cinematic-reveal", "elegant-fade"]
        desc = "A moody, high-craft visual direction suited to premium product storytelling, flagship reveals, and luxury brand moments."
    elif mood == "Bold & Futuristic":
        style = "Neon-lit tech aesthetic with high chromatic energy"
        heading = "Geometric display or techno-sans grotesque"
        body = "Crisp neutral sans with monospace accents"
        pairings = ["Space Grotesk + DM Mono", "Syne + Inter", "Orbitron + DM Sans"]
        presets = ["neon-pulse", "holographic-reveal", "cyber-glitch"]
        desc = "A forward-looking digital identity built around electric contrast, luminous motion cues, and energetic reveals."
    elif mood == "Clean & Minimal":
        style = "Airy modernist layout anchored by whitespace"
        heading = "Light-to-medium grotesque or neo-grotesk"
        body = "Neutral sans-serif with balanced line height"
        pairings = ["Inter + DM Mono", "DM Sans + Space Grotesk", "Plus Jakarta Sans + Inter"]
        presets = ["smooth-entrance", "clean-typography-reveal", "subtle-parallax"]
        desc = "A calm, deliberate visual identity that prioritizes clarity, negative space, and effortless readability."
    elif mood == "Vibrant & Creative":
        style = "Expressive, saturated palette with playful contrast"
        heading = "Bold expressive display grotesque"
        body = "Friendly rounded or geometric sans-serif"
        pairings = ["Space Grotesk + DM Sans", "Bricolage Grotesque + Inter", "Sora + DM Sans"]
        presets = ["dynamic-zoom", "elastic-bounce", "liquid-motion"]
        desc = "An energetic, personality-forward identity that invites kinetic reveals, elastic transitions, and bold color accents."
    else:
        style = "Structured contemporary editorial balance"
        heading = "Confident geometric grotesque"
        body = "Readable sans-serif for captions and body copy"
        pairings = ["Space Grotesk + DM Sans", "Plus Jakarta Sans + DM Mono", "Manrope + Inter"]
        presets = ["professional-product-reveal", "smooth-fade-in", "minimal-motion"]
        desc = "A versatile, well-proportioned visual identity that adapts smoothly across product launches, social posts, and corporate storytelling."

    return {
        **analysis,
        "visualStyle": style,
        "description": desc,
        "typography": {
            "headingStyle": heading,
            "bodyStyle": body,
            "pairings": pairings,
            "note": "Fonts cannot be reliably identified from raster pixels alone; these are style-matched pairings.",
        },
        "recommendedPresets": presets,
    }


@app.post("/analyze")
def analyze(body: ImageAnalysisRequest):
    image = decode_image(body.image)
    return analyze_image_array(image)


@app.post("/brand-extract")
def brand_extract(body: ImageAnalysisRequest):
    image = decode_image(body.image)
    analysis = analyze_image_array(image)
    return build_brand_profile(analysis)


@app.post("/line-art")
def line_art(body: MotionRequest):
    image = resize(decode_image(body.image), 640)
    if image.ndim == 2:
        gray = image
        color = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    elif image.shape[2] == 4:
        bgra = image.astype(np.float32)
        alpha = bgra[:, :, 3:4] / 255
        color = (bgra[:, :, :3] * alpha + 255 * (1 - alpha)).astype(np.uint8)
        gray = cv2.cvtColor(color, cv2.COLOR_BGR2GRAY)
    else:
        color = image[:, :, :3]
        gray = cv2.cvtColor(color, cv2.COLOR_BGR2GRAY)

    # Build a pencil-like source, then convert it to ordered pen paths.
    try:
        sketch, _ = cv2.pencilSketch(
            color,
            sigma_s=20 + body.detail * 4,
            sigma_r=0.035 + body.detail * 0.004,
            shade_factor=0.04,
        )
    except cv2.error:
        sketch = gray
    diameter = 5 if body.smoothness > 6 else 7
    smooth = cv2.bilateralFilter(sketch, diameter, 35 + body.detail * 3, 35 + body.detail * 3)
    median = float(np.median(smooth))
    lower = max(12, int(median * (0.52 - body.detail * 0.012)))
    upper = min(235, max(lower + 24, int(median * (1.42 - body.detail * 0.012))))
    outlines = cv2.Canny(smooth, lower, upper, L2gradient=True)

    block_size = 15 + (body.detail // 2) * 2
    if block_size % 2 == 0:
        block_size += 1
    inlines = cv2.adaptiveThreshold(
        smooth, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, block_size, max(4, 12 - body.detail)
    )
    inlines = cv2.morphologyEx(inlines, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    height, width = gray.shape

    def paths_from(mask: np.ndarray, limit: int, kind: str) -> list[list[list[float]]]:
        contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
        contours = list(contours)
        contours.sort(key=lambda c: cv2.arcLength(c, False), reverse=True)
        output = []
        minimum_length = max(9, max(width, height) * (0.012 if kind == "outline" else 0.018))
        epsilon = max(0.2, (11 - body.smoothness) * 0.12)
        for contour in contours:
            if cv2.arcLength(contour, False) < minimum_length:
                continue
            approx = cv2.approxPolyDP(contour, epsilon, False)
            points = sample_contour(approx, 360)
            if len(points) < 5:
                continue
            output.append([[round(float(x / max(1, width - 1)), 5), round(float(y / max(1, height - 1)), 5)] for x, y in points])
            if len(output) >= limit:
                break
        return output

    outline_paths = paths_from(outlines, body.outline_count, "outline") if body.drawing_mode in ("outline", "both") else []
    inline_paths = paths_from(inlines, body.inline_count, "inline") if body.drawing_mode in ("inline", "both") else []
    paths = outline_paths + inline_paths
    if not paths:
        raise HTTPException(status_code=422, detail="No drawing strokes found. Try another image or increase detail.")
    return {
        "mode": "line-art", "width": width, "height": height,
        "paths": paths, "outlines": len(outline_paths), "inlines": len(inline_paths),
        "engine": "OpenCV pencil sketch + pen paths"
    }


def _sample_contour_color(bgr: np.ndarray, contour: np.ndarray) -> str:
    pts = contour[:, 0, :]
    h, w = bgr.shape[:2]
    xs = np.clip(pts[:, 0], 0, w - 1)
    ys = np.clip(pts[:, 1], 0, h - 1)
    samples = bgr[ys, xs, ::-1]  # RGB
    # Prefer vibrant/non-near-black pixels when present so neon logos keep true colors
    luma = 0.299 * samples[:, 0] + 0.587 * samples[:, 1] + 0.114 * samples[:, 2]
    bright = samples[luma > 35]
    chosen = np.median(bright, axis=0) if len(bright) >= 5 else np.median(samples, axis=0)
    return rgb_to_hex((int(round(float(chosen[0]))), int(round(float(chosen[1]))), int(round(float(chosen[2])))))


def _order_contours_nn(contours: list[np.ndarray]) -> list[np.ndarray]:
    if len(contours) <= 1:
        return contours
    centroids = [np.mean(c[:, 0, :].astype(np.float32), axis=0) for c in contours]
    remaining = list(range(1, len(contours)))
    ordered = [0]
    while remaining:
        last_pt = centroids[ordered[-1]]
        next_idx = min(remaining, key=lambda i: float(np.sum((centroids[i] - last_pt) ** 2)))
        ordered.append(next_idx)
        remaining.remove(next_idx)
    return [contours[i] for i in ordered]


def _extract_epicycle_contours(image: np.ndarray, detail: int = 7, max_contours: int = 60) -> tuple[list[tuple[np.ndarray, bool]], np.ndarray]:
    bgr, alpha, has_alpha = to_bgr_and_alpha(image)
    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    min_arc = max(24.0, max(w, h) * max(0.03, 0.11 - detail * 0.008))
    min_area = max(18.0, w * h * max(0.00025, 0.0022 - detail * 0.0002))

    selected: list[tuple[np.ndarray, bool]] = []

    def gather_from_mask(mask: np.ndarray, use_ccomp: bool = True) -> list[tuple[np.ndarray, bool]]:
        mode = cv2.RETR_CCOMP if use_ccomp else cv2.RETR_LIST
        contours, hierarchy = cv2.findContours(mask, mode, cv2.CHAIN_APPROX_NONE)
        if not contours:
            return []
        found: list[tuple[np.ndarray, bool]] = []
        hier = hierarchy[0] if hierarchy is not None else None
        for idx, c in enumerate(contours):
            arc = cv2.arcLength(c, True)
            area = abs(cv2.contourArea(c))
            if arc < min_arc or area < min_area:
                continue
            # Skip full-frame outer border contour
            x, y, cw, ch = cv2.boundingRect(c)
            if cw >= w - 3 and ch >= h - 3:
                continue
            is_hole = bool(use_ccomp and hier is not None and hier[idx][3] != -1)
            found.append((c, is_hole))
        return found

    if has_alpha and alpha is not None:
        mask = np.where(alpha > 24, 255, 0).astype(np.uint8)
        selected = gather_from_mask(mask, use_ccomp=True)

    if len(selected) < 2:
        blur = cv2.GaussianBlur(gray, (5, 5), 0)
        _, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        border = np.concatenate([thresh[0], thresh[-1], thresh[:, 0], thresh[:, -1]])
        otsu_mask = cv2.bitwise_not(thresh) if np.mean(border) > 127 else thresh
        otsu_found = gather_from_mask(otsu_mask, use_ccomp=True)

        # For rich multi-color designs/posters/photos, also run bilateral + adaptive/Canny contours
        smooth = cv2.bilateralFilter(bgr, 5, 45, 45)
        smooth_gray = cv2.cvtColor(smooth, cv2.COLOR_BGR2GRAY)
        median = float(np.median(smooth_gray))
        lower = max(14, int(median * (0.55 - detail * 0.02)))
        upper = min(230, max(lower + 25, int(median * (1.38 - detail * 0.02))))
        edges = cv2.Canny(smooth_gray, lower, upper, L2gradient=True)
        # Close tiny 1px gaps so Canny edges form crisp closed Fourier loops
        closed_edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
        edge_found = gather_from_mask(closed_edges, use_ccomp=False)

        # Pick whichever captures more faithful structure of the uploaded design
        if len(edge_found) > len(otsu_found) + 3 or (not otsu_found and edge_found):
            selected = edge_found
        elif len(otsu_found) >= len(selected):
            selected = otsu_found

    if not selected:
        # Last-resort fallback: adaptive threshold for subtle/low-contrast artwork
        block = 15 + (detail // 2) * 2
        if block % 2 == 0:
            block += 1
        adapt = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, block, max(3, 10 - detail))
        selected = gather_from_mask(adapt, use_ccomp=True)

    # Sort largest first, then deduplicate near-identical overlapping edge contours
    selected.sort(key=lambda item: cv2.arcLength(item[0], True), reverse=True)
    deduped: list[tuple[np.ndarray, bool]] = []
    seen_meta: list[tuple[float, float, float]] = []
    for c, is_hole in selected:
        arc = cv2.arcLength(c, True)
        m = cv2.moments(c)
        if m["m00"] > 0:
            cx, cy = m["m10"] / m["m00"], m["m01"] / m["m00"]
        else:
            cx, cy = float(np.mean(c[:, 0, 0])), float(np.mean(c[:, 0, 1]))
        dup = False
        for sx, sy, sa in seen_meta:
            if abs(cx - sx) < 6 and abs(cy - sy) < 6 and abs(arc - sa) / max(1.0, sa) < 0.14:
                dup = True
                break
        if not dup:
            deduped.append((c, is_hole))
            seen_meta.append((cx, cy, arc))
        if len(deduped) >= max_contours:
            break

    # Nearest-neighbor path order so the epicycle pen flows smoothly across the artwork
    ordered_contours = _order_contours_nn([c for c, _ in deduped])
    hole_map = {id(c): h_flag for c, h_flag in deduped}
    return [(c, hole_map.get(id(c), False)) for c in ordered_contours], bgr


@app.post("/epicycles")
def epicycles(body: MotionRequest):
    image = resize(decode_image(body.image), 680)
    height, width = image.shape[:2]
    max_contours = min(64, max(20, 14 + body.detail * 5))
    extracted, bgr = _extract_epicycle_contours(image, detail=body.detail, max_contours=max_contours)
    if not extracted:
        raise HTTPException(status_code=422, detail="No shapes found. Try increasing Detail or uploading a clearer image.")

    # Compute ONE global bounding box so EVERY contour & hole lands at its exact pixel coordinate
    all_pts = np.vstack([c[:, 0, :] for c, _ in extracted]).astype(np.float32)
    min_x, min_y = np.min(all_pts, axis=0)
    max_x, max_y = np.max(all_pts, axis=0)
    cx = float((min_x + max_x) / 2.0)
    cy = float((min_y + max_y) / 2.0)
    global_scale = max(1.0, float(max(max_x - min_x, max_y - min_y)))

    total_arc = sum(max(1.0, float(cv2.arcLength(c, True))) for c, _ in extracted)
    requested_max = int(body.epicycle_count)
    components = []
    total_terms = 0

    for c, is_hole in extracted:
        arc = max(1.0, float(cv2.arcLength(c, True)))
        weight = arc / total_arc
        sample_target = min(512, max(64, int(round(arc * 1.15))))
        if sample_target % 2 == 1:
            sample_target += 1
        sampled = sample_contour(c, sample_target)
        if len(sampled) < 8:
            continue
        signal = ((sampled[:, 0] - cx) + 1j * (sampled[:, 1] - cy)) / global_scale
        n = len(signal)
        spectrum = np.fft.fft(signal) / n
        frequencies = np.fft.fftfreq(n)

        # Allocate harmonics generously to preserve sharp corners & curves accurately
        k = min(n, max(24, min(requested_max, int(round(requested_max * max(0.32, min(1.0, weight * 4.5)))))))
        # Keep DC term (frequency == 0) FIRST so arms jump directly from center to contour position
        mags = np.abs(spectrum)
        dc_idx = 0
        other_indices = [int(i) for i in np.argsort(mags)[::-1] if int(i) != dc_idx][: max(0, k - 1)]
        order = [dc_idx] + other_indices

        terms = [{
            "frequency": int(round(float(frequencies[i] * n))),
            "real": round(float(spectrum[i].real), 6),
            "imag": round(float(spectrum[i].imag), 6),
            "amplitude": round(float(abs(spectrum[i])), 6),
            "phase": round(float(np.angle(spectrum[i])), 6),
        } for i in order]
        total_terms += len(terms)
        components.append({
            "terms": terms,
            "samples": min(360, max(72, int(round(arc * 0.65)))),
            "weight": round(weight, 6),
            "color": _sample_contour_color(bgr, c),
            "isHole": is_hole,
        })

    if not components:
        raise HTTPException(status_code=422, detail="Could not reconstruct contours from this image.")

    return {
        "mode": "epicycles",
        "width": width,
        "height": height,
        "components": components,
        "terms": components[0]["terms"],
        "contourCount": len(components),
        "totalTerms": total_terms,
        "engine": "NumPy FFT Multi-Contour Epicycles + OpenCV",
    }
