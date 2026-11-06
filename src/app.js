import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { readConfig } from './config.js';
import { HttpError } from './errors.js';
import { createClients } from './supabase.js';
import { dashboardPaths, requireSameOrigin, roleRequired, sessionRequired } from './middleware/session.js';
import { authRoutes } from './routes/auth.js';
import { incidentRoutes, readCase } from './routes/incidents.js';

const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const file = (res, name) => res.sendFile(name, { root: publicRoot });

export function createApp(config = readConfig()) {
  const app = express();
  const clients = createClients(config);
  const requireSession = sessionRequired(config, clients);

  app.disable('x-powered-by');
  if (config.secure) app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], imgSrc: ["'self'", 'blob:', 'data:'],
      formAction: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: config.secure ? [] : null,
    } },
    strictTransportSecurity: config.secure ? undefined : false,
    referrerPolicy: { policy: 'no-referrer' },
  }));
  app.use(cookieParser());
  app.use('/assets', express.static(`${publicRoot}assets`, { index: false, maxAge: '1h' }));
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, requireSameOrigin(config), express.json({ limit: '16kb' }));
  app.use('/api', authRoutes(config, clients, requireSession));
  app.use('/api', incidentRoutes(clients, requireSession));
  app.use('/api', (req, res) => res.status(404).json({ error: 'This endpoint is unavailable.' }));

  app.get('/', (req, res) => file(res, 'index.html'));
  app.get('/sign-in', (req, res) => file(res, 'sign-in.html'));
  app.get('/register', (req, res) => file(res, 'register.html'));

  const protectedPage = (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    return requireSession(req, res, next).catch((error) => {
      if (error.status === 401) {
        const suffix = /^\/farmer\/report\/?$/.test(req.path) ? '&next=report' : '';
        return res.redirect(303, `/sign-in?reason=session${suffix}`);
      }
      next(error);
    });
  };
  app.get('/dashboard', protectedPage, (req, res) => {
    const report = req.query.next === 'report' && req.actor.role === 'farmer';
    res.redirect(303, report ? '/farmer/report' : dashboardPaths[req.actor.role]);
  });
  app.get(['/farmer', '/farmer/report', '/farmer/reports'], protectedPage, roleRequired('farmer'),
    (req, res) => file(res, 'workspace.html'));
  app.get('/administrator', protectedPage, roleRequired('administrator'), (req, res) => file(res, 'workspace.html'));
  app.get('/technician', protectedPage, roleRequired('technician'), (req, res) => file(res, 'workspace.html'));
  app.get('/incidents/:id', protectedPage, async (req, res) => {
    await readCase(req, req.params.id);
    file(res, 'workspace.html');
  });
  app.use((req, res) => file(res.status(404), 'error.html'));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let problem = error;
    if (error.code === 'LIMIT_FILE_SIZE') problem = new HttpError(413, 'Choose a photo that is 5 MB or smaller.', { photo: 'The selected photo is too large.' });
    else if (error.name === 'MulterError') problem = new HttpError(422, 'Attach at most one photo and check the form fields.', { photo: 'Choose a single JPG, PNG or WebP photo.' });
    else if (error.type === 'entity.too.large') problem = new HttpError(413, 'The request is too large.');
    else if (error.type === 'entity.parse.failed' || error instanceof URIError) problem = new HttpError(400, 'CropWatch could not read this request.');
    else if (!(error instanceof HttpError)) {
      console.error('CropWatch request failed', error.name, error.code || '');
      problem = new HttpError(500, 'Something went wrong. Please try again.');
    }
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(problem.status).json({ error: problem.message, fields: problem.fields });
    }
    file(res.status(problem.status), 'error.html');
  });
  return app;
}
