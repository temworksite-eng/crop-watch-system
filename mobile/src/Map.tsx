import Constants from 'expo-constants';
import { Directory } from 'expo-file-system';
import { Text } from './Typography';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { CopyLanguage, useCopy } from './copy';
import { api, ApiError, origin } from './api';
import { mapDocument } from './map-document';
import type { Incident, Profile } from './contracts';
import { ReportRow } from './Home';
import { ActionGrid, Button, Card, Message, Page, Select, Skeleton, Title, colors, s, useResource } from './ui';

export const caseStatuses=['Submitted','Under Review','Assigned','Under Investigation','Needs More Information','Verified','Resolved','Closed','Rejected'];
const canPin=(item:Incident)=>item.location.match==='catalog' && Number.isFinite(item.location.latitude) && Number.isFinite(item.location.longitude)
  && item.location.latitude!>=4 && item.location.latitude!<=22 && item.location.longitude!>=116 && item.location.longitude!<=128;

export function MonitoringMap({profile,online,openCase,refreshVersion}:{profile:Profile;online:boolean;openCase:(id:string)=>void;refreshVersion:number}) {
  const t=useCopy(),web=useRef<WebView<{}>>(null);
  const language = useContext(CopyLanguage);
  const [status,setStatus]=useState(''),[page,setPage]=useState(1),[selected,setSelected]=useState('');
  const [listOnly,setListOnly]=useState(false),[ready,setReady]=useState(false),[mapError,setMapError]=useState(''),[revision,setRevision]=useState(0),[touching,setTouching]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [exportMessage,setExportMessage]=useState<{text:string;error?:boolean}>();
  const exportRequest=useRef<AbortController | null>(null);
  const {height}=useWindowDimensions();
  const mapTimer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const document=useMemo(()=>({html:mapDocument(origin, language, t),baseUrl:origin+'/'}),[language,t]);
  const result=useResource(signal=>online?api<{items:Incident[];pages:number}>(profile.id,'/map-reports?'+new URLSearchParams({status,page:String(page)}),{signal}):Promise.resolve(undefined),[profile.id,online,page,status,refreshVersion]);
  const items=result.data?.items??[],report=items.find(item=>item.id===selected);
  useEffect(() => () => exportRequest.current?.abort(), []);
  useEffect(()=>{setReady(false);setMapError('');if(!online||listOnly)return;mapTimer.current=setTimeout(()=>setMapError('Street map could not load. Use the reports list or retry.'),18000);return()=>clearTimeout(mapTimer.current);},[online,listOnly,revision,language]);
  useEffect(()=>{
    if(!ready||!online)return;
    web.current?.postMessage(JSON.stringify({type:'markers',openLabel:t('View report'),items:items.filter(canPin).map(item=>({id:item.id,reference:item.reference_number,crop:item.crop,status:item.status,statusLabel:t(item.status),latitude:item.location.latitude,longitude:item.location.longitude}))}));
  },[ready,online,result.data,t]);

  async function exportCsv() {
    if (!online || exportRequest.current) return;
    const request = new AbortController();
    exportRequest.current = request;
    setExporting(true);
    setExportMessage(undefined);
    try {
      const directory = await Directory.pickDirectoryAsync();
      if (request.signal.aborted) return;
      const { csv } = await api<{ csv: string }>(profile.id, '/map-reports/export?' + new URLSearchParams({ status }), { signal: request.signal });
      if (request.signal.aborted) return;
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = directory.createFile('cropwatch-map-reports-' + timestamp + '.csv', 'text/csv');
      try { file.write(csv); }
      catch (error) {
        try { file.delete(); } catch { /* Keep the original write error. */ }
        throw error;
      }
      setExportMessage({ text: 'CSV saved to the selected folder.' });
    } catch (error) {
      if (request.signal.aborted || (error as { code?: string } | undefined)?.code === 'ERR_PICKER_CANCELLED') return;
      setExportMessage({ error: true, text: error instanceof ApiError ? error.message : 'Could not save the CSV. Choose another folder and try again.' });
    } finally {
      exportRequest.current = null;
      if (!request.signal.aborted) setExporting(false);
    }
  }

  return <Page scrollEnabled={!touching}>
    <Title title="Monitoring map" subtitle="Pins mark approximate barangay locations for reports you can access."/>
    <ActionGrid>
      <Button label={listOnly?'Show map':'List view'} tone="secondary" icon={listOnly?'map':'reports'} onPress={()=>{setListOnly(!listOnly);setTouching(false);}}/>
      <Button label="Refresh" tone="secondary" icon="map" disabled={!online} onPress={result.refresh}/>
    </ActionGrid>
    <Select label="Case status" options={[{value:'',label:'All reports'},...caseStatuses.map(value=>({value,label:value}))]} value={status} onChange={value=>{setStatus(value);setPage(1);setSelected('');}}/>
    {!listOnly&&online&&<>
      <View style={{height:Math.max(180,Math.min(height*.55,500)),borderRadius:20,borderCurve:'continuous',overflow:'hidden',backgroundColor:colors.sage,borderWidth:1,borderColor:colors.line}}
        onTouchStart={()=>setTouching(true)} onTouchEnd={()=>setTouching(false)} onTouchCancel={()=>setTouching(false)}>
        <WebView<{}> key={language + ':' + revision} ref={web} source={document} originWhitelist={['https://*','http://localhost:*','http://127.0.0.1:*','http://10.0.2.2:*','about:blank']}
          style={{flex:1,backgroundColor:colors.sage}} javaScriptEnabled domStorageEnabled={false} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
          mixedContentMode="never" allowFileAccess={false} allowUniversalAccessFromFileURLs={false} javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows={false}
          geolocationEnabled={false} webviewDebuggingEnabled={false} nestedScrollEnabled userAgent={'CropWatchCaraga/' + (Constants.expoConfig?.version || 'Android') + ' Android ReportingMap'}
          onShouldStartLoadWithRequest={request=>{if(request.url==='about:blank'||request.url.startsWith(origin+'/'))return true;if(request.url==='https://www.openstreetmap.org/copyright')void Linking.openURL(request.url);return false;}}
          onError={()=>{setReady(false);setTouching(false);setMapError('Street map could not load. Use the reports list or retry.');}}
          onMessage={event=>{try{
            const message=JSON.parse(event.nativeEvent.data);
            if(message.type==='ready'){clearTimeout(mapTimer.current);setReady(true);setMapError('');return;}
            if(message.type==='loaded'){setMapError('');return;}
            if(message.type==='error'||message.type==='tiles-error'){setMapError('Street map tiles are unavailable. Your reports list remains available.');return;}
            if(!items.some(item=>item.id===message.id))return;
            if(message.type==='select')setSelected(message.id);
            if(message.type==='open')openCase(message.id);
          }catch{/* Ignore malformed map messages. */}}}/>
      </View>
      <ActionGrid>
        <Button label="Philippines" tone="secondary" onPress={()=>web.current?.postMessage('{"type":"philippines"}')} disabled={!ready}/>
        <Button label="Fit reports" tone="secondary" onPress={()=>web.current?.postMessage('{"type":"fit"}')} disabled={!ready||!items.some(canPin)}/>
      </ActionGrid>
      <Message text={mapError}/>{!!mapError&&<Button label="Reload map" tone="secondary" onPress={()=>setRevision(value=>value+1)}/>}
    </>}
    {report&&<Card title="Selected report"><ReportRow item={report} open={openCase}/></Card>}
    {!online&&<Message text="Connect to load report locations. Your local drafts are available from Home."/>}
    {online&&result.loading&&<Skeleton label="Loading locations…" variant="detail"/>}
    {online&&result.error&&<><Message text={result.error} error/><Button label="Retry" tone="secondary" onPress={result.refresh}/></>}
    <Button label={exporting ? 'Exporting…' : 'Export CSV'} tone="secondary" icon="reports" disabled={!online || exporting} onPress={() => void exportCsv()}/>
    <Message text={exportMessage?.text} error={exportMessage?.error}/>
    {online&&result.data&&<Card title="Approximate reporting areas">
      {!items.length&&<Text style={s.muted}>{t("No authorized reports match this selection.")}</Text>}
      {items.map(item=><View key={item.id} style={{gap:4}}><ReportRow item={item} open={openCase}/>{!canPin(item)&&<Text style={s.muted}>{t("Map pin pending catalog match")}</Text>}</View>)}
      {result.data.pages>1&&<ActionGrid>
        <Button label="Previous page" tone="secondary" disabled={page===1} onPress={()=>{setSelected('');setPage(page-1);}}/>
        <Button label="Next page" tone="secondary" disabled={page>=result.data.pages} onPress={()=>{setSelected('');setPage(page+1);}}/>
      </ActionGrid>}
    </Card>}
  </Page>;
}
