import { Text, TextInput } from './Typography';
import { useContext, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Pressable, View } from 'react-native';
import { CopyLanguage, useCopy } from './copy';
import { fieldDevice } from './FieldDevice';
import { Icon } from './Icons';
import { Message, Select, colors, s } from './ui';

export function VoiceNote({ description, change }: { description: string; change: (value: string) => void }) {
  const t = useCopy();
  const language = useContext(CopyLanguage);
  const [speechLanguage, setSpeechLanguage] = useState(language + '-PH');
  const latest = useRef(description);
  latest.current = description;
  const mounted = useRef(true);
  const [listening, setListening] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState('');
  const available = fieldDevice?.speechAvailable();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; fieldDevice?.cancelDictation(); };
  }, []);

  async function toggle() {
    if (!fieldDevice || requesting) return;
    if (listening) { fieldDevice.stopDictation(); return; }
    setRequesting(true);
    setMessage('');
    try {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if (!mounted.current) return;
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        setMessage('Allow microphone access in device settings or type your observation.');
        return;
      }
      setRequesting(false);
      setListening(true);
      const words = await fieldDevice.dictate(speechLanguage);
      if (!mounted.current) return;
      if (!words?.trim()) { setMessage('No speech recognized. You can type or try again.'); return; }
      const next = [latest.current.trimEnd(), words.trim()].filter(Boolean).join(' ');
      if (next.length > 2000) {
        setMessage('The dictated words would exceed 2,000 characters. Shorten the observation and try again.');
        return;
      }
      change(next);
      setMessage('Review or edit the dictated words before submitting.');
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error && error.message.includes('selected language')
        ? 'This speech service does not support the selected language. Choose another language or type your observation.'
        : 'Speech recognition was unavailable. You can type or try again.');
    } finally {
      if (mounted.current) { setListening(false); setRequesting(false); }
    }
  }

  return <View style={s.field}>
    <Text style={s.label}>{t('What did you observe?')}</Text>
    <View>
      <TextInput style={[s.input, { minHeight: 130, textAlignVertical: 'top', paddingBottom: available ? 52 : 12 }]}
        accessibilityLabel={t('What did you observe?')} multiline maxLength={2000}
        placeholder={t('Describe what you noticed in your crops or farm.')} placeholderTextColor={colors.muted}
        value={description} onChangeText={change} />
      {available && <Pressable accessibilityRole="button" accessibilityLabel={t(listening ? 'Stop dictation' : 'Dictate observation')}
        accessibilityState={{ disabled: requesting, selected: listening }} disabled={requesting} onPress={() => void toggle()}
        style={{ position:'absolute', right:5, bottom:5, width:44, height:44, borderRadius:22,
          borderWidth:1, borderColor:colors.line, backgroundColor:listening ? '#f6e4de' : colors.sage,
          alignItems:'center', justifyContent:'center' }}>
        <Icon name={listening ? 'stop' : 'mic'} color={listening ? colors.danger : colors.pine} />
      </Pressable>}
    </View>
    {available && <Select label="Speech language" value={speechLanguage} disabled={listening || requesting}
      options={[{value:'en-PH',label:'English'},{value:'fil-PH',label:'Filipino'},{value:'ceb-PH',label:'Cebuano / Bisaya'}]}
      translateOptions={false} onChange={setSpeechLanguage} />}
    <Message text={listening ? 'Listening…' : message} />
  </View>;
}
