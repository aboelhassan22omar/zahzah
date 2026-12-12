/**
 * Real photos of the products (owner, 2026-12-11): when a customer asks to see a piece "على الطبيعة",
 * the bot sends the owner's own photos of it, never the studio pictures of the website.
 *
 * Where they live: backend/assets/brands/<project-slug>/real-photos/<product-slug>/*.jpg
 * (products.json there gives each product's Arabic name). On start every new file is copied into the
 * library (kind product, label "<name> على الطبيعة - <colour>", note real:<product-slug>), so the dashboard
 * shows it and WhatsApp / Messenger fetch it from /media like any library photo. Each file is imported once:
 * a photo the owner deletes from the library stays deleted. The owner can also upload a product photo in the
 * library with the product name and "على الطبيعة" in its label: it counts as a real photo of that product.
 *
 * The folder is the source of truth for the imported photos (owner, 2026-12-12): a photo moved to another
 * product's folder is moved in the library too, and one removed from the folder (a wrong piece, another shop's
 * watermark such as "الحور العين" or "المحجبات مول") is removed from the library. For royal-giant-cape and
 * scarf-satin-trim the studio pictures are used: the owner says they look exactly like the real pieces.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { query, type Row } from '../db/pool.js';

export const BRANDS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/brands');
const IMAGE = /\.(jpe?g|png|webp)$/i;
/** Files never sent: chroma sources, drafts, and anything marked as carrying another shop's watermark. */
const SKIP = /(^_CHROMA_SOURCE_|DO_NOT_UPLOAD|watermark|الحور|المحجبات|mahgoubat|hoor)/i;
export const MAX_REAL_PHOTOS = 4;
export const REAL_PHOTO_CAPTION = 'دي صور حقيقية للقطعة على الطبيعة 🤍';

/** Colours written in the file names (1-front-navy.jpg), in the shop's Arabic names. */
const COLOURS: Record<string, string> = {
  navy: 'كحلي',
  grey: 'رمادي',
  gray: 'رمادي',
  greyblue: 'رصاصي',
  brown: 'بني',
  beige: 'بيج',
  creamy: 'كريمي',
  cream: 'كريمي',
  purple: 'موف',
  mauve: 'موف',
  lavender: 'لافندر',
  petrol: 'بترولي',
  taupe: 'كافيه',
  cafe: 'كافيه',
  lead: 'رصاصي',
  black: 'أسود',
  white: 'أبيض',
  olive: 'زيتي',
  mint: 'منت',
  burgundy: 'برجندي',
};

export function colourOfFile(fileName: string): string | undefined {
  const words = fileName.toLowerCase().replace(IMAGE, '').split(/[^a-z]+/);
  if (words.includes('palette')) return 'كل الألوان';
  for (const w of words) if (COLOURS[w]) return COLOURS[w];
  return undefined;
}

export interface RealPhoto {
  id: string;
  label: string;
  fileName: string;
  /** The store product it shows. */
  slug: string;
  colour?: string;
}

/** Copies new photos from assets/brands/<slug>/real-photos into the library. Once per file. */
export async function importRealPhotos(): Promise<number> {
  let added = 0;
  const projects = await query(`SELECT id, slug FROM projects`).catch(() => []);
  for (const project of projects) {
    const root = path.join(BRANDS_DIR, project.slug, 'real-photos');
    if (!fs.existsSync(root)) continue;
    let names: Record<string, string> = {};
    try {
      names = JSON.parse(fs.readFileSync(path.join(root, 'products.json'), 'utf8'));
    } catch {
      /* the folder name is used */
    }
    await fs.promises.mkdir(config.mediaOutputDir, { recursive: true });
    await reconcileRealPhotos(project, root, names);
    for (const slug of fs.readdirSync(root)) {
      const dir = path.join(root, slug);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const file of fs.readdirSync(dir).sort()) {
        if (!IMAGE.test(file) || SKIP.test(file)) continue;
        const fileName = importedName(project.slug, slug, file);
        const marker = `real-photo:${fileName}`;
        const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [marker]);
        if (done) continue;
        const source = path.join(dir, file);
        await fs.promises.copyFile(source, path.join(config.mediaOutputDir, fileName));
        const colour = colourOfFile(file);
        const label = `${names[slug] ?? slug} على الطبيعة${colour ? ` - ${colour}` : ''}`.slice(0, 120);
        await query(
          `INSERT INTO library_items (project_id, kind, media_type, file_name, label, note, size_bytes)
           VALUES ($1, 'product', 'image', $2, $3, $4, $5) ON CONFLICT (file_name) DO NOTHING`,
          [project.id, fileName, label, `real:${slug}`, fs.statSync(source).size]
        );
        await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [marker]);
        added += 1;
      }
    }
  }
  if (added) console.log(`[library] added ${added} real product photos`);
  return added;
}

