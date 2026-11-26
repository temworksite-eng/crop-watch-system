import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function mount({ supported = true, lang = 'en', automatic = false } = {}) {
  class Element {
    children = []; attributes = {}; value = ''; textContent = '';
    append(child) { this.children.push(child); }
    add(option) { this.children.push(option); }
    setAttribute(name, value) { this.attributes[name] = value; }
    before(element) { this.previous = element; }
  }
  const listeners = new Map();
  const events = { addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); } };
  const document = { ...events, documentElement: { lang }, createElement: () => new Element() };
  let current, changes = 0, recording;
  class Speech {
    start() { current = this; }
    stop() { this.onend(); }
    abort() { this.aborted = true; this.onend?.(); }
  }
  const window = { ...events, SpeechRecognition: supported ? Speech : undefined };
  const source = readFileSync(new URL('../public/assets/dictation.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '').replace('export function', 'function');
  const context = { window, document, navigator: { onLine: true }, icon: () => '', setTimeout: () => 1, clearTimeout() {},
    recordingType: () => automatic ? 'audio/webm' : undefined, automaticDictationAvailable: async () => automatic,
    recordDictation(_type, callbacks) {
      recording = { callbacks, abort() {}, stop() { callbacks.onProcessing(); } };
      return recording;
    },
    Event: function(type) { return { type }; } };
  vm.createContext(context); vm.runInContext(source, context);
  const slot = new Element(), status = new Element();
  const description = { value: 'Existing observation.', maxLength: 2000, dispatchEvent() { changes++; }, focus() {} };
  context.mountDictation(slot, status, description);
  return { slot, status, description, button: slot.children[0], recording: () => recording,
    current: () => current, changes: () => changes, listeners, document };
}

test('browser fallback follows the app language and appends editable text once without a selector', () => {
  for (const [lang, locale, words] of [['en', 'en-PH', 'Brown leaf spots.'], ['fil', 'fil-PH', 'May batik sa mga dahon.'],
    ['ceb', 'ceb-PH', 'Adunay mantsa sa mga dahon.'], ['bis', 'ceb-PH', 'Adunay mantsa sa mga dahon.']]) {
    const ui = mount({lang});
    ui.button.onclick();
    const speech = ui.current(); assert.equal(speech.lang, locale);
    assert.equal(ui.status.previous, undefined);
    speech.onresult({ results: [{ 0: { transcript: words }, isFinal: true }] });
    // A farmer can continue editing while the recognizer is active.
    ui.description.value += ' Additional typed detail.';
    ui.button.onclick();
    assert.equal(ui.description.value, 'Existing observation. Additional typed detail. ' + words);
    assert.equal(ui.changes(), 1);
    assert.equal(ui.button.attributes['aria-pressed'], 'false');
    assert.match(ui.status.textContent, /Review or edit/);
    speech.onend(); assert.equal(ui.changes(), 1);
  }
});

test('unsupported speech languages and microphone denial preserve typed observations', () => {
  for (const error of ['language-not-supported', 'not-allowed']) {
    const ui = mount(); ui.button.onclick();
    ui.current().onerror({ error }); ui.current().onend();
    assert.equal(ui.description.value, 'Existing observation.'); assert.equal(ui.changes(), 0);
    assert.match(ui.status.textContent, error === 'not-allowed' ? /microphone access/ : /current app language/);
    assert.equal(ui.button.disabled, false);
  }
});

test('dictation cancels when hidden and refuses text beyond the report limit', () => {
  const ui = mount(); ui.button.onclick();
  ui.document.hidden = true; ui.listeners.get('visibilitychange')();
  assert.equal(ui.current().aborted, true); assert.equal(ui.changes(), 0);
  ui.button.onclick(); ui.description.value = 'x'.repeat(2000);
  ui.current().onresult({ results: [{ 0: { transcript: 'more' }, isFinal: true }] });
  ui.current().onend(); assert.equal(ui.description.value.length, 2000);
  assert.match(ui.status.textContent, /exceed/); assert.equal(ui.changes(), 0);
});

test('devices without speech recognition retain the manual input without a broken microphone', () => {
  const ui = mount({supported:false});
  assert.equal(ui.slot.children.length, 0); assert.equal(ui.status.previous, undefined);
  assert.equal(ui.description.value, 'Existing observation.');
});

test('automatic recording works without browser speech support or a language selector', async () => {
  const ui = mount({supported:false, automatic:true});
  assert.equal(ui.button.hidden, true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ui.button.hidden, false);
  assert.match(ui.status.textContent, /ElevenLabs/);
  ui.button.onclick();
  ui.recording().callbacks.onRecording();
  ui.button.onclick();
  assert.equal(ui.button.disabled, true);
  ui.recording().callbacks.onText('Adunay mantsa sa mga dahon.');
  assert.equal(ui.description.value, 'Existing observation. Adunay mantsa sa mga dahon.');
  assert.equal(ui.changes(), 1);
});
