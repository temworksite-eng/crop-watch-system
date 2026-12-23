import { RefreshSource } from './Refresh';
import { useEffect, useState } from 'react';
import { Image, Linking, View } from 'react-native';
import { accuracyHelp, areaChoices, boundaryCredit, changeInMean, contextMissing, contextTitle, greenHelp,
  historyHelp, modelHelp, pagasa, scale, scaleHelp, weatherDetails, weatherMissing, worldview } from '../../public/assets/fieldlens-environment.js';
import geography from '../assets/caraga.json';
import { Text } from './Typography';
import { api } from './api';
import { useCopy, useDates } from './copy';
import { Button, Busy, colors, Message, s, Select } from './ui';

type Weather = {
  area: string; forecast: string; wind: string; lowland: string; upland: string;
  humidity: string; wetness: string; issued: string; expires: string;
};
type Observation = { month: string; mean: number | null; coverage: number | null; image: string | null };
type Outlook = { month: string; value?: number; reason?: string; months?: number; error?: number; baseline?: number };
type Conditions = {
  code: string; area: string; weather: Weather | null;
  vegetation: { observations: [Observation, Observation]; outlook: Outlook } | null;
};
type Props = { owner: string; code?: string | null; online: boolean; picker?: boolean };
const choices = areaChoices(geography);

export function FieldContext(props: Props) {
  if (!props.online || (!props.code && !props.picker)) return null;
  return <Picker key={props.owner + '/' + props.code} {...props} />;
}

function Picker({ owner, code, picker }: Props) {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState(code);
  return <View style={{ gap: 10 }}>
    <Button label={open ? 'Close area conditions' : contextTitle} selected={open} tone="secondary" onPress={() => setOpen(!open)} />
    {open && picker && <Select label="City or municipality" value={area || ''} options={choices}
      search translateOptions={false} onChange={setArea} />}
    {open && !!area && <Panel key={area} owner={owner} code={area} />}
  </View>;
}

function Panel({ owner, code }: { owner: string; code: string }) {
  const t = useCopy();
  const date = useDates();
  const [data, setData] = useState<Conditions>();
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    setBusy(true);
    setData(undefined);
    api<Conditions>(owner, '/fieldlens/context/' + encodeURIComponent(code), { signal }).then(result => {
      if (signal.aborted || result.code !== code) return;
      setData(result);
      if (result.weather) {
        timer = setTimeout(() => setData({ ...result, weather:null }),
          Math.max(0, Date.parse(result.weather.expires) - Date.now()));
      }
    }).catch(() => {}).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [owner, code, revision]);
  async function follow(url: string) {
    setFailed(false);
    try { await Linking.openURL(url); } catch { setFailed(true); }
  }
  if (busy) return <Busy />;
  const w = data?.weather;
  const v = data?.vegetation;
  const change = v && changeInMean(v.observations);
  const o = v?.outlook;
  return <View style={{ gap: 10 }}>
    {!data ? <Message text={contextMissing} /> : <>
      <Text style={s.subhead}>{data.area}</Text>
      <Text style={s.label}>{t('PAGASA farm forecast')}</Text>
      {w && Date.parse(w.expires) > Date.now() ? <>
        <Text style={s.muted}>{w.area}</Text>
        <Text style={s.label}>{w.forecast}</Text>
        {weatherDetails(w).map(([key, value]) => <Text key={key} style={s.text}>{t(key)} · {value}</Text>)}
        <Text style={s.muted}>{t('Issued')} · {date(w.issued,'both')}{'\n'}{t('Valid until')} · {date(w.expires,'both')} PHT</Text>
      </> : <Message text={weatherMissing} />}
      <Button label="Check PAGASA" tone="quiet" onPress={() => follow(pagasa)} />
      <Text style={s.label}>{t('Satellite greenness')} · NASA MODIS</Text>
      {v && o ? <>
        <View style={{ flexDirection:'row', gap:8 }}>
          {v.observations.map(m => <View key={m.month} style={{ flex:1, gap:5 }}>
            <Text style={s.label}>{m.month}</Text>
            {m.mean !== null && m.image ? <>
              <Image accessibilityLabel={t('Satellite greenness') + ' · ' + m.month} source={{ uri:m.image }}
                resizeMode="contain" style={{ width:'100%', aspectRatio:1, backgroundColor:colors.sage, borderRadius:10 }} />
              <Text style={s.label}>NDVI {m.mean.toFixed(3)}</Text>
            </> : <Text style={s.muted}>{t('Insufficient coverage')}</Text>}
            {m.coverage !== null && <Text style={s.muted}>{t('Coverage')} · {m.coverage}%</Text>}
            <Button label="NASA Worldview" tone="quiet" onPress={() => follow(worldview(m.month))} />
          </View>)}
        </View>
        {change !== null && <Text style={s.label}>{t('NDVI change')} · {change}</Text>}
        <View style={{ flexDirection:'row' }}>{scale.map(([color, name]) =>
          <View key={color} style={{ flex:1, borderTopWidth:10, borderColor: color }}>
            <Text style={s.muted}>{name}</Text>
          </View>)}</View>
        <Text style={s.muted}>{t(scaleHelp)}{'\n'}{boundaryCredit}</Text>
        <Text style={s.text}>{t(greenHelp)}</Text>
        <View style={{ backgroundColor:colors.sage, padding:12, borderRadius:12, gap:8 }}>
          <Text style={s.label}>{t('Experimental NDVI outlook')} · {o.month}</Text>
          {o.value === undefined ? <Text style={s.text}>{t(o.reason === 'accuracy' ? accuracyHelp : historyHelp)}</Text>
            : <Text style={s.subhead}>{o.value.toFixed(3)}</Text>}
          {!!o.months && <>
            <Text style={s.text}>{t('Months tested')} · {o.months}{'\n'}{t('Mean absolute error')} · {o.error?.toFixed(4)}
              {'\n'}{t('Best simple forecast')} · {o.baseline?.toFixed(4)}</Text>
            <Text style={s.muted}>{t(modelHelp)}</Text>
          </>}
        </View>
      </> : <Message text="Satellite data unavailable." />}
      {failed && <Message text="Could not open this reference." error />}
    </>}
    <RefreshSource reload={() => setRevision(current => current + 1)} />
  </View>;
}
