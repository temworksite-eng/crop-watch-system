import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCopy } from './copy';
import { Icon, type IconName } from './Icons';

export const colors = {
  ink: '#17251d', pine: '#185b30', dark: '#123b25', muted: '#4d5b50', canvas: '#f7f7f0',
  white: '#fffefa', sage: '#e5efdf', line: '#d9e2d6', gold: '#f9e8b8', danger: '#8b3730', leaf: '#398450',
};
export const roleName = { farmer: 'Farmer', technician: 'Technician', administrator: 'Administrator' };
type Tone = 'primary' | 'secondary' | 'quiet' | 'danger';
export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 16, paddingBottom: 28, gap: 15, width: '100%', maxWidth: 740, alignSelf: 'center' },
  card: { backgroundColor: colors.white, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.line },
  heading: { fontSize: 29, fontWeight: '800', letterSpacing: -0.8, color: colors.ink },
  subhead: { fontSize: 20, fontWeight: '800', color: colors.ink, letterSpacing: -0.35 },
  text: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  label: { color: colors.ink, fontWeight: '700', fontSize: 14 },
  input: { minHeight: 49, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, fontSize: 16,
    borderColor: '#a6b5a5', borderWidth: 1, backgroundColor: '#fffefa', color: colors.ink },
  field: { gap: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, alignItems: 'center' },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  button: { minHeight: 47, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 13 },
  pill: { alignSelf: 'flex-start', borderRadius: 30, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.sage },
  pillText: { fontSize: 12, fontWeight: '800', color: colors.dark },
  alert: { padding: 12, borderRadius: 12, backgroundColor: '#f6e5dc' },
  hero: { backgroundColor: colors.dark, borderRadius: 23, padding: 20, gap: 9 },
});

export function Page({ children }: { children: ReactNode }) {
  return <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>{children}</ScrollView>;
}
export function Title({ title, subtitle }: { title: string; subtitle?: string }) {
  const t = useCopy();
  return <View style={{ gap: 5 }}><Text accessibilityRole="header" style={s.heading}>{t(title)}</Text>
    {subtitle ? <Text style={s.muted}>{t(subtitle)}</Text> : null}</View>;
}
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const t = useCopy();
  return <View style={s.card}>{title ? <Text accessibilityRole="header" style={s.subhead}>{t(title)}</Text> : null}{children}</View>;
}
export function Button({ label, onPress, disabled, icon, tone = 'primary' }: {
  label: string; onPress: () => void; disabled?: boolean; tone?: Tone; icon?: IconName;
}) {
  const t = useCopy();
  const filled = ['primary', 'danger'].includes(tone);
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.button, {
      flexDirection: 'row', gap: 9, opacity: disabled ? 0.52 : pressed ? 0.76 : 1,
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
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useCopy();
  return <View style={s.field}><Text style={s.label}>{t(label)}</Text>
    <TextInput accessibilityLabel={t(label)} placeholderTextColor={colors.muted} {...props}
      style={[s.input, props.multiline && { minHeight: 104, textAlignVertical: 'top' }]} />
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
      <SafeAreaView style={s.safe}>
        <View style={{ padding: 18, gap: 9 }}>
          <Title title={label} />
          {search && <Field label="Search options" value={query} onChangeText={setQuery} />}
          <Button label="Back" tone="secondary" onPress={() => setVisible(false)} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 20 }}>
          {shown.map(item => <Pressable key={item.value} accessibilityRole="button"
            accessibilityState={{ selected: value === item.value }} onPress={() => { onChange(item.value); setVisible(false); }}
            style={{ paddingVertical: 13, borderBottomColor: colors.line, borderBottomWidth: 1 }}>
            <Text style={s.text}>{labelFor(item.label)}{value === item.value ? ' ✓' : ''}</Text>
          </Pressable>)}
          {!shown.length && <Text style={s.muted}>No matching options.</Text>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </View>;
}
export const dateText = (value: string) => {
  const date = new Date(value);
  return date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
};
export function errorText(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Please try again.';
  const fields = (error as Error & { fields?: Record<string, string> }).fields;
  return [error.message, ...Object.values(fields ?? {})].join(' ');
}

export function useResource<T>(load: () => Promise<T>, deps: unknown[], keepWhileLoading = false) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [sequence, setSequence] = useState(0);
  useEffect(() => {
    let live = true;
    setState(previous => ({ loading: true, data: keepWhileLoading ? previous.data : undefined }));
    load().then(data => { if (live) setState({ data, loading: false }); })
      .catch(error => { if (live) setState({ error: errorText(error), loading: false }); });
    return () => { live = false; };
  // The caller supplies the request's identity and filter dependencies.
  }, [...deps, sequence]);
  return { ...state, refresh: () => setSequence(value => value + 1) };
}

export function StatusPill({ status }: { status: string }) {
  const t = useCopy();
  const waiting = ['Submitted', 'Under Review', 'Needs More Information'].includes(status);
  return <Badge warm={waiting}>{t(status)}</Badge>;
}
