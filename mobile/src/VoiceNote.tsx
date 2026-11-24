import { useContext, useState } from 'react';
import { Text, View } from 'react-native';
import { CopyLanguage, useCopy } from './copy';
import { fieldDevice } from './FieldDevice';
import { Button, Field, Message, s } from './ui';

export function VoiceNote({ description, change }: { description: string; change: (value: string) => void }) {
  const t = useCopy();
  const language = useContext(CopyLanguage);
  const [candidate, setCandidate] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');
  const available = fieldDevice?.speechAvailable();
  async function listen() {
    if (!fieldDevice || listening) return;
    setListening(true);
    setMessage('');
    try {
      const words = await fieldDevice.dictate(language + '-PH');
      if (words?.trim()) setCandidate(words.trim());
      else setMessage('No words added. You can type or try again.');
    } catch { setMessage('Speech input is unavailable. You can type your description.'); }
    finally { setListening(false); }
  }
  return <View style={{ gap: 8 }}>
    <Text style={s.muted}>{t(available ? 'Optional dictation uses your device speech service, which may process audio online.' : 'Speech input is unavailable. You can type your description.')}</Text>
    {available && candidate === null && <Button tone="quiet" label={listening ? 'Listening…' : 'Dictate description'} disabled={listening} onPress={() => void listen()} />}
    {candidate !== null && <>
      <Field multiline label="Review dictated words" value={candidate} onChangeText={setCandidate} />
      <Button label="Add to description" disabled={!candidate.trim()} onPress={() => {
        const combined = [description.trimEnd(), candidate.trim()].filter(Boolean).join(' ');
        if (combined.length > 2000) { setMessage('Shorten the words to fit the 2,000-character description.'); return; }
        change(combined); setCandidate(null); setMessage('');
      }} />
      <Button tone="quiet" label="Discard dictated words" onPress={() => { setCandidate(null); setMessage(''); }} />
    </>}
    {!!message && <Message text={message} />}
  </View>;
}
