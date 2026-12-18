/**
 * Read-only catalog facts for a workspace: the live store when it answered (store_catalogs), else the brand's
 * baked catalog file, else the workspace's labelled fixture. Nothing here writes to the store.
 */
import fs from 'node:fs';
import path from 'node:path';
import { query } from '../db/pool.js';
import { BRANDS_DIR } from '../store/realPhotos.js';
import { catalogFor } from '../store/storeCatalog.js';
import { CONFIG_DIR, type Workspace } from './workspaces.js';

export interface CatalogItem {
  slug: string;
  nameAr: string;
  category: string;
  priceEgp: number | null;
  colors: string[];
  available: boolean | null;
}

export interface CatalogFacts {
  /** live = the store's own data; baked = the brand's catalog file in the repo; fixture = fake, for tests. */
  source: 'live' | 'baked' | 'fixture' | 'none';
  items: CatalogItem[];
}

export function readCatalogFile(file: string): CatalogItem[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (raw.products ?? []).map((p: any) => ({
    slug: String(p.slug),
    nameAr: String(p.nameAr ?? p.name ?? p.slug),
    category: String(p.category ?? 'other'),
    priceEgp: Number(p.price) > 0 ? Number(p.price) / 100 : null,
    colors: (p.colors ?? []).map((c: any) => String(c.nameAr ?? c)).filter(Boolean),
    available: typeof p.available === 'boolean' ? p.available : null,
  }));
}

const CATEGORY_WORDS: Array<[RegExp, string]> = [
  [/نقاب/, 'niqab'],
  [/(خمار|طقم|كاب|اسدال|إسدال)/, 'khimar'],
  [/(طرح|شال|حجاب)/, 'veil'],
];
const categoryOf = (name: string, fallback: string) => CATEGORY_WORDS.find(([re]) => re.test(name))?.[1] ?? fallback;

export async function catalogForWorkspace(ws: Workspace): Promise<CatalogFacts> {
  if (ws.catalogFixture) return { source: 'fixture', items: readCatalogFile(path.join(CONFIG_DIR, ws.catalogFixture)) };
  if (!ws.projectSlug) return { source: 'none', items: [] };
  try {
    const [project] = await query(`SELECT id, store_url FROM projects WHERE slug = $1`, [ws.projectSlug]);
    const live = project ? await catalogFor(project.store_url, project.id) : null;
    if (live?.products.length) {
      return {
        source: 'live',
        items: live.products.map((p) => ({
          slug: p.slug,
          nameAr: p.name,
          category: categoryOf(p.name, p.category || 'other'),
          priceEgp: p.priceEgp > 0 ? p.priceEgp : null,
          colors: p.colors,
          available: p.available,
        })),
      };
    }
  } catch {
    // No database or no store answer: the baked file below.
  }
  const baked = path.join(BRANDS_DIR, ws.projectSlug, 'catalog', 'catalog.json');
  return fs.existsSync(baked) ? { source: 'baked', items: readCatalogFile(baked) } : { source: 'none', items: [] };
}
