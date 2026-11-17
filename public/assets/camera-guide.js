import { inspectPlantFrame, alignmentLabels, qualityLabels } from './plant-frame.js';
import { tr } from './i18n.js';

export function mountCameraGuide(button, add, fallback) {
  button.addEventListener('click', async () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog camera-guide';
    dialog.setAttribute('aria-label', tr('Crop camera guide'));
    dialog.innerHTML = `
      <h2>${tr('Crop camera guide')}</h2>
      <p>${tr('The outline shows visible green areas. Check the photo before keeping it.')}</p>
      <div class="camera-viewport" hidden><video autoplay muted playsinline aria-hidden="true"></video>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="10" y="12" width="80" height="76" rx="5" class="camera-frame"/>
        <rect class="camera-leaf" hidden /></svg></div>
      <img data-photo alt="${tr('Captured crop photo')}" hidden>
      <p role="status" aria-live="polite">${tr('Opening camera…')}</p>
      <div class="button-row">
        <button class="button primary" data-capture disabled>${tr('Take photo')}</button>
        <button class="button primary" data-keep hidden>${tr('Keep photo')}</button>
        <button class="button outline" data-retake hidden>${tr('Retake')}</button>
        <button class="button outline" data-gallery>${tr('Choose from gallery')}</button>
        <button class="button quiet" data-close autofocus>${tr('Close')}</button>
      </div>`;
    document.body.append(dialog);
    const video = dialog.querySelector('video'), viewport = dialog.querySelector('.camera-viewport');
    const capture = dialog.querySelector('[data-capture]'), keep = dialog.querySelector('[data-keep]');
    const retake = dialog.querySelector('[data-retake]'), photo = dialog.querySelector('[data-photo]');
    const status = dialog.querySelector('[role=status]'), leaf = dialog.querySelector('.camera-leaf');
    const sample = document.createElement('canvas'), context = sample.getContext('2d', { willReadFrequently: true });
    let stream, frame, photoFile, photoUrl, closed = false;

    function say(text) { if (status.textContent !== text) status.textContent = text; }
    function stop() { clearInterval(frame); stream?.getTracks().forEach(track => track.stop()); video.srcObject = null; }
    function frameCheck() {
      if (!context || !video.videoWidth || !video.videoHeight || photoFile) return;
      const scale = 96 / Math.max(video.videoWidth, video.videoHeight);
      sample.width = Math.round(video.videoWidth * scale); sample.height = Math.round(video.videoHeight * scale);
      context.drawImage(video, 0, 0, sample.width, sample.height);
      const result = inspectPlantFrame(context.getImageData(0, 0, sample.width, sample.height).data, sample.width, sample.height);
      leaf.toggleAttribute('hidden', !result.box);
      if (result.box) Object.entries(result.box).forEach(([key, value]) => leaf.setAttribute(key, String(value * 100)));
      say(tr(qualityLabels[result.quality[0]] || alignmentLabels[result.alignment]));
    }
    function close() { if (dialog.open) dialog.close(); }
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
      const width = Math.min(2048, video.videoWidth), height = Math.round(width * video.videoHeight / video.videoWidth);
      const output = document.createElement('canvas'); output.width = width; output.height = height;
      output.getContext('2d').drawImage(video, 0, 0, width, height);
      output.toBlob(blob => {
        if (closed) return;
        if (!blob) { say(tr('Could not keep this photo. Try again or choose a file.')); capture.disabled = false; return; }
        photoFile = new File([blob], 'Crop photo ' + Date.now() + '.jpg', { type: 'image/jpeg' });
        photoUrl = URL.createObjectURL(photoFile); photo.src = photoUrl;
        video.pause(); viewport.hidden = true; photo.hidden = false;
        capture.hidden = true; keep.hidden = false; retake.hidden = false;
        say(tr('Check the photo for clear symptoms.'));
        keep.focus();
      }, 'image/jpeg', 0.91);
    };
    keep.onclick = () => {
      if (!photoFile) return;
      const problem = add([photoFile]);
      if (problem) { say(tr(problem)); return; }
      close();
    };
    retake.onclick = () => {
      clearPhoto(); photo.hidden = true; viewport.hidden = false; keep.hidden = true; retake.hidden = true;
      capture.hidden = false; capture.disabled = false; void video.play().catch(close); capture.focus();
    };
    dialog.showModal();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      say(tr('This browser cannot open a camera here. Choose a photo from your gallery.')); return;
    }
    try {
      const granted = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' },
        width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (closed) { granted.getTracks().forEach(track => track.stop()); return; }
      stream = granted; video.srcObject = granted;
      await video.play();
      if (closed) return;
      viewport.hidden = false; capture.disabled = false;
      frame = setInterval(frameCheck, 420);
      say(tr(alignmentLabels.center));
    } catch { stop(); if (!closed) say(tr('Allow camera access in browser settings or choose a photo from your gallery.')); }
  });
}
