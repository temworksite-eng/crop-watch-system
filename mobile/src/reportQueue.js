/** @typedef {import('./contracts').Draft} Draft */
/** @typedef {import('./contracts').Receipt} Receipt */
/** @typedef {import('./contracts').LocalFile} LocalFile */

/**
 * Save the manifest needed for resumable uploads, checkpoint each staged file locally,
 * then publish the confirmed media IDs. Syncing a draft never submits a report.
 * @param {Draft} original
 * @param {{ persist: (value: Draft) => Promise<void>, saveRevision: (value: Draft) => Promise<number>,
 *   readyFiles: (key: string) => Promise<Set<string>>, upload: (key: string, file: LocalFile) => Promise<string>,
 *   signal: AbortSignal }} effects
 */
async function syncDraftMedia(original, effects) {
  let draft = original;
  /** @param {Partial<Draft>} updates */
  async function save(updates) {
    draft = { ...draft, ...updates };
    await effects.persist(draft);
  }
  const version = await effects.saveRevision(draft);
  await save({ version, pending: draft.files.length > 0 });
  if (!draft.files.length || effects.signal.aborted) return draft;
  const ready = await effects.readyFiles(draft.id);
  for (const item of draft.files) {
    if (effects.signal.aborted) return draft;
    if (item.stageId && ready.has(item.stageId)) continue;
    let stageId;
    try {
      stageId = await effects.upload(draft.id, item);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The attachment upload needs another attempt.';
      await save({ files: draft.files.map(file => file.id === item.id ? { ...file, error: message } : file) });
      // An upload-part conflict can be retried without replacing the entire draft.
      if (error?.status === 409) throw new Error(message, { cause: error });
      throw error;
    }
    await save({ files: draft.files.map(file => file.id === item.id ? { ...file, stageId, error: undefined } : file) });
  }
  if (!effects.signal.aborted) await save({ version: await effects.saveRevision(draft), pending: false,
    files: draft.files.map(file => file.error ? { ...file, error: undefined } : file) });
  return draft;
}

/**
 * Run the durable queue for one report. Each callback performs the actual
 * transport or device write. A retry starts at the last saved file.
 * @param {Draft} original
 * @param {{
 *   persist: (draft: Draft) => Promise<void>,
 *   receipt: (key: string) => Promise<Receipt | undefined>,
 *   saveRevision: (draft: Draft) => Promise<number>,
 *   readyFiles: (key: string) => Promise<Set<string>>,
 *   upload: (key: string, item: LocalFile) => Promise<string>,
 *   send: (draft: Draft) => Promise<Receipt>,
 *   online: () => Promise<boolean>,
 *   announceSubmit: () => void,
 *   signal: AbortSignal
 * }} effects
 */
async function runReportQueue(original, effects) {
  const { persist, receipt, send, online, announceSubmit, signal } = effects;
  /** @type {Draft} */
  let draft = { ...original, status: 'submitting', error: undefined };
  /** @param {Partial<Draft>} updates */
  async function save(updates) {
    draft = { ...draft, ...updates };
    await persist(draft);
  }
  /** @param {Receipt} confirmed */
  async function submitted(confirmed) {
    if (!confirmed?.reference_number) throw new Error('The server has yet to return a report reference. Retry to check its receipt.');
    const analysis = draft.analysis;
    const imageId = analysis && draft.files.find(file => file.id === analysis.fileId)?.stageId;
    await save({
      receipt: confirmed, files: [], pending: false, status: 'submitted', savedAt: new Date().toISOString(),
      ...(analysis?.state === 'prepared' ? { analysis: { ...analysis, imageId, state: imageId ? 'waiting' : 'failed' } } : {}),
    });
  }
  await persist(draft);
  try {
    if (signal.aborted) return;
    const confirmed = await receipt(draft.id);
    if (confirmed) {
      // Replaying the original request asks the server to check its fingerprint.
      if (draft.attempted) return await submitted(await send(draft));
      return save({ status: 'conflict', receipt: confirmed,
        error: 'A report from this draft already exists. Review your saved copy and the submitted report.' });
    }
    await syncDraftMedia(draft, { ...effects, persist: current => save(current) });
    if (signal.aborted) return;
    await save({ attempted: true });
    if (signal.aborted) return;
    announceSubmit();
    await submitted(await send(draft));
  } catch (error) {
    if (signal.aborted) return;
    const problem = /** @type {Error & { status?: number, fields?: Record<string, string> }} */ (error);
    if (problem?.status === 409) {
      const confirmed = await receipt(draft.id).catch(() => undefined);
      return save({
        status: 'conflict', receipt: confirmed,
        error: confirmed ? 'A report already exists for this draft. Review the submitted case and your saved copy.'
          : problem.message,
      });
    }
    const message = error instanceof Error ? error.message : 'The submission did not finish.';
    await save({ status: await online() ? 'failed' : 'waiting',
      error: [message, ...Object.values(problem?.fields || {})].filter(Boolean).join(' ') });
  }
}

module.exports = { runReportQueue, syncDraftMedia };
