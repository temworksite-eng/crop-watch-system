import { useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as MapText } from 'react-native-svg';
import boundary from '../assets/caraga-map.json';
import { useCopy } from './copy';
import { api } from './api';
import type { Incident, Profile } from './contracts';
import { Icon } from './Icons';
import { ReportRow } from './Home';
import { Badge, Button, Card, Message, Page, Select, Skeleton, Title, colors, s, useResource } from './ui';

export const caseStatuses = ['Submitted','Under Review','Assigned','Under Investigation','Needs More Information','Verified','Resolved','Closed','Rejected'];
const mapColors = ['#e1edc8', '#d3e4bd', '#e6edca', '#d2e5ba', '#e3e9c5'];
const bounds = (location: { latitude?: number | null; longitude?: number | null }) => {
  if (typeof location.latitude !== 'number' || typeof location.longitude !== 'number') return;
  const x = (location.longitude - 124.6) * 139;
  const y = (10.65 - location.latitude) * 143;
  if (x >= 0 && x <= 360 && y >= 0 && y <= 420) return { x, y };
};

type StationPin = { id: string; name: string; state: string; open_alerts?:number; location: { label: string; latitude?: number; longitude?: number } };

export function MonitoringMap({ profile, online, openCase, openStation, refreshVersion }: {
  profile: Profile; online: boolean; openCase: (id: string) => void; openStation: (id: string) => void; refreshVersion: number;
}) {
  const t = useCopy();
  const [mode,setMode] = useState<'reports'|'stations'|'alerts'>('reports');
  const [scale,setScale] = useState(1);
  const [cluster,setCluster] = useState<string[]>([]);
  const [center,setCenter] = useState({ x:180,y:210 });
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState('');
  const [selectedStation, setSelectedStation] = useState('');
  const [page, setPage] = useState(1);
  const [listOnly, setListOnly] = useState(false);
  const { fontScale } = useWindowDimensions();
  const result = useResource(async signal => {
    if (!online) return;
    const reports = await api<{ items: Incident[]; pages: number }>(profile.id,
      '/map-reports?' + new URLSearchParams({ status, page: String(page) }).toString(), { signal });
    const flags = await api<{ sensors: boolean }>(profile.id, '/field-tools', { signal }).catch(() => ({ sensors: false }));
    const stations = flags.sensors
      ? await api<{ stations: StationPin[] }>(profile.id, '/stations', { signal }) : { stations: [] };
    return { ...reports, ...stations, showStations:flags.sensors };
  }, [profile.id, online, page, status, refreshVersion]);
  const report = online ? result.data?.items.find(item => item.id === selected) : undefined;
  const station = online ? result.data?.stations.find(item => item.id === selectedStation) : undefined;
  const viewStations = mode==='alerts' ? result.data?.stations.filter(row => (row.open_alerts ?? 0)>0) : result.data?.stations;
  const chosenCluster = result.data?.items.filter(row => cluster.includes(row.id)) ?? [];
  const byPosition = new Map<string, { x: number; y: number; items: Incident[] }>();
  if (online && mode==='reports') for (const item of result.data?.items || []) {
    const point = bounds(item.location);
    if (point) {
      const bin = 15/scale;
      const key = Math.round(point.x/bin) + '/' + Math.round(point.y/bin);
      if (!byPosition.has(key)) byPosition.set(key, { ...point, items: [] });
      byPosition.get(key)!.items.push(item);
    }
  }
  return <Page>
    <Title title="Monitoring map" subtitle="Pins mark approximate barangay locations for reports you can access." />
    <View style={s.row}>
      <Button label={listOnly ? 'Show map' : 'List view'} tone="secondary" icon={listOnly ? 'map' : 'reports'} onPress={() => setListOnly(!listOnly)} />
      <Button label="Refresh" tone="quiet" disabled={!online} onPress={result.refresh} />
    </View>
    {result.data?.showStations && <View style={s.row}>{(['reports','stations','alerts'] as const).map(value =>
      <Button key={value} label={{reports:'Reports',stations:'Stations',alerts:'Alerts'}[value]} tone={mode===value?'primary':'secondary'}
        onPress={() => { setMode(value);setSelected('');setSelectedStation('');setCluster([]);setScale(1);setCenter({x:180,y:210}); }} />)}</View>}
    {mode==='reports' && <Select label="Case status" options={[{ value: '', label: 'All reports' }, ...caseStatuses.map(value => ({ value, label: value }))]}
      value={status} onChange={value => { setStatus(value); setPage(1); setSelected(''); setCluster([]); }} />}
    {!listOnly && <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: '#c4e0e8', borderWidth: 1, borderColor: colors.line }}>
      <Svg width="100%" height={fontScale > 1.45 ? 280 : 365} viewBox={`${Math.max(0,Math.min(360-360/scale,center.x-180/scale))} ${Math.max(0,Math.min(420-420/scale,center.y-210/scale))} ${360/scale} ${420/scale}`}>
        <Rect width={360} height={420} fill="#c4e0e8" />
        {boundary.map((path, index) => <Path key={index} d={path} fillRule="evenodd" fill={mapColors[index % mapColors.length]} stroke="#fffef2" strokeWidth={1.1} />)}
        {[...byPosition.values()].map(({ x, y, items }) => <G key={items[0].id}
          onPress={() => { setSelected(items[0].id); setSelectedStation('');setCluster(items.map(row=>row.id));setCenter({x,y}); }}>
          <Circle cx={x} cy={y} r={17} fill="transparent" />
          <Circle cx={x} cy={y} r={items.some(item => item.id === selected) ? 10 : 7} stroke="#fffefa" strokeWidth={2}
            fill={items.some(item => item.status === 'Under Review' || item.status === 'Submitted') ? '#ad790b' : colors.pine} />
          {items.length>1 && <MapText x={x} y={y+3} fontSize={8} textAnchor="middle" fill={colors.white} fontWeight="700">{items.length}</MapText>}
        </G>)}
        {(online && mode!=='reports' ? viewStations : [])?.map(item => {
          const point = bounds(item.location);
          return point ? <G key={item.id} onPress={() => { setSelectedStation(item.id); setSelected('');setCluster([]);setCenter(point); }}>
            <Circle cx={point.x} cy={point.y} r={18} fill="transparent" />
            <Rect x={point.x - 6} y={point.y - 6} width={12} height={12} rx={2} stroke={colors.white} strokeWidth={2}
              fill={item.state === 'Online' ? '#285a76' : '#626e6d'} />
          </G> : null;
        })}
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', left: 13, top: 14, borderRadius: 8, padding: 7, backgroundColor: colors.white }}>
        <Text style={s.label}>CARAGA</Text>
      </View>
    </View>}
    {!listOnly && <View style={s.row}>
      <Button label="Zoom in" tone="quiet" disabled={scale>=3} onPress={() => setScale(Math.min(3,scale+0.5))} />
      <Button label="Zoom out" tone="quiet" disabled={scale<=1} onPress={() => setScale(Math.max(1,scale-0.5))} />
      <Button label="Fit map" tone="quiet" onPress={() => { setCenter({x:180,y:210});setScale(1); }} />
    </View>}
    {report && mode==='reports' && <Card title={chosenCluster.length>1?'Reports near this marker':'Selected report'}>
      {(chosenCluster.length>1?chosenCluster:[report]).map(item => <ReportRow key={item.id} item={item} open={openCase} />)}
    </Card>}
    {station && <Card title={station.name}>
      <Badge warm={station.state !== 'Online'}>{t(station.state)}</Badge><Text style={s.muted}>{station.location.label}</Text>
      <Button label="View station readings" onPress={() => openStation(station.id)} />
    </Card>}
    {!online && <Message text="Connect to load report locations. Your local drafts are available from Home." />}
    {online && result.loading && <Skeleton label="Loading locations…" variant="detail" />}
    {online && result.error && <><Message text={result.error} error /><Button tone="secondary" label="Retry" onPress={result.refresh} /></>}
    {online && result.data && <Card title={mode==='reports'?'Approximate reporting areas':mode==='stations'?'Sensor stations':'Stations with open alerts'}>
      {mode==='reports' && !result.data.items.length && <Text style={s.muted}>No authorized reports match this selection.</Text>}
      {(mode==='reports'?result.data.items:[]).map(item => <View key={item.id} style={{ gap: 4 }}>
        <ReportRow item={item} open={openCase} />
        {!bounds(item.location) && <Text style={s.muted}>Map pin pending catalog match</Text>}
      </View>)}
      {mode!=='reports' && !viewStations?.length && <Text style={s.muted}>{t('No stations match this view.')}</Text>}
      {(mode==='reports'?[]:viewStations || []).map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => openStation(item.id)}
        style={[s.row, { minHeight: 52, paddingVertical: 8 }]}><Icon name="radio" /><Text style={[s.text, { flex: 1 }]}>{item.name} · {t(item.state)}</Text></Pressable>)}
      {mode==='reports' && result.data.pages > 1 && <View style={s.row}>
        <Button label="Previous page" tone="quiet" disabled={page === 1} onPress={() => { setSelected(''); setPage(page - 1); }} />
        <Button label="Next page" tone="secondary" disabled={page >= result.data!.pages} onPress={() => { setSelected(''); setPage(page + 1); }} />
      </View>}
    </Card>}
  </Page>;
}
