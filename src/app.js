import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { readConfig } from './config.js';
import { HttpError } from './errors.js';
import { createClients } from './supabase.js';
import { dashboardPaths, requireSameOrigin, roleRequired, sessionReader } from './middleware/session.js';
import { authRoutes } from './routes/auth.js';
import { bantayRoutes } from './routes/bantay.js';
import { messengerAccountRoutes, messengerWebhook, runMessengerDelivery } from './messenger.js';
import { profileRoutes } from './routes/profiles.js';
import { accountRoutes } from './routes/accounts.js';
import { incidentRoutes, readCase } from './routes/incidents.js';
import { resumableMediaRoutes } from './routes/resumable-media.js';
import { mediaRoutes } from './routes/media.js';
import { personalRoutes } from './routes/personal.js';
import { draftRoutes, mobileRoutes } from './routes/mobile.js';
import { conversationRoutes, inboxEvents } from './routes/conversations.js';
import { workspaceReturn } from './routes/workspace-return.js';
import { fieldRoutes } from './routes/field-tools.js';
import { dictationRoutes } from './routes/dictation.js';
import { webPushRoutes } from './routes/web-push.js';
import { noticeTarget } from './routes/notice-target.js';
import { normalizePhone } from './contact.js';
import { trackResponseTraffic } from './response-traffic.js';
import { allowedPushPreviews } from './push-preview.js';
import { resources } from '../public/assets/resource-catalog.js';

const release = { version: '2.1.85', androidBuild: 100 };
const androidApk = `CropWatch-Caraga-${release.version}-Build-${release.androidBuild}.apk`;
const androidTag = `android-v${release.version}-build-${release.androidBuild}`;
const androidDownload = `https://github.com/temworksite-eng/crop-watch-system/releases/download/${androidTag}/${androidApk}`;
const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const file = (res, name) => res.sendFile(name, { root: publicRoot });
// Keep the existing classic worker registration and use the same preview list as the senders.
const workerScript = `const allowedPushPreviews = new Set(${JSON.stringify(allowedPushPreviews)});\n`
  + readFileSync(new URL('../public/cropwatch-worker.js', import.meta.url), 'utf8');
const heroAssetVersions = new Map([
  ['/mindanao-field.mp4', '3'],
  ['/mindanao-field.webp', '2'],
  ['/mindanao-field-small.webp', '2'],
  ['/mindanao-field-1440.webp', '2'],
]);

