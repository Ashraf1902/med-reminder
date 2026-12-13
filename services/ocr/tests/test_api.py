import io

from fastapi.testclient import TestClient
from PIL import Image

from app import main
from app.engine import OcrUnavailableError
from app.extract import OcrLine

client = TestClient(main.app)


class FakeEngine:
    def __init__(self, lines: list[OcrLine]) -> None:
        self.lines = lines

    def read(self, image: bytes) -> list[OcrLine]:
        assert image.startswith(b"\xff\xd8\xff")
        return self.lines


class BrokenEngine:
    def read(self, image: bytes) -> list[OcrLine]:
        raise OcrUnavailableError("model missing")


def jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (240, 160), "white").save(buffer, format="JPEG")
    return buffer.getvalue()


def fake_lines() -> list[OcrLine]:
    return [
        OcrLine("Amoxicillin", 0.98, ((10, 10), (200, 10), (200, 60), (10, 60))),
        OcrLine("500 mg", 0.95, ((10, 70), (200, 70), (200, 100), (10, 100))),
        OcrLine("capsules", 0.9, ((10, 110), (200, 110), (200, 140), (10, 140))),
    ]


def test_health_reports_service_metadata() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "ocr", "version": "0.2.0"}


def test_ready() -> None:
    assert client.get("/ready").json() == {"status": "ready"}


def test_unknown_route_returns_404() -> None:
    assert client.get("/extract").status_code == 404


def test_ocr_returns_lines_and_candidates(monkeypatch) -> None:
    monkeypatch.setattr(main, "get_engine", lambda: FakeEngine(fake_lines()))

    response = client.post("/ocr", files={"file": ("box.jpg", jpeg(), "image/jpeg")})

    assert response.status_code == 200
    body = response.json()
    assert body["rawText"].splitlines() == ["Amoxicillin", "500 mg", "capsules"]
    assert body["width"] == 240 and body["height"] == 160
    assert body["lines"][0] == {
        "text": "Amoxicillin",
        "confidence": 0.98,
        "box": [[10.0, 10.0], [200.0, 10.0], [200.0, 60.0], [10.0, 60.0]],
    }
    assert body["candidates"][0]["name"] == {"value": "Amoxicillin", "confidence": 0.98}
    assert body["candidates"][0]["strength"]["value"] == "500 mg"
    assert body["candidates"][0]["form"]["value"] == "capsule"


def test_ocr_rejects_a_fake_image() -> None:
    response = client.post("/ocr", files={"file": ("box.jpg", b"not an image", "image/jpeg")})

    assert response.status_code == 415
    assert response.json()["code"] == "UNSUPPORTED_IMAGE"


def test_ocr_rejects_a_non_jpeg_png_gif() -> None:
    response = client.post("/ocr", files={"file": ("box.gif", b"GIF89a....", "image/gif")})

    assert response.status_code == 415
    assert response.json()["code"] == "UNSUPPORTED_IMAGE"


def test_ocr_reports_an_unavailable_engine(monkeypatch) -> None:
    monkeypatch.setattr(main, "get_engine", lambda: BrokenEngine())

    response = client.post("/ocr", files={"file": ("box.png", jpeg(), "image/png")})

    assert response.status_code == 503
    assert response.json()["code"] == "OCR_UNAVAILABLE"
