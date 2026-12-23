import { Pressable } from './Interactions';
import { useState } from 'react';
import { Alert, Modal, ScrollView, Text, View } from 'react-native';
import type { Draft } from './contracts';
import { api } from './api';
import { useCopy, useDates } from './copy';
import { clearCache } from './device';
import { Icon } from './Icons';
import { Button, Card, Message, Page, Skeleton, Title, colors, errorText, s, useResource } from './ui';

const labels = { report:'Report', message:'Message', conversation:'Conversation', notification:'Notification' };
type Kind = keyof typeof labels;
type Folder = 'archive' | 'trash';
type Entry = { id:string; thread:string; kind:Kind; title:string; changed_at:string };
type FolderPage = { items:Entry[]; more:boolean };
const scope = 'Changes affect your account only.';

export function ItemMenu({ owner, id, kind, thread=id, pinned=false, from='active', changed, color=colors.forest }: {
  owner:string; id:string; kind:Kind; pinned?:boolean; thread?:string; from?:Folder|'active'; changed:()=>void; color?:string;
}) {
  const t = useCopy();
  const [busy,setBusy] = useState(false);
  const [open,setOpen] = useState(false);
  async function move(to:Folder|'active'|'removed'|'pin') {
    setOpen(false);
    setBusy(true);
    try {
      if (kind === 'report') await clearCache(owner,'farmer-reports');
      if (to==='pin') await api(owner,'/pins',{method:'POST',body:{kind,id,thread,pinned:!pinned}});
      else await api(owner, '/folders', {method:'POST',body:{kind,id,thread,from,to,confirmed:to==='removed'}});
      changed();
    } catch (error) {
      Alert.alert(t('Manage item'),errorText(error));
    } finally { setBusy(false); }
  }
  function confirmRemoval() {
    Alert.alert(t('Delete permanently'),t('This item cannot be restored to your account. Other people keep their copies.'),[
      {text:t('Cancel'),style:'cancel'}, {text:t('Delete permanently'),style:'destructive',onPress:()=>void move('removed')},
    ]);
  }
  function manage() {
    if (from==='active') { setOpen(true); return; }
    Alert.alert(t(labels[kind]),t(scope),[
      {text:t('Cancel'),style:'cancel'},
      {text:t('Restore'),onPress:()=>void move('active')},
      from==='trash' ? {text:t('Delete permanently'),onPress:confirmRemoval} : {text:t('Move to trash'),onPress:()=>void move('trash')},
    ],{cancelable:true});
  }
  const chat=kind==='message' && from==='active';
  return <>
  <Pressable accessibilityRole="button" accessibilityLabel={(pinned?t('Pinned')+' · ':'')+t('Manage item')+' · '+t(labels[kind])}
    disabled={busy} onPress={manage} style={{width:48,height:48,alignItems:'center',justifyContent:'center',opacity:busy ? 0.45 : 1}}>
    {chat ? <View style={{backgroundColor:colors.sage,borderRadius:18,padding:7}}>
      <Icon name="verticalMenu" size={20} color={color} />
    </View> : <Icon name="more" color={color} size={32}/>}
    {pinned && <View style={{position:'absolute',top:0,right:1,backgroundColor:colors.gold,borderRadius:10,padding:2}}><Icon name="pushpin" size={14}/></View>}
  </Pressable>
  {open && <Modal transparent visible onRequestClose={()=>setOpen(false)} animationType="fade">
    <View style={{flex:1,justifyContent:'center',alignItems:'center',padding:16,backgroundColor:'#071b1370'}}>
      <Pressable style={{position:'absolute',inset:0}} accessible={false} onPress={()=>setOpen(false)} />
      <ScrollView style={{maxHeight:'90%',flexGrow:0,width:'100%',maxWidth:370,backgroundColor:colors.white,borderRadius:22}}
        contentContainerStyle={{padding:18,gap:8}}>
        <Text style={s.subhead}>{t(labels[kind])}</Text>
        <Text style={s.muted}>{t(scope)}</Text>
        <Button icon="pushpin" label={pinned?'Unpin':'Pin'} onPress={()=>void move('pin')} />
        <Button icon="archive" tone="secondary" label="Archive" onPress={()=>void move('archive')} />
        <Button icon="trash" tone="danger" label="Delete" onPress={()=>void move('trash')} />
        <Button tone="quiet" label="Cancel" onPress={()=>setOpen(false)} />
      </ScrollView>
    </View>
  </Modal>}
  </>;
}

