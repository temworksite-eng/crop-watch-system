// Forecast a complete future month from observations ending two months before it.
// The immediately preceding month is still in progress at prediction time.
const average = values => values.reduce((a, b) => a + b, 0) / values.length;
const usable = x => Number.isFinite(x) && x >= 0 && x <= 1;

function seasonal(series, target) {
  const values = [];
  for (let i = target - 12; i >= 0; i -= 12) if (usable(series[i])) values.push(series[i]);
  if (values.length < 3) return null;
  values.sort((a, b) => a - b);
  return { mean: average(values), median: (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2 };
}

// Estimate how much a recent departure from the local seasonal norm persists.
// Ridge penalty equivalent to four historical departures of 0.05 NDVI each.
function features(series, target) {
  const norm = seasonal(series, target);
  if (!norm || !usable(series[target - 2])) return null;
  const anomalies = [];
  for (let i = target - 2; i >= target - 4; i--) {
    const prior = seasonal(series, i);
    if (usable(series[i]) && prior) anomalies.push(series[i] - prior.median);
  }
  if (anomalies.length < 2) return null;
  return { ...norm, anomaly: average(anomalies) };
}

export function predict(series, target) {
  const current = features(series, target);
  if (!current) return null;
  let xy = 0, xx = 0.01, count = 0;
  for (let i = 36; i <= target - 2; i++) {
    if (!usable(series[i])) continue;
    const past = features(series, i);
    if (!past) continue;
    xy += past.anomaly * (series[i] - past.median);
    xx += past.anomaly ** 2;
    count++;
  }
  if (count < 48) return null;
  return Math.min(1, Math.max(0, current.median + xy / xx * current.anomaly));
}

export function outlook(series) {
  const value = predict(series, series.length + 1);
  if (value === null) return { reason: 'coverage' };
  const errors = [[], [], [], []];
  for (let t = series.length - 36; t < series.length; t++) {
    if (!usable(series[t]) || !usable(series[t - 12])) continue;
    const estimate = predict(series, t);
    if (estimate === null) continue;
    [estimate, series[t - 2], series[t - 12], seasonal(series, t).mean]
      .forEach((v, i) => errors[i].push(Math.abs(v - series[t])));
  }
  const months = errors[0].length;
  if (months < 24) return { reason: 'history' };
  const [error, ...baselines] = errors.map(average);
  const baseline = Math.min(...baselines);
  if (error >= baseline) return { reason: 'accuracy', months, error, baseline };
  return { value, months, error, baseline };
}
