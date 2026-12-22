import assets from '../assets/fieldlens-camera.json';

export const marker = assets.marker;
// A local document with an isolated secure origin for Android WebView's camera API.
// It has no network, remote scripts, storage access, farmer data or authentication.
export const cameraDocument = {
  baseUrl: 'https://fieldlens.invalid/',
  html: `<!doctype html><html><head>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:; form-action 'none'; base-uri 'none'">
    <style>body{background:#13291f;margin:0}video,canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}canvas{pointer-events:none}</style>
    </head><body><video playsinline muted autoplay></video><canvas></canvas><script>
    'use strict';
    ${assets.script}
    const framingMode = 'standard';
    const video = document.querySelector('video');
    const overlay = document.querySelector('canvas');
    let stream, stopTracking, last, closed = false, reviewing = false;
    function send(message) {
      if (message !== last) window.ReactNativeWebView.postMessage(message);
      last = message;
    }
    function closeCamera() {
      closed = true;
      if (stopTracking) stopTracking();
      if (stream) stream.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
    function failed() { closeCamera(); send('failed'); }
    function startGuide() {
      if (closed) return;
      if (framingMode === 'plain') { send('ready'); return; }
      send('searching');
      try {
        stopTracking = trackMarker(video, overlay, send);
      } catch { send('unavailable'); }
    }
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: {
          facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 }
        }, audio: false });
        if (closed) return closeCamera();
        video.srcObject = stream;
        await video.play();
        startGuide();
      } catch { failed(); }
    }
    window.freezePhoto = () => {
      if (closed || reviewing || !video.videoWidth) return;
      reviewing = true;
      if (stopTracking) stopTracking();
      video.pause();
      const hint = framingMode === 'standard' && inspectPhoto(video);
      const key = Object.keys(photoTips).find(k => photoTips[k] === hint);
      send(key && key !== 'focus' ? key : 'review');
    };
    window.retakePhoto = () => {
      if (closed || !reviewing) return;
      reviewing = false;
      send('opening');
      video.play().then(startGuide).catch(failed);
    };
    window.keepPhoto = () => {
      if (closed || !reviewing) return;
      try {
        const image = document.createElement('canvas');
        const size = framingMode === 'standard' ? 1600 : 960;
        const ratio = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
        image.width = Math.round(video.videoWidth * ratio);
        image.height = Math.round(video.videoHeight * ratio);
        image.getContext('2d').drawImage(video, 0, 0, image.width, image.height);
        const jpeg = image.toDataURL('image/jpeg', framingMode === 'standard' ? 0.9 : 0.82);
        closeCamera();
        send(jpeg);
      } catch { failed(); }
    };
    window.addEventListener('pagehide', closeCamera);
    start();
    </script></body></html>`,
};
