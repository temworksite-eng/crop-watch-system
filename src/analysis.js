import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpError, mutationData } from './errors.js';
import { InvalidAnalysisImage, MAX_ANALYSIS_BYTES, prepareAnalysisImage } from './analysis-image.js';

const bytes = readFileSync(new URL('../pilots/ai/model/rice-uci-1.json', import.meta.url));
const evaluation = JSON.parse(readFileSync(new URL('../pilots/ai/model/rice-uci-1-evaluation.json', import.meta.url)));
const artifactSha = createHash('sha256').update(bytes).digest('hex');
const model = JSON.parse(bytes);
if (artifactSha !== evaluation.artifact_sha256 || model.version !== evaluation.version) {
  throw new Error('CropWatch analysis artifact does not match its evaluation record.');
}
const candidatePassed = evaluation.suitable_for_field_release === true
  && evaluation.validation.accepted >= 6
  && evaluation.validation.accepted_accuracy >= 0.85
  && evaluation.test.accepted >= 6
  && evaluation.test.accepted_accuracy >= 0.85;
export const modelInfo = Object.freeze({
  name: model.name, version: model.version, sha: artifactSha, mode: 'research',
  suggestions_available: candidatePassed,
});

export const modelBenchmark = Object.freeze({
  version: model.version,
  count: evaluation.test.count,
  accepted: evaluation.test.accepted,
  eligible: candidatePassed,
  classes: model.classes.map((label, i) => ({ label, ...Object.values(evaluation.test.per_class)[i] })),
});

export function researchConfigured(config) {
  return Boolean(config.aiConsent && config.analysisResearchOrigin && config.analysisResearchOrigin === config.origin
    && new URL(config.origin).hostname !== 'cropwatch-caraga.onrender.com');
}

export async function predictRice(bytes) {
  let input;
  try { input = await prepareAnalysisImage(bytes); }
  catch (problem) {
    if (problem instanceof InvalidAnalysisImage) return { state: 'abstained', reason: 'unreadable', quality: [] };
    throw problem;
  }
  if (input.defects.length) return { state: 'abstained', reason: 'image_quality', quality: input.defects };
  const standardized = input.features.map((value, index) => (value - model.mean[index]) / model.scale[index]);
  const logits = model.weights.map((row, index) => (
    (row.reduce((sum, value, column) => sum + value * standardized[column], model.bias[index])) / model.temperature
  ));
  const max = Math.max(...logits);
  const exp = logits.map(value => Math.exp(value - max));
  const sum = exp.reduce((total, value) => total + value, 0);
  const ranked = exp.map((value, index) => ({ label: model.classes[index], confidence: value / sum }))
    .sort((a, b) => b.confidence - a.confidence);
  if (!candidatePassed) return { state: 'abstained', reason: 'validation_gate', quality: [] };
  if (ranked[0].confidence < model.threshold || ranked[0].confidence - ranked[1].confidence < model.minimum_margin) {
    return { state: 'abstained', reason: 'low_confidence', quality: [] };
  }
  return { state: 'suggestions', quality: [], suggestions: ranked.slice(0, 2).filter((row, i) => i === 0 || row.confidence >= 0.15) };
}

async function fetchPrivateImage(service, job) {
  if (!Number.isSafeInteger(job.size_bytes) || job.size_bytes < 1 || job.size_bytes > MAX_ANALYSIS_BYTES
    || !['cropwatch-case-media', 'cropwatch-incident-photos'].includes(job.bucket)) throw new InvalidAnalysisImage();
  const { data, error } = await service.storage.from(job.bucket).createSignedUrl(job.object_path, 45);
  if (error || !data?.signedUrl) throw new HttpError(503, 'Private image retrieval was deferred.');
  const response = await fetch(data.signedUrl, { redirect: 'error', signal: AbortSignal.timeout(10_000), cache: 'no-store' });
  if (!response.ok || !response.body) throw new HttpError(503, 'Private image retrieval was deferred.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_ANALYSIS_BYTES || size > job.size_bytes) throw new InvalidAnalysisImage();
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  if (size !== job.size_bytes) throw new HttpError(503, 'Private image retrieval was incomplete.');
  return Buffer.concat(chunks, size);
}

const rpc = async (service, id, args) => mutationData(await service.rpc(id, args).abortSignal(AbortSignal.timeout(12_000)));
export function registerAnalysisModel(service) {
  return rpc(service, 'cw_analysis_register', {
    p_version: modelInfo.version, p_name: modelInfo.name, p_sha: modelInfo.sha, p_mode: modelInfo.mode, p_field_sha: null,
  });
}

export async function processAnalysisJobs(service, { limit = 10, readImage = fetchPrivateImage } = {}) {
  const totals = { processed: 0, completed: 0, retryOrFailed: 0, discarded: 0 };
  for (let i = 0; i < limit; i++) {
    const job = await rpc(service, 'cw_analysis_claim', { p_version: modelInfo.version, p_sha: modelInfo.sha });
    if (!job) break;
    let output = null;
    try { output = await predictRice(await readImage(service, job)); }
    catch (error) {
      if (error instanceof InvalidAnalysisImage) output = { state: 'abstained', reason: 'unreadable', quality: [] };
    }
    const committed = await rpc(service, 'cw_analysis_finish', {
      p_id: job.id, p_lease: job.lease, p_sha: modelInfo.sha, p_outcome: output,
    });
    totals.processed++;
    totals[committed ? (output ? 'completed' : 'retryOrFailed') : 'discarded']++;
  }
  return totals;
}
