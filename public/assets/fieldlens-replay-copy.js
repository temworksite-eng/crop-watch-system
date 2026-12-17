import { offsetMonth } from './fieldlens-replay.js';

const labels={
  title:['FieldLens · Private pattern replay','FieldLens · Pribadong pagsusuri ng mga padron','FieldLens · Pribadong pagsusi sa mga sumbanan'],
  intro:['Compare two ways to flag changes in reporting. Only administrators can run this check. It sends no notices and leaves case decisions unchanged.',
    'Ihambing ang dalawang paraan ng pagtukoy sa pagbabago ng pag-uulat. Admin lang ang makakapagsuri. Walang ipapadalang abiso o babaguhing desisyon sa kaso.',
    'Itandi ang duha ka paagi sa pagtimaan sa kausaban sa pagreport. Admin lang ang makasusi. Walay ipadalang pahibalo o usbon nga desisyon sa kaso.'],
  method:['How the comparison works','Paano inihahambing','Giunsa pagtandi'],
  definition:['One group covers one month, crop and sign in this area. Each farmer counts once per group. Groups below five farmers stay hidden. A gap never means zero.',
    'Bawat pangkat ay para sa isang buwan, pananim at palatandaan sa lugar. Isang beses lang bibilangin ang bawat magsasaka. Itinatago ang kulang sa lima. Ang puwang ay hindi nangangahulugang sero.',
    'Matag grupo kay usa ka bulan, tanom ug timailhan sa lugar. Kausa lang ihapon ang matag mag-uuma. Gitago ang ubos sa lima. Ang kulang nga datos dili pasabot nga sero.'],
  rules:['Monthly flags a doubling of farmers since the previous month. Seasonal flags a doubling of the share of reviewed farmers with that sign for the crop, compared with the same month last year. Both seasonal months need reviews across all four parts of the month.',
    'Buwanang tuntunin ang pagdoble ng bilang ng magsasaka mula noong nakaraang buwan. Pana-panahon ang pagdoble ng bahagdan ng mga nasuring magsasaka na may palatandaan sa pananim kumpara sa parehong buwan noong nakaraang taon. Dapat may pagsusuri sa apat na bahagi ng parehong buwan.',
    'Binulan ang pagdoble sa ihap sa mga mag-uuma gikan sa miaging bulan. Sa panahon, tan-awon kon midoble ang bahin sa nasusi nga mga mag-uuma nga may timailhan sa tanom kumpara sa samang bulan sa miaging tuig. Kinahanglan ang pagsusi sa upat ka bahin sa duha ka bulan.'],
  meaning:['Use the first eligible field check per farmer in the following month. At least five checks from different farmers and a majority are needed for a verdict. Agreement supports the visible sign. It cannot establish a rise in disease or its cause.',
    'Gamit ang unang angkop na inspeksiyon bawat magsasaka sa sumunod na buwan. Kailangan ang limang magkakaibang magsasaka at mayorya para sa pasya. Ang tugma ay suporta sa nakikitang palatandaan lang. Hindi nito mapapatunayan ang pagdami ng sakit o ang sanhi.',
    'Gamita ang unang angay nga pagsusi matag mag-uuma sa sunod nga bulan. Kinahanglan ang lima ka lainlaing mag-uuma ug kadaghanan para sa resulta. Ang pagkatakdo mosuporta sa timailhan lang. Dili kini makapamatuod sa pagdaghan sa sakit o hinungdan.'],
  practice:['Try fictional data','Subukan ang halimbawang datos','Sulayi ang pananglitan'],
  example:['Practice only · Fictional groups','Pagsasanay lang · Kathang-isip na mga pangkat','Pagbansay lang · Hinimo nga mga grupo'],
  close:['Clear results','Alisin ang resulta','Hawani ang resulta'],
  area:['City or municipality','Lungsod o munisipalidad','Dakbayan o munisipyo'],
  window:['Months compared','Mga buwang ihahambing','Mga bulan nga itandi'],
  scope:['Records included','Mga kasamang tala','Mga apil nga tala'],
  confirm:['Review permission','Suriin ang pahintulot','Susiha ang pagtugot'],
  permission:['I confirm that the office has permission to use the listed review and field records in this area for this period. CropWatch records my account, area, period and time of confirmation.',
    'Kinukumpirma kong may pahintulot ang opisina na gamitin ang mga tala ng pagsusuri at inspeksiyon sa lugar at panahong ito. Itatala ng CropWatch ang aking account, lugar, panahon at oras ng pagkumpirma.',
    'Gikumpirma nako nga gitugotan ang opisina sa paggamit sa mga tala sa pagsusi sa maong lugar ug panahon. Itala sa CropWatch ang akong account, lugar, panahon ug oras sa pagkumpirma.'],
  run:['Confirm and run replay','Kumpirmahin at suriin','Kumpirmaha ug susiha'],
  cancel:['Cancel','Kanselahin','Kanselahon'],
  busy:['Checking past reviews…','Sinusuri ang mga tala…','Gisusi ang mga tala…'],
  retry:['Try again','Subukang muli','Sulayi pag-usab'],
  error:['Replay unavailable. Check your connection and retry.','Hindi mabuksan ang pagsusuri. Tingnan ang koneksiyon at subukang muli.','Dili maablihan ang pagsusi. Susiha ang koneksyon ug sulayi pag-usab.'],
  stale:['The period changed. Refresh analytics and confirm the new dates.','Nagbago ang panahon. I-refresh ang analytics at kumpirmahin ang bagong petsa.','Nausab ang panahon. I-refresh ang analytics ug kumpirmaha ang bag-ong petsa.'],
  empty:['No eligible groups here. Each month, crop and sign needs at least five distinct farmers with reviews.',
    'Walang kwalipikadong pangkat. Kailangan ng limang magkakaibang magsasakang may pagsusuri sa bawat buwan, pananim at palatandaan.',
    'Walay igo nga grupo. Kinahanglan og lima ka lainlaing mag-uuma nga adunay pagsusi matag bulan, tanom ug timailhan.'],
  paired:['Groups comparable by both rules','Mga pangkat na maihahambing sa dalawang tuntunin','Mga grupo nga matandi sa duha ka paagi'],
  noPair:['Too little shared history to compare rules. Inspect each available month below.','Kulang ang tala para maihambing ang mga tuntunin. Tingnan ang mga buwan sa ibaba.','Kulang ang tala aron itandi ang mga paagi. Susiha ang mga bulan sa ubos.'],
  monthly:['Monthly count','Buwanang bilang','Binulang ihap'],
  seasonal:['Seasonal share','Pana-panahong bahagdan','Bahin sa panahon'],
  flags:['Flagged groups','Mga natukoy na pangkat','Gitiman-an nga mga grupo'],
  useful:['Supported flags with a verdict','Mga tugmang pangkat na may pasya','Nagtakdo nga mga grupo nga may resulta'],
  unscored:['Flags without a verdict','Walang pasya','Walay resulta'],
  missed:['Supported groups left unflagged','May suporta ngunit hindi natukoy','Gisuportahan nga wala matimaani'],
  noScore:['No verdicts for flags','Walang pasya sa mga natukoy','Walay resulta sa gitiman-an'],
  focus:['Crop and planting period','Pananim at panahon ng pagtatanim','Tanom ug panahon sa pagtanom'],
  focusHint:['Choose review months using your local planting calendar. The dates refer to photo reviews.','Piliin ang buwan ng pagsusuri ayon sa lokal na kalendaryo ng pagtatanim. Ang petsa ay para sa pagsusuri ng larawan.','Pilia ang mga bulan sumala sa lokal nga kalendaryo sa pagtanom. Ang mga petsa mao ang pagsusi sa litrato.'],
  all:['All crops','Lahat ng pananim','Tanang tanom'],
  crop:['Crop','Pananim','Tanom'],
  from:['First review month','Unang buwan ng pagsusuri','Unang bulan sa pagsusi'],
  through:['Last review month','Huling buwan ng pagsusuri','Kataposang bulan sa pagsusi'],
  filtered:['No groups match this selection.','Walang katugmang pangkat.','Walay grupo nga nagtugma.'],
  reset:['Reset filters','I-reset ang mga filter','I-reset ang mga filter'],
  inspect:['Inspect a group','Suriin ang pangkat','Susihon ang grupo'],
  rise:['Flag for review','Itala para sa pagsusuri','Timan-i aron susihon'],
  steady:['Below doubling threshold','Hindi umabot sa doble','Wala moabot sa doble'],
  missing:['Comparison withheld · missing or below five','Hindi maihambing · kulang o wala pang lima','Dili matandi · kulang o ubos sa lima'],
  gap:['Seasonal comparison withheld · gaps in review coverage','Walang pana-panahong paghahambing · may puwang sa pagsusuri','Walay pagtandi sa panahon · may kulang sa pagsusi'],
  farmers:['Farmers with this sign','Mga magsasakang may palatandaang ito','Mga mag-uuma nga adunay timailhan'],
  portion:['Share of farmers reviewed for this crop','Bahagi ng mga magsasakang nasuri para sa pananim','Bahin sa mga mag-uuma nga nasusi sa tanom'],
  field:['Following month’s field checks','Mga inspeksiyon sa sumunod na buwan','Pagsusi sa sunod nga bulan'],
  support:['Most checks agreed with the sign and photos.','Tugma ang karamihan sa palatandaan at mga larawan.','Nagtakdo ang kadaghanan sa timailhan ug litrato.'],
  different:['Most checks differed from the sign or photos.','Iba ang karamihan sa palatandaan o mga larawan.','Lahi ang kadaghanan sa timailhan o litrato.'],
  split:['Checks were evenly split. No verdict.','Patas ang resulta. Walang pasya.','Tabla ang resulta. Walay hukom.'],
  unknown:['No verdict. Fewer than five farmers had eligible field checks.','Walang pasya. Kulang sa lima ang magsasakang may angkop na inspeksiyon.','Walay resulta. Ubos sa lima ang mag-uuma nga may angay nga pagsusi.'],
};

