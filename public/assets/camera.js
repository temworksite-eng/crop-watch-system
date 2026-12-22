import { tr } from './i18n.js';
import { checkPhoto } from './fieldlens-report.js';

export function mountCamera(button, add, fallback, framing = null) {
  let dismiss;
  button.addEventListener('click', async () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog camera-capture';
    dialog.setAttribute('aria-label', tr('Take a photo'));
    dialog.innerHTML = `
      <h2>${tr('Take a photo')}</h2>
      <p>${tr('Take a clear photo of the affected area. Review it before adding it to your report.')}</p>
      <div class="field"><label for="camera-subject">${tr('What to photograph')}</label>
        <select id="camera-subject">
          <option value="whole">${tr('Whole plant')}</option><option value="leaf">${tr('Affected leaf surface')}</option>
          <option value="underside">${tr('Leaf underside')}</option><option value="stem">${tr('Stem')}</option>
          <option value="fruit">${tr('Fruit or grain symptoms')}</option><option value="nearby">${tr('Nearby affected plants')}</option>
          <option value="scale">${tr('Size reference')}</option>
        </select><p class="hint" data-subject-tip></p>
      </div>
      <details data-guide>
        <summary>${tr('FieldLens · AR framing')}</summary>
        <p class="hint">${tr('Place marker 23 to the left of the subject at the same depth. The grid guides framing only. You can take a photo without a marker.')}</p>
        <a class="text-link" href="/assets/fieldlens-marker.svg" download="CropWatch-Marker-23.svg">${tr('Download marker 23')}</a>
        <p class="hint" role="status" data-tracking></p>
      </details>
      <div class="camera-viewport" hidden><video autoplay muted playsinline aria-hidden="true"></video><canvas aria-hidden="true"></canvas></div>
      <img data-photo alt="${tr('Captured crop photo')}" hidden>
      <p role="status" data-camera-status aria-live="polite">${tr('Opening camera…')}</p>
      <div class="button-row">
        <button class="button primary" data-capture disabled>${tr('Take photo')}</button>
        <button class="button outline" data-retry-camera type="button" hidden>${tr('Try camera again')}</button>
        <button class="button primary" data-keep hidden>${tr('Keep photo')}</button>
        <button class="button outline" data-retake hidden>${tr('Retake')}</button>
        <button class="button outline" data-gallery>${tr('Choose from gallery')}</button>
        <button class="button quiet" data-close autofocus>${tr('Close')}</button>
      </div>`;
    document.body.append(dialog);
    const video = dialog.querySelector('video'), viewport = dialog.querySelector('.camera-viewport');
    const capture = dialog.querySelector('[data-capture]'), keep = dialog.querySelector('[data-keep]');
    const retake = dialog.querySelector('[data-retake]'), photo = dialog.querySelector('[data-photo]');
    const status = dialog.querySelector('[data-camera-status]');
    const guide = dialog.querySelector('[data-guide]');
    const tracking = dialog.querySelector('[data-tracking]');
    let stopGuide, revision = 0, started, elapsed;
    if (framing) {
      dialog.setAttribute('aria-label',framing.title);
      dialog.querySelector('h2').textContent = framing.title;
      dialog.querySelector('p').textContent = framing.hint;
      dialog.querySelector('.field').hidden = true;
      dialog.querySelector('[data-gallery]').hidden = true;
      guide.hidden = !framing.guided;
      guide.open = framing.guided;
      for (const el of guide.querySelectorAll('summary,a,p:not([data-tracking])')) el.hidden = true;
    }
    function clearGuide() {
      revision++;
      stopGuide?.();
      stopGuide = undefined;
      tracking.textContent = '';
    }
    async function updateGuide() {
      clearGuide();
      if ((framing ? !framing.guided : !guide.open) || viewport.hidden || closed) return;
      const current = revision;
      const messages = { multiple: 'Keep only one marker 23 in view.',
        cropped: 'Step back until the entire marker and grid fit.',
        small: 'Move closer to marker 23.',
        tilted: 'Face the camera squarely toward the marker.',
        steady: 'Hold still to align the grid.',
        aligned: 'Marker aligned.', searching: 'Fit one marker and the grid in view.',
        unavailable: 'Guide unavailable. You can still take a photo.' };
      function describe(state) {
        const text = tr(messages[state]);
        if (tracking.textContent !== text) tracking.textContent = text;
      }
      try {
        const { trackMarker } = await import('./fieldlens-ar.js');
        if (current === revision) stopGuide = trackMarker(video, viewport.querySelector('canvas'), describe);
      } catch { if (current === revision) describe('unavailable'); }
    }
    guide.addEventListener('toggle', updateGuide);
    const retry = dialog.querySelector('[data-retry-camera]');
    const subject = dialog.querySelector('#camera-subject'), tip = dialog.querySelector('[data-subject-tip]');
    let stream, photoFile, photoUrl, closed = false;
    const tips = {
      whole: 'Fit the entire plant in the frame. Include enough background to show its growth stage.',
      leaf: 'Fill the frame with a leaf and keep the affected area in focus.',
      underside: 'Show the reverse side of the affected leaf without covering the affected area.',
      stem: 'Show the affected section and where it sits on the plant.',
      fruit: 'Keep the affected part in the middle and capture the edge of the visible damage.',
      nearby: 'Step back to show how damage is distributed across plants.',
      scale: 'Place a clean ruler beside the affected area when it is safe to do so.',
    };
    const showTip = () => { tip.textContent = tr(tips[subject.value]); };
    subject.addEventListener('change', showTip);
    showTip();

    function say(text) { if (status.textContent !== text) status.textContent = text; }
    function stop() { clearGuide(); stream?.getTracks().forEach(track => track.stop()); video.srcObject = null; }
    function close() { if (dialog.open) dialog.close(); }
    dismiss = close;
    function onHidden() { if (document.hidden) close(); }
    function clearPhoto() {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      photoUrl = null; photoFile = null; photo.removeAttribute('src');
    }
    dialog.addEventListener('close', () => {
      closed = true; stop(); clearPhoto();
      document.removeEventListener('visibilitychange', onHidden); window.removeEventListener('pagehide', close);
      dialog.remove(); if (button.isConnected) button.focus();
    }, { once: true });
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', close, { once: true });
    dialog.querySelector('[data-close]').onclick = close;
    dialog.querySelector('[data-gallery]').onclick = () => { close(); fallback(); };
    capture.onclick = () => {
      if (!video.videoWidth || photoFile) return;
      capture.disabled = true;
      elapsed = performance.now() - started;
      const scale = framing ? Math.min(1,960/Math.max(video.videoWidth,video.videoHeight)) : Math.min(1,2048/video.videoWidth);
      const width = Math.round(video.videoWidth*scale), height = Math.round(video.videoHeight*scale);
      const output = document.createElement('canvas'); output.width = width; output.height = height;
      output.getContext('2d').drawImage(video, 0, 0, width, height);
      output.toBlob(blob => {
        if (closed) return;
        if (!blob) { say(tr('Could not keep this photo. Try again or choose a file.')); capture.disabled = false; return; }
        photoFile = new File([blob], 'Crop photo ' + Date.now() + '.jpg', { type: 'image/jpeg' });
        photoUrl = URL.createObjectURL(photoFile); photo.src = photoUrl;
        clearGuide(); video.pause(); viewport.hidden = true; photo.hidden = false; guide.hidden = true;
        capture.hidden = true; keep.hidden = false; retake.hidden = false;
        say(checkPhoto(output) || tr('Check the photo for clear symptoms.'));
        keep.focus();
      }, 'image/jpeg', framing ? 0.82 : 0.91);
    };
    keep.onclick = () => {
      if (!photoFile) return;
      if (framing) {
        keep.disabled = retake.disabled = true;
        const reader = new FileReader();
        reader.onload = () => {
          if (closed) return;
          framing.save(reader.result.split(',')[1],elapsed);
          close();
        };
        reader.onerror = () => { say(framing.error); keep.disabled = retake.disabled = false; };
        reader.readAsDataURL(photoFile);
        return;
      }
      const problem = add([photoFile]);
      if (problem) { say(tr(problem)); return; }
      close();
    };
    retake.onclick = () => {
      clearPhoto(); photo.hidden = true; viewport.hidden = false; keep.hidden = true; retake.hidden = true;
      guide.hidden = Boolean(framing && !framing.guided);
      capture.hidden = false; capture.disabled = false; void video.play().then(updateGuide).catch(close); capture.focus();
    };
    dialog.showModal();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      say(framing?.error || tr('This browser cannot open a camera here. Choose a photo from your gallery.')); return;
    }
    async function start() {
      stop();
      retry.hidden = true;
      say(tr('Opening camera…'));
      try {
        const granted = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' },
          width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
        if (closed) { granted.getTracks().forEach(track => track.stop()); return; }
        stream = granted; video.srcObject = granted;
        await video.play();
        if (closed) return;
        started = performance.now();
        viewport.hidden = false; capture.disabled = false;
        void updateGuide();
        say(tr('Ready to take a photo.'));
      } catch {
        stop();
        if (!closed) { retry.hidden = false; say(framing?.error || tr('Allow camera access in browser settings or choose a photo from your gallery.')); }
      }
    }
    retry.onclick = () => { void start(); };
    await start();
  });
  return () => dismiss?.();
}
