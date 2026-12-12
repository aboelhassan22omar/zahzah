import type {
  AppNotification,
  ContentPost,
  DemoStoreState,
  LeadStatus,
  LibraryKind,
  MediaBuyerMode,
  MenuSelection,
  NewCompetitorInput,
  NewProjectInput,
  OwnerProfile,
  Project,
  ProjectChannelsPatch,
  WhatsAppLead,
} from '../types/domain';
import { ApiRepository } from './apiRepository';

export { ApiError, getErrorMessage, onSessionExpired } from './apiClient';
export { DEMO_CREDENTIALS } from './demoCredentials';

export type OwnerProfilePatch = Partial<
  Pick<OwnerProfile, 'fullName' | 'email' | 'phone' | 'preferredLocale'>
>;
export type PostDetailsPatch = Partial<Pick<ContentPost, 'title' | 'caption' | 'hashtags' | 'ctaText'>>;
export type NewLeadInput = Omit<WhatsAppLead, 'id' | 'createdAt'>;
export interface MediaBuyerPatch {
  mode?: MediaBuyerMode;
  monthlyBudgetEgp?: number;
}
export type NewNotificationInput = Omit<AppNotification, 'id' | 'createdAt' | 'read'>;

export interface LibraryUpload {
  kind: LibraryKind;
  /** product: which product it shows. style: a short name. */
  label?: string;
  note?: string;
  /** 0..1 while the file goes up. */
  onProgress?: (share: number) => void;
}
export type LibraryItemPatch = { label?: string; note?: string | null; kind?: LibraryKind };

export interface LoginResult {
  ok: boolean;
  state: DemoStoreState;
  message?: string;
}

export interface WhatsAppSimulationInput {
  project: Project;
  messageText: string;
  customerName?: string;
  fromPhone?: string;
  /** Earlier messages of this test chat, oldest first (the server keeps its own by phone). */
  history?: Array<{ from: 'customer' | 'business'; text: string }>;
}

export interface WhatsAppSimulation {
  replyText: string;
  replySummary: string;
  menuSelection: MenuSelection;
  handledBy: 'deterministic_bot' | 'claude_ai';
  needsHuman: boolean;
  humanReason?: string;
  dealReady: boolean;
  typingDelaySec: number;
  /** Where the escalation or deal alert goes. Only set when needsHuman or dealReady. */
  alertPhone?: string;
  mode: 'deterministic' | 'live' | 'demo';
  /** Product photos from the library sent after the text. */
  photos?: Array<{ url: string; caption: string }>;
}

export interface CommentSimulationInput {
  project: Project;
  commentText: string;
  platform: 'facebook' | 'instagram';
}

export interface CommentSimulation {
  publicReply: string;
  dmReply: string;
  whatsappLink: string;
  includesPublicPrice: boolean;
  isPriceInquiry: boolean;
  mode: 'live' | 'demo';
}

export interface VoiceSynthesis {
  /** Playable audio URL, or null when no voice provider is available (see `note`). */
  url: string | null;
  note: string;
}

/**
 * The dashboard's only data source. Every call resolves to the complete fresh state.
 * In api mode failures reject with `ApiError`, and a 401 resolves to an unauthenticated state
 * (after notifying `onSessionExpired`) so the caller can simply render the login screen.
 */
