"""Med Reminder OCR service.

Accepts one photo, validates and normalises it, runs PaddleOCR and returns the
raw lines plus deterministic field suggestions. Nothing is persisted here and
no request content is logged.
"""

from typing import Annotated, Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from .engine import OcrUnavailableError, get_engine
from .extract import OcrLine, extract, raw_text
from .normalize import (
    MAX_UPLOAD_BYTES,
    ImageTooLargeError,
    InvalidImageError,
    normalize_image,
)

SERVICE_NAME = "ocr"
SERVICE_VERSION = "0.2.0"

app = FastAPI(
    title="Med Reminder OCR",
    version=SERVICE_VERSION,
    docs_url=None,
    redoc_url=None,
)

CAMEL = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str


class ReadyResponse(BaseModel):
    status: Literal["ready"]


class LineResponse(BaseModel):
    model_config = CAMEL

    text: str
    confidence: float
    box: list[tuple[float, float]]


class FieldResponse(BaseModel):
    model_config = CAMEL

    value: str | None
    confidence: float


class CandidateResponse(BaseModel):
    model_config = CAMEL

    name: FieldResponse
    strength: FieldResponse
    form: FieldResponse
    confidence: float


class OcrResponse(BaseModel):
    model_config = CAMEL

    raw_text: str
    width: int
    height: int
    lines: list[LineResponse]
    candidates: list[CandidateResponse]


def _line_response(line: OcrLine) -> LineResponse:
    return LineResponse(text=line.text, confidence=round(line.confidence, 4), box=list(line.box))


def _error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


@app.exception_handler(HTTPException)
async def http_exception_handler(_request, exc: HTTPException):  # type: ignore[no-untyped-def]
    """Keeps the same { code, message } error shape as the API."""
    detail = exc.detail if isinstance(exc.detail, dict) else {"code": "ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content=detail)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness probe. Never returns request data."""
    return HealthResponse(status="ok", service=SERVICE_NAME, version=SERVICE_VERSION)


@app.get("/ready", response_model=ReadyResponse)
def ready() -> ReadyResponse:
    """Readiness probe. The model itself loads lazily on the first OCR call."""
    return ReadyResponse(status="ready")


@app.post("/ocr", response_model=OcrResponse)
async def ocr(file: Annotated[UploadFile, File(description="JPEG or PNG, max 8 MB")]) -> OcrResponse:
    payload = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(payload) > MAX_UPLOAD_BYTES:
        raise _error(413, "IMAGE_TOO_LARGE", "Images must be 8 MB or smaller")

    try:
        normalised = normalize_image(payload)
    except ImageTooLargeError as error:
        raise _error(413, "IMAGE_TOO_LARGE", str(error)) from error
    except InvalidImageError as error:
        raise _error(415, "UNSUPPORTED_IMAGE", str(error)) from error

    try:
        lines = get_engine().read(normalised.data)
    except OcrUnavailableError as error:
        raise _error(503, "OCR_UNAVAILABLE", "The OCR engine is unavailable") from error

    candidates = extract(lines)
    return OcrResponse(
        raw_text=raw_text(lines),
        width=normalised.width,
        height=normalised.height,
        lines=[_line_response(line) for line in lines],
        candidates=[
            CandidateResponse(
                name=FieldResponse(value=item.name.value, confidence=item.name.confidence),
                strength=FieldResponse(value=item.strength.value, confidence=item.strength.confidence),
                form=FieldResponse(value=item.form.value, confidence=item.form.confidence),
                confidence=item.confidence,
            )
            for item in candidates
        ],
    )
