import { createContext } from '../../src/fieldlens/context.js';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';

// Disposable browser fixture, bound only to loopback. No Supabase credentials.
const port = 3091;
const profile = { id:'00000000-0000-4000-8000-000000000011', full_name:'Local QA Farmer', role:'farmer' };
const shell = fileURLToPath(new URL('../../public/workspace.html',import.meta.url));
const app = express();
app.use(express.json());
const draftKey = '00000000-0000-4000-8000-000000000012';
const stagedId = '00000000-0000-4000-8000-000000000014';
const recoveredId = '00000000-0000-4000-8000-000000000015';
let temporaryOutage = true, version = 0, uploads = 0, reports = 0;
app.get('/farmer/report', (req,res) => res.set('Cache-Control','no-store').sendFile(shell));
app.get('/api/context', (req,res) => res.set('Cache-Control','no-store').json({ profile, language:'en' }));
app.get('/api/barangays', (req,res) => res.json({ barangays:[], submissionKey:'00000000-0000-4000-8000-000000000012' }));
app.get('/api/photo-suggestions', (req,res) => res.json({ crops:['Rice'],available:false }));
const conditions = createContext(async () => null, () => new Date('2026-12-16'));
app.get('/api/fieldlens/context/1630400000', async (req, res) => {
  const data = await conditions('1630400000');
  data.weather = { area:'Caraga', forecast:'Isolated showers <test>', wind:'Light', lowland:'22–33', upland:'20–30',
    humidity:'45–96', wetness:'0–4', issued:new Date(), expires:new Date(Date.now() + 3600000) };
  res.json(data);
});
app.get('/api/session', (req,res) => res.json({ profile }));
app.get('/api/media/stage', (req,res) => {
  if (req.query.scope !== draftKey) return res.status(404).end();
  if (temporaryOutage) { temporaryOutage = false; return res.status(503).json({error:'Uploaded attachments could not be checked. Keep this draft and retry.'}); }
  res.json({ items:[{ id:stagedId, ready:true, original_name:'private.webp', content_type:'image/webp', size_bytes:42 }] });
});
app.put('/api/drafts/' + draftKey, (req,res) => {
  if (req.body.version !== version) return res.status(409).json({error:'Stale revision'});
  res.json({version:++version});
});
app.post('/api/media/stage',multer({limits:{fileSize:4096}}).single('file'), (req,res) => {
  if (req.body.scope_key !== draftKey || req.file?.buffer.toString() !== 'offline-fixture-photo') return res.status(422).end();
  uploads++;
  res.status(201).json({media:{id:recoveredId}});
});
app.post('/api/incidents', (req,res) => {
  if (uploads !== 1 || reports || req.body.submission_key !== draftKey || req.body.draft_version !== version ||
      JSON.stringify(req.body.media_ids) !== JSON.stringify([recoveredId,stagedId])) return res.status(409).end();
  reports++;
  res.status(201).json({report:{id:draftKey, reference_number:'CW-OFFLINE-QA'}});
});
app.get('/api/notifications', (req,res) => res.json({ items:[], pages:1, unread:0 }));
app.use(createApp(readConfig({ APP_ORIGIN:'http://127.0.0.1:' + port })));
app.listen(port,'127.0.0.1');
