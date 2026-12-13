from evaluation.cases import CASES
from evaluation.render import render, to_png_bytes
from evaluation.run import _field_match, _normalise


def test_evaluation_set_has_thirty_unique_cases() -> None:
    assert len(CASES) == 30
    assert len({case.id for case in CASES}) == 30


def test_noise_lines_do_not_contain_the_expected_fields() -> None:
    for case in CASES:
        assert case.name and case.strength and case.form
        noise = " ".join(case.extra_lines).lower()
        assert case.name.lower() not in noise
        assert case.strength.lower() not in noise


def test_renderer_produces_a_readable_image() -> None:
    data = to_png_bytes(CASES[0])
    assert data.startswith(b"\x89PNG\r\n\x1a\n")

    image = render(CASES[1])
    assert image.size == (1000, 750)


def test_field_normalisation_is_forgiving_about_case_and_spacing() -> None:
    assert _field_match("Amoxicillin", "AMOXICILLIN")
    assert _field_match("250 mg/5 ml", " 250 mg / 5 ml ")
    assert _field_match("100 mcg", "100 µg")
    assert not _field_match("500 mg", "250 mg")
    assert _normalise("  Rx: 4 mg ") == "rx 4 mg"
