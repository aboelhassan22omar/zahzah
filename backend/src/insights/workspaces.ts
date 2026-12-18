/**
 * Workspaces (backend/config/workspaces.json): one per brand, each with its own catalog, markets, members,
 * accounts, costs, kill switch, records and reports. Every insights call names its workspace and is checked here
 * on the server: a login sees only the workspaces it is a member of; n8n's service token only those that allow it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { HttpError } from '../routes/http.js';
import type { InsightsStore } from './store.js';

export const CONFIG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config');

export interface Market {
  code: string;
  nameAr: string;
  /** Tavily's country name ("egypt", "saudi arabia"). */
  country: string;
  currency: string;
  tlds: string[];
  placeWords: string[];
  queryWords: string;
}

export interface CostInputs {
  cogsPctOfSubtotal: number | null;
  shippingCostPerOrderEgp: number | null;
  packagingPerOrderEgp: number | null;
  paymentFeePct: number | null;
  codFeePerOrderEgp: number | null;
  returnCostPerReturnEgp: number | null;
}

export interface Workspace {
  slug: string;
  label: string;
  real: boolean;
  projectSlug: string | null;
  catalogFixture?: string;
  members: string[];
  serviceAccess: boolean;
  paused: boolean;
  markets: Market[];
  synonyms: Record<string, string[]>;
  accounts: { whatsappPhoneNumberIds: string[]; pageIds: string[]; instagramAccountIds: string[] };
  costs: CostInputs;
}

export type Caller = { kind: 'owner'; email: string } | { kind: 'service' };

const resolveMember = (m: string) => (m === '$OWNER_EMAIL' ? config.ownerEmail : m.toLowerCase());

export function loadWorkspaces(file = path.join(CONFIG_DIR, 'workspaces.json')): Workspace[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list: Workspace[] = (raw.workspaces ?? []).map((w: Workspace) => ({
    ...w,
    members: (w.members ?? []).map(resolveMember),
    markets: w.markets ?? [],
    synonyms: w.synonyms ?? {},
    accounts: { whatsappPhoneNumberIds: w.accounts?.whatsappPhoneNumberIds ?? [], pageIds: w.accounts?.pageIds ?? [], instagramAccountIds: w.accounts?.instagramAccountIds ?? [] },
  }));
  const slugs = new Set<string>();
  for (const w of list) {
    if (!/^[a-z0-9-]{2,40}$/.test(w.slug) || slugs.has(w.slug)) throw new Error(`workspaces.json: bad or repeated slug "${w.slug}"`);
    slugs.add(w.slug);
  }
  return list;
}

let cached: Workspace[] | null = null;
export function workspaces(): Workspace[] {
  cached ??= loadWorkspaces();
  return cached;
}

/** The workspaces this caller may open. */
export function visibleWorkspaces(caller: Caller, list = workspaces()): Workspace[] {
  return list.filter((w) => (caller.kind === 'service' ? w.serviceAccess : w.members.includes(caller.email.toLowerCase())));
}

/** The workspace, or 404 for an unknown one and 403 for one the caller is not a member of (checked server-side). */
export function requireWorkspace(slug: string, caller: Caller, list = workspaces()): Workspace {
  const ws = list.find((w) => w.slug === slug);
  if (!ws) throw new HttpError(404, 'Unknown workspace.', { ar: 'مساحة الشغل دي مش موجودة.' });
  if (!visibleWorkspaces(caller, [ws]).length) throw new HttpError(403, 'Not a member of this workspace.', { ar: 'إنت مش عضو في مساحة الشغل دي.' });
  return ws;
}

/** The workspace that owns a provider account an event came from; null = unknown account, the event is dropped. */
export function workspaceForAccount(kind: 'whatsapp' | 'page' | 'instagram', accountId: string, list = workspaces()): Workspace | null {
  const id = String(accountId ?? '').trim();
  if (!id) return null;
  const field = kind === 'whatsapp' ? 'whatsappPhoneNumberIds' : kind === 'page' ? 'pageIds' : 'instagramAccountIds';
  return list.find((w) => w.accounts[field].includes(id)) ?? null;
}

// --- Kill switches: the whole workspace, and each job ("channel") of it -----------------------------------

export const JOBS = ['scout', 'ads', 'report'] as const;
export type Job = (typeof JOBS)[number];

export async function jobAllowed(store: InsightsStore, ws: Workspace, job: Job): Promise<{ ok: boolean; reasonAr?: string }> {
  if (ws.paused) return { ok: false, reasonAr: 'مساحة الشغل دي متوقفة من الإعدادات.' };
  const all = await store.get<{ paused: boolean }>(ws.slug, 'switch', 'workspace');
  if (all?.paused) return { ok: false, reasonAr: 'إنت موقف كل حاجة في مساحة الشغل دي.' };
  const one = await store.get<{ paused: boolean }>(ws.slug, 'switch', job);
  if (one?.paused) return { ok: false, reasonAr: 'إنت موقف الجزء ده.' };
  return { ok: true };
}

export async function setSwitch(store: InsightsStore, ws: Workspace, target: Job | 'workspace', paused: boolean, actor: string): Promise<void> {
  await store.put(ws.slug, 'switch', target, { paused, at: new Date().toISOString() });
  await store.audit(ws.slug, actor, 'switch', { target, paused });
}

export async function switches(store: InsightsStore, ws: Workspace): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = { workspace: ws.paused || Boolean((await store.get<{ paused: boolean }>(ws.slug, 'switch', 'workspace'))?.paused) };
  for (const job of JOBS) out[job] = Boolean((await store.get<{ paused: boolean }>(ws.slug, 'switch', job))?.paused);
  return out;
}
