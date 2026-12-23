import { Pressable } from './Interactions';
import { guideAnswerParts } from '../../public/assets/guide-search.js';
import { VoiceQuery } from './VoiceNote';
import { Fragment, type ComponentRef, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, AppState, LayoutAnimation, Linking, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { api, origin } from './api';
import { Files } from './Files';
import { eraseFile } from './device';
import { uploadFile } from './sync';
import type { LocalFile, Role } from './contracts';
import { CopyLanguage, useCopy } from './copy';
import { Text, TextInput } from './Typography';
import { SendButton, ActionGrid, Button, KeyboardSafeArea, useKeyboardVisible, Message, colors, errorText, s } from './ui';

export type BantayDestination = 'profile' | 'newReport' | 'reports' | 'resources' | 'conversations' | 'replies' | 'newReports' | 'unassigned' | 'locations';
type Guide = { welcome: string; replies: { label: string; text: string; links: { label: string; target: BantayDestination }[] }[] };
type Draft = { ready: boolean; submission_key: string; media: string[] };
type Turn = { question: string; reply: Reply; at?: string };
type SavedChat = { revision: string | null; turns: Turn[] };
type Reply = { saved?: boolean; title?: string; message: string; links: { href: string; label: string }[]; draft?: Draft };
type Props = { role: Role; owner: string; thread?: string; caseId?: string; inConversation?: boolean; inline?: boolean; openCase: (id: string) => void; navigate: (target: BantayDestination, guide?:string) => void } | {
  role?: undefined; signIn: () => void; register: () => void;
};

const mascot = require('../assets/bantay-head.webp');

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

function useMotionSettings() {
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    let present = true;
    const reduce = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    const foregroundChange = AppState.addEventListener('change', state => setForeground(state === 'active'));
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (present) setReduced(value); }).catch(() => undefined);
    return () => { present = false; reduce.remove(); foregroundChange.remove(); };
  }, []);
  return { reduced, foreground };
}

export function BantayButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  const t = useCopy();
  const { reduced, foreground } = useMotionSettings();
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (open || reduced || !foreground) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true, isInteraction: false }),
      Animated.delay(800),
    ]));
    loop.start();
    return () => { loop.stop(); pulse.setValue(0); };
  }, [open, reduced, foreground, pulse]);

  return (
    <View pointerEvents="box-none" style={styles.slot}>
      {!open && !reduced && foreground && <Animated.View importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.ring, {
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.8, 0] }),
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.34] }) }],
      }]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={t('Open Bantay')} accessibilityState={{ expanded: open }}
        onPress={onPress} style={({ pressed }) => [styles.launcher, { opacity: pressed ? .78 : 1 }]}>
        <Image source={mascot} accessible={false} contentFit="contain" style={styles.avatar} />
      </Pressable>
    </View>
  );
}

function GuideMessage({ parts }: { parts: NonNullable<ReturnType<typeof guideAnswerParts>> }) {
  return <>
    <Text selectable style={s.text}>{parts.next}</Text>
    <View style={styles.passage}>
      <Text style={s.label}>{parts.heading}</Text>
      <Text selectable style={s.text}>{parts.passage}</Text>
    </View>
  </>;
}

