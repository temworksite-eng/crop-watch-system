"""Evaluate labelled, permissioned field-image predictions without using case media."""

from argparse import ArgumentParser
from collections import Counter, defaultdict
from csv import DictReader
import json
import math
from pathlib import Path

REQUIRED = {"sample_id","split","group_id","true_label","permission","provenance","phone","lighting","background","crop_stage","quality"}

def evaluate_rows(manifest, predictions, threshold, labels):
    absent = set(labels)-{row["true_label"] for row in manifest}
    if absent:
        raise ValueError("Some model classes are missing from this evaluation split: " + ", ".join(sorted(absent)))
    confusion = {label: Counter() for label in labels}
    total_correct = covered = covered_correct = 0
    bins = defaultdict(list)
    strata = defaultdict(lambda: [0,0,0])
    brier = 0
    for row in manifest:
        scores = predictions[row["sample_id"]]
        ranked = sorted(labels,key=lambda key: (-scores[key],key))
        best = ranked[0]
        confidence = scores[best]
        valid = confidence >= threshold
        truth = row["true_label"]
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
        "samples":count,"threshold":threshold,"top_one_accuracy":total_correct/count,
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
    parser.add_argument("--split", choices=("validation","test"), required=True)
    args = parser.parse_args()
    if not 0 < args.threshold <= 1:
        parser.error("Threshold must be greater than zero and at most one.")
    try:
        with args.manifest.open(encoding="utf-8", newline="") as file:
            reader = DictReader(file)
            if not REQUIRED.issubset(reader.fieldnames or []):
                raise ValueError("The manifest must include all documented data and permission fields.")
            manifest = list(reader)
        if not manifest or len({row["sample_id"] for row in manifest}) != len(manifest):
            raise ValueError("Use unique sample IDs throughout a nonempty manifest.")
        groups = {}
        for row in manifest:
            if not all(row[col].strip() for col in REQUIRED) or row["permission"] != "approved":
                raise ValueError("Each sample needs recorded permission, provenance and field metadata.")
            split = row["split"]
            if split not in ("train","validation","test") or groups.setdefault(row["group_id"],split) != split:
                raise ValueError("Keep every farm, field session or near-duplicate group in one split.")
        if {row["split"] for row in manifest} != {"train","validation","test"}:
            raise ValueError("Use separate and nonempty training, validation and test splits.")
        selected = [row for row in manifest if row["split"] == args.split]
        predictions = json.loads(args.predictions.read_text(encoding="utf-8"))
        if not selected or set(predictions) != {row["sample_id"] for row in selected}:
            raise ValueError("Supply one prediction for each selected evaluation sample and zero predictions from other splits.")
        labels = sorted({row["true_label"] for row in manifest})
        if len(labels) < 2 or "unable_to_determine" in labels:
            raise ValueError("Declare at least two real model classes. Abstention is recorded separately.")
        for scores in predictions.values():
            if not isinstance(scores,dict) or set(scores) != set(labels) or any(
                type(x) not in (int,float) or not math.isfinite(x) or not 0<=x<=1 for x in scores.values()
            ) or not math.isclose(sum(scores.values()),1,abs_tol=0.005):
                raise ValueError("Each prediction needs a normalized probability for every declared class.")
        print(json.dumps({"split":args.split,**evaluate_rows(selected,predictions,args.threshold,labels)},indent=2))
    except (KeyError,TypeError,ValueError,OSError) as error:
        parser.exit(1,str(error)+"\n")

if __name__ == "__main__":
    main()
