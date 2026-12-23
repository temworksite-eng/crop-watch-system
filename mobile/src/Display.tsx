import { Text } from './Typography';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, AppState, StyleSheet, Switch, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { origin } from './api';
import { readSecret, writeSecret } from './device';
import { fieldDevice } from './FieldDevice';
import { Motion } from './Interactions';
import { s } from './ui';
import { useCopy } from './copy';

const key = 'cropwatch.display.v1';
let prefs = { motion: true, sound: false };
const subscribers = new Set<() => void>();
const subscribe = (listener: () => void) => { subscribers.add(listener); return () => { subscribers.delete(listener); }; };
let revision = 0;
void readSecret(key).then(value => {
  if (!value || revision) return;
  const data = JSON.parse(value);
  prefs = { motion: data.motion !== false, sound: data.sound === true };
  subscribers.forEach(fn => fn());
}).catch(() => {});
let writing = Promise.resolve();
function change(option: keyof typeof prefs, enabled: boolean) {
  revision++;
  prefs = { ...prefs, [option]: enabled };
  const serialized = JSON.stringify(prefs);
  writing = writing.then(() => writeSecret(key, serialized)).catch(() => {});
  subscribers.forEach(fn => fn());
}
export function navigationSound(pan:number) { if (prefs.sound) fieldDevice?.tapSound(pan); }
export function InterfaceMotion({ children }: { children: React.ReactNode }) {
  const { motion } = useSyncExternalStore(subscribe, () => prefs);
  const [reduced,setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { active = false; sub.remove(); };
  }, []);
  return <Motion.Provider value={motion && !reduced}>{children}</Motion.Provider>;
}

export function TabMotion({selected,children}:{selected:boolean;children:React.ReactNode}) {
  const state=useSyncExternalStore(subscribe,()=>prefs);
  const scale=useRef(new Animated.Value(1)).current;
  useEffect(()=>{
    let live=true;
    scale.setValue(1);
    async function move(){
      if(!selected || !state.motion || await AccessibilityInfo.isReduceMotionEnabled() || !live || fieldDevice?.powerSaver()!==false) return;
      scale.setValue(.91); Animated.spring(scale,{toValue:1,speed:20,bounciness:5,useNativeDriver:true}).start();
    }
    void move().catch(()=>{});return ()=>{live=false;scale.stopAnimation();};
  },[selected,state.motion,scale]);
  return <Animated.View style={{transform:[{scale}]}}>{children}</Animated.View>;
}
export function DisplayOptions() {
  const state = useSyncExternalStore(subscribe, () => prefs);
  const t = useCopy();
  return <>{([['motion','Field animation'],['sound','Navigation sounds']] as const).map(([name,label]) =>
    <View key={name} style={s.row}>
      <Switch accessibilityLabel={t(label)} value={state[name]} onValueChange={enabled => change(name, enabled)} />
      <Text style={[s.text,{flex:1}]}>{t(label)}</Text>
    </View>)}</>;
}
export function FieldPhoto() {
  return <Image accessible={false} pointerEvents="none" source={require('../assets/field.webp')}
    contentFit="cover" style={StyleSheet.absoluteFill} />;
}
function FieldVideo() {
  const [ready,setReady] = useState(false);
  const player = useVideoPlayer(origin + '/assets/mindanao-field.mp4', instance => {
    instance.muted = true; instance.loop = true; instance.play();
  });
  return <VideoView player={player} style={[StyleSheet.absoluteFill,{opacity:ready ? 1 : 0}]} contentFit="cover"
    surfaceType="textureView" nativeControls={false} accessible={false} onFirstFrameRender={() => setReady(true)} />;
}
export function FieldHero({ online }: { online: boolean }) {
  const state = useSyncExternalStore(subscribe, () => prefs);
  const [reduced,setReduced] = useState(true);
  const [active,setActive] = useState(AppState.currentState==='active');
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(x => { if(live) setReduced(x); }).catch(() => {});
    const changed = AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced);
    const check = () => setActive(AppState.currentState === 'active' && fieldDevice?.powerSaver() !== true);
    check();
    const listener = AppState.addEventListener('change',check);
    const poll = setInterval(check,15000);
    return () => { live = false; clearInterval(poll); changed.remove(); listener.remove(); };
  },[]);
  return <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={StyleSheet.absoluteFill}>
    <FieldPhoto />
    {online && active && !reduced && state.motion && <FieldVideo />}
  </View>;
}
