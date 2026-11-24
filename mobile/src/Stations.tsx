import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import geography from '../assets/caraga.json';
import { StationOperations,sensorNames,type SensorType,type StationOperationsData } from './StationOperations';
import { clearCache,loadCache,storeCache } from './device';
import { useCopy } from './copy';
import { api,ApiError } from './api';
import { Badge, Button, Card, Field, Message, Page, Select, Skeleton, Title, colors, dateText, errorText, s, useResource } from './ui';

type Reading = { sequence?: number; sensor_type: SensorType; value: number; unit: string; measured_at: string; received_at: string; quality: string };
export type Station = StationOperationsData & {
  id: string; name: string; active: boolean; state: string; sample_seconds: number; last_contact: string | null;
  credential_state?: string; power_percent: number | null; last_sequence?: number; calibration: Partial<Record<SensorType, string>>;
  latest: Reading[]; readings?: Reading[]; audit?: { event: string; created_at: string }[];
  location: { label: string }; firmware?:string; queue_depth?:number; signal_dbm?:number; buffer_full?:boolean;
};
const timeLabel = (value: string) => new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' });

export function Stations({ owner, online, admin, id, open }: {
  owner: string; online: boolean; admin: boolean; id?: string; open: (id?: string) => void;
}) {
  const t = useCopy();
  const [state, setState] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [sample, setSample] = useState('300');
  const [sensor, setSensor] = useState<SensorType>('soil_moisture');
  const [calibration, setCalibration] = useState<Partial<Record<SensorType, string>>>({});
  const [readingType, setReadingType] = useState<SensorType>('soil_moisture');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const cacheKey = 'stations:' + (id || 'list');
  const cached = useResource(() => !online && admin
    ? loadCache<Station[]>(owner,cacheKey,45*60_000).catch(() => undefined) : Promise.resolve(undefined),[owner,online,admin,cacheKey]);
  const result = useResource(async signal => {
    if (!online) return;
    try {
      const stations = id ? [(await api<{ station: Station }>(owner, '/stations/' + id, { signal })).station]
        : (await api<{ stations: Station[] }>(owner, '/stations', { signal })).stations;
      if (admin && !signal.aborted) {
        const snapshot = stations.map(({ audit,credential_state,maintenance_history,alerts,...station }) => station);
        await storeCache(owner,cacheKey,snapshot).catch(() => undefined);
      }
      return stations;
    } catch (error) {
      if (error instanceof ApiError && [401,403,404,503].includes(error.status) && admin) await clearCache(owner,cacheKey).catch(() => undefined);
      throw error;
    }
  }, [owner, online, id, admin, cacheKey]);
  const stations = online ? result.data : cached.data?.data;
  const latestType = stations?.[0]?.latest[0]?.sensor_type;
  useEffect(() => { if (id && latestType) setReadingType(latestType); },[id,latestType]);
  const feed = stations?.[0]?.readings?.filter(row => row.sensor_type === readingType).slice(0, 12) || [];
  const ceiling = Math.max(1, ...feed.map(row => row.value));
  const floor = Math.min(0, ...feed.map(row => row.value));
  async function save(endpoint: string, body: object) {
    setSaving(true); setError('');
    try {
      await api(owner, endpoint, { method: 'POST', body });
      setAdding(false); result.refresh();
    } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
  }
  const action = (station: Station, verb: string) => Alert.alert(t('Confirm station change'),
    t(verb === 'revoke' ? 'This stops uploads from the gateway credential.' : 'Confirm the pilot station status change.'),
    [{ text:t('Cancel'),style:'cancel' }, { text:t('Confirm'),onPress:() => { void save('/stations/' + station.id + '/actions', { action:verb,confirmed:true }); } }]);
  return <Page>
    <Title title={id ? 'Station readings' : 'Sensor stations'} subtitle="Pilot readings describe the monitored station location. Conditions may differ elsewhere in the barangay." />
    <View style={s.row}>
      {id && <Button label="All stations" tone="quiet" onPress={() => open()} />}
      <Button label="Refresh" tone="secondary" disabled={!online || saving} onPress={result.refresh} />
    </View>
    {!online && <Message text={cached.data ? 'Saved station readings may be stale. Reconnect to refresh.' : 'Connect to load authorized station readings.'} />}
    {!online && cached.data && <Text style={s.muted}>{t('Last synchronized')} · {timeLabel(new Date(cached.data.at).toISOString())}</Text>}
    {result.loading && online && <Skeleton label="Loading stations…" variant={id ? "detail" : "list"} />}
    {(result.error || error) && online && <Message text={result.error || error} error />}
    {!id && <Select label="Station status" value={state}
      options={[{ value:'',label:'All stations' },...['Online','Delayed','Offline','Maintenance','Disabled'].map(value => ({value,label:value}))]}
      onChange={setState} />}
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
    {stations?.filter(station => !state || !!id || station.state === state).map(station => <Card key={station.id} title={station.name}>
      <Badge warm={station.state !== 'Online'}>{t(station.state)}</Badge>
      <Text style={s.text}>{station.location.label}</Text>
      <Text style={s.muted}>{t('Last contact')} · {station.last_contact ? timeLabel(station.last_contact) : t('Awaiting gateway')}</Text>
      <Text style={s.muted}>Power · {station.power_percent ?? 'Unavailable'}{station.power_percent !== null ? '%' : ''}</Text>
      {station.state !== 'Online' && station.latest.length > 0 && <Message text="Readings may be stale." />}
      {station.signal_dbm != null && <Text style={s.muted}>{t('Signal strength')} · {station.signal_dbm} dBm</Text>}
      {!!station.firmware && <Text style={s.muted}>{t('Gateway firmware')} · {station.firmware}</Text>}
      {station.queue_depth != null && <Text style={s.muted}>{t('Gateway buffer')} · {station.queue_depth}</Text>}
      {station.buffer_full && <Message text="Gateway buffer is full." />}
      {station.credential_state && <Text style={s.muted}>Credential · {station.credential_state} · Sequence {station.last_sequence}</Text>}
      {!station.latest.length && <Message text="Awaiting physical readings." />}
      {station.latest.map(row => <View key={row.sensor_type} style={{ gap: 3 }}>
        <Text style={s.label}>{t(sensorNames[row.sensor_type])} · {row.value} {row.unit}</Text>
        <Text style={s.muted}>{t(row.quality)} · {timeLabel(row.measured_at)}</Text>
      </View>)}
      {!id && <Button label="Open station" tone="secondary" onPress={() => open(station.id)} />}
      {id && <>
        <Text style={s.muted}>Sampling interval · {station.sample_seconds} seconds</Text>
        {Object.entries(station.calibration).map(([key, value]) => <Text key={key} style={s.muted}>
          {sensorNames[key as SensorType]} calibration · {value || 'Unavailable'}
        </Text>)}
        <Select label="Recent reading trend" value={readingType} options={Object.entries(sensorNames).map(([value,label]) => ({ value,label }))}
          onChange={value => setReadingType(value as SensorType)} />
        {!feed.length && <Text style={s.muted}>No readings for this sensor.</Text>}
        {feed.map(row => <View key={row.sequence} style={{ gap: 5 }}>
          <Text style={s.text}>{row.value} {row.unit} · {t(row.quality)}</Text>
          <Text style={s.muted}>{timeLabel(row.measured_at)} · Received {timeLabel(row.received_at)}</Text>
          <View accessible={false} style={{ height: 7, backgroundColor: colors.sage, borderRadius: 6 }}>
            <View style={{ height: 7, backgroundColor: colors.leaf, borderRadius: 6,
              width: `${Math.round(100 * (row.value - floor) / (ceiling - floor))}%` }} />
          </View>
        </View>)}
        {online && <StationOperations owner={owner} station={station} admin={admin} online={online} refresh={result.refresh} />}
        {admin && online && <>
          <View style={s.row}>
            {[(station.active ? 'deactivate' : 'activate'), 'revoke'].map(verb =>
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
