/**
 * Extra owner files next to the bot's brain (brain/<slug>.md), written outside the app (Antigravity, 2026-12-12):
 *   brain/<slug>.faq.md     questions customers really ask, each with a model answer
 *   brain/<slug>.plan.json  a 30-day plan: two posts and one reel a day, with hooks, image text, captions and scenes
 * Both are optional. Read when they change, like the brain itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';

const cache = new Map<string, { mtimeMs: number; value: unknown }>();

function readCached<T>(file: string, parse: (text: string) => T): T | undefined {
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.value as T;
    const value = parse(fs.readFileSync(file, 'utf8'));
    cache.set(file, { mtimeMs, value });
    return value;
  } catch {
    return undefined;
  }
}

const safeSlug = (slug: string | null | undefined) => String(slug ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');

// ---------------------------------------------------------------- FAQ

export interface FaqEntry {
  question: string;
  answer: string;
}

const UNCONFIRMED = /\[?محتاج تأكيد من صاحب المحل\]?/g;

export function parseFaq(text: string): FaqEntry[] {
  const entries: FaqEntry[] = [];
  const blocks = text.split(/^###\s+/m).slice(1);
  for (const block of blocks) {
    const [head, ...rest] = block.split('\n');
    const question = head.replace(/^\d+[.)]\s*/, '').trim();
    const body = rest.join('\n');
    const match = body.match(/\*\*الرد المثالي:\*\*\s*([\s\S]*?)(?:\n\s*\n|$)/);
    const answer = (match ? match[1] : body).trim();
    // Where the file says the owner must confirm, the bot says the team will confirm it here.
    if (question && answer) entries.push({ question, answer: answer.replace(UNCONFIRMED, '(الفريق هيأكدلك هنا)') });
  }
  return entries;
}

const words = (value: string) =>
  value
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

const STOP = new Set(['اللي', 'ولا', 'عشان', 'عايزه', 'عايز', 'ممكن', 'بتاع', 'حضرتك', 'السلام', 'عليكم', 'لو', 'سمحتي', 'هو', 'هي', 'دي', 'ده']);

/** The few FAQ entries closest to the customer's message: examples of tone and of known answers. */
export function faqFor(slug: string | null | undefined, message: string, max = 4): FaqEntry[] {
  const safe = safeSlug(slug);
  if (!safe || !message.trim()) return [];
  const all = readCached(path.join(config.brainDir, `${safe}.faq.md`), parseFaq) ?? [];
  if (all.length === 0) return [];
  const asked = new Set(words(message).filter((w) => !STOP.has(w)));
  if (asked.size === 0) return [];
  return all
    .map((entry) => ({ entry, score: words(entry.question).filter((w) => asked.has(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.entry);
}

// ---------------------------------------------------------------- 30-day plan

export interface PlanScene {
  seconds: number;
  visual: string;
  onScreen: string;
  voiceover?: string;
}

export interface PlanItem {
  productSlug: string;
  priceEgp?: number;
  hook: string;
  headline: string;
  subline: string;
  caption: string;
  hashtags: string[];
  scenes: PlanScene[];
}

export interface PlanDay {
  posts: PlanItem[];
  reel?: PlanItem;
}

function toItem(raw: any): PlanItem | undefined {
  if (!raw || typeof raw.product_slug !== 'string' || typeof raw.caption !== 'string') return undefined;
  const scenes: PlanScene[] = (Array.isArray(raw.scenes) ? raw.scenes : [])
    .map((s: any) => ({
      seconds: Math.max(1, Number(s.end_sec) - Number(s.start_sec) || 3),
      visual: String(s.visual ?? ''),
      onScreen: String(s.on_screen_text ?? ''),
      voiceover: typeof s.voiceover === 'string' ? s.voiceover : undefined,
    }))
    .filter((s: PlanScene) => s.onScreen);
  return {
    productSlug: raw.product_slug,
    priceEgp: Number.isFinite(Number(raw.price_egp)) ? Number(raw.price_egp) : undefined,
    hook: String(raw.hook ?? ''),
    headline: String(raw.image_text?.headline ?? raw.product_name ?? ''),
    subline: String(raw.image_text?.subline ?? ''),
    caption: raw.caption,
    hashtags: Array.isArray(raw.hashtags) ? raw.hashtags.map(String) : [],
    scenes,
  };
}

export function parsePlan(text: string): PlanDay[] {
  const json = JSON.parse(text);
  const days: any[] = Array.isArray(json?.days) ? json.days : [];
  return days
    .map((d) => ({
      posts: [toItem(d.post_1), toItem(d.post_2)].filter((x): x is PlanItem => Boolean(x)),
      reel: toItem(d.reel),
    }))
    .filter((d) => d.posts.length > 0 || d.reel);
}

/** The plan's day for a calendar day (the plan repeats every N days), or undefined without a plan. */
export function planDayFor(slug: string | null | undefined, day: string): PlanDay | undefined {
  const safe = safeSlug(slug);
  if (!safe) return undefined;
  const plan = readCached(path.join(config.brainDir, `${safe}.plan.json`), parsePlan) ?? [];
  if (plan.length === 0) return undefined;
  const dayNumber = Math.floor(Date.parse(day) / 86_400_000);
  if (!Number.isFinite(dayNumber)) return undefined;
  return plan[((dayNumber % plan.length) + plan.length) % plan.length];
}
