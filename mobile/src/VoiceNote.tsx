import { Pressable } from './Interactions';
import { Text, TextInput } from './Typography';
import { useContext, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, View } from 'react-native';
import { CopyLanguage, useCopy } from './copy';
import { fieldDevice } from './FieldDevice';
import { Icon } from './Icons';
import { Message, colors, s } from './ui';

export function useDictation(description: string, change: (value: string) => void, limit=2000) {
  const language = useContext(CopyLanguage);
  const latest = useRef(description);
  latest.current = description;
  const mounted = useRef(true), active=useRef(false);
  const [listening, setListening] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState('');
  const showMic = Platform.OS === 'android';
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (active.current) fieldDevice?.cancelDictation(); };
  }, []);

  async function toggle() {
    if (requesting) return;
    if (listening) { fieldDevice?.stopDictation(); return; }
    if (!fieldDevice?.speechAvailable()) {
      setMessage('Enable a speech recognition service or use your keyboard microphone.');
      return;
    }
    setRequesting(true);
    setMessage('');
    try {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if (!mounted.current) return;
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        setMessage('Allow microphone access in device settings or type instead.');
        return;
      }
      setRequesting(false);
      setListening(true);
      active.current=true;
      const words = await fieldDevice.dictate(language + '-PH');
      if (!mounted.current) return;
      if (!words?.trim()) { setMessage('No speech recognized. You can type or try again.'); return; }
      const next = [latest.current.trimEnd(), words.trim()].filter(Boolean).join(' ');
      if (next.length > limit) {
        setMessage(limit!==2000 ? 'Shorten the question and try again.' : 'The dictated words would exceed 2,000 characters. Shorten the text and try again.');
        return;
      }
      change(next);
      setMessage('Review or edit the dictated words before submitting.');
    } catch (error) {
      if (mounted.current) setMessage('Speech recognition was unavailable. Try your keyboard microphone.');
    } finally {
      active.current=false;
      if (mounted.current) { setListening(false); setRequesting(false); }
    }
  }

  return { showMic, requesting, listening, toggle, message: listening ? 'Listening…' : message, clear: () => setMessage('') };
}

export function VoiceQuery({value,change,limit}:{value:string;change:(text:string)=>void;limit:number}) {
  const t=useCopy();
  const {showMic,requesting,listening,toggle,message}=useDictation(value,change,limit);
  if (!showMic) return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{disabled:requesting,selected:listening}}
      disabled={requesting} onPress={()=>void toggle()}
      style={{flexDirection:'row',gap:8,alignItems:'center',minHeight:44,paddingHorizontal:10}}>
      <Icon name={listening?'stop':'mic'} color={listening?colors.danger:colors.pine} />
      <Text style={s.label}>{t(listening?'Stop dictation':limit===100?'Dictate search':'Dictate question')}</Text>
    </Pressable>
    {!!message && <Message text={message} />}
  </View>;
}

export function VoiceNote({ description, change }: { description: string; change: (value: string) => void }) {
  const t = useCopy();
  const { showMic, requesting, listening, toggle, message } = useDictation(description, change);
  return <View style={s.field}>
    <Text style={s.label}>{t('What did you observe?')}</Text>
    <View>
      <TextInput style={[s.input, { minHeight: 130, textAlignVertical: 'top', paddingBottom: showMic ? 52 : 12 }]}
        accessibilityLabel={t('What did you observe?')} multiline maxLength={2000}
        placeholder={t('Describe what you noticed in your crops or farm.')} placeholderTextColor={colors.muted}
        value={description} onChangeText={change} />
      {showMic && <Pressable accessibilityRole="button" accessibilityLabel={t(listening ? 'Stop dictation' : 'Dictate observation')}
        accessibilityState={{ disabled: requesting, selected: listening }} disabled={requesting} onPress={() => void toggle()}
        style={{ position:'absolute', right:5, bottom:5, width:44, height:44, borderRadius:22,
          borderWidth:1, borderColor:colors.line, backgroundColor:listening ? '#f6e4de' : colors.sage,
          alignItems:'center', justifyContent:'center' }}>
        <Icon name={listening ? 'stop' : 'mic'} color={listening ? colors.danger : colors.pine} />
      </Pressable>}
    </View>
    <Message text={message} />
  </View>;
}
