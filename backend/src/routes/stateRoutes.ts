import { hasServiceToken } from '../auth/session.js';
import { config } from '../config/env.js';
import { runAutomation, toggleAutomation } from '../repo/automations.js';
import { loadBootstrapState } from '../repo/bootstrap.js';
import { generateNextDay, regeneratePost } from '../repo/contentEngine.js';
import type { LeadStatus, NavTab, NotificationType } from '../repo/domain.js';
import { addCompetitor, createWeeklyReport } from '../repo/intel.js';
import { queueRender, renderMissingAssets } from '../repo/media.js';
import { deleteLibraryItem, saveUpload, updateLibraryItem } from '../repo/library.js';
import { buyerQueue, decideBuyerAction, recordBuyerResult, runMediaBuyer, setMediaBuyer } from '../repo/mediaBuyer.js';
import {
  approvePost,
  createLead,
  createNotification,
  createProject,
  deleteCompetitor,
  findProject,
  markAllNotificationsRead,
  markNotificationRead,
  updateCampaignNotes,
  updateLeadStatus,
  updateOwnerProfile,
  updatePostCopy,
  updateProject,
  type ProjectFields,
} from '../repo/mutations.js';
import { HttpError, type JsonBody, type Route, type RouteContext } from './http.js';
import { storeOrigin, syncProjectStore } from '../store/storeCatalog.js';
import {
  PLATFORMS,
  optionalBoolean,
  optionalEmail,
  optionalEnum,
  optionalHashtags,
  optionalNumber,
  optionalPhone,
  optionalText,
  optionalUrl,
  requiredEnum,
  requiredText,
  uuidField,
  uuidParam,
} from './validate.js';

const LEAD_STATUSES: LeadStatus[] = ['new', 'contacted', 'qualified', 'demo_booked', 'won', 'lost'];
const NOTIFICATION_TYPES: NotificationType[] = ['content_regenerated', 'human_handoff', 'deal_closed', 'buffer_ready'];
const TABS: NavTab[] = ['overview', 'paid-ads', 'whatsapp-leads', 'content-monitor', 'library', 'growth-intel', 'automations'];

/** Runs the change, then answers with the complete fresh state plus any extra keys. */
function mutation(change: (ctx: RouteContext) => Promise<Record<string, unknown> | void>): Route['handler'] {
  return async (ctx) => {
    const extra = (await change(ctx)) ?? {};
    return { ...(await loadBootstrapState()), ...extra };
  };
}

function nonEmpty(value: string | undefined, field: string): string | undefined {
  if (value === '') throw new HttpError(400, `Field "${field}" cannot be empty.`);
  return value;
}

/** The fields shared by "new project" and "project settings". */
function projectSettings(body: JsonBody): ProjectFields {
  const cadence = optionalNumber(body, 'postingCadencePerDay', { min: 2, max: 3, integer: true });
  return {
    whatsappNumber: optionalPhone(body, 'whatsappNumber'),
    dealAlertPhone: optionalPhone(body, 'dealAlertPhone'),
    escalationPhone: optionalPhone(body, 'escalationPhone'),
    weeklyDigestPhone: optionalPhone(body, 'weeklyDigestPhone'),
    typingDelayMinSec: optionalNumber(body, 'typingDelayMinSec', { min: 1, max: 60, integer: true }),
    typingDelayMaxSec: optionalNumber(body, 'typingDelayMaxSec', { min: 1, max: 60, integer: true }),
    dailyPostsTarget: optionalNumber(body, 'dailyPostsTarget', { min: 0, max: 5, integer: true }),
    dailyVideosTarget: optionalNumber(body, 'dailyVideosTarget', { min: 0, max: 3, integer: true }),
    avgDealValueEgp: optionalNumber(body, 'avgDealValueEgp', { min: 0, max: 100_000_000 }),
    publicPriceSummary: optionalText(body, 'publicPriceSummary', 2000),
    brandVoiceRules: optionalText(body, 'brandVoiceRules', 4000),
    autoLearnedBestHook: optionalText(body, 'autoLearnedBestHook', 1000),
    fbPageId: optionalText(body, 'fbPageId', 200),
    fbPageUrl: optionalUrl(body, 'fbPageUrl'),
    igAccountId: optionalText(body, 'igAccountId', 200),
    igProfileUrl: optionalUrl(body, 'igProfileUrl'),
    tiktokHandle: optionalText(body, 'tiktokHandle', 200),
    tiktokProfileUrl: optionalUrl(body, 'tiktokProfileUrl'),
    postingCadencePerDay: cadence,
    brandColor: brandColor(body),
    brandAccent: brandColor(body, 'brandAccent'),
    brandStyle: optionalEnum(body, 'brandStyle', ['flood', 'deep', 'paper'] as const),
    salesFacts: optionalText(body, 'salesFacts', 6000),
    storeUrl: storeUrl(body),
  };
}

