import { applyToCampaign, mergePlan, planMediaBuys, recentlyChanged, spentThisMonth } from '../views/ads/mediaBuyer';
import type {
  AppNotification,
  ContentPost,
  DemoStoreState,
  LeadStatus,
  NewCompetitorInput,
  NewProjectInput,
  Platform,
  Project,
  ProjectChannelsPatch,
  WeeklyReport,
  LibraryItem,
  WhatsAppLead,
  WorkflowRun,
} from '../types/domain';
import { addDays, cairoTimeToIso, getTodayIsoDate, toCairoDate } from './dates';
import { DEMO_CREDENTIALS } from './demoCredentials';
import { getVariants } from './generatedVariants';
import { buildCustomCompetitor, buildWeeklyReport, simulateEgyptCommentResponder } from './intelData';
import { computeRollingBufferDays, createInitialDemoState, generateBaselineSnapshotsForProject } from './mockData';
import type {
  CommentSimulation,
  CommentSimulationInput,
  GrowthRepository,
  LoginResult,
  NewLeadInput,
  NewNotificationInput,
  MediaBuyerPatch,
  OwnerProfilePatch,
  LibraryItemPatch,
  LibraryUpload,
  PostDetailsPatch,
  VoiceSynthesis,
  WhatsAppSimulation,
  WhatsAppSimulationInput,
} from './repository';
import { simulateWhatsAppReply } from './whatsappSimulator';

const STORAGE_KEY = 'orbit_demo_v4';
const OLD_STORAGE_KEYS = ['growth_command_demo_v2', 'orbit_demo_v3'];

let idCounter = 0;
function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function isCurrentShape(state: DemoStoreState | null): state is DemoStoreState {
  return (
    !!state &&
    [state.projects, state.snapshots, state.notifications, state.competitors, state.weeklyReports, state.buyerActions].every(Array.isArray) &&
    !!state.rollingBufferDaysReady
  );
}

function normalizeHashtags(tags: string[]): string[] {
  return tags
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .map((t) => (t.startsWith('#') ? t : `#${t.replace(/\s+/g, '')}`));
}

function recomputeBufferMap(projects: Project[], posts: ContentPost[]): Record<string, number> {
  const today = getTodayIsoDate();
  const map: Record<string, number> = {};
  for (const project of projects) {
    map[project.id] = computeRollingBufferDays(posts, project.id, today);
  }
  return map;
}

function buildGeneratedDayPosts(project: Project, dateIso: string, seedIndex: number): ContentPost[] {
  const imageBank = getVariants(project, 'image');
  const videoBank = getVariants(project, 'short_video');

  // 0 is a valid target: the owner may want images only, or videos only.
  const imagesCount = Math.max(0, Math.min(5, project.dailyPostsTarget));
  const videosCount = Math.max(0, Math.min(3, project.dailyVideosTarget));

  const created: ContentPost[] = [];
  const imagePlatforms: Platform[] = ['facebook', 'instagram', 'facebook'];
  const videoPlatforms: Platform[] = ['tiktok', 'instagram'];
  // Workflow 01 publishes at 10:00, 15:00 and 20:00 Cairo.
  const imageHours = [10, 15];
  const videoHours = [20];

  for (let i = 0; i < imagesCount; i += 1) {
    const tpl = imageBank[(seedIndex + i) % imageBank.length];
    const hour = imageHours[i % imageHours.length];
    created.push({
      id: newId(`post-gen-${project.id}-img`),
      projectId: project.id,
      platform: imagePlatforms[i % imagePlatforms.length],
      mediaType: 'image',
      title: tpl.title,
      caption: tpl.caption,
      hashtags: tpl.hashtags,
      ctaText: tpl.ctaText,
      generatorStack: 'Claude + Gemini',
      status: 'scheduled',
      approvalStatus: 'pending_review',
      isBoosted: false,
      scheduledFor: cairoTimeToIso(dateIso, hour),
      publishedAt: null,
      views: 0,
      reach: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      engagement: 0,
      clicks: 0,
      visualHeadline: tpl.visualHeadline,
      visualStyle: tpl.visualStyle,
    });
  }

  for (let v = 0; v < videosCount; v += 1) {
    const tpl = videoBank[(seedIndex + v) % videoBank.length];
    const hour = videoHours[v % videoHours.length];
    created.push({
      id: newId(`post-gen-${project.id}-vid`),
      projectId: project.id,
      platform: videoPlatforms[v % videoPlatforms.length],
      mediaType: 'short_video',
      title: tpl.title,
      caption: tpl.caption,
      hashtags: tpl.hashtags,
      ctaText: tpl.ctaText,
      generatorStack: 'Claude + FFmpeg',
      status: 'scheduled',
      approvalStatus: 'pending_review',
      isBoosted: false,
      scheduledFor: cairoTimeToIso(dateIso, hour),
      publishedAt: null,
      views: 0,
      reach: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      engagement: 0,
      clicks: 0,
      visualHeadline: tpl.visualHeadline,
      visualStyle: tpl.visualStyle,
      videoDurationSec: 20 + ((seedIndex + v) % 5),
      videoScenes: tpl.videoScenes,
    });
  }

  return created;
}

