"""PaddleOCR wrapper.

The model is loaded lazily on the first request so container health checks stay
fast, and only in this module so tests can substitute a fake engine.
"""

from __future__ import annotations

import threading
from typing import Any, Protocol

from .extract import OcrLine


class OcrEngine(Protocol):
    def read(self, image: bytes) -> list[OcrLine]: ...


class OcrUnavailableError(RuntimeError):
    """The OCR model is not installed or could not be loaded."""


def _payload(result: Any) -> dict[str, Any]:
    """Normalises the dict-like PaddleOCR 3.x result into its data dict."""
    if isinstance(result, dict):
        if "rec_texts" in result:
            return result
        inner = result.get("res")
        if isinstance(inner, dict):
            return inner

    data = getattr(result, "json", None)
    if isinstance(data, dict):
        inner = data.get("res", data)
        if isinstance(inner, dict):
            return inner

    return {}


def _as_list(value: Any) -> list[Any]:
    if value is None:
        return []
    if hasattr(value, "tolist"):
        return list(value.tolist())
    return list(value)


class PaddleEngine:
    def __init__(self) -> None:
        self._model: Any | None = None
        self._lock = threading.Lock()

    def _load(self) -> Any:
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is not None:
                return self._model
            try:
                from paddleocr import PaddleOCR  # noqa: PLC0415
            except ImportError as error:
                raise OcrUnavailableError("PaddleOCR is not installed") from error

            try:
                # PaddlePaddle 3.3.x crashes on the oneDNN PIR path with
                # "ConvertPirAttribute2RuntimeAttribute not support
                # [pir::ArrayAttribute<pir::DoubleAttribute>]" (Paddle issues
                # #77340, #79749). Disabling MKLDNN avoids that executor.
                self._model = PaddleOCR(
                    lang="en",
                    use_doc_orientation_classify=False,
                    use_doc_unwarping=False,
                    use_textline_orientation=False,
                    enable_mkldnn=False,
                )
            except Exception as error:  # model download or runtime failure
                raise OcrUnavailableError("PaddleOCR could not be initialised") from error
            return self._model

    def read(self, image: bytes) -> list[OcrLine]:
        import cv2  # noqa: PLC0415
        import numpy as np  # noqa: PLC0415

        model = self._load()
        buffer = np.frombuffer(image, dtype=np.uint8)
        decoded = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if decoded is None:
            raise OcrUnavailableError("The normalised image could not be read")

        try:
            results = model.predict(decoded)
        except Exception as error:
            raise OcrUnavailableError("OCR inference failed") from error

        lines: list[OcrLine] = []
        for result in results:
            data = _payload(result)
            texts = _as_list(data.get("rec_texts"))
            scores = _as_list(data.get("rec_scores"))
            polygons = _as_list(data.get("rec_polys") or data.get("dt_polys"))

            for index, text in enumerate(texts):
                if not isinstance(text, str) or not text.strip():
                    continue
                score = float(scores[index]) if index < len(scores) else 0.0
                rectangle = polygons[index] if index < len(polygons) else None
                box: tuple[tuple[float, float], ...] = ()
                if rectangle is not None:
                    box = tuple(
                        (float(point[0]), float(point[1]))
                        for point in _as_list(rectangle)
                        if len(point) >= 2
                    )
                lines.append(OcrLine(text=text.strip(), confidence=score, box=box))

        return lines


_engine: OcrEngine | None = None
_engine_lock = threading.Lock()


def get_engine() -> OcrEngine:
    global _engine
    if _engine is not None:
        return _engine
    with _engine_lock:
        if _engine is None:
            _engine = PaddleEngine()
        return _engine


def set_engine(engine: OcrEngine | None) -> None:
    """Test hook: replaces the singleton, or resets it with None."""
    global _engine
    _engine = engine
