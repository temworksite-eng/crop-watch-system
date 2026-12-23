import { useDockControl } from './Dock';
import { Chevron, Pressable } from './Interactions';
import { Text, TextInput } from './Typography';
import { RefreshScroll } from './Refresh';
import { Children, useRef, createContext, useContext, useEffect, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, type StyleProp, type ViewStyle, ScrollView, StyleSheet, View, type LayoutChangeEvent, type TextInputProps, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { languageOptions, type Language, useCopy } from './copy';
import { Icon, type IconName } from './Icons';

export const colors = {
  ink: '#102d22', pine: '#14583c', dark: '#0e3022', muted: '#3d574a', canvas: '#edf5eb',
  white: '#fffefa', glass: 'rgba(255, 255, 250, 0.84)', sage: '#dcefe2', line: '#c0d5c9',
  sheen: 'linear-gradient(145deg, rgba(255,255,255,0.64), rgba(255,255,255,0.06) 48%, rgba(200,239,227,0.22))',
  cardShadow: '0 5px 16px rgba(13, 58, 40, 0.09)',
  gold: '#f7e7ba', danger: '#87382f', leaf: '#428151', forest: '#15422d', skeleton: '#dbe6d9',
};
export const roleName = { farmer: 'Farmer', technician: 'Technician', administrator: 'Administrator' };
export const pageWidth = 740;
type Tone = 'primary' | 'secondary' | 'quiet' | 'danger';
export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas,
    backgroundImage: 'linear-gradient(142deg, #c9eadc, #f5f6e6 48%, #d2e8e2)' },
  scroll: { padding: 14, paddingBottom: 22, gap: 13, width: '100%', maxWidth: pageWidth, alignSelf: 'center' },
  card: { backgroundColor: colors.glass, borderRadius: 21, padding: 15, gap: 12, minWidth: 0,
    backgroundImage:colors.sheen, borderWidth: 1, borderColor: '#ffffff', borderBottomColor: colors.line,
    borderCurve: 'continuous', boxShadow: colors.cardShadow },
  skeletonCard: { borderRadius: 18, padding: 14, gap: 9, borderWidth: 1,
    borderColor: colors.line, backgroundColor: colors.glass },
  skeletonLine: { backgroundColor: colors.skeleton, borderRadius: 6, height: 12 },
  heading: { fontSize: 36, fontFamily: 'LeagueGothic', fontWeight: '400', letterSpacing: 0.7, color: colors.ink },
  subhead: { fontSize: 28, fontFamily: 'LeagueGothic', fontWeight: '400', color: colors.ink, letterSpacing: 0.55 },
  text: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  label: { color: colors.ink, fontWeight: '700', fontSize: 14 },
  input: { minHeight: 49, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, fontSize: 16,
    borderColor: '#839e90', borderWidth: 1, backgroundColor: '#fffefa', color: colors.ink },
  field: { gap: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, alignItems: 'center', minWidth: 0 },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  button: { minHeight: 50, borderRadius: 15, justifyContent: 'center', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 13,
    borderWidth:1, borderColor: 'rgba(20,84,58,0.15)', borderTopColor:'rgba(255,255,255,0.55)' },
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