/** Browser-only demo: the whole dashboard runs on sample data kept in localStorage. */
export class LocalDemoRepository implements GrowthRepository {
  readonly mode = 'local' as const;

  /** Keeps the session working when storage is blocked or full. */
  private memory: DemoStoreState | null = null;

  private readRaw(): DemoStoreState {
    if (!this.memory) {
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as DemoStoreState | null;
        if (isCurrentShape(stored)) this.memory = stored;
        OLD_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
      } catch {
        // Unreadable data is replaced with a fresh demo below.
      }
    }
    if (this.memory) return this.memory;
    const fresh = createInitialDemoState();
    this.saveState(fresh);
    return fresh;
  }

  private saveState(state: DemoStoreState): void {
    this.memory = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage is blocked or full: `memory` still holds the change for this page view.
    }
  }

  async loadState(): Promise<DemoStoreState> {
    return this.readRaw();
  }

  async login(password: string): Promise<LoginResult> {
    const current = this.readRaw();
    const isMatch = password === DEMO_CREDENTIALS.password;
    if (!isMatch) {
      return {
        ok: false,
        state: current,
        message:
          current.owner.preferredLocale === 'ar'
            ? 'الباسورد غلط. جرّب تاني.'
            : 'That password is not correct.',
      };
    }
    return { ok: true, state: await this.loginDemo() };
  }

  async loginDemo(): Promise<DemoStoreState> {
    const next: DemoStoreState = { ...this.readRaw(), isAuthenticated: true };
    this.saveState(next);
    return next;
  }

  async logout(): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = { ...current, isAuthenticated: false };
    this.saveState(next);
    return next;
  }

  async setActiveProject(projectId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = { ...current, activeProjectId: projectId };
    this.saveState(next);
    return next;
  }

  async updateOwnerProfile(
    patch: OwnerProfilePatch,
  ): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      owner: {
        ...current.owner,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    };
    this.saveState(next);
    return next;
  }

  async addProject(input: NewProjectInput): Promise<DemoStoreState> {
    const current = this.readRaw();
    const slugBase =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'project';
    const id = newId(`proj-${slugBase}`);
    const slugTaken = current.projects.some((p) => p.slug === slugBase);
    const today = getTodayIsoDate();

    const whatsappNumber = input.whatsappNumber.trim() || '+201000000000';
    const minDelay = Math.max(1, input.typingDelayMinSec ?? 4);
    const maxDelay = Math.max(minDelay, input.typingDelayMaxSec ?? 11);

    const createdProject: Project = {
      id,
      slug: slugTaken ? id.replace(/^proj-/, '') : slugBase,
      name: input.name.trim(),
      nameAr: input.nameAr.trim() || input.name.trim(),
      industry: input.industry.trim() || 'Food & Beverage',
      country: 'EG',
      currency: 'EGP',
      brandColor: input.brandColor || '#22C55E',
      whatsappNumber,
      dealAlertPhone: input.dealAlertPhone?.trim() || whatsappNumber,
      escalationPhone: input.escalationPhone?.trim() || current.owner.phone,
      typingDelayMinSec: minDelay,
      typingDelayMaxSec: maxDelay,
      dailyPostsTarget: Math.max(0, input.dailyPostsTarget ?? 2),
      dailyVideosTarget: Math.max(0, input.dailyVideosTarget ?? 1),
      avgDealValueEgp: input.avgDealValueEgp ?? 1500,
      publicPriceSummary: input.publicPriceSummary?.trim() || undefined,
      brandVoiceRules: input.brandVoiceRules?.trim() || undefined,
      weeklyDigestPhone:
        input.weeklyDigestPhone?.trim() || input.dealAlertPhone?.trim() || whatsappNumber,
      autoLearnedBestHook: input.autoLearnedBestHook?.trim() || undefined,
      fbPageId: input.fbPageId.trim() || `${slugBase}.eg`,
      igAccountId: input.igAccountId.trim() || `@${slugBase}.eg`,
      tiktokHandle: input.tiktokHandle.trim() || `@${slugBase}_eg`,
      postingCadencePerDay: input.postingCadencePerDay,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    const baselineSnapshots = generateBaselineSnapshotsForProject(
      id,
      input.postingCadencePerDay,
      today,
      0.85,
    );

    // Seed Day 0 initial rolling queue posts for the brand new project
    const initialPosts = buildGeneratedDayPosts(createdProject, today, 0);
    const nextProjects = [...current.projects, createdProject];
    const nextPosts = [...initialPosts, ...current.posts];

    const next: DemoStoreState = {
      ...current,
      projects: nextProjects,
      activeProjectId: id,
      snapshots: [...current.snapshots, ...baselineSnapshots],
      posts: nextPosts,
      rollingBufferDaysReady: recomputeBufferMap(nextProjects, nextPosts),
    };
    this.saveState(next);
    return next;
  }

  /** Local mode has no store to read: the state stays as it is. */
  async syncStore(_projectId: string): Promise<DemoStoreState> {
    return this.readRaw();
  }

  async updateProjectChannels(projectId: string, patch: Partial<ProjectChannelsPatch>): Promise<DemoStoreState> {
    const current = this.readRaw();
    const cleanOptionalUrl = (val: string | undefined): string | undefined => {
      if (val === undefined) return undefined;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    };

    const next: DemoStoreState = {
      ...current,
      projects: current.projects.map((p) => {
        if (p.id !== projectId) return p;

        const nextMin =
          patch.typingDelayMinSec !== undefined
            ? Math.max(1, Math.round(patch.typingDelayMinSec))
            : p.typingDelayMinSec;
        const nextMax =
          patch.typingDelayMaxSec !== undefined
            ? Math.max(nextMin, Math.round(patch.typingDelayMaxSec))
            : Math.max(nextMin, p.typingDelayMaxSec);

        return {
          ...p,
          ...(patch.whatsappNumber !== undefined ? { whatsappNumber: patch.whatsappNumber.trim() } : {}),
          ...(patch.dealAlertPhone !== undefined ? { dealAlertPhone: patch.dealAlertPhone.trim() } : {}),
          ...(patch.escalationPhone !== undefined ? { escalationPhone: patch.escalationPhone.trim() } : {}),
          typingDelayMinSec: nextMin,
          typingDelayMaxSec: nextMax,
          ...(patch.dailyPostsTarget !== undefined
            ? { dailyPostsTarget: Math.max(0, Math.min(5, Math.round(patch.dailyPostsTarget))) }
            : {}),
          ...(patch.dailyVideosTarget !== undefined
            ? { dailyVideosTarget: Math.max(0, Math.min(3, Math.round(patch.dailyVideosTarget))) }
            : {}),
          ...(patch.avgDealValueEgp !== undefined
            ? { avgDealValueEgp: Math.max(0, Number(patch.avgDealValueEgp)) }
            : {}),
          ...(patch.publicPriceSummary !== undefined
            ? { publicPriceSummary: patch.publicPriceSummary.trim() }
            : {}),
          ...(patch.brandVoiceRules !== undefined
            ? { brandVoiceRules: patch.brandVoiceRules.trim() }
            : {}),
          ...(patch.weeklyDigestPhone !== undefined
            ? { weeklyDigestPhone: patch.weeklyDigestPhone.trim() }
            : {}),
          ...(patch.autoLearnedBestHook !== undefined
            ? { autoLearnedBestHook: patch.autoLearnedBestHook.trim() }
            : {}),
          ...(patch.fbPageId !== undefined ? { fbPageId: patch.fbPageId.trim() } : {}),
          ...(patch.fbPageUrl !== undefined ? { fbPageUrl: cleanOptionalUrl(patch.fbPageUrl) } : {}),
          ...(patch.storeUrl !== undefined ? { storeUrl: cleanOptionalUrl(patch.storeUrl)?.replace(/\/+$/, '') } : {}),
          ...(patch.igAccountId !== undefined ? { igAccountId: patch.igAccountId.trim() } : {}),
          ...(patch.igProfileUrl !== undefined ? { igProfileUrl: cleanOptionalUrl(patch.igProfileUrl) } : {}),
          ...(patch.tiktokHandle !== undefined ? { tiktokHandle: patch.tiktokHandle.trim() } : {}),
          ...(patch.tiktokProfileUrl !== undefined
            ? { tiktokProfileUrl: cleanOptionalUrl(patch.tiktokProfileUrl) }
            : {}),
          ...(patch.postingCadencePerDay !== undefined
            ? { postingCadencePerDay: patch.postingCadencePerDay }
            : {}),
          ...(patch.brandColor !== undefined ? { brandColor: patch.brandColor } : {}),
          ...(patch.brandAccent !== undefined ? { brandAccent: patch.brandAccent } : {}),
          ...(patch.brandStyle !== undefined ? { brandStyle: patch.brandStyle } : {}),
          ...(patch.salesFacts !== undefined ? { salesFacts: patch.salesFacts.trim() } : {}),
        };
      }),
    };
    this.saveState(next);
    return next;
  }

  async updateCampaignNotes(campaignId: string, notes: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      campaigns: current.campaigns.map((c) =>
        c.id === campaignId
          ? { ...c, performanceNotes: notes, updatedAt: new Date().toISOString() }
          : c,
      ),
    };
    this.saveState(next);
    return next;
  }

  async updateLeadStatus(leadId: string, status: LeadStatus): Promise<DemoStoreState> {
    const current = this.readRaw();
    const clearsHandoff =
      status === 'contacted' || status === 'demo_booked' || status === 'won' || status === 'lost';
    const next: DemoStoreState = {
      ...current,
      leads: current.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              status,
              ...(clearsHandoff && l.needsHuman ? { needsHuman: false } : {}),
            }
          : l,
      ),
    };
    this.saveState(next);
    return next;
  }

  async addSimulatedLead(lead: NewLeadInput): Promise<DemoStoreState> {
    const current = this.readRaw();
    const newLead: WhatsAppLead = {
      ...lead,
      id: newId('lead'),
      createdAt: new Date().toISOString(),
    };
    const next: DemoStoreState = {
      ...current,
      leads: [newLead, ...current.leads],
    };
    this.saveState(next);
    return next;
  }

  async approvePost(postId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const nextPosts: ContentPost[] = current.posts.map((post) => {
      if (post.id !== postId) return post;
      return {
        ...post,
        approvalStatus: 'approved',
        status: post.status === 'draft' ? 'scheduled' : post.status,
      };
    });
    const next: DemoStoreState = {
      ...current,
      posts: nextPosts,
      rollingBufferDaysReady: recomputeBufferMap(current.projects, nextPosts),
    };
    this.saveState(next);
    return next;
  }

  async regeneratePost(postId: string, feedback?: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const target = current.posts.find((p) => p.id === postId);
    if (!target) return current;

    const project = current.projects.find((p) => p.id === target.projectId);
    if (!project) return current;
    const bank = getVariants(project, target.mediaType);

    // Pick a distinct alternative that does not match the current title
    const currentIdx = bank.findIndex((v) => v.title === target.title);
    const nextIdx =
      currentIdx >= 0
        ? (currentIdx + 1) % bank.length
        : (target.id.length + target.title.length) % bank.length;
    const variant = bank[nextIdx];
    const trimmedNote = feedback?.trim();

    const nextPosts: ContentPost[] = current.posts.map((post) => {
      if (post.id !== postId) return post;
      return {
        ...post,
        title: variant.title,
        // The note lives in revisionNote: it must never end up in the public caption.
        caption: variant.caption,
        hashtags: variant.hashtags,
        ctaText: variant.ctaText,
        visualHeadline: variant.visualHeadline,
        visualStyle: variant.visualStyle,
        ...(variant.videoScenes ? { videoScenes: variant.videoScenes } : {}),
        approvalStatus: 'pending_review',
        // The old render no longer matches the new copy.
        assetUrl: undefined,
        revisionNote: trimmedNote || 'Fresh AI hook & caption generated',
      };
    });

    const newNotification: AppNotification = {
      id: newId('notif'),
      projectId: target.projectId,
      type: 'content_regenerated',
      title: `AI Regenerated: ${variant.title.slice(0, 44)}`,
      titleAr: `تم إعادة توليد محتوى جديد لـ ${project.nameAr}`,
      message: trimmedNote
        ? `Updated ${target.mediaType === 'short_video' ? 'short video' : 'image post'} based on your note ("${trimmedNote}"). Ready for review.`
        : `Fresh bilingual copy, hashtags, and visual angle generated for ${target.platform}. Ready for review.`,
      messageAr: trimmedNote
        ? `تم تحديث ${target.mediaType === 'short_video' ? 'الفيديو القصير' : 'المنشور'} بناءً على ملاحظتك ("${trimmedNote}") — جاهز للاعتماد.`
        : `تم توليد نص وهاشتاجات وزاوية بصرية جديدة جاهزة للمراجعة والاعتماد.`,
      read: false,
      createdAt: new Date().toISOString(),
      targetTab: 'content-monitor',
    };

    const next: DemoStoreState = {
      ...current,
      posts: nextPosts,
      notifications: [newNotification, ...current.notifications].slice(0, 30),
    };
    this.saveState(next);
    return next;
  }

  async updatePostDetails(
    postId: string,
    patch: PostDetailsPatch,
  ): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      posts: current.posts.map((post) => {
        if (post.id !== postId) return post;
        return {
          ...post,
          ...(patch.title !== undefined ? { title: patch.title.trim() || post.title } : {}),
          ...(patch.caption !== undefined ? { caption: patch.caption.trim() } : {}),
          ...(patch.hashtags !== undefined ? { hashtags: normalizeHashtags(patch.hashtags) } : {}),
          ...(patch.ctaText !== undefined ? { ctaText: patch.ctaText.trim() } : {}),
        };
      }),
    };
    this.saveState(next);
    return next;
  }

  async generateNextRollingDay(projectId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const today = getTodayIsoDate();

    let targetProject: Project | undefined;
    if (projectId === 'all') {
      // Pick the project with the lowest rolling buffer so the button always fills the biggest gap
      targetProject = [...current.projects].sort(
        (a, b) =>
          (current.rollingBufferDaysReady[a.id] ?? 0) - (current.rollingBufferDaysReady[b.id] ?? 0),
      )[0];
    } else {
      targetProject = current.projects.find((p) => p.id === projectId);
    }

    if (!targetProject) return current;

    // Find latest scheduled/draft date for this project >= today
    const existingDates = current.posts
      .filter((p) => p.projectId === targetProject.id && p.status !== 'published')
      .map((p) => toCairoDate(p.scheduledFor))
      .filter((d) => d >= today)
      .sort();

    const latestDate = existingDates.length > 0 ? existingDates[existingDates.length - 1] : addDays(today, -1);
    const nextDate = addDays(latestDate, 1);

    const newDayPosts = buildGeneratedDayPosts(targetProject, nextDate, existingDates.length);
    const nextPosts = [...current.posts, ...newDayPosts];
    const nextBufferMap = recomputeBufferMap(current.projects, nextPosts);
    const daysNow = nextBufferMap[targetProject.id] ?? 1;

    const newNotification: AppNotification = {
      id: newId('notif'),
      projectId: targetProject.id,
      type: 'buffer_ready',
      title: `Rolling Day Generated (${nextDate}) — ${targetProject.name}`,
      titleAr: `تم توليد محتوى يوم جديد (${nextDate}) — ${targetProject.nameAr}`,
      message: `Added ${targetProject.dailyPostsTarget} image posts + ${targetProject.dailyVideosTarget} short video for ${nextDate}. Buffer now at ${daysNow} upcoming days.`,
      messageAr: `تمت إضافة ${targetProject.dailyPostsTarget} منشورات صور + ${targetProject.dailyVideosTarget} فيديو قصير ليوم ${nextDate}. الرصيد الآن ${daysNow} أيام مجدولة.`,
      read: false,
      createdAt: new Date().toISOString(),
      targetTab: 'content-monitor',
    };

    const next: DemoStoreState = {
      ...current,
      posts: nextPosts,
      rollingBufferDaysReady: nextBufferMap,
      notifications: [newNotification, ...current.notifications].slice(0, 30),
    };
    this.saveState(next);
    return next;
  }

  async pushNotification(input: NewNotificationInput): Promise<DemoStoreState> {
    const current = this.readRaw();
    const notif: AppNotification = {
      ...input,
      id: newId('notif'),
      createdAt: new Date().toISOString(),
      read: false,
    };
    const next: DemoStoreState = {
      ...current,
      notifications: [notif, ...current.notifications].slice(0, 30),
    };
    this.saveState(next);
    return next;
  }

  async markNotificationRead(id: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      notifications: current.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    };
    this.saveState(next);
    return next;
  }

  async markAllNotificationsRead(): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      notifications: current.notifications.map((n) => ({ ...n, read: true })),
    };
    this.saveState(next);
    return next;
  }

  async addCompetitor(input: NewCompetitorInput): Promise<DemoStoreState> {
    const current = this.readRaw();
    const project = current.projects.find((p) => p.id === input.projectId);
    if (!project) throw new Error('Choose a project before adding a competitor.');
    if (!input.name.trim()) throw new Error('Enter the competitor name.');
    const next: DemoStoreState = {
      ...current,
      competitors: [buildCustomCompetitor(input, project), ...current.competitors],
    };
    this.saveState(next);
    return next;
  }

  async uploadLibraryItem(projectId: string, file: File, options: LibraryUpload): Promise<DemoStoreState> {
    const current = this.readRaw();
    if (!current.projects.some((p) => p.id === projectId)) throw new Error('Choose one project first.');
    const video = file.type.startsWith('video/');
    if (!video && !file.type.startsWith('image/')) throw new Error('ارفع صورة أو فيديو.');
    // Small pictures survive a reload in the demo; anything bigger lives until the page closes.
    const url = !video && file.size < 1_500_000
      ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('مقدرناش نقرا الملف.'));
          reader.readAsDataURL(file);
        })
      : URL.createObjectURL(file);
    options.onProgress?.(1);
    const item: LibraryItem = {
      id: newId('lib'),
      projectId,
      kind: options.kind,
      mediaType: video ? 'video' : 'image',
      url,
      label: options.label?.trim() ?? '',
      note: options.note?.trim() || null,
      sizeBytes: file.size,
      createdAt: new Date().toISOString(),
    };
    const next: DemoStoreState = { ...current, library: [item, ...(current.library ?? [])] };
    this.saveState(next);
    return next;
  }

  async updateLibraryItem(itemId: string, patch: LibraryItemPatch): Promise<DemoStoreState> {
    const current = this.readRaw();
    const library = (current.library ?? []).map((item) =>
      item.id === itemId
        ? {
            ...item,
            ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
            ...(patch.note !== undefined ? { note: patch.note?.trim() || null } : {}),
            ...(patch.kind ? { kind: patch.kind } : {}),
          }
        : item
    );
    const next: DemoStoreState = { ...current, library };
    this.saveState(next);
    return next;
  }

  async deleteLibraryItem(itemId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = { ...current, library: (current.library ?? []).filter((item) => item.id !== itemId) };
    this.saveState(next);
    return next;
  }

  async runCompetitorRadar(): Promise<DemoStoreState> {
    // The browser demo has no internet search: the real dashboard does it with the backend.
    throw new Error('البحث عن المنافسين على النت شغال في النسخة الحقيقية بس، مش في التجربة.');
  }

  async removeCompetitor(id: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = { ...current, competitors: current.competitors.filter((c) => c.id !== id) };
    this.saveState(next);
    return next;
  }

  async generateWeeklyReport(projectId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const project = current.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Choose one project to build its weekly report.');
    const report: WeeklyReport = {
      ...buildWeeklyReport({ project, ...current }),
      id: newId('report'),
      sentToPhone: null,
      sentAt: null,
      createdAt: new Date().toISOString(),
    };
    // Rebuilding the same week replaces the unsent draft instead of stacking copies.
    const others = current.weeklyReports.filter(
      (r) => r.projectId !== projectId || r.weekEnd !== report.weekEnd || r.sentAt !== null,
    );
    const next: DemoStoreState = { ...current, weeklyReports: [report, ...others] };
    this.saveState(next);
    return next;
  }

  async setMediaBuyer(projectId: string, patch: MediaBuyerPatch): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      projects: current.projects.map((p) =>
        p.id === projectId
          ? { ...p, mediaBuyerMode: patch.mode ?? p.mediaBuyerMode, adMonthlyBudgetEgp: patch.monthlyBudgetEgp ?? p.adMonthlyBudgetEgp }
          : p,
      ),
    };
    this.saveState(next);
    return this.runMediaBuyer(projectId);
  }

  async runMediaBuyer(projectId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const today = getTodayIsoDate();
    const nowIso = new Date().toISOString();
    let actions = current.buyerActions;
    for (const project of current.projects) {
      if ((projectId !== 'all' && project.id !== projectId) || project.status !== 'active') continue;
      const mode = project.mediaBuyerMode ?? 'suggest';
      if (mode === 'off') continue;
      const plan = planMediaBuys({
        project, campaigns: current.campaigns, posts: current.posts, leads: current.leads, today,
        spentThisMonthEgp: spentThisMonth(current.snapshots, project.id, today),
        recentlyChanged: recentlyChanged(actions),
      });
      actions = mergePlan(actions, project.id, plan.decisions, mode, nowIso, () => newId('buy'));
    }
    // Auto-approved changes are made at once: the demo has no Facebook to wait for.
    let campaigns = current.campaigns;
    actions = actions.map((a) => {
      if (a.status !== 'approved') return a;
      campaigns = campaigns.map((c) => applyToCampaign(c, a));
      return { ...a, status: 'applied', appliedAt: nowIso };
    });
    const next: DemoStoreState = { ...current, buyerActions: actions.slice(0, 200), campaigns };
    this.saveState(next);
    return next;
  }

  async decideBuyerAction(actionId: string, decision: 'approve' | 'dismiss'): Promise<DemoStoreState> {
    const current = this.readRaw();
    const action = current.buyerActions.find((a) => a.id === actionId);
    if (!action || action.status !== 'proposed') return current;
    const nowIso = new Date().toISOString();
    const done = { ...action, decidedAt: nowIso, ...(decision === 'approve' ? { status: 'applied' as const, appliedAt: nowIso } : { status: 'dismissed' as const }) };
    const next: DemoStoreState = {
      ...current,
      buyerActions: current.buyerActions.map((a) => (a.id === actionId ? done : a)),
      campaigns: decision === 'approve' ? current.campaigns.map((c) => applyToCampaign(c, done)) : current.campaigns,
    };
    this.saveState(next);
    return next;
  }

  async toggleWorkflowStatus(workflowId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const next: DemoStoreState = {
      ...current,
      workflows: current.workflows.map((w) =>
        w.id === workflowId ? { ...w, status: w.status === 'active' ? 'paused' : 'active' } : w,
      ),
    };
    this.saveState(next);
    return next;
  }

  async runWorkflow(workflowId: string): Promise<DemoStoreState> {
    const current = this.readRaw();
    const wf = current.workflows.find((w) => w.id === workflowId);
    if (!wf) return current;

    const nowIso = new Date().toISOString();
    const paused = wf.status === 'paused';
    const activeProject =
      current.projects.find((p) => p.id === current.activeProjectId)?.name ?? 'All Active Projects';

    const newRun: WorkflowRun = {
      id: newId('run'),
      workflowId: wf.id,
      workflowFilename: wf.filename,
      projectName: wf.id === 'wf-02' || wf.id === 'wf-04' ? `All Active Projects (${current.projects.length})` : activeProject,
      status: paused ? 'warning' : 'success',
      startedAt: nowIso,
      durationMs: paused ? 40 : wf.avgDurationMs,
      summary: paused ? 'Skipped: this automation is paused.' : 'Demo run finished. Nothing was sent or published.',
    };

    const next: DemoStoreState = {
      ...current,
      workflows: current.workflows.map((w) =>
        w.id === workflowId ? { ...w, lastRunAt: nowIso } : w,
      ),
      workflowRuns: [newRun, ...current.workflowRuns].slice(0, 20),
    };
    this.saveState(next);
    return next;
  }

  async resetDemoData(): Promise<DemoStoreState> {
    const fresh = createInitialDemoState();
    fresh.isAuthenticated = true;
    this.saveState(fresh);
    return fresh;
  }

  async simulateWhatsAppReply(input: WhatsAppSimulationInput): Promise<WhatsAppSimulation> {
    return simulateWhatsAppReply(input.project, input.messageText, input.history ?? []);
  }

  async simulateCommentReply(input: CommentSimulationInput): Promise<CommentSimulation> {
    const result = simulateEgyptCommentResponder(input.commentText, input.project);
    return {
      publicReply: result.publicCommentReply,
      dmReply: result.autoDmReply,
      whatsappLink: result.whatsappLink,
      includesPublicPrice: result.includesPublicPrice,
      isPriceInquiry: result.isPriceInquiry,
      mode: 'demo',
    };
  }

  async synthesizeVoice(): Promise<VoiceSynthesis> {
    return { url: null, note: 'Voice notes need the live server. The browser demo shows the script only.' };
  }
}
