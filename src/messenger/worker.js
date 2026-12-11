import { messengerRpc } from './routes.js';
import { linkToken, sendMessage } from './meta.js';
import { workflow } from './workflow.js';

function limit(text, length) {
  const characters = [...text];
  return characters.length > length ? characters.slice(0, length - 1).join('') + '…' : text;
}

export function metaMessage(config, payload) {
  if (payload.notice) {
    return metaMessage(config, { text: 'CropWatch demo · ' + payload.reference + ' has an update.',
      button: ['Open report', '/incidents/' + payload.notice] });
  }
  if (payload.shared) {
    const label = { question: 'Staff question', update: 'Staff update', message: 'Staff reply' }[payload.kind];
    return { text: limit('CropWatch demo · ' + label + '\n' + payload.body, 1750) + '\n'
      + config.origin + '/conversations?id=' + payload.thread };
  }
  const quick = payload.quick?.length ? { quick_replies: payload.quick.map(([title, value]) => ({
    content_type: 'text', title: limit(title, 20), payload: value,
  })) } : {};
  if (!payload.button) return { text: limit(payload.text, 1900), ...quick };
  const [title, path] = payload.button;
  const link = path.startsWith('/messenger/connect#event=')
    ? '/messenger/connect#link=' + linkToken(config.secret, path.split('=')[1]) : path;
  return { attachment: { type: 'template', payload: { template_type: 'button',
    text: limit(payload.text, 620), buttons: [{ type: 'web_url', title: limit(title, 20), url: config.origin + link }],
  } }, ...quick };
}

export function createMessengerWorker(config, clients, { rpc = messengerRpc(clients), transport = fetch } = {}) {
  const respond = workflow(config, clients, rpc, transport);
  async function finish(job, result) {
    await rpc('finish', { p_id: job.id, p_claim: job.claim, p_status: result.status,
      p_mid: result.mid ?? null, p_delay: Math.max(result.delay || 0, result.status === 'retry' ? 2 ** job.attempts * 5 : 0) });
  }
  async function inbound(job) {
    const args = { p_id: job.id, p_claim: job.claim };
    const state = await rpc('context', args);
    if (!state) return;
    const apply = ({ change, reply }) => rpc('apply', { ...args, p_actor: state.actor, p_change: { ...change, expected_role: state.role }, p_reply: reply });
    try {
      const action = await respond(job, state);
      try {
        await apply(action);
      } catch (error) {
        if (error.status !== 409 || action.change.kind !== 'submit_report') throw error;
        const newState = await rpc('context', args);
        if (newState?.actor !== state.actor || newState.role !== state.role) throw error;
        await apply({ change: { kind: 'none' }, reply: { text: 'Open the current draft in CropWatch to confirm the submission.',
          button: ['Open report draft', '/farmer/report?draft=' + action.change.id] } });
      }
    } catch (error) {
      if (![403, 404, 422].includes(error.status)) throw error;
      await apply({ change: { kind: 'none' }, reply: { text: 'CropWatch could not complete this action. Open CropWatch to continue.',
        button: ['Open CropWatch', '/dashboard'] } });
    }
  }
  async function process(direction) {
    const [job] = await rpc('claim', { p_page: config.id, p_direction: direction });
    if (!job) return false;
    try {
      if (direction === 'in') {
        await inbound(job);
      } else {
        const payload = await rpc('prepare', { p_id: job.id, p_claim: job.claim });
        if (payload) await finish(job, await sendMessage(config, job.psid, metaMessage(config, payload), transport));
      }
    } catch {
      // An outbound claim that reached sending must expire to uncertain if its final write failed.
      if (direction === 'in') await finish(job, { status: 'retry' });
      else console.warn('CropWatch could not record a Messenger delivery outcome.');
    }
    return true;
  }
  return { process, prune: () => rpc('prune', { p_page: config.id }) };
}

export function startMessengerWorker(config, clients) {
  const worker = createMessengerWorker(config, clients);
  let running = false;
  let nextPrune = 0;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 8 && await worker.process('in'); i++) { /* Bound each poll. */ }
      for (let i = 0; i < 8 && await worker.process('out'); i++) { /* Bound each poll. */ }
      if (Date.now() >= nextPrune) {
        await worker.prune();
        nextPrune = Date.now() + 60_000;
      }
    } catch {
      console.warn('CropWatch Messenger worker could not reach its queue.');
    } finally {
      running = false;
    }
  }, 750).unref();
  return () => clearInterval(timer);
}
