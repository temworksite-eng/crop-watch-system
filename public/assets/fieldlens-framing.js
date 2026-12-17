// Shared protocol, wording and summary arithmetic for web and Android.
export const framingRoot='/fieldlens/framing';
export const enrollment={action:'start',protocol:'framing-v1'};
export const ratings=['yes','no','unsure'];
export const sequence=guidedFirst=>guidedFirst?['reference','guided','ordinary']:['reference','ordinary','guided'];
export const shot=(photo,ms)=>({photo,ms:Math.max(1,Math.min(1800000,Math.round(ms)))});
export const seconds=ms=>(ms/1000).toFixed(1)+' s';
export const photoUrl=photo=>'data:image/jpeg;base64,'+photo;

export function submission(trial,shots){
  const body=new FormData();
  body.append('trial',trial);
  for(const mode of ['reference','ordinary','guided']){
    body.append(mode+'Photo',shots[mode].photo);
    if(mode!=='reference') body.append(mode,String(shots[mode].ms));
  }
  return body;
}

const labels={
  title:['FieldLens · Repeat photos','FieldLens · Pag-ulit ng larawan','FieldLens · Pag-usab sa litrato'],
  about:['Optional · Compare camera guides','Opsyonal · Ihambing ang mga gabay sa kamera','Opsyonal · Itandi ang mga giya sa kamera'],
  invite:['Help us test whether a grid makes repeat photos easier to compare. Take three new photos of the same plant. Your assigned technician can see small copies for up to 7 days, until review or withdrawal. Only group results appear to admins.',
    'Tulungan kaming subukan kung mas madaling ihambing ang mga larawan gamit ang grid. Kumuha ng tatlong bagong larawan ng iisang halaman. Makikita ng nakatalagang tekniko ang maliliit na kopya hanggang 7 araw, hanggang masuri o bawiin. Resulta lang ng grupo ang makikita ng admin.',
    'Tabangi mi pagsulay kon mas sayon itandi ang mga litrato gamit ang grid. Pagkuha og tulo ka bag-ong litrato sa samang tanom. Makita sa gitahasan nga teknisyan ang gagmay nga kopya hangtod 7 ka adlaw, hangtod masusi o bawion. Resulta lang sa grupo ang makita sa admin.'],
  privacy:['We keep capture times, marker fit and ratings linked to this case until you withdraw. Participation is separate from other studies and will leave your report and service unchanged.',
    'Itatabi ang tagal ng pagkuha, pagkapuwesto ng marker at mga marka kasama ng kasong ito hanggang bawiin mo. Hiwalay ito sa ibang pag-aaral. Walang magbabago sa ulat o serbisyo mo.',
    'Tipigan ang gidugayon, pagkapuwesto sa marker ug mga grado niini nga kaso hangtod bawion nimo. Lahi kini sa ubang pagtuon. Walay mausab sa imong report o serbisyo.'],
  join:['I agree · Start photo set','Pumapayag ako · Simulan ang mga larawan','Mosugot ko · Sugdi ang mga litrato'],
  setup:['Place Marker 23 flat to the left of one leaf, at the same depth. Keep the marker and leaf still for all three photos. Avoid faces, addresses and personal details.',
    'Ilagay ang Marker 23 sa kaliwa ng dahon, sa parehong antas. Huwag galawin ang dahon at marker sa tatlong larawan. Iwasan ang mukha, tirahan at personal na detalye.',
    'Ibutang ang Marker 23 sa wala sa dahon, sa samang lebel. Ayaw lihoka ang marker ug dahon sa tulo ka litrato. Likayi ang mga nawong, adres ug personal nga detalye.'],
  marker:['View marker 23','Tingnan ang marker 23','Tan-awa ang marker 23'],
  print:['Print the marker or show it on another screen.','I-print ang marker o ipakita sa ibang screen.','I-print ang marker o ipakita sa laing screen.'],
  download:['Download marker 23','I-download ang marker 23','I-download ang marker 23'],
  local:['Photos stay here until you send the set. Leaving this screen discards unsent photos.',
    'Dito muna ang mga larawan hanggang ipadala mo. Mawawala ang hindi pa naipadala kung aalis ka rito.',
    'Dinhi lang ang mga litrato hangtod ipadala nimo. Mawala ang wala pa mapadala kon mogawas ka.'],
  reference:['Reference','Batayan','Basihan'],
  ordinary:['Ordinary camera','Karaniwang kamera','Kasagarang kamera'],
  guided:['Marker-guided camera','Kamerang may gabay ng marker','Kamera nga gigiyahan sa marker'],
  initial:['Include the marker and center the leaf. Remember the view.','Isama ang marker at isentro ang dahon. Tandaan ang kuha.','Iapil ang marker ug isentro ang dahon. Hinumdomi ang kuha.'],
  repeat:['Move the phone away, then match the reference as closely as you can.','Ilayo muna ang telepono, saka gayahin ang unang kuha.','Ipalayo una ang telepono, dayon sunda ang unang kuha.'],
  grid:['Use the grid if it appears. You can still take the photo without a grid.','Gamitin ang grid kung lumitaw. Maaari pa ring kumuha kahit wala ito.','Gamita ang grid kon makita. Makakuha gihapon bisan walay grid.'],
  take:['Take photo','Kumuha ng larawan','Pagkuha og litrato'],
  again:['Start photos over','Ulitin ang mga larawan','Usba ang mga litrato'],
  submit:['Send photo set','Ipadala ang mga larawan','Ipadala ang mga litrato'],
  waiting:['Sent for review. Your report is unchanged.','Naipadala na para suriin. Walang pagbabago sa ulat.','Napadala na aron susihon. Walay kausaban sa report.'],
  fit:['Marker and grid fit the guided photo.','Kasya ang marker at grid sa may gabay na larawan.','Haom ang marker ug grid sa gigiyahang litrato.'],
  miss:['Grid fit unconfirmed. This attempt still counts.','Hindi nakumpirma ang grid. Kasama pa rin ang pagsubok na ito.','Wala makumpirma ang grid. Apil gihapon kini nga pagsulay.'],
  done:['Review saved. Study photos removed.','Naitala ang pagsusuri. Inalis ang mga larawan sa pag-aaral.','Natipigan ang pagsusi. Gitangtang ang mga litrato sa pagtuon.'],
  expired:['Review time ended. Withdraw to remove this entry and start again.','Tapos na ang oras ng pagsusuri. Bawiin para alisin ito at makapagsimula muli.','Nahuman na ang oras sa pagsusi. Bawion aron matangtang ug makasugod pag-usab.'],
  inactive:['The case or assignment changed. This set is closed.','Nagbago ang kaso o pagtatalaga. Sarado na ito.','Nausab ang kaso o pagtahas. Sirado na kini.'],
  withdraw:['Withdraw from this study','Bawiin ang paglahok sa pag-aaral','Bawion ang pag-apil sa pagtuon'],
  sure:['Erase this photo set, its timings and ratings?','Burahin ang mga larawan, oras at marka nito?','Papason ang mga litrato, oras ug grado niini?'],
  erase:['Erase study entry','Burahin ang tala sa pag-aaral','Papasa ang tala sa pagtuon'],
  cancel:['Cancel','Kanselahin','Kanselahon'],
  review:['For each repeat, can you compare the same area of the plant with the reference? Consider angle, scale and focus. Save once. This does not change the case.',
    'Sa bawat ulit, maihahambing ba ang parehong bahagi ng halaman sa unang kuha? Tingnan ang anggulo, laki at linaw. Isang beses lang i-save. Walang magbabago sa kaso.',
    'Sa matag pag-usab, matandi ba ang samang bahin sa tanom sa unang kuha? Tan-awa ang anggulo, gidak-on ug katin-aw. Kausa lang itipig. Walay mausab sa kaso.'],
  large:['Larger photos','Mas malaking larawan','Mas dagkong litrato'],
  side:['Side by side','Magkatabi','Magkatapad'],
  pair:['Repeat','Ulit','Giusab'],
  yes:['Yes','Oo','Oo'], no:['No','Hindi','Dili'], unsure:['Unsure','Hindi tiyak','Dili sigurado'],
  save:['Save both ratings','Itala ang dalawang marka','Itipig ang duha ka grado'],
  expires:['Review by','Suriin bago ang','Susihon sa dili pa'],
  queue:['Photo sets to review','Mga larawang susuriin','Mga litrato nga susihon'],
  empty:['No sets awaiting review.','Walang naghihintay na larawan.','Walay litrato nga naghulat.'],
  results:['Framing results','Resulta ng pagkuha','Resulta sa pagkuha'],
  pending:['Results appear after reviews for 5 different farmers.','Lalabas ang resulta matapos suriin ang kuha ng 5 magkakaibang magsasaka.','Makita ang resulta human masusi ang kuha sa 5 ka lainlaing mag-uuma.'],
  farmers:['Farmers','Magsasaka','Mag-uuma'], sets:['Reviewed sets','Nasuring pangkat ng larawan','Nasusi nga hugpong sa litrato'],
  comparable:['Comparable','Maihahambing','Matandi'],
  alignment:['Marker and grid fit','Pagkasya ng marker at grid','Pagkahaom sa marker ug grid'],
  median:['Median capture time','Medyan ng tagal ng pagkuha','Medyan sa gidugayon sa pagkuha'],
  paired:['Comparable within the same set','Maihahambing sa iisang pangkat','Matandi sulod sa samang hugpong'],
  both:['Both','Pareho','Duha'], neither:['Neither rated yes','Walang oo','Walay oo'],
  onlyGuided:['Guided only','May gabay lang','Giya lang'], onlyOrdinary:['Ordinary only','Karaniwan lang','Kasagaran lang'],
  delta:['Median time difference · guided minus ordinary','Medyan ng diperensiya sa oras · may gabay bawas karaniwan','Medyan sa diperensiya sa oras · gigiyahan minus kasagaran'],
  note:['Reviewed sets only. Unsure counts separately. Grid fit measures framing only.','Mga nasuri lang. Hiwalay ang hindi tiyak. Pagkakasya lang ang sinusukat ng grid.','Mga nasusi lang. Lahi ang dili sigurado. Pagkahaom lang ang gisukod sa grid.'],
  refresh:['Refresh','I-refresh','I-refresh'],
  error:['Could not confirm the change. Refresh to check the study or retry.','Hindi nakumpirma ang pagbabago. I-refresh para tingnan o subukang muli.','Wala makumpirma ang kausaban. I-refresh o sulayi pag-usab.'],
  distinct:['Use three different camera photos. Start photos over.','Gumamit ng tatlong magkaibang larawan. Ulitin ang pagkuha.','Gamita ang tulo ka lainlaing litrato. Usba ang pagkuha.'],
  camera:['Allow camera access on this device and try again.','Payagan ang kamera sa device at subukang muli.','Tugoti ang kamera sa device ug sulayi pag-usab.'],
};
export function framingCopy(lang){
  const index=['en','fil','ceb'].indexOf(lang);
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[index]??values[0]]));
}
export function instruction(c,mode){
  return mode==='reference'?c.initial:c.repeat+(mode==='guided'?' '+c.grid:'');
}
export function framingCards(data,c){
  if(data.pending) return [{title:c.results,lines:[c.pending]}];
  const {pairs,ordinary,guided,both}=data;
  const fraction=n=>n+' / '+pairs+' ('+(100*n/pairs).toFixed(1)+'%)';
  return [
    {title:c.results,lines:[c.sets+' · '+pairs+'   /   '+c.farmers+' · '+data.farmers]},
    ...['ordinary','guided'].map(mode=>{
      const {yes,unsure,ms,aligned}=data[mode];
      return {title:c[mode],lines:[c.comparable+' · '+fraction(yes),c.no+' · '+(pairs-yes-unsure)+'   /   '+c.unsure+' · '+unsure,
        c.alignment+' · '+fraction(aligned),c.median+' · '+seconds(ms)]};
    }),
    {title:c.paired,lines:[c.onlyGuided+' · '+(guided.yes-both)+'   /   '+c.onlyOrdinary+' · '+(ordinary.yes-both),
      c.both+' · '+both+'   /   '+c.neither+' · '+data.neither,c.delta+' · '+seconds(data.deltaMs),c.note]},
  ];
}
