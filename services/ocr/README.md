# OCR service

Self-hosted [PaddleOCR](https://www.paddleocr.ai/) service. Photos never leave our infrastructure.

## Status

Phase 0: FastAPI skeleton with `/health` and `/ready` only. Image normalisation, OCR and field
extraction are implemented in Phase 3 (see `PLAN.md` section 6).

## Requirements

- Python 3.11 or newer (PaddleOCR does not support older versions).
- Linux or macOS recommended; Windows works for development.

## Local development

```bash
cd services/ocr
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run the tests:

```bash
cd services/ocr
python -m pytest -q
```

## Rules

- Never log image bytes, OCR text or any patient field.
- Reject files whose real type is not JPEG/PNG, even if the extension says otherwise.
- OCR output is a draft. It is never persisted as a medicine without explicit user confirmation.
