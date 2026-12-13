# OCR evaluation

Generated on 2026-12-13 from the deterministic evaluation harness in
`services/ocr/evaluation`. The set contains 30 made-up prescriptions rendered locally,
including blur, glare, tilt, low light and JPEG noise. No patient data is used.

Engine: PaddleOCR 3.8.0 (PP-OCRv6 medium) on CPU with `enable_mkldnn=False`.
Fields are scored after case-folding and punctuation/space normalisation.

## Summary

| Metric | Correct | Accuracy |
|---|---:|---:|
| Name (top candidate) | 30/30 | 100.0% |
| Strength (top candidate) | 30/30 | 100.0% |
| Name and strength | 30/30 | 100.0% |
| Name and strength in top 3 candidates | 30/30 | 100.0% |

## Per-case results

| # | Effect | Expected name | OCR name | Expected strength | OCR strength | Result |
|---|---|---|---|---|---|---|
| 01 | clean | Amoxicillin | AMOXICILLIN | 500 mg | 500 mg | pass |
| 02 | blur | Paracetamol | PARACETAMOL | 250 mg/5 ml | 250 mg/5 ml | pass |
| 03 | glare | Ibuprofen | IBUPROFEN | 200 mg | 200 mg | pass |
| 04 | tilt | Metformin | METFORMIN | 850 mg | 850 mg | pass |
| 05 | lowlight | Atorvastatin | ATORVASTATIN | 20 mg | 20 mg | pass |
| 06 | noise | Omeprazole | OMEPRAZOLE | 40 mg | 40 mg | pass |
| 07 | clean | Losartan | LOSARTAN | 50 mg | 50 mg | pass |
| 08 | blur | Levothyroxine | LEVOTHYROXINE | 100 mcg | 100 mcg | pass |
| 09 | glare | Azithromycin | AZITHROMYCIN | 250 mg | 250 mg | pass |
| 10 | tilt | Cetirizine | CETIRIZINE | 10 mg | 10 mg | pass |
| 11 | lowlight | Diclofenac | DICLOFENAC | 1% | 1% | pass |
| 12 | noise | Hydrocortisone | HYDROCORTISONE | 1% | 1% | pass |
| 13 | clean | Insulin | INSULIN | 100 IU/ml | 100 IU/ml | pass |
| 14 | blur | Salbutamol | SALBUTAMOL | 100 mcg | 100 mcg | pass |
| 15 | glare | Amoxicillin | AMOXICILLIN | 250 mg/5 ml | 250 mg/5 ml | pass |
| 16 | tilt | Paracetamol | PARACETAMOL | 120 mg/5 ml | 120 mg/5 ml | pass |
| 17 | lowlight | Ciprofloxacin | CIPROFLOXACIN | 500 mg | 500 mg | pass |
| 18 | noise | Amlodipine | AMLODIPINE | 5 mg | 5 mg | pass |
| 19 | clean | Warfarin | WARFARIN | 2 mg | 2 mg | pass |
| 20 | blur | Prednisolone | PREDNISOLONE | 5 mg | 5 mg | pass |
| 21 | glare | Furosemide | FUROSEMIDE | 40 mg | 40 mg | pass |
| 22 | tilt | Clarithromycin | CLARITHROMYCIN | 500 mg | 500 mg | pass |
| 23 | lowlight | Vitamin D | VITAMIN D | 1000 IU | 1000 IU | pass |
| 24 | noise | Ferrous sulfate | FERROUS SULFATE | 200 mg | 200 mg | pass |
| 25 | clean | Ondansetron | ONDANSETRON | 4 mg | 4 mg | pass |
| 26 | blur | Dexamethasone | DEXAMETHASONE | 0.5 mg | 0.5 mg | pass |
| 27 | glare | Ranitidine | RANITIDINE | 150 mg | 150 mg | pass |
| 28 | tilt | Mometasone | MOMETASONE | 0.1% | 0.1% | pass |
| 29 | lowlight | Tramadol | TRAMADOL | 50 mg | 50 mg | pass |
| 30 | noise | Cefixime | CEFIXIME | 100 mg/5 ml | 100 mg/5 ml | pass |

## Notes and limits

- These are rendered labels, not camera photos. Real boxes add curvature, foil reflections,
  small print and multi-language panels, so production accuracy will be lower.
- The harness is the reusable part: drop real photos with expected values into a private
  folder and run the same scoring code to produce a field report. Do not commit real
  prescriptions.
- OCR output remains a draft; a medicine is created only after the user confirms the fields.
