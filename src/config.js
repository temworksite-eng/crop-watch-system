import { readMessengerConfig } from './messenger.js';
import { browserPushConfig } from './web-push.js';

const facebookPageHosts = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.com']);
const facebookSections = new Set(['events', 'groups', 'help', 'login', 'marketplace', 'messages', 'pages', 'people', 'reel', 'settings', 'share', 'watch']);

function messengerContact(value = '') {
  const input = value.trim();
  let page = input.replace(/^@/, '');
  if (input.includes('/')) {
    const url = URL.parse(input.includes('://') ? input : 'https://' + input);
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const handle = url.pathname.match(/^\/([^/]+)\/?$/)?.[1];
    if (url.hostname === 'm.me') {
      page = handle;
    } else if (facebookPageHosts.has(url.hostname)) {
      const directoryId = url.pathname.match(/^\/(?:pages|people)\/[^/]+\/(\d+)\/?$/)?.[1];
      if (handle === 'profile.php') {
        const id = url.searchParams.get('id');
        page = /^\d+$/.test(id) ? id : null;
      } else {
        page = directoryId || (handle?.endsWith('.php') ? null : handle);
      }
    } else if (['messenger.com', 'www.messenger.com'].includes(url.hostname)) {
      page = url.pathname.match(/^\/t\/([^/]+)\/?$/)?.[1];
    } else {
      return null;
    }
  }
  if (!page || !/^[a-z\d]+(?:\.[a-z\d]+)*$/i.test(page) || page.length > 80 || page === 'profile.php'
      || facebookSections.has(page.toLowerCase())) return null;
  return 'https://m.me/' + page;
}

function bantayAiConfig(env) {
  if (env.CROPWATCH_BANTAY_AI_FREE !== '1') return null;
  const relay = env.CROPWATCH_BANTAY_RELAY_URL?.trim();
  const secret = env.CROPWATCH_BANTAY_RELAY_SECRET?.trim();
  if (relay || secret) {
    const url = URL.parse(relay ?? '');
    return url?.protocol === 'https:' && url.hostname.endsWith('.workers.dev')
      && url.pathname === '/infer' && !url.username && !url.password
      && !url.port && !url.search && !url.hash && /^[a-f\d]{64}$/.test(secret ?? '')
      ? { relayUrl: url.href, relaySecret: secret } : null;
  }
  const account = env.CROPWATCH_BANTAY_CF_ACCOUNT_ID?.trim();
  const token = env.CROPWATCH_BANTAY_CF_TOKEN?.trim();
  return /^[a-f\d]{32}$/i.test(account ?? '') && token ? { account, token } : null;
}