export function Page({ onRefresh, children, scrollEnabled=true, centered=false, scrollRef }: { onRefresh?:()=>unknown; children: ReactNode; scrollEnabled?:boolean; centered?:boolean; scrollRef?:Ref<ComponentRef<typeof ScrollView>> }) {
  const { width, height } = useWindowDimensions();
  const floating = useContext(FloatingControlSpace);
  return <RefreshScroll reload={onRefresh} ref={scrollRef} scrollEnabled={scrollEnabled} style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[s.scroll,
    { paddingHorizontal: width < 360 ? 10 : 14 },
    floating && !centered && { paddingBottom: 82 },
    centered && {flexGrow:1, paddingTop:8, gap:9, justifyContent:height < 600 ? 'flex-start' : 'center',maxWidth:480}]}>{children}</RefreshScroll>;
}
export function Title({ title, subtitle, literal = false }: { title: string; subtitle?: string; literal?: boolean }) {
  const t = useCopy();
  return <View style={{ gap: 5 }}><Text accessibilityRole="header" style={s.heading}>{literal ? title : t(title)}</Text>
    {subtitle ? <Text style={s.muted}>{literal ? subtitle : t(subtitle)}</Text> : null}</View>;
}
export function Card({ title, children, literal = false, onLayout, compact = false }: { title?: string; compact?: boolean; children: ReactNode; literal?: boolean; onLayout?:(event:LayoutChangeEvent)=>void }) {
  const t = useCopy();
  return <View style={[s.card, compact && { gap: 8, paddingVertical: 10 }]} onLayout={onLayout}>{title ? <Text accessibilityRole="header" style={s.subhead}>{literal ? title : t(title)}</Text> : null}{children}</View>;
}
const InGrid = createContext(false);
export function Button({ label, onPress, disabled, icon, selected, expanded, pill, minHeight, onLayout, tone = 'primary' }: {
  label: string; onPress: () => void; disabled?: boolean; selected?: boolean; expanded?: boolean; pill?: boolean; tone?: Tone; icon?: IconName;
  minHeight?: number; onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const t = useCopy();
  const inGrid = useContext(InGrid);
  const filled = ['primary', 'danger'].includes(tone);
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, selected, expanded }} disabled={disabled}
    onPress={onPress} onLayout={onLayout} style={({ pressed }) => [s.button, minHeight != null && { minHeight }, inGrid && {flexGrow:1,minHeight:58,paddingHorizontal:9}, pill && {borderRadius:28}, {
      flexDirection: 'row', gap: 9, flexShrink: 1, minWidth: 0, borderCurve: 'continuous', opacity: disabled ? 0.52 : pressed ? 0.76 : 1,
      backgroundImage: filled ? 'linear-gradient(170deg, rgba(255,255,255,0.13), rgba(0,0,0,0.08))' : colors.sheen,
      backgroundColor: tone === 'danger' ? colors.danger : tone === 'primary' ? colors.pine
        : tone === 'secondary' ? colors.sage : '#eef3e9',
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

export function Field({ label, compact, ...props }: TextInputProps & { label: string; compact?: boolean }) {
  const t = useCopy();
  const dockRef = useDockControl();
  return <View ref={dockRef} style={s.field}><Text style={s.label}>{t(label)}</Text>
    <TextInput {...props} accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : t(label)}
      placeholder={props.placeholder && t(props.placeholder)} placeholderTextColor={colors.muted}
      style={[s.input, compact && {paddingHorizontal: 7, fontVariant:['tabular-nums']}, props.multiline && { minHeight: 104, textAlignVertical: 'top' }]} />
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
    <InGrid.Provider value>
    {items.map((child,index)=><View key={index}
      style={{flexBasis:stack?'100%':'46%',flexGrow:1,minWidth:0}}>{child}</View>)}
    </InGrid.Provider>
  </View>;
}

export function AuthField({ label, icon, reveal, onReveal, ...props }: TextInputProps & {
  label:string; icon:IconName; reveal?:boolean; onReveal?:()=>void;
}) {
  const t=useCopy();
  const dockRef = useDockControl();
  return <View ref={dockRef} style={s.field}>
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

export function LanguageRadios({label,value,disabled,onChange}: {
  label: string; value: Language; disabled?: boolean; onChange: (value: Language) => void;
}) {
  const t = useCopy();
  const {fontScale, width} = useWindowDimensions();
  const dockRef = useDockControl();
  return <View ref={dockRef} style={s.field}>
    <Text style={s.label}>{t(label)}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={t(label)}
      style={{gap:5,flexDirection:width / fontScale < 315 ? 'column' : 'row'}}>
      {languageOptions.map(option => {
        const checked = value === option.value;
        return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label}
          accessibilityState={{checked,disabled:!!disabled}} disabled={disabled}
          onPress={() => { if (!checked) onChange(option.value as Language); }}
          style={{flexGrow:1,minHeight:46,flexDirection:'row',gap:5,paddingHorizontal:4,alignItems:'center',justifyContent:'center',
            borderRadius:12,backgroundColor:checked ? colors.sage : colors.white,
            borderWidth:1,borderColor:checked ? colors.pine : colors.line,opacity:disabled ? 0.75 : 1}}>
          <View style={{width:16,height:16,borderRadius:8,borderWidth:1.5,borderColor:colors.pine,
            justifyContent:'center',alignItems:'center'}}>
            {checked && <View style={{width:8,height:8,borderRadius:4,backgroundColor:colors.pine}} />}
          </View>
          <Text style={[s.label,{fontSize:13,flexShrink:1}]}>{option.label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export function SendButton({label='Send', disabled, onPress}: {label?:string; disabled:boolean; onPress:()=>void}) {
  const t=useCopy();
  return <Pressable accessibilityRole="button" accessibilityLabel={t(label)} disabled={disabled}
    accessibilityState={{disabled}} onPress={onPress} style={{width:48,height:48,borderRadius:24,
      alignItems:'center',justifyContent:'center',backgroundColor:disabled ? '#698573' : colors.pine}}>
    <Icon name="send" size={23} color={colors.white}/>
  </Pressable>;
}

export type Option = { value: string; label: string };
export function Select({ label, value, options, onChange, compact = false, search = false, disabled = false, translateOptions = true }: {
  compact?: boolean;
  label: string; value?: string; options: Option[]; onChange: (value: string) => void; search?: boolean; disabled?: boolean; translateOptions?: boolean;
}) {
  const t = useCopy();
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const labelFor = translateOptions ? t : (label: string) => label;
  const current = options.find(item => item.value === value);
  const shown = options.filter(item => labelFor(item.label).toLowerCase().includes(query.toLowerCase()));
  const dockRef = useDockControl();
  return <View ref={dockRef} style={s.field}>
    <Text style={s.label}>{t(label)}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={t(label) + ', ' + (current ? labelFor(current.label) : t('Choose an option'))}
      accessibilityState={{ expanded: visible, disabled }} disabled={disabled}
      onPress={() => { setQuery(''); setVisible(true); }} style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: compact ? 3 : 8, opacity: disabled ? 0.55 : 1 }, compact && {paddingHorizontal: 8}]}>
      <Text style={[s.text, { flex: 1 }]}>{(current ? labelFor(current.label) : t(compact ? 'Choose' : 'Choose an option'))}</Text><Chevron expanded={visible} />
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
              borderRadius: 10, backgroundColor: value === item.value ? colors.sage : colors.white,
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
  const pulls = useRef<Array<()=>void>>([]);
  useEffect(() => () => { pulls.current.splice(0).forEach(resolve => resolve()); }, []);
  useEffect(() => {
    const waiting = pulls.current.splice(0);
    const finish = () => waiting.splice(0).forEach(resolve => resolve());
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      finish();
      setState({ error: 'Loading took too long. Check your connection and try again.', loading: false });
    }, 18_000);
    setState(previous => ({ loading: true, data: keepWhileLoading || waiting.length ? previous.data : undefined }));
    Promise.resolve().then(() => load(controller.signal))
      .then(data => { if (!controller.signal.aborted) setState({ data, loading: false }); })
      .catch(error => {
        if (!controller.signal.aborted) setState({ error: errorText(error), loading: false });
      }).finally(() => { clearTimeout(timer); finish(); });
    return () => { clearTimeout(timer); controller.abort(); finish(); };
  // The caller supplies the request's identity and filter dependencies.
  }, [...deps, sequence]);
  function pull() {
    return new Promise<void>(resolve => {
      pulls.current.push(resolve);
      setSequence(value => value + 1);
    });
  }
  return { ...state, pull, refresh: () => setSequence(value => value + 1) };
}

export function StatusPill({ status }: { status: string }) {
  const t = useCopy();
  const waiting = ['Submitted', 'Under Review', 'Needs More Information'].includes(status);
  return <Badge warm={waiting}>{t(status)}</Badge>;
}
