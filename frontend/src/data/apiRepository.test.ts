import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BootstrapState, Project } from '../types/domain';
import { ApiError, getErrorMessage, onSessionExpired } from './apiClient';
import { ACTIVE_PROJECT_KEY, ApiRepository } from './apiRepository';
import { createStorage } from './testStorage';

const bootstrap = {
  owner: { id: 'o', email: 'o@x', fullName: 'O', phone: '', preferredLocale: 'en', updatedAt: '' },
  projects: [{ id: 'a', slug: 'pocket-pager' }, { id: 'b', slug: 'nile-roast' }],
  snapshots: [], campaigns: [], leads: [], posts: [], workflows: [], workflowRuns: [],
  notifications: [], competitors: [], weeklyReports: [], rollingBufferDaysReady: {},
} as unknown as BootstrapState;

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

async function signedIn(storage: Record<string, string> = {}) {
  vi.stubGlobal('localStorage', createStorage(storage));
  const repo = new ApiRepository();
  reply(200, { authenticated: true });
  reply(200, bootstrap);
  return { repo, state: await repo.loadState() };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', createStorage());
});

describe('session', () => {
  it('loads signed out without asking for data', async () => {
    reply(200, { authenticated: false });
    const state = await new ApiRepository().loadState();
    expect(state).toMatchObject({ isAuthenticated: false, projects: [], owner: { preferredLocale: 'ar' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('logs in, and explains a refused login', async () => {
    const repo = new ApiRepository();
    reply(401, { error: 'invalid_credentials', message: 'Wrong password.', messageAr: 'الباسورد غلط.' });
    expect(await repo.login('b')).toMatchObject({ ok: false, message: 'الباسورد غلط.', state: { isAuthenticated: false } });
    reply(200, { ok: true });
    reply(200, bootstrap);
    expect(await repo.login('b')).toMatchObject({ ok: true, state: { isAuthenticated: true } });
    expect(fetchMock.mock.lastCall?.[1]).toMatchObject({ credentials: 'same-origin' });
  });

  it('never shows an English server sentence: its Arabic one, else a general Arabic one', async () => {
    const { repo } = await signedIn();
    reply(409, { error: 'Conflict', message: 'This post is already published.', messageAr: 'البوست ده نزل خلاص.' });
    const own = await repo.approvePost('x').catch((e: unknown) => e);
    expect(getErrorMessage(own, 'ar')).toBe('البوست ده نزل خلاص.');
    reply(400, { error: 'Validation error', message: 'Field "caption" must be text.' });
    const general = await repo.approvePost('x').catch((e: unknown) => e);
    expect(getErrorMessage(general, 'ar')).toBe('في بيانات مش مظبوطة. راجعها وجرّب تاني.');
    expect(getErrorMessage(general, 'en')).toBe('Field "caption" must be text.');
  });

  it('a 401 on any call signs out and notifies once', async () => {
    const { repo } = await signedIn();
    const listener = vi.fn();
    const off = onSessionExpired(listener);
    reply(401, { error: 'unauthorized', message: 'Sign in.' });
    expect((await repo.approvePost('x')).isAuthenticated).toBe(false);
    reply(401, {});
    await expect(repo.synthesizeVoice({ project: {} as Project, text: 'hi' })).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  it('switches language before signing in without calling the server', async () => {
    expect((await new ApiRepository().updateOwnerProfile({ preferredLocale: 'ar' })).owner.preferredLocale).toBe('ar');
    expect(new ApiRepository()).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('errors', () => {
  it('maps server, proxy and network failures to readable errors', async () => {
    const { repo } = await signedIn();
    reply(502, { error: 'n8n_unreachable', message: 'n8n is not running.' });
    await expect(repo.runWorkflow('wf-01')).rejects.toMatchObject({ status: 502, code: 'n8n_unreachable', message: 'n8n is not running.' });
    reply(502, '<html>Bad gateway</html>');
    await expect(repo.runWorkflow('wf-01')).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('<') });
    reply(200, '<!doctype html>');
    await expect(repo.runWorkflow('wf-01')).rejects.toMatchObject({ code: 'invalid_response' });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const error = await repo.runWorkflow('wf-01').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'network_error' });
    expect(getErrorMessage(error, 'ar')).toMatch(/سيرفر/);
  });

  it('rejects demo-only actions', async () => {
    await expect(new ApiRepository().loginDemo()).rejects.toBeInstanceOf(ApiError);
    await expect(new ApiRepository().resetDemoData()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('active project', () => {
  it('keeps a valid choice and "all", and falls back when the project vanished', async () => {
    expect((await signedIn({ [ACTIVE_PROJECT_KEY]: 'b' })).state.activeProjectId).toBe('b');
    expect((await signedIn({ [ACTIVE_PROJECT_KEY]: 'all' })).state.activeProjectId).toBe('all');
    expect((await signedIn({ [ACTIVE_PROJECT_KEY]: 'gone' })).state.activeProjectId).toBe('a');
  });

  it('switches without a request and selects a created project', async () => {
    const { repo } = await signedIn();
    const calls = fetchMock.mock.calls.length;
    expect((await repo.setActiveProject('b')).activeProjectId).toBe('b');
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    reply(200, { ...bootstrap, projects: [...bootstrap.projects, { id: 'c' }], createdProjectId: 'c' });
    const created = await repo.addProject({} as never);
    expect(created.activeProjectId).toBe('c');
    expect(created).not.toHaveProperty('createdProjectId');
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe('c');
  });
});

it('maps the WhatsApp reply to the simulation shape', async () => {
  const { repo } = await signedIn();
  reply(200, {
    mode: 'deterministic', handledBy: 'menu_bot', menuSelection: '1', replyText: 'r', replySummary: 's',
    needsHuman: false, dealReady: false, suggestedTypingDelaySec: 6, alertPhoneTarget: '+20',
  });
  const result = await repo.simulateWhatsAppReply({ project: { id: 'a', slug: 'pocket-pager' } as Project, messageText: '1' });
  expect(result).toMatchObject({ handledBy: 'deterministic_bot', typingDelaySec: 6, alertPhone: undefined });
  expect(fetchMock.mock.lastCall?.[0]).toBe('/api/whatsapp/reply');
});
