import { Text, TextInput } from './Typography';
import { Children, createContext, useContext, useEffect, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, type StyleProp, type ViewStyle, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type TextInputProps, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCopy } from './copy';
import { Icon, type IconName } from './Icons';

export const colors = {
  ink: '#14291f', pine: '#235937', dark: '#122c20', muted: '#475d50', canvas: '#edf2e9',
  white: '#fffefa', glass: 'rgba(255, 254, 250, 0.94)', sage: '#e2eddb', line: '#d2dfd1',
  cardShadow: '0 5px 18px rgba(20, 53, 35, 0.07)',
  gold: '#f7e7ba', danger: '#87382f', leaf: '#428151', forest: '#15422d', skeleton: '#dbe6d9',
};
export const roleName = { farmer: 'Farmer', technician: 'Technician', administrator: 'Administrator' };
export const pageWidth = 740;
type Tone = 'primary' | 'secondary' | 'quiet' | 'danger';
export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 14, paddingBottom: 22, gap: 13, width: '100%', maxWidth: pageWidth, alignSelf: 'center' },
  card: { backgroundColor: colors.glass, borderRadius: 21, padding: 15, gap: 12, minWidth: 0,
    borderWidth: 1, borderColor: colors.line, borderCurve: 'continuous', boxShadow: colors.cardShadow },
  skeletonCard: { borderRadius: 18, padding: 14, gap: 9, borderWidth: 1,
    borderColor: colors.line, backgroundColor: colors.glass },
  skeletonLine: { backgroundColor: colors.skeleton, borderRadius: 6, height: 12 },
  heading: { fontSize: 36, fontFamily: 'LeagueGothic', fontWeight: '400', letterSpacing: 0.7, color: colors.ink },
  subhead: { fontSize: 28, fontFamily: 'LeagueGothic', fontWeight: '400', color: colors.ink, letterSpacing: 0.55 },
  text: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  label: { color: colors.ink, fontWeight: '700', fontSize: 14 },
  input: { minHeight: 49, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, fontSize: 16,
    borderColor: '#a6b5a5', borderWidth: 1, backgroundColor: '#fffefa', color: colors.ink },
  field: { gap: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, alignItems: 'center', minWidth: 0 },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  button: { minHeight: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 13 },
  pill: { alignSelf: 'flex-start', borderRadius: 30, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.sage },
  pillText: { fontSize: 12, fontWeight: '800', color: colors.dark },
  alert: { padding: 12, borderRadius: 12, backgroundColor: '#f6e5dc' },
  hero: { backgroundColor: colors.dark, borderRadius: 23, padding: 20, gap: 9 },
});

export function useKeyboardVisible() {
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const open = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const close = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { open.remove(); close.remove(); };
  }, []);
  return keyboard;
}

// Android edge-to-edge windows and each native modal need their own keyboard insets.
export function KeyboardSafeArea({ children, style = s.safe }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const android = Platform.OS === 'android';
  const keyboard = useKeyboardVisible();
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={android ? 'padding' : undefined}>
    <SafeAreaView style={style} edges={android && keyboard ? ['left', 'right', 'top'] : undefined}>
      {children}
    </SafeAreaView>
  </KeyboardAvoidingView>;
}

// Keep the last action scrollable above the floating Bantay button.
export const FloatingControlSpace = createContext(false);

