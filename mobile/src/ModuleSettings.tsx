import { useState } from 'react';
import { Alert } from 'react-native';
import { AdvisoryForm } from './AlertOptions';
import { AnalysisSettings } from './AnalysisPanel';
import { api } from './api';
import { Badge, Button, Card, Message, Page, Skeleton, Title, errorText, useResource } from './ui';

const names = { sensors: 'Sensor pilot', aiConsent: 'AI research consent', photoGuide: 'Android photo guide' };
type Module = keyof typeof names;
type Settings = { configured: Record<Module, boolean>; enabled: Record<Module, boolean> };
export function ModuleSettings({ owner, online, onChange }: { owner: string; online: boolean; onChange: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const settings = useResource(signal => online ? api<Settings>(owner, '/field-tools/settings', { signal }) : Promise.resolve(undefined), [owner, online]);
  return <Page>
    <Title title="Module settings" subtitle="Choose which configured field tools are available in CropWatch." />
    {!online && <Message text="Connect to manage module settings." />}
    {online && settings.loading && <Skeleton label="Loading settings…" variant="detail" />}
    {(error || settings.error) && <><Message text={error || settings.error} error /><Button label="Retry" onPress={settings.refresh} tone="secondary" /></>}
    {(Object.keys(names) as Module[]).map(module => {
      if (!online || !settings.data) return null;
      const allowed = settings.data.configured[module];
      const enabled = allowed && settings.data.enabled[module];
      return <Card key={module} title={names[module]}>
        <Badge warm={!enabled}>{!allowed ? 'Deployment configuration required' : enabled ? 'Enabled' : 'Paused'}</Badge>
        {allowed && <Button label={enabled ? 'Pause module' : 'Enable module'} tone="secondary" disabled={saving} onPress={() => Alert.alert(
          'Confirm module setting', (enabled ? 'Pause ' : 'Enable ') + names[module] + '?', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: async () => {
              setSaving(true); setError('');
              try {
                await api(owner, '/field-tools/settings', { method: 'PATCH', body: { module, enabled: !enabled, confirmed: true } });
                settings.refresh(); onChange();
              } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
            } },
          ],
        )} />}
      </Card>;
    })}
    <AnalysisSettings owner={owner} online={online} />
    {online && <AdvisoryForm owner={owner} />}
  </Page>;
}
