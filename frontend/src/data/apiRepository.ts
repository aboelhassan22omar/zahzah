import type {
  BootstrapState,
  DemoStoreState,
  LeadStatus,
  Locale,
  NewCompetitorInput,
  NewProjectInput,
  Project,
  ProjectChannelsPatch,
} from '../types/domain';
import { ApiError, apiRequest, apiUpload, notifySessionExpired, type HttpMethod } from './apiClient';
import type {
  CommentSimulation,
  CommentSimulationInput,
  GrowthRepository,
  LibraryItemPatch,
  LibraryUpload,
  LoginResult,
  MediaBuyerPatch,
  NewLeadInput,
  NewNotificationInput,
  OwnerProfilePatch,
  PostDetailsPatch,
  VoiceSynthesis,
  WhatsAppSimulation,
  WhatsAppSimulationInput,
} from './repository';

export const ACTIVE_PROJECT_KEY = 'orbit_active_project';
export const LOCALE_KEY = 'zahzah_locale';

type MutationResponse = BootstrapState & { createdProjectId?: string };

interface WhatsAppReplyResponse {
  mode: 'deterministic' | 'live' | 'demo';
  handledBy: 'menu_bot' | 'claude_ai' | 'owner_manual';
  menuSelection: WhatsAppSimulation['menuSelection'];
  replyText: string;
  replySummary: string;
  needsHuman: boolean;
  humanReason?: string;
  dealReady: boolean;
  suggestedTypingDelaySec: number;
  alertPhoneTarget?: string;
  photos?: Array<{ path: string; caption: string }>;
}

interface CommentReplyResponse {
  mode: 'live' | 'demo';
  isPriceOrInfoInquiry: boolean;
  publicCommentReply: string;
  dmFollowUp: string;
  includesPublicPrice: boolean;
  whatsappLink: string;
}

interface TtsResponse {
  publicUrl?: string | null;
  url?: string | null;
  notes?: string;
  note?: string;
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: the choice simply lasts for this page view.
  }
}

function seg(id: string): string {
  return encodeURIComponent(id);
}

export class ApiRepository implements GrowthRepository {
  readonly mode = 'api' as const;

  private snapshot: BootstrapState | null = null;
  private activeProjectId: string | null = readStored(ACTIVE_PROJECT_KEY);
  private locale: Locale = readStored(LOCALE_KEY) === 'en' ? 'en' : 'ar';

  async loadState(): Promise<DemoStoreState> {
    const me = await apiRequest<{ authenticated: boolean }>('GET', '/api/auth/me');
    if (!me.authenticated) return this.endSession();
    return this.requestState('GET', '/api/bootstrap');
  }

  async login(password: string): Promise<LoginResult> {
    try {
      await apiRequest('POST', '/api/auth/login', { password });
      return { ok: true, state: this.accept(await apiRequest<BootstrapState>('GET', '/api/bootstrap')) };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const message = this.locale === 'ar' ? (error.messageAr ?? error.message) : error.message;
      return { ok: false, state: this.signedOutState(), message };
    }
  }

  async loginDemo(): Promise<DemoStoreState> {
    throw this.demoOnly();
  }

  async logout(): Promise<DemoStoreState> {
    await apiRequest('POST', '/api/auth/logout', {});
    this.snapshot = null;
    return this.signedOutState();
  }

  async setActiveProject(projectId: string): Promise<DemoStoreState> {
    this.selectProject(projectId);
    return this.snapshot ? this.toState(this.snapshot) : this.loadState();
  }

  async updateOwnerProfile(patch: OwnerProfilePatch): Promise<DemoStoreState> {
    if (patch.preferredLocale) this.rememberLocale(patch.preferredLocale);
    // The login screen can switch language before anyone has signed in.
    if (!this.snapshot && Object.keys(patch).every((key) => key === 'preferredLocale')) {
      return this.signedOutState();
    }
    return this.requestState('PATCH', '/api/owner-profile', patch);
  }

  async uploadLibraryItem(projectId: string, file: File, options: LibraryUpload): Promise<DemoStoreState> {
    const query = new URLSearchParams({ kind: options.kind });
    if (options.label?.trim()) query.set('label', options.label.trim());
    if (options.note?.trim()) query.set('note', options.note.trim());
    try {
      const response = await apiUpload<MutationResponse>(`/api/projects/${seg(projectId)}/library?${query}`, file, options.onProgress);
      return this.accept(response);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return this.endSession();
      throw error;
    }
  }