export function Bantay(props: Props & { open: boolean; onClose: () => void }) {
  const t = useCopy();
  const language = useContext(CopyLanguage);
  const { open, onClose } = props;
  const [expanded, setExpanded] = useState(false);
  const { height, width, fontScale } = useWindowDimensions();
  const keyboard = useKeyboardVisible();
  const compact = keyboard || height / fontScale < 460;
  const { reduced, foreground } = useMotionSettings();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const inline = Boolean(props.role && props.inline);
  const [revision,setRevision] = useState<string | null>(null);
  const [checking,setChecking] = useState(false);
  const [historyError,setHistoryError] = useState('');
  const [reload,setReload] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [media, setMedia] = useState<LocalFile[]>([]);
  const [attach, setAttach] = useState(false);
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
  const [error, setError] = useState('');
  const files = useRef<LocalFile[]>([]);
  const uploads = useRef(new Map<string, string>());
  const active = useRef<AbortController | null>(null);
  const owner = props.role && props.owner;
  const thread = props.role && props.thread;
  const caseId = props.role && props.caseId;
  useEffect(() => () => {
    active.current?.abort();
    if (owner) for (const file of files.current) eraseFile(owner, file);
  }, [owner]);
  const visible = open || inline;
  useEffect(() => {
    if (!visible && !busy && !draft) {
      setTurns([]);
      setQuestion('');
      setRevision(null);
    }
  }, [visible,busy,draft]);
  useEffect(() => {
    if (!visible || !owner || !foreground) return;
    const controller = new AbortController();
    setChecking(true);
    setHistoryError('');
    api<SavedChat>(owner,'/bantay/history',{signal:controller.signal}).then(result => {
      if (controller.signal.aborted) return;
      setRevision(result.revision);
      setTurns(old => [...result.turns, ...old.filter(turn => !turn.at)]);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setHistoryError('Could not load saved chats.');
        setRevision(null);
        setTurns(old => old.filter(turn => !turn.at));
      }
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [owner,visible,foreground,reload]);

  async function changeSaving(enabled:boolean) {
    if (!owner || busy || checking) return;
    setChecking(true);
    setHistoryError('');
    try {
      const result = await api<SavedChat>(owner,'/bantay/history',{method:'PUT',body:{enabled,revision}});
      setRevision(result.revision);
      setTurns(old => [...result.turns, ...old.filter(turn => !turn.at)]);
    } catch (problem) { setHistoryError(errorText(problem)); }
    finally { setChecking(false); }
  }
  function toggleSaving() {
    if (!revision) { void changeSaving(true); return; }
    Alert.alert(t('Turn off saving?'), t('This deletes your saved Bantay history for this role on all devices.'), [
      {text:t('Cancel'),style:'cancel'},
      {text:t('Delete history'),style:'destructive',onPress:() => void changeSaving(false)},
    ]);
  }

  function clearFiles() {
    if (owner) for (const file of files.current) eraseFile(owner, file);
    files.current = [];
    uploads.current.clear();
    setMedia([]);
    setAttach(false);
  }
  async function send(value: string, confirm = false) {
    const text = value.trim();
    if (!owner || !text || checking || active.current || picking || (confirm && !draft?.ready)) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setError('');
    try {
      const history = turns.filter(item => ['AI guidance', 'CropWatch guide'].includes(item.reply.title || '') && item.reply.message.length <= 1000)
        .slice(-2).map(item => ({question:item.question, answer:item.reply.message, title:item.reply.title}));
      if (confirm && draft) {
        for (const file of media) {
          if (!uploads.current.has(file.id)) uploads.current.set(file.id,
            await uploadFile(owner, draft.submission_key, file, undefined, undefined, signal));
        }
      }
      const body = confirm && draft
        ? { confirm:true, draft:{...draft, media:media.map(file => uploads.current.get(file.id))} }
        : { question:text, history, draft, thread, caseId, language, saveRevision:revision };
      const reply = await api<Reply>(owner, confirm ? '/bantay/confirm' : '/bantay/chat', {method:'POST', body, signal});
      if (signal.aborted) return;
      if (!reply.draft) clearFiles();
      setDraft(reply.draft);
      if (reply.saved === false) setHistoryError('This reply was not saved. Refresh history to check your settings.');
      setTurns(old => [...old.slice(-99), { question:text, reply, at:reply.saved ? new Date().toISOString() : undefined }]);
      setQuestion('');
    } catch (e) {
      if (!signal.aborted) setError(errorText(e));
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  function follow(href: string) {
    if (!props.role) return;
    const target = guide?.replies.flatMap(reply => reply.links).find(link => href === 'action:' + link.target)?.target;
    if (target) { close(); props.navigate(target); return; }
    const incident = href.match(/^\/incidents\/([0-9a-f-]{36})(?:#case-actions)?$/i);
    if (incident) { close(); props.openCase(incident[1]); return; }
    if (href === '/profile') { close(); props.navigate('profile'); return; }
    const source=href.match(/^\/knowledge\?source=([0-9a-f-]{36})$/i);
    if (source) { close(); props.navigate('resources',source[1]); return; }
    const article = href.match(/^\/knowledge(?:\/([a-z0-9-]+))?$/);
    if (article) { close(); props.navigate('resources',article[1]); return; }
    const destination = href.startsWith('/conversations') ? 'conversations'
      : href.startsWith('/farmer/report#') ? 'newReport' : href.endsWith('/reports') ? 'reports' : undefined;
    if (destination) { close(); props.navigate(destination); return; }
    const url = new URL(href,origin);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      void Linking.openURL(url.href).catch(() => setError('Could not open this link.'));
    }
  }
  function close() { onClose(); setError(''); }
  function resize() {
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(value => !value);
  }
  const guide = props.role ? guides[props.role] : undefined;

  // Anchor a new cited reply at its question. Scrolling to the last link hides
  // the next step on small screens, especially as the keyboard closes.
  const lastReply = turns.at(-1)?.reply;
  const showGuide = !busy && !error && lastReply && guideAnswerParts(lastReply.title, lastReply.message);
  const content = <>
          <View style={[styles.header, compact && { paddingVertical: 3 }, inline && {backgroundColor:colors.white,borderBottomWidth:1,borderColor:colors.line}]}>
            <Image source={mascot} accessible={false} contentFit="contain" style={styles.avatar} />
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title,inline && {color:colors.dark}]}>Bantay</Text>
              {!compact && <Text style={{ color: inline ? colors.forest : colors.sage }}>{t(inline ? 'AI assistant · Private chat' : 'AI assistant · CropWatch')}</Text>}
            </View>
            {guide && !inline && <Pressable accessibilityRole="button" accessibilityLabel={t(expanded ? 'Restore Bantay size' : 'Expand Bantay')}
              accessibilityState={{ expanded }} onPress={resize} style={styles.close}>
              <View style={[styles.sizeGlyph, expanded && { width: 13, height: 10 }]} />
            </Pressable>}
            {!inline && <Pressable accessibilityRole="button" accessibilityLabel={t('Close Bantay')} onPress={close} style={styles.close}>
              <Text style={{ fontSize: 24, color: colors.white }}>×</Text>
            </Pressable>}
          </View>
          {props.role && !keyboard && <View style={{paddingHorizontal:12,borderBottomWidth:1,borderColor:colors.line}}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{checked:!!revision,disabled:busy || checking}}
              onPress={toggleSaving} disabled={busy || checking} style={{flexDirection:'row',gap:9,alignItems:'center',minHeight:44}}>
              <View style={{borderRadius:5,borderWidth:1,borderColor:colors.forest,width:20,height:20,alignItems:'center',
                justifyContent:'center',backgroundColor:revision ? colors.forest : colors.white}}>
                {revision && <Text style={{color:colors.white}}>✓</Text>}
              </View>
              <Text style={[s.muted,{flex:1}]}>{t('Save my last 100 Bantay exchanges')}</Text>
            </Pressable>
            {!!historyError && <View style={s.row}><Text style={[s.muted,{flex:1}]}>{t(historyError)}</Text>
              <Button label="Retry" tone="quiet" disabled={busy || checking} onPress={() => setReload(n => n+1)} /></View>}
          </View>}
          <ScrollView ref={log} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" onContentSizeChange={() => {
            if (!attach && !showGuide) log.current?.scrollToEnd({animated:!reduced});
          }} bounces={false} style={props.role ? styles.log : null} contentContainerStyle={styles.content}>
            {props.role && <Text style={[s.muted,{textAlign:'center',fontSize:12}]}>{t('Saving covers new messages. Drafts, case details and shared conversations are excluded.')}</Text>}
            <View style={styles.answer}><Text style={s.text}>{t(guide?.welcome || 'Sign in or create a CropWatch account to use Bantay.')}</Text></View>
            {props.role ? <>
              {turns.map(({question,reply}, i) => {
                const passage = guideAnswerParts(reply.title, reply.message);
                return <Fragment key={i}>
                  <View style={styles.selection}><Text style={{ color: colors.white, fontWeight: '700' }}>{question}</Text></View>
                  <View accessibilityLiveRegion="polite" style={[styles.answer,{maxWidth:'94%'}]}
                    onLayout={showGuide && reply === lastReply ? e => {
                      log.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 6), animated: !reduced });
                    } : undefined}>
                    <Text style={s.label}>{reply.title?.startsWith('Recent conversation · ') ? t('Recent conversation · {subject}', { subject:reply.title.slice('Recent conversation · '.length) }) : t(reply.title || 'Bantay')}</Text>
                    {passage ? <GuideMessage parts={passage} /> : <Text selectable style={s.text}>{reply.draft?.ready && i===turns.length-1 && draft
                      ? reply.message.replace(/\n\d+ attachment\(s\)\./,'\n'+t('{count} attachments', { count:media.length })) : t(reply.message)}</Text>}
                    {reply.links.map(link => <Button key={link.href} label={link.label} tone="secondary" onPress={() => follow(link.href)} />)}
                  </View>
                </Fragment>;
              })}
              {draft && attach && <Files owner={props.owner} files={media} disabled={busy} onBusyChange={setPicking}
                change={async items => { files.current=items; setMedia(items); }} />}
              {busy && <Text accessibilityLiveRegion="polite" style={s.muted}>{t("Working…")}</Text>}
            </> : <ActionGrid>
              <Button label="Sign in" onPress={() => { close(); props.signIn(); }} />
              <Button label="Create an account" tone="secondary" onPress={() => { close(); props.register(); }} />
            </ActionGrid>}
            {props.role && !keyboard && (draft ? <View style={[styles.quickRow, width / fontScale < 280 && {flexDirection: 'column'}]}>
              <Button label={attach ? 'Hide files' : t('Files ({count})', { count: media.length })} tone="secondary" disabled={busy || picking}
                onPress={() => { setAttach(!attach); requestAnimationFrame(() => log.current?.scrollToEnd()); }} />
              <Button label="Cancel" tone="quiet" disabled={busy || picking} onPress={() => void send('cancel')} />
              {draft.ready && <Button label="Submit" disabled={busy || picking || !!question.trim()} onPress={() =>
                Alert.alert(t('Submit the reviewed report?'), t('Send this report with {count} attachments to the agriculture office?', { count:media.length }), [
                  { text:t('Back'), style:'cancel' }, { text:t('Submit'), onPress:() => void send('Confirm submission',true) },
                ])} />}
            </View> : !props.inConversation && <View accessibilityLabel={t('Quick replies')} style={[styles.quickRow, width / fontScale < 280 && {flexDirection: 'column'}]}>
              {guide?.replies.map(reply => <Pressable key={reply.label} accessibilityRole="button" disabled={busy}
                onPress={() => setTurns(old => [...old.slice(-99),{ question:t(reply.label),
                  reply:{title:'CropWatch guide',message:reply.text,links:reply.links.map(link => ({href:'action:'+link.target,label:link.label}))} }])}
                style={({ pressed }) => [styles.quickReply, pressed && styles.quickActive]}>
                <Text style={styles.quickLabel}>{t(reply.label)}</Text>
              </Pressable>)}
            </View>)}
          </ScrollView>
          {props.role && <View style={styles.controls}>
            <Message text={error} error />
            {(inline || open) && !busy && !picking && <View style={keyboard ? {display:'none'} : undefined}>
              <VoiceQuery value={question} change={setQuestion} limit={500} />
            </View>}
            <View style={[s.row,{paddingVertical:5}]}>
              <TextInput accessibilityLabel={t("Ask Bantay")} placeholderTextColor={colors.muted} placeholder={t("Ask Bantay…")} style={[s.text,{flex:1,backgroundColor:colors.canvas,
                borderRadius:19, minHeight:46,maxHeight:90,padding:10}]} multiline maxLength={500} editable={!busy}
                value={question} onChangeText={setQuestion} />
              <SendButton label="Send" disabled={checking || busy || picking || !question.trim()} onPress={() => void send(question)} />
            </View>
          </View>}
  </>;
  if (inline) return <View style={{flex:1,backgroundColor:colors.white}}>{content}</View>;
  return <Modal visible={open} transparent statusBarTranslucent navigationBarTranslucent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
      <KeyboardSafeArea style={styles.overlay}>
        <Pressable importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[styles.panel, expanded && styles.expanded, props.role ? { height: height * (expanded ? .9 : .78) } : null, compact && { maxHeight: '100%', height: '100%' }]}>
          {content}
        </View>
      </KeyboardSafeArea>
  </Modal>;
}

