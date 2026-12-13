from app.extract import OcrLine, extract, raw_text


def line(text: str, top: float, height: float = 30.0, confidence: float = 0.95) -> OcrLine:
    return OcrLine(
        text=text,
        confidence=confidence,
        box=((10.0, top), (300.0, top), (300.0, top + height), (10.0, top + height)),
    )


def test_box_layout_extracts_name_strength_and_form() -> None:
    lines = [
        line("Amoxicillin", top=40, height=60),
        line("500 mg", top=110, height=40),
        line("capsules", top=160),
        line("Take one capsule three times daily", top=220),
    ]

    candidates = extract(lines)

    assert len(candidates) == 1
    candidate = candidates[0]
    assert candidate.name.value == "Amoxicillin"
    assert candidate.strength.value == "500 mg"
    assert candidate.form.value == "capsule"
    assert candidate.confidence > 0.5
    assert raw_text(lines).startswith("Amoxicillin\n500 mg")


def test_single_line_prescription() -> None:
    candidates = extract([line("Paracetamol 250 mg/5 ml syrup", top=20)])

    assert len(candidates) == 1
    assert candidates[0].name.value == "Paracetamol"
    assert candidates[0].strength.value == "250 mg/5 ml"
    assert candidates[0].form.value == "syrup"


def test_several_medicines_become_several_candidates() -> None:
    lines = [
        line("Amoxicillin 500 mg capsules", top=20, height=40),
        line("Paracetamol 500 mg tablets", top=80, height=40),
        line("Ibuprofen 200 mg tablets", top=140, height=40),
    ]

    candidates = extract(lines)

    assert [(item.name.value, item.strength.value, item.form.value) for item in candidates] == [
        ("Amoxicillin", "500 mg", "capsule"),
        ("Paracetamol", "500 mg", "tablet"),
        ("Ibuprofen", "200 mg", "tablet"),
    ]


def test_duplicate_lines_are_merged() -> None:
    lines = [
        line("Amoxicillin 500 mg capsules", top=20),
        line("Amoxicillin 500 mg capsules", top=70),
    ]

    assert len(extract(lines)) == 1


def test_manufacturer_batch_and_expiry_lines_are_skipped() -> None:
    lines = [
        line("Acme Pharma Ltd", top=10, height=50),
        line("Amoxicillin", top=80, height=55),
        line("500 mg", top=150),
        line("Batch 2024AB", top=200),
        line("Expires 12/2027", top=250),
        line("Keep out of reach of children", top=300),
    ]

    candidates = extract(lines)

    assert len(candidates) == 1
    assert candidates[0].name.value == "Amoxicillin"
    assert candidates[0].strength.value == "500 mg"


def test_strength_units_are_recognised() -> None:
    cases = {
        "Vitamin D 1000 IU tablets": "1000 IU",
        "Hydrocortisone 1% cream": "1%",
        "Levothyroxine 50 mcg tablets": "50 mcg",
        "Insulin 100 IU/ml injection": "100 IU/ml",
        "Paracetamol 120 mg/5 ml suspension": "120 mg/5 ml",
        "Salbutamol 5 mg/ml nebuliser solution": "5 mg/ml",
    }

    for text, expected in cases.items():
        candidates = extract([line(text, top=10)])
        assert candidates, text
        assert candidates[0].strength.value == expected, text


def test_name_without_strength_still_returns_a_candidate() -> None:
    candidates = extract(
        [
            line("This leaflet was revised", top=10),
            line("Amoxicillin", top=80, height=70),
        ]
    )

    assert len(candidates) == 1
    assert candidates[0].name.value == "Amoxicillin"
    assert candidates[0].strength.value is None
    assert candidates[0].form.value is None


def test_empty_input_returns_no_candidates() -> None:
    assert extract([]) == []
    assert raw_text([]) == ""


def test_name_is_not_taken_from_instruction_text() -> None:
    candidates = extract(
        [
            line("Take 1 tablet daily", top=10, height=60),
            line("500 mg", top=100),
        ]
    )

    # The instruction line cannot be a medicine name; the strength line has no
    # other candidate, so the result has an empty name rather than a guess.
    assert candidates
    assert candidates[0].name.value is None
    assert candidates[0].strength.value == "500 mg"
