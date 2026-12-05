import { translations } from './translations.js';
const languages=['en','fil','ceb'];
let selected='en';
try { const saved=localStorage.getItem('cropwatch:language'); if(languages.includes(saved))selected=saved; } catch { /* unavailable storage */ }
const entries=new Map(translations.map(([en,fil,ceb])=>[en,{en,fil,ceb}]));
const reverse=new Map();for(const [en,values] of entries)for(const value of Object.values(values))reverse.set(value,en);
export const getLanguage=()=>selected;
export function tr(text, language=selected) {
  const source=entries.has(String(text))?String(text):(reverse.get(String(text))||String(text));
  if(entries.has(source))return entries.get(source)[language]||source;
  const patterns=[
    [/^(\d+) reports · Page (\d+) of (\d+)$/, ['{1} reports · Page {2} of {3}','{1} ulat · Pahina {2} sa {3}','{1} ka report · Panid {2} sa {3}']],
    [/^(\d+) records · Page (\d+) of (\d+)$/, ['{1} records · Page {2} of {3}','{1} tala · Pahina {2} sa {3}','{1} ka tala · Panid {2} sa {3}']],
    [/^Uploading file (\d+) of (\d+)… (\d+)%$/, ['Uploading file {1} of {2}… {3}%','Ina-upload ang file {1} sa {2}… {3}%','Gi-upload ang file {1} sa {2}… {3}%']],
    [/^Enter 3 to ([\d,]+) characters\.$/, ['Enter 3 to {1} characters.','Gumamit ng 3 hanggang {1} character.','Paggamit og 3 hangtod {1} ka karakter.']],
    [/^Use ([\d,]+) characters or fewer\.$/, ['Use {1} characters or fewer.','Gumamit ng hindi hihigit sa {1} character.','Paggamit og {1} ka karakter o mas gamay.']],
    [/^Notifications, (\d+) unread$/, ['Notifications, {1} unread','Mga abiso, {1} hindi pa nababasa','Mga pahibalo, {1} wala pa mabasa']],
  ];
  for(const [pattern,values] of patterns){const match=source.match(pattern);if(match)return values[languages.indexOf(language)].replace(/\{(\d+)\}/g,(_,n)=>match[Number(n)]);}
  const independent=source.match(/^(.*) \(independent city\)$/);
  if(independent && language!=='en')return independent[1]+(language==='fil'?' (malayang lungsod)':' (independenteng dakbayan)');
  const matchPlace=source.match(/^PSGC match: (.+)\. The map uses the approximate barangay area\.$/);
  if(matchPlace && language!=='en')return language==='fil'?`Tugma sa PSGC: ${matchPlace[1]}. Tinatayang lugar ng barangay ang ginagamit sa mapa.`:`Tugma sa PSGC: ${matchPlace[1]}. Gibanabanang lugar sa barangay ang gigamit sa mapa.`;
  const verifyPlace=source.match(/^Use “(.+)” for verification$/);
  if(verifyPlace && language!=='en')return language==='fil'?`Gamitin ang “${verifyPlace[1]}” para sa beripikasyon`:`Gamita ang “${verifyPlace[1]}” alang sa pagberipika`;
  for (const ending of ['Your text and uploaded attachments are kept for retry in this browser.','Your entries are still here. Retry from this form with the same draft. If you reopen a saved draft, reattach your unuploaded files when asked. Check My Reports if you are unsure whether it was sent.']) {
    if(source.endsWith(' '+ending))return tr(source.slice(0,-ending.length-1),language)+' '+tr(ending,language);
  }
  if(source.startsWith('← '))return '← '+tr(source.slice(2),language);
  if(/^CW-\d+ · /.test(source)){const split=source.indexOf(' · ');return source.slice(0,split+3)+tr(source.slice(split+3),language);}
  return source;
}
const textSources=new WeakMap(),attributeSources=new WeakMap();
function excluded(element){return element?.closest('script,style,textarea,code,pre,[data-user-content],[data-no-translate]');}
function translateText(node){
  if(excluded(node.parentElement)||!node.nodeValue.trim())return;
  const previous=textSources.get(node), value=node.nodeValue;
  const source=previous&&value===previous.last?previous.source:value;
  if(node.parentElement?.tagName==='OPTION'&&!node.parentElement.hasAttribute('value'))node.parentElement.setAttribute('value',node.parentElement.value);
  const content=source.trim(),result=source.replace(content,tr(content));
  textSources.set(node,{source,last:result});if(result!==value)node.nodeValue=result;
}
function translateAttributes(element){
  if(excluded(element))return;
  const old=attributeSources.get(element)||{};
  for(const name of ['aria-label','placeholder','title','alt']){
    if(!element.hasAttribute(name))continue;
    const value=element.getAttribute(name),previous=old[name];const source=previous&&value===previous.last?previous.source:value;
    const result=tr(source);old[name]={source,last:result};if(result!==value)element.setAttribute(name,result);
  }
  attributeSources.set(element,old);
}
export function translateInterface(root){
  if(typeof document==='undefined'||!root)return;
  if(root.nodeType===3){translateText(root);return;}
  if(root.nodeType===1)translateAttributes(root);
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  while(walker.nextNode()){if(walker.currentNode.nodeType===3)translateText(walker.currentNode);else translateAttributes(walker.currentNode);}
}
export function setLanguage(language){
  if(!languages.includes(language))return;
  selected=language;try{localStorage.setItem('cropwatch:language',language);}catch{}
  if(typeof document!=='undefined'){
    document.documentElement.lang=language;document.documentElement.dataset.language=language;translateInterface(document.body);
    for(const control of document.querySelectorAll('[data-interface-language]')) {
      if (control.type === 'radio') control.checked = control.value === language; else control.value = language;
    }
    for(const tag of document.querySelectorAll('[data-language-tag]'))tag.textContent=language==='en'?'EN':language==='fil'?'FIL':'CEB';
    dispatchEvent(new CustomEvent('cropwatch:language',{detail:language}));
  }
}
export function initializeLanguage(context){
  let language=context.language||selected;
  if(context.profile){try{language=localStorage.getItem('cropwatch:language:'+context.profile.id)||language;}catch{}}
  else language=selected;
  setLanguage(language);
}
export function applyLanguageLocally(language, profile) {
  setLanguage(language);
  if (profile) {
    try { localStorage.setItem('cropwatch:language:' + profile.id, language); } catch {}
  }
}
export async function saveLanguage(language, profile){
  applyLanguageLocally(language, profile);
  if(profile){
    const response=await fetch('/api/account/language',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({language})});
    if(!response.ok)throw new Error('The language is saved on this device. Account language could not be updated.');
  }
}
if(typeof document!=='undefined'){
  document.documentElement.lang=selected;
  const begin=()=>{
    translateInterface(document.body);
    new MutationObserver(records=>{
      for(const record of records){
        if(record.type==='characterData')translateText(record.target);
        else if(record.type==='attributes')translateAttributes(record.target);
        else for(const node of record.addedNodes)translateInterface(node);
      }
    }).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','placeholder','title','alt']});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',begin,{once:true});else begin();
}