export function Page({ children, scrollEnabled=true, centered=false, scrollRef }: { children: ReactNode; scrollEnabled?:boolean; centered?:boolean; scrollRef?:Ref<ComponentRef<typeof ScrollView>> }) {
  const { width, height } = useWindowDimensions();
  const floating = useContext(FloatingControlSpace);
  return <ScrollView ref={scrollRef} scrollEnabled={scrollEnabled} style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[s.scroll,
    { paddingHorizontal: width < 360 ? 10 : 14 },
    floating && { paddingBottom: 82 },
    centered && {flexGrow:1,justifyContent:height < 600 ? 'flex-start' : 'center',maxWidth:480}]}>{children}</ScrollView>;
}
export function Title({ title, subtitle, literal = false }: { title: string; subtitle?: string; literal?: boolean }) {
  const t = useCopy();
  return <View style={{ gap: 5 }}><Text accessibilityRole="header" style={s.heading}>{literal ? title : t(title)}</Text>
    {subtitle ? <Text style={s.muted}>{literal ? subtitle : t(subtitle)}</Text> : null}</View>;
}
export function Card({ title, children, literal = false, onLayout }: { title?: string; children: ReactNode; literal?: boolean; onLayout?:(event:LayoutChangeEvent)=>void }) {
  const t = useCopy();
  return <View style={s.card} onLayout={onLayout}>{title ? <Text accessibilityRole="header" style={s.subhead}>{literal ? title : t(title)}</Text> : null}{children}</View>;
}
export function Button({ label, onPress, disabled, icon, selected, expanded, tone = 'primary' }: {
  label: string; onPress: () => void; disabled?: boolean; selected?: boolean; expanded?: boolean; tone?: Tone; icon?: IconName;
}) {
  const t = useCopy();
  const filled = ['primary', 'danger'].includes(tone);
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, selected, expanded }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.button, {
      flexDirection: 'row', gap: 9, flexShrink: 1, minWidth: 0, borderCurve: 'continuous', opacity: disabled ? 0.52 : pressed ? 0.76 : 1,
      backgroundColor: tone === 'danger' ? colors.danger : tone === 'primary' ? colors.pine
        : tone === 'secondary' ? colors.sage : 'transparent',
    }]}>
    {icon && <Icon name={icon} size={19} color={filled ? colors.white : colors.pine} />}
    <Text style={{ color: filled ? colors.white : colors.ink, fontWeight: '800', fontSize: 14, textAlign: 'center', flexShrink: 1 }}>{t(label)}</Text>
  </Pressable>;
}
export function Badge({ children, warm }: { children: ReactNode; warm?: boolean }) {
  return <View style={[s.pill, warm ? { backgroundColor: colors.gold } : undefined]}><Text style={s.pillText}>{children}</Text></View>;
}
export function Message({ text, error = false }: { text?: string; error?: boolean }) {
  const t = useCopy();
  return text ? <View style={[s.alert, !error && { backgroundColor: colors.sage }]} accessibilityLiveRegion="polite">
    <Text style={[s.muted, { color: error ? colors.danger : colors.dark }]}>{t(text)}</Text></View> : null;
}
export function Busy({ label = 'Loading…' }: { label?: string }) {
  const t = useCopy();
  return <View style={s.row}><ActivityIndicator color={colors.pine} /><Text style={s.muted}>{t(label)}</Text></View>;
}
export function Skeleton({ label = 'Loading…', variant = 'list' }: {
  label?: string; variant?: 'list' | 'detail' | 'tiles';
}) {
  const t = useCopy();
  const widths = variant === 'tiles' ? ['65%', '55%'] : ['46%', '89%', '70%'];
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={t(label)}
    accessibilityState={{ busy: true }} accessibilityLiveRegion="polite" style={{ gap: 9 }}>
    <Text style={s.muted}>{t(label)}</Text>
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
      style={variant === 'tiles' ? s.row : { gap: 8 }}>
      {Array.from({ length: variant === 'detail' ? 1 : 2 }, (_, index) =>
        <View key={index} style={[s.skeletonCard, variant === 'tiles' && { flex: 1 }]}>
          {widths.map((width, line) => <View key={width} style={[s.skeletonLine,
            { width: width as `${number}%`, height: line === 0 ? 19 : 12 }]} />)}
        </View>)}
    </View>
  </View>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useCopy();
  return <View style={s.field}><Text style={s.label}>{t(label)}</Text>
    <TextInput {...props} accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : t(label)}
      placeholder={props.placeholder && t(props.placeholder)} placeholderTextColor={colors.muted}
      style={[s.input, props.multiline && { minHeight: 104, textAlignVertical: 'top' }]} />
  </View>;
}
/** Short action groups reflow by available width and system text size. */
export function ActionGrid({ children }: { children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState<number>();
  const items = Children.toArray(children);
  const stack = width !== undefined && width < 280 * fontScale;
  const gap = 10;
  if (!items.length) return null;
  return <View onLayout={event => setWidth(event.nativeEvent.layout.width)}
    style={{flexDirection:'row',flexWrap:'wrap',gap,alignItems:'stretch'}}>
    {items.map((child,index)=><View key={index}
      style={{flexBasis:stack?'100%':'46%',flexGrow:1,minWidth:0}}>{child}</View>)}
  </View>;
}

export function AuthField({ label, icon, reveal, onReveal, ...props }: TextInputProps & {
  label:string; icon:IconName; reveal?:boolean; onReveal?:()=>void;
}) {
  const t=useCopy();
  return <View style={s.field}>
    <Text style={s.label}>{t(label)}</Text>
    <View style={[s.input,{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:0}]}>
      <Icon name={icon} size={19} color={colors.muted}/>
      <TextInput {...props} accessibilityLabel={t(label)} placeholder={props.placeholder && t(props.placeholder)} placeholderTextColor={colors.muted}
        style={{flex:1,minWidth:0,paddingVertical:13,fontSize:16,color:colors.ink}}/>
      {onReveal && <Pressable onPress={onReveal} accessibilityRole="button" accessibilityLabel={t(reveal?'Hide password':'Show password')}
        style={{minHeight:46,minWidth:48,justifyContent:'center',alignItems:'center'}}><Text style={s.label}>{t(reveal?'Hide':'Show')}</Text></Pressable>}
    </View>
  </View>;
}

export type Option = { value: string; label: string };
export function Select({ label, value, options, onChange, search = false, disabled = false, translateOptions = true }: {
  label: string; value?: string; options: Option[]; onChange: (value: string) => void; search?: boolean; disabled?: boolean; translateOptions?: boolean;
}) {
  const t = useCopy();
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const labelFor = translateOptions ? t : (label: string) => label;
  const current = options.find(item => item.value === value);
  const shown = options.filter(item => labelFor(item.label).toLowerCase().includes(query.toLowerCase()));
  return <View style={s.field}>
    <Text style={s.label}>{t(label)}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={t(label) + ', ' + (current ? labelFor(current.label) : t('Choose an option'))}
      accessibilityState={{ expanded: visible, disabled }} disabled={disabled}
      onPress={() => { setQuery(''); setVisible(true); }} style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 8, opacity: disabled ? 0.55 : 1 }]}>
      <Text style={[s.text, { flex: 1 }]}>{(current ? labelFor(current.label) : t('Choose an option'))}</Text><Text style={s.label}>⌄</Text>
    </Pressable>
    <Modal visible={visible} onRequestClose={() => setVisible(false)} animationType="slide" presentationStyle="pageSheet">
      <KeyboardSafeArea>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 20 }}>
          <View style={{ paddingVertical: 18, gap: 9 }}>
            <Title title={label} />
            {search && <Field label="Search options" value={query} onChangeText={setQuery} />}
            <Button label="Back" tone="secondary" onPress={() => setVisible(false)} />
          </View>
          {shown.map(item => <Pressable key={item.value} accessibilityRole="button"
            accessibilityState={{ selected: value === item.value }} onPress={() => { onChange(item.value); setVisible(false); }}
            style={{ paddingVertical: 13, paddingHorizontal: 12, marginVertical: 2, minHeight: 48,
              borderRadius: 10, backgroundColor: value === item.value ? colors.sage : 'transparent',
              borderColor: value === item.value ? '#90aa8a' : colors.line, borderWidth: 1 }}>
            <Text style={s.text}>{labelFor(item.label)}</Text>
          </Pressable>)}
          {!shown.length && <Text style={s.muted}>{t("No matching options.")}</Text>}
        </ScrollView>
      </KeyboardSafeArea>
    </Modal>
  </View>;
}
export function errorText(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Please try again.';
  const fields = (error as Error & { fields?: Record<string, string> }).fields;
  return [...new Set([error.message, ...Object.values(fields ?? {})])].join('\n');
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[], keepWhileLoading = false) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [sequence, setSequence] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setState({ error: 'Loading took too long. Check your connection and try again.', loading: false });
    }, 18_000);
    setState(previous => ({ loading: true, data: keepWhileLoading ? previous.data : undefined }));
    Promise.resolve().then(() => load(controller.signal))
      .then(data => { if (!controller.signal.aborted) setState({ data, loading: false }); })
      .catch(error => {
        if (!controller.signal.aborted) setState({ error: errorText(error), loading: false });
      }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  // The caller supplies the request's identity and filter dependencies.
  }, [...deps, sequence]);
  return { ...state, refresh: () => setSequence(value => value + 1) };
}

export function StatusPill({ status }: { status: string }) {
  const t = useCopy();
  const waiting = ['Submitted', 'Under Review', 'Needs More Information'].includes(status);
  return <Badge warm={waiting}>{t(status)}</Badge>;
}
