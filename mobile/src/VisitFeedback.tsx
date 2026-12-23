import { RefreshSource } from './Refresh';
import { useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { backupComparison, scheduleComparison, shortlistPriority, shortlistReplacements, nearbyRows, selectedDateHint, filterSuggestionRows, taskLimitOptions, dateSearchHelp, referenceDifference, referenceRows, visitFreeModel, finderDescription, impactPrompt, requestImpact, offerRows, preferredCopy, preferredModel, preferredOption, preferredRows } from '../../public/assets/fieldlens-preferred-dates.js';
import { weekdayName, weekdayDate, suggestionTiming, expiredText, recoveryOptions, recoveryLabel, alternativeOption, reviewText, dateRequestCopy, dateRequestLabel } from '../../public/assets/fieldlens-date-request.js';
import { deadlineCopy, deadlineModel, deadlineOption, deadlineSummary } from '../../public/assets/fieldlens-deadline-guide.js';
import { feedbackController, feedbackCopy, feedbackModel } from '../../public/assets/fieldlens-visit-feedback.js';
import { resolutionCopy, resolutionLabel, resolutionModel, resolutionPrompt, resolutionRequest,
  resolutionSteps } from '../../public/assets/fieldlens-visit-resolution.js';
import type { Visit } from './FieldVisits';
import type { Profile } from './contracts';
import { api } from './api';
import { CopyLanguage, useCopy, useDates } from './copy';
import { Text } from './Typography';
import { ActionGrid, Button, colors, s, Select } from './ui';

type Props={profile:Profile;visit:Visit;path:string;busy:boolean;lock:(value:boolean)=>void};
type State={model?:ReturnType<typeof feedbackModel>;picked?:string|null;notice?:string|null;
  finder?:ReturnType<typeof visitFreeModel>;
  comparison?:ReturnType<typeof preferredModel>;comparisonNotice?:string|null;
  guide?:ReturnType<typeof deadlineModel>;guideNotice?:string|null;preferred?:string;
  followup?:ReturnType<typeof resolutionModel>;followupNotice?:string|null;step?:string;due?:string};

export function VisitFeedback({profile,visit,path,busy,lock}:Props) {
  const lang=useContext(CopyLanguage),c=feedbackCopy(lang),r=resolutionCopy(lang),t=useCopy(),date=useDates();
  const [{model:m,picked,notice,followup:plan,followupNotice,step,due,guide,guideNotice,preferred,comparison,comparisonNotice,finder},set]=useState<State>({notice:'loading'});
  const g=deadlineCopy(lang);
  const ref=useRef<ReturnType<typeof feedbackController>|null>(null);
  const {id,role}=profile;
  useEffect(()=>{
    const controller=feedbackController(visit,role,(signal:AbortSignal,body:object|undefined,kind:string)=>
      api(id,path+'/'+kind,{signal,...(body?{method:'PUT',body}:{})}),set,lock);
    ref.current=controller;
    void controller.refresh();
    const sub=AppState.addEventListener('change',state=>{if(state==='active')void controller.refresh();});
    return ()=>{sub.remove();controller.dispose();ref.current=null;};
  },[id,role,path,visit,lock]);
  if (notice==='hidden') return null;
  function finderPanel(draft:boolean) {
    if (!finder) return null;
    const p=preferredCopy(lang),timing=dateRequestCopy(lang);
    const refs=referenceRows(finder,p,lang,date);
    const ideas=filterSuggestionRows(finder,p,lang,date,plan?.due);
    const hint=selectedDateHint(finder,p,lang,date,plan?.due);
    const near=nearbyRows(finder,p,lang,date,plan?.due);
    const backup=backupComparison(finder,p,lang,date,plan?.due);
    const schedule=scheduleComparison(finder,p,lang,date,plan?.due);
    const priority=shortlistPriority(finder,p,lang,date,plan?.due);
    const swap=shortlistReplacements(finder,p,lang,date,plan?.due);
    const fullHelp=swap?p.swapFull:p.fullList;
    function replacement(source:'main'|'near'|'schedule'|'backup',value:string|undefined) {
      if (!swap) return null;
      const offer=swap.offers.find(o=>o.source===source && o.value===value);
      if (!offer) return null;
      const act=(key:string)=>ref.current?.changeFinder(key);
      if (!offer.active) return <Button tone="quiet" label={p.swapOpen+' · '+offer.day}
        disabled={busy} onPress={()=>act(offer.key)}/>;
      return <View style={{gap:7,padding:10,backgroundColor:'#edf6ee',borderRadius:10}}>
        <Text accessibilityLiveRegion="polite" style={s.label}>{p.swapTitle+' · '+offer.day}</Text>
        <Text style={s.text}>{offer.detail}</Text>
        <Text style={s.muted}>{p.swapHelp}</Text>
        {swap.choices.map(choice=><View key={choice.key} style={{gap:3}}>
          <Button tone="secondary" label={choice.label} disabled={busy} onPress={()=>act(choice.key)}/>
          <Text style={s.text}>{choice.detail}</Text>
        </View>)}
        <Button tone="quiet" label={p.swapCancel} disabled={busy} onPress={()=>act('cancelSwap')}/>
      </View>;
    }
    const toggle=(key:string,label:string,on:boolean)=><Button label={label} selected={on}
      disabled={busy} tone={on?'primary':'secondary'} onPress={()=>ref.current?.changeFinder(key)}/>;
    return <View style={{gap:8}}>
      {toggle('toggle',p.find,finder.active)}
      {finder.active && <>
        {!finder.earlier?.active && <Text style={s.muted}>{p.matchHelp}</Text>}
        {!finder.reviewing && toggle('before',p.earlier,finder.before)}
        {!finder.reviewing && finder.taskLimit && <Select label={p.maxTasks} value={finder.taskLimit.value}
          disabled={busy} translateOptions={false} options={taskLimitOptions(finder.taskLimit,p)}
          onChange={value=>ref.current?.changeFinder('limit',value)}/>}
        {finder.reviewing && !!finder.taskLimit?.value && <Text style={s.muted}>{p.maxTasks+' · '+finder.taskLimit.value}</Text>}
        {!finder.reviewing && finder.weekdays && <>
          <Text style={s.label}>{p.weekdays}</Text>
          <Text style={s.muted}>{p.weekHint}</Text>
          <View style={s.row}>
            {toggle('any',p.anyDay,!finder.weekdays.some(d=>d.selected))}
            {finder.weekdays.map(d=><View key={d.id}>
              {toggle('day'+d.id,weekdayName(d.id,lang)+' · '+d.count,d.selected)}
            </View>)}
          </View>
        </>}
        {!finder.earlier?.active && <Text accessibilityLiveRegion="polite" style={s.label}>{finderDescription(finder,p)}</Text>}
        {hint && <View style={{gap:6,padding:10,borderRadius:8,borderLeftWidth:3,borderLeftColor:'#35785e'}}>
          <Text style={s.label}>{hint.title}</Text>
          <Text accessibilityLiveRegion="polite" style={s.muted}>{hint.detail}</Text>
          {!!hint.key && <Button tone="secondary" label={hint.label} disabled={busy}
            onPress={()=>ref.current?.changeFinder(hint.key)}/>}
        </View>}
        {!hint && !finder.reviewing && finder.outside && <Text accessibilityLiveRegion="polite" style={s.muted}>{p.outsideFilter}</Text>}
        {near && <>
          {toggle('nearby',p.closest,near.open)}
          {near.open && <View style={{gap:8,padding:10,borderRadius:12,borderWidth:1,borderColor:'#b8d4c6'}}>
            <Text style={s.label}>{near.title}</Text>
            <Text style={s.muted}>{near.browse?p.browseHelp:p.closestHelp}</Text>
            {near.browse && <View style={s.row}>
              {near.browse.modes.map(mode=><Button key={mode.key} label={mode.label}
                tone={mode.key===near.browse?.side?'primary':'secondary'} selected={mode.key===near.browse?.side}
                disabled={busy} onPress={()=>ref.current?.changeFinder('browse-'+mode.key)}/>)}
            </View>}
            {near.browse?.full && <Text accessibilityLiveRegion="polite" style={s.muted}>{fullHelp}</Text>}
            {!!near.note && <Text accessibilityLiveRegion="polite" style={s.muted}>{near.note}</Text>}
            {near.rows.map(row=><View key={row.key} style={{gap:3}}>
              <Text style={s.label}>{row.difference}</Text>
              <Text style={s.muted}>{row.detail}</Text>
              <Button tone="secondary" label={row.label} disabled={busy || draft}
                onPress={()=>ref.current?.changeFinder(row.key)}/>
              {replacement('near',row.value) ?? (near.browse && <Button tone="quiet" label={(row.saved?p.removeDate:p.addDate)+' · '+row.day}
                selected={!!row.saved} disabled={busy || (!row.saved && near.browse.full)}
                onPress={()=>ref.current?.changeFinder('pin-'+row.key)}/>)}
            </View>)}
            {near.browse && near.browse.pages>1 && <>
              <Text accessibilityLiveRegion="polite" style={s.label}>{near.browse.pageText}</Text>
              <View style={s.row}>
                <Button tone="quiet" label={p.nearBack} disabled={busy || near.browse.page===1}
                  onPress={()=>ref.current?.changeFinder('browse-back')}/>
                <Button tone="quiet" label={p.nearNext} disabled={busy || near.browse.page===near.browse.pages}
                  onPress={()=>ref.current?.changeFinder('browse-next')}/>
              </View>
            </>}
          </View>}
        </>}
        {!!finder.shortlist?.length && <ActionGrid>
          {toggle('review',finder.reviewing?p.browseDates:p.reviewDates+' · '+finder.shortlist.length+' / 3',!!finder.reviewing)}
          <Button tone="quiet" label={p.clearDates} disabled={busy} onPress={()=>ref.current?.changeFinder('clear')}/>
        </ActionGrid>}
        {!!swap?.message && <View style={{gap:4,padding:8,backgroundColor:'#edf6ee',borderRadius:10}}>
          <Text accessibilityLiveRegion="polite" style={s.label}>{swap.message}</Text>
          <Button tone="quiet" label={p.swapUndo} disabled={busy} onPress={()=>ref.current?.changeFinder('undoSwap')}/>
        </View>}
        {priority && <View style={{gap:6,padding:12,backgroundColor:'#edf6ee',borderRadius:12}}>
          <Text accessibilityRole="header" style={s.label}>{p.priorityTitle}</Text>
          <Text style={s.muted}>{priority.summary}</Text>
          <ActionGrid>{priority.modes.map(mode=><View key={mode.key}>{toggle(mode.key,mode.label,mode.active)}</View>)}</ActionGrid>
          {!!priority.result && <Text accessibilityLiveRegion="polite" style={s.label}>{priority.result}</Text>}
          <Text style={[s.text,priority.late && {color:'#893709'}]}>{priority.reason}</Text>
          {!!priority.difference && <Text style={s.text}>{priority.difference}</Text>}
          {priority.key?<Button tone="secondary" label={priority.action} disabled={busy}
            onPress={()=>ref.current?.changeFinder(priority.key)}/>:
            !!priority.action && <Text accessibilityLiveRegion="polite" style={s.label}>{priority.action}</Text>}
          {schedule && <View style={{gap:7,paddingTop:8,borderTopColor:'#b8d4c6',borderTopWidth:1}}>
            {toggle('checkSchedule',schedule.label,schedule.open)}
            {schedule.open && <View style={{gap:5,padding:9,backgroundColor:'#fff',borderRadius:10}}>
              <Text style={s.muted}>{schedule.summary}</Text>
              <Text style={s.label} accessibilityLiveRegion="polite">{schedule.title}</Text>
              {!!schedule.detail && <Text style={s.text}>{schedule.detail}</Text>}
              {!!schedule.difference && <Text style={s.text}>{schedule.difference}</Text>}
              {!!schedule.reason && <Text style={[s.text,schedule.late && {color:'#893709'}]}>{schedule.reason}</Text>}
            </View>}
            {schedule.add?<Button tone="secondary" label={schedule.labelAdd} disabled={busy}
              onPress={()=>ref.current?.changeFinder(schedule.add)}/>:
              schedule.day?replacement('schedule',schedule.day):null}
            {backup && (backup.total?<View style={{gap:7,padding:6,borderRadius:10,backgroundColor:'#fff9e9'}}>
              {toggle('backups',backup.label,!!backup.page)}
              {!!backup.page && <>
                <Text style={s.muted}>{p.backupHelp}</Text>
                <View style={{gap:5,padding:9,backgroundColor:'#fff',borderRadius:10}}>
                  <Text style={s.muted}>{backup.title}</Text>
                  <Text style={s.label} accessibilityLiveRegion="polite">{backup.day}</Text>
                  <Text style={[s.text,backup.late && {color:'#893709'}]}>{backup.detail}</Text>
                  <Text style={s.text}>{backup.difference}</Text>
                </View>
                {backup.add?<Button tone="secondary" label={backup.labelAdd} disabled={busy}
                  onPress={()=>ref.current?.changeFinder(backup.add)}/>:replacement('backup',backup.value)}
                {backup.total>1 && <ActionGrid>
                  <Button tone="secondary" label={p.backupPrev} disabled={busy || backup.page===1}
                    onPress={()=>ref.current?.changeFinder('backupPrev')}/>
                  <Button tone="secondary" label={p.backupNext} disabled={busy || backup.page===backup.total}
                    onPress={()=>ref.current?.changeFinder('backupNext')}/>
                </ActionGrid>}
              </>}
            </View>:<Text style={s.muted}>{p.backupNone}</Text>)}
          </View>}
        </View>}
        {refs.length>0 && <View style={{gap:6,padding:10,borderRadius:12,borderWidth:1,borderColor:'#b8d4c6'}}>
          <Text style={s.label}>{p.referenceTitle}</Text>
          <Text style={s.muted}>{p.referenceHint}</Text>
          {refs.map(row=><View key={row.key}>
            {toggle(row.key,row.label,row.active)}
            {!!row.detail && <Text accessibilityLiveRegion="polite" style={s.text}>{row.detail}</Text>}
          </View>)}
        </View>}
        {finder.earlier && <>
          {toggle('earlier',finder.earlier.active && !finder.earlier.lighter?p.backToList:p.findEarlier,finder.earlier.active && !finder.earlier.lighter)}
          {finder.earlier.lighter!==undefined && toggle('lighter',finder.earlier.lighter?p.backToList:p.findLighter,finder.earlier.lighter)}
          <Text style={s.muted}>{dateSearchHelp(finder.earlier,p)}</Text>
          {finder.earlier.active && <Text accessibilityLiveRegion="polite" style={s.label}>{finderDescription(finder,p)}</Text>}
          {finder.earlier.active && finder.shortlist?.length===3 && finder.rows.length>0 && <Text style={s.muted}>{fullHelp}</Text>}
        </>}
        {ideas.length>0 && <View style={{gap:6,padding:10,borderRadius:12,borderWidth:1,borderColor:'#b8d4c6'}}>
          <Text style={s.label}>{p.filterIdeas}</Text>
          <Text style={s.muted}>{p.filterHelp}</Text>
          {ideas.map(({key,label,detail})=><View key={key} style={{gap:4}}>
            <Text style={s.text}>{detail}</Text>
            <Button tone="secondary" label={label} disabled={busy} onPress={()=>ref.current?.changeFinder(key)}/>
          </View>)}
        </View>}
        {finder.canUndo && <Button tone="quiet" label={p.undoFilters} disabled={busy}
          onPress={()=>ref.current?.changeFinder('undoFilters')}/>}
        {finder.removed && <Text accessibilityLiveRegion="polite" style={s.muted}>{p.removedDates}</Text>}
        {finder.shortlist && !finder.reviewing &&
          <Text style={s.muted}>{finder.shortlist.length===3?fullHelp:p.shortlistHint}</Text>}
        {finder.rows.map(row=>{
          const day=finder.weekdays?weekdayDate(row.date,lang,date(row.date)):date(row.date);
          const summary=finder.reviewing?deadlineSummary(p,row)+' · '+suggestionTiming(row.date,plan?.due,timing):
            p.tasks+' · '+row.count+' · '+recoveryLabel(row,plan,timing);
          const use=<Button key={row.date} label={p.use+' '+day+' · '+summary}
            selected={preferred===row.date} tone={preferred===row.date?'primary':'secondary'}
            disabled={busy || draft} onPress={()=>ref.current?.selectPreferred(row.date)}/>;
          if (!finder.shortlist) return use;
          const saved=finder.shortlist.some(entry=>entry.date===row.date);
          return <View key={row.date} style={{gap:4,padding:6,borderRadius:12,borderWidth:1,borderColor:'#b8d4c6'}}>
            {finder.reviewing && finder.filteredOut?.includes(row.date) && <Text style={s.muted}>{p.otherFilter}</Text>}
            {finder.earlier?.active && <Text style={s.label}>{referenceDifference(row,finder.earlier.base,p)}</Text>}
            {use}
            {replacement('main',row.date) ?? <Button tone="quiet" label={(saved?p.removeDate:p.addDate)+' · '+date(row.date)} selected={saved}
              disabled={busy || (!saved && finder.shortlist.length===3)}
              onPress={()=>ref.current?.changeFinder('shortlist',row.date)}/>}
          </View>;
        })}
        {(!finder.reviewing || finder.earlier?.active) && finder.pages>1 && <View style={s.row}>
          <Button tone="quiet" label={p.pageBack} disabled={busy || finder.page===1} onPress={()=>ref.current?.changeFinder('back')}/>
          <Button tone="quiet" label={p.pageNext} disabled={busy || finder.page===finder.pages} onPress={()=>ref.current?.changeFinder('next')}/>
        </View>}
      </>}
    </View>;
  }
  function myDates(draft:boolean) {
    if (!plan?.preferredDates || !plan.dateRequest?.request || comparisonNotice==='hidden') return null;
    const p=preferredCopy(lang),compare=plan.dateRequest.suggestionCompare;
    const recovery=(plan.dateRequest.elapsed || compare) && dateRequestCopy(lang);
    const check=comparison ? <RefreshSource disabled={busy} reload={()=>ref.current?.comparePreferred()} /> : <Button label={compare?p.compareOffer:recovery?recovery.recover:p.compare} disabled={busy}
      tone="secondary" onPress={()=>void ref.current?.comparePreferred()}/>;
    if (!comparison) return <>
      {!!comparisonNotice && <Text accessibilityLiveRegion="polite" style={s.muted}>{p[comparisonNotice]}</Text>}
      {comparisonNotice!=='stale' && comparisonNotice!=='loading' && check}
    </>;
    return <View style={{gap:9,padding:12,backgroundColor:'white',borderRadius:10}}>
      {offerRows(comparison,plan,lang,date).map(row=><View key={row.title}>
        <Text accessibilityLiveRegion="polite" style={s.label}>{row.title}</Text>
        <Text style={s.text}>{row.summary}</Text>
        {!!row.note && <Text style={s.muted}>{row.note}</Text>}
      </View>)}
      {finderPanel(draft)}
      {!finder?.active && <>
        <Text style={s.subhead}>{compare?p.otherDays:recovery?recovery.recover:comparison.fresh?p.fresh:p.title}</Text>
        <Text style={s.muted}>{compare?p.alternatives:recovery?recovery.ranked:p.why}</Text>
        {comparison.fresh && <Text style={s.muted}>{p.exclusions}</Text>}
        {comparison.suggestions.map(row=><Button key={row.date}
          label={p.use+' '+date(row.date)+' · '+p.tasks+' · '+row.count+(recovery?' · '+recoveryLabel(row,plan,recovery):'')}
          tone={preferred===row.date?'primary':'secondary'} selected={preferred===row.date}
          disabled={busy || draft} onPress={()=>ref.current?.selectPreferred(row.date)}/>)}
      </>}
      {preferredRows(comparison,plan,preferred,lang,date).map(row=><View key={row.title}>
        <Text accessibilityLiveRegion="polite" style={s.label}>{row.title}</Text>
        <Text style={s.text}>{row.summary}</Text>
      </View>)}
      <Text style={s.muted}>{p.scope}</Text>
      <Text style={s.muted}>{p.updated+' · '+date(comparison.asOf,'time')}</Text>
      {check}
    </View>;
  }
  function dateRequest() {
    const item=plan?.dateRequest,c=dateRequestCopy(lang);
    if (!item) return plan?.dateRequestUnavailable?<Text style={s.muted}>{c.error}</Text>:null;
    const draft=!!(picked || step || due);
    const preview=requestImpact({followup:plan,preferred,comparison,guide,comparisonNotice,guideNotice},lang,date);
    const impact=preview && <View accessibilityLiveRegion="polite"
      style={{gap:4,padding:12,borderRadius:10,backgroundColor:'white',borderLeftWidth:4,borderLeftColor:'#257457'}}>
      <Text style={s.label}>{preview.title}</Text>
      <Text style={s.muted}>{preview.from}</Text>
      <Text style={s.label}>{preview.to}</Text>
      <Text style={s.text}>{preview.timing}</Text>
      {!!preview.workload && <>
        <Text style={s.muted}>{preview.workload}</Text>
        <Text style={s.muted}>{preview.difference}</Text>
      </>}
      {!!preview.warning && <Text style={[s.label,{color:'#79480e'}]}>{preview.warning}</Text>}
    </View>;
    const load=item.accept && guide?.days.find(row=>row.date===item.date);
    const option=alternativeOption(item,guide);
    const recovery=item.suggest && guide?.best?recoveryOptions(item,guide.days,plan.due):[];
    const chosen=item.suggest && preferred && guide?.days.find(row=>row.date===preferred);
    function button(action:'request'|'withdraw'|'accept'|'keep'|'suggest'|'decline',label:string,disabled=false) {
      if (!item?.[action]) return null;
      return <Button label={label} tone={action==='request' || action==='accept'?'primary':'secondary'}
        disabled={busy || draft || disabled || comparisonNotice==='stale' || ((!!item.elapsed || !!item.requestImpact) && guideNotice==='stale')} onPress={()=>{
          const send=ref.current?.prepareDateRequest(action);
          if (!send || busy) return;
          Alert.alert(label,impactPrompt(plan,preferred,action,preview,lang,date),[
            {text:t('Go back'),style:'cancel'},{text:label,onPress:()=>void send()},
          ]);
        }}/>;
    }
    return <View style={{gap:9,padding:12,backgroundColor:colors.sage,borderRadius:10}}>
      <Text style={s.subhead}>{c.title}</Text>
      {item.state!=='none' && <>
        <Text accessibilityLiveRegion="polite" style={s.label}>
          {dateRequestLabel(c,plan,date)}
        </Text>
        <Text style={s.muted}>{date(item.updated,'time')}</Text>
      </>}
      {!!item.timing && <>
        <Text accessibilityLiveRegion="polite" style={s.label}>{reviewText(item.timing,c)}</Text>
        {!!item.timing.reason && <Text style={s.muted}>
          {item.keep?c.reviewTechnician:item.request?c.reviewFarmer:c.reviewAdmin}
        </Text>}
      </>}
      {item.elapsed?<View style={{gap:4}}>
        <Text style={s.label}>{expiredText(item.elapsed,c)}</Text>
        <Text style={s.label}>{preferredCopy(lang).deadline+' · '+date(plan.due)}</Text>
        <Text style={s.muted}>{item.request?c.recoverFarmer:item.suggest?c.recoverTech:item.keep?c.keep:c.reviewAdmin}</Text>
      </View>:item.expired && <Text style={s.label}>{c.expired}</Text>}
      {((item.request && !item.alternative) || item.state==='pending') && <Text style={s.muted}>{c.help}</Text>}
      {!!load && <Text style={s.text}>{deadlineSummary(g,load)}</Text>}
      {draft && <Text style={s.muted}>{c.draft}</Text>}
      {!!item.previous && <View style={{gap:8,padding:10,backgroundColor:'white',borderRadius:10}}>
        <Text style={s.label}>{c.previous+' · '+date(item.previous.date)}</Text>
        <Text style={s.muted}>{date(item.previous.declinedAt,'time')}</Text>
        <Text style={s.muted}>{item.previous.date===item.date?(item.request?c.mineAgain:c.changedMind):c.different}</Text>
      </View>}
      {!!item.reply && <View style={{gap:8,padding:10,backgroundColor:'white',borderRadius:10}}>
        <Text style={s.muted}>{c.pending+' · '+date(item.date)}</Text>
        <Text accessibilityLiveRegion="polite" style={s.label}>
          {(item.request?c.declinedByYou:c.declined)+' · '+date(item.reply.date)}
        </Text>
        <Text style={s.muted}>{date(item.reply.declinedAt,'time')}</Text>
      </View>}
      {!!item.alternative && <View style={{gap:8,padding:10,backgroundColor:'white',borderRadius:10}}>
        <Text style={s.muted}>{c.pending+' · '+date(item.date)}</Text>
        <Text accessibilityLiveRegion="polite" style={s.label}>{c.offered+' · '+date(item.alternative)}</Text>
        {!!item.suggestionCompare && <Text style={s.muted}>{[item.alternative===plan.today?c.today:'',
          suggestionTiming(item.alternative,plan.due,c)].filter(Boolean).join(' · ')}</Text>}
        <Text style={s.muted}>{item.alternative<plan.today?c.passed:item.request?c.farmerOffer:c.offerHelp}</Text>
        {item.request && item.choices.includes(item.alternative) && preferred!==item.alternative &&
          <Button label={c.useOffer} tone="secondary" disabled={busy || draft}
            onPress={()=>ref.current?.selectPreferred(item.alternative)}/>}
        {button('decline',c.decline,!!preferred)}
        {item.decline && !!preferred && <Text style={s.muted}>{c.clearOffer}</Text>}
      </View>}
      {item.request && <Select label={c.date+(comparison?' ('+g.tasks+')':'')} value={preferred || ''} disabled={busy || draft} translateOptions={false}
        options={[{value:'',label:r.date},...item.choices.map((value:string)=>({value,label:preferredOption(comparison,value,date)}))]}
        onChange={value=>ref.current?.selectPreferred(value)}/>}
      {(!item.suggest || !preferred) && impact}
      {button('request',item.withdraw?c.replace:c.request,!preferred)}
      {button('withdraw',c.withdraw,!!preferred)}
      {(item.accept || item.keep) && <ActionGrid>
        {button('accept',c.accept,!!preferred)}
        {button('keep',c.keep,!!preferred)}
      </ActionGrid>}
      {item.keep && deadlineComparison()}
      {myDates(draft)}
      {item.suggest && <View style={{gap:8,padding:10,backgroundColor:'white',borderRadius:10}}>
        <Text style={s.muted}>{preferred?c.clearOffer:c.offerHelp}</Text>
        {!!item.elapsed && !guide && !guideNotice &&
          <Button label={c.recover} tone="secondary" disabled={busy} onPress={()=>void ref.current?.compareDates()}/>}
        <Select label={c.alternative+(guide?' ('+g.tasks+')':'')} value={preferred || ''} disabled={busy || draft}
          translateOptions={false} options={[{value:'',label:r.date},...item.choices.map((value:string)=>
            ({value,label:preferredOption(guide,value,date)}))]} onChange={value=>ref.current?.selectPreferred(value)}/>
        {!!chosen && <Text style={s.muted}>{deadlineSummary(g,chosen)}</Text>}
        {!!item.previous && preferred===item.previous.date &&
          <Text accessibilityRole="alert" style={s.label}>{c.repeatWarning}</Text>}
        {!!preferred && impact}
        {button('suggest',c.suggest,!preferred)}
        {finderPanel(draft)}
        {!finder?.active && !!recovery.length && <>
          <Text style={s.subhead}>{c.recover}</Text>
          <Text style={s.muted}>{c.ranked}</Text>
          {recovery.map(row=><Button key={row.date}
            label={g.use+' '+date(row.date)+' · '+g.tasks+' · '+row.count+' · '+recoveryLabel(row,plan,c)}
            tone={preferred===row.date?'primary':'secondary'} selected={preferred===row.date}
            disabled={busy || draft} onPress={()=>ref.current?.selectPreferred(row.date)}/>)}
        </>}
        {!finder?.active && !!option && preferred!==option.date && <>
          {!!item.previous && <Text style={s.muted}>{c.skipPrevious}</Text>}
          <Text style={s.muted}>{c.lightest}</Text>
          <Button label={g.use+' '+date(option.date)+' · '+g.tasks+' · '+option.count}
            tone="secondary" disabled={busy || draft} onPress={()=>ref.current?.selectPreferred(option.date)}/>
        </>}
      </View>}
    </View>;
  }
  function deadlineComparison() {
    if (!plan?.deadlineGuide || guideNotice==='hidden') return null;
    const best=guide?.best;
    const selected=best && guide?.days.find(day=>day.date===due && day!==best);
    const compare=()=>void ref.current?.compareDates();
    if (!guide) return <>
      {!!guideNotice && <Text accessibilityLiveRegion="polite" style={s.muted}>{g[guideNotice]}</Text>}
      {guideNotice!=='loading' && guideNotice!=='stale' &&
        <Button label={plan.plan?g.compare:g.show} tone="secondary" disabled={busy} onPress={compare}/>}
    </>;
    const row=best || guide.days[0];
    return <View style={{gap:8,padding:12,backgroundColor:colors.sage,borderRadius:10}}>
      <Text style={s.muted}>{g[role]}</Text>
      <Text accessibilityLiveRegion="polite" style={s.label}>
        {[best?(due===best.date?g.selected:g.best):'',date(row.date)].filter(Boolean).join(' · ')}
      </Text>
      <Text style={s.text}>{deadlineSummary(g,row)}</Text>
      {!!selected && <>
        <Text style={s.label}>{g.selected+' · '+date(selected.date)}</Text>
        <Text style={s.text}>{deadlineSummary(g,selected)}</Text>
      </>}
      {!!best && !preferred && best.date!==due &&
        <Button label={g.use+' '+date(best.date)} tone="secondary" disabled={busy} onPress={()=>ref.current?.selectDue(best.date)}/>}
      <Text style={s.muted}>{g.updated+' · '+date(guide.asOf,'time')}</Text>
      <RefreshSource reload={compare} disabled={busy} />
    </View>;
  }
  function followup(action:'plan'|'report'|'resolve'|'reopen') {
    if (busy) return;
    const send=ref.current?.prepareFollowup(action);
    if (!send) return;
    Alert.alert(r[action],resolutionPrompt(r,action,plan,step,due,date),[
      {text:t('Go back'),style:'cancel'}, {text:r[action],onPress:()=>void send()},
    ]);
  }
  function act(action:'send'|'acknowledge'|'withdraw') {
    if (busy) return;
    const send=ref.current?.prepare(action);
    if (!send) return;
    const message=action==='send' && picked?c[picked]+' · '+c.confirm:action==='acknowledge'?c.meaning:c.confirm;
    Alert.alert(c[action],message,[
      {text:t('Go back'),style:'cancel'}, {text:c[action],onPress:()=>void send()},
    ]);
  }
  return <View style={{gap:9,padding:14,backgroundColor:colors.sage,borderRadius:12}}>
    <Text style={s.subhead}>{c.title}</Text>
    {!plan && <Text style={s.muted}>{c.help}</Text>}
    {notice && <Text accessibilityLiveRegion="polite" style={s.text}>{c[notice]}</Text>}
    {m && <>
      <Text accessibilityLiveRegion="polite" style={s.label}>{m.active?c.farmer+' · '+c[m.response]:c.empty}</Text>
      {m.active && <Text style={s.muted}>{date(m.submitted,'time')}</Text>}
      {m.requested && <>
        <Text style={s.label}>{m.acknowledged?c.seen+' · '+date(m.acknowledged,'time'):c.pending}</Text>
        {!plan && <Text style={s.muted}>{c.meaning}</Text>}
        {!!followupNotice && <Text style={s.text} accessibilityLiveRegion="polite">{r[followupNotice]}</Text>}
        {plan && <View style={{gap:10,padding:8,backgroundColor:'#fff',borderRadius:12}}>
          <Text style={s.subhead}>{r.title}</Text>
          <Text style={s.label} accessibilityLiveRegion="polite">{resolutionLabel(plan,lang,date)}</Text>
          {!!plan.step && <Text style={s.text}>{(plan.stage==='reopened'?r.previous+' · ':'')+r[plan.step]}</Text>}
          <Text style={s.muted}>{date(plan.updated,'time')}</Text>
          {dateRequest()}
          <Text style={s.muted}>{plan.resolve?r.reply:r.help}</Text>
          {plan.report && <Button label={r.report} disabled={busy || !!step || !!due || !!preferred} onPress={()=>followup('report')}/>}
          {!plan.plan && !plan.dateRequest?.keep && deadlineComparison()}
          {plan.plan && <>
            <Text style={s.label}>{r.choose}</Text>
            {resolutionSteps.map((key:string)=>
              <Button key={key} label={r[key]} selected={step===key} tone={step===key?'primary':'secondary'}
                disabled={busy || !!preferred} onPress={()=>ref.current?.selectStep(key)}/>)}
            {!plan.dateRequest?.keep && deadlineComparison()}
            <Select label={r.due+(guide?' ('+g.tasks+')':'')} value={due || ''} disabled={busy || !!preferred} translateOptions={false}
              options={[{value:'',label:r.date},...plan.dates.map((value:string,i:number)=>({value,label:deadlineOption(guide,i,date(value))}))]}
              onChange={value=>ref.current?.selectDue(value)}/>
            <Button label={r.plan} disabled={busy || !!preferred || !resolutionRequest(plan,'plan',step,due)} onPress={()=>followup('plan')}/>
          </>}
          {plan.resolve && <Button label={r.resolve} disabled={busy || !!picked} onPress={()=>followup('resolve')}/>}
          {plan.reopen && <Button label={r.reopen} tone="secondary" disabled={busy || !!picked} onPress={()=>followup('reopen')}/>}
        </View>}
      </>}
      {m.choices.length>0 && <>
        <Text style={s.label}>{m.active?c.change:c.choose}</Text>
        {m.choices.map((key:string)=>
          <Button key={key} label={c[key==='follow_up'?'request':key]} selected={picked===key}
            tone={picked===key?'primary':'secondary'} disabled={busy || !!preferred} onPress={()=>ref.current?.choose(key)}/>)}
        <Button label={c.send} disabled={busy || !picked} onPress={()=>act('send')}/>
      </>}
      {m.withdraw && <Button label={c.withdraw} tone="secondary" disabled={busy || !!picked || !!preferred} onPress={()=>act('withdraw')}/>}
      {m.acknowledge && <Button label={c.acknowledge} disabled={busy} onPress={()=>act('acknowledge')}/>}
    </>}
    {notice!=='loading' && notice!=='saving' && notice!=='stale' &&
      <RefreshSource reload={()=>ref.current?.refresh()} disabled={busy} />}
  </View>;
}
