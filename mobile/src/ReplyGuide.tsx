import { useContext } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { photoCheck } from '../../public/assets/fieldlens-coach.js';
import { guidedRound, replyChecklist, replyCopy } from '../../public/assets/fieldlens-replies.js';
import type { LocalFile } from './contracts';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { colors, s } from './ui';

type Round=NonNullable<ReturnType<typeof guidedRound>>;

export function ReplyGuide({round,text,files,hints,children}:{
  round:Round; text:string; files:LocalFile[]; hints:Record<string,string>; children?:ReactNode;
}){
  const lang=useContext(CopyLanguage);
  const c=replyCopy(lang);
  const {request,reply}=round;
  const photos=files.filter(f=>f.type.startsWith('image/') && (f.local || f.stageId));
  const rows=replyChecklist(request.message,reply?(reply.message||''):text,reply?round.photos:photos.length,lang);
  return <View style={{gap:10,padding:12,borderRadius:14,backgroundColor:colors.sage,borderTopWidth:4,borderTopColor:colors.pine}}>
    <Text accessibilityRole="header" style={s.label}>{reply?c.review:c.guide}</Text>
    <Text style={s.label}>{c.question}</Text>
    <Text selectable style={s.text}>{request.message}</Text>
    {reply && <>
      <Text style={s.label}>{c.response}</Text>
      <Text selectable style={s.text}>{reply.message}</Text>
    </>}
    <Text style={s.text}>{reply?c.compare:c.help}</Text>
    {rows.map(row=><View key={row.key} style={{gap:5,padding:10,borderRadius:10,backgroundColor:colors.white}}>
      <View style={{flexDirection:'row',gap:6,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between'}}>
        <Text style={s.label}>{row.title}</Text>
        <Text accessibilityLiveRegion="polite" style={{color:colors.ink,fontWeight:'700',padding:5,borderRadius:6,
          backgroundColor:row.present?colors.sage:colors.gold}}>{row.status}</Text>
      </View>
      {!reply && <Text style={s.text}>{row.hint}</Text>}
    </View>)}
    {reply?<><Text style={s.label}>{c.images} · {round.photos}</Text>{children}</>:<>
      {photos.map(photo=><View key={photo.id} style={{gap:4}}>
        <Text selectable style={s.label}>{photo.name}</Text>
        <Text style={s.text}>{photoCheck(hints[photo.id]||'',c)}</Text>
      </View>)}
      {files.some(f=>f.type.startsWith('video/')) && <Text style={s.text}>{c.video}</Text>}
    </>}
  </View>;
}