export function readConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  const origin = new URL(env.APP_ORIGIN || `http://localhost:${port}`);
  const secure = origin.protocol === 'https:';
  if (!secure && (origin.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))) {
    throw new Error('APP_ORIGIN must use HTTPS outside localhost.');
  }
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('APP_ORIGIN must contain only the protocol, host and optional port.');
  }

  const supabaseUrl = env.SUPABASE_URL?.trim();
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  const ready = Boolean(supabaseUrl && !supabaseUrl.includes('YOUR_CROPWATCH_PROJECT') && publishableKey && secretKey);
  if (env.NODE_ENV === 'production' && (!secure || !ready)) {
    throw new Error('Set an HTTPS APP_ORIGIN and the dedicated Supabase credentials before starting in production.');
  }

  if (ready) {
    const database = new URL(supabaseUrl);
    const localDatabase = !secure && ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname);
    if (database.origin !== supabaseUrl.replace(/\/$/, '') || (database.protocol !== 'https:'
        && !(database.protocol === 'http:' && localDatabase))) {
      throw new Error('SUPABASE_URL must use an HTTPS origin outside local development.');
    }
  }
  const proxyValue = env.CROPWATCH_TRUST_PROXY_HOPS ?? (env.RENDER === 'true' ? '1' : '0');
  if (!/^[0-2]$/.test(proxyValue)) throw new Error('CROPWATCH_TRUST_PROXY_HOPS must be 0, 1 or 2.');
  const trustedProxyHops = Number(proxyValue);
  const facebook = ready && env.ENABLE_FACEBOOK_AUTH === '1';
  const messenger = readMessengerConfig(env, ready);
  if (messenger && env.CROPWATCH_MESSENGER_INBOX === '1') messenger.inbox = true;
  const bantayAi = bantayAiConfig(env);
  if (messenger) {
    messenger.assisted = env.CROPWATCH_ASSISTED_MESSENGER === '1';
    messenger.ai = bantayAi;
  }
  const fieldLensReview = env.CROPWATCH_FIELDLENS_REVIEW === '1';
  const fieldLensCoach = fieldLensReview && env.CROPWATCH_FIELDLENS_COACH === '1'
    ? (env.CROPWATCH_FIELDLENS_STUDY === '1' ? 'non-rice' : 'all') : false;
  const fieldLensReplies = Boolean(fieldLensCoach) && env.CROPWATCH_FIELDLENS_REPLIES === '1';
  const fieldLensReplyAssistant = fieldLensReplies && env.CROPWATCH_FIELDLENS_REPLY_ASSISTANT === '1';
  const fieldLensInvestigations = fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' &&
    env.CROPWATCH_FIELDLENS_INVESTIGATIONS === '1';
  const fieldLensVisitDeadlines = fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' &&
    env.CROPWATCH_FIELDLENS_VISIT_FEEDBACK === '1' && env.CROPWATCH_FIELDLENS_VISIT_RESOLUTION === '1' &&
    env.CROPWATCH_FIELDLENS_VISIT_TASKS === '1' && env.CROPWATCH_FIELDLENS_WEEK === '1' &&
    env.CROPWATCH_FIELDLENS_VISIT_DEADLINES === '1';
  const fieldLensDeadlineGuide = fieldLensVisitDeadlines && env.CROPWATCH_FIELDLENS_DEADLINE_GUIDE === '1';
  const fieldLensDateRequest = fieldLensDeadlineGuide && env.CROPWATCH_FIELDLENS_DATE_REQUEST === '1';
  const fieldLensDateInbox = fieldLensDateRequest && env.CROPWATCH_FIELDLENS_DATE_INBOX === '1';
  const fieldLensPreferredDates = fieldLensDateInbox && env.CROPWATCH_FIELDLENS_PREFERRED_DATES === '1';
  const fieldLensDateAlternative = fieldLensPreferredDates && env.CROPWATCH_FIELDLENS_DATE_ALTERNATIVE === '1';
  const fieldLensDateSuggestions = fieldLensDateAlternative && env.CROPWATCH_FIELDLENS_DATE_SUGGESTIONS === '1';
  const fieldLensSuggestionReply = fieldLensDateSuggestions && env.CROPWATCH_FIELDLENS_SUGGESTION_REPLY === '1';
  const fieldLensDeclinedDates = fieldLensSuggestionReply && env.CROPWATCH_FIELDLENS_DECLINED_DATES === '1';
  const fieldLensReplacementRequests = fieldLensDeclinedDates && env.CROPWATCH_FIELDLENS_REPLACEMENT_REQUESTS === '1';
  const fieldLensDateReview = fieldLensReplacementRequests && env.CROPWATCH_FIELDLENS_DATE_REVIEW === '1';
  const fieldLensExpiredRequests = fieldLensDateReview && env.CROPWATCH_FIELDLENS_EXPIRED_REQUESTS === '1';
  const fieldLensSuggestionCompare = fieldLensExpiredRequests && env.CROPWATCH_FIELDLENS_SUGGESTION_COMPARE === '1';
  const fieldLensRequestImpact = fieldLensSuggestionCompare && env.CROPWATCH_FIELDLENS_REQUEST_IMPACT === '1';
  const fieldLensVisitFreeDates = fieldLensRequestImpact && env.CROPWATCH_FIELDLENS_VISIT_FREE_DATES === '1';
  const fieldLensPreferredWeekdays = fieldLensVisitFreeDates && env.CROPWATCH_FIELDLENS_PREFERRED_WEEKDAYS === '1';
  const fieldLensDateShortlist = fieldLensPreferredWeekdays && env.CROPWATCH_FIELDLENS_DATE_SHORTLIST === '1';
  const fieldLensDateReference = fieldLensDateShortlist && env.CROPWATCH_FIELDLENS_DATE_REFERENCE === '1';
  const fieldLensEarlierDates = fieldLensDateReference && env.CROPWATCH_FIELDLENS_EARLIER_DATES === '1';
  const fieldLensLighterDates = fieldLensEarlierDates && env.CROPWATCH_FIELDLENS_LIGHTER_DATES === '1';
  const fieldLensDateTaskLimit = fieldLensLighterDates && env.CROPWATCH_FIELDLENS_DATE_TASK_LIMIT === '1';
  const fieldLensFilterSuggestions = fieldLensDateTaskLimit && env.CROPWATCH_FIELDLENS_FILTER_SUGGESTIONS === '1';
  const fieldLensLocateDate = fieldLensFilterSuggestions && env.CROPWATCH_FIELDLENS_LOCATE_DATE === '1';
  const fieldLensNearbyDates = fieldLensLocateDate && env.CROPWATCH_FIELDLENS_NEARBY_DATES === '1';
  const fieldLensBrowseNearby = fieldLensNearbyDates && env.CROPWATCH_FIELDLENS_BROWSE_NEARBY === '1';
  const fieldLensShortlistSwap = fieldLensBrowseNearby && env.CROPWATCH_FIELDLENS_SHORTLIST_SWAP === '1';
  const fieldLensShortlistPriority = fieldLensShortlistSwap && env.CROPWATCH_FIELDLENS_SHORTLIST_PRIORITY === '1';
  const fieldLensSchedulePriority = fieldLensShortlistPriority && env.CROPWATCH_FIELDLENS_SCHEDULE_PRIORITY === '1';
  const fieldLensPatterns = fieldLensReview && env.CROPWATCH_FIELDLENS_PATTERNS === '1';
  const fieldLensAdvisories = fieldLensPatterns && env.CROPWATCH_FIELDLENS_ADVISORIES === '1';
  return {
    port, origin: origin.origin, secure, trustedProxyHops, ready, supabaseUrl, publishableKey, secretKey, facebook,
    facebookLinking: facebook && env.ENABLE_FACEBOOK_LINKING === '1',
    messenger,
    messengerUrl: messengerContact(env.CROPWATCH_MESSENGER_PAGE),
    fieldLensKnowledge: env.CROPWATCH_FIELDLENS_KNOWLEDGE === '1',
    fieldLensContext: env.CROPWATCH_FIELDLENS_CONTEXT !== '0',
    fieldLensReview, fieldLensPatterns, fieldLensAdvisories,
    fieldLensCoach,
    fieldLensReplies,
    fieldLensReplyAssistant,
    fieldLensTrends: fieldLensReplyAssistant && env.CROPWATCH_FIELDLENS_EVIDENCE === '1' &&
      env.CROPWATCH_FIELDLENS_TRENDS === '1',
    fieldLensEvidence: fieldLensReplyAssistant && env.CROPWATCH_FIELDLENS_EVIDENCE === '1',
    fieldLensCaseBrief: fieldLensReplyAssistant && env.CROPWATCH_FIELDLENS_CASE_BRIEF === '1',
    fieldLensPriorities: fieldLensReview && env.CROPWATCH_FIELDLENS_PRIORITIES === '1',
    fieldLensWeek: fieldLensReview && env.CROPWATCH_FIELDLENS_WEEK === '1',
    fieldLensAdminDesk: fieldLensReview && env.CROPWATCH_FIELDLENS_ADMIN_DESK === '1',
    fieldLensFarmerActions: fieldLensReview && env.CROPWATCH_FIELDLENS_NEXT_STEPS === '1' &&
      env.CROPWATCH_FIELDLENS_FARMER_ACTIONS === '1',
    fieldLensNextSteps: fieldLensReview && env.CROPWATCH_FIELDLENS_NEXT_STEPS === '1',
    fieldLensResearch: fieldLensReview && env.CROPWATCH_FIELDLENS_RESEARCH === '1',
    fieldLensPilot: fieldLensReview && env.CROPWATCH_FIELDLENS_RESEARCH === '1' &&
      env.CROPWATCH_FIELDLENS_STUDY === '1' && env.CROPWATCH_FIELDLENS_PILOT === '1',
    fieldLensStudy: fieldLensReview && env.CROPWATCH_FIELDLENS_STUDY === '1',
    fieldLensQuestionReview: fieldLensReview && env.CROPWATCH_FIELDLENS_STUDY === '1' &&
      env.CROPWATCH_FIELDLENS_QUESTION_REVIEW === '1',
    fieldLensFraming: fieldLensReview && env.CROPWATCH_FIELDLENS_FRAMING === '1',
    fieldLensFollowups: fieldLensAdvisories && env.CROPWATCH_FIELDLENS_FOLLOWUPS === '1',
    fieldLensComparison: fieldLensReview && env.CROPWATCH_FIELDLENS_COMPARISON === '1',
    fieldLensMatchStudy: fieldLensReview && env.CROPWATCH_FIELDLENS_COMPARISON === '1' &&
      env.CROPWATCH_FIELDLENS_MATCH_STUDY === '1',
    fieldLensInvestigations,
    fieldLensReplay: fieldLensPatterns && fieldLensInvestigations && env.CROPWATCH_FIELDLENS_REPLAY === '1',
    fieldLensRecovery: fieldLensInvestigations && env.CROPWATCH_FIELDLENS_RECOVERY === '1',
    fieldLensVisits: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1',
    fieldLensVisitTime: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' && env.CROPWATCH_FIELDLENS_VISIT_TIME === '1',
    fieldLensVisitCheckin: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' && env.CROPWATCH_FIELDLENS_VISIT_CHECKIN === '1',
    fieldLensVisitFeedback: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' && env.CROPWATCH_FIELDLENS_VISIT_FEEDBACK === '1',
    fieldLensVisitDeadlines,
    fieldLensDeadlineGuide,
    fieldLensDateRequest,
    fieldLensDateInbox,
    fieldLensPreferredDates,
    fieldLensDateAlternative,
    fieldLensDateSuggestions,
    fieldLensSuggestionReply,
    fieldLensDeclinedDates,
    fieldLensReplacementRequests,
    fieldLensDateReview,
    fieldLensExpiredRequests,
    fieldLensSuggestionCompare,
    fieldLensRequestImpact,
    fieldLensVisitFreeDates,
    fieldLensPreferredWeekdays,
    fieldLensDateShortlist,
    fieldLensDateReference,
    fieldLensEarlierDates,
    fieldLensLighterDates,
    fieldLensDateTaskLimit,
    fieldLensFilterSuggestions,
    fieldLensLocateDate,
    fieldLensNearbyDates,
    fieldLensBrowseNearby,
    fieldLensShortlistSwap,
    fieldLensShortlistPriority,
    fieldLensSchedulePriority,
    fieldLensBackupDates: fieldLensSchedulePriority && env.CROPWATCH_FIELDLENS_BACKUP_DATES === '1',
    fieldLensVisitTasks: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' &&
      env.CROPWATCH_FIELDLENS_VISIT_FEEDBACK === '1' && env.CROPWATCH_FIELDLENS_VISIT_RESOLUTION === '1' &&
      env.CROPWATCH_FIELDLENS_VISIT_TASKS === '1',
    fieldLensVisitResolution: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' &&
      env.CROPWATCH_FIELDLENS_VISIT_FEEDBACK === '1' && env.CROPWATCH_FIELDLENS_VISIT_RESOLUTION === '1',
    fieldLensVisitGuide: fieldLensReview && env.CROPWATCH_FIELDLENS_VISITS === '1' && env.CROPWATCH_FIELDLENS_VISIT_GUIDE === '1',
    pushEnabled: env.CROPWATCH_PUSH_ENABLED === '1' && Boolean(env.EXPO_PUSH_ACCESS_TOKEN?.trim()),
    pushAccessToken: env.EXPO_PUSH_ACCESS_TOKEN?.trim(),
    browserPush: browserPushConfig(env),
    bantayAi,
    dictationKey: env.CROPWATCH_DICTATION_API_KEY?.trim(),
  };
}
