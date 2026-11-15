import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import geography from '../assets/caraga.json';
import { api } from './api';
import { Badge, Busy, Button, Card, Field, Message, Page, Select, Title, colors, dateText, errorText, s, useResource } from './ui';

const sensorNames = {
  soil_moisture: 'Soil moisture', air_temperature: 'Air temperature',
  relative_humidity: 'Relative humidity', rainfall: 'Rainfall', soil_ph: 'Soil pH',
};
type SensorType = keyof typeof sensorNames;
type Reading = { sequence?: number; sensor_type: SensorType; value: number; unit: string; measured_at: string; received_at: string; quality: string };
type Station = {
  id: string; name: string; active: boolean; state: string; sample_seconds: number; last_contact: string | null;
  credential_state?: string; power_percent: number | null; last_sequence?: number; calibration: Partial<Record<SensorType, string>>;
  latest: Reading[]; readings?: Reading[]; audit?: { event: string; created_at: string }[];
  location: { label: string };
};
const timeLabel = (value: string) => new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' });

export function Stations({ owner, online, admin, id, open }: {
  owner: string; online: boolean; admin: boolean; id?: string; open: (id?: string) => void;
}) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [sample, setSample] = useState('300');
  const [sensor, setSensor] = useState<SensorType>('soil_moisture');
  const [calibration, setCalibration] = useState<Partial<Record<SensorType, string>>>({});
  const [readingType, setReadingType] = useState<SensorType>('soil_moisture');
  const [issued, setIssued] = useState<{ id: string; credential: string }>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const result = useResource(async () => {
    if (!online) return;
    if (id) return [(await api<{ station: Station }>(owner, '/stations/' + id)).station];
    return (await api<{ stations: Station[] }>(owner, '/stations')).stations;
  }, [owner, online, id]);
  const feed = result.data?.[0]?.readings?.filter(row => row.sensor_type === readingType).slice(0, 12) || [];
  const ceiling = Math.max(1, ...feed.map(row => row.value));
  const floor = Math.min(0, ...feed.map(row => row.value));
  async function save(endpoint: string, body: object) {
    setSaving(true); setIssued(undefined); setError('');
    try {
      const response = await api<{ id: string; credential?: string }>(owner, endpoint, { method: 'POST', body });
      if (response.credential) setIssued({ id: response.id, credential: response.credential });
      setAdding(false); result.refresh();
    } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
  }
  const action = (station: Station, verb: string) => Alert.alert(verb + ' ' + station.name + '?',
    verb === 'revoke' ? 'This stops uploads from the current gateway credential.' :
      verb === 'rotate' ? 'Install the new credential on the gateway before its next upload.' : 'Confirm the pilot station status change.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => { void save('/stations/' + station.id + '/actions', { action: verb, confirmed: true }); } }]);
  return <Page>
    <Title title={id ? 'Station readings' : 'Sensor stations'} subtitle="Pilot readings describe the monitored station location. Conditions may differ elsewhere in the barangay." />
    <View style={s.row}>
      {id && <Button label="All stations" tone="quiet" onPress={() => { setIssued(undefined); open(); }} />}
      <Button label="Refresh" tone="secondary" disabled={!online || saving} onPress={result.refresh} />
    </View>
    {!online && <Message text="Connect to load authorized station readings." />}
    {result.loading && online && <Busy />}
    {(result.error || error) && <Message text={result.error || error} error />}
    {issued && <Card title="Gateway credential">
      <Text style={s.muted}>Copy this private credential into the gateway configuration now.</Text>
      <Text selectable style={s.text}>{issued.id}</Text><Text selectable style={s.text}>{issued.credential}</Text>
      <Button label="Hide credential" tone="secondary" onPress={() => setIssued(undefined)} />
    </Card>}
    {!id && admin && result.data && <Card title="Pilot management">
      <Button label={adding ? 'Cancel station registration' : 'Register station'} tone="secondary" disabled={saving} onPress={() => setAdding(!adding)} />
      {adding && <>
        <Field label="Station name" value={name} onChangeText={setName} maxLength={80} />
        <Select label="Municipality or city" value={city} search
          options={geography.municipalities.map(item => ({ value: item.code, label: item.name }))}
          onChange={value => { setCity(value); setArea(''); }} />
        <Select label="Approximate barangay" value={area} search disabled={!city} options={geography.barangays.filter(item => item.municipalityCode === city)
          .map(item => ({ value: item.code, label: item.name }))} onChange={setArea} />
        <Field label="Sampling interval in seconds" keyboardType="number-pad" value={sample} onChangeText={setSample} maxLength={5} />
        <Select label="Calibrated sensor" value={sensor} options={Object.entries(sensorNames).map(([value, label]) => ({ value, label }))}
          onChange={value => setSensor(value as SensorType)} />
        <Field label="Calibration notes (optional)" value={calibration[sensor] ?? ''} maxLength={220}
          onChangeText={value => setCalibration(previous => ({ ...previous, [sensor]: value }))} />
        <Button label="Create pilot station" disabled={saving || !online || name.trim().length < 3 || !area} onPress={() => {
          void save('/stations', { name, area_code: area, sample_seconds: Number(sample), calibration });
        }} />
      </>}
    </Card>}
    {result.data && !result.data.length && <Message text="No authorized sensor stations are available." />}
    {(online ? result.data : [])?.map(station => <Card key={station.id} title={station.name}>
      <Badge warm={station.state !== 'Online'}>{station.state}</Badge>
      <Text style={s.text}>{station.location.label}</Text>
      <Text style={s.muted}>Last contact · {station.last_contact ? timeLabel(station.last_contact) : 'Awaiting gateway'}</Text>
      <Text style={s.muted}>Power · {station.power_percent ?? 'Unavailable'}{station.power_percent !== null ? '%' : ''}</Text>
      {station.credential_state && <Text style={s.muted}>Credential · {station.credential_state} · Sequence {station.last_sequence}</Text>}
      {!station.latest.length && <Message text="Awaiting physical readings." />}
      {station.latest.map(row => <View key={row.sensor_type} style={{ gap: 3 }}>
        <Text style={s.label}>{sensorNames[row.sensor_type]} · {row.value} {row.unit}</Text>
        <Text style={s.muted}>{row.quality} · {timeLabel(row.measured_at)}</Text>
      </View>)}
      {!id && <Button label="Open station" tone="secondary" onPress={() => { setIssued(undefined); open(station.id); }} />}
      {id && <>
        <Text style={s.muted}>Sampling interval · {station.sample_seconds} seconds</Text>
        {Object.entries(station.calibration).map(([key, value]) => <Text key={key} style={s.muted}>
          {sensorNames[key as SensorType]} calibration · {value || 'Unavailable'}
        </Text>)}
        <Select label="Recent reading trend" value={readingType} options={Object.entries(sensorNames).map(([value,label]) => ({ value,label }))}
          onChange={value => setReadingType(value as SensorType)} />
        {!feed.length && <Text style={s.muted}>No readings for this sensor.</Text>}
        {feed.map(row => <View key={row.sequence} style={{ gap: 5 }}>
          <Text style={s.text}>{row.value} {row.unit} · {row.quality}</Text>
          <Text style={s.muted}>{timeLabel(row.measured_at)} · Received {timeLabel(row.received_at)}</Text>
          <View accessible={false} style={{ height: 7, backgroundColor: colors.sage, borderRadius: 6 }}>
            <View style={{ height: 7, backgroundColor: colors.leaf, borderRadius: 6,
              width: `${Math.round(100 * (row.value - floor) / (ceiling - floor))}%` }} />
          </View>
        </View>)}
        {admin && <>
          <View style={s.row}>
            {[(station.active ? 'deactivate' : 'activate'), 'rotate', 'revoke'].map(verb =>
              <Button key={verb} label={verb[0].toUpperCase() + verb.slice(1)} tone={verb === 'revoke' ? 'danger' : 'secondary'}
                disabled={saving || !online} onPress={() => action(station, verb)} />)}
          </View>
          <Text style={s.subhead}>Configuration history</Text>
          {station.audit?.map((event, index) => <Text key={event.created_at + index} style={s.muted}>{event.event} · {dateText(event.created_at)}</Text>)}
        </>}
      </>}
    </Card>)}
  </Page>;
}
