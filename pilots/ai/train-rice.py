"""Train and evaluate the CropWatch UCI rice research candidate."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

VERSION = "cw-rice-uci-1.0"
NAME = "CropWatch Rice Leaf Research"
MINIMUM_MARGIN = 0.16
MINIMUM_PROBABILITY = 0.7


def scores(logits, temperature):
    adjusted = logits / temperature
    exps = np.exp(adjusted - adjusted.max(axis=1, keepdims=True))
    return exps / exps.sum(axis=1, keepdims=True)


def calibration(probs, truth):
    confidence = probs.max(axis=1)
    correct = probs.argmax(axis=1) == truth
    bins = []
    for lo in np.arange(0, 1, 0.2):
        selected = (confidence >= lo) & (confidence <= 1 if lo >= 0.8 else confidence < lo+0.2)
        if selected.any():
            bins.append({"low": round(float(lo), 2), "n": int(selected.sum()),
                         "confidence": float(confidence[selected].mean()), "accuracy": float(correct[selected].mean())})
    return {"bins": bins, "ece": sum(b["n"] * abs(b["confidence"]-b["accuracy"]) for b in bins) / len(truth),
            "brier": float(((probs - np.eye(probs.shape[1])[truth])**2).sum(axis=1).mean())}


def accepted(probs, entries, threshold):
    ranked = np.sort(probs, axis=1)
    return ((ranked[:, -1] >= threshold) & ((ranked[:, -1] - ranked[:, -2]) >= MINIMUM_MARGIN)
            & np.array([not row["defects"] for row in entries]))


def evaluate(labels, entries, probs, truth, threshold):
    keep = accepted(probs, entries, threshold)
    guesses = probs.argmax(axis=1)
    classes = len(labels)
    matrix = np.zeros((classes, classes + 1), dtype=int)
    for actual, guess, accepted_row in zip(truth, guesses, keep):
        matrix[actual][guess if accepted_row else classes] += 1
    metrics = {}
    for i, label in enumerate(labels):
        tp = matrix[i][i]
        precision = tp / max(1, matrix[:, i].sum())
        recall = tp / max(1, matrix[i].sum())
        metrics[label] = {"precision": float(precision), "recall": float(recall),
                          "f1": float(2*precision*recall/(precision+recall) if precision+recall else 0),
                          "support": int(matrix[i].sum())}
    accepted_count = int(keep.sum())
    return {"count": len(entries), "accepted": accepted_count,
            "coverage": accepted_count/len(entries), "accepted_accuracy": float((guesses[keep] == truth[keep]).mean()) if accepted_count else None,
            "unfiltered_accuracy": float((guesses == truth).mean()), "per_class": metrics,
            "matrix_columns": labels + ["Unable to determine"], "matrix": matrix.tolist(),
            "quality_flags": dict(Counter(flag for row in entries for flag in row["defects"])),
            "calibration_before_abstention": calibration(probs, truth)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("features", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.features.read_text())
    labels, samples = manifest["labels"], manifest["samples"]

    def get(split):
        entries = [row for row in samples if row["split"] == split]
        return entries, np.array([row["features"] for row in entries]), np.array([labels.index(row["label"]) for row in entries])

    _, train_x, train_y = get("train")
    validation, val_x, val_y = get("validation")
    test, test_x, test_y = get("test")
    scale = StandardScaler().fit(train_x)
    classifier = LogisticRegression(C=0.2, solver="lbfgs", max_iter=1000).fit(scale.transform(train_x), train_y)
    val_logits = classifier.decision_function(scale.transform(val_x))
    temperatures = np.geomspace(0.45, 4, 100)
    temperature = float(min(temperatures, key=lambda temp: -np.log(scores(val_logits, temp)[np.arange(len(val_y)), val_y]).mean()))
    val_scores = scores(val_logits, temperature)
    threshold = MINIMUM_PROBABILITY
    for candidate in np.linspace(MINIMUM_PROBABILITY, 0.99, 30):
        keep = accepted(val_scores, validation, candidate)
        if keep.sum() >= 6 and (val_scores.argmax(axis=1)[keep] == val_y[keep]).mean() >= 0.85:
            threshold = float(candidate)
            break
    else:
        threshold = 0.99
    labels_to_id = {"Bacterial leaf blight": "leaf_blight_pattern", "Brown spot": "brown_spot_pattern", "Leaf smut": "leaf_smut_pattern"}
    model = {"name": NAME, "version": VERSION, "classes": [labels_to_id[label] for label in labels],
             "mean": scale.mean_.tolist(), "scale": scale.scale_.tolist(), "weights": classifier.coef_.tolist(),
             "bias": classifier.intercept_.tolist(), "temperature": temperature,
             "threshold": threshold, "minimum_margin": MINIMUM_MARGIN}
    path = args.output / "rice-uci-1.json"
    path.write_text(json.dumps(model, separators=(",", ":")) + "\n")
    evaluation = {"name": NAME, "version": VERSION, "artifact_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                  "data": "UCI ML Repository 486, DOI 10.24432/C5R013, CC BY 4.0", "suitable_for_field_release": False,
                  "train_count": len(train_y), "temperature": temperature, "threshold": threshold,
                  "minimum_margin": MINIMUM_MARGIN,
                  "validation": evaluate(labels, validation, val_scores,val_y,threshold),
                  "test": evaluate(labels, test, scores(classifier.decision_function(scale.transform(test_x)),temperature),test_y,threshold)}
    (args.output / "rice-uci-1-evaluation.json").write_text(json.dumps(evaluation, indent=2) + "\n")
    (args.output / "rice-uci-1-split.json").write_text(json.dumps([
        {key: row[key] for key in ("file", "sha256", "label", "split")} for row in samples], indent=2) + "\n")
    print(json.dumps(evaluation, indent=2))


if __name__ == "__main__":
    main()
