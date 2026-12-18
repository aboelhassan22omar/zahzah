/**
 * Storage for the read-only insights jobs (competitor scout, ads report, daily report), always per workspace.
 * Postgres in the server (tables autopilot_records / autopilot_quota / autopilot_audit), memory in the tests.
 *
 * claim() is the idempotency key: a record that already exists is never made twice, so a retry, a timeout or a
 * restart cannot send a second report or spend a second credit for the same thing.
 */
import { query } from '../db/pool.js';

export interface StoredRecord<T> {
  key: string;
  data: T;
  updatedAt: string;
}

export interface QuotaState {
  used: number;
  cap: number;
}

export interface InsightsStore {
  get<T>(workspace: string, kind: string, key: string): Promise<T | null>;
  put(workspace: string, kind: string, key: string, data: unknown): Promise<void>;
  /** Inserts only when absent. true = this call made it. */
  claim(workspace: string, kind: string, key: string, data: unknown): Promise<boolean>;
  list<T>(workspace: string, kind: string, limit?: number): Promise<Array<StoredRecord<T>>>;
  /** Reserves n credits of a shared free cap. ok = false when the cap would be passed (nothing is reserved). */
  reserve(provider: string, period: string, cap: number, n?: number): Promise<QuotaState & { ok: boolean }>;
  /** Marks the cap as spent (the provider itself said the quota is over). */
  exhaust(provider: string, period: string, cap: number): Promise<void>;
  usage(provider: string, period: string): Promise<QuotaState | null>;
  audit(workspace: string, actor: string, action: string, detail?: Record<string, unknown>): Promise<void>;
  auditLog(workspace: string, limit?: number): Promise<Array<{ actor: string; action: string; detail: Record<string, unknown>; at: string }>>;
}

export class MemoryStore implements InsightsStore {
  private records = new Map<string, { data: unknown; updatedAt: string }>();
  private quota = new Map<string, QuotaState>();
  readonly audits: Array<{ workspace: string; actor: string; action: string; detail: Record<string, unknown>; at: string }> = [];
  private id = (w: string, k: string, key: string) => `${w}\u0000${k}\u0000${key}`;

