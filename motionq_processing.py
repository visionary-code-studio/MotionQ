from __future__ import annotations

import base64
import binascii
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
    epicycle_count: int = Field(default=64, ge=8, le=128)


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


@app.post("/epicycles")
def epicycles(body: MotionRequest):
    image = resize(decode_image(body.image), 512)
    height, width = image.shape[:2]
    alpha = image[:, :, 3] if image.ndim == 3 and image.shape[2] == 4 else None
    if alpha is not None and np.count_nonzero(alpha > 20) < alpha.size * 0.98:
        mask = np.where(alpha > 20, 255, 0).astype(np.uint8)
    else:
        gray = image if image.ndim == 2 else cv2.cvtColor(image[:, :, :3], cv2.COLOR_BGR2GRAY)
        gray = cv2.GaussianBlur(gray, (5, 5), 0)
        _, threshold = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        border = np.concatenate([threshold[0], threshold[-1], threshold[:, 0], threshold[:, -1]])
        mask = cv2.bitwise_not(threshold) if np.mean(border) > 127 else threshold
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        raise HTTPException(status_code=422, detail="No silhouette found. Try a high-contrast shape on a plain background.")
    contour = max(contours, key=cv2.contourArea)
    if cv2.contourArea(contour) < image.shape[0] * image.shape[1] * 0.002:
        raise HTTPException(status_code=422, detail="The silhouette is too small to trace.")
    sampled = sample_contour(contour, 512)
    center = np.mean(sampled, axis=0)
    scale = max(width, height)
    signal = ((sampled[:, 0] - center[0]) + 1j * (sampled[:, 1] - center[1])) / scale
    spectrum = np.fft.fft(signal) / len(signal)
    frequencies = np.fft.fftfreq(len(signal))
    order = np.argsort(np.abs(spectrum))[::-1][:body.epicycle_count]
    terms = [{
        "frequency": int(round(float(frequencies[i] * len(signal)))),
        "real": round(float(spectrum[i].real), 7),
        "imag": round(float(spectrum[i].imag), 7),
        "amplitude": round(float(abs(spectrum[i])), 7),
        "phase": round(float(np.angle(spectrum[i])), 7),
    } for i in order]
    return {"mode": "epicycles", "width": width, "height": height, "terms": terms, "engine": "NumPy FFT + OpenCV"}
