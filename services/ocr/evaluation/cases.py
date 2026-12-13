"""Evaluation set: 30 made-up prescriptions with known expected fields.

The images are rendered locally (no real patient data, no third-party photos),
then degraded with blur, glare, tilt, low light and JPEG noise. Each case names
the expected output so the OCR pipeline can be scored objectively.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class EvalCase:
    id: str
    name: str
    strength: str
    form: str
    effect: str
    extra_lines: tuple[str, ...] = field(default_factory=tuple)


CASES: tuple[EvalCase, ...] = (
    EvalCase("01", "Amoxicillin", "500 mg", "capsule", "clean", ("Acme Pharma Ltd", "Batch A2401", "Expires 12/2027")),
    EvalCase("02", "Paracetamol", "250 mg/5 ml", "syrup", "blur", ("Sunrise Labs", "Batch P118", "Store below 25 C")),
    EvalCase("03", "Ibuprofen", "200 mg", "tablet", "glare", ("Nile Remedies", "Batch I902", "Expires 08/2028")),
    EvalCase("04", "Metformin", "850 mg", "tablet", "tilt", ("Delta Pharma", "Batch M778", "Take with food")),
    EvalCase("05", "Atorvastatin", "20 mg", "tablet", "lowlight", ("Cairo Health", "Batch A551", "Expires 03/2029")),
    EvalCase("06", "Omeprazole", "40 mg", "capsule", "noise", ("Nova Labs", "Batch O220", "Keep out of reach of children")),
    EvalCase("07", "Losartan", "50 mg", "tablet", "clean", ("Medica Ltd", "Batch L449", "Expires 11/2027")),
    EvalCase("08", "Levothyroxine", "100 mcg", "tablet", "blur", ("Helix Pharma", "Batch T301", "Take before food")),
    EvalCase("09", "Azithromycin", "250 mg", "tablet", "glare", ("Acme Pharma Ltd", "Batch Z672", "Expires 06/2028")),
    EvalCase("10", "Cetirizine", "10 mg", "tablet", "tilt", ("Green Cross", "Batch C188", "Once daily")),
    EvalCase("11", "Diclofenac", "1%", "gel", "lowlight", ("Delta Pharma", "Batch D934", "For external use only")),
    EvalCase("12", "Hydrocortisone", "1%", "cream", "noise", ("Nile Remedies", "Batch H452", "Expires 01/2029")),
    EvalCase("13", "Insulin", "100 IU/ml", "injection", "clean", ("Cairo Health", "Batch N771", "Keep refrigerated")),
    EvalCase("14", "Salbutamol", "100 mcg", "inhaler", "blur", ("Nova Labs", "Batch S560", "Expires 09/2028")),
    EvalCase("15", "Amoxicillin", "250 mg/5 ml", "suspension", "glare", ("Sunrise Labs", "Batch A887", "Shake well before use")),
    EvalCase("16", "Paracetamol", "120 mg/5 ml", "drops", "tilt", ("Medica Ltd", "Batch P663", "For children")),
    EvalCase("17", "Ciprofloxacin", "500 mg", "tablet", "lowlight", ("Helix Pharma", "Batch C129", "Expires 04/2028")),
    EvalCase("18", "Amlodipine", "5 mg", "tablet", "noise", ("Green Cross", "Batch A773", "Once daily")),
    EvalCase("19", "Warfarin", "2 mg", "tablet", "clean", ("Acme Pharma Ltd", "Batch W448", "Expires 10/2027")),
    EvalCase("20", "Prednisolone", "5 mg", "tablet", "blur", ("Delta Pharma", "Batch P990", "After food")),
    EvalCase("21", "Furosemide", "40 mg", "tablet", "glare", ("Nile Remedies", "Batch F332", "Expires 07/2028")),
    EvalCase("22", "Clarithromycin", "500 mg", "tablet", "tilt", ("Nova Labs", "Batch K218", "Complete the course")),
    EvalCase("23", "Vitamin D", "1000 IU", "capsule", "lowlight", ("Cairo Health", "Batch V901", "Expires 05/2029")),
    EvalCase("24", "Ferrous sulfate", "200 mg", "tablet", "noise", ("Medica Ltd", "Batch F113", "With or without food")),
    EvalCase("25", "Ondansetron", "4 mg", "tablet", "clean", ("Helix Pharma", "Batch O552", "Expires 02/2028")),
    EvalCase("26", "Dexamethasone", "0.5 mg", "tablet", "blur", ("Green Cross", "Batch D881", "Doctor prescription")),
    EvalCase("27", "Ranitidine", "150 mg", "tablet", "glare", ("Acme Pharma Ltd", "Batch R774", "Expires 12/2026")),
    EvalCase("28", "Mometasone", "0.1%", "cream", "tilt", ("Delta Pharma", "Batch M226", "For external use only")),
    EvalCase("29", "Tramadol", "50 mg", "capsule", "lowlight", ("Nile Remedies", "Batch T661", "May cause drowsiness")),
    EvalCase("30", "Cefixime", "100 mg/5 ml", "suspension", "noise", ("Nova Labs", "Batch C394", "Expires 08/2029")),
)
