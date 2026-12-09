import {
  generateCommentReply,
  generateSocialPostCopy,
  generateWeeklyDigest,
  handleWhatsAppMessage,
  regenerateSocialPostCopy,
  runCompetitorAudit,
} from '../claude/claudeService.js';
import { generateBrandImage } from '../gemini/geminiImageService.js';
import { generateSpeech } from '../tts/ttsService.js';
import type {
  CommentReplyRequest,
  CompetitorAuditRequest,
  CopyGenerationRequest,
  CopyRegenerationRequest,
  ImageGenerationRequest,
  SpeechRequest,
  VideoBuildRequest,
  WeeklyDigestRequest,
  WhatsAppReplyRequest,
} from '../types/index.js';
import { buildShortVideo } from '../video/videoBuilderService.js';
import { HttpError, type JsonBody, type Route } from './http.js';

/** A stateless POST route: JSON in, service result out. */
function service<T>(path: string, run: (body: T) => Promise<unknown>, requiredField?: keyof T & string): Route {
  return {
    method: 'POST',
    path,
    handler: async ({ body }) => {
      if (requiredField) {
        const value = body[requiredField];
        if (typeof value !== 'string' || !value.trim()) {
          throw new HttpError(400, `Field "${requiredField}" (non-empty string) is required.`);
        }
      }
      rejectWrongTypes(body);
      return run(body as T);
    },
  };
}

/** The services call string methods on their optional text fields; null means "not sent". */
const NON_STRING_FIELDS = new Set([
  'typingDelayMinSec', 'typingDelayMaxSec', 'topViralViews', 'totalViews', 'totalLeads', 'closedDeals',
  'totalSpendEgp', 'avgDealValueEgp', 'topVideoViews', 'durationSeconds', 'imagePaths', 'scenes',
]);

function rejectWrongTypes(body: JsonBody): void {
  for (const [field, value] of Object.entries(body)) {
    if (value === null) {
      delete body[field];
    } else if (field === 'imagePaths' || field === 'scenes') {
      if (!Array.isArray(value)) throw new HttpError(400, `Field "${field}" must be a list.`);
    } else if (!NON_STRING_FIELDS.has(field) && typeof value === 'object') {
      throw new HttpError(400, `Field "${field}" must be text.`);
    }
  }
}

export const serviceRoutes: Route[] = [
  service<CopyGenerationRequest>('/api/copy/generate', generateSocialPostCopy),
  service<CopyRegenerationRequest>('/api/copy/regenerate', regenerateSocialPostCopy, 'originalTitle'),
  service<WhatsAppReplyRequest>('/api/whatsapp/reply', handleWhatsAppMessage, 'messageText'),
  service<ImageGenerationRequest>('/api/media/image', generateBrandImage, 'prompt'),
  service<VideoBuildRequest>('/api/media/video', buildShortVideo, 'title'),
  service<SpeechRequest>('/api/media/tts', generateSpeech, 'text'),
  service<CommentReplyRequest>('/api/intel/comment-reply', generateCommentReply, 'commentText'),
  service<CompetitorAuditRequest>('/api/intel/competitor-audit', runCompetitorAudit, 'competitorName'),
  service<WeeklyDigestRequest>('/api/intel/weekly-digest', generateWeeklyDigest),
];
