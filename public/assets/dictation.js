import { icon } from './ui.js';

export function mountDictation(slot, status, description) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return;
  const button = document.createElement('button');
  button.className = 'dictation-mic';
  button.type = 'button';
  slot.append(button);
  const languageLabel = document.createElement('label');
  languageLabel.className = 'speech-language';
  languageLabel.append('Speech language');
  const language = document.createElement('select');
  language.setAttribute('aria-label', 'Speech language');
  for (const [code, name] of [['en-PH', 'English'], ['fil-PH', 'Filipino'], ['ceb-PH', 'Cebuano / Bisaya']]) {
    language.add(new Option(name, code));
  }
  language.value = ({en:'en-PH',fil:'fil-PH',ceb:'ceb-PH',bis:'ceb-PH'})[document.documentElement.lang.split('-')[0]] || 'en-PH';
  languageLabel.append(language);
  status.before(languageLabel);
  let active, timer, words;
  function label(listening) {
    language.disabled = listening;
    button.innerHTML = listening ? '<span aria-hidden="true">■</span>' : icon('microphone');
    button.setAttribute('aria-label', listening ? 'Stop dictation' : 'Dictate observation');
    button.setAttribute('aria-pressed', String(listening));
  }
  function idle() {
    clearTimeout(timer);
    active = undefined;
    label(false);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', cancel);
  }
  function cancel() {
    const current = active;
    idle();
    current?.abort();
  }
  function visibility() { if (document.hidden) cancel(); }
  label(false);
  button.onclick = () => {
    if (active) { active.stop(); return; }
    try {
      const speech = new Speech();
      active = speech;
      words = '';
      speech.lang = language.value;
      speech.onresult = event => {
        if (active === speech) words = Array.from(event.results).filter(result => result.isFinal).map(result => result[0].transcript.trim()).join(' ');
      };
      speech.onerror = event => {
        if (active !== speech) return;
        idle();
        status.textContent = ['not-allowed', 'service-not-allowed'].includes(event.error)
          ? 'Allow microphone access in browser settings or type your observation.'
          : event.error === 'language-not-supported'
            ? 'This speech service does not support the selected language. Choose another language or type your observation.'
            : 'Speech recognition was unavailable. You can type or try again.';
      };
      speech.onend = () => {
        if (active !== speech) return;
        idle();
        if (!words) { status.textContent = 'No speech recognized. You can type or try again.'; return; }
        const combined = [description.value.trimEnd(), words].filter(Boolean).join(' ');
        if (combined.length > description.maxLength) {
          status.textContent = 'The dictated words would exceed 2,000 characters. Shorten the observation and try again.';
          return;
        }
        description.value = combined;
        description.dispatchEvent(new Event('input', { bubbles: true }));
        status.textContent = 'Review or edit the dictated words before submitting.';
        description.focus();
      };
      speech.start();
      label(true);
      status.textContent = 'Listening…';
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', cancel);
      timer = setTimeout(() => active?.stop(), 60000);
    } catch {
      idle();
      status.textContent = 'Speech recognition could not start. You can type your observation.';
    }
  };
}