export function Folders({ owner, online, drafts, moveDraft, discard }:{
  owner:string;online:boolean;drafts:Draft[];moveDraft:(draft:Draft,folder?:Folder)=>Promise<void>;discard:(draft:Draft)=>Promise<void>
}) {
  const t=useCopy();
  const date=useDates();
  const [folder,setFolder]=useState<Folder>('archive');
  const [page,setPage]=useState(1);
  const local=drafts.filter(d=>d.folder===folder);
  function draftAction(draft:Draft, remove=false) {
    const task=remove ? discard(draft) : moveDraft(draft);
    void task.catch(error=>Alert.alert(t('Saved drafts'),errorText(error)));
  }
  const result=useResource(async signal=>{
    if (online) return api<FolderPage>(owner,'/folders?folder='+folder+'&page='+page,{signal});
  },[owner,folder,page,online]);
  const data=online && !result.loading && !result.error ? result.data : undefined;
  return <Page onRefresh={online ? result.pull : undefined}>
    <Title title="Archive and trash" />
    <Text style={s.muted}>{t(scope)}</Text>
    <View style={s.row}>
      {(['archive','trash'] as const).map(key=><Button key={key} icon={key} label={key==='archive'?'Archive':'Trash'}
        tone={key===folder?'primary':'secondary'} onPress={()=>{setFolder(key);setPage(1);}} />)}
    </View>
    {page===1 && local.map(draft=><Card key={draft.id} title="Draft on this device">
      <Text style={s.label}>{draft.fields.crop || t('Untitled incident')} · {date(draft.savedAt)}</Text>
      <View style={s.row}>
        <Button label="Restore" tone="secondary" onPress={()=>draftAction(draft)} />
        {folder==='archive' ? <Button label="Move to trash" icon="trash" tone="quiet" onPress={()=>
          void moveDraft(draft,'trash').catch(error=>Alert.alert(t('Saved drafts'),errorText(error)))} /> :
          <Button label="Delete permanently" tone="danger" disabled={!online && !!draft.version}
            onPress={()=>Alert.alert(t('Delete permanently'),t('Delete this draft, its attachments and any synced draft copy?'),[
              {text:t('Cancel'),style:'cancel'},{text:t('Delete permanently'),style:'destructive',onPress:()=>draftAction(draft,true)},
            ])}/>}
      </View>
    </Card>)}
    {!online ? <Message text="Reconnect to view your folders." /> : result.loading ? <Skeleton label="Loading…" /> :
      result.error ? <><Message text={result.error} error /><Button label="Retry" onPress={result.refresh} /></> : null}
    {data?.items.map(item=><Card key={item.kind+item.thread+item.id}>
      <View style={{flexDirection:'row',alignItems:'center'}}>
        <View style={{flex:1,gap:4}}>
          <Text style={s.muted}>{t(labels[item.kind])} · {date(item.changed_at)}</Text>
          <Text style={s.label}>{item.title}</Text>
        </View>
        <ItemMenu owner={owner} {...item} from={folder} changed={()=>{
          if (page>1 && data.items.length===1) setPage(page-1); else result.refresh();
        }} />
      </View>
    </Card>)}
    {data && !local.length && !data.items.length && <Message text="This folder is empty." />}
    {page>1 && <Button label="Previous page" tone="secondary" onPress={()=>setPage(page-1)} />}
    {data?.more && <Button label="Next page" tone="secondary" onPress={()=>setPage(page+1)} />}
  </Page>;
}
