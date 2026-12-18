import { choices, topics } from '../../public/assets/fieldlens-study.js';
import { evaluateQuestions } from './study.js';

const columns=['order','subject','lang','topic','detail','first','second','resolution'];
export function calibrate(examples) {
  if(!Array.isArray(examples) || !examples.length) throw Error('Expected a non-empty JSON array.');
  const rows=[],orders=new Set();
  let agreements=0,unresolved=0;
  examples.forEach((row,index)=>{
    if(!row || Object.keys(row).some(k=>!columns.includes(k)) ||
       !Number.isSafeInteger(row.order) || row.order<1 || orders.has(row.order) ||
       !Number.isSafeInteger(row.subject) || row.subject<1 ||
       !['en','fil','ceb'].includes(row.lang) || !topics.includes(row.topic) ||
       !['short','medium','long'].includes(row.detail) ||
       !choices.includes(row.first) || !choices.includes(row.second) ||
       (row.resolution!=null && !choices.includes(row.resolution)))
      throw Error('Invalid coded row '+(index+1)+'. See the Phase 13 protocol.');
    orders.add(row.order);
    const match=row.first===row.second;
    if(match && row.resolution!=null && row.resolution!==row.first)
      throw Error('A resolution conflicts with agreement at row '+(index+1));
    if(match) agreements++;
    else if(row.resolution==null) unresolved++;
    rows.push({...row,best:match?row.first:row.resolution});
  });
  const farmers=new Set(rows.map(r=>r.subject)).size;
  return {examples:rows.length,farmers,agreements,unresolved,
    evaluation:unresolved?null:evaluateQuestions(rows.sort((a,b)=>a.order-b.order))};
}
