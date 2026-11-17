# CropWatch Rice Leaf Research

## Release decision

**Evaluation failed. Keep Farmer suggestions disabled.** Version `cw-rice-uci-1.0` is a trained candidate for a restricted research environment. The Express service can decode and assess an explicitly consented report photo and record a real abstention. It withholds candidate matches for this version. The model makes no finding, status change, or treatment recommendation. It never trains on CropWatch case photos.

| Item | Value |
| --- | --- |
| Intended use | Offline benchmark and isolated end-to-end testing of consent, private image retrieval, model execution and Technician review |
| Scope | Rice leaves pictured against a light background |
| Classes | Bacterial leaf blight pattern, brown spot pattern, leaf smut pattern |
| Known exclusions | Non-rice plants, healthy rice, other conditions, field backgrounds, visual treatment advice and verified diagnosis |
| Architecture | Standardized color and texture features with regularized multinomial logistic regression |
| Artifact SHA-256 | `4b1b88a198a69eaaa0060905ad44dfd855f428f0a436cca1b65aa492bc557ef0` |
| Dataset archive SHA-256 | `39b572e6fcef37c2c6ac6be22b09e337c996ebbc86fa9ef7d5bfe3c314c69d5d` |
| Runtime | Node and the pinned Sharp dependency on the Express worker. No model or training data in the APK. |
| Published evaluation | [Frozen metrics](rice-uci-1-evaluation.json) and [file and split manifest](rice-uci-1-split.json) |

## Provenance and terms

Jitesh Shah, Harshadkumar Prajapati and Vipul Dabhi, **Rice Leaf Diseases**, UCI Machine Learning Repository, DOI 10.24432/C5R013. The researchers photographed 120 isolated leaves against white in direct sunlight in Gujarat, India, and consulted agriculture experts about the labels. The dataset is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The packaged model weights and their metadata are an adaptation distributed under CC BY 4.0 with that attribution. CropWatch generated the weights, split manifest and evaluation. No raw training photographs are distributed.

[UCI dataset and download](https://archive.ics.uci.edu/dataset/486/rice%2Bleaf%2Bdiseases)

## Preprocessing and evaluation

- Decode a single JPEG, PNG or WebP with limits on input bytes, pixels and decode time. Apply EXIF orientation, composite transparency and resample the long edge to 192 pixels. Assess lighting, glare, blur, leaf coverage and background separately.
- Compute normalized foreground color distributions and bounded texture measures. Fit a scaler and the model on training files only. Estimate temperature from validation negative log likelihood. Require high score, separation from the runner-up, appropriate photo quality and a passing benchmark before showing any suggestion.
- Split the original file order within each class into contiguous 24/8/8 blocks. Check exact SHA-256 duplicates. No photos or derivatives from the same file are shared across splits. Capture metadata cannot verify whether leaves or sessions overlap. The test is a held-out source benchmark, with no independent Philippine field evidence.
- Validation coverage was 0/24 at the candidate threshold. On held-out data one image passed the numeric and quality thresholds and was incorrect. Overall unfiltered accuracy was 5/24. All three classes recorded F1 of 0 after abstention. Test expected calibration error before abstention was 0.406. A per-photo score from this version should carry no user decision weight.
- The worker checks both the artifact hash and the model card's measured release gate. The research pilot can exercise decoding, classification and abstention. Even high scoring samples cannot show a possible match while this benchmark gate fails.

Reproduce the published result with Sharp from the source lockfile and Python 3.12, NumPy 2.3.5 and scikit-learn 1.8.0.

```bash
# Download the original archive from UCI, verify its hash above, and extract it.
node pilots/ai/extract-rice.mjs /path/to/extracted-rice-data /tmp/cropwatch-features.json
python3 pilots/ai/train-rice.py /tmp/cropwatch-features.json pilots/ai/model
```

## Gate for an approved field model

### 2.1.1 candidate comparison

The second candidate uses a cropped leaf region with spatial color and texture features. Its [frozen protocol](CANDIDATE_2_GATE.md), [weights](rice-uci-2-research.json) and [measured results](rice-uci-2-evaluation.json) are included. The version is `cw-rice-uci-2.0-research` with artifact SHA-256 `f8b377752ce6fe14d55e5dcc49b6ac4d73d9f48c6a9dad3738aca473ea591e33`. The underlying UCI dataset and model adaptation are distributed under CC BY 4.0 with the attribution above.

The new features located a candidate leaf region in all 24 held-out lab images. The model chose the correct class on 4/24 before abstention and accepted 0/24. ECE was 0.288. In an independent field rejection set from Devchand Chaudhari's Rice Leaf Disease Dataset v2, DOI 10.17632/z4hx2v3ywc.2, CC BY 4.0, it abstained on 20/24 unsupported rice-blast photos and misclassified four as brown spot. The dataset version documents mobile photos from farm fields. Their capture setting and known label give an external rejection check. The 24 source hashes are recorded in the results, and the raw photos are outside this package.

The frozen comparison threshold required at least 90% external rejection and minimum class precision, recall, coverage and calibration. The candidate failed. It is excluded from the inference runtime. The versioned 2.1.0 candidate remains an isolated abstention-only research tool. Supported Philippine examples remain a separate acceptance requirement.

### Field evidence needed for release

Collect permitted Philippine field photographs from distinct farms and capture sessions. Include healthy, unsupported, ambiguous and difficult images. Include a representative mix of devices and crop stages. Deduplicate exact and visually near duplicates, group by collection session and retain a frozen external test set. Document independent agriculture specialist labels and disagreements. Set calibration and abstention thresholds using validation only. Require an acceptable precision, recall, coverage, confidence calibration and ability to reject unsupported inputs on the frozen test set and in the intended deployment. The MAO release owner must agree on explicit thresholds and approve the model, evidence and rollout. Use `pilots/ai/evaluate.py` for field evaluation. Later versions require a new artifact hash and model registration. A failed artifact stays paused on the live site.
