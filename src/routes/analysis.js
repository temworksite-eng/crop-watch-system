import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { modelInfo, researchConfigured } from '../analysis.js';
import { HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { isUuid } from '../validation.js';
import { readCase } from './incidents.js';

export function analysisRoutes(config, requireSession) {
  const router = Router();
  const model = { p_version: modelInfo.version, p_sha: modelInfo.sha };
  const writeLimit = rateLimit({
    windowMs: 60_000, limit: 12, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before sending another analysis request.' },
  });
  const admin = roleRequired('administrator');
  router.get('/incidents/:id/analysis', requireSession, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    const jobs = mutationData(await req.db.rpc('cw_analysis_case', { p_case: id }));
    const available = req.actor.role === 'farmer' && researchConfigured(config)
      && mutationData(await req.db.rpc('cw_analysis_authorized', { p_case: id, ...model }));
    res.json({ jobs, available, ...(available ? { model: modelInfo } : {}) });
  });
  router.post('/incidents/:id/analysis', requireSession, roleRequired('farmer'), writeLimit, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    const photo = req.body?.image_id;
    if (!isUuid(photo)) throw new HttpError(422, 'Choose a report photo.');
    if (!researchConfigured(config)) throw new HttpError(503, 'The rice leaf research pilot is disabled.');
    const job = mutationData(await req.db.rpc('cw_analysis_queue', { p_case: id, p_photo: photo, ...model }));
    res.status(202).json({ id: job });
  });
  router.post('/incidents/:id/analysis/:job/review', requireSession, roleRequired('technician'), writeLimit, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    const { decision, note } = req.body ?? {};
    if (!isUuid(req.params.job) || !['agree', 'correct', 'reject', 'inconclusive'].includes(decision)
      || (note != null && (typeof note !== 'string' || note.length > 500 || /[\x00-\x08\x0b-\x1f\x7f]/.test(note)))) {
      throw new HttpError(422, 'Choose a review decision and enter up to 500 characters.');
    }
    mutationData(await req.db.rpc('cw_analysis_review', {
      p_case: id, p_job: req.params.job, p_decision: decision, p_note: note?.trim() || null,
    }));
    res.sendStatus(204);
  });
  router.get('/field-tools/analysis', requireSession, admin, async (req, res) => {
    const setting = mutationData(await req.db.rpc('cw_analysis_settings', { p_version: modelInfo.version }));
    res.json({ model: modelInfo, setting, configured: researchConfigured(config) });
  });
  router.patch('/field-tools/analysis', requireSession, admin, writeLimit, async (req, res) => {
    const { enabled, rollout, confirmed } = req.body ?? {};
    if (typeof enabled !== 'boolean' || !Number.isInteger(rollout) || rollout < 0 || rollout > 100 || confirmed !== true) {
      throw new HttpError(422, 'Confirm the model pause or rollout percentage.');
    }
    if (enabled && !researchConfigured(config)) throw new HttpError(503, 'Configure the isolated research host first.');
    const setting = mutationData(await req.db.rpc('cw_analysis_settings', {
      p_version: modelInfo.version, p_enabled: enabled, p_rollout: rollout,
    }));
    res.json({ setting });
  });
  return router;
}
