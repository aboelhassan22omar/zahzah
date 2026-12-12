/**
 * Offline tests of the brand kits, the fashion layouts and the product source.
 * Run: npx tsx --test src/media/media.test.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { brandKitFor, fashionPalette, isFashionKit, isModestFashion, loadBrandAssets } from './brandKit.js';
import { chooseLayout, FASHION_LAYOUTS, planFashionPoster, planGrid, whatsappCta, type FashionLayout } from './fashionPoster.js';
import { resolveFace } from './fonts.js';
import { musicBedWav, wavSeconds } from './musicBed.js';
import type { AspectRatio } from './poster.js';
import { bakedCatalog, chooseProduct, colourCountLabel, findProductIn, onStoreSite, priceLabel, productFromStore, productShots } from './productSource.js';
import { draftFromTemplate } from '../claude/copyTemplates.js';
import { inventsPrice } from '../claude/pricing.js';
import { copyFacts } from './productSource.js';

const amira = brandKitFor({ slug: 'dar-al-amira', name: 'دار الأميرة للحجاب والنقاب', color: '#6b1e3a' });

test('brand kit is chosen by slug, other projects keep the drawn badge', () => {
  assert.ok(amira.assets, 'dar-al-amira has a brand folder');
  assert.equal(amira.name, 'دار الأميرة');
  assert.equal(amira.assets.palette.plum, '#4C0640');
  assert.equal(amira.assets.palette.velvet, '#1C0418');
  assert.deepEqual(amira.assets.faces, { display: 'amiri', script: 'ruqaa' });
  assert.ok(amira.assets.logo.onDark && fs.existsSync(amira.assets.logo.onDark));
  assert.ok(amira.assets.logo.onLight && fs.existsSync(amira.assets.logo.onLight));
  assert.equal(amira.assets.store?.origin, 'https://al-amira.aurexis.cc');
  assert.ok(isFashionKit(amira));

  const nile = brandKitFor({ slug: 'nile-roast', name: 'نايل روست', color: '#7a3e1d', handle: '@nileroast' });
  assert.equal(nile.assets, undefined);
  assert.equal(nile.name, 'نايل روست');
  assert.equal(nile.color, '#7a3e1d');
  assert.equal(nile.handle, '@nileroast');
  assert.equal(isFashionKit(nile), false);

  assert.equal(loadBrandAssets('../dar-al-amira'), undefined, 'no path tricks');
  assert.equal(loadBrandAssets(undefined), undefined);
  // A hijab shop without a folder is still a fashion project, with a palette from its colour.
  const other = brandKitFor({ slug: 'noor-hijab', name: 'نور', color: '#225566', industry: 'حجاب وخمارات' });
  assert.ok(isFashionKit(other) && !other.assets);
  assert.match(fashionPalette(other).paper, /^#[0-9A-F]{6}$/);
  assert.ok(isModestFashion('نقاب ستان') && !isModestFashion('Dental clinic'));
});

test('brand faces fall back to Plex for what they cannot draw', () => {
  assert.equal(resolveFace('amiri', 'الخمار الفرنسي المدرج'), 'amiri');
  assert.equal(resolveFace('amiri', 'بـ430 جنيه'), 'bold', 'the Arabic subset has no Latin digits');
  assert.equal(resolveFace('ruqaa', 'دار الأميرة'), 'ruqaa');
  assert.equal(resolveFace('medium', '123'), 'medium');
});

const catalog = bakedCatalog(amira);

test('baked catalogue: real prices and only clean studio pictures', () => {
  assert.ok(catalog.length >= 8);
  const niqab = catalog.find((p) => p.slug === 'niqab-saqr-satin');
  assert.equal(niqab?.priceEgp, 270);
  for (const product of catalog) {
    for (const colour of product.colours) {
      for (const ref of [colour.front, colour.back]) {
        if (ref && 'file' in ref) {
          assert.ok(fs.existsSync(ref.file));
          assert.doesNotMatch(ref.file, /photos[\\/]|CHROMA/i, 'never the watermarked or raw photos');
        }
      }
    }
  }
  assert.equal(priceLabel(270), 'بـ270 جنيه');
  assert.equal(priceLabel(undefined), undefined);
  assert.equal(colourCountLabel(2), 'لونين');
  assert.equal(colourCountLabel(4), '4 ألوان');
  assert.equal(colourCountLabel(20), '20 لون');
});

test('every layout fits every canvas: inside the margins, nothing overlaps', async () => {
  const product = catalog.find((p) => p.slug === 'khimar-french-mudarraj')!;
  const shots = await productShots({ product, libraryPhotos: [] }, undefined, 9);
  const promises = { cashOnDelivery: true, shipsToAllGovernorates: true };
  const sizes: Record<string, [number, number]> = { '4:5': [1080, 1350], '1:1': [1080, 1080], '9:16': [1080, 1920], '16:9': [1920, 1080] };
  for (const layout of FASHION_LAYOUTS) {
    for (const [aspect, [W, H]] of Object.entries(sizes)) {
      for (const long of [false, true]) {
        const named = long ? { ...product, nameAr: 'طقم الطرحة بدون دبابيس مع النقاب التندا الطويل جداً للمناسبات (النينجا)' } : product;
        const plan = planFashionPoster({ layout: layout as FashionLayout, aspectRatio: aspect as AspectRatio, kit: amira, product: named, shots, promises });
        assert.equal(plan.layout, layout);
        assert.ok(plan.spec.photos.length >= 1, 'real pictures on every poster');
        for (const { name, box } of plan.boxes) {
          const where = `${layout} ${aspect} ${name}`;
          assert.ok(box.x >= 40 && box.y >= 40 && box.x + box.w <= W - 40 && box.y + box.h <= H - 40, `${where} leaves the margin: ${JSON.stringify(box)}`);
        }
        const solid = plan.boxes.filter((b) => b.name !== 'lockup' || layout !== 'trust');
        for (let i = 0; i < solid.length; i += 1) {
          for (let j = i + 1; j < solid.length; j += 1) {
            const a = solid[i].box;
            const b = solid[j].box;
            const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
            assert.ok(!overlap, `${layout} ${aspect}: ${solid[i].name} overlaps ${solid[j].name}`);
          }
        }
      }
    }
  }
});

test('layouts need what they show', () => {
  const single = catalog.find((p) => p.slug === 'niqab-saqr-satin')!;
  const shot = [{ path: 'x.jpg', view: 'front' as const, colour: 'أسود' }];
  assert.notEqual(chooseLayout(1, single, shot, undefined), 'colours', 'one colour: no colour grid');
  assert.notEqual(chooseLayout(2, single, shot, undefined), 'trust', 'no confirmed promises: no trust card');
  assert.equal(chooseLayout(2, single, shot, { cashOnDelivery: true, shipsToAllGovernorates: true }), 'trust');
  assert.ok(planGrid(6, 936, 870, 50, 22, 24));
  assert.equal(planGrid(2, 936, 870, 50, 22, 24), undefined);
});

test('product choice: Library photos first, catalogue prices only', () => {
  const library = [{ path: '/m/lib-1.jpg', label: 'نقاب صقر بطرف ستان أسود' }, { path: '/m/lib-2.jpg', label: 'صورة جديدة' }];
  const matched = chooseProduct({ catalog, library, rotation: 0, textValue: 'نقاب صقر' });
  assert.equal(matched?.product.slug, 'niqab-saqr-satin');
  assert.equal(matched?.product.priceEgp, 270);
  assert.deepEqual(matched?.libraryPhotos.map((p) => p.path), ['/m/lib-1.jpg']);
  const unknown = chooseProduct({ catalog: [], library: [library[1]], rotation: 0 });
  assert.equal(unknown?.product.priceEgp, undefined, 'a photo that matches nothing gets no price');
  const rotated = new Set([0, 1, 2, 3].map((r) => chooseProduct({ catalog, library: [], rotation: r })?.product.slug));
  assert.equal(rotated.size, 4, 'the plan rotates through the pieces');
  assert.equal(findProductIn('جربي الكاب الملكي العملاق النهارده', catalog)?.slug, 'royal-giant-cape');
});

test('store pictures only from the store itself', () => {
  const origin = 'https://al-amira.aurexis.cc';
  assert.ok(onStoreSite('/uploads/a.jpg', origin));
  assert.ok(onStoreSite('https://cdn.al-amira.aurexis.cc/a.jpg', origin));
  assert.equal(onStoreSite('https://evil.example/a.jpg', origin), undefined);
  assert.equal(onStoreSite('http://al-amira.aurexis.cc/a.jpg', origin), undefined);
  const item = {
    slug: 'x', nameAr: 'طرحة', price: 27000,
    colors: [{ id: 'c1', internalName: 'black', nameAr: 'أسود', hex: '#000000' }],
    variants: [{ id: 'v1', colorId: 'c1' }],
    images: [{ url: '/uploads/x-front.jpg', variantId: 'v1' }, { url: 'https://other.site/x.jpg', variantId: 'v1' }],
  };
  const product = productFromStore(item, origin)!;
  assert.equal(product.priceEgp, 270);
  assert.deepEqual(product.colours[0].front, { url: `${origin}/uploads/x-front.jpg` });
  assert.equal(product.colours[0].back, undefined, 'a picture from another site is dropped');
});

test('Website or WhatsApp is the call to action, no music on fashion reels, and copy speaks to women', () => {
  assert.equal(amira.assets?.noMusic, true);
  assert.equal(whatsappCta('كلمنا دلوقتي'), 'اطلبي من الموقع أو على واتساب');
  assert.equal(whatsappCta('اتصلي بينا'), 'اطلبي من الموقع أو على واتساب');
  assert.equal(whatsappCta('اطلبي من الموقع أو على واتساب'), 'اطلبي من الموقع أو على واتساب');
  assert.equal(whatsappCta('اطلبي على واتساب'), 'اطلبي على واتساب');
  assert.equal(whatsappCta('اطلبي من الموقع'), 'اطلبي من الموقع');
  const product = copyFacts(catalog.find((p) => p.slug === 'khimar-french-mudarraj')!);
  for (let i = 0; i < 3; i += 1) {
    const draft = draftFromTemplate({ projectSlug: 'dar-al-amira', projectNameAr: 'دار الأميرة', industry: 'حجاب ونقاب', product });
    const all = JSON.stringify(draft);
    assert.equal(draft.ctaText, 'اطلبي من الموقع أو على واتساب');
    assert.doesNotMatch(all, /كلمنا|تكلمنا|اتصل/);
    assert.ok(all.includes('الخمار الفرنسي المدرج'), 'names the real piece');
    assert.equal(inventsPrice(all, '430 جنيه'), false, 'only the real price');
  }
  const general = draftFromTemplate({ projectSlug: 'dar-nour', projectName: 'Dar Nour', industry: 'Dental clinic' });
  assert.doesNotMatch(JSON.stringify(general), /كلمنا|تكلمنا/);
});

test('music bed: the asked length, never silent', () => {
  const wav = musicBedWav(6, 'test');
  assert.ok(Math.abs(wavSeconds(wav) - 6) < 0.01);
  let peak = 0;
  for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
  assert.ok(peak > 3000 && peak < 32767);
  assert.deepEqual(musicBedWav(2, 'a'), musicBedWav(2, 'a'), 'deterministic');
});

test('ads show only calm colours, in the brand order, and keep the real colour count', async () => {
  const { adColoursOnly } = await import('./productSource.js');
  const kit = brandKitFor({ slug: 'dar-al-amira' } as never);
  const allowed = kit.assets?.adColours ?? [];
  assert.ok(allowed.length > 0);
  const products = adColoursOnly(bakedCatalog(kit), allowed);
  for (const product of products) {
    for (const colour of product.colours) {
      assert.ok(!/نبيتي|برجندي|أحمر|زهري|منت|لافندر|تركواز|بيبي|سماوي|كشمير/.test(colour.nameAr), `${product.slug}: ${colour.nameAr}`);
    }
  }
  const triangular = products.find((p) => p.slug === 'khimar-triangular-set');
  assert.equal(triangular?.colours[0]?.nameAr, 'بني');
  assert.equal(triangular?.colourCount, 13);
});
