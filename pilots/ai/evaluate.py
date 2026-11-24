"""Evaluate labelled, permissioned field-image predictions without using case media."""

from argparse import ArgumentParser
from collections import Counter, defaultdict
from csv import DictReader
from hashlib import sha256
import json
import math
import re
from pathlib import Path

REQUIRED = {"sample_id","split","group_id","true_label","permission","provenance","phone","lighting","background","crop_stage","quality"}

FIELD_FIELDS = {"photo_sha256", "label_reviewer", "country"}
UNSUPPORTED = "unsupported"

def evaluate_rows(manifest, predictions, threshold, labels, margin):
    absent = set(labels)-{row["true_label"] for row in manifest}
    if absent:
        raise ValueError("Some model classes are missing from this evaluation split: " + ", ".join(sorted(absent)))
    confusion = {label: Counter() for label in [*labels, UNSUPPORTED]}
    unsupported = rejected_unsupported = 0
    supported = supported_accepted = 0
    total_correct = covered = covered_correct = 0
    bins = defaultdict(list)
    strata = defaultdict(lambda: [0,0,0])
    brier = 0
    for row in manifest:
        scores = predictions[row["sample_id"]]
        ranked = sorted(labels,key=lambda key: (-scores[key],key))
        best = ranked[0]
        confidence = scores[best]
        valid = confidence >= threshold and confidence - scores[ranked[1]] >= margin
        truth = row["true_label"]
        if truth == UNSUPPORTED:
            unsupported += 1
            rejected_unsupported += not valid
        else:
            supported += 1
            supported_accepted += valid
        total_correct += best == truth
        covered += valid
        covered_correct += valid and best == truth
        confusion[truth][best if valid else "unable_to_determine"] += 1
        bins[min(9,int(confidence*10))].append((confidence,best == truth))
        brier += sum((scores[key] - (key == truth))**2 for key in labels)
        for key in ("phone","lighting","background","crop_stage","quality"):
            stats = strata[(key,row[key])]
            stats[0] += 1
            stats[1] += valid
            stats[2] += valid and best == truth
    count = len(manifest)
    metrics = {}
    for label in labels:
        tp = confusion[label][label]
        predicted_total = sum(row[label] for row in confusion.values())
        support = sum(confusion[label].values())
        precision = tp/predicted_total if predicted_total else 0
        recall = tp/support
        metrics[label] = {"support":support,"precision":precision,"recall":recall,
                          "f1":2*precision*recall/(precision+recall) if precision+recall else 0}
    calibration = []
    for index, values in sorted(bins.items()):
        n = len(values)
        calibration.append({"lower_bound":index/10,"count":n,"mean_confidence":sum(v[0] for v in values)/n,
                            "accuracy":sum(v[1] for v in values)/n})
    return {
        "samples":count,"threshold":threshold,"runner_up_margin":margin,"top_one_accuracy":total_correct/supported,
        "supported_coverage":supported_accepted/supported,
        "unsupported_samples":unsupported,
        "unsupported_rejection":rejected_unsupported/unsupported if unsupported else None,
        "coverage":covered/count,"accepted_accuracy":covered_correct/covered if covered else None,
        "per_class":metrics,"confusion_matrix":{
            key: {predicted: counts[predicted] for predicted in labels+["unable_to_determine"]}
            for key,counts in confusion.items()
        },
        "calibration_bins":calibration,
        "expected_calibration_error":sum(row["count"]*abs(row["mean_confidence"]-row["accuracy"]) for row in calibration)/count,
        "multiclass_brier":brier/count,
        "strata":[{"factor":key,"value":value,"samples":n,"coverage":a/n,"accepted_accuracy":c/a if a else None}
                  for (key,value),(n,a,c) in sorted(strata.items())],
    }

