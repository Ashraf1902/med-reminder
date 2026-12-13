import io

from PIL import Image

from app.normalize import (
    MAX_UPLOAD_BYTES,
    ImageTooLargeError,
    InvalidImageError,
    normalize_image,
)


def make_image(size: tuple[int, int] = (120, 80), fmt: str = "PNG", **save_kwargs) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, format=fmt, **save_kwargs)
    return buffer.getvalue()


def test_accepts_png_and_returns_jpeg() -> None:
    normalised = normalize_image(make_image())

    assert normalised.content_type == "image/jpeg"
    assert normalised.data.startswith(b"\xff\xd8\xff")
    assert (normalised.width, normalised.height) == (120, 80)


def test_accepts_jpeg() -> None:
    normalised = normalize_image(make_image(fmt="JPEG"))

    assert normalised.data.startswith(b"\xff\xd8\xff")


def test_rejects_empty_and_other_formats() -> None:
    for payload in (b"", b"GIF89a....", b"not an image at all"):
        try:
            normalize_image(payload)
        except InvalidImageError:
            pass
        else:  # pragma: no cover - the assertion message is the point
            raise AssertionError("expected InvalidImageError")


def test_rejects_a_file_over_the_limit() -> None:
    try:
        normalize_image(b"\xff\xd8\xff" + b"0" * MAX_UPLOAD_BYTES)
    except ImageTooLargeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected ImageTooLargeError")


def test_shrinks_large_images_but_keeps_aspect_ratio() -> None:
    normalised = normalize_image(make_image(size=(3000, 1000)))

    assert normalised.width == 2200
    assert normalised.height == 733


def test_applies_exif_orientation() -> None:
    source = Image.new("RGB", (100, 200), "white")
    exif = source.getexif()
    exif[274] = 6  # rotate 90 degrees clockwise
    buffer = io.BytesIO()
    source.save(buffer, format="JPEG", exif=exif)

    normalised = normalize_image(buffer.getvalue())

    assert (normalised.width, normalised.height) == (200, 100)
