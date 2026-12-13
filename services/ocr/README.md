# OCR service

Self-hosted [PaddleOCR](https://www.paddleocr.ai/) service. Photos never leave our infrastructure.

## Status

Phase 3: accepts one JPEG or PNG, validates the real file type, applies EXIF rotation, strips
metadata, resizes, runs PaddleOCR and returns raw lines plus deterministic field candidates.
It never persists a photo or OCR text and never logs request content.

## Requirements

- Python 3.11 or newer. On this machine use `py -3.13`; the default `python` is 3.8.
- PaddlePaddle 3.3.1 and PaddleOCR 3.8.0 (pinned in `requirements.txt`).

PaddlePaddle 3.3.x has a oneDNN CPU regression on Windows and Linux
(`ConvertPirAttribute2RuntimeAttribute not support [pir::ArrayAttribute<pir::DoubleAttribute>]`,
Paddle issues #77340 and #79749). `app/engine.py` passes `enable_mkldnn=False` to avoid that
executor. If you need oneDNN speed, pin `paddlepaddle==3.2.2` instead.

## Local development

```bash
cd services/ocr
py -3.13 -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

The English PP-OCR models download on the first request into `~/.paddlex/official_models`.

## API

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness; service name and version only |
| `GET /ready` | Readiness; the model loads lazily on the first OCR call |
| `POST /ocr` | Multipart field `file`, JPEG or PNG, max 8 MB |

`POST /ocr` returns:

```json
{
  "rawText": "AMOXICILLIN\n500 mg\ncapsules",
  "width": 900,
  "height": 600,
  "lines": [{ "text": "AMOXICILLIN", "confidence": 1.0, "box": [[10, 10], [200, 10], [200, 60], [10, 60]] }],
  "candidates": [
    {
      "name": { "value": "AMOXICILLIN", "confidence": 1.0 },
      "strength": { "value": "500 mg", "confidence": 0.9989 },
      "form": { "value": "capsule", "confidence": 1.0 },
      "confidence": 0.9996
    }
  ]
}
```

Errors use the API's `{ code, message }` shape: `IMAGE_TOO_LARGE` (413), `UNSUPPORTED_IMAGE` (415)
and `OCR_UNAVAILABLE` (503).

## Extraction rules

- **Strength**: numbers with `mg`, `mcg`, `µg`, `ug`, `g`, `ml`, `IU` or `%`, including
  `250 mg/5 ml`.
- **Form**: tablet, capsule, syrup, suspension, drops, cream, ointment, gel, injection, inhaler,
  spray, suppository, patch, powder, sachet, lotion or shampoo.
- **Name**: lines are ranked by text height and vertical position; manufacturer, batch, expiry,
  barcode and instruction lines are skipped. A strength line anchors a candidate; the name comes
  from that line or the closest line above, and the form from that line or the line below.
- Up to five candidates are returned, so one prescription can contain several medicines.

This is deterministic and has no network dependency. Version 1 reads printed English text; Arabic
needs its own model and test set.

## Evaluation

The harness renders 30 made-up prescriptions with known expected values, applies blur, glare, tilt,
low light and JPEG noise, then scores name and strength:

```bash
.venv\Scripts\python.exe -m evaluation.run --report ../../docs/ocr-evaluation.md
```

The generated report lives in `docs/ocr-evaluation.md`. The images are temporary and never
committed; no real prescriptions are used.

## Tests

```bash
.venv\Scripts\python.exe -m pytest -q
```

Tests use a fake OCR engine for the HTTP contract, so they do not need the model. CI installs
`requirements-test.txt` (FastAPI, Pillow and pytest only) instead of the large Paddle wheels; one
manual smoke test with the real model is documented in `docs/progress.md`.

## Rules

- Never log image bytes, OCR text or any patient field.
- Reject files whose real type is not JPEG/PNG, even if the extension says otherwise.
- OCR output is a draft. It is never persisted as a medicine without explicit user confirmation.
