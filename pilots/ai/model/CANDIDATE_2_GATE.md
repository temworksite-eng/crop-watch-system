# Rice photo candidate comparison

The measurement protocol is frozen before running the candidate. The UCI model failed previously on an isolated-leaf benchmark. Its whole-image background and framing gates frequently rejected the inputs. The next experiment uses a normalized crop of the visible leaf and combines spatial color histograms with cell-level texture rather than pooling the entire photo into one histogram.

Use the exact 72/24/24 UCI training, calibration, and held-out filename and SHA-256 manifest shipped with 2.1.0. The held-out labels were previously used for the baseline report, which makes this a comparison with that baseline. It cannot substitute for an untouched field holdout. Freeze minimum confidence at 0.80 and runner-up margin at 0.20. Estimate temperature from calibration only. No threshold selection on the held-out samples.

Record raw and accepted accuracy, the confidence distributions, ECE, Brier score, full confusion including abstention, per-class precision, recall, F1, rejection and coverage. For the comparison benchmark, require per-class precision of at least 0.85, per-class recall of at least 0.55, ECE at most 0.10, and overall coverage of at least 0.50. A prediction-with-no-support case counts as zero precision. Test independent, out-of-class rice blast field photos with at least 0.90 rejection. Select the first 24 JPEG content hashes in ascending order from Chaudhari version 2 (CC BY 4.0, DOI 10.17632/z4hx2v3ywc.2) before scoring. All selected blast photos are outside the three trained classes.

Field release additionally requires permissioned, specialist-reviewed samples from independent Philippine groups for every supported class and independently collected unsupported examples, device and field subsets, plus the same or stronger frozen gates. This experiment never enables public suggestions, even if its comparison metrics pass. The raw training and evaluation images are not included in the release.

- [UCI Rice Leaf Diseases, CC BY 4.0](https://archive.ics.uci.edu/dataset/486/rice+leaf+diseases)
- [Chaudhari Rice Leaf Disease Dataset version 2, CC BY 4.0](https://data.mendeley.com/datasets/z4hx2v3ywc/2)
