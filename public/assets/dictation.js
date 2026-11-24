export function mountDictation(host, description) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    host.textContent = 'Speech input is unavailable. You can type your description.';
    return;
  }
  host.innerHTML = `<details class="field-disclosure"><summary>Dictate description</summary><p>Optional dictation uses your device speech service, which may process audio online.</p>
    <button class="button outline" type="button" data-start>Start listening</button> <button class="button outline" type="button" data-stop hidden>Stop listening</button>
    <button class="button quiet" type="button" data-cancel hidden>Cancel dictation</button>
    <div data-review hidden><label class="field">Review dictated words<textarea maxlength="2000" data-words></textarea></label>
    <button class="button primary" type="button" data-add>Add to description</button> <button class="button quiet" type="button" data-discard>Discard dictated words</button></div>
    <p role="status"></p></details>`;
  const get = name => host.querySelector('[data-' + name + ']');
  const status = host.querySelector('[role=status]');
  let active, timer;
  function idle() {
    clearTimeout(timer);
    active = undefined;
    get('start').hidden = !get('review').hidden;
    get('stop').hidden = get('cancel').hidden = true;
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', cancel);
  }
  function cancel() {
    const current = active;
    idle();
    current?.abort();
  }
  function visibility() { if (document.hidden) cancel(); }
  get('start').onclick = () => {
    if (active) return;
    let speech;
    try {
      speech = new Speech();
      active = speech;
      speech.lang = ({fil:'fil-PH',ceb:'ceb-PH',en:'en-PH'})[document.documentElement.lang.split('-')[0]] || 'en-PH';
      speech.interimResults = false;
      let words = '';
      speech.onresult = e => {
        if (active === speech) words = Array.from(e.results).filter(r => r.isFinal).map(r => r[0].transcript.trim()).join(' ');
      };
      speech.onerror = () => {
        if (active !== speech) return;
        idle(); status.textContent = 'Speech input was interrupted. Type your description or try again.';
      };
      speech.onend = () => {
        if (active !== speech) return;
        if (words) {
          get('words').value = words;
          get('review').hidden = false;
          get('words').focus();
        }
        idle(); status.textContent = words ? 'Review the words before adding them.' : 'No words added. You can type or try again.';
      };
      speech.start();
      get('start').hidden = true; get('stop').hidden = get('cancel').hidden = false;
      status.textContent = 'Listening…';
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', cancel);
      timer = setTimeout(() => { cancel(); status.textContent = 'Dictation timed out. You can type or try again.'; }, 60000);
    } catch { idle(); status.textContent = 'Speech input is unavailable. You can type your description.'; }
  };
  get('stop').onclick = () => active?.stop();
  get('cancel').onclick = () => { cancel(); status.textContent = 'Dictation cancelled.'; };
  function dismiss() { get('words').value = ''; get('review').hidden = true; get('start').hidden = false; }
  get('discard').onclick = () => { dismiss(); status.textContent = 'Dictated words discarded.'; };
  get('add').onclick = () => {
    const words = get('words').value.trim();
    if (!words) return;
    const result = [description.value.trimEnd(), words].filter(Boolean).join(' ');
    if (result.length > description.maxLength) { status.textContent = 'Shorten the words to fit the 2,000-character description.'; return; }
    description.value = result;
    description.dispatchEvent(new Event('input', { bubbles: true }));
    dismiss(); status.textContent = 'Words added to description.'; description.focus();
  };
}
