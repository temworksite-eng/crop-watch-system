# Offline reporting and crop photography

| Location | Work performed in this release |
|---|---|
| Android phone | Store draft fields and evidence on the device using the existing account-scoped encrypted vault. Inspect file sizes before accepting attachments. Prepare a smaller JPEG when explicitly selected and when the prepared copy meets the size limit. Display compression time and size change after preparing a copy. Display upload progress and the files that still need retry. Provide an optional camera framing overlay with on-device brightness and sharpness checks. |
| Sensor gateway | Take sensor readings independently of the internet connection. Store each measurement and assign its sequence in a durable SQLite transaction. Upload oldest pending rows first and retain them until the server acknowledges a batch. |
| Express and PostgreSQL | Verify current role and case scope. Validate images and videos, privately stage evidence, check server draft versions, deduplicate submissions, and return the report receipt. Validate station credentials and the contents of each ordered batch. |
| AI service | The current deployment performs no inference. A later research service needs a validated model, scoped consent, and a reviewed data path. The project includes an offline evaluation tool. |

## Android evidence and retry

Select original attachments individually or in a group. Media limits stay at six files and 40 MB total, with up to 5 MB per image and 20 MB per video. CropWatch checks actual video length at the server. Preview local evidence before submitting. Replace an attachment only through the explicit Replace controls. The optional compression selector applies to new selections and preserves the gallery file. A failed conversion falls back to file validation for the selected original. Encryption, local draft saves and signed-in account isolation remain in use.

The draft queue persists a stable submission identifier, the latest acknowledged version, and the upload references. When the app can reconnect, it checks for a receipt and for already staged files before retrying. Server-confirmed receipts remove encrypted queued media. A new conflicting revision is shown for review. The initial staging upload restarts if interrupted, and completed staged files can be reused.

## Photography guide pilot

The mobile guide supplies a 2D frame over the camera view. On a captured photo it can flag very dark regions, clipped highlights and likely blur. These checks are heuristic and prompt manual review. The app provides ordinary photo capture, recording and gallery selection. Distance and crop-subject detection require additional validation. The website reporting form includes the same field capture instructions.

On at least two Android phones, capture an ordinary and guided pair for several different subjects and backgrounds. Include open sunlight, shade, backlighting, leaf underside and partially occluded symptoms. Ask a Technician to score symptom visibility and framing without knowing which capture method was used. Record median capture time, unreadable images and repeat attempts. For compression, compare source versus derivative at full screen and close zoom, recording file bytes, processing time, quality rating, and uploads with intermittent and slow connections. Enable a wider pilot when the guided workflow improves evidence quality without making reporting substantially slower.
