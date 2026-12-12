export type Platform = 'facebook' | 'instagram' | 'tiktok';
export type PlatformFilter = 'all' | Platform;
export type Locale = 'en' | 'ar';
export type NavTab =
  | 'overview'
  | 'paid-ads'
  | 'whatsapp-leads'
  | 'content-monitor'
  | 'growth-intel'
  | 'automations'
  | 'library';

export interface OwnerProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  preferredLocale: Locale;
  updatedAt: string;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  industry: string;
  country: string;
  currency: 'EGP';
  brandColor: string;
  whatsappNumber: string;
  dealAlertPhone: string;
  escalationPhone: string;
  typingDelayMinSec: number;
  typingDelayMaxSec: number;
  dailyPostsTarget: number;
  dailyVideosTarget: number;
  avgDealValueEgp?: number;
  publicPriceSummary?: string;
  brandVoiceRules?: string;
  weeklyDigestPhone?: string;
  autoLearnedBestHook?: string;
  fbPageId: string;
  fbPageUrl?: string;
  igAccountId: string;
  igProfileUrl?: string;
  tiktokHandle: string;
  tiktokProfileUrl?: string;
  postingCadencePerDay: 2 | 3;
  status: 'active' | 'paused';
  createdAt: string;
  /** What the WhatsApp bot may say about the product, one fact per line. */
  salesFacts?: string;
  /** Brand kit: every post and video of the project is drawn from these. */
  brandAccent?: string;
  brandStyle?: BrandStyle;
  /** Media buyer: 'off', 'suggest' (the owner approves each change) or 'auto'. */
  mediaBuyerMode?: MediaBuyerMode;
  /** Most the ads may spend in one calendar month. 0 = no limit set. */
  adMonthlyBudgetEgp?: number;
  /** The project's online store (https://...). Its products feed the bot; only links to it are allowed. */
  storeUrl?: string;
  /** Last read of the store's products (every 30 minutes, or from the settings button). */
  storeSync?: StoreSyncStatus;
}

export interface StoreSyncStatus {
  /** ISO time of the last successful read; '' = never. */
  syncedAt: string;
  productCount: number;
  /** Arabic sentence when the last try failed. */
  error?: string;
}

/** One order placed on the project's online store (sent by the store, table store_orders). */
export interface StoreOrderItem {
  name: string;
  slug?: string;
  color?: string | null;
  size?: string | null;
  quantity: number;
  unitPriceEgp: number;
  lineTotalEgp: number;
}

export interface StoreOrder {
  id: string;
  projectId: string;
  orderNumber: string;
  placedAt: string;
  customerName: string;
  customerPhone: string;
  governorate?: string;
  city?: string;
  address?: string;
  items: StoreOrderItem[];
  subtotalEgp: number;
  shippingEgp: number;
  discountEgp: number;
  totalEgp: number;
  paymentMethod?: string;
  notes?: string;
  adminUrl?: string;
  /** Phone the WhatsApp alert went to; empty when it was not sent. */
  alertSentTo?: string;
}

/** Background of every post and video: the brand colour itself, dark, or light. */
export type BrandStyle = 'flood' | 'deep' | 'paper';
export type MediaBuyerMode = 'off' | 'suggest' | 'auto';
export type BuyerActionKind = 'scale_up' | 'scale_down' | 'pause' | 'boost_post' | 'new_creative';
export type BuyerActionStatus = 'proposed' | 'approved' | 'applied' | 'dismissed' | 'failed';

export type LibraryKind = 'product' | 'style';

/**
 * A photo or video the owner uploaded to a project's library (table `library_items`).
 * product: real product photos the bot sends when a customer asks to see them.
 * style: references for the look of posts and videos.
 */
export interface LibraryItem {
  id: string;
  projectId: string;
  kind: LibraryKind;
  mediaType: 'image' | 'video';
  /** Served by the backend, for example /media/lib-….jpg */
  url: string;
  /** product: which product it shows. style: a short name. */
  label: string;
  /** style: what to take from it (colours, mood, framing). */
  note: string | null;
  sizeBytes: number;
  createdAt: string;
}

/** One change the media buyer wants to make (table `media_buyer_actions`). Texts are Arabic. */
export interface MediaBuyerAction {
  id: string;
  projectId: string;
  campaignId: string | null;
  postId: string | null;
  kind: BuyerActionKind;
  status: BuyerActionStatus;
  title: string;
  reason: string;
  currentDailyEgp: number | null;
  proposedDailyEgp: number | null;
  /** The buyer may do it alone in 'auto' mode. Boosts and new pictures always need the owner. */
  automatic: boolean;
  createdAt: string;
  decidedAt: string | null;
  appliedAt: string | null;
  error: string | null;
}

