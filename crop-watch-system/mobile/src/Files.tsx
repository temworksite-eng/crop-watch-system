import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import * as Picker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import type { LocalFile } from './contracts';
import { eraseFile, holdFile } from './device';
import { Badge, Button, errorText, Message, s } from './ui';

const limits: Record<string, number> = {
  'image/jpeg': 5, 'image/png': 5, 'image/webp': 5, 'video/mp4': 20, 'video/webm': 20,
};
const extensionType: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm',
};
export function Files({ owner, files, change, disabled, progress }: {
  owner: string; files: LocalFile[]; change: (files: LocalFile[]) => Promise<void>;
  disabled?: boolean; progress?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function pick() {
    setBusy(true); setMessage('');
    const added: LocalFile[] = [];
    const warnings = [];
    try {
      const result = await Picker.getDocumentAsync({
        type: ['image/*', 'video/*'], multiple: true, copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      let total = files.reduce((sum, item) => sum + item.size, 0);
      for (const asset of result.assets) {
        const source = new File(asset.uri);
        try {
          const type = asset.mimeType && Object.hasOwn(limits, asset.mimeType)
            ? asset.mimeType : extensionType[asset.name.split('.').at(-1)?.toLowerCase() ?? ''];
          const size = asset.size ?? source.size;
          if (!type || !size || size > limits[type] * 1024 ** 2) {
            warnings.push(asset.name + ' must be a JPG, PNG, WebP, MP4 or WebM within the file size limit.');
            continue;
          }
          if (files.length + added.length >= 6 || total + size > 40 * 1024 ** 2) {
            warnings.push('You can attach up to six files with a combined size of 40 MB.');
            continue;
          }
          added.push(await holdFile(owner, { uri: asset.uri, name: asset.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) || 'Attachment', type, size }));
          total += size;
        } finally {
          if (asset.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/')) && source.exists) source.delete();
        }
      }
      if (added.length) await change([...files, ...added]);
      setMessage([...new Set(warnings)].join(' '));
    } catch (error) {
      added.forEach(item => eraseFile(owner, item));
      setMessage(errorText(error));
    } finally { setBusy(false); }
  }
  function remove(item: LocalFile) {
    Alert.alert('Remove attachment?', item.name, [{ text: 'Keep file', style: 'cancel' }, {
      text: 'Remove', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          await change(files.filter(file => file.id !== item.id));
          eraseFile(owner, item);
        } catch (error) { setMessage(errorText(error)); }
        finally { setBusy(false); }
      },
    }]);
  }
  return <View style={{ gap: 8 }}>
    <Text style={s.label}>Photos and videos</Text>
    <Text style={s.muted}>Images up to 5 MB. Videos up to 20 MB and 3 minutes. Up to 40 MB total.</Text>
    {files.map(item => <View key={item.id} style={{ gap: 4 }}>
      <Text style={s.text}>{item.name}</Text>
      <View style={s.row}>
        <Badge warm={Boolean(item.error || (!item.stageId && !item.local))}>
          {item.error ? 'Needs upload' : item.stageId ? 'Uploaded for this draft' : item.local ? 'On this device' : 'On another device'}
        </Badge>
        {!disabled && <Button label={'Remove ' + item.name} tone="quiet" onPress={() => remove(item)} disabled={busy} />}
      </View>
      <Message text={item.error} error />
    </View>)}
    {!disabled && <Button label={busy ? 'Saving attachments…' : 'Add photos or videos'} tone="secondary" onPress={() => { void pick(); }} disabled={busy || files.length >= 6} />}
    <Message text={progress || message} error={Boolean(message && !progress)} />
  </View>;
}
