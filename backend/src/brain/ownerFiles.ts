/**
 * Extra owner files next to the bot's brain (brain/<slug>.md), written outside the app (Antigravity, 2026-12-12):
 *   brain/<slug>.faq.md     questions customers really ask, each with a model answer
 *   brain/<slug>.plan.json  a plan of N days (7 since 2026-12-12): two posts and one reel a day, with hooks,
 *                           image text, captions and scenes; "starts_on" is the date of its day 1, and it repeats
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

// ---------------------------------------------------------------- owner's plan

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

/** The date (YYYY-MM-DD) of the plan's day 1, when the file says it: day 5 "Friday" must land on a Friday. */
export function planStart(text: string): string | undefined {
  const value = JSON.parse(text)?.starts_on;
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined;
}

const toDayNumber = (day: string) => Math.floor(Date.parse(day) / 86_400_000);

/** The plan's day for a calendar day (the plan repeats every N days from starts_on), or undefined without a plan. */
export function planDayFor(slug: string | null | undefined, day: string): PlanDay | undefined {
  const safe = safeSlug(slug);
  if (!safe) return undefined;
  const file = readCached(path.join(config.brainDir, `${safe}.plan.json`), (text) => ({ days: parsePlan(text), start: planStart(text) }));
  const plan = file?.days ?? [];
  if (plan.length === 0) return undefined;
  const dayNumber = toDayNumber(day) - (file?.start ? toDayNumber(file.start) : 0);
  if (!Number.isFinite(dayNumber)) return undefined;
  return plan[((dayNumber % plan.length) + plan.length) % plan.length];
}

// ---------------------------------------------------------------- competitor research

export interface ResearchPatterns {
  summaryAr: string;
  hooks: Array<{ text: string; why: string; exampleUrl?: string }>;
  formats: Array<{ format: string; why: string }>;
  ideas: string[];
  avoid: string[];
  competitors: Array<{ name: string; url?: string }>;
  sources: Array<{ url: string; title: string }>;
}

const plain = (value: string) =>
  value
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const firstUrl = (value: string) => value.match(/\((https?:\/\/[^)\s]+)\)/)?.[1];

/** Numbered items of one "### ..." block: the bold title, and the text after it. */
function numbered(section: string): Array<{ title: string; rest: string; raw: string }> {
  return section
    .split(/\n(?=\d+\.\s)/)
    .filter((block) => /^\d+\.\s/.test(block.trim()))
    .map((block) => {
      const raw = block.trim();
      const bold = raw.match(/\*\*([\s\S]*?)\*\*/);
      const title = plain(bold ? bold[1] : raw.split('\n')[0].replace(/^\d+\.\s*/, ''));
      const rest = plain(bold ? raw.slice(raw.indexOf(bold[0]) + bold[0].length) : raw);
      return { title, rest, raw };
    });
}

/** The "winning patterns" summary of an owner-supplied research file (brain/<slug>.competitors.md). */
export function parseResearch(text: string): ResearchPatterns | undefined {
  const start = text.search(/^##\s+ملخص/m);
  if (start < 0) return undefined;
  const summary = text.slice(start);
  const part = (marker: RegExp) => {
    const parts = summary.split(/^###\s+/m);
    return parts.find((p) => marker.test(p.split('\n')[0])) ?? '';
  };
  const hooks = numbered(part(/Hook|هوك/i)).map((h) => ({
    text: h.title.replace(/^«|»$/g, '').replace(/[«»]/g, ''),
    why: h.rest.replace(/^\(|\)$/g, '').slice(0, 240),
    exampleUrl: firstUrl(h.raw),
  }));
  const formats = numbered(part(/أشكال|فورمات/)).map((f) => ({ format: f.title.replace(/:$/, ''), why: f.rest.slice(0, 240) }));
  const ideas = numbered(part(/أفكار/)).map((i) => `${i.title.replace(/:$/, '')}: ${i.rest}`.slice(0, 300));
  const avoid = numbered(part(/نبعد|تجنب/)).map((a) => `${a.title.replace(/:$/, '')}: ${a.rest}`.slice(0, 240));
  const intro = plain(summary.split('\n').slice(1).find((line) => line.trim() && !line.startsWith('#')) ?? '');
  const competitors = [...text.matchAll(/^##\s+\d+\.\s+(.+)$/gm)].map((m) => {
    const body = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + 2000);
    return { name: plain(m[1]), url: firstUrl(body) };
  });
  const sources = [...new Map(
    [...text.matchAll(/\[([^\]]{2,120})\]\((https?:\/\/[^)\s]+)\)/g)]
      .filter((m) => !/aurexis\.cc/.test(m[2]))
      .map((m) => [m[2], { url: m[2], title: plain(m[1]) }] as const),
  ).values()].slice(0, 60);
  if (hooks.length === 0 && formats.length === 0) return undefined;
  return { summaryAr: intro.slice(0, 600), hooks, formats, ideas, avoid, competitors, sources };
}

export function researchFor(slug: string | null | undefined): ResearchPatterns | undefined {
  const safe = safeSlug(slug);
  if (!safe) return undefined;
  return readCached(path.join(config.brainDir, `${safe}.competitors.md`), parseResearch);
}