const importedName = (projectSlug: string, slug: string, file: string) =>
  `real-${projectSlug}-${slug}-${file.toLowerCase().replace(/[^a-z0-9.-]+/g, '-')}`;

/**
 * Imported photos follow the folder: moved to another product folder (same file name and size) = moved in the
 * library (label and product), gone from every folder = deleted from the library and the media folder.
 * The owner's own uploads are never touched. Runs before the import, so a moved photo is not added twice.
 */
async function reconcileRealPhotos(project: Row, root: string, names: Record<string, string>): Promise<void> {
  const prefix = `real-${project.slug}-`;
  const files: Array<{ slug: string; file: string; fileName: string; size: number }> = [];
  for (const slug of fs.readdirSync(root)) {
    const dir = path.join(root, slug);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const file of fs.readdirSync(dir)) {
      if (IMAGE.test(file) && !SKIP.test(file)) files.push({ slug, file, fileName: importedName(project.slug, slug, file), size: fs.statSync(path.join(dir, file)).size });
    }
  }
  const slugs = [...new Set([...Object.keys(names), ...files.map((f) => f.slug)])].sort((a, b) => b.length - a.length);
  const rows = await query(
    `SELECT id, file_name, note, size_bytes FROM library_items WHERE project_id = $1 AND note LIKE 'real:%' AND file_name LIKE $2`,
    [project.id, `${prefix}%`]
  ).catch(() => []);
  for (const r of rows) {
    const fileName = String(r.file_name);
    const noted = String(r.note).slice('real:'.length);
    const from = [noted, ...slugs].find((s) => fileName.startsWith(`${prefix}${s}-`));
    if (!from) continue;
    const suffix = fileName.slice(`${prefix}${from}-`.length);
    const same = files.filter((f) => f.fileName.slice(`${prefix}${f.slug}-`.length) === suffix && Number(f.size) === Number(r.size_bytes));
    type Target = { slug: string; file?: string; fileName?: string };
    const here: Target | undefined = same.find((f) => f.slug === noted) ?? (files.some((f) => f.fileName === fileName) ? { slug: from } : undefined);
    if (here && here.slug === noted) continue;
    const moved: Target | undefined = here ?? (same.length === 1 ? same[0] : undefined);
    if (moved) {
      const colour = colourOfFile(moved.file ?? fileName);
      const label = `${names[moved.slug] ?? moved.slug} على الطبيعة${colour ? ` - ${colour}` : ''}`.slice(0, 120);
      await query(`UPDATE library_items SET note = $2, label = $3 WHERE id = $1`, [r.id, `real:${moved.slug}`, label]);
      if (moved.fileName) {
        // This row already is that photo: the import must not add it a second time.
        await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [`real-photo:${moved.fileName}`]);
      }
      console.log(`[library] real photo ${fileName} now shows ${moved.slug}`);
      continue;
    }
    await query(`DELETE FROM library_items WHERE id = $1`, [r.id]);
    await fs.promises.rm(path.join(config.mediaOutputDir, fileName), { force: true });
    console.log(`[library] removed real photo ${fileName}: it is no longer in the real-photos folder`);
  }
}

/** The real photos of a project: imported ones (note real:<slug>) and uploads labelled "<product> على الطبيعة". */
export async function realPhotosFor(projectId: string, products: Array<{ slug: string; name: string }> = []): Promise<RealPhoto[]> {
  if (!projectId) return [];
  const rows = await query(
    `SELECT id, label, note, file_name FROM library_items
     WHERE project_id = $1 AND kind = 'product' AND media_type = 'image'
       AND (note LIKE 'real:%' OR label LIKE '%على الطبيعة%' OR label LIKE '%حقيقي%')
     ORDER BY file_name LIMIT 300`,
    [projectId]
  ).catch(() => []);
  return rows.flatMap((r) => {
    const label = String(r.label ?? '');
    const slug = /^real:(.+)$/.exec(r.note ?? '')?.[1] ?? productOf(label, products)?.slug;
    if (!slug) return [];
    return [{ id: r.id, label, fileName: r.file_name, slug, colour: /على الطبيعة - (.+)$/.exec(label)?.[1] ?? colourOfFile(r.file_name) }];
  });
}