/** The store's address only (https://shop.example), so product links can be checked against it. */
function storeUrl(body: JsonBody): string | undefined {
  const value = optionalUrl(body, 'storeUrl');
  if (!value) return value;
  const origin = storeOrigin(value);
  if (!origin?.startsWith('https://')) {
    throw new HttpError(400, 'Field "storeUrl" must be an https address.', { ar: 'لينك المتجر لازم يبدأ بـ https://' });
  }
  return origin;
}

function brandColor(body: JsonBody, field = 'brandColor'): string | undefined {
  const value = optionalText(body, field, 7) || undefined;
  if (value && !/^#[0-9a-f]{6}$/i.test(value)) throw new HttpError(400, `Field "${field}" must look like #22C55E.`, { ar: 'اللون لازم يكون زي ‎#22C55E.' });
  return value;
}

/** Postgres-backed routes: session cookie or service token required. */
export const stateRoutes: Route[] = [
  { method: 'GET', path: '/api/bootstrap', handler: () => loadBootstrapState() },
  {
    method: 'PATCH',
    path: '/api/owner-profile',
    handler: mutation(({ body }) =>
      updateOwnerProfile({
        fullName: nonEmpty(optionalText(body, 'fullName', 120), 'fullName'),
        email: optionalEmail(body, 'email'),
        phone: optionalPhone(body, 'phone'),
        preferredLocale: optionalEnum(body, 'preferredLocale', ['en', 'ar']),
      })
    ),
  },

  // Projects
  {
    method: 'POST',
    path: '/api/projects',
    handler: mutation(async ({ body }) => {
      const createdProjectId = await createProject({
        ...projectSettings(body),
        name: requiredText(body, 'name', 120),
        nameAr: optionalText(body, 'nameAr', 120),
        industry: optionalText(body, 'industry', 200),
        brandColor: brandColor(body),
      });
      // The first queue day. With live AI it takes a while, so it arrives through the next refresh.
      const firstDay = (config.contentEngine ? generateNextDay(createdProjectId) : Promise.resolve([])).catch((err) => {
        if (!(err instanceof HttpError)) console.error('[content] first day of a new project failed:', err);
      });
      if (config.aiDemoMode) await firstDay;
      return { createdProjectId };
    }),
  },
  {
    method: 'PATCH',
    path: '/api/projects/:id/channels',
    handler: mutation(async ({ params, body }) => {
      const fields = projectSettings(body);
      const project = await findProject(params.id);
      // A new brand kit: every waiting post and video is drawn again, in the background.
      if (await updateProject(project.id, fields)) void renderMissingAssets().catch(() => undefined);
      // A new store link: its products are read now, in the background.
      if (fields.storeUrl && fields.storeUrl !== project.storeUrl) void syncProjectStore(project.id).catch(() => undefined);
    }),
  },
  // The online store: read its products now (it is also read every 30 minutes).
  {
    method: 'POST',
    path: '/api/projects/:id/store/sync',
    handler: mutation(async ({ params }) => {
      const project = await findProject(params.id);
      if (!project.storeUrl) throw new HttpError(409, 'This project has no store link.', { ar: 'اكتب لينك المتجر الأول واحفظ.' });
      const result = await syncProjectStore(project.id);
      if (!result.ok) throw new HttpError(502, 'The store could not be read.', { ar: result.error ?? 'المتجر مردش دلوقتي.' });
      return undefined;
    }),
  },
  // The project library: photos and videos uploaded as the raw request body (see repo/library.ts).
  {
    method: 'POST',
    path: '/api/projects/:id/library',
    rawBody: true,
    handler: mutation(async ({ req, params }) => ({ createdLibraryItemId: await saveUpload((await findProject(params.id)).id, req) })),
  },
  {
    method: 'PATCH',
    path: '/api/library/:id',
    handler: mutation(({ params, body }) =>
      updateLibraryItem(uuidParam(params.id, 'File'), {
        label: optionalText(body, 'label', 120),
        note: body.note === null ? null : optionalText(body, 'note', 600),
        kind: optionalEnum(body, 'kind', ['product', 'style'] as const),
      })
    ),
  },
  {
    method: 'DELETE',
    path: '/api/library/:id',
    handler: mutation(({ params }) => deleteLibraryItem(uuidParam(params.id, 'File'))),
  },
  {
    method: 'POST',
    path: '/api/projects/:id/rolling-queue/next-day',
    // Posts are off (config.contentEngine): nothing is made, and n8n's run ends with 0 new posts.
    handler: mutation(async ({ params }) => ({ createdPostIds: config.contentEngine ? await generateNextDay(params.id) : [] })),
  },
  {
    method: 'POST',
    path: '/api/projects/:id/weekly-report',
    handler: mutation(({ params }) => createWeeklyReport(params.id)),
  },

  // Content posts
  {
    method: 'PATCH',
    path: '/api/content-posts/:id',
    handler: mutation(({ params, body }) =>
      updatePostCopy(uuidParam(params.id, 'Post'), {
        title: nonEmpty(optionalText(body, 'title', 300), 'title'),
        caption: optionalText(body, 'caption', 5000),
        hashtags: optionalHashtags(body, 'hashtags'),
        ctaText: optionalText(body, 'ctaText', 300),
      })
    ),
  },
  {
    method: 'POST',
    path: '/api/content-posts/:id/approve',
    handler: mutation(async ({ params }) => {
      const id = uuidParam(params.id, 'Post');
      if (await approvePost(id)) queueRender(id);
    }),
  },
  {
    method: 'POST',
    path: '/api/content-posts/:id/regenerate',
    handler: mutation(({ params, body }) =>
      regeneratePost(uuidParam(params.id, 'Post'), optionalText(body, 'feedback', 1000) || undefined)
    ),
  },

  // Campaigns and leads
  {
    method: 'PATCH',
    path: '/api/paid-campaigns/:id',
    handler: mutation(({ params, body }) => {
      const id = uuidParam(params.id, 'Campaign');
      const notes = optionalText(body, 'performanceNotes', 4000);
      if (notes === undefined) throw new HttpError(400, 'Field "performanceNotes" is required.');
      return updateCampaignNotes(id, notes);
    }),
  },
  {
    method: 'POST',
    path: '/api/whatsapp-leads',
    handler: mutation(({ body }) => {
      const phone = optionalPhone(body, 'phone');
      if (!phone) throw new HttpError(400, 'Field "phone" is required.');
      return createLead({
        projectId: uuidField(body, 'projectId'),
        adCampaignId: body.adCampaignId ? uuidField(body, 'adCampaignId') : null,
        customerName: optionalText(body, 'customerName', 200) || phone,
        phone,
        sourceAdName: optionalText(body, 'sourceAdName', 300) ?? '',
        menuSelection: requiredEnum(body, 'menuSelection', ['1', '2', '3', 'free_text']),
        lastMessage: optionalText(body, 'lastMessage', 4000) ?? '',
        aiReplySummary: optionalText(body, 'aiReplySummary', 4000) ?? '',
        handledBy: optionalEnum(body, 'handledBy', ['deterministic_bot', 'claude_ai']) ?? 'deterministic_bot',
        status: optionalEnum(body, 'status', LEAD_STATUSES) ?? 'new',
        needsHuman: optionalBoolean(body, 'needsHuman'),
        humanReason: optionalText(body, 'humanReason', 500) || undefined,
        dealReady: optionalBoolean(body, 'dealReady'),
        dealAlertSentTo: optionalPhone(body, 'dealAlertSentTo') || undefined,
      });
    }),
  },
  {
    method: 'PATCH',
    path: '/api/whatsapp-leads/:id',
    handler: mutation(({ params, body }) =>
      updateLeadStatus(uuidParam(params.id, 'Lead'), requiredEnum(body, 'status', LEAD_STATUSES))
    ),
  },

  // Notifications
  {
    method: 'POST',
    path: '/api/notifications',
    handler: mutation(({ body }) => {
      const title = requiredText(body, 'title', 300);
      const message = requiredText(body, 'message', 2000);
      return createNotification({
        projectId: uuidField(body, 'projectId'),
        type: requiredEnum(body, 'type', NOTIFICATION_TYPES),
        title,
        titleAr: optionalText(body, 'titleAr', 300) || title,
        message,
        messageAr: optionalText(body, 'messageAr', 2000) || message,
        targetTab: requiredEnum(body, 'targetTab', TABS),
      });
    }),
  },
  { method: 'POST', path: '/api/notifications/read-all', handler: mutation(() => markAllNotificationsRead()) },
  {
    method: 'POST',
    path: '/api/notifications/:id/read',
    handler: mutation(({ params }) => markNotificationRead(uuidParam(params.id, 'Notification'))),
  },

  // Competitors
  {
    method: 'POST',
    path: '/api/competitors',
    handler: mutation(({ body }) =>
      addCompetitor({
        projectId: uuidField(body, 'projectId'),
        name: requiredText(body, 'name', 200),
        platform: requiredEnum(body, 'platform', PLATFORMS),
        handleOrUrl: optionalText(body, 'handleOrUrl', 500) ?? '',
        notes: optionalText(body, 'notes', 1000),
      })
    ),
  },
  {
    method: 'DELETE',
    path: '/api/competitors/:id',
    handler: mutation(({ params }) => deleteCompetitor(uuidParam(params.id, 'Competitor'))),
  },

  // Automations
  { method: 'POST', path: '/api/automations/:id/toggle', handler: mutation(({ params }) => toggleAutomation(params.id)) },
  { method: 'POST', path: '/api/automations/:id/run', handler: mutation(({ params }) => runAutomation(params.id)) },

  // Media buyer
  {
    method: 'PATCH',
    path: '/api/projects/:id/media-buyer',
    handler: mutation(async ({ params, body }) => {
      await setMediaBuyer(params.id, {
        mode: optionalEnum(body, 'mode', BUYER_MODES),
        monthlyBudgetEgp: optionalNumber(body, 'monthlyBudgetEgp', { min: 0, max: 50_000_000 }),
      });
      if (body.mode !== 'off') await runMediaBuyer(params.id);
    }),
  },
  {
    method: 'POST',
    path: '/api/media-buyer/run',
    handler: mutation(async ({ body }) => {
      const { created } = await runMediaBuyer(optionalText(body, 'projectId', 64) || 'all');
      return { createdActionIds: created };
    }),
  },
  {
    method: 'POST',
    path: '/api/media-buyer/actions/:id/approve',
    handler: mutation(({ params }) => decideBuyerAction(uuidParam(params.id, 'Suggestion'), 'approve')),
  },
  {
    method: 'POST',
    path: '/api/media-buyer/actions/:id/dismiss',
    handler: mutation(({ params }) => decideBuyerAction(uuidParam(params.id, 'Suggestion'), 'dismiss')),
  },
  // For the n8n workflow only
  {
    method: 'GET',
    path: '/api/media-buyer/queue',
    handler: async ({ req }) => {
      onlyAutomations(req);
      return buyerQueue();
    },
  },
  {
    method: 'POST',
    path: '/api/media-buyer/actions/:id/result',
    handler: async ({ req, params, body }) => {
      onlyAutomations(req);
      const ok = optionalBoolean(body, 'ok');
      if (ok === undefined) throw new HttpError(400, 'Field "ok" is required.');
      await recordBuyerResult(uuidParam(params.id, 'Suggestion'), ok, optionalText(body, 'error', 300));
      return { ok: true };
    },
  },
];

const BUYER_MODES = ['off', 'suggest', 'auto'] as const;

function onlyAutomations(req: RouteContext['req']): void {
  if (!hasServiceToken(req)) throw new HttpError(403, 'Only the automations can use this address.', { ar: 'الطلب ده مش مسموح.' });
}
