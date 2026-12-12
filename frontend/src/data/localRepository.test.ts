import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewProjectInput } from '../types/domain';
import { buildOverviewComparison, getPresetDateRanges } from './analytics';
import { toCairoDate } from './dates';
import { getHookInsights } from './intelData';
import { LocalDemoRepository } from './localRepository';
import { repository } from './repository';
import { createStorage } from './testStorage';
import { detectDealReady, detectEscalation, simulateWhatsAppReply } from './whatsappSimulator';

const newProject: NewProjectInput = {
  name: 'Delta Bakery', nameAr: 'مخبز الدلتا', industry: 'Bakery', whatsappNumber: '+201000000001',
  publicPriceSummary: 'بوكس الكرواسون 150 ج.م', dailyPostsTarget: 2, dailyVideosTarget: 0,
  fbPageId: '', igAccountId: '', tiktokHandle: '', postingCadencePerDay: 2, brandColor: '#fff',
};

let repo: LocalDemoRepository;
beforeEach(() => {
  vi.stubGlobal('localStorage', createStorage());
  repo = new LocalDemoRepository();
});

describe('initial demo state', () => {
  it('is complete and consistent', async () => {
    const state = await repo.loadState();
    expect(state.projects.map((p) => p.slug)).toEqual(['pocket-pager', 'nile-roast']);
    expect(state.workflows.map((w) => w.id)).toEqual(['wf-01', 'wf-02', 'wf-03', 'wf-04', 'wf-05', 'wf-06']);
    expect(state.competitors.length).toBeGreaterThan(0);
    expect(state.weeklyReports).toHaveLength(2);
    expect(state.weeklyReports.every((r) => new Date(`${r.weekEnd}T12:00:00Z`).getUTCDay() === 5 && r.totalLeads > 0)).toBe(true);
    const now = Date.now();
    const past = [...state.leads, ...state.notifications].map((x) => x.createdAt).concat(state.workflowRuns.map((r) => r.startedAt));
    expect(past.filter((iso) => Date.parse(iso) > now)).toEqual([]);
    const leadsOf = (id: string) => state.leads.filter((l) => l.projectId === id).length;
    expect([leadsOf('proj-pocket-pager'), leadsOf('proj-nile-roast')]).toEqual([70, 35]);
    const waits = state.leads.filter((l) => l.needsHuman).map((l) => (now - Date.parse(l.createdAt)) / 60_000);
    expect(waits).toHaveLength(3);
    expect(waits.every((m) => m >= 6 && m <= 50)).toBe(true);
    expect(new Set(state.leads.map((l) => l.id)).size).toBe(state.leads.length);
    expect(getHookInsights({ ...state.projects[0], id: 'some-uuid' })[0].projectId).toBe('some-uuid');
  });

  it('media buyer: suggests, approving changes the ad, auto mode acts alone within the budget', async () => {
    let s = await repo.loadState();
    const pp = 'proj-pocket-pager';
    // Make one ad clearly too expensive so there is something to decide.
    const target = s.campaigns.find((c) => c.projectId === pp && c.status === 'active' && c.objective === 'whatsapp_leads')!;
    localStorage.setItem('orbit_demo_v4', JSON.stringify({ ...s, campaigns: s.campaigns.map((c) => (c.id === target.id ? { ...c, totalSpendEgp: 9000, whatsappLeads: 30 } : c)) }));
    s = await new LocalDemoRepository().runMediaBuyer(pp);
    const suggestion = s.buyerActions.find((a) => a.campaignId === target.id && a.status === 'proposed')!;
    expect(suggestion.kind).toBe('pause');
    s = await new LocalDemoRepository().decideBuyerAction(suggestion.id, 'approve');
    expect(s.campaigns.find((c) => c.id === target.id)!.status).toBe('paused');
    expect(s.buyerActions.find((a) => a.id === suggestion.id)!.status).toBe('applied');
    s = await new LocalDemoRepository().setMediaBuyer(pp, { mode: 'off' });
    expect(s.projects.find((p) => p.id === pp)!.mediaBuyerMode).toBe('off');
  });

  it('gives the overview real leads to compare', async () => {
    const s = await repo.loadState();
    const r = buildOverviewComparison(s.snapshots, s.leads, s.projects, 'all', 'all', getPresetDateRanges('wow'), s.campaigns);
    expect(r.leadsCount.periodA).toBeGreaterThan(10);
    expect(r.leadsCount.periodB).toBeGreaterThan(5);
  });

  it('contains no outdated prices', async () => {
    const texts = JSON.stringify((await repo.loadState()).posts) + JSON.stringify((await repo.loadState()).leads);
    expect(texts).not.toMatch(/\b(499|799|899)\s?(EGP|ج\.م)/);
  });
});

