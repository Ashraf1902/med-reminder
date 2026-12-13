"""Scores the OCR pipeline on the 30-case synthetic evaluation set.

Run from services/ocr:
    .venv\\Scripts\\python.exe -m evaluation.run --report ../../docs/ocr-evaluation.md
"""

from __future__ import annotations

import argparse
import re
import sys
import tempfile
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from app.engine import PaddleEngine
from app.extract import extract
from app.normalize import normalize_image

from .cases import CASES, EvalCase
from .render import write


def _normalise(text: str | None) -> str:
    if not text:
        return ""
    value = text.casefold().replace("µ", "u").replace("μ", "u")
    # "mcg" and the micro sign are the same unit, and OCR often prints either.
    value = value.replace("mcg", "ug")
    value = re.sub(r"[^a-z0-9%/. ]+", " ", value)
    value = re.sub(r"\s*/\s*", "/", value)
    return re.sub(r"\s+", " ", value).strip()


def _field_match(expected: str, actual: str | None) -> bool:
    return _normalise(expected) == _normalise(actual)


@dataclass
class Result:
    case: EvalCase
    names: list[str]
    strengths: list[str]
    name_ok: bool
    strength_ok: bool

    @property
    def both_ok(self) -> bool:
        return self.name_ok and self.strength_ok


def evaluate(case: EvalCase, image_path: Path, engine: PaddleEngine) -> Result:
    payload = image_path.read_bytes()
    normalised = normalize_image(payload)
    lines = engine.read(normalised.data)
    candidates = extract(lines)
    names = [candidate.name.value or "" for candidate in candidates]
    strengths = [candidate.strength.value or "" for candidate in candidates]

    return Result(
        case=case,
        names=names,
        strengths=strengths,
        name_ok=bool(names) and _field_match(case.name, names[0]),
        strength_ok=bool(strengths) and _field_match(case.strength, strengths[0]),
    )


def _percent(part: int, total: int) -> str:
    return f"{(100.0 * part / total):.1f}%" if total else "0.0%"


def report(results: list[Result], output: Path) -> None:
    total = len(results)
    names = sum(result.name_ok for result in results)
    strengths = sum(result.strength_ok for result in results)
    both = sum(result.both_ok for result in results)
    top3 = sum(
        any(_field_match(result.case.name, name) for name in result.names[:3])
        and any(_field_match(result.case.strength, strength) for strength in result.strengths[:3])
        for result in results
    )

    lines = [
        "# OCR evaluation",
        "",
        f"Generated on {date.today().isoformat()} from the deterministic evaluation harness in",
        "`services/ocr/evaluation`. The set contains 30 made-up prescriptions rendered locally,",
        "including blur, glare, tilt, low light and JPEG noise. No patient data is used.",
        "",
        "Engine: PaddleOCR 3.8.0 (PP-OCRv6 medium) on CPU with `enable_mkldnn=False`.",
        "Fields are scored after case-folding and punctuation/space normalisation.",
        "",
        "## Summary",
        "",
        "| Metric | Correct | Accuracy |",
        "|---|---:|---:|",
        f"| Name (top candidate) | {names}/{total} | {_percent(names, total)} |",
        f"| Strength (top candidate) | {strengths}/{total} | {_percent(strengths, total)} |",
        f"| Name and strength | {both}/{total} | {_percent(both, total)} |",
        f"| Name and strength in top 3 candidates | {top3}/{total} | {_percent(top3, total)} |",
        "",
        "## Per-case results",
        "",
        "| # | Effect | Expected name | OCR name | Expected strength | OCR strength | Result |",
        "|---|---|---|---|---|---|---|",
    ]

    for result in results:
        got_name = result.names[0] if result.names else "—"
        got_strength = result.strengths[0] if result.strengths else "—"
        status = "pass" if result.both_ok else ("partial" if result.name_ok or result.strength_ok else "fail")
        lines.append(
            f"| {result.case.id} | {result.case.effect} | {result.case.name} | {got_name} | "
            f"{result.case.strength} | {got_strength} | {status} |"
        )

    failures = [result for result in results if not result.both_ok]
    lines += [
        "",
        "## Notes and limits",
        "",
        "- These are rendered labels, not camera photos. Real boxes add curvature, foil reflections,",
        "  small print and multi-language panels, so production accuracy will be lower.",
        "- The harness is the reusable part: drop real photos with expected values into a private",
        "  folder and run the same scoring code to produce a field report. Do not commit real",
        "  prescriptions.",
        "- OCR output remains a draft; a medicine is created only after the user confirms the fields.",
        "",
    ]

    if failures:
        lines += ["## Cases needing review", ""]
        for result in failures:
            lines.append(
                f"- {result.case.id} ({result.case.effect}): expected "
                f"{result.case.name} / {result.case.strength}; got "
                f"{result.names[0] if result.names else 'no name'} / "
                f"{result.strengths[0] if result.strengths else 'no strength'}."
            )
        lines.append("")

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Score the OCR pipeline on synthetic prescriptions")
    parser.add_argument("--report", type=Path, default=Path("../../docs/ocr-evaluation.md"))
    parser.add_argument("--keep-images", type=Path, default=None)
    args = parser.parse_args(argv)

    engine = PaddleEngine()
    results: list[Result] = []

    with tempfile.TemporaryDirectory(prefix="ocr-eval-") as temporary:
        directory = Path(temporary)
        if args.keep_images:
            directory = args.keep_images
            directory.mkdir(parents=True, exist_ok=True)

        for index, case in enumerate(CASES, start=1):
            image_path = write(case, directory)
            result = evaluate(case, image_path, engine)
            results.append(result)
            print(
                f"[{index:02d}/{len(CASES)}] {case.id} {case.effect}: "
                f"{'pass' if result.both_ok else 'review'}",
                flush=True,
            )

    report(results, args.report)
    total = len(results)
    both = sum(result.both_ok for result in results)
    print(f"\nname+strength: {both}/{total} ({_percent(both, total)})")
    print(f"report: {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