export interface GrowthRepository {
  readonly mode: 'local' | 'api';
  loadState(): Promise<DemoStoreState>;
  login(password: string): Promise<LoginResult>;
  /** Local mode only. */
  loginDemo(): Promise<DemoStoreState>;
  logout(): Promise<DemoStoreState>;
  setActiveProject(projectId: string): Promise<DemoStoreState>;
  updateOwnerProfile(patch: OwnerProfilePatch): Promise<DemoStoreState>;
  /** Selects the new project. */
  addProject(input: NewProjectInput): Promise<DemoStoreState>;
  updateProjectChannels(projectId: string, patch: Partial<ProjectChannelsPatch>): Promise<DemoStoreState>;
  /** Reads the project's online store again (products, prices, shipping). */
  syncStore(projectId: string): Promise<DemoStoreState>;
  updateCampaignNotes(campaignId: string, notes: string): Promise<DemoStoreState>;
  updateLeadStatus(leadId: string, status: LeadStatus): Promise<DemoStoreState>;
  addSimulatedLead(lead: NewLeadInput): Promise<DemoStoreState>;
  approvePost(postId: string): Promise<DemoStoreState>;
  regeneratePost(postId: string, feedback?: string): Promise<DemoStoreState>;
  updatePostDetails(postId: string, patch: PostDetailsPatch): Promise<DemoStoreState>;
  /** 'all' picks the project with the emptiest buffer. */
  generateNextRollingDay(projectId: string): Promise<DemoStoreState>;
  pushNotification(input: NewNotificationInput): Promise<DemoStoreState>;
  markNotificationRead(id: string): Promise<DemoStoreState>;
  markAllNotificationsRead(): Promise<DemoStoreState>;
  addCompetitor(input: NewCompetitorInput): Promise<DemoStoreState>;
  removeCompetitor(id: string): Promise<DemoStoreState>;
  /** Searches the internet for the project's competitors and their best posts now (Gemini + Google Search). */
  runCompetitorRadar(projectId: string): Promise<DemoStoreState>;
  generateWeeklyReport(projectId: string): Promise<DemoStoreState>;
  /** Media buyer on/off/auto and the monthly ad budget of one project. */
  setMediaBuyer(projectId: string, patch: MediaBuyerPatch): Promise<DemoStoreState>;
  /** Reads the ads now ('all' = every project) and updates the suggestions. */
  runMediaBuyer(projectId: string): Promise<DemoStoreState>;
  decideBuyerAction(actionId: string, decision: 'approve' | 'dismiss'): Promise<DemoStoreState>;
  /** Uploads one photo or video to a project's library. */
  uploadLibraryItem(projectId: string, file: File, options: LibraryUpload): Promise<DemoStoreState>;
  updateLibraryItem(itemId: string, patch: LibraryItemPatch): Promise<DemoStoreState>;
  deleteLibraryItem(itemId: string): Promise<DemoStoreState>;
  toggleWorkflowStatus(workflowId: string): Promise<DemoStoreState>;
  runWorkflow(workflowId: string): Promise<DemoStoreState>;
  /** Local mode only. */
  resetDemoData(): Promise<DemoStoreState>;
  simulateWhatsAppReply(input: WhatsAppSimulationInput): Promise<WhatsAppSimulation>;
  simulateCommentReply(input: CommentSimulationInput): Promise<CommentSimulation>;
  synthesizeVoice(input: { project: Project; text: string }): Promise<VoiceSynthesis>;
}

/** Loads the demo repository (and its mock data) on first use, so the api-mode bundle never carries it. */
function createLazyLocalRepository(load: () => Promise<GrowthRepository>): GrowthRepository {
  let loading: Promise<GrowthRepository> | undefined;
  const methods = new Map<PropertyKey, (...args: unknown[]) => Promise<unknown>>();

  return new Proxy({ mode: 'local' } as GrowthRepository, {
    get(target, prop) {
      if (prop === 'mode') return target.mode;
      // Not a thenable: awaiting the repository itself must not call into it.
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      let method = methods.get(prop);
      if (!method) {
        method = async (...args) => {
          loading ??= load();
          const repo = await loading;
          const fn = Reflect.get(repo, prop) as (...a: unknown[]) => Promise<unknown>;
          return fn.apply(repo, args);
        };
        methods.set(prop, method);
      }
      return method;
    },
  });
}

export const repository: GrowthRepository =
  import.meta.env.VITE_DEMO_MODE === 'true'
    ? createLazyLocalRepository(async () => new (await import('./localRepository')).LocalDemoRepository())
    : new ApiRepository();
