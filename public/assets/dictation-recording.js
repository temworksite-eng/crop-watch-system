import { api } from './ui.js';

const endpoint = '/api/dictation';

export function recordingType() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return undefined;
  return ['audio/webm', 'audio/mp4', 'audio/ogg'].find(type => MediaRecorder.isTypeSupported(type));
}

export async function automaticDictationAvailable(signal) {
  if (!recordingType() || !navigator.onLine) return false;
  return (await api(endpoint + '/config', { redirectOnAuth: false, signal })).automatic === true;
}

export function recordDictation(type, { onRecording, onProcessing, onText, onError }) {
  const controller = new AbortController();
  const chunks = [];
  let stream, recorder;
  let bytes = 0;
  const release = () => stream?.getTracks().forEach(track => track.stop());
  const abort = () => {
    controller.abort();
    if (recorder?.state === 'recording') recorder.stop();
    release();
    chunks.length = 0;
  };
  const reportError = error => {
    if (controller.signal.aborted) return;
    abort();
    onError(error);
  };

  void (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) { release(); return; }
      recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 });
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || controller.signal.aborted) return;
        bytes += data.size;
        if (bytes > 2 * 1024 * 1024) {
          reportError(new Error('The recording is too large. Try a shorter observation.'));
          return;
        }
        chunks.push(data);
      };
      recorder.onerror = () => reportError(new Error('The microphone could not finish recording.'));
      recorder.onstop = async () => {
        release();
        if (controller.signal.aborted) return;
        if (!bytes) { onText(''); return; }
        onProcessing();
        const body = new FormData();
        body.set('audio', new Blob(chunks, { type }), 'observation');
        chunks.length = 0;
        try {
          const { text } = await api(endpoint, {
            method: 'POST', body, signal: controller.signal, redirectOnAuth: false,
          });
          if (!controller.signal.aborted) onText(text);
        } catch (error) { reportError(error); }
      };
      recorder.start(1000);
      onRecording();
    } catch (error) {
      reportError(error.name === 'NotAllowedError'
        ? new Error('Allow microphone access in browser settings or type your observation.')
        : new Error('Speech recognition could not start. You can type your observation.'));
    }
  })();

  return { abort, stop() {
    if (!recorder) { abort(); onText(''); }
    else if (recorder.state === 'recording') recorder.stop();
  } };
}
