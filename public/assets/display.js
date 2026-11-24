const key = 'cropwatch.display.v1';
let prefs = {motion:true,sound:false}, audio;
try { const data=JSON.parse(localStorage.getItem(key)||'{}');prefs={motion:data.motion!==false,sound:data.sound===true}; } catch {}
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
export const motionAllowed=()=>prefs.motion && !reduced.matches && navigator.connection?.saveData!==true;
function reflect() {document.documentElement.dataset.motion=motionAllowed()?'on':'off';window.dispatchEvent(new Event('cropwatch-display'));}
reduced.addEventListener('change',reflect);reflect();
export function mountDisplay(host) {
  host.innerHTML='<fieldset><legend>Display and sound on this device</legend><label><input type="checkbox" data-motion> Field animation</label> <label><input type="checkbox" data-sound> Navigation sounds</label></fieldset>';
  for(const name of ['motion','sound']) {
    const input=host.querySelector('[data-'+name+']');input.checked=prefs[name];
    input.onchange=()=>{prefs[name]=input.checked;try{localStorage.setItem(key,JSON.stringify(prefs));}catch{} reflect();};
  }
}
document.addEventListener('click', e=>{
  if(!e.isTrusted || !prefs.sound) return;
  const target=e.target.closest?.('a,button');if(!target || !target.querySelector('svg') || target.disabled) return;
  try {
    audio ||= new AudioContext();
    if(audio.state==='suspended') void audio.resume().catch(()=>{});
    const osc=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime;
    osc.frequency.value=640;gain.gain.setValueAtTime(.025,start);gain.gain.exponentialRampToValueAtTime(.001,start+.055);
    osc.connect(gain);
    if(audio.createStereoPanner){const pan=audio.createStereoPanner(),box=target.getBoundingClientRect();
      pan.pan.value=Math.max(-.65,Math.min(.65,2*(box.x+box.width/2)/innerWidth-1));gain.connect(pan);pan.connect(audio.destination);}
    else gain.connect(audio.destination);
    osc.onended=()=>{ osc.disconnect();gain.disconnect(); };osc.start();osc.stop(start+.06);
  }catch{}
});
