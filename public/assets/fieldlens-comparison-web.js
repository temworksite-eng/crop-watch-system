import { api, escapeHtml as safe } from './ui.js';
import { getLanguage, tr } from './i18n.js';
import { comparison as c, comparisonError, comparisonStates, evidenceLabels } from './fieldlens-comparison.js';
import { signs } from './fieldlens-review.js';
import { questionForSign } from './fieldlens.js';

const label = text => safe(tr(text));
const button = (action,text,style='outline') =>
  `<button type="button" class="button ${style}" data-compare="${action}">${label(text)}</button>`;

export function mountPermission(root,id,onChange) {
  const path='/api/incidents/'+encodeURIComponent(id)+'/comparison';
  async function load(body) {
    if (body) onChange?.();
    root.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      const permission=await api(path,body?{method:'PUT',body}:{});
      if (!root.isConnected) return;
      const {allowed,revision}=permission;
      root.innerHTML=`<section class="panel padded lens-compare">
        <h2>${label(c.permission)}</h2><strong role="status">${label(allowed?c.on:c.off)}</strong>
        <p>${label(c.consent)}</p><p class="hint">${label(c.privacy)}</p>
        <div class="button-row">${button('permission',allowed?c.withdraw:c.allow)}${button('refresh',c.refresh,'quiet')}</div>
      </section>`;
      root.querySelector('[data-compare=permission]').onclick=()=>load({allowed:!allowed,revision});
    } catch (error) {
      root.innerHTML=`<section class="panel padded lens-compare"><h2>${label(c.permission)}</h2>
        <p role="alert">${label(comparisonError(error))}</p>${button('refresh',c.refresh)}</section>`;
    }
    root.querySelector('[data-compare=refresh]').onclick=()=>load();
  }
  void load();
}

export function mountComparison(root,base,views,names,guidance,onComparison) {
  const path=base+'/comparison';
  let result, busy=false, index=0;
  function card(match,i) {
    const rating=(yes)=>`<button type="button" class="button outline" data-index="${i}" data-useful="${yes}"
      aria-pressed="${match.useful===yes}">${label(yes?c.yes:c.no)}</button>`;
    return `<article class="lens-match">
      <h4>${i+1} · ${label(signs[match.sign])}</h4>
      <strong>${label(c.similarity)} · ${match.similarity.toFixed(2)} / 1</strong>
      <meter min="0" max="1" value="${match.similarity}" aria-label="${label(c.similarity)}"></meter>
      <p>${label(c.current)} · ${names[match.index]}</p>
      <p>${label(c.earlier)} · ${evidenceLabels(match).map(label).join(' · ')}</p>
      ${views.length===1 && match.pair?`<p>${label(c.angle)}</p>`:''}
      <p><b>${label(c.check)}</b> · ${safe(questionForSign(match.sign,getLanguage()))}</p>
      <span>${label(c.rate)}</span><div class="button-row">${rating(true)}${rating(false)}</div>
      ${typeof match.useful==='boolean'?`<strong role="status">${label(c.rated)} · ${label(match.useful?c.yes:c.no)}</strong>`:''}
    </article>`;
  }
  function draw(error) {
    const matches=result?.matches || [];
    onComparison?.(matches[index]?.sign);
    const picker=matches.length<2?'':`<label class="field">${label(c.choose)}<select data-match>
      ${matches.map((m,i)=>`<option value="${i}" ${i===index?'selected':''}>${i+1} · ${label(signs[m.sign])}</option>`).join('')}
    </select></label>`;
    root.innerHTML=`<h3>${label(c.title)}</h3><p class="hint">${label(c.help)}</p>
      <div class="button-row">${button('search',result?c.again:c.search)}${result?button('clear',c.clear,'quiet'):''}</div>
      <div role="status">${error?label(comparisonError(error)):result?label(comparisonStates[result.state]):''}</div>
      ${result?.partial?`<p class="hint">${label(c.partial)}</p>`:''}
      ${matches.length?`<p>${label(c.caution)}</p>${picker}${card(matches[index],index)}
        ${guidance.map(text=>`<p class="hint">${label(text)}</p>`).join('')}`:''}`;
    const select=root.querySelector('[data-match]');
    if (select) select.onchange=()=>{
      index=Number(select.value);
      draw();
      root.querySelector('[data-match]').focus({preventScroll:true});
    };
    root.querySelector('[data-compare=search]').onclick=()=>run();
    const clear=root.querySelector('[data-compare=clear]');
    if (clear) clear.onclick=()=>{ result=null; draw(); };
    root.querySelectorAll('[data-useful]').forEach(b=>b.onclick=()=>run(result.matches[b.dataset.index],b.dataset.useful==='true'));
  }
  async function run(match,useful) {
    if (busy) return;
    busy=true;
    root.querySelectorAll('button,select').forEach(b=>b.disabled=true);
    if (!match) {
      index=0;
      onComparison?.(null);
      result=null;
      root.innerHTML=`<p role="status">${label(c.loading)}</p>`;
    }
    try {
      if (match) {
        const saved=await api(path+'/feedback',{method:'PUT',body:{views,key:match.key,useful}});
        match.useful=saved.useful;
      } else result=await api(path,{method:'POST',body:{views}});
      if (root.isConnected) draw();
    } catch (error) {
      result=null;
      if (root.isConnected) draw(error);
    } finally {busy=false;}
  }
  draw();
}
