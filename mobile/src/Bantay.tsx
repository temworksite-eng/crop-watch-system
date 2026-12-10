import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import type { Role } from './contracts';
import { useCopy } from './copy';
import { Text } from './Typography';
import { ActionGrid, Button, Message, colors, s } from './ui';

export type BantayDestination = 'newReport' | 'reports' | 'resources' | 'conversations' | 'replies' | 'newReports' | 'unassigned' | 'locations';
type Guide = { welcome: string; replies: { label: string; text: string; links: { label: string; target: BantayDestination }[] }[] };
type Props = { role: Role; navigate: (target: BantayDestination) => void } | {
  role?: undefined; signIn: () => void; register: () => void;
};

const mascot = require('../assets/bantay-head.webp');
const messenger = 'https://m.me/DACaragaRegion';
const guides: Record<Role, Guide> = {
  farmer: {
    welcome: 'Hi, I’m Bantay. How can I help with your crop reports?',
    replies: [
      { label: 'Report a crop problem', text: 'Get your farm location, observation date, and a description ready. Add clear photos if you have them.',
        links: [{ label: 'Start a report', target: 'newReport' }] },
      { label: 'Check my report', text: 'Open My reports to see the current status and requests from the agriculture office.',
        links: [{ label: 'My reports', target: 'reports' }] },
      { label: 'Get help', text: 'Browse crop guides or send the agriculture office a message in CropWatch.',
        links: [{ label: 'Browse crop resources', target: 'resources' }, { label: 'Conversations', target: 'conversations' }] },
    ],
  },
  technician: {
    welcome: 'Hi, I’m Bantay. What would you like to check in your assignments?',
    replies: [
      { label: 'Review my assignments', text: 'Open an assignment or check the cases that need attention.',
        links: [{ label: 'Assignments', target: 'reports' }] },
      { label: 'See farmer replies', text: 'Open your inbox or a conversation for replies from farmers.',
        links: [{ label: 'Open inbox', target: 'replies' }, { label: 'Conversations', target: 'conversations' }] },
      { label: 'What’s my next action?', text: 'Choose an assigned case to see the actions available at its current stage.',
        links: [{ label: 'Assignments', target: 'reports' }] },
    ],
  },
  administrator: {
    welcome: 'Hi, I’m Bantay. What needs your attention today?',
    replies: [
      { label: 'Review new reports', text: 'Open submitted reports to review and triage them.',
        links: [{ label: 'Open new reports', target: 'newReports' }] },
      { label: 'Unassigned cases', text: 'Review reports that still need a technician.',
        links: [{ label: 'Open unassigned cases', target: 'unassigned' }] },
      { label: 'Check locations for verification', text: 'Review reports that need a match to the barangay directory.',
        links: [{ label: 'Open location review', target: 'locations' }] },
    ],
  },
};

export function Bantay(props: Props) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [answer, setAnswer] = useState<Guide['replies'][number]>();
  const [error, setError] = useState('');
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let present = true;
    const reduce = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    const foregroundChange = AppState.addEventListener('change', state => setForeground(state === 'active'));
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (present) setReduced(value); }).catch(() => undefined);
    return () => { present = false; reduce.remove(); foregroundChange.remove(); };
  }, []);
  useEffect(() => {
    if (open || reduced || !foreground) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true, isInteraction: false }),
      Animated.delay(800),
    ]));
    loop.start();
    return () => { loop.stop(); pulse.setValue(0); };
  }, [open, reduced, foreground, pulse]);

  function close() { setOpen(false); setError(''); }
  const guide = props.role ? guides[props.role] : undefined;

  return <>
    <View pointerEvents="box-none" style={styles.position}>
      {!open && !reduced && foreground && <Animated.View importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.ring, {
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.8, 0] }),
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.34] }) }],
      }]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={t('Open Bantay')} accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)} style={({ pressed }) => [styles.launcher, { opacity: pressed ? .78 : 1 }]}>
        <Image source={mascot} accessible={false} contentFit="contain" style={styles.avatar} />
      </Pressable>
    </View>
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
      <SafeAreaView style={styles.overlay}>
        <Pressable importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={styles.panel}>
          <View style={styles.header}>
            <Image source={mascot} accessible={false} contentFit="contain" style={styles.avatar} />
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={styles.title}>Bantay</Text>
              <Text style={{ color: colors.sage }}>{t('CropWatch guide')}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close Bantay')} onPress={close} style={styles.close}>
              <Text style={{ fontSize: 24, color: colors.white }}>×</Text>
            </Pressable>
          </View>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.answer}><Text style={s.text}>{t(guide?.welcome || 'Sign in or create a CropWatch account to use Bantay.')}</Text></View>
            {props.role ? <>
              {answer && <>
                <View style={styles.selection}><Text style={{ color: colors.white, fontWeight: '700' }}>{t(answer.label)}</Text></View>
                <View accessibilityLiveRegion="polite" style={styles.answer}>
                  <Text style={s.text}>{t(answer.text)}</Text>
                  {answer.links.map(link => <Button key={link.target} label={link.label} tone="secondary" onPress={() => { close(); props.navigate(link.target); }} />)}
                </View>
              </>}
              <View accessibilityLabel={t('Quick replies')} style={s.row}>
                {guide?.replies.map(reply => <Button key={reply.label} label={reply.label} tone="secondary"
                  selected={answer?.label === reply.label} onPress={() => setAnswer(reply)} />)}
              </View>
              <Message text={error} error />
              <Button label="Message the agriculture office on Messenger" tone="quiet" onPress={() => {
                void Linking.openURL(messenger).then(close).catch(() => setError('CropWatch could not open Messenger.'));
              }} />
            </> : <ActionGrid>
              <Button label="Sign in" onPress={() => { close(); props.signIn(); }} />
              <Button label="Create an account" tone="secondary" onPress={() => { close(); props.register(); }} />
            </ActionGrid>}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  position: { position: 'absolute', right: 16, bottom: 12, zIndex: 8, width: 58, height: 58 },
  launcher: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29,
    backgroundColor: colors.forest, borderColor: '#48765c', borderWidth: 1, elevation: 4 },
  ring: { ...StyleSheet.absoluteFill, borderColor: colors.leaf, borderWidth: 2, borderRadius: 29 },
  avatar: { width: 44, height: 44 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', padding: 14, backgroundColor: 'rgba(15,34,23,0.35)' },
  panel: { width: '100%', maxWidth: 440, maxHeight: '92%', borderRadius: 22, overflow: 'hidden', borderColor: colors.line,
    borderWidth: 1, backgroundColor: colors.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, backgroundColor: colors.forest },
  title: { fontSize: 18, fontWeight: '800', color: colors.white },
  close: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: '#75a486', alignItems: 'center', justifyContent: 'center' },
  content: { padding: 12, gap: 10 },
  answer: { alignSelf: 'flex-start', backgroundColor: colors.sage, borderRadius: 13, padding: 11, gap: 7 },
  selection: { alignSelf: 'flex-end', backgroundColor: colors.pine, borderRadius: 13, padding: 9 },
});
