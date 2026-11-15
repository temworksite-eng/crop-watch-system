import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = {
  ink: '#17271e', pine: '#233e2e', dark: '#13281e', muted: '#556050', canvas: '#f7f6f0',
  white: '#fffef8', sage: '#e2e9db', line: '#d8dfd1', gold: '#f0d6a1', danger: '#8b3730',
};
export const roleName = { farmer: 'Farmer', technician: 'Technician', administrator: 'Administrator' };
type Tone = 'primary' | 'secondary' | 'quiet' | 'danger';
export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 18, paddingBottom: 36, gap: 15, width: '100%', maxWidth: 740, alignSelf: 'center' },
  card: { backgroundColor: colors.white, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.line },
  heading: { fontSize: 33, fontWeight: '800', letterSpacing: -1.2, color: colors.ink },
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
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>{children}</ScrollView>;
}
export function Title({ title, subtitle }: { title: string; subtitle?: string }) {
  return <View style={{ gap: 6 }}><Text accessibilityRole="header" style={s.heading}>{title}</Text>
    {subtitle ? <Text style={s.muted}>{subtitle}</Text> : null}</View>;
}
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={s.card}>{title ? <Text accessibilityRole="header" style={s.subhead}>{title}</Text> : null}{children}</View>;
}
export function Button({ label, onPress, disabled, tone = 'primary' }: {
  label: string; onPress: () => void; disabled?: boolean; tone?: Tone;
}) {
  const filled = ['primary', 'danger'].includes(tone);
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.button, {
      opacity: disabled ? 0.52 : pressed ? 0.76 : 1,
      backgroundColor: tone === 'danger' ? colors.danger : tone === 'primary' ? colors.pine
        : tone === 'secondary' ? colors.sage : 'transparent',
    }]}>
    <Text style={{ color: filled ? '#fffefa' : colors.ink, fontWeight: '800', fontSize: 14, textAlign: 'center' }}>{label}</Text>
  </Pressable>;
}
export function Badge({ children, warm }: { children: ReactNode; warm?: boolean }) {
  return <View style={[s.pill, warm ? { backgroundColor: colors.gold } : undefined]}><Text style={s.pillText}>{children}</Text></View>;
}
export function Message({ text, error = false }: { text?: string; error?: boolean }) {
  return text ? <View style={[s.alert, !error && { backgroundColor: colors.sage }]} accessibilityLiveRegion="polite">
    <Text style={[s.muted, { color: error ? colors.danger : colors.dark }]}>{text}</Text></View> : null;
}
export function Busy({ label = 'Loading…' }: { label?: string }) {
  return <View style={s.row}><ActivityIndicator color={colors.pine} /><Text style={s.muted}>{label}</Text></View>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} {...props}
      style={[s.input, props.multiline && { minHeight: 104, textAlignVertical: 'top' }]} />
  </View>;
}
export type Option = { value: string; label: string };
export function Select({ label, value, options, onChange, search = false, disabled = false }: {
  label: string; value?: string; options: Option[]; onChange: (value: string) => void; search?: boolean; disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const current = options.find(item => item.value === value);
  const shown = options.filter(item => item.label.toLowerCase().includes(query.toLowerCase()));
  return <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label + ', ' + (current?.label || 'Choose an option')}
      accessibilityState={{ expanded: visible, disabled }} disabled={disabled}
      onPress={() => { setQuery(''); setVisible(true); }} style={[s.input, { justifyContent: 'center', opacity: disabled ? 0.55 : 1 }]}>
      <Text style={s.text}>{current?.label || 'Choose an option'}  ⌄</Text>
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
            <Text style={s.text}>{item.label}{value === item.value ? ' ✓' : ''}</Text>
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
