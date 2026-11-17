import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api } from './api';
import { useCopy } from './copy';
import { Badge, Button, Card, Field, Message, Select, dateText, errorText, s, useResource } from './ui';

export const sensorNames = {
  soil_moisture:'Soil moisture', air_temperature:'Air temperature', relative_humidity:'Relative humidity',
  rainfall:'Rainfall', soil_ph:'Soil pH', soil_temperature:'Soil temperature', leaf_wetness:'Leaf wetness',
  light:'Light intensity', battery:'Battery level', signal:'Signal strength',
};
export type SensorType = keyof typeof sensorNames;
export type StationOperationsData = {
  id: string; maintenance?: boolean; sensor_types?: SensorType[];
  thresholds?: { sensor_type:SensorType; low:number; high:number }[];
  alerts?: { id:string; kind:string; sensor_type:SensorType; direction?:string; last_value?:number; opened_at:string;
    acknowledged_at?:string; resolved_at?:string }[];
  maintenance_history?: { note:string; paused:boolean; created_at:string }[];
};

type StationTechnician = { id:string; full_name:string; active?:boolean };
function StationStaff({ owner, station, disabled }: { owner:string; station:string; disabled:boolean }) {
  const t = useCopy();
  const [selected,setSelected] = useState('');
  const [saving,setSaving] = useState(false);
  const [message,setMessage] = useState('');
  const base = '/stations/' + station + '/assignments';
  const staff = useResource(async () => {
    if (disabled) return;
    const [members,directory] = await Promise.all([
      api<{staff:StationTechnician[]}>(owner,base), api<{technicians:StationTechnician[]}>(owner,'/technicians'),
    ]);
    return {members:members.staff,directory:directory.technicians};
  }, [owner,station,disabled]);
  const addable = (staff.data?.directory ?? []).filter(item => !staff.data?.members.some(member => member.id === item.id));
  function confirm(technician:string, active:boolean) {
    Alert.alert(t('Confirm station change'), t(active ? 'Assign Technician to station' : 'Remove station assignment'),[
      {text:t('Cancel'),style:'cancel'},
      {text:t('Confirm'),onPress:async () => {
        setSaving(true);setMessage('');
        try {
          await api(owner,base,{method:'PUT',body:{technician,active,confirmed:true}});
          setSelected('');staff.refresh();
        } catch (problem) {setMessage(errorText(problem));}
        finally {setSaving(false);}
      }},
    ]);
  }
  return <View style={{ gap:8 }}>
    <Text accessibilityRole="header" style={s.label}>{t('Assigned station Technicians')}</Text>
    <Message text={message || staff.error} error />
    {staff.loading && <Message text="Loading station assignments…" />}
    {staff.data && <>
      {!staff.data.members.length && <Message text="No Technicians assigned directly to this station." />}
      {staff.data.members.map(row => <View style={s.row} key={row.id}>
        <Text style={s.text}>{row.full_name}{row.active === false ? ' · ' + t('Inactive') : ''}</Text>
        <Button label="Remove station assignment" tone="quiet" disabled={disabled || saving} onPress={() => confirm(row.id,false)} />
      </View>)}
      <Select label="Select a technician" options={addable.map(row => ({value:row.id,label:row.full_name}))}
        value={selected} onChange={setSelected} translateOptions={false} />
      <Button label="Assign Technician to station" tone="secondary" disabled={disabled || saving || !addable.some(row => row.id === selected)}
        onPress={() => confirm(selected,true)} />
    </>}
    {staff.error && <Button label="Retry" tone="quiet" disabled={disabled || saving} onPress={staff.refresh} />}
  </View>;
}

