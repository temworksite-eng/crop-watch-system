import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { WebView } from 'react-native-webview';
import { cameraDocument, marker } from './fieldlens-camera';
import { photoTips } from '../../public/assets/fieldlens.js';
import { useCopy } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

const hints = {
  ready: 'Ready to take a photo.', opening: 'Opening camera…', searching: 'Fit one marker and the grid in view.',
  multiple: 'Keep only one marker 23 in view.',
  cropped: 'Step back until the entire marker and grid fit.',
  small: 'Move closer to marker 23.',
  tilted: 'Face the camera squarely toward the marker.',
  steady: 'Hold still to align the grid.',
  aligned: 'Marker aligned.', unavailable: 'Guide unavailable. You can still take a photo.',
  review: photoTips.focus, dark: photoTips.dark, glare: photoTips.glare, detail: photoTips.detail,
};
const prefix = 'data:image/jpeg;base64,';

export function GuidedCamera({ close, save, fail, framing }: {
  close: () => void; save: (base64: string,elapsed:number) => void; fail: () => void;
  framing?: {guided:boolean; title:string; hint:string};
}) {
  const mode=framing ? (framing.guided ? 'guided' : 'plain') : 'standard';
  const source=useMemo(()=>mode==='standard' ? cameraDocument : {...cameraDocument,
    html:cameraDocument.html.replace("const framingMode = 'standard';", "const framingMode = '"+mode+"';")},[mode]);
  const started=useRef<number | null>(null), elapsed=useRef(0);
  const [state, setState] = useState<keyof typeof hints>('opening');
  const reviewing = ['review','dark','glare','detail'].includes(state);
  const [showMarker, setShowMarker] = useState(false);
  const camera = useRef<WebView<{}>>(null);
  const done = useRef(false);
  const t = useCopy();
  const { fontScale } = useWindowDimensions();
  function finish(action: () => void) {
    if (done.current) return;
    done.current = true;
    action();
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => { if (next !== 'active') finish(close); });
    return () => sub.remove();
  }, [close]);
  useEffect(() => {
    if (state !== 'opening' || showMarker) return;
    const timer = setTimeout(() => finish(fail), 20000);
    return () => clearTimeout(timer);
  }, [state, showMarker, fail]);
  function receive(value: string) {
    if (done.current) return;
    if (Object.hasOwn(hints, value)) {
      if (started.current===null && (value==='ready'||value==='searching')) started.current=performance.now();
      setState(value as keyof typeof hints);
    } else if (reviewing && value.startsWith(prefix + '/9j/') && value.length < 7_000_000) {
      finish(() => save(value.slice(prefix.length),elapsed.current));
    } else finish(fail);
  }
  return <Modal visible animationType="slide" onRequestClose={() => finish(close)}>
    <SafeAreaView style={s.safe}>
      <View style={{ flex: 1, padding: 12, gap: 10 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.label,{flexShrink:1}]}>{framing?.title || t('FieldLens · AR framing')}</Text>
          <Button label="Close" tone="quiet" onPress={() => finish(close)} />
        </View>
        {showMarker ? <ScrollView contentContainerStyle={{ alignItems: 'center', gap: 12 }}>
          <SvgXml xml={marker} width={190} height={190} />
          <Text style={s.muted}>{t('Show this marker on another screen or print it from the web report.')}</Text>
          <Button label="Back to camera" onPress={() => { setState('opening'); setShowMarker(false); }} />
        </ScrollView> : <>
          <WebView<{}> ref={camera} source={source} style={{ flex: 1, backgroundColor: colors.dark }}
            cacheMode="LOAD_NO_CACHE" originWhitelist={['*']} onShouldStartLoadWithRequest={r => r.url === cameraDocument.baseUrl || r.url === 'about:blank'}
            javaScriptEnabled domStorageEnabled={false} allowFileAccess={false} allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never" geolocationEnabled={false} javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false} mediaPlaybackRequiresUserAction={false} thirdPartyCookiesEnabled={false}
            onError={() => finish(fail)} onRenderProcessGone={() => finish(fail)} onMessage={event => receive(event.nativeEvent.data)} />
          {/* Keep the viewfinder stable when the guidance changes or the image freezes. */}
          <ScrollView style={{ flexGrow: 0, height: 176 * fontScale, maxHeight: '40%' }} contentContainerStyle={{ gap: 7 }}>
            <Text accessibilityLiveRegion="polite" style={s.label}>{t(hints[state])}</Text>
            {reviewing ? <View style={s.row}>
              <Button label="Keep photo" onPress={() => camera.current?.injectJavaScript('window.keepPhoto();true;')} />
              <Button label="Retake" tone="secondary" onPress={() => camera.current?.injectJavaScript('window.retakePhoto();true;')} />
            </View> : <>
              <View style={s.row}>
                <Button label="Take photo" disabled={state === 'opening'} onPress={() => {
                  if (started.current!==null) elapsed.current=performance.now()-started.current;
                  camera.current?.injectJavaScript('window.freezePhoto();true;');
                }} />
                {!framing && <Button label="View marker 23" tone="secondary" onPress={() => setShowMarker(true)} />}
              </View>
              <Text style={s.muted}>{framing?.hint || t('Place marker 23 to the left of the subject at the same depth. The grid guides framing only. You can take a photo without a marker.')}</Text>
            </>}
          </ScrollView>
        </>}
      </View>
    </SafeAreaView>
  </Modal>;
}