  updateLibraryItem(itemId: string, patch: LibraryItemPatch): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/library/${seg(itemId)}`, patch);
  }

  deleteLibraryItem(itemId: string): Promise<DemoStoreState> {
    return this.requestState('DELETE', `/api/library/${seg(itemId)}`);
  }

  addProject(input: NewProjectInput): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/projects', input);
  }

  updateProjectChannels(projectId: string, patch: Partial<ProjectChannelsPatch>): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/projects/${seg(projectId)}/channels`, patch);
  }

  syncStore(projectId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/projects/${seg(projectId)}/store/sync`);
  }

  updateCampaignNotes(campaignId: string, notes: string): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/paid-campaigns/${seg(campaignId)}`, { performanceNotes: notes });
  }

  updateLeadStatus(leadId: string, status: LeadStatus): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/whatsapp-leads/${seg(leadId)}`, { status });
  }

  addSimulatedLead(lead: NewLeadInput): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/whatsapp-leads', lead);
  }

  approvePost(postId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/content-posts/${seg(postId)}/approve`, {});
  }

  regeneratePost(postId: string, feedback?: string): Promise<DemoStoreState> {
    const note = feedback?.trim();
    return this.requestState('POST', `/api/content-posts/${seg(postId)}/regenerate`, note ? { feedback: note } : {});
  }

  updatePostDetails(postId: string, patch: PostDetailsPatch): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/content-posts/${seg(postId)}`, patch);
  }

  generateNextRollingDay(projectId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/projects/${seg(projectId)}/rolling-queue/next-day`, {});
  }

  pushNotification(input: NewNotificationInput): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/notifications', input);
  }

  markNotificationRead(id: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/notifications/${seg(id)}/read`, {});
  }

  markAllNotificationsRead(): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/notifications/read-all', {});
  }

  addCompetitor(input: NewCompetitorInput): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/competitors', input);
  }

  removeCompetitor(id: string): Promise<DemoStoreState> {
    return this.requestState('DELETE', `/api/competitors/${seg(id)}`);
  }

  runCompetitorRadar(projectId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/projects/${seg(projectId)}/competitor-radar/run`, {});
  }

  generateWeeklyReport(projectId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/projects/${seg(projectId)}/weekly-report`, {});
  }

  setMediaBuyer(projectId: string, patch: MediaBuyerPatch): Promise<DemoStoreState> {
    return this.requestState('PATCH', `/api/projects/${seg(projectId)}/media-buyer`, patch);
  }

  runMediaBuyer(projectId: string): Promise<DemoStoreState> {
    return this.requestState('POST', '/api/media-buyer/run', { projectId });
  }

  decideBuyerAction(actionId: string, decision: 'approve' | 'dismiss'): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/media-buyer/actions/${seg(actionId)}/${decision}`, {});
  }

  toggleWorkflowStatus(workflowId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/automations/${seg(workflowId)}/toggle`, {});
  }

  runWorkflow(workflowId: string): Promise<DemoStoreState> {
    return this.requestState('POST', `/api/automations/${seg(workflowId)}/run`, {});
  }

  async resetDemoData(): Promise<DemoStoreState> {
    throw this.demoOnly();
  }

  async simulateWhatsAppReply(input: WhatsAppSimulationInput): Promise<WhatsAppSimulation> {
    const { project } = input;
    const reply = await this.request<WhatsAppReplyResponse>('POST', '/api/whatsapp/reply', {
      projectId: project.id,
      projectSlug: project.slug,
      projectName: project.name,
      messageText: input.messageText,
      customerName: input.customerName,
      fromPhone: input.fromPhone,
      dealAlertPhone: project.dealAlertPhone,
      escalationPhone: project.escalationPhone,
      typingDelayMinSec: project.typingDelayMinSec,
      typingDelayMaxSec: project.typingDelayMaxSec,
      publicPriceSummary: project.publicPriceSummary,
      brandVoiceRules: project.brandVoiceRules,
    });
    return {
      replyText: reply.replyText,
      replySummary: reply.replySummary,
      menuSelection: reply.menuSelection,
      handledBy: reply.handledBy === 'menu_bot' ? 'deterministic_bot' : 'claude_ai',
      needsHuman: reply.needsHuman,
      humanReason: reply.humanReason,
      dealReady: reply.dealReady,
      typingDelaySec: reply.suggestedTypingDelaySec,
      alertPhone: reply.needsHuman || reply.dealReady ? reply.alertPhoneTarget : undefined,
      mode: reply.mode,
      photos: reply.photos?.map((p) => ({ url: p.path, caption: p.caption })),
    };
  }

  async simulateCommentReply(input: CommentSimulationInput): Promise<CommentSimulation> {
    const { project } = input;
    const reply = await this.request<CommentReplyResponse>('POST', '/api/intel/comment-reply', {
      projectSlug: project.slug,
      projectName: project.name,
      platform: input.platform,
      commentText: input.commentText,
      publicPriceSummary: project.publicPriceSummary,
      whatsappNumber: project.whatsappNumber,
      brandVoiceRules: project.brandVoiceRules,
    });
    return {
      publicReply: reply.publicCommentReply,
      dmReply: reply.dmFollowUp,
      whatsappLink: reply.whatsappLink,
      includesPublicPrice: reply.includesPublicPrice,
      isPriceInquiry: reply.isPriceOrInfoInquiry,
      mode: reply.mode,
    };
  }

  async synthesizeVoice(input: { project: Project; text: string }): Promise<VoiceSynthesis> {
    const result = await this.request<TtsResponse>('POST', '/api/media/tts', { text: input.text });
    return { url: result.publicUrl || result.url || null, note: result.notes ?? result.note ?? '' };
  }

  /** Authenticated request. A 401 ends the local session, tells listeners, and is rethrown. */
  private async request<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
    try {
      return await apiRequest<T>(method, path, body);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.endSession();
      throw error;
    }
  }

  private async requestState(method: HttpMethod, path: string, body?: unknown): Promise<DemoStoreState> {
    try {
      const response = await this.request<MutationResponse>(method, path, body);
      if (response.createdProjectId) this.selectProject(response.createdProjectId);
      return this.accept(response);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return this.signedOutState();
      throw error;
    }
  }

  private endSession(): DemoStoreState {
    const hadSession = this.snapshot !== null;
    this.snapshot = null;
    if (hadSession) notifySessionExpired();
    return this.signedOutState();
  }

  private accept(response: BootstrapState): DemoStoreState {
    if (!Array.isArray(response.projects) || !response.owner) {
      throw new ApiError(502, 'The server sent an incomplete answer. Refresh the page.', {
        code: 'invalid_response',
        messageAr: 'رد السيرفر ناقص. حدّث الصفحة.',
      });
    }
    this.snapshot = {
      owner: response.owner,
      projects: response.projects,
      snapshots: response.snapshots ?? [],
      campaigns: response.campaigns ?? [],
      leads: response.leads ?? [],
      posts: response.posts ?? [],
      workflows: response.workflows ?? [],
      workflowRuns: response.workflowRuns ?? [],
      notifications: response.notifications ?? [],
      competitors: response.competitors ?? [],
      weeklyReports: response.weeklyReports ?? [],
      buyerActions: response.buyerActions ?? [],
      library: response.library ?? [],
      rollingBufferDaysReady: response.rollingBufferDaysReady ?? {},
      storeOrders: response.storeOrders ?? [],
      competitorRadar: response.competitorRadar ?? [],
    };
    this.rememberLocale(response.owner.preferredLocale);
    return this.toState(this.snapshot);
  }

  private toState(snapshot: BootstrapState): DemoStoreState {
    const wanted = this.activeProjectId;
    const known = wanted === 'all' || snapshot.projects.some((p) => p.id === wanted);
    return {
      ...snapshot,
      isAuthenticated: true,
      activeProjectId: known && wanted ? wanted : (snapshot.projects[0]?.id ?? 'all'),
    };
  }

  private signedOutState(): DemoStoreState {
    return {
      isAuthenticated: false,
      owner: { id: '', email: '', fullName: '', phone: '', preferredLocale: this.locale, updatedAt: '' },
      projects: [],
      activeProjectId: this.activeProjectId ?? 'all',
      snapshots: [],
      campaigns: [],
      leads: [],
      posts: [],
      workflows: [],
      workflowRuns: [],
      notifications: [],
      competitors: [],
      weeklyReports: [],
      buyerActions: [],
      library: [],
      rollingBufferDaysReady: {},
    };
  }

  private selectProject(projectId: string): void {
    this.activeProjectId = projectId;
    writeStored(ACTIVE_PROJECT_KEY, projectId);
  }

  private rememberLocale(locale: Locale): void {
    this.locale = locale;
    writeStored(LOCALE_KEY, locale);
  }

  private demoOnly(): ApiError {
    return new ApiError(400, 'This is only available in the browser demo.', {
      code: 'demo_only',
      messageAr: 'متاح في النسخة التجريبية بس.',
    });
  }
}
