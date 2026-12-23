import { pinSymbol } from '../../public/assets/report-pin.js';
/** Public basemap resources only. Account requests and credentials stay in native code. */
export function mapDocument(origin: string, language: 'en' | 'fil' | 'ceb' = 'en', translate: (text: string) => string = text => text) {
  const labels = JSON.stringify({
    map: translate('Philippines reporting map'), loading: translate('Loading the street map…'),
    mapError: translate('Street map could not load. Use the reports list or retry.'),
    tilesError: translate('Street map tiles are unavailable. Your reports list remains available.'),
    open: translate('View report'), zoomIn: translate('Zoom in'), zoomOut: translate('Zoom out'),
  }).replace(/</g, '\\u003c');
  const host=new URL(origin).origin;
  if(!/^https:\/\//.test(host) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/.test(host)) throw new Error('Invalid map resource origin.');
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline' ${host};style-src 'unsafe-inline' ${host};img-src data: ${host} https://tile.openstreetmap.org;connect-src 'none';base-uri 'none';form-action 'none'">
<link rel="stylesheet" href="${host}/assets/vendor/leaflet/leaflet.css">
<link rel="stylesheet" href="${host}/assets/vendor/leaflet/MarkerCluster.css">
<style>html,body,#map{height:100%;width:100%;margin:0;background:#eaf0e9;font:14px system-ui,sans-serif}.leaflet-container{font-family:inherit}.case-pin,.case-cluster{color:#235937;filter:drop-shadow(0 2px 3px #123d3855)}.case-pin.waiting{color:#ac791c}.leaflet-popup-content{line-height:1.5}.leaflet-popup-content strong,.leaflet-popup-content span{display:block;overflow-wrap:anywhere}.leaflet-popup-content button{margin-top:8px;min-height:42px;border:0;border-radius:8px;padding:8px 14px;color:white;background:#235937;font:600 14px system-ui}.leaflet-control-attribution{font-size:10px}.leaflet-control-zoom a{width:44px!important;height:44px!important;line-height:44px!important}#map-status{position:absolute;z-index:900;bottom:28px;left:10px;right:10px;padding:10px;border-radius:10px;background:#fffefaed;color:#233e2e;pointer-events:none}#map-status[hidden]{display:none}</style></head><body>
<div id="map" role="application"></div><p id="map-status" role="status"></p>
<script src="${host}/assets/vendor/leaflet/leaflet.js"></script><script src="${host}/assets/vendor/leaflet/leaflet.markercluster.js"></script>
<script>
(function(){
const send=value=>window.ReactNativeWebView?.postMessage(JSON.stringify(value));
const status=document.getElementById('map-status');
const labels=${labels};
document.getElementById('map').setAttribute('aria-label',labels.map);
status.textContent=labels.loading;
if(!window.L){status.textContent=labels.mapError;send({type:'error'});return;}
const map=L.map('map',{zoomControl:false,scrollWheelZoom:true,attributionControl:true}).fitBounds([[4.4,116],[21.4,127]]);
L.control.zoom({zoomInTitle:labels.zoomIn,zoomOutTitle:labels.zoomOut}).addTo(map);
let failures=0,first=true;
const tile=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{minZoom:4,maxZoom:18,updateWhenIdle:true,keepBuffer:0,detectRetina:false,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'});
tile.on('loading',()=>{failures=0;});tile.on('tileerror',()=>{failures++;});tile.on('load',()=>{status.hidden=!failures;status.textContent=labels.tilesError;send({type:failures?'tiles-error':'loaded'});});tile.addTo(map);
const singlePin=${JSON.stringify(pinSymbol(false))};
const groupPin=${JSON.stringify(pinSymbol(true))};
function makePin(count){
 if(!Number.isSafeInteger(count)||count<2)return singlePin;
 return {...groupPin,html:groupPin.html.replace('</text>',(count>999?'999+':count)+'</text>')};
}
const layer=L.markerClusterGroup({showCoverageOnHover:false,maxClusterRadius:35,iconCreateFunction:c=>L.divIcon({className:'case-cluster',...makePin(c.getChildCount())})}).addTo(map);
let points=[];
function receive(event){
 let input;try{input=JSON.parse(event.data);}catch{return;}
 if(input?.type==='fit'){if(points.length)map.fitBounds(points,{padding:[35,35],maxZoom:12});return;}
 if(input?.type==='philippines'){map.fitBounds([[4.4,116],[21.4,127]]);return;}
 if(input?.type!=='markers'||!Array.isArray(input.items))return;
 layer.clearLayers();points=[];
 input.items.slice(0,500).forEach(item=>{
  const {id,latitude:lat,longitude:lng}=item;
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)||!Number.isFinite(lat)||!Number.isFinite(lng)||lat<4||lat>22||lng<116||lng>128)return;
  points.push([lat,lng]);
  const content=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('span'),open=document.createElement('button');
  title.textContent=item.reference;detail.textContent=item.crop+' · '+(item.statusLabel||item.status);open.textContent=input.openLabel||labels.open;open.onclick=()=>send({type:'open',id});content.append(title,detail,open);
  const marker=L.marker([lat,lng],{title:String(item.reference),keyboard:true,icon:L.divIcon({className:'case-pin'+(['Submitted','Under Review'].includes(item.status)?' waiting':''),...makePin()})});
  marker.bindPopup(content);marker.on('click',()=>send({type:'select',id}));layer.addLayer(marker);
 });
 if(first&&points.length){map.fitBounds(points,{padding:[45,45],maxZoom:11});first=false;}
}
window.addEventListener('message',receive);document.addEventListener('message',receive);
window.addEventListener('resize',()=>map.invalidateSize());send({type:'ready'});
})();</script></body></html>`;
}
