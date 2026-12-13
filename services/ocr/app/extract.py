"""OCR field extraction.

PaddleOCR returns text lines with boxes and confidences. Turning those lines into
medicine fields is deterministic and testable without the model: no guessing, no
network calls and no hidden state.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Iterable

MAX_CANDIDATES = 5

STRENGTH_RE = re.compile(
    r"(?<![\w.,])"
    r"(?P<amount>\d{1,4}(?:[.,]\d{1,3})?)"
    r"\s*"
    r"(?P<unit>mg|mcg|µg|ug|g|ml|IU|%)"
    # "/5 ml" (a dose volume) or "/ml" (a concentration such as insulin IU/ml).
    r"(?:/\s*(?:\d{1,4}(?:[.,]\d{1,3})?\s*)?(?:mg|mcg|µg|ug|g|ml|IU|%))?"
    r"(?![\w])",
    re.IGNORECASE,
)

FORM_WORDS = (
    "tablets",
    "tablet",
    "capsules",
    "capsule",
    "suspension",
    "solution",
    "syrup",
    "drops",
    "drop",
    "cream",
    "ointment",
    "gel",
    "injection",
    "injections",
    "inhaler",
    "spray",
    "suppositories",
    "suppository",
    "patch",
    "powder",
    "sachet",
    "sachets",
    "lotion",
    "shampoo",
)

FORM_RE = re.compile(
    r"(?<![\w])(" + "|".join(re.escape(word) for word in FORM_WORDS) + r")(?![\w])",
    re.IGNORECASE,
)

SKIP_RE = re.compile(
    r"\b("
    r"batch|lot|b\.?\s?no|exp|expiry|expires?|expiration|mfg|mfd|manufactur\w*|"
    r"marketed|distributed|distributor|ltd|limited|inc|company|pharma\w*|"
    r"laborator\w*|ndc|gtin|barcode|store|storage|keep|children|warning|"
    r"read|leaflet|pharmacist|take|dosage|dose|daily|before|after|food|"
    r"with\s+or\s+without|use\s+before|do\s+not|consult|doctor|prescription"
    r")\b",
    re.IGNORECASE,
)

STRENGTH_ONLY_RE = re.compile(r"^[\s\d.,/%µa-zA-Z]{0,4}$")


@dataclass(frozen=True)
class OcrLine:
    text: str
    confidence: float
    box: tuple[tuple[float, float], ...] = field(default_factory=tuple)

    @property
    def height(self) -> float:
        if not self.box:
            return 1.0
        ys = [point[1] for point in self.box]
        return max(ys) - min(ys)

    @property
    def top(self) -> float:
        if not self.box:
            return 0.0
        return min(point[1] for point in self.box)

    @property
    def left(self) -> float:
        if not self.box:
            return 0.0
        return min(point[0] for point in self.box)

    @property
    def width(self) -> float:
        if not self.box:
            return max(1.0, len(self.text) * 10.0)
        xs = [point[0] for point in self.box]
        return max(xs) - min(xs)


@dataclass(frozen=True)
class Field:
    value: str | None
    confidence: float

    def as_dict(self) -> dict[str, object]:
        return {"value": self.value, "confidence": round(self.confidence, 4)}


@dataclass(frozen=True)
class Candidate:
    name: Field
    strength: Field
    form: Field
    confidence: float

    def as_dict(self) -> dict[str, object]:
        return {
            "name": self.name.as_dict(),
            "strength": self.strength.as_dict(),
            "form": self.form.as_dict(),
            "confidence": round(self.confidence, 4),
        }


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _strip_noise(text: str) -> str:
    """Removes strength, form and stray punctuation from a candidate name."""
    without_strength = STRENGTH_RE.sub(" ", text)
    without_form = FORM_RE.sub(" ", without_strength)
    cleaned = re.sub(r"[\s:;,.\-–—|/\\]+$", "", without_form)
    cleaned = re.sub(r"^[\s:;,.\-–—|/\\]+", "", cleaned)
    return _clean(cleaned)


def _letters(text: str) -> int:
    return len(re.findall(r"[A-Za-z]", text))


def _is_noise(line: OcrLine) -> bool:
    text = _clean(line.text)
    if not text:
        return True
    if SKIP_RE.search(text):
        return True
    if len(text) < 2:
        return True
    # Mostly digits or symbols: batch numbers, prices and expiry dates.
    alphanumeric = [char for char in text if char.isalnum()]
    if alphanumeric and sum(char.isdigit() for char in alphanumeric) / len(alphanumeric) > 0.6:
        return True
    return False


def _name_from_line(line: OcrLine) -> str | None:
    if _is_noise(line):
        return None
    candidate = _strip_noise(line.text)
    if _letters(candidate) < 3:
        return None
    if STRENGTH_ONLY_RE.match(candidate):
        return None
    # All caps or title case both stay as read; cap the length for the UI.
    return candidate[:120] if candidate else None


def _name_score(line: OcrLine) -> float:
    """Larger text near the top of the image is usually the brand name."""
    height = max(line.height, 1.0)
    position = 1.0 if line.top < 400 else 0.8
    return height * position * (0.5 + min(max(line.confidence, 0.0), 1.0))


def _strength(line: OcrLine) -> Field | None:
    match = STRENGTH_RE.search(line.text)
    if not match:
        return None
    return Field(value=_clean(match.group(0)), confidence=line.confidence)


def _form(line: OcrLine) -> Field | None:
    match = FORM_RE.search(line.text)
    if not match:
        return None
    # Normalise to a singular lower-case form for stable API values.
    value = match.group(1).lower().rstrip("s")
    return Field(value=value, confidence=line.confidence)


def _fallback_name(lines: list[OcrLine]) -> tuple[Field, OcrLine | None]:
    ranked = sorted(lines, key=_name_score, reverse=True)
    for line in ranked:
        name = _name_from_line(line)
        if name:
            return Field(value=name, confidence=line.confidence), line
    return Field(value=None, confidence=0.0), None


def _neighbours(anchor: OcrLine, lines: list[OcrLine]) -> tuple[OcrLine | None, OcrLine | None]:
    """Closest line above and below the anchor, within 3 line heights."""
    tolerance = max(anchor.height * 3.0, 30.0)
    above: OcrLine | None = None
    below: OcrLine | None = None

    for line in lines:
        if line is anchor:
            continue
        distance = anchor.top - line.top
        if 0 < distance <= tolerance:
            if above is None or distance < anchor.top - above.top:
                above = line
        elif -tolerance <= distance < 0:
            if below is None or abs(distance) < abs(anchor.top - below.top):
                below = line

    return above, below


def extract(lines: Iterable[OcrLine]) -> list[Candidate]:
    """Builds up to five suggested candidates from OCR lines.

    A line containing a strength is an anchor. Its name comes from that line or
    the line above it, and its form from that line or the line below. When no
    line has a strength, the highest-scoring name-like line becomes a single
    candidate with empty strength and form.
    """
    ordered = sorted(
        (line for line in lines if _clean(line.text)),
        key=lambda line: (line.top, line.left),
    )

    candidates: list[Candidate] = []
    seen: set[tuple[str, str, str]] = set()

    for line in ordered:
        strength = _strength(line)
        if strength is None:
            continue

        above, below = _neighbours(line, ordered)
        name_line = line if _name_from_line(line) else above
        name = _name_from_line(name_line) if name_line else None

        form = _form(line) or (_form(below) if below else None)

        if not name:
            fallback, fallback_line = _fallback_name(ordered)
            name = fallback.value
            if fallback_line is not None:
                name_line = fallback_line

        key = ((name or "").lower(), strength.value or "", (form.value if form else "") or "")
        if key in seen:
            continue
        seen.add(key)

        confidences = [strength.confidence]
        if name_line is not None:
            confidences.append(name_line.confidence)
        if form is not None:
            confidences.append(form.confidence)

        candidates.append(
            Candidate(
                name=Field(value=name, confidence=name_line.confidence if name_line else 0.0),
                strength=strength,
                form=form or Field(value=None, confidence=0.0),
                confidence=sum(confidences) / len(confidences),
            )
        )
        if len(candidates) >= MAX_CANDIDATES:
            break

    if not candidates:
        name, name_line = _fallback_name(ordered)
        if name.value:
            candidates.append(
                Candidate(
                    name=name,
                    strength=Field(value=None, confidence=0.0),
                    form=Field(value=None, confidence=0.0),
                    confidence=name_line.confidence if name_line else 0.0,
                )
            )

    return candidates


def raw_text(lines: Iterable[OcrLine]) -> str:
    return "\n".join(_clean(line.text) for line in lines if _clean(line.text))