// --- Choosing the photos (pure, tested in smokeTest.ts) ------------------------------------------------

/** "صور على الطبيعة", "صور حقيقية", "عايزة أشوفها في الحقيقة"... */
export function asksForRealPhotos(text: string): boolean {
  return /(طبيع|حقيق|في الواقع|ع الواقع|من غير فلتر|لابساه|لابساها|عليكي|عليكو|اتصور|تصوير بالموبايل|real)/i.test(text) &&
    /(صور|صوره|صورة|اشوف|أشوف|نشوف|شكل|فيديو)/.test(text);
}

/** The website pictures: answered with the product link, not with photos. */
export function asksForStudioPhotos(text: string): boolean {
  return /(صور|صورة|صوره)/.test(text) && /(الموقع|المتجر|الويب|ستوديو|استوديو|الكتالوج)/.test(text);
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ً-ْـ]/g, '');

/** Short names customers use for each piece. */
const ALIASES: Record<string, RegExp> = {
  'khimar-french-mudarraj': /(فرنس|فرنساوي|مدرج)/,
  'khimar-guipure-set': /(جوبير|جبير|جيبير|دانتيل)/,
  'khimar-malaysian-set': /(ماليز|شريط)/,
  'khimar-triangular-set': /(مثلث)/,
  'ninja-pinless-set': /(نينجا|دبابيس)/,
  'niqab-saqr-satin': /(صقر|نقاب)/,
  'royal-giant-cape': /(كاب|ملكي)/,
  'scarf-satin-trim': /(طرحه ساده|طرحه سادة|طرحة سادة|ساده بطرف|طرحه|طرحة)/,
};

/** The product a text names, or null (none, or several equally). */
export function productOf<T extends { slug: string; name: string }>(text: string, products: T[]): T | null {
  const said = norm(text);
  const scored = products
    .map((p) => {
      const alias = ALIASES[p.slug]?.test(said) ? 2 : 0;
      const words = norm(p.name)
        .replace(/[()]/g, ' ')
        .split(/\s+/)
        .map((w) => (w.startsWith('ال') && w.length > 4 ? w.slice(2) : w))
        .filter((w) => w.length > 3 && !['طقم', 'بطرف'].includes(w));
      return { p, score: alias + words.filter((w) => said.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  return scored[0].p;
}

/** A colour of the shop named in the text. */
export function colourIn(text: string, colours: string[]): string | undefined {
  const said = norm(text);
  return [...colours].sort((a, b) => b.length - a.length).find((c) => said.includes(norm(c)));
}

export type RealPhotoPlan =
  | { kind: 'send'; slug: string; photos: RealPhoto[] }
  | { kind: 'ask' }
  | { kind: 'none'; slug: string };

/**
 * Which real photos to send: the piece named in this message, else the last one named in the conversation.
 * The colour asked for comes first, then the other photos of the piece, up to MAX_REAL_PHOTOS.
 */
export function planRealPhotos(input: {
  message: string;
  earlier: string[];
  products: Array<{ slug: string; name: string; colors?: string[] }>;
  photos: RealPhoto[];
}): RealPhotoPlan {
  const product =
    productOf(input.message, input.products) ??
    [...input.earlier].reverse().map((t) => productOf(t, input.products)).find(Boolean) ??
    null;
  if (!product) return { kind: 'ask' };
  const own = input.photos.filter((p) => p.slug === product.slug);
  if (!own.length) return { kind: 'none', slug: product.slug };
  const colour = colourIn(input.message, product.colors ?? []);
  const rank = (p: RealPhoto) => (colour && p.colour === colour ? 0 : p.colour === 'كل الألوان' ? 2 : 1);
  const photos = [...own].sort((a, b) => rank(a) - rank(b) || a.fileName.localeCompare(b.fileName)).slice(0, MAX_REAL_PHOTOS);
  return { kind: 'send', slug: product.slug, photos };
}
