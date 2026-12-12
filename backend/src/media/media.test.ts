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
import { bakedCatalog, chooseProduct, colourCountLabel, findProductIn, isStudioPicture, onStoreSite, priceLabel, productFromStore, productShots, studioShotsOnly, type Shot } from './productSource.js';
import path from 'node:path';
import { BRANDS_DIR } from '../store/realPhotos.js';
import { draftFromTemplate } from '../claude/copyTemplates.js';
import { inventsPrice } from '../claude/pricing.js';
import { copyFacts } from './productSource.js';
import { egyptianNumber, mentionsPayment, mentionsPrice, ORDER_CTA, spokenPrice, withoutPayment, withoutSpokenPrice } from './adRules.js';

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
  const shots = await productShots({ product }, undefined, 9);
  const promises = { shipsToAllGovernorates: true };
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
  assert.equal(chooseLayout(2, single, shot, { shipsToAllGovernorates: true }), 'trust');
  assert.ok(planGrid(6, 936, 870, 50, 22, 24));
  assert.equal(planGrid(2, 936, 870, 50, 22, 24), undefined);
});

test('product choice: the named piece or the rotation, catalogue prices only', () => {
  const matched = chooseProduct({ catalog, rotation: 0, textValue: 'جربي نقاب صقر بطرف ستان' });
  assert.equal(chooseProduct({ catalog, rotation: 0, preferSlug: 'royal-giant-cape' })?.product.slug, 'royal-giant-cape');
  assert.equal(matched?.product.slug, 'niqab-saqr-satin');
  assert.equal(matched?.product.priceEgp, 270);
  const rotated = new Set([0, 1, 2, 3].map((r) => chooseProduct({ catalog, rotation: r })?.product.slug));
  assert.equal(rotated.size, 4, 'the plan rotates through the pieces');
  assert.equal(findProductIn('جربي الكاب الملكي العملاق النهارده', catalog)?.slug, 'royal-giant-cape');
});