export interface DailyAnalyticsSnapshot {
  id: string;
  projectId: string;
  platform: Platform;
  snapshotDate: string; // YYYY-MM-DD
  views: number;
  reach: number;
  followers: number;
  followersDelta: number;
  engagement: number;
  clicks: number;
  whatsappClicks: number;
  spendEgp: number;
}

export type AdObjective = 'whatsapp_leads' | 'reach' | 'engagement' | 'traffic';
export type AdStatus = 'active' | 'paused' | 'completed';

export interface PaidAdCampaign {
  id: string;
  projectId: string;
  platform: Platform;
  campaignName: string;
  objective: AdObjective;
  status: AdStatus;
  isBoostedPost: boolean;
  startDate: string;
  endDate: string | null;
  dailyBudgetEgp: number;
  totalSpendEgp: number;
  impressions: number;
  reach: number;
  clicks: number;
  whatsappLeads: number;
  performanceNotes: string;
  updatedAt: string;
}

export type MenuSelection = '1' | '2' | '3' | 'free_text';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'demo_booked' | 'won' | 'lost';

export interface WhatsAppLead {
  id: string;
  projectId: string;
  adCampaignId: string | null;
  customerName: string;
  phone: string;
  sourceAdName: string;
  menuSelection: MenuSelection;
  lastMessage: string;
  aiReplySummary: string;
  handledBy: 'deterministic_bot' | 'claude_ai';
  status: LeadStatus;
  needsHuman?: boolean;
  humanReason?: string;
  dealReady?: boolean;
  dealAlertSentTo?: string;
  createdAt: string; // ISO timestamp
}

export type MediaType = 'image' | 'short_video';
export type PostStatus = 'published' | 'scheduled' | 'draft';
export type ApprovalStatus = 'pending_review' | 'approved' | 'regenerating';

export interface ContentPost {
  id: string;
  projectId: string;
  platform: Platform;
  mediaType: MediaType;
  title: string;
  caption: string;
  hashtags: string[];
  ctaText: string;
  generatorStack: 'Claude + Gemini' | 'Claude + FFmpeg';
  status: PostStatus;
  approvalStatus: ApprovalStatus;
  isBoosted: boolean;
  scheduledFor: string; // ISO timestamp
  publishedAt: string | null;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagement: number;
  clicks: number;
  /** Real rendered asset (image or MP4). Absent until media has been generated. */
  assetUrl?: string;
  visualHeadline?: string;
  visualStyle?: string;
  videoDurationSec?: number;
  videoScenes?: string[];
  platformUrl?: string;
  revisionNote?: string;
}

export type NotificationType = 'content_regenerated' | 'human_handoff' | 'deal_closed' | 'buffer_ready';

export interface AppNotification {
  id: string;
  projectId: string;
  type: NotificationType;
  title: string;
  titleAr: string;
  message: string;
  messageAr: string;
  read: boolean;
  createdAt: string;
  targetTab: NavTab;
}

export type WorkflowStatus = 'active' | 'paused';

export interface AutomationWorkflow {
  id: string;
  filename: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  triggerType: 'cron' | 'webhook';
  scheduleLabel: string;
  scheduleLabelAr: string;
  status: WorkflowStatus;
  lastRunAt: string;
  successRate: number;
  avgDurationMs: number;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowFilename: string;
  projectName: string;
  status: 'success' | 'warning' | 'failed';
  startedAt: string;
  durationMs: number;
  summary: string;
}

export type ComparisonPreset = 'wow' | '14d' | '30d' | 'custom';

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

export interface DateRangeComparison {
  preset: ComparisonPreset;
  periodA: DateRange;
  periodB: DateRange;
}

export interface CompetitorViralVideo {
  title: string;
  titleAr: string;
  platform: Platform;
  views: number;
  whyItWentViral: string;
  whyItWentViralAr: string;
  /** Link of the post or video (competitor radar). */
  url?: string;
  /** false = no source stated the views: `views` is 0 and means unknown. */
  viewsKnown?: boolean;
}

/** A competitor post found by the radar (Gemini + Google Search). Counts only when a source states them. */
export interface CompetitorRadarPost {
  url: string;
  platform: Platform | 'website';
  title: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  viewsText?: string;
  posted?: string;
  /** What happens or is said in the first 3 seconds. */
  hookFirst3s: string;
  format: string;
  length?: string;
  angle: string;
  offer?: string;
  closingLine?: string;
  commentThemes: string[];
  whyItWorked: string;
  sourceUrl?: string;
}

/** What works at a project's competitors (backend intel/competitorRadar.ts getWinningPatterns). Egyptian Arabic. */
export interface WinningPatterns {
  projectId: string;
  updatedAt: string;
  summaryAr: string;
  hooks: Array<{ text: string; why: string; exampleUrl?: string }>;
  formats: Array<{ format: string; length?: string; why: string }>;
  angles: string[];
  offers: string[];
  closingLines: string[];
  commentThemes: string[];
  ideas: string[];
  avoid: string[];
  competitors: Array<{ name: string; url?: string; platform: Platform | 'website' }>;
  sources: Array<{ url: string; title: string }>;
}

