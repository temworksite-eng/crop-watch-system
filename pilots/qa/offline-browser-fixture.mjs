import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';

// Disposable browser fixture, bound only to loopback. No Supabase credentials.
const port = 3091;
const profile = { id:'00000000-0000-4000-8000-000000000011', full_name:'Local QA Farmer', role:'farmer' };
const shell = fileURLToPath(new URL('../../public/workspace.html',import.meta.url));
const app = express();
app.get('/farmer/report', (req,res) => res.set('Cache-Control','no-store').sendFile(shell));
app.get('/api/context', (req,res) => res.set('Cache-Control','no-store').json({ profile, language:'en' }));
app.get('/api/barangays', (req,res) => res.json({ barangays:[], submissionKey:'00000000-0000-4000-8000-000000000012' }));
app.get('/api/photo-suggestions', (req,res) => res.json({ crops:['Rice'],available:false }));
app.get('/api/media/stage', (req,res) => res.json({ items:[] }));
app.get('/api/notifications', (req,res) => res.json({ items:[], pages:1, unread:0 }));
app.use(createApp(readConfig({ APP_ORIGIN:'http://127.0.0.1:' + port })));
app.listen(port,'127.0.0.1');
