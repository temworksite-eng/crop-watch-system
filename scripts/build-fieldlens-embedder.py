"""Rebuild the vendored MobileNetV3 feature extractor with onnx 1.19.1."""
import hashlib
from pathlib import Path
import sys
import onnx

# onnx-community/mobilenetv3_small_100.lamb_in1k at b1a19675d33130739e56503b5bfd6534a0f9e01d
raw = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(raw).hexdigest() != "d36eea8c3298d339c232581dff18beed6651eacd607d0a531b7bdb100f8dc713":
    raise ValueError("Unexpected upstream model")
model = onnx.load_model_from_string(raw)
graph = model.graph
# Stop at the pooled spatial features and remove both classification layers.
index = next(i for i, node in enumerate(graph.node) if node.op_type == "GlobalAveragePool")
del graph.node[index+1:]
graph.node[index].output[0] = 'features'
used = {name for node in graph.node for name in node.input}
for weight in list(graph.initializer):
    if weight.name not in used:
        graph.initializer.remove(weight)
for dim, size in zip(graph.input[0].type.tensor_type.shape.dim, (1, 3, 224, 224)):
    dim.dim_value = size
graph.output[0].CopyFrom(onnx.helper.make_tensor_value_info("features", onnx.TensorProto.FLOAT, [1, 576, 1, 1]))
onnx.checker.check_model(model, full_check=True)
onnx.save(model, Path(__file__).resolve().parents[1] / "src/fieldlens/model/mobile-v3.onnx")
