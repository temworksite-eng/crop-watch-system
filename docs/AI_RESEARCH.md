# CropWatch photo research

The Android and web research panels share the case, image identifier, consent state and review history. The Farmer chooses a specific submitted image, may complete reporting independently, and may withdraw consent in that case. An assigned Technician may review eventual outputs. A review preserves the AI output and the human decision separately. Verification and case status use the normal staff controls.

The current release contains the research schema, consent, access rules, review interface and evaluation script. Live inference is disabled because an approved model, a permissioned Philippine field dataset and specialist validation have yet to be supplied.

## Data and validation

- Record dataset owner, collection permission, training and evaluation licence, crop, condition, location category, collection period, field/capture session, device and image provenance. Exclude personal identifiers and exact farm coordinates from research inputs.
- Recruit agricultural specialists to label healthy plants, supported concerns, and ambiguous or unsupported images. Record disagreement and adjudication. Define whether each crop, condition and crop stage is in scope.
- Group by farm and capture session. Deduplicate near matches before dividing into training, validation and independent test sets. Keep the independent field test set separate from tuning. Document representation across Philippine locations and separate crop stages, phones, lighting and backgrounds.
- Freeze the release threshold using validation data. Check independent test precision, recall, F1, confusion matrix, coverage, calibration error and abstention across classes and field conditions. Review common confusions and uncertain cases with agricultural specialists. Require a documented human release decision.
- Record the model name, version, evaluation date, dataset version and limitations. Include an “Unable to determine” outcome for low-confidence, unsupported or unsuitable images. Opt-in analysis is separate from consent to train.

## Run independent evaluation

Provide a permissioned manifest CSV with `sample_id,split,group_id,true_label,permission,provenance,phone,lighting,background,crop_stage,quality`. Use `train`, `validation`, and `test` split values and mark approved permission as `approved`. Predictions JSON maps each selected sample ID to probability values for every class. Input access and the choice of dataset remain the research team's responsibility. The script validates group separation, probabilities and coverage before computing metrics.

```bash
python3 pilots/ai/evaluate.py manifest.csv validation-predictions.json --split validation --threshold 0.82
python3 pilots/ai/evaluate.py manifest.csv test-predictions.json --split test --threshold 0.82
```

The field comparison accepts `--field-protocol --threshold 0.80 --minimum-margin 0.20`. That mode requires SHA-256 hashes, label-reviewer references, country codes, group isolation and an independently collected `unsupported` cohort. It records the input hashes and reports precision, recall, supported coverage, calibration and unsupported-image rejection against the frozen metrics. The independent labels and release decision still require specialist and owner review. The current runtime and database withhold suggestions from research-only models.

The number shown in the basic command is an example argument. Use the approved threshold selected on your own validation data. The script produces per-class precision, recall and F1, a confusion matrix with abstentions, calibration bins, Brier score, and performance across field conditions. Treat sample-poor slices as inconclusive.

## Compare the same model on device and server

| Measure | Mobile candidate | Server candidate |
|---|---|---|
| Artifact footprint | APK delta and downloaded model bytes by architecture | Model and container sizes |
| Latency | Cold and warm P50/P95 on low-cost and recent Android phones | Queue + upload + inference P50/P95 under representative links |
| Resource use | Peak RSS, battery over a fixed workload, thermal behavior and compatibility | Peak process memory, concurrency and per-inference cost |
| Accuracy | Run the held-out test set and measure quantization effects | Run the same test set and class labels |
| Offline behavior | Process only approved consented inputs using supported devices | Report queue progress and recovery after reconnecting |

Keep release inference disabled until these comparative measurements and specialist sign-off are available. A future AI service must receive only a scoped photo with active consent, track the exact model and input, and return suggestions or abstention. Code that writes inference results will need a separate reviewed service identity. The AI service does not have permission to verify a finding or change case status.