export function replayCopy(lang){
  const i=['en','fil','ceb'].indexOf(lang);
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[i]??values[0]]));
}

const share=(n,total)=>n+' / '+total+' ('+(100*n/total).toFixed(1)+'%)';

export function comparisonCards(data,c){
  if(!data.paired)return [];
  return ['monthly','seasonal'].map(rule=>{
    const {flags,checked,supported,missed}=data[rule];
    return {title:c[rule],label:c.useful,value:checked?share(supported,checked):c.noScore,
      percent:checked?Math.round(100*supported/checked):null,
      lines:[c.flags+' · '+flags,c.unscored+' · '+(flags-checked),c.missed+' · '+missed]};
  });
}

export function detailCards(row,c){
  const status=flag=>flag===null?c.missing:flag?c.rise:c.steady;
  const then=offsetMonth(row.month,-12);
  return [
    {title:c.monthly,lines:[c.farmers,offsetMonth(row.month,-1)+' · '+(row.previous??'—')+'   →   '+row.month+' · '+row.current,
      status(row.monthly)]},
    {title:c.seasonal,lines:[c.portion,then+' · '+(row.annual?share(row.annual,row.annualReporters):'—'),
      row.month+' · '+share(row.current,row.reporters),row.annual && row.seasonal===null?c.gap:status(row.seasonal)]},
    {title:c.field+' · '+offsetMonth(row.month,1),lines:[c[row.verdict]]},
  ];
}
