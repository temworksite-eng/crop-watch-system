# Offline reporting and evidence capture

Android stores draft fields and attachments in its account-scoped encrypted vault. Website drafts use the existing encrypted browser vault. Capture a photo, select images or attach a video; preview evidence before submitting. Optional JPEG compression applies to newly selected images and preserves the gallery original. If conversion fails, the original is validated.

The ordinary camera includes subject photography tips and a review/retake step. It does not classify plants or infer diagnoses. A denied browser camera permission offers gallery selection and retry.

Limits remain six attachments and 40 MB total, with up to 5 MB per image and 20 MB per video. The server validates actual media content and video duration. A report, reply or staff action controls access to its private attachments.

The durable queue retains the submission identifier, acknowledged draft version and staged-file references. After reconnecting, it checks for a receipt and completed uploads before retrying. Confirmed submission clears queued media; conflicts keep the local copy for review. Syncing an unfinished draft never submits a report.

AI analysis, heuristic leaf highlighting and sensor/gateway collection are retired in Build 11. Report capture, uploads, maps and manually verified findings remain.
