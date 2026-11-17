"""Compare a spatial leaf classifier to the earlier model using frozen inputs."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import runpy

import numpy as np
from PIL import Image, ImageOps
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

BASE = Path(__file__).resolve().parent
REFERENCE = runpy.run_path(str(BASE / "train-rice.py"))
VERSION = "cw-rice-uci-2.0-research"
CLASSES = ["Bacterial leaf blight", "Brown spot", "Leaf smut"]
MIN_PROBABILITY = 0.80
MIN_MARGIN = 0.20


def features(path):
    with Image.open(path) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
        image.thumbnail((384, 384), Image.Resampling.LANCZOS)
        rgb = np.array(image).astype(np.float32) / 255
        chroma = rgb.max(2) - rgb.min(2)
        red, green, blue = rgb.transpose(2, 0, 1)
        mask = (chroma > 0.13) & (blue < (red + green)/2 - 0.055)
        y, x = np.where(mask)
        if len(y) < 40:
            return None
        rect = (max(0, int(x.min())-2), max(0, int(y.min())-2), int(x.max())+3, int(y.max())+3)
        leaf = image.crop(rect)
        pixels = np.array(leaf.resize((72, 72), Image.Resampling.LANCZOS)).astype(np.float32) / 255
    red, green, blue = pixels.transpose(2, 0, 1)
    light = red*.2126 + green*.7152 + blue*.0722
    usable = (pixels.max(2) - pixels.min(2) > .12) & (blue < (red + green)/2 - .045)
    dy, dx = np.gradient(light)
    gradient = np.hypot(dx, dy)
    output = [float(usable.mean())]
    for row in np.array_split(np.arange(72), 3):
        for col in np.array_split(np.arange(72), 3):
            cell = np.ix_(row,col)
            visible = usable[cell]
            output.append(float(visible.mean()))
            for channel, limits in [(red-green,(-1,1)),(green-blue,(-1,1)),(light,(0,1)),(gradient,(0,.5))]:
                seen = channel[cell][visible]
                bins, _ = np.histogram(seen,bins=8,range=limits)
                output.extend(bins / max(1,len(seen)))
    return output


def decision(values, model):
    vector = (np.array(values) - model["mean"]) / model["scale"]
    logits = vector @ np.array(model["weights"]).T + model["bias"]
    return REFERENCE["scores"](np.atleast_2d(logits), model["temperature"])


def measure(values, labels, model):
    probs = np.repeat([[1/3] * 3], len(labels), axis=0)
    missing = [i for i, row in enumerate(values) if row is None]
    usable = [i for i, row in enumerate(values) if row is not None]
    if usable:
        probs[usable] = decision([values[i] for i in usable], model)
    ranked = np.sort(probs,axis=1)
    keep = (ranked[:,-1] >= MIN_PROBABILITY) & (ranked[:,-1]-ranked[:,-2] >= MIN_MARGIN)
    guessed = np.where(keep,probs.argmax(axis=1),3)
    m = np.zeros((3,4),dtype=int)
    for a,g in zip(labels,guessed):
        m[a,g] += 1
    per_class = {}
    for i,name in enumerate(CLASSES):
        precision = float(m[i,i] / max(1,m[:,i].sum()))
        recall = float(m[i,i] / max(1,m[i].sum()))
        per_class[name] = {"support":int(m[i].sum()),"precision":precision,"recall":recall,
                           "f1":2*precision*recall/(precision+recall) if precision+recall else 0.0}
    return {"count":len(labels),"accepted":int(keep.sum()),"coverage":float(keep.mean()),
            "raw_accuracy":float((probs.argmax(axis=1)==labels).mean()),"no_leaf_region":len(missing),
            "per_class":per_class,"confusion":m.tolist(),"columns":[*CLASSES,"Unable to determine"],
            "calibration":REFERENCE["calibration"](probs,np.array(labels))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("uci",type=Path)
    parser.add_argument("external",type=Path)
    parser.add_argument("output",type=Path)
    args = parser.parse_args()
    manifest = json.loads((BASE / "model/rice-uci-1-split.json").read_text())
    if len({row["sha256"] for row in manifest}) != len(manifest):
        raise ValueError("The reference manifest contains duplicate photos.")
    data = {split: [] for split in ("train","validation","test")}
    for item in manifest:
        path = args.uci / item["file"]
        if sha256(path.read_bytes()).hexdigest() != item["sha256"]:
            raise ValueError("A source JPEG does not match the frozen manifest.")
        data[item["split"]].append((features(path),CLASSES.index(item["label"])))
    x,y = zip(*[(feature,label) for feature,label in data["train"] if feature is not None])
    scaler = StandardScaler().fit(x)
    classifier = LogisticRegression(C=0.1,max_iter=1000).fit(scaler.transform(x),y)
    vx,vy = zip(*[(feature,label) for feature,label in data["validation"] if feature is not None])
    logits = classifier.decision_function(scaler.transform(vx))
    temperature = float(min(np.geomspace(.5,5,81),key=lambda temp:
        -np.log(REFERENCE["scores"](logits,temp)[np.arange(len(vy)),vy]).mean()))
    model = {"version":VERSION,"classes":CLASSES,"mean":scaler.mean_.tolist(),"scale":scaler.scale_.tolist(),
        "weights": classifier.coef_.tolist(),"bias":classifier.intercept_.tolist(),"temperature":temperature,
        "min_probability":MIN_PROBABILITY,"min_margin":MIN_MARGIN}
    args.output.mkdir(parents=True,exist_ok=True)
    artifact = args.output / "rice-uci-2-research.json"
    payload = (json.dumps(model,separators=(",",":")) + "\n").encode()
    artifact.write_bytes(payload)
    result = {"version":VERSION,"artifact_sha256":sha256(payload).hexdigest(),"train_count":len(y)}
    for split in ("validation","test"):
        values,labels = zip(*data[split])
        result[split] = measure(values,labels,model)
    guesses = Counter()
    external = sorted(args.external.glob("*.jpg"))
    if len(external) != 24:
        raise ValueError("The external set must contain the 24 selected rice blast photos.")
    for path in external:
        if sha256(path.read_bytes()).hexdigest() != path.stem:
            raise ValueError("An external JPEG does not match its manifest hash.")
        sample = features(path)
        if sample is None:
            guesses["Unable to determine"] += 1
            continue
        prob = decision([sample],model)[0]
        ranked = np.sort(prob)
        guesses[CLASSES[prob.argmax()] if ranked[-1]>=MIN_PROBABILITY and ranked[-1]-ranked[-2]>=MIN_MARGIN
                else "Unable to determine"] += 1
    result["external_unsupported"] = {"source":"10.17632/z4hx2v3ywc.2","count":len(external),
        "true_labels":"Rice blast","decisions":dict(guesses),"sha256":[path.stem for path in external]}
    passed = result["test"]["coverage"] >= 0.50 and result["test"]["calibration"]["ece"] <= 0.10 and all(
        row["precision"] >= 0.85 and row["recall"] >= 0.55 for row in result["test"]["per_class"].values())
    result["comparison_gate_passed"] = passed and guesses["Unable to determine"]/len(external) >= 0.90
    result["suitable_for_field_release"] = False
    (args.output/"rice-uci-2-evaluation.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))


if __name__ == "__main__":
    main()