export function StationOperations({ owner, station, admin, online, refresh }: {
  owner:string; station:StationOperationsData; admin:boolean; online:boolean; refresh:() => void;
}) {
  const t = useCopy();
  const [sensor, setSensor] = useState<SensorType>('air_temperature');
  const [low, setLow] = useState('');
  const [high, setHigh] = useState('');
  const [note, setNote] = useState('');
  const [configuration, setConfiguration] = useState(false);
  const [chosen, setChosen] = useState(station.sensor_types || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  function perform(label: string, payload: object) {
    Alert.alert(t('Confirm station change'), t(label), [
      { text:t('Cancel'),style:'cancel' },
      { text:t('Confirm'),onPress:async () => {
        setSaving(true); setError('');
        try {
          await api(owner,'/stations/' + station.id + '/operations',{ method:'POST',body:{...payload,confirmed:true} });
          setNote(''); refresh();
        } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
      } },
    ]);
  }
  const offline = !online || saving;
  const thresholdValid = [low,high].every(value => /^-?\d+(\.\d+)?$/.test(value)) && +low < +high;
  return <>
    <Card title="Station alerts">
      {!station.alerts?.length && <Text style={s.muted}>{t('No station alerts recorded.')}</Text>}
      {station.alerts?.map(row => <View key={row.id} style={{ gap:6 }}>
        <Text style={s.label}>{row.kind === 'offline' ? t('Gateway offline') : t(sensorNames[row.sensor_type]) + ' · ' + t(row.direction === 'above'?'Above threshold':'Below threshold')}</Text>
        <Badge warm={!row.resolved_at}>{t(row.resolved_at ? 'Resolved' : row.acknowledged_at ? 'Acknowledged' : 'Open alert')}</Badge>
        <Text style={s.muted}>{dateText(row.opened_at)}{row.last_value == null ? '' : ' · ' + row.last_value}</Text>
        {!row.resolved_at && <View style={s.row}>
          {!row.acknowledged_at && <Button label="Acknowledge" tone="secondary" disabled={offline}
            onPress={() => perform('Acknowledge',{ action:'acknowledge',alert_id:row.id })} />}
          <Button label="Resolve alert" tone="quiet" disabled={offline}
            onPress={() => perform('Resolve alert',{ action:'resolve',alert_id:row.id })} />
        </View>}
      </View>)}
    </Card>
    <Card title="Reading thresholds">
      {!station.thresholds?.length && <Text style={s.muted}>{t('No thresholds configured.')}</Text>}
      {station.thresholds?.map(row => <Text key={row.sensor_type} style={s.text}>{t(sensorNames[row.sensor_type])} · {row.low}–{row.high}</Text>)}
    </Card>
    <Card title="Maintenance history">
      {!station.maintenance_history?.length && <Text style={s.muted}>{t('No maintenance recorded.')}</Text>}
      {station.maintenance_history?.map((row,index) => <View key={row.created_at+index} style={{ gap:3 }}>
        <Text style={s.muted}>{t(row.paused?'Maintenance started':'Maintenance ended')} · {dateText(row.created_at)}</Text>
        <Text style={s.text}>{row.note}</Text>
      </View>)}
    </Card>
    {admin && <Card title="Station settings">
      <Button label={configuration?'Close settings':'Open station settings'} tone="secondary" onPress={() => setConfiguration(!configuration)} />
      {configuration && <>
        <Text style={s.muted}>{t('Provision or rotate the gateway key from the secure server console.')}</Text>
        <Text selectable style={s.muted}>{t('Station ID')} · {station.id}</Text>
        <StationStaff owner={owner} station={station.id} disabled={!online} />
        <Field label="Maintenance note" value={note} onChangeText={setNote} maxLength={300} multiline />
        <Button label={station.maintenance?'End maintenance':'Start maintenance'} tone="secondary" disabled={offline || note.trim().length < 3}
          onPress={() => perform(station.maintenance?'End maintenance':'Start maintenance',{ action:'maintenance',note,paused:!station.maintenance })} />
        <Select label="Sensor" value={sensor} options={Object.entries(sensorNames).map(([value,label]) => ({value,label}))}
          onChange={value => setSensor(value as SensorType)} />
        <Field label="Lower threshold" keyboardType="numbers-and-punctuation" value={low} onChangeText={setLow} maxLength={12} />
        <Field label="Upper threshold" keyboardType="numbers-and-punctuation" value={high} onChangeText={setHigh} maxLength={12} />
        <Button label="Save threshold" tone="secondary" disabled={offline || !thresholdValid}
          onPress={() => perform('Save threshold',{ action:'threshold',sensor_type:sensor,low:Number(low),high:Number(high) })} />
        <Text style={s.label}>{t('Sensors installed')}</Text>
        <View style={s.row}>{Object.entries(sensorNames).map(([key,label]) => {
          const value = key as SensorType;
          const selected = chosen.includes(value);
          return <Button key={key} label={t(label) + (selected?' ✓':'')} tone={selected?'secondary':'quiet'} disabled={offline}
            onPress={() => setChosen(current => selected?current.filter(row => row!==value):[...current,value])} />;
        })}</View>
        <Button label="Save installed sensors" tone="secondary" disabled={offline}
          onPress={() => perform('Save installed sensors',{ action:'configure',sensor_types:chosen })} />
      </>}
    </Card>}
    <Message text={error} error />
  </>;
}
