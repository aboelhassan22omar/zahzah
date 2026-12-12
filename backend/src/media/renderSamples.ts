/**
 * Renders sample posters (and with --reel a reel) for a brand from its baked catalogue, into
 * backend/output/. Offline: no AI, no store. Usage:
 *   FFMPEG_PATH=... npx tsx src/media/renderSamples.ts [slug] [--all] [--reel]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandKitFor } from './brandKit.js';
import { FASHION_LAYOUTS, renderFashionPoster, type FashionLayout } from './fashionPoster.js';
import type { AspectRatio } from './poster.js';
import { adColoursOnly, bakedCatalog, productShots } from './productSource.js';

const OUTPUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../output');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--')) ?? 'dar-al-amira';
const kit = brandKitFor({ slug, name: slug });
const catalog = adColoursOnly(bakedCatalog(kit), kit.assets?.adColours ?? []);
if (catalog.length === 0) throw new Error(`No baked catalogue for ${slug}`);
const promises = kit.assets?.store ?? undefined;

const HEADLINES = ['طلّتك الهادية في كل مشوار', 'نقابك يستاهل يبقى شيك', 'ستر كامل.. وشياكة من غير مبالغة'];
const pick = (s: string) => catalog.find((p) => p.slug === s) ?? catalog[0];
const plan: Array<{ layout: FashionLayout; aspect: AspectRatio; product: string }> = args.includes('--all')
  ? FASHION_LAYOUTS.flatMap((layout) => (['4:5', '1:1', '9:16'] as AspectRatio[]).map((aspect) => ({ layout, aspect, product: layout === 'trust' ? 'niqab-saqr-satin' : layout === 'colours' ? 'khimar-french-mudarraj' : 'royal-giant-cape' })))
  : [
      { layout: 'offer', aspect: '4:5', product: 'khimar-triangular-set' },
      { layout: 'hook', aspect: '4:5', product: 'niqab-saqr-satin' },
      { layout: 'offer', aspect: '1:1', product: 'khimar-french-mudarraj' },
      { layout: 'window', aspect: '4:5', product: 'khimar-triangular-set' },
      { layout: 'colours', aspect: '4:5', product: 'khimar-french-mudarraj' },
      { layout: 'trust', aspect: '4:5', product: 'niqab-saqr-satin' },
    ];

for (const item of plan) {
  const product = pick(item.product);
  const shots = await productShots({ product, libraryPhotos: [] }, undefined, 9);
  const name = `${slug}-sample-${item.layout}-${item.aspect.replace(':', 'x')}.png`;
  const started = Date.now();
  await renderFashionPoster(
    { layout: item.layout, aspectRatio: item.aspect, kit, product, shots, promises, headline: HEADLINES[plan.indexOf(item) % HEADLINES.length] },
    [path.join(OUTPUT, name)]
  );
  console.log(`${name}  ${product.slug}  ${Date.now() - started} ms`);
}

if (args.includes('--reel')) {
  const { buildShortVideo } = await import('../video/videoBuilderService.js');
  const product = pick('khimar-malaysian-set');
  const shots = await productShots({ product, libraryPhotos: [] }, undefined, 5);
  const started = Date.now();
  const video = await buildShortVideo({
    projectSlug: slug,
    projectName: kit.name,
    title: product.nameAr,
    outputFileName: `${slug}-sample-reel`,
    fashion: { kit, product, shots, promises },
  });
  console.log(video.mode, video.outputPath, video.notes, `${Date.now() - started} ms`);
}
