"""Med Reminder OCR service.

Phase 0 only exposes health endpoints. PaddleOCR, image normalisation and field
extraction are added in Phase 3.
"""

from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

SERVICE_NAME = "ocr"
SERVICE_VERSION = "0.1.0"

app = FastAPI(
    title="Med Reminder OCR",
    version=SERVICE_VERSION,
    docs_url=None,
    redoc_url=None,
)


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str


class ReadyResponse(BaseModel):
    status: Literal["ready"]


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness probe. Never returns request data."""
    return HealthResponse(status="ok", service=SERVICE_NAME, version=SERVICE_VERSION)


@app.get("/ready", response_model=ReadyResponse)
def ready() -> ReadyResponse:
    """Readiness probe. Becomes meaningful once the OCR model is loaded."""
    return ReadyResponse(status="ready")