const styles = StyleSheet.create({
  slot: { width: 58, height: 58, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  launcher: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29,
    backgroundColor: colors.forest, borderColor: '#48765c', borderWidth: 1, elevation: 4 },
  ring: { ...StyleSheet.absoluteFill, borderColor: colors.leaf, borderWidth: 2, borderRadius: 29 },
  avatar: { width: 44, height: 44 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', padding: 14, backgroundColor: 'rgba(15,34,23,0.35)' },
  panel: { width: '100%', maxWidth: 500, maxHeight: '92%', borderRadius: 22, overflow: 'hidden', borderColor: colors.line,
    borderWidth: 1, backgroundColor: colors.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, backgroundColor: colors.forest },
  title: { fontSize: 18, fontWeight: '800', color: colors.white },
  close: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: '#75a486', alignItems: 'center', justifyContent: 'center' },
  expanded: { maxWidth: 700 },
  sizeGlyph: { width: 17, height: 13, borderWidth: 1.5, borderColor: colors.white, borderRadius: 2 },
  log: { flex: 1 },
  content: { padding: 12, gap: 10 },
  controls: { paddingHorizontal: 9, paddingTop: 6, borderTopWidth: 1, borderColor: colors.line },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  quickReply: { flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1, backgroundColor:colors.sage, borderColor: colors.line, borderRadius: 24 },
  quickActive: { backgroundColor: colors.sage },
  quickLabel: { color: colors.forest, textAlign: 'center', fontSize: 12, fontWeight: '700' },
  passage: { padding: 10, gap: 4, borderLeftWidth: 3, borderColor: colors.forest, backgroundColor: colors.white, borderRadius: 9 },
  answer: { alignSelf: 'flex-start', backgroundColor: colors.sage, borderRadius: 13, padding: 11, gap: 7 },
  selection: { alignSelf: 'flex-end', backgroundColor: colors.pine, borderRadius: 13, padding: 9 },
});
