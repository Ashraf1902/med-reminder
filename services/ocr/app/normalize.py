"""Image validation and normalisation.

Only real JPEG and PNG files are accepted, EXIF orientation is applied and the
result is re-encoded so metadata (including location and device data) never
reaches OCR or storage.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 8 * 1024 * 1024
MAX_DIMENSION = 2200
JPEG_QUALITY = 85

_JPEG_MAGIC = b"\xff\xd8\xff"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


class InvalidImageError(ValueError):
    """The upload is not a usable JPEG or PNG."""


class ImageTooLargeError(InvalidImageError):
    """The upload exceeds the size limit."""


@dataclass(frozen=True)
class NormalizedImage:
    data: bytes
    width: int
    height: int
    content_type: str = "image/jpeg"


def _check_magic(data: bytes) -> None:
    if data.startswith(_JPEG_MAGIC):
        return
    if data.startswith(_PNG_MAGIC):
        return
    raise InvalidImageError("Only JPEG and PNG images are accepted")


def normalize_image(data: bytes) -> NormalizedImage:
    if not data:
        raise InvalidImageError("The image is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ImageTooLargeError("Images must be 8 MB or smaller")

    _check_magic(data)

    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.format not in {"JPEG", "PNG"}:
                raise InvalidImageError("Only JPEG and PNG images are accepted")

            # Applies the EXIF orientation and drops the rest of the metadata.
            image = ImageOps.exif_transpose(source).convert("RGB")

            if max(image.size) > MAX_DIMENSION:
                image.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)

            output = io.BytesIO()
            image.save(output, format="JPEG", quality=JPEG_QUALITY, optimize=True)
            return NormalizedImage(data=output.getvalue(), width=image.width, height=image.height)
    except UnidentifiedImageError as error:
        raise InvalidImageError("The image could not be decoded") from error
    except OSError as error:
        raise InvalidImageError("The image could not be decoded") from error
