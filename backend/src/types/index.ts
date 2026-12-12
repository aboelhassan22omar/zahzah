export type Platform = 'facebook' | 'instagram' | 'tiktok';

export type MediaType = 'image' | 'short_video' | 'carousel';

export type VideoEngine = 'ffmpeg' | 'remotion';

export interface VideoScriptScene {
  sceneNumber: number;
  durationSeconds: number;
  visualDescription: string;
  overlayTextAr: string;
  overlayTextEn: string;
  voiceoverAr?: string;
}

/** A season or event close to the publishing day of the post. */
export interface UpcomingSeason {
  /** As it reads in a sentence: "Ramadan", "match nights". */
  nameEn: string;
  /** "رمضان", "ليالي الماتشات". */
  nameAr: string;
  /** YYYY-MM-DD, Cairo. */
  startsOn?: string;
  /** The content idea from the season calendar. */
  idea?: string;
}

export interface CopyGenerationRequest {
  projectId?: string;
  projectSlug?: string;
  projectName?: string;
  projectNameAr?: string;
  industry?: string;
  platform?: Platform;
  mediaType?: MediaType;
  topic?: string;
  language?: 'ar' | 'en' | 'bilingual';
  tone?: string;
  brandColor?: string;
  ctaTarget?: string;
  /** Hook pattern learned from past results (projects.auto_learned_best_hook). */
  autoLearnedBestHook?: string;
  upcomingSeason?: UpcomingSeason;
  /** The only allowed source of price text (projects.public_price_summary). */
  publicPriceSummary?: string;
  brandVoiceRules?: string;
  /** What the owner wrote about the style references of the library (repo/library.ts). */
  styleReferences?: string[];
}

export interface CopyRegenerationRequest {
  projectId?: string;
  projectSlug?: string;
  projectName?: string;
  projectNameAr?: string;
  industry?: string;
  originalTitle: string;
  originalCaption?: string;
  feedback?: string;
  mediaType?: MediaType;
  platform?: Platform;
  tone?: string;
  brandColor?: string;
  /** Hook pattern learned from past results (projects.auto_learned_best_hook). */
  autoLearnedBestHook?: string;
  upcomingSeason?: UpcomingSeason;
  /** The only allowed source of price text (projects.public_price_summary). */
  publicPriceSummary?: string;
  brandVoiceRules?: string;
  styleReferences?: string[];
}

export interface CopyGenerationResponse {
  mode: 'live' | 'demo';
  model: string;
  projectSlug: string;
  platform: Platform;
  mediaType: MediaType;
  title: string;
  /** Short Arabic line for the visual; pass it as `headline` to /api/media/image. */
  headlineAr: string;
  captionAr: string;
  captionEn: string;
  hashtags: string[];
  imagePrompt: string;
  videoScriptScenes: VideoScriptScene[];
  ctaText: string;
  regeneratedFromTitle?: string;
  appliedFeedback?: string;
  notes?: string;
}

export type WhatsAppHandledBy = 'menu_bot' | 'claude_ai' | 'owner_manual';

export interface WhatsAppReplyRequest {
  projectId?: string;
  projectSlug?: string;
  projectName?: string;
  fromPhone?: string;
  customerName?: string;
  messageText: string;
  sourceAdName?: string;
  languageHint?: 'ar' | 'en';
  dealAlertPhone?: string;
  escalationPhone?: string;
  typingDelayMinSec?: number;
  typingDelayMaxSec?: number;
  /** The only allowed source of price text (projects.public_price_summary). */
  publicPriceSummary?: string;
  brandVoiceRules?: string;
  /** Used when the project is not in the database (tests): the kind of business and its online store. */
  industry?: string;
  storeUrl?: string;
  /** Where the customer wrote (default WhatsApp). Messenger and Instagram use the same seller (workflow 06). */
  channel?: 'whatsapp' | 'messenger' | 'instagram';
}

export interface WhatsAppReplyResponse {
  mode: 'deterministic' | 'live' | 'demo';
  handledBy: WhatsAppHandledBy;
  menuSelection: '1' | '2' | '3' | 'free_text';
  replyText: string;
  replySummary: string;
  suggestedLeadStatus: 'new' | 'contacted' | 'qualified' | 'demo_booked';
  notifyOwner: boolean;
  needsHuman: boolean;
  humanReason?: string;
  dealReady: boolean;
  suggestedTypingDelaySec: number;
  alertPhoneTarget?: string;
  llmCalled: boolean;
  model?: string;
  notes?: string;
  /**
   * Product photos from the project library to send after the text, in order (at most 4).
   * url is public (WhatsApp and Messenger fetch it); path is for the dashboard.
   */
  photos?: Array<{ id: string; url: string; path: string; caption: string }>;
  /**
   * The message came from one of the owner's alert numbers (channel "whatsapp" only): replyText holds his
   * waiting alerts or a short status, no lead is saved and nothing is escalated (alerts/ownerAlerts.ts).
   */
  isOwner?: boolean;
  /** How many waiting owner alerts this reply delivers. */
  ownerAlertsDelivered?: number;
}

export interface ImageGenerationRequest {
  projectSlug?: string;
  projectName?: string;
  prompt: string;
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9';
  brandColor?: string;
  /** Brand kit (see media/brandKit.ts): second colour, fixed background style, @account. */
  brandAccent?: string;
  brandStyle?: 'flood' | 'deep' | 'paper';
  brandHandle?: string;
  headline?: string;
  /** Smaller second line, for example the English version. */
  subheadline?: string;
  ctaText?: string;
  industry?: string;
}

