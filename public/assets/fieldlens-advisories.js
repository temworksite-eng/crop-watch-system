import { questionForSign } from './fieldlens.js';
import { pagasa } from './fieldlens-environment.js';

export const advisoryCrops = ['Rice','Corn','Coconut','Banana','Cacao','Vegetables','Root crops'];
export const supportsAdvisory = crop => advisoryCrops.some(name => name.toLowerCase() === crop?.trim().toLowerCase());
export const requestHelp = 'Send the municipality, crop, reviewed sign and months to authorized technicians. Farmers see a message only after independent approval.';
export const sent = 'Request recorded. Track it in Agricultural advisories.';
export const evidenceHelp = 'Check local conditions and field observations before writing. A reviewed sign cannot confirm a disease or outbreak.';
export const draftHelp = 'Save this as a private draft, then edit it and submit it to another authorized technician for review.';
export const states = { requested:'Awaiting draft', draft:'Draft', review:'Awaiting agricultural review',
  scheduled:'Scheduled', published:'Published', archived:'Archived' };
export const languages = [{value:'en',label:'English'},{value:'fil',label:'Filipino'},{value:'ceb',label:'Cebuano'}];

// The only evidence used in the suggested copy is the reviewed sign. Do not quote
// private observations, group sizes or weather that can expire during approval.
const focus = {
  spots:['Look for marks on the leaves.', 'Tingnan kung may mga batik sa dahon.', 'Tan-awa kon adunay mga mantsa sa dahon.'],
  yellow:['Look for yellowing leaves.', 'Tingnan kung may naninilaw na mga dahon.', 'Tan-awa kon adunay nanilaw nga mga dahon.'],
  holes:['Check the leaves for holes.', 'Tingnan kung may butas ang mga dahon.', 'Susiha kon adunay buslot ang mga dahon.'],
  wilt:['Check for drooping plants.', 'Tingnan kung may nalalantang halaman.', 'Tan-awa kon adunay nalaya nga mga tanom.'],
};
const action = [
  'If you see this change, send a clear photo and the observation date in CropWatch. Check the latest PAGASA forecast before your field visit.',
  'Kung mapansin ito, magpadala ng malinaw na larawan at petsa ng obserbasyon sa CropWatch. Tingnan ang pinakabagong taya ng PAGASA bago pumunta sa bukid.',
  'Kon makita kini, ipadala ang klarong litrato ug petsa sa obserbasyon sa CropWatch. Susiha ang pinakabag-ong panagna sa PAGASA sa dili pa moadto sa uma.',
];

export function localDraft(brief, areaName, language, categories) {
  const i = languages.findIndex(x => x.value === language);
  if (i < 0 || !areaName || !advisoryCrops.includes(brief.crop) || !Object.hasOwn(focus, brief.sign)) return null;
  const title = ['Check your crop','Suriin ang pananim','Susiha ang tanom'][i] + ' · ' + areaName;
  return {
    brief:brief.id, area:brief.area, crop:brief.crop, title, priority:'normal', reference:pagasa,
    category:['Crop health','General notice'].find(name => categories.includes(name)) || '',
    message:[focus[brief.sign][i],questionForSign(brief.sign,language),action[i]].join(' '),
  };
}