def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("predictions", type=Path)
    parser.add_argument("--threshold", type=float, required=True, help="Freeze the chosen validation-set threshold before evaluating the test set.")
    parser.add_argument("--minimum-margin", type=float, default=0,
                        help="Freeze the minimum gap between the top two scores before test evaluation.")
    parser.add_argument("--field-protocol", action="store_true",
                        help="Check evidence fields and the published frozen field comparison metrics.")
    parser.add_argument("--split", choices=("validation","test"), required=True)
    args = parser.parse_args()
    if not (0 < args.threshold <= 1 and 0 <= args.minimum_margin <= 1):
        parser.error("Use a positive threshold up to one and a margin between zero and one.")
    if args.field_protocol and (args.threshold < 0.80 or args.minimum_margin < 0.20):
        parser.error("The field protocol requires at least 0.80 confidence and a 0.20 runner-up margin.")
    try:
        with args.manifest.open(encoding="utf-8", newline="") as file:
            reader = DictReader(file)
            required = REQUIRED | FIELD_FIELDS if args.field_protocol else REQUIRED
            if not required.issubset(reader.fieldnames or []):
                raise ValueError("The manifest must include all documented data and permission fields.")
            manifest = list(reader)
        if not manifest or len({row["sample_id"] for row in manifest}) != len(manifest):
            raise ValueError("Use unique sample IDs throughout a nonempty manifest.")
        groups = {}
        digests = set()
        for row in manifest:
            if not all((row[col] or "").strip() for col in required) or row["permission"] != "approved":
                raise ValueError("Each sample needs recorded permission, provenance and field metadata.")
            split = row["split"]
            if split not in ("train","validation","test") or groups.setdefault(row["group_id"],split) != split:
                raise ValueError("Keep every farm, field session or near-duplicate group in one split.")
            if args.field_protocol:
                digest = row["photo_sha256"].lower()
                if not re.fullmatch(r"[a-f0-9]{64}", digest) or digest in digests:
                    raise ValueError("Supply one unique SHA-256 image hash for every sample.")
                digests.add(digest)
                if split != "train" and row["country"] != "PH":
                    raise ValueError("The field protocol evaluates Philippine validation and test photographs.")
        if {row["split"] for row in manifest} != {"train","validation","test"}:
            raise ValueError("Use separate and nonempty training, validation and test splits.")
        selected = [row for row in manifest if row["split"] == args.split]
        predictions = json.loads(args.predictions.read_text(encoding="utf-8"))
        if not selected or set(predictions) != {row["sample_id"] for row in selected}:
            raise ValueError("Supply one prediction for each selected evaluation sample and zero predictions from other splits.")
        labels = sorted({row["true_label"] for row in manifest if row["split"] == "train"})
        unknown = {row["true_label"] for row in manifest} - set(labels) - {UNSUPPORTED}
        if UNSUPPORTED in labels or unknown:
            raise ValueError("Keep unsupported examples out of training and label them 'unsupported'.")
        if len(labels) < 2 or "unable_to_determine" in labels:
            raise ValueError("Declare at least two real model classes. Abstention is recorded separately.")
        for scores in predictions.values():
            if not isinstance(scores,dict) or set(scores) != set(labels) or any(
                type(x) not in (int,float) or not math.isfinite(x) or not 0<=x<=1 for x in scores.values()
            ) or not math.isclose(sum(scores.values()),1,abs_tol=0.005):
                raise ValueError("Each prediction needs a normalized probability for every declared class.")
        result = evaluate_rows(selected, predictions, args.threshold, labels, args.minimum_margin)
        result["split"] = args.split
        result["manifest_sha256"] = sha256(args.manifest.read_bytes()).hexdigest()
        result["predictions_sha256"] = sha256(args.predictions.read_bytes()).hexdigest()
        if args.field_protocol:
            if not result["unsupported_samples"]:
                raise ValueError("Include independently collected unsupported photos in the evaluation split.")
            result["passes_frozen_metrics"] = (
                result["supported_coverage"] >= .50 and result["unsupported_rejection"] >= .90
                and result["expected_calibration_error"] <= .10
                and all(row["precision"] >= .85 and row["recall"] >= .55 for row in result["per_class"].values())
            )
            result["requires_specialist_and_release_owner_review"] = True
        print(json.dumps(result, indent=2))
    except (KeyError,TypeError,ValueError,OSError) as error:
        parser.exit(1,str(error)+"\n")

if __name__ == "__main__":
    main()