export interface ImageGenerationResponse {
  mode: 'live' | 'demo';
  filePath: string;
  mimeType: string;
  promptUsed: string;
  model: string;
  /** Absolute when PUBLIC_MEDIA_BASE_URL or object storage is set, else /media/<file>. */
  publicUrl: string;
  /** Same picture as JPEG: the Instagram publishing API does not accept PNG. */
  jpegPublicUrl?: string;
  notes: string;
}

export interface VideoBuildRequest {
  projectSlug?: string;
  projectName?: string;
  engine?: VideoEngine;
  title: string;
  captionText?: string;
  ctaText?: string;
  imagePaths?: string[];
  scenes?: VideoScriptScene[];
  durationSeconds?: number;
  brandColor?: string;
  brandAccent?: string;
  brandStyle?: 'flood' | 'deep' | 'paper';
  brandHandle?: string;
  outputFileName?: string;
}

/** Props export for an optional Remotion project; nothing in this service renders it. */
export interface RemotionCompositionProps {
  compositionId: string;
  width: 1080;
  height: 1920;
  fps: 30;
  durationInFrames: number;
  projectName: string;
  title: string;
  ctaText: string;
  brandColor: string;
  imagePaths: string[];
  scenes: VideoScriptScene[];
}

export interface VideoBuildResponse {
  /** 'rendered' = a real MP4 exists at outputPath; 'demo_manifest' = only the storyboard was saved. */
  mode: 'rendered' | 'demo_manifest';
  engine: VideoEngine;
  ffmpegAvailable: boolean;
  commandPreview: string;
  ffmpegArgs: string[];
  manifestPath: string;
  outputPath?: string;
  mimeType?: 'video/mp4';
  /** Empty when no video was rendered. */
  publicUrl: string;
  durationSeconds: number;
  remotionProps: RemotionCompositionProps;
  notes: string;
}

export interface CommentReplyRequest {
  projectId?: string;
  projectSlug?: string;
  /** The project's online store: its products and link are used when set. */
  storeUrl?: string;
  industry?: string;
  projectName?: string;
  platform?: 'facebook' | 'instagram';
  commenterName?: string;
  commentText: string;
  publicPriceSummary?: string;
  whatsappNumber?: string;
  brandVoiceRules?: string;
}

export interface CommentReplyResponse {
  mode: 'live' | 'demo';
  model: string;
  projectSlug: string;
  platform: 'facebook' | 'instagram';
  isPriceOrInfoInquiry: boolean;
  publicCommentReply: string;
  dmFollowUp: string;
  /** True only when publicCommentReply states the price from publicPriceSummary. */
  includesPublicPrice: boolean;
  /** A price was asked for but no publicPriceSummary exists: someone has to answer. */
  needsHuman: boolean;
  humanReason?: string;
  whatsappLink: string;
  notes?: string;
}

export interface CompetitorAuditRequest {
  projectSlug?: string;
  projectName?: string;
  competitorName: string;
  platform?: 'facebook' | 'instagram' | 'tiktok' | 'website';
  profileUrl?: string;
  competitorFocus?: string;
  topViralVideoTitle?: string;
  topViralViews?: number;
}

export interface CompetitorAuditResponse {
  mode: 'live' | 'demo';
  model: string;
  projectSlug: string;
  competitorName: string;
  platform: 'facebook' | 'instagram' | 'tiktok' | 'website';
  theirStrengths: string;
  ourAdvantage: string;
  viralVideoInsight: {
    title: string;
    estimatedViews: number;
    whyItWentViral: string;
  };
  recommendedUpgrades: {
    productUpgrades: string[];
    contentUpgrades: string[];
  };
  notes?: string;
}

export interface WeeklyDigestRequest {
  projectSlug?: string;
  projectName?: string;
  projectNameAr?: string;
  weeklyDigestPhone?: string;
  totalViews?: number;
  totalLeads?: number;
  closedDeals?: number;
  totalSpendEgp?: number;
  avgDealValueEgp?: number;
  topVideoTitle?: string;
  topVideoViews?: number;
  autoLearnedBestHook?: string;
  competitorSummary?: string;
}

export interface WeeklyDigestResponse {
  mode: 'live' | 'demo';
  model: string;
  projectSlug: string;
  weekLabel: string;
  recipientPhone: string;
  summaryEn: string;
  summaryAr: string;
  whatsappTextMessage: string;
  voiceNoteScriptAr: string;
  geminiTtsConfig: {
    model: string;
    voiceName: string;
    languageCode: string;
  };
  kpiHighlights: {
    totalViews: number;
    totalLeads: number;
    closedDeals: number;
    totalSpendEgp: number;
    estimatedRevenueEgp: number;
    estimatedRoas: number;
  };
  topVideoTitle: string;
  autoLearnedBestHook: string;
  competitorSummary: string;
  notes?: string;
}

export interface SpeechRequest {
  text: string;
  projectSlug?: string;
}

export interface SpeechResponse {
  mode: 'live' | 'demo';
  /** Empty in demo mode: no audio is faked. */
  filePath: string;
  publicUrl: string;
  mimeType: string;
  model: string;
  notes: string;
}
