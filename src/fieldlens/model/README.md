# MobileNetV3 Small feature extractor

The [timm weights](https://huggingface.co/timm/mobilenetv3_small_100.lamb_in1k) by Ross Wightman and contributors were trained on ImageNet-1k and released under the [Apache License 2.0](LICENSE.txt). This modified copy uses [the ONNX Community conversion](https://huggingface.co/onnx-community/mobilenetv3_small_100.lamb_in1k/tree/b1a19675d33130739e56503b5bfd6534a0f9e01d). CropWatch removes the classifier, fixes the input dimensions and exposes the 576 globally pooled features. It uses the upstream RGB normalization and center crop. No CropWatch data was used to train this model.

To reproduce, download [model.onnx](https://huggingface.co/onnx-community/mobilenetv3_small_100.lamb_in1k/resolve/b1a19675d33130739e56503b5bfd6534a0f9e01d/onnx/model.onnx) and run the following with Python and onnx 1.19.1.

```sh
python scripts/build-fieldlens-embedder.py /path/to/model.onnx
sha256sum src/fieldlens/model/mobile-v3.onnx
```

The expected SHA-256 is `7aad62af1c9fe3a5458b2d8105ab18aca3ba2c26b499351ae1471cf6a4e1a7a0`. General-purpose visual similarity can reflect backgrounds, lighting and framing. See [FieldLens](../../../docs/FieldLens.md) for validation limits.
