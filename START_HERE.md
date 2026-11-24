# CropWatch Caraga 2.1.1

Build 9 is the current signed preview for Android and the matching web source. A database already on Build 7 or 8 has one new migration for official advisories and support. See the [Build 9 results and remaining acceptance](docs/VERIFICATION_2.1.1.md#build-9-release-candidate).

1. Use the [2.1.1 deployment, migration and rollback guide](docs/RELEASE_2.1.1.md).
2. Review the [requirements audit](docs/RELEASE_ACCEPTANCE.md) and the [verification matrix](docs/VERIFICATION_2.1.1.md).
3. Use the [model card](pilots/ai/model/MODEL_CARD.md) and field checklist before enabling optional services.

The website and Android APK share the existing accounts, incident records, media, stations and Activity Inbox. The photo suggestions entry is available in the reporting form. Both rice model candidates failed the benchmark, so public inference stays paused. Use staging to exercise encrypted drafts, station permissions and push delivery before production rollout.

## 2.1.0 reference

1. Read the [source audit](docs/ADVANCED_BASELINE.md) and [release status](docs/ADVANCED_STATUS.md).
2. Open the [staging and Android release guide](docs/ADVANCED_RELEASE.md). Preserve your existing repository, secrets, applied migrations and live records.
3. Review the [verification report](docs/VERIFICATION_2.1.0.md), [field acceptance checklist](docs/ADVANCED_ACCEPTANCE.md) and [security notes](docs/ADVANCED_SECURITY.md).
4. Use the [gateway guide](docs/ADVANCED_GATEWAY.md), [model card](pilots/ai/model/MODEL_CARD.md) and [analytics guide](docs/ADVANCED_SCALING.md) for each optional module.

Earlier documentation remains available in [the 2.0.1 release guide](docs/ANDROID_AND_RENDER_RELEASE.md) and [website and Android feature inventory](docs/WEBSITE_MOBILE_PARITY.md).
