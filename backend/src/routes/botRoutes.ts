import { hasServiceToken } from '../auth/session.js';
import { config } from '../config/env.js';
import {
  isBotChannel,
  isReplyMode,
  listDrafts,
  markDraft,
  replyModes,
  setReplyMode,
  UNSUPPORTED_CHANNELS,
} from '../claude/replyMode.js';
import { findProject } from '../repo/mutations.js';
import { HttpError, type Route, type RouteContext } from './http.js';

/** Only the owner's own login may flip the bot's switch: never n8n's service token. */
function ownerOnly({ req }: RouteContext): void {
  if (hasServiceToken(req)) {
    throw new HttpError(403, 'Only the owner can change the bot switch.', { ar: 'المفتاح ده بيتغير من حسابك إنت بس.' });
  }
}

/** The bot's reply switch per channel and the replies it prepared (draft mode). */
export const botRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/projects/:id/bot',
    handler: async ({ params }) => {
      const project = await findProject(params.id);
      return { projectId: project.id, switches: await replyModes(project.id), drafts: await listDrafts(project.id), demoMode: config.demoMode };
    },
  },
  {
    // Body: { channel, mode, confirm }. Turning a channel to live needs confirm: true (the dashboard asks first).
    method: 'POST',
    path: '/api/projects/:id/bot/switch',
    handler: async (ctx) => {
      ownerOnly(ctx);
      const { channel, mode, confirm } = ctx.body;
      if (!isBotChannel(channel)) throw new HttpError(400, 'Unknown channel.', { ar: 'القناة دي مش معروفة.' });
      if (!isReplyMode(mode)) throw new HttpError(400, 'Mode must be off, draft or live.', { ar: 'الوضع لازم يكون مقفول أو مسودة أو بيرد.' });
      if (mode !== 'off' && UNSUPPORTED_CHANNELS.has(channel)) {
        throw new HttpError(409, 'TikTok messages are not available to this system.', {
          ar: 'تيك توك مش بيسمح لينا نقرا أو نرد على الرسايل من بره التطبيق دلوقتي، فالقناة دي هتفضل مقفولة.',
        });
      }
      if (mode === 'live' && confirm !== true) {
        throw new HttpError(409, 'Confirm before the bot answers customers by itself.', { ar: 'أكّد الأول إنك عايز البوت يرد على العملاء لوحده.' });
      }
      const project = await findProject(ctx.params.id);
      await setReplyMode(project.id, channel, mode, 'owner');
      return { projectId: project.id, switches: await replyModes(project.id) };
    },
  },
  {
    // Body: { status: 'used' | 'dismissed' }.
    method: 'POST',
    path: '/api/projects/:id/bot/drafts/:draftId',
    handler: async ({ params, body }) => {
      const project = await findProject(params.id);
      if (body.status !== 'used' && body.status !== 'dismissed') throw new HttpError(400, 'Status must be used or dismissed.');
      if (!/^[0-9a-f-]{36}$/i.test(params.draftId) || !(await markDraft(project.id, params.draftId, body.status))) {
        throw new HttpError(404, 'Draft not found.', { ar: 'الرد ده مبقاش موجود.' });
      }
      return { projectId: project.id, drafts: await listDrafts(project.id) };
    },
  },
];