export function createApp(config = readConfig()) {
  const app = express();

  const clients = createClients(config);
  const sessions = sessionReader(config, clients);
  const requireSession = sessions.required;
  const auth = authRoutes(config, clients, sessions);
  const signingKey = config.secretKey
    ? createHash('sha256').update('cropwatch-cookie-signing-v1:').update(config.secretKey).digest('hex') : undefined;

  app.disable('x-powered-by');
  if (config.trustedProxyHops) app.set('trust proxy', config.trustedProxyHops);
  if (process.env.RENDER === 'true') app.use(trackResponseTraffic());
  app.use(compression({
    filter(req, res) {
      const publicAsset = req.originalUrl.startsWith('/assets/');
      const htmlFile = String(res.getHeader('Content-Type') || '').startsWith('text/html');
      return (publicAsset || htmlFile) && !req.headers.range && compression.filter(req, res);
    },
  }));
  app.use((req, res, next) => {
    const dictation = /^\/(?:knowledge|farmer|administrator|technician|incidents|advisories|conversations|notifications|profile|analytics|monitoring|support|cropwatch-offline-report)(?:\/|$)/.test(req.path);
    res.set('Permissions-Policy', `camera=(self), microphone=${dictation ? '(self)' : '()'}, geolocation=(), payment=(), usb=()`);
    next();
  });
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'"], styleSrcAttr: ["'none'"], connectSrc: ["'self'"], workerSrc: ["'self'"],
      objectSrc: ["'none'"], baseUri: ["'none'"], frameSrc: ["'none'"],
      imgSrc: ["'self'", 'blob:', 'data:', 'https://tile.openstreetmap.org'], mediaSrc: ["'self'", 'blob:'],
      formAction: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: config.secure ? [] : null,
    } },
    strictTransportSecurity: config.secure ? undefined : false,
    referrerPolicy: { policy: 'no-referrer' },
  }));
  app.use(cookieParser(signingKey));
  app.use(auth.callbacks);
  const events = inboxEvents();
  const meta = config.messenger;
  const deliver = () => app.locals.delivery?.wake?.();
  app.use('/webhooks/messenger', messengerWebhook(meta, clients?.service, events.notify, deliver));
  app.locals.startMessengerDelivery = () => {
    const stop = runMessengerDelivery(meta, config.origin, clients?.service, events.notify);
    app.locals.delivery = stop;
    return stop;
  };
  app.get('/manifest.webmanifest', (_req,res) => {
    res.type('application/manifest+json');
    file(res,'manifest.webmanifest');
  });
  app.use('/assets', (req, res, next) => {
    // Bump the matching asset URLs when replacing any of the versioned hero media.
    if (req.query.v && req.query.v === heroAssetVersions.get(req.path)) res.set('Cache-Control', 'public, max-age=2592000, immutable');
    next();
  }, express.static(`${publicRoot}assets`, {
    index: false, dotfiles: 'ignore', redirect: false, maxAge: '1h',
    setHeaders: (res, path) => {
      if (/\.(?:css|js|html)$/.test(path)) res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    },
  }));
  app.use(['/coverage', '/monitoring'], (req, res, next) => {
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.get('/version.json', (req, res) => res.set('Cache-Control', 'no-store').json(release));
  app.get('/download/android', (req, res) => res.set('Cache-Control', 'no-store').redirect(302, androidDownload));
  app.get('/cropwatch-worker.js', (req,res) => {
    res.type('application/javascript').set('Cache-Control', 'no-cache').send(workerScript);
  });
  app.get('/cropwatch-offline-report', (req,res) => {
    res.set('Cache-Control', 'no-cache');
    file(res, 'workspace.html');
  });

  const mobile = express.Router();
  mobile.use((req, res, next) => {
    req.mobileBearer = true;
    res.set('Cache-Control', 'private, no-store');
    next();
  }, express.json({ limit: '16kb' }));
  mobile.use(mobileRoutes(config, clients, requireSession));
  const sharedApi = [
    personalRoutes(clients, requireSession, meta?.pageId),
    messengerAccountRoutes(config.messenger, clients?.service, requireSession, events.notify),
    draftRoutes(clients, requireSession), resumableMediaRoutes(clients, requireSession),
    profileRoutes(clients, requireSession), accountRoutes(config, clients, requireSession),
    mediaRoutes(clients, requireSession), incidentRoutes(clients, requireSession, events.notify,
      config.fieldLensReview, config.fieldLensFollowups, config.fieldLensVisits, config.fieldLensComparison, config.fieldLensInvestigations, config.fieldLensKnowledge, config.fieldLensRecovery,
      config.fieldLensStudy, config.fieldLensFraming, config.fieldLensMatchStudy, config.fieldLensQuestionReview,
      config.fieldLensCoach, config.fieldLensReplies, config.fieldLensReplyAssistant, config.fieldLensCaseBrief,
      config.fieldLensNextSteps, config.fieldLensPriorities, config.fieldLensFarmerActions, config.fieldLensAdminDesk, config.fieldLensWeek, config.fieldLensVisitGuide, config.fieldLensVisitTime, config.fieldLensVisitCheckin, config.fieldLensVisitFeedback, config.fieldLensVisitResolution, config.fieldLensVisitTasks, config.fieldLensVisitDeadlines, config.fieldLensDeadlineGuide, config.fieldLensDateRequest, config.fieldLensDateInbox, config.fieldLensPreferredDates, config.fieldLensDateAlternative, config.fieldLensDateSuggestions, config.fieldLensSuggestionReply, config.fieldLensDeclinedDates, config.fieldLensReplacementRequests, config.fieldLensDateReview, config.fieldLensExpiredRequests, config.fieldLensSuggestionCompare, config.fieldLensRequestImpact, config.fieldLensVisitFreeDates, config.fieldLensPreferredWeekdays, config.fieldLensDateShortlist, config.fieldLensDateReference, config.fieldLensEarlierDates, config.fieldLensLighterDates, config.fieldLensDateTaskLimit, config.fieldLensFilterSuggestions, config.fieldLensLocateDate, config.fieldLensNearbyDates, config.fieldLensBrowseNearby, config.fieldLensShortlistSwap, config.fieldLensShortlistPriority, config.fieldLensSchedulePriority, config.fieldLensBackupDates),
    conversationRoutes(clients, requireSession, {
      page: meta?.pageId, events, deliver, assistant: meta?.inbox ? meta : null,
    }),
    bantayRoutes(config.bantayAi, clients?.service, requireSession, meta?.inbox && meta.pageId, config.fieldLensKnowledge),
    fieldRoutes(config, requireSession, clients),
  ];
  mobile.use(...sharedApi);
  mobile.use((req, res) => res.status(404).json({ error: 'This endpoint is unavailable.' }));
  app.use('/api/mobile', mobile);
  app.get('/auth/mobile-confirmation', (req, res) => {
    res.set('Cache-Control', 'no-store').redirect(303, '/mobile-confirmation');
  });
  app.get('/mobile-confirmation', (req, res) => {
    res.set('Cache-Control', 'no-store');
    file(res, 'mobile-confirmation.html');
  });

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, requireSameOrigin(config), express.json({ limit: '16kb' }));
  app.use('/api', auth.router);
  app.use('/api', dictationRoutes(config.dictationKey, requireSession));
  app.use('/api', webPushRoutes(config, clients, requireSession));
  app.use('/api', ...sharedApi);
  app.use('/api', (req, res) => res.status(404).json({ error: 'This endpoint is unavailable.' }));

  app.get('/', (req, res) => file(res, 'index.html'));
  app.get('/open', (_req, res) => file(res, 'open.html'));
  app.get('/sign-in', (req, res) => file(res, 'sign-in.html'));
  if (config.messenger) app.get('/messenger/link', (_req,res) => {
    res.set('Cache-Control', 'no-store');
    file(res, 'messenger-link.html');
  });
  app.get('/register', (req, res) => file(res, 'register.html'));

  for (const [route, name] of [
    ['/forgot-password', 'forgot-password.html'], ['/reset-password', 'reset-password.html'],
    ['/knowledge', 'knowledge.html'], ['/coverage', 'coverage.html'], ['/android', 'android.html'], ['/privacy', 'privacy.html'], ['/terms', 'terms.html'],
  ]) app.get(route, (req, res) => file(res, name));
  app.get('/knowledge/:slug', (req, res, next) => {
    if (!resources.some(({ slug }) => slug === req.params.slug)) return next();
    file(res, 'knowledge-resource.html');
  });

  const protectedPage = (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    return requireSession(req, res, next).catch((error) => {
      if (error.status === 401) {
        const path = req.path.replace(/\/$/, '');
        const destination = path.startsWith('/incidents/') ? { incident: path.split('/')[2] }
          : path === '/farmer/report' ? { draft: req.query.draft }
            : path === '/conversations' ? { conversation: req.query.id } : {};
        const params = new URLSearchParams({ reason: 'session' });
        if (workspaceReturn(destination)) {
          for (const [key, value] of Object.entries(destination)) params.set(key, value);
        } else if (path === '/farmer/report') params.set('next', 'report');
        return res.redirect(303, '/sign-in?' + params);
      }
      next(error);
    });
  };
  app.get('/dashboard', protectedPage, async (req, res) => {
    const preferences = await req.db.from('account_preferences').select('phone').eq('profile_id', req.actor.id).maybeSingle();
    if (preferences.error) throw new HttpError(503, 'CropWatch could not load your contact details. Please try again.');
    if (!normalizePhone(preferences.data?.phone)) return res.redirect(303, '/profile?required=phone');
    const report = req.query.next === 'report' && req.actor.role === 'farmer';
    res.redirect(303, report ? '/farmer/report' : dashboardPaths[req.actor.role]);
  });
  app.get(['/farmer', '/farmer/report', '/farmer/reports'], protectedPage, roleRequired('farmer'),
    (req, res) => file(res, 'workspace.html'));
  app.get('/account', protectedPage, (req,res) => res.redirect(303, '/profile' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')));
  app.get('/profiles/:id', protectedPage, async(req,res) => {
    const { profileCard } = await import('./routes/profiles.js');
    await profileCard(req,req.params.id); file(res,'workspace.html');
  });
  app.get(['/profile', '/notifications', '/support', '/conversations', '/folders'], protectedPage, (req, res) => file(res, 'workspace.html'));
  app.get('/notifications/open/:id', protectedPage, async (req, res) => {
    const target = await noticeTarget(req, config, req.params.id);
    res.redirect(303, target.incident_id ? '/incidents/' + encodeURIComponent(target.incident_id)
      : target.conversation_id ? '/conversations?id=' + encodeURIComponent(target.conversation_id)
      : config.fieldLensAdvisories && target.advisory_id ? '/advisories?id=' + encodeURIComponent(target.advisory_id)
        + '&notice=' + encodeURIComponent(req.params.id)
      : '/notifications');
  });
  app.get(['/administrator', '/administrator/reports', '/administrator/users', '/administrator/audit'],
    protectedPage, roleRequired('administrator'), (req, res) => file(res, 'workspace.html'));
  app.get('/advisories', protectedPage, (_req, res) => config.fieldLensAdvisories
    ? file(res, 'workspace.html') : res.redirect(303, '/notifications'));
  app.get('/administrator/settings', protectedPage, roleRequired('administrator'), (_req, res) => res.redirect(303, '/monitoring'));
  app.get(['/analytics'], protectedPage, roleRequired('administrator', 'technician'), (req, res) => file(res, 'workspace.html'));
  app.get('/monitoring', protectedPage, roleRequired('administrator', 'technician'), (req, res) => file(res, 'workspace.html'));
  app.get(['/technician', '/technician/reports'], protectedPage, roleRequired('technician'), (req, res) => file(res, 'workspace.html'));
  app.get('/incidents/:id', protectedPage, async (req, res) => {
    await readCase(req, req.params.id);
    file(res, 'workspace.html');
  });
  app.use((req, res) => file(res.status(404), 'error.html'));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let problem = error;
    if (error.code === 'LIMIT_FILE_SIZE') problem = ['/api/media/stage', '/api/mobile/media/stage'].includes(req.path)
      ? new HttpError(413, 'Each video must be 20 MB or smaller. Images must be 5 MB or smaller.', { media: 'Choose a smaller attachment.' })
      : new HttpError(413, 'Choose a photo that is 5 MB or smaller.', { photo: 'The selected photo is too large.' });
    else if (error.name === 'MulterError') problem = ['/api/media/stage', '/api/mobile/media/stage'].includes(req.path)
      ? new HttpError(422, 'An attachment could not be read. Check supported formats and retry.', { media: 'Retry the selected attachments from this form.' })
      : new HttpError(422, 'Attach up to three photos and check the form fields.', { photo: 'Choose up to three JPG, PNG or WebP photos.' });
    else if (error.type === 'entity.too.large') problem = new HttpError(413, 'The request is too large.');
    else if (['encoding.unsupported', 'charset.unsupported'].includes(error.type)) problem = new HttpError(415, 'Choose a supported request format.');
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
