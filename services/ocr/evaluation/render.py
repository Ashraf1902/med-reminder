"""Renders synthetic medicine-box photos for the OCR evaluation."""

from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

from .cases import EvalCase

WIDTH = 1000
HEIGHT = 750
BACKGROUND = (246, 245, 240)


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for name in ("arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # older Pillow
        return ImageFont.load_default()


def _base(case: EvalCase) -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    draw = ImageDraw.Draw(image)

    draw.rectangle((28, 28, WIDTH - 28, HEIGHT - 28), outline=(120, 120, 120), width=3)
    draw.text((55, 40), "Rx", fill=(90, 90, 90), font=_font(36))

    draw.text((70, 95), case.name.upper(), fill=(20, 20, 20), font=_font(72))
    draw.text((70, 215), case.strength, fill=(30, 30, 30), font=_font(50))
    draw.text((70, 295), case.form, fill=(40, 40, 40), font=_font(42))

    y = 420
    for line in case.extra_lines:
        draw.text((70, y), line, fill=(105, 105, 105), font=_font(30))
        y += 48
    return image


def _glare(image: Image.Image, strength: float, offset: int) -> Image.Image:
    overlay = Image.new("RGBA", image.size, (255, 255, 255, 0))
    draw = ImageDraw.Draw(overlay)
    draw.ellipse(
        (WIDTH // 2 + offset, 60, WIDTH + 220, 420),
        fill=(255, 255, 255, int(170 * strength)),
    )
    return Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")


def _noise(image: Image.Image, amount: int) -> Image.Image:
    noise = Image.effect_noise(image.size, amount).convert("L")
    return Image.blend(image, Image.merge("RGB", (noise, noise, noise)), 0.12)


def render(case: EvalCase) -> Image.Image:
    image = _base(case)

    if case.effect == "blur":
        image = image.filter(ImageFilter.GaussianBlur(radius=1.5))
    elif case.effect == "glare":
        image = _glare(image, 1.0, -140)
    elif case.effect == "tilt":
        image = image.rotate(-7, expand=True, fillcolor=BACKGROUND)
        image = image.resize((WIDTH, HEIGHT), Image.Resampling.BICUBIC)
    elif case.effect == "lowlight":
        image = ImageEnhance.Brightness(image).enhance(0.72)
        image = ImageEnhance.Contrast(image).enhance(0.9)
    elif case.effect == "noise":
        image = _noise(image, 90)
        image = image.filter(ImageFilter.GaussianBlur(radius=0.4))

    return image


def write(case: EvalCase, directory: Path) -> Path:
    image = render(case)
    path = directory / f"{case.id}-{case.effect}.jpg"
    quality = 55 if case.effect in {"noise", "blur"} else 82
    image.save(path, format="JPEG", quality=quality)
    return path


def to_png_bytes(case: EvalCase) -> bytes:
    buffer = io.BytesIO()
    render(case).save(buffer, format="PNG")
    return buffer.getvalue()
