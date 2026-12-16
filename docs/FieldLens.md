# FieldLens phase 1

This change belongs to the standard farmer incident report on web and Android. It leaves Bantay conversations, staff case actions, upload limits, report access and the earlier AI and sensor retirement migration in place. No API keys, new columns, server jobs or data migrations are required.

## Use the feature

1. Start a report and enter an observation of at least ten characters in the existing observation field. Dictated text uses the same input. Try “Naay mga mantsa sa dahon sa humay.” The optional question follows the interface language. Choose **Add to observation** to keep the answer, then check the combined text before submission. Unadded text is temporary. The question and answer are ordinary editable report text visible to the usual authorized readers.
2. Add a local JPEG, PNG or WebP. The app checks light and detail on a small local preview. It never rejects a photo for a poor score. A plain or shaded surface may produce a misleading hint. If the preview is unavailable, continue with the regular attachment controls. On Android, preview a saved local image to recheck it after reopening a draft.
3. On the web, choose **Take a photo**, expand **FieldLens · AR framing** and download the [marker](../public/assets/fieldlens-marker.svg). On Android choose **FieldLens · AR framing** from the photo step. Use a printed copy of marker 23, or show it on another screen. Keep the square and white border fully in view, with the subject to the right at the same depth. The guide is a projected grid, separate from the photo. It has no scale calibration. It works best with a flat stationary target, without glare or a steep camera angle. Moving leaves and shifted markers can invalidate repeat comparisons.
4. Use **Retake** or **Keep photo**. If the browser or Android System WebView does not support the camera, the normal camera and file chooser remain available. Web camera access requires HTTPS or localhost and permission. Android uses its existing camera permission.

## Model and data handling

The shared question selector uses 72 authored examples and a weighted five-neighbor vote over word and character TF-IDF vectors. It covers leaf marks, holes, yellowing and drooping. Weak matches, mixed signs and some negations lead to a general question. These examples and thresholds are illustrative. They have no field accuracy guarantee. Have local speakers and technicians evaluate prompt relevance on previously unseen reports before expanding the vocabulary.

FieldLens does not identify disease or recommend treatment. The camera and text checks run locally. Only the normal report text and selected attachments enter the existing draft and submission flow. The existing speech service can still receive audio when the user chooses dictation. The new code sends no images or notes to a separate AI service. The attachment image may include the physical marker, never the virtual grid. No personal or farm identifier is encoded in the marker.

The detector is adapted from [js-aruco2 2.0.0](https://github.com/damianofalcioni/js-aruco2) under the MIT license retained in the source. The website loads it when the AR guide opens. The service worker caches it with the report shell for offline use. Android uses an isolated, locally supplied WebView document. Its HTTPS base is a reserved .invalid origin, with no remote camera page. Keep the bundled source synchronized with the web camera by running `node scripts/build-fieldlens-camera.js` after changes to the detector, projection or marker. The tests check this automatically.

## Verification and release

With dependencies installed via `npm ci` in the root and mobile directories, run these from the repository root.

```sh
node --test --test-concurrency=2 test/*.test.js
node scripts/build-fieldlens-camera.js --check
python pilots/qa/fieldlens-check.py ./captures
python pilots/qa/offline-web-check.py ./captures
cd mobile
node node_modules/typescript/bin/tsc --noEmit
node node_modules/expo/bin/cli export --platform android
```

The Python pilots use Playwright with Chromium. Set CROPWATCH_CHROMIUM to the browser executable and run them one at a time on loopback port 3091. The FieldLens pilot simulates video and the WebView message bridge. An Expo export verifies JavaScript bundling. It does not produce an installable APK.

Before release, use an Android preview build with the project’s normal push configuration on a physical device. Check permission denial, app backgrounding and camera recovery, portrait and landscape alignment, local and restored photo hints, camera plus video attachments, and a queued report after a restart. Verify the farmer and assigned technician see the same approved text and clean image. Test with a second account to confirm isolation. For rollout, update the web assets and service worker together and release Android through the existing build process. For rollback, restore the prior web release and Android build. FieldLens additions already accepted by the farmer remain ordinary report text.