test('posters and reels never get a real photo («على الطبيعة»): studio pictures only (owner, 2026-12-12)', async () => {
  const realRoot = path.join(BRANDS_DIR, 'dar-al-amira', 'real-photos');
  const realFiles = fs.readdirSync(realRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => fs.readdirSync(path.join(realRoot, d.name)).map((f) => path.join(realRoot, d.name, f)));
  assert.ok(realFiles.length > 0, 'the brand has real photos to keep out');
  for (const file of realFiles) assert.equal(isStudioPicture(file), false, file);
  // Library copies in the media folder (real-... imports and lib-... uploads) are never studio pictures.
  for (const file of ['/app/output/real-dar-al-amira-khimar-malaysian-set-1-front-taupe.jpg', '/app/output/lib-0d4c.jpg', 'C:/media/lib-1.png'])
    assert.equal(isStudioPicture(file), false, file);
  const mixed: Shot[] = [{ path: realFiles[0], view: 'front' }, { path: '/app/output/lib-1.jpg', view: 'front' }];
  assert.deepEqual(studioShotsOnly(mixed), []);
  // Every piece, every colour: only baked studio pictures come out.
  for (const product of catalog) {
    const shots = await productShots({ product }, undefined, 9);
    assert.ok(shots.length > 0, product.slug);
    for (const shot of shots) {
      assert.ok(isStudioPicture(shot.path), shot.path);
      assert.match(shot.path, /[\\/]catalog[\\/]/);
      assert.doesNotMatch(shot.path, /real-photos|[\\/](real|lib)-/);
    }
  }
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
  assert.equal(amira.assets?.cta, ORDER_CTA);
  assert.equal(ORDER_CTA, 'اطلبي من الموقع أو تواصلي معانا على واتساب');
  assert.equal(whatsappCta('اطلبي من الموقع أو ابعتيلنا على واتساب'), ORDER_CTA, 'the older wording gives way');
  // One call to action everywhere: older or other wordings give way to it.
  assert.equal(whatsappCta('كلمنا دلوقتي'), ORDER_CTA);
  assert.equal(whatsappCta('اتصلي بينا'), ORDER_CTA);
  assert.equal(whatsappCta('اطلبي من الموقع أو على واتساب'), ORDER_CTA);
  assert.equal(whatsappCta('اطلبي على واتساب'), ORDER_CTA);
  assert.equal(whatsappCta('اطلبي من الموقع أو على واتساب والدفع عند الاستلام', 'x'), ORDER_CTA);
  assert.equal(whatsappCta(undefined, amira.assets?.cta), ORDER_CTA);
  const product = copyFacts(catalog.find((p) => p.slug === 'khimar-french-mudarraj')!);
  for (let i = 0; i < 3; i += 1) {
    const draft = draftFromTemplate({ projectSlug: 'dar-al-amira', projectNameAr: 'دار الأميرة', industry: 'حجاب ونقاب', product });
    const all = JSON.stringify(draft);
    assert.equal(draft.ctaText, ORDER_CTA);
    assert.doesNotMatch(all, /كلمنا|تكلمنا|اتصل/);
    assert.equal(mentionsPayment(all), false, 'no payment wording');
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

// ---------------------------------------------------------------- owner, 2026-12-12: price, call to action, never payment

test('payment wording is caught and taken out, nothing else', () => {
  for (const text of ['الدفع عند الاستلام', 'والدفع عند الاستلام', 'كاش عند الاستلام', 'Cash on delivery', 'COD available', 'ادفعي كاش']) {
    assert.ok(mentionsPayment(text), text);
  }
  for (const text of ['كشمير', 'الكاشير', 'cashmere', 'اطلبي من الموقع أو تواصلي معانا على واتساب', 'الشحن لكل المحافظات']) {
    assert.equal(mentionsPayment(text), false, text);
  }
  assert.equal(withoutPayment('الشحن لكل المحافظات والدفع عند الاستلام.'), 'الشحن لكل المحافظات.');
  assert.equal(withoutPayment('الدفع عند الاستلام والشحن لكل المحافظات. اطلبي'), 'الشحن لكل المحافظات. اطلبي');
  assert.equal(withoutPayment('السعر: 350 جنيه.\nالدفع عند الاستلام والشحن لكل محافظات مصر.\n\nاطلبي'), 'السعر: 350 جنيه.\nالشحن لكل محافظات مصر.\n\nاطلبي');
  assert.equal(withoutPayment('سعره 350 جنيه والدفع عند الاستلام'), 'سعره 350 جنيه');
  assert.equal(withoutPayment('وسعره 350. ادفعي كاش لما يوصلك. اطلبي'), 'وسعره 350. اطلبي');
});

test('a voice-over line loses its price, the rest stays', () => {
  assert.equal(withoutSpokenPrice('متوفر بألوان هادية كتير، والطقم كامل سعره 350 جنيه بس.'), 'متوفر بألوان هادية كتير.');
  assert.equal(withoutSpokenPrice('وسعره بتلتمية وخمسين جنيه'), '');
  assert.equal(withoutSpokenPrice('عايزة طقم ثابت؟ وسعره 470 جنيه.'), 'عايزة طقم ثابت؟');
  assert.equal(withoutSpokenPrice(ORDER_CTA), ORDER_CTA);
  for (const text of ['خامته شيفون سعودي', 'الكشمير', ORDER_CTA]) assert.equal(mentionsPrice(text), false, text);
});

test('the price is said the Egyptian way', () => {
  assert.equal(egyptianNumber(350), 'تلتمية وخمسين');
  assert.equal(egyptianNumber(270), 'ميتين وسبعين');
  assert.equal(egyptianNumber(1200), 'ألف وميتين');
  assert.equal(egyptianNumber(15), 'خمستاشر');
  assert.equal(spokenPrice(430), 'بربعمية وتلاتين جنيه');
});

test('the brand plan has no payment wording and ends every caption on the call to action', () => {
  const plan = fs.readFileSync(new URL('../../../brain/dar-al-amira.plan.json', import.meta.url), 'utf8');
  assert.equal(mentionsPayment(plan), false);
  const days = JSON.parse(plan).days as Array<{ reel: { scenes: Array<{ voiceover: string; on_screen_text: string }> } }>;
  for (const day of days) {
    const voice = day.reel.scenes.map((s) => s.voiceover);
    for (const line of voice) assert.equal(mentionsPrice(line), false, `the plan says no price: ${line}`);
    assert.equal(voice.at(-1), `${ORDER_CTA}.`, 'every planned reel ends on the call to action');
    assert.equal(day.reel.scenes.at(-1)!.on_screen_text, ORDER_CTA);
  }
  assert.equal(plan.includes('ابعتيلنا'), false, 'one call to action in the plan');
  assert.equal(JSON.parse(plan).rules.cta, ORDER_CTA);
  const brand = fs.readFileSync(new URL('../../assets/brands/dar-al-amira/brand.json', import.meta.url), 'utf8');
  assert.equal(mentionsPayment(JSON.parse(brand).cta), false);
  assert.ok(!('cashOnDelivery' in JSON.parse(brand).store), 'brand.json promises no payment');
});

test('a poster never prints payment, even when the copy says it', async () => {
  const product = catalog.find((p) => p.slug === 'khimar-malaysian-set')!;
  const shots = await productShots({ product }, undefined, 9);
  const promises = { shipsToAllGovernorates: true, cashOnDelivery: true } as never;
  for (const layout of FASHION_LAYOUTS) {
    for (const aspect of ['4:5', '1:1', '9:16'] as AspectRatio[]) {
      const plan = planFashionPoster({ layout, aspectRatio: aspect, kit: amira, product, shots, promises, headline: 'طلّة هادية والدفع عند الاستلام', cta: 'اطلبي والدفع عند الاستلام' });
      const printed = `${plan.spec.under?.toString() ?? ''}\n${plan.spec.over.toString()}`;
      assert.equal(mentionsPayment(printed), false, `${layout} ${aspect} prints payment`);
    }
  }
  // The guard itself would catch it.
  assert.ok(mentionsPayment('Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,الدفع عند الاستلام'));
});

test('a reel never says the price (shown on screen only) and ends on the call to action, with no payment', async () => {
  const { planStory, storyVoiceText, timeStory, storyTimeline, buildStory, sceneSpeech, voiceChain, PRICE_BEAT_SEC } = await import('../video/storyReel.js');
  const product = catalog.find((p) => p.slug === 'khimar-malaysian-set')!;
  const shots = await productShots({ product }, undefined, 5);
  const promises = { shipsToAllGovernorates: true, cashOnDelivery: true } as never;
  const plan = planStory({
    kit: amira, product, shots, promises, seed: 3,
    copy: { hook: 'دوّرتي كتير على طلّة هادية؟', voice: ['دوّرتي كتير على طلّة هادية؟', 'الشحن لكل المحافظات والدفع عند الاستلام. وسعره 350 جنيه'] },
  });
  const script = storyVoiceText(plan);
  assert.equal(mentionsPayment(script), false, script);
  assert.equal(mentionsPrice(script), false, `no price and no «جنيه» is said: ${script}`);
  assert.ok(!script.includes(spokenPrice(350)) && !script.includes('350'), script);
  assert.ok(script.trim().endsWith(`${ORDER_CTA}.`), script);
  assert.equal(script.split(ORDER_CTA).length, 2, 'the call to action is said once, last');
  const price = plan.scenes.find((s) => s.kind === 'price')!;
  assert.equal(sceneSpeech(price), '', 'the price scene is silent');
  assert.equal(plan.scenes.at(-1)!.caption, ORDER_CTA);
  // A copy line that repeats the piece's name or says a price is not used twice: the library line stands in.
  const named = planStory({ kit: amira, product, shots, seed: 3, copy: { voice: ['دوّرتي كتير على طلّة هادية؟', 'الطقم الماليزي شريطة من دار الأميرة'] } });
  assert.ok(!named.scenes[1].caption.includes('الطقم الماليزي'), named.scenes[1].caption);
  for (const scene of plan.scenes) assert.equal(mentionsPayment(`${scene.headline ?? ''} ${scene.caption} ${sceneSpeech(scene)}`), false);

  // Timed to her one take: cuts land on her breaths, the reel outlasts her voice, nothing is cut off.
  const voiceSec = 17.5;
  // Her breaths near (not at) where each scene's words should end, plus one stray breath.
  const estimate = timeStory(plan, voiceSec, 0, []).slice(0, -1);
  const pauses = [1.0, ...estimate.map((_, i) => estimate.slice(0, i + 1).reduce((a, b) => a + b, 0) + (i % 2 ? 0.45 : -0.4))];
  const { seconds, gaps } = storyTimeline(plan, voiceSec, 0.35, pauses);
  assert.deepEqual(seconds, timeStory(plan, voiceSec, 0.35, pauses));
  assert.equal(seconds.length, plan.scenes.length);
  const total = seconds.reduce((a, b) => a + b, 0);
  assert.ok(total >= voiceSec + PRICE_BEAT_SEC + 0.35 + 1, `the reel (${total}) holds her whole voice and the price beat`);
  // Her take pauses for the price exactly where the price scene starts, on a breath.
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].sec, PRICE_BEAT_SEC);
  const priceIndex = plan.scenes.indexOf(price);
  const priceStart = seconds.slice(0, priceIndex).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(priceStart - (0.35 + gaps[0].at)) < 0.05, `price at ${priceStart}, gap at ${gaps[0].at}`);
  assert.ok(Math.abs(seconds[priceIndex] - PRICE_BEAT_SEC) < 0.05);
  let at = 0;
  for (const [i, s] of seconds.slice(0, -1).entries()) {
    at += s;
    const voiceAt = at - 0.35 - (i >= priceIndex ? PRICE_BEAT_SEC : 0);
    assert.ok(pauses.some((p) => Math.abs(p - voiceAt) < 0.05), `cut at ${at.toFixed(2)} s is on a breath`);
  }
  const chain = voiceChain(5, gaps).join(';');
  assert.match(chain, /asplit=2/);
  assert.match(chain, new RegExp(`atrim=start=0\\.000:end=${gaps[0].at.toFixed(3).replace('.', '\\.')}`));
  assert.match(chain, /adelay=delays=2000:all=1/);
  assert.match(chain, /concat=n=2:v=0:a=1\[vg\]$/);
  assert.deepEqual(voiceChain(5, []), ['[5:a]aresample=48000,aformat=channel_layouts=mono[vg]']);
  const build = await buildStory({ kit: amira, product, shots, promises, seed: 3 }, plan, seconds, async (name) => ({ file: `${name}.png`, w: 10, h: 10 }));
  const printed = `${build.under.toString()}\n${build.over.toString()}`;
  assert.equal(mentionsPayment(printed), false, 'the reel prints no payment');
  assert.ok(printed.includes('350'), 'the real price is on screen');
  assert.ok(printed.includes(ORDER_CTA), 'the call to action is on screen');
});

test('the reel voice: one take checked whole, breaths found, a cut-off take refused', async () => {
  const { holdsWholeScript, parsePauses, REEL_VOICE, FALLBACK_TTS_MODELS } = await import('../tts/ttsService.js');
  const script = 'دوّرتي كتير على طلّة هادية؟ ده الطقم الماليزي شريطة من دار الأميرة. متوفر بألوان هادية. اطلبي من الموقع أو تواصلي معانا على واتساب.';
  assert.equal(holdsWholeScript(script, 9), true);
  assert.equal(holdsWholeScript(script, 2), false, 'a take that stopped part way is not used');
  assert.equal(holdsWholeScript(script, 40), false, 'a take that also read the style direction is not used');
  assert.deepEqual(parsePauses('[silencedetect] silence_start: 2.2\n[silencedetect] silence_end: 2.6 | silence_duration: 0.4\nsilence_start: 5.0\nsilence_end: 5.2 | x'), [2.4, 5.1]);
  assert.equal(amira.assets?.voice, 'Sulafat', 'the brand fixes its one voice');
  assert.ok(REEL_VOICE && FALLBACK_TTS_MODELS.length >= 2);
});