/** The competitor radar of one project (table competitor_radar). */
export interface CompetitorRadarState {
  projectId: string;
  status: 'never' | 'running' | 'done' | 'partial' | 'failed';
  searchedAt: string | null;
  lastAttemptAt: string | null;
  /** Egyptian Arabic, for the owner. */
  error?: string;
  patterns: WinningPatterns | null;
  sources: Array<{ url: string; title: string }>;
}

export interface CompetitorProfile {
  id: string;
  projectId: string;
  name: string;
  nameAr: string;
  category: string;
  categoryAr: string;
  platform: Platform;
  handleOrUrl: string;
  whatTheyHave: string[];
  whatTheyHaveAr: string[];
  whatWeHave: string[];
  whatWeHaveAr: string[];
  topViralVideo: CompetitorViralVideo;
  aiUpgradeRecommendations: {
    area: 'product' | 'content';
    title: string;
    titleAr: string;
    detail: string;
    detailAr: string;
  }[];
  analyzedAt: string;
  /** 'radar' = found by the competitor radar; 'owner' (or missing) = added by hand. */
  source?: 'owner' | 'radar';
  /** Where the radar read it. */
  sourceUrls?: string[];
  /** Their best posts found by the radar. */
  radarPosts?: CompetitorRadarPost[];
}

export interface NewCompetitorInput {
  projectId: string;
  name: string;
  platform: Platform;
  handleOrUrl: string;
  notes?: string;
}

/** A stored Friday digest (table `weekly_reports`). */
export interface WeeklyReport {
  id: string;
  projectId: string;
  weekStart: string; // YYYY-MM-DD
  weekEnd: string; // YYYY-MM-DD
  summaryEn: string;
  summaryAr: string;
  voiceScriptAr: string;
  topVideoTitle: string;
  autoLearnedHook: string;
  competitorSummary: string;
  totalViews: number;
  totalLeads: number;
  totalSpendEgp: number;
  sentToPhone: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface DemoStoreState {
  isAuthenticated: boolean;
  owner: OwnerProfile;
  projects: Project[];
  activeProjectId: string; // 'all' or project.id
  snapshots: DailyAnalyticsSnapshot[];
  campaigns: PaidAdCampaign[];
  leads: WhatsAppLead[];
  posts: ContentPost[];
  workflows: AutomationWorkflow[];
  workflowRuns: WorkflowRun[];
  notifications: AppNotification[];
  competitors: CompetitorProfile[];
  weeklyReports: WeeklyReport[];
  buyerActions: MediaBuyerAction[];
  library: LibraryItem[];
  rollingBufferDaysReady: Record<string, number>;
  /** Orders from the projects' online stores, newest first. Missing in old saved demo states. */
  storeOrders?: StoreOrder[];
  /** The competitor radar per project. Missing in old saved demo states. */
  competitorRadar?: CompetitorRadarState[];
}

/** What GET /api/bootstrap (and every mutation) returns. */
export type BootstrapState = Omit<DemoStoreState, 'isAuthenticated' | 'activeProjectId'>;

export interface NewProjectInput {
  name: string;
  nameAr: string;
  industry: string;
  whatsappNumber: string;
  dealAlertPhone?: string;
  escalationPhone?: string;
  typingDelayMinSec?: number;
  typingDelayMaxSec?: number;
  dailyPostsTarget?: number;
  dailyVideosTarget?: number;
  avgDealValueEgp?: number;
  publicPriceSummary?: string;
  brandVoiceRules?: string;
  weeklyDigestPhone?: string;
  autoLearnedBestHook?: string;
  fbPageId: string;
  igAccountId: string;
  tiktokHandle: string;
  postingCadencePerDay: 2 | 3;
  brandColor: string;
}

export type ProjectChannelsPatch = Pick<
  Project,
  | 'whatsappNumber'
  | 'fbPageId'
  | 'fbPageUrl'
  | 'igAccountId'
  | 'igProfileUrl'
  | 'tiktokHandle'
  | 'tiktokProfileUrl'
  | 'postingCadencePerDay'
> &
  Partial<
    Pick<
      Project,
      | 'dealAlertPhone'
      | 'escalationPhone'
      | 'typingDelayMinSec'
      | 'typingDelayMaxSec'
      | 'dailyPostsTarget'
      | 'dailyVideosTarget'
      | 'avgDealValueEgp'
      | 'publicPriceSummary'
      | 'brandVoiceRules'
      | 'weeklyDigestPhone'
      | 'autoLearnedBestHook'
      | 'brandColor'
      | 'brandAccent'
      | 'brandStyle'
      | 'salesFacts'
      | 'storeUrl'
    >
  >;