  async get<T>(w: string, k: string, key: string): Promise<T | null> {
    return (this.records.get(this.id(w, k, key))?.data as T | undefined) ?? null;
  }
  async put(w: string, k: string, key: string, data: unknown): Promise<void> {
    this.records.set(this.id(w, k, key), { data: structuredClone(data), updatedAt: new Date().toISOString() });
  }
  async claim(w: string, k: string, key: string, data: unknown): Promise<boolean> {
    if (this.records.has(this.id(w, k, key))) return false;
    await this.put(w, k, key, data);
    return true;
  }
  async list<T>(w: string, k: string, limit = 50): Promise<Array<StoredRecord<T>>> {
    const prefix = `${w}\u0000${k}\u0000`;
    return [...this.records.entries()]
      .filter(([id]) => id.startsWith(prefix))
      .map(([id, r]) => ({ key: id.slice(prefix.length), data: r.data as T, updatedAt: r.updatedAt }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.key.localeCompare(a.key))
      .slice(0, limit);
  }
  async reserve(provider: string, period: string, cap: number, n = 1): Promise<QuotaState & { ok: boolean }> {
    const q = this.quota.get(`${provider}:${period}`) ?? { used: 0, cap };
    q.cap = cap;
    if (q.used + n > cap) return { ok: false, ...q };
    q.used += n;
    this.quota.set(`${provider}:${period}`, q);
    return { ok: true, ...q };
  }
  async exhaust(provider: string, period: string, cap: number): Promise<void> {
    this.quota.set(`${provider}:${period}`, { used: cap, cap });
  }
  async usage(provider: string, period: string): Promise<QuotaState | null> {
    return this.quota.get(`${provider}:${period}`) ?? null;
  }
  async audit(workspace: string, actor: string, action: string, detail: Record<string, unknown> = {}): Promise<void> {
    this.audits.push({ workspace, actor, action, detail, at: new Date().toISOString() });
  }
  async auditLog(workspace: string, limit = 50) {
    return this.audits.filter((a) => a.workspace === workspace).slice(-limit).reverse();
  }
}

export class PgStore implements InsightsStore {
  async get<T>(w: string, k: string, key: string): Promise<T | null> {
    const [row] = await query(`SELECT data FROM autopilot_records WHERE workspace = $1 AND kind = $2 AND key = $3`, [w, k, key]);
    return (row?.data as T | undefined) ?? null;
  }
  async put(w: string, k: string, key: string, data: unknown): Promise<void> {
    await query(
      `INSERT INTO autopilot_records (workspace, kind, key, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (workspace, kind, key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [w, k, key, JSON.stringify(data)]
    );
  }
  async claim(w: string, k: string, key: string, data: unknown): Promise<boolean> {
    const rows = await query(
      `INSERT INTO autopilot_records (workspace, kind, key, data) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING RETURNING key`,
      [w, k, key, JSON.stringify(data)]
    );
    return rows.length > 0;
  }
  async list<T>(w: string, k: string, limit = 50): Promise<Array<StoredRecord<T>>> {
    const rows = await query(
      `SELECT key, data, updated_at FROM autopilot_records WHERE workspace = $1 AND kind = $2 ORDER BY updated_at DESC, key DESC LIMIT $3`,
      [w, k, limit]
    );
    return rows.map((r) => ({ key: r.key, data: r.data as T, updatedAt: new Date(r.updated_at).toISOString() }));
  }
  async reserve(provider: string, period: string, cap: number, n = 1): Promise<QuotaState & { ok: boolean }> {
    await query(`INSERT INTO autopilot_quota (provider, period, used, cap) VALUES ($1, $2, 0, $3) ON CONFLICT DO NOTHING`, [provider, period, cap]);
    // One statement: two workspaces reserving at once can never pass the cap together.
    const rows = await query(
      `UPDATE autopilot_quota SET used = used + $4, cap = $3 WHERE provider = $1 AND period = $2 AND used + $4 <= $3 RETURNING used, cap`,
      [provider, period, cap, n]
    );
    if (rows[0]) return { ok: true, used: rows[0].used, cap: rows[0].cap };
    const state = await this.usage(provider, period);
    return { ok: false, used: state?.used ?? cap, cap };
  }
  async exhaust(provider: string, period: string, cap: number): Promise<void> {
    await query(
      `INSERT INTO autopilot_quota (provider, period, used, cap) VALUES ($1, $2, $3, $3)
       ON CONFLICT (provider, period) DO UPDATE SET used = GREATEST(autopilot_quota.used, EXCLUDED.cap), cap = EXCLUDED.cap`,
      [provider, period, cap]
    );
  }
  async usage(provider: string, period: string): Promise<QuotaState | null> {
    const [row] = await query(`SELECT used, cap FROM autopilot_quota WHERE provider = $1 AND period = $2`, [provider, period]);
    return row ? { used: row.used, cap: row.cap } : null;
  }
  async audit(workspace: string, actor: string, action: string, detail: Record<string, unknown> = {}): Promise<void> {
    await query(`INSERT INTO autopilot_audit (workspace, actor, action, detail) VALUES ($1, $2, $3, $4::jsonb)`, [workspace, actor, action, JSON.stringify(detail)]).catch(
      (err) => console.error('[insights] audit:', (err as Error).message)
    );
  }
  async auditLog(workspace: string, limit = 50) {
    const rows = await query(`SELECT actor, action, detail, at FROM autopilot_audit WHERE workspace = $1 ORDER BY at DESC LIMIT $2`, [workspace, limit]);
    return rows.map((r) => ({ actor: r.actor, action: r.action, detail: r.detail, at: new Date(r.at).toISOString() }));
  }
}

let shared: InsightsStore | null = null;
export function insightsStore(): InsightsStore {
  shared ??= new PgStore();
  return shared;
}