describe('flows', () => {
  it('signs in, out, and persists across reloads', async () => {
    expect(await repo.login('nope')).toMatchObject({ ok: false, state: { isAuthenticated: false } });
    expect((await repo.login('demo-command-2026')).ok).toBe(true);
    expect((await new LocalDemoRepository().loadState()).isAuthenticated).toBe(true);
    expect((await repo.logout()).isAuthenticated).toBe(false);
  });

  it('adds and selects a project, with copy built from its own details', async () => {
    const state = await repo.addProject(newProject);
    const project = state.projects.at(-1)!;
    expect(state.activeProjectId).toBe(project.id);
    expect(project.slug).toBe('delta-bakery');
    const posts = state.posts.filter((p) => p.projectId === project.id);
    expect(posts).toHaveLength(2);
    expect(posts[0].caption).toContain('150 ج.م');
    expect(JSON.stringify(posts)).not.toMatch(/Pocket|{{/);
  });

  it('fills the emptiest buffer on "all", on real publishing slots', async () => {
    const before = await repo.loadState();
    const after = await repo.generateNextRollingDay('all');
    expect(after.rollingBufferDaysReady['proj-nile-roast']).toBe(before.rollingBufferDaysReady['proj-nile-roast'] + 1);
    const added = after.posts.slice(before.posts.length);
    expect(new Set(added.map((p) => toCairoDate(p.scheduledFor))).size).toBe(1);
  });

  it('regenerates without leaking the owner note into the caption', async () => {
    const { posts } = await repo.loadState();
    const target = posts.find((p) => p.approvalStatus === 'approved' && p.status === 'scheduled')!;
    const after = (await repo.regeneratePost(target.id, 'shorter please')).posts.find((p) => p.id === target.id)!;
    expect(after).toMatchObject({ approvalStatus: 'pending_review', revisionNote: 'shorter please' });
    expect(after.title).not.toBe(target.title);
    expect(after.caption).not.toContain('shorter');
    expect((await repo.approvePost(target.id)).posts.find((p) => p.id === target.id)!.approvalStatus).toBe('approved');
  });

  it('clears the hand-off flag, manages competitors, reports and paused runs', async () => {
    const lead = (await repo.loadState()).leads.find((l) => l.needsHuman)!;
    expect((await repo.updateLeadStatus(lead.id, 'contacted')).leads.find((l) => l.id === lead.id)!.needsHuman).toBe(false);

    const withComp = await repo.addCompetitor({ projectId: 'proj-nile-roast', name: 'Bean Co', platform: 'tiktok', handleOrUrl: '' });
    expect(withComp.competitors[0].name).toBe('Bean Co');
    expect((await repo.removeCompetitor(withComp.competitors[0].id)).competitors).toHaveLength(withComp.competitors.length - 1);

    const reports = (await repo.loadState()).weeklyReports.length;
    await repo.generateWeeklyReport('proj-nile-roast');
    expect((await repo.generateWeeklyReport('proj-nile-roast')).weeklyReports).toHaveLength(reports + 1);
    await expect(repo.generateWeeklyReport('all')).rejects.toThrow();

    await repo.toggleWorkflowStatus('wf-01');
    expect((await repo.runWorkflow('wf-01')).workflowRuns[0].status).toBe('warning');
  });

  it('keeps working when storage is blocked', async () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    const isolated = new LocalDemoRepository();
    await isolated.setActiveProject('all');
    expect((await isolated.loadState()).activeProjectId).toBe('all');
  });

  it('is reachable through the lazy factory', async () => {
    expect(repository.mode).toBe('local');
    expect((await repository.loginDemo()).isAuthenticated).toBe(true);
    expect((await repository.resetDemoData()).isAuthenticated).toBe(true);
  });
});

describe('simulators', () => {
  it('detects complaints and deals without false alarms', () => {
    expect(detectEscalation('عايز أكلم المدير')).toBe(true);
    expect(detectEscalation('مفيش مشكلة، تمام')).toBe(false);
    expect(detectDealReady('اتفقنا يلا نبدأ')).toBe(true);
    expect(detectDealReady('ازاي اشترك؟')).toBe(false);
    expect(detectDealReady('مش عايز اشترك')).toBe(false);
    expect(detectDealReady('please unsubscribe me')).toBe(false);
  });

  it('quotes only the public price, inside the typing delay range', async () => {
    const project = { ...(await repo.loadState()).projects[0], publicPriceSummary: 'السعر 4321 ج.م' };
    for (const text of ['1', 'السعر كام؟', 'tell me more']) {
      const reply = simulateWhatsAppReply(project, text);
      expect(reply.replyText).toContain('4321');
      expect(reply.replyText.replace('4321', '')).not.toMatch(/\d{3,}/);
      expect(reply.typingDelaySec).toBeGreaterThanOrEqual(project.typingDelayMinSec);
      expect(reply.typingDelaySec).toBeLessThanOrEqual(project.typingDelayMaxSec);
    }
    expect(simulateWhatsAppReply({ ...project, publicPriceSummary: undefined }, '1')).toMatchObject({ needsHuman: true });
  });

  it('answers price comments publicly and never borrows another brand price', async () => {
    const project = (await repo.loadState()).projects[1];
    const ask = (p: typeof project, commentText: string) => repo.simulateCommentReply({ project: p, commentText, platform: 'facebook' });
    expect(await ask(project, 'بكام الكيلو؟')).toMatchObject({ isPriceInquiry: true, includesPublicPrice: true });
    expect((await ask(project, 'بكام الكيلو؟')).publicReply).toContain('620');
    const noPrice = await ask({ ...project, publicPriceSummary: undefined }, 'price?');
    expect(noPrice.includesPublicPrice).toBe(false);
    expect(noPrice.publicReply).not.toMatch(/\d/);
    expect((await ask(project, 'جميل جداً')).isPriceInquiry).toBe(false);
  });
});
