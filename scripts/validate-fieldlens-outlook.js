// Replay the complete publication decision, including validation at each earlier origin.
import { outlook } from '../src/fieldlens/outlook.js';
import history from '../src/fieldlens/data/history.json' with { type:'json' };
import { monthAt } from '../src/fieldlens/providers.js';

const scores = { model:0, persistence:0, previousYear:0, sameMonthAverage:0 };
const eligibility = {};
let predictions = 0, areas = 0;
for (const series of Object.values(history.series)) {
  const status = outlook(series).reason || 'qualified';
  eligibility[status] = (eligibility[status] || 0) + 1;
  let covered = false;
  for (let t = series.length - 12; t < series.length; t++) {
    const past = series.slice(0,t - 1);
    const result = outlook(past);
    if (result.reason || series[t] === null || series[t - 12] === null) continue;
    const sameMonth = past.filter((value, i) => value !== null && (t - i) % 12 === 0);
    const estimates = {
      model: result.value, persistence: past.at(-1), previousYear: series[t - 12],
      sameMonthAverage: sameMonth.reduce((a, b) => a + b, 0) / sameMonth.length,
    };
    for (const [key, value] of Object.entries(estimates)) scores[key] += Math.abs(value - series[t]);
    predictions++;
    covered = true;
  }
  if (covered) areas++;
}
if (!predictions) throw new Error('No comparable predictions');
const meanAbsoluteError = Object.fromEntries(Object.entries(scores).map(([key, total]) => [key, total / predictions]));
const start = monthAt(new Date(history.end + '-01'), -11);
console.log(JSON.stringify({ eligibility, replay: { start, end:history.end, predictions, areas, meanAbsoluteError } }, null, 2));
