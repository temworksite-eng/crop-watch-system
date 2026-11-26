import { icon } from './ui.js';
import { automaticDictationAvailable, recordDictation, recordingType } from './dictation-recording.js';

function reportLocale(language) {
  const primary = language.toLowerCase().split('-')[0];
  if (primary === 'fil' || primary === 'tl') return 'fil-PH';
  if (primary === 'ceb' || primary === 'bis') return 'ceb-PH';
  return 'en-PH';
}

export function mountDictation(slot, status, description) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const type = recordingType();
  if (!Speech && !type) return () => {};
  const button = document.createElement('button');
  button.className = 'dictation-mic';
  button.type = 'button';
  button.hidden = !Speech;
  slot.append(button);
  let automatic = false;
  let active, timer;
  const disclosure = 'Automatic dictation sends your recording to ElevenLabs for transcription.';
  if (type) void automaticDictationAvailable().then(enabled => {
    automatic = enabled;
    if (enabled) {
      button.hidden = false;
      if (!active && !status.textContent) status.textContent = disclosure;
    }
  }).catch(() => undefined);

  function label(listening) {
    button.innerHTML = listening ? '<span aria-hidden="true">■</span>' : icon('microphone');
    button.setAttribute('aria-label', listening ? 'Stop dictation' : 'Dictate observation');
    button.setAttribute('aria-pressed', String(listening));
  }
  function idle() {
    clearTimeout(timer);
    active = undefined;
    button.disabled = false;
    label(false);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', cancel);
  }
  function cancel() {
    if (!active) return;
    const current = active;
    idle();
    current.abort();
    status.textContent = automatic ? disclosure : '';
  }
  function visibility() { if (document.hidden) cancel(); }
  function finish(text) {
    idle();
    if (!text) { status.textContent = 'No speech recognized. You can type or try again.'; return; }
    const combined = [description.value.trimEnd(), text].filter(Boolean).join(' ');
    if (combined.length > description.maxLength) {
      status.textContent = 'The dictated words would exceed 2,000 characters. Shorten the observation and try again.';
      return;
    }
    description.value = combined;
    description.dispatchEvent(new Event('input', { bubbles: true }));
    status.textContent = 'Review or edit the dictated words before submitting.';
    description.focus();
  }
  function startBrowserSpeech() {
    const speech = new Speech();
    let words = '';
    active = speech;
    speech.lang = reportLocale(document.documentElement.lang);
    speech.onresult = event => {
      if (active === speech) {
        words = Array.from(event.results).filter(result => result.isFinal)
          .map(result => result[0].transcript.trim()).join(' ');
      }
    };
    speech.onerror = event => {
      if (active !== speech) return;
      idle();
      status.textContent = ['not-allowed', 'service-not-allowed'].includes(event.error)
        ? 'Allow microphone access in browser settings or type your observation.'
        : event.error === 'language-not-supported'
          ? 'Your browser cannot dictate in the current app language. Try your keyboard microphone or type your observation.'
          : 'Speech recognition was unavailable. You can type or try again.';
    };
    speech.onend = () => { if (active === speech) finish(words); };
    speech.start();
    status.textContent = 'Listening…';
  }
  label(false);
  button.onclick = () => {
    if (active) { active.stop(); return; }
    try {
      if (automatic && navigator.onLine) {
        const recording = recordDictation(type, {
          onRecording() { status.textContent = 'Recording… Tap again to transcribe.'; },
          onProcessing() {
            clearTimeout(timer);
            button.disabled = true;
            status.textContent = 'Transcribing…';
          },
          onText(text) { if (active === recording) finish(text); },
          onError(error) {
            if (active !== recording) return;
            idle();
            status.textContent = error.message;
          },
        });
        active = recording;
      } else if (!Speech) {
        status.textContent = 'Reconnect to use automatic dictation or type your observation.';
        return;
      } else startBrowserSpeech();
      label(true);
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', cancel);
      timer = setTimeout(() => active?.stop(), 30_000);
    } catch {
      idle();
      status.textContent = 'Speech recognition could not start. You can type your observation.';
    }
  };
  return cancel;
}
