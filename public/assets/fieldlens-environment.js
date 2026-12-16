// Shared source links, units and interpretation on web and Android.
export const contextTitle = 'FieldLens · Area conditions';
export const pagasa = 'https://www.pagasa.dost.gov.ph/agri-weather#farm-weather-forecast';
export const worldview = month => 'https://worldview.earthdata.nasa.gov/?v=124.75,7.75,126.75,10.75&l=MODIS_Terra_L3_NDVI_Monthly&t=' + month + '-01';
export const weatherMissing = 'No current bulletin matched this area. Check PAGASA for updates.';
export const contextMissing = 'Area conditions are unavailable. You can continue without them.';
export const greenHelp = 'NDVI measures greenness across the whole area, including forests. Clouds and harvests affect the readings. Check crops in person before drawing conclusions.';
export const accuracyHelp = 'The local model did not beat all three simple forecasts. No estimate is shown.';
export const historyHelp = 'There is too little recent satellite data for an estimate.';
export const modelHelp = 'Past errors compare the model with the best of three simple forecasts. Future errors may be larger.';
export const scaleHelp = 'Darker green means greener vegetation. Grey marks missing data. North is up.';
export const boundaryCredit = 'NAMRIA & PSA · OCHA / Faeldon · CC BY 3.0 IGO';
export const scale = [['#e3ae51','< 0.40'],['#b6cd70','0.4–0.6'],['#4c994e','0.6–0.75'],['#095944','≥ 0.75']];
export function weatherDetails(w) {
  return [
    ['Winds', w.wind], ['Lowland', w.lowland + ' °C'], ['Upland', w.upland + ' °C'],
    ['Relative humidity', w.humidity + '%'], ['Leaf wetness', w.wetness],
  ];
}
export function areaChoices(catalog) {
  const provinces = new Map(catalog.provinces.map(p => [p.code, p.name]));
  return catalog.municipalities.map(c => ({
    value: c.code, label: [c.name, provinces.get(c.provinceCode)].filter(Boolean).join(' · '),
  })).sort((a, b) => a.label.localeCompare(b.label));
}
export function changeInMean([first, last]) {
  if (first.mean === null || last.mean === null) return null;
  const difference = last.mean - first.mean;
  return Math.abs(difference) < 0.0005 ? '0.000' : (difference > 0 ? '+' : '') + difference.toFixed(3);
}
