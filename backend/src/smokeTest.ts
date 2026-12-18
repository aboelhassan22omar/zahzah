/**
 * Offline test of the AI and media services. Never calls Claude, Gemini or object storage, and
 * writes to a temporary directory. Routes that need the database are covered by apiTest.ts.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

// Must be set before config/env.ts is loaded, hence the dynamic imports below.
const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'orbit-smoke-'));
Object.assign(process.env, {
  AI_DEMO_MODE: 'true',
  DEMO_MODE: 'true',
  ANTHROPIC_API_KEY: '',
  GEMINI_API_KEY: '',
  S3_BUCKET: '',
  PUBLIC_MEDIA_BASE_URL: '',
  MEDIA_OUTPUT_DIR: mediaDir,
  SERVICE_TOKEN: 'smoke-test-token',
});

const { config } = await import('./config/env.js');
const services = await import('./claude/claudeService.js');
const intents = await import('./claude/intents.js');
const pricing = await import('./claude/pricing.js');
const { computeTypingDelaySec } = await import('./claude/whatsappService.js');
const { generateBrandImage } = await import('./gemini/geminiImageService.js');
const { checkFfmpegAvailable, createQueue, QueueFullError } = await import('./media/ffmpeg.js');
const { MediaInputError, resolveMediaImage } = await import('./media/mediaFiles.js');
const { publishMedia } = await import('./media/mediaStorage.js');
const { serveMedia } = await import('./media/staticMedia.js');
const { buttonText, cleanDisplayText, fitText, measureText } = await import('./media/textLayout.js');
const { createServicesServer } = await import('./server.js');
const { generateSpeech, pcmToWav } = await import('./tts/ttsService.js');
const { buildShortVideo } = await import('./video/videoBuilderService.js');
const phone = await import('./lib/phone.js');
const store = await import('./store/storeCatalog.js');
const orders = await import('./store/storeOrders.js');
const real = await import('./store/realPhotos.js');
const shipping = await import('./store/shipping.js');
const realVideos = await import('./store/realVideos.js');
const wa = await import('./claude/whatsappService.js');
const productSource = await import('./media/productSource.js');
const seller = await import('./claude/salesBot.engine.js');
const radar = await import('./intel/competitorRadar.js');
const alerts = await import('./alerts/ownerAlerts.js');
const ai = await import('./ai/textProvider.js');

// Amounts that appear nowhere in the code, so finding them proves where they came from.
const PRICE = 'الباقة الأساسية 1,357 ج.م شهرياً، وباقة الفروع 2,468 ج.م شهرياً.';
const PAGER = { projectSlug: 'pocket-pager', projectName: 'Pocket Pager', projectNameAr: 'بوكيت بيجر' };
const COFFEE = { projectSlug: 'nile-roast', projectName: 'Nile Roast Coffee', projectNameAr: 'نايل روست كوفي' };

async function check(name: string, run: () => unknown): Promise<void> {
  const startedAt = Date.now();
  await run();
  console.log(`[PASS] ${name} (${Date.now() - startedAt} ms)`);
}

/** The function gives `expected` for every message; reports all misses at once. */
function expectAll<T>(read: (text: string) => T, expected: T, messages: string[]): void {
  assert.deepEqual(messages.filter((message) => read(message) !== expected), [], `expected ${expected} for every message`);
}

async function testIntents(): Promise<void> {
  expectAll(intents.detectDealReady, true, [
    'اتفقنا يلا نشترك',
    'اتفقنا يلا نبدأ واشترك معاكم لفرعين في الزمالك',
    'اتفقنا احجزلي اشتراك دلوقتي',
    'مش عايز أستنى، اتفقنا',
    'عايز اشترك في الباقة الأساسية',
    'ابعتلي الفاتورة',
    'ممكن تبعتلي رابط الدفع؟',
    'Great, please confirm and subscribe our office monthly box',
    "let's start",
    'where can i pay?',
  ]);
  expectAll(intents.detectDealReady, false, [
    'مش عايز اتفق دلوقتي',
    'اتفقنا؟',
    'اتفقنا. لا',
    'لسه متفقناش',
    'لو اتفقنا هنبدأ إمتى',
    'ازاي اشترك',
    'هفكر وأرد عليكم',
    'صاحبي اشترك معاكم قبل كده',
    'بتقبلوا انستاباي؟',
    'احجز ديمو',
    'can you confirm the price?',
    'I am not ready to buy',
    'unsubscribe me',
  ]);
  const escalates = (text: string): boolean => Boolean(intents.detectHumanEscalation(text));
  expectAll(escalates, true, [
    'لو سمحت عايز أتكلم مع المدير، النظام مش شغال وعندي شكوى',
    'انا مدير الكافيه وعايز اتكلم مع مدير عندكم',
    'انتو نصابين',
    'عندنا 5 فروع في القاهرة',
    'عندي ٧ فروع',
    'أكتر من 3 فروع',
    'we have 12 branches',
    'I am frustrated and want a refund',
  ]);
  expectAll(escalates, false, [
    'انا مدير كافيه في المعادي',
    'مفيش مشكلة خالص',
    'عندنا 3 فروع كافيهات في المعادي، نظامكم بيشتغل إزاي وبكام؟',
    'فرع 5 المعادي',
    "I'm the manager of a cafe in Maadi",
  ]);
  expectAll(intents.isGreeting, true, ['السلام عليكم', 'Hello!', 'صباح الخير', '👋']);
  expectAll(intents.isGreeting, false, ['السلام عليكم بكام الباقة', 'hi how much']);
  expectAll(intents.menuChoice, '1', ['1', '١', '1️⃣', 'رقم 1', 'option 1']);
  expectAll(intents.menuChoice, undefined, ['12', '1 فرع', '4']);
  expectAll(intents.isPriceOrInfoInquiry, true, ['السعر كام؟', 'التفاصيل', 'info please', 'فين مكانكم']);
  expectAll(intents.isPriceOrInfoInquiry, false, ['تسلم ايديكم', 'great work', 'badminton admin']);
}

async function testPriceRules(): Promise<void> {
  assert.deepEqual(pricing.priceAmounts('بوكس (3×250 جم) بـ 890 ج.م خلال 48 ساعة'), ['890'], 'جم is grams, not money');
  assert.equal(pricing.statesPrice('من ١٣٥٧ جنيه لحد ٢٤٦٨', PRICE), true);
  assert.equal(pricing.statesPrice('من 1,357 ج.م', PRICE), false, 'every amount is required');
  assert.equal(pricing.inventsPrice('بـ 499 جنيه بس', PRICE), true);
  assert.equal(pricing.inventsPrice('خصم 15% على 1,357 ج.م', PRICE), true);
  assert.equal(pricing.inventsPrice('1,357 ج.م شهرياً', PRICE), false);
  assert.equal(pricing.usablePriceSummary('السعر حسب الطلب'), undefined);
}

async function testCopy(): Promise<void> {
  const titles = new Set<string>();
  for (const project of [PAGER, COFFEE, { projectSlug: 'dar-nour', projectName: 'Dar Nour', industry: 'Dental clinic' }]) {
    for (let i = 0; i < 4; i += 1) {
      const copy = await services.generateSocialPostCopy({ ...project, platform: 'instagram', mediaType: 'short_video' });
      assert.equal(copy.mode, 'demo');
      assert.equal(copy.model, 'orbit-template');
      assert.ok(copy.headlineAr && copy.captionAr && copy.captionEn && copy.imagePrompt && copy.ctaText);
      assert.ok(copy.hashtags.length >= 3 && copy.videoScriptScenes.length >= 3);
      assert.equal(pricing.inventsPrice(JSON.stringify(copy), undefined), false, `"${copy.title}" contains a price`);
      titles.add(copy.title);
    }
  }
  assert.equal(titles.size, 11, 'posts generated in a row must not repeat (4 + 4 + 3 templates)');

  const hook = 'زحمة الكاشير في أول ثانيتين';
  const rich = await services.generateSocialPostCopy({
    ...PAGER,
    publicPriceSummary: PRICE,
    autoLearnedBestHook: hook,
    upcomingSeason: { nameEn: 'Ramadan', nameAr: 'رمضان', startsOn: '2027-02-08' },
  });
  assert.ok(rich.captionAr.includes(PRICE), 'the caption carries the project price');
  assert.ok(rich.captionAr.includes('رمضان') && rich.captionEn.includes('Ramadan') && rich.hashtags.includes('#رمضان'));
  assert.ok(rich.videoScriptScenes[0].visualDescription.includes(hook), 'the learned hook directs the first scene');
  assert.ok(!rich.captionAr.includes(hook), 'the hook is an internal note, not caption text');

  const feedback = 'Make it punchier';
  const again = await services.regenerateSocialPostCopy({ ...PAGER, originalTitle: rich.title, feedback });
  assert.notEqual(again.title, rich.title);
  assert.equal(again.regeneratedFromTitle, rich.title);
  assert.ok(!`${again.captionAr}${again.captionEn}${again.imagePrompt}`.includes(feedback), 'owner notes are never published');
}

async function testWhatsApp(): Promise<void> {
  const phones = { escalationPhone: '+201000000001', dealAlertPhone: '+201000000002' };
  const ask = (messageText: string, extra: Record<string, unknown> = {}) =>
    services.handleWhatsAppMessage({ ...PAGER, ...phones, publicPriceSummary: PRICE, messageText, ...extra });

  const greeting = await ask('السلام عليكم');
  assert.equal(greeting.handledBy, 'menu_bot');
  assert.equal(greeting.mode, 'deterministic');
  assert.equal(greeting.llmCalled, false);

  const price = await ask('1');
  assert.equal(price.menuSelection, '1');
  assert.ok(price.replyText.includes(PRICE));
  assert.equal(price.needsHuman, false);

  for (const message of ['1', 'الاشتراك بكام؟']) {
    const unknown = await ask(message, { publicPriceSummary: undefined });
    assert.equal(unknown.needsHuman, true, 'an unknown price goes to a person');
    assert.equal(unknown.notifyOwner, true);
    assert.deepEqual(pricing.priceAmounts(unknown.replyText), []);
  }

  assert.equal((await ask('2')).suggestedLeadStatus, 'demo_booked');
  const handoff = await ask('3');
  assert.equal(handoff.needsHuman, true);
  assert.equal(handoff.alertPhoneTarget, phones.escalationPhone);

  const question = await ask('عندنا 3 فروع كافيهات في المعادي، نظامكم بيشتغل إزاي وبكام؟');
  assert.equal(question.handledBy, 'claude_ai');
  assert.equal(question.needsHuman, false);
  assert.ok(pricing.statesPrice(question.replyText, PRICE));

  const chain = await ask('عندنا 5 فروع وعايزين عرض');
  assert.equal(chain.needsHuman, true);
  assert.match(chain.humanReason ?? '', /3 فروع/);

  const deal = await ask('اتفقنا يلا نشترك');
  assert.equal(deal.dealReady, true);
  assert.equal(deal.needsHuman, false);
  assert.equal(deal.alertPhoneTarget, phones.dealAlertPhone);
  assert.equal((await ask('مش عايز اتفق دلوقتي')).dealReady, false);

  const noPhone = await services.handleWhatsAppMessage({ ...PAGER, messageText: '3' });
  assert.equal(noPhone.alertPhoneTarget, undefined, 'no made-up alert number');

  for (let i = 0; i < 50; i += 1) {
    const short = computeTypingDelaySec('تمام', 4, 11);
    const long = computeTypingDelaySec('كلمة '.repeat(100), 4, 11);
    assert.ok(short >= 4 && long <= 11 && short < long, 'the delay grows with the reply');
  }
  assert.equal(computeTypingDelaySec('x', 6, 6), 6);
}

// A store like al-amira.aurexis.cc (prices in piasters, relative image paths).
const SHOP = 'https://shop.example.eg';
const CATALOG = store.toCatalog(
  SHOP,
  [
    {
      slug: 'khimar-malaysian-set', nameAr: 'الطقم الماليزي شريطة', price: 35000, inStock: true, material: 'شيفون خليجي مستورد',
      colors: [{ id: 'c1', nameAr: 'كحلي' }, { id: 'c2', nameAr: 'بيج' }], sizes: [],
      variants: [{ colorId: 'c1', price: 35000, available: true }, { colorId: 'c2', price: 35000, available: false }],
      images: [{ url: '/products/khimar-malaysian-set/1.webp', alt: 'كحلي' }],
    },
    {
      slug: 'khimar-french-mudarraj', nameAr: 'الخمار الفرنسي المدرج', price: 43000, inStock: true, colors: [{ id: 'c3', nameAr: 'موف' }], sizes: ['بدون نقاب', 'بالنقاب'],
      variants: [{ size: 'بدون نقاب', colorId: 'c3', price: 43000 }, { size: 'بالنقاب', colorId: 'c3', price: 55000 }], images: [],
    },
    { slug: 'demo', nameAr: 'تجربة', price: 100, isDemo: true },
  ],
  { shipping: { zones: [{ name: 'القاهرة والجيزة', governorates: ['القاهرة', 'الجيزة'], rate: 5500, minDays: 1, maxDays: 3 }], defaultRate: 6500, freeThreshold: 150000 }, payment: { cod: true } }
);

async function testStore(): Promise<void> {
  // Phones: any way an Egyptian writes a number is the same number.
  for (const typed of ['01012345678', '+20 101 234 5678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨', '20 10 1234-5678', '1012345678']) {
    assert.equal(phone.normalizePhone(typed), '+201012345678', typed);
    assert.equal(phone.waNumber(typed), '201012345678', typed);
  }
  assert.equal(phone.normalizePhone('0223456789'), '+20223456789', 'Cairo landline');
  assert.equal(phone.normalizePhone('+44 20 7946 0958'), '+442079460958');
  for (const wrong of ['123', '0101234567', 'hello', '+20 5555']) assert.equal(phone.normalizePhone(wrong), null, wrong);

  // Catalog: EGP, options, sold-out colours, absolute links, no demo products.
  assert.deepEqual(CATALOG.products.map((p) => [p.slug, p.priceEgp, p.maxPriceEgp]), [['khimar-malaysian-set', 350, 350], ['khimar-french-mudarraj', 430, 550]]);
  assert.deepEqual(CATALOG.products[0].soldOutColors, ['بيج']);
  assert.equal(CATALOG.products[0].images[0].url, `${SHOP}/products/khimar-malaysian-set/1.webp`);
  assert.equal(CATALOG.products[1].url, `${SHOP}/products/khimar-french-mudarraj`);
  assert.deepEqual(CATALOG.payment, ['كاش عند الاستلام']);
  assert.equal(store.derivePriceSummary(CATALOG), 'الأسعار من 350 لـ550 جنيه حسب القطعة');
  assert.equal(pricing.inventsPrice('الطقم 350 والشحن 55 جنيه', store.catalogAmounts(CATALOG)), false);
  assert.equal(pricing.inventsPrice('الطقم بـ300 جنيه', store.catalogAmounts(CATALOG)), true);

  // Links: only the project's own store.
  assert.deepEqual(store.foreignLinks(`اطلبي من هنا ${SHOP}/products/x و www.shop.example.eg/cart`, SHOP), []);
  assert.deepEqual(store.foreignLinks('شوفي https://evil.com/x و wa.me/2010', SHOP), ['https://evil.com/x', 'wa.me/2010']);
  assert.equal(store.foreignLinks('بدون لينكات', null).length, 0);
  assert.equal(store.foreignLinks(`${SHOP}/products/x`, null).length, 1, 'no store: no link at all');

  // The retail seller: no menu, feminine, one detail per message, never a call, links to the store only.
  store.rememberCatalog(CATALOG);
  const shop = { projectName: 'دار الأميرة', storeUrl: SHOP, industry: 'حجاب ونقاب', dealAlertPhone: '01000000002' };
  const hello = await services.handleWhatsAppMessage({ ...shop, messageText: 'السلام عليكم' });
  assert.doesNotMatch(hello.replyText, /1️⃣|ابعت رقم/); assert.match(hello.replyText, /بيكي/);
  const one = await services.handleWhatsAppMessage({ ...shop, messageText: '1' });
  assert.notEqual(one.handledBy, 'menu_bot', 'a bare number is not a menu choice in a shop');
  const asked = await services.handleWhatsAppMessage({ ...shop, messageText: 'الطقم الماليزي بكام؟' });
  assert.match(asked.replyText, /350 جنيه/); assert.ok(asked.replyText.includes(`${SHOP}/products/khimar-malaysian-set`));
  assert.deepEqual(store.foreignLinks(asked.replyText, SHOP), []);
  const ship = await services.handleWhatsAppMessage({ ...shop, messageText: 'الشحن للجيزة بكام؟' });
  assert.match(ship.replyText, /55 جنيه/);

  // The order, detail by detail, then the summary and the confirmation.
  const history: Array<{ from: 'customer' | 'business'; text: string }> = [];
  const say = (text: string) => {
    const step = seller.retailReply({ brand: 'دار الأميرة', facts: [], history, message: text, shop: { storeUrl: SHOP, products: [{ name: 'الطقم الماليزي شريطة', price: '350 جنيه', url: `${SHOP}/products/khimar-malaysian-set` }], shipping: [{ governorates: ['القاهرة', 'الجيزة'], fee: '55 جنيه', days: '1 لـ3 أيام شغل' }], payment: ['كاش عند الاستلام'] } });
    history.push({ from: 'customer', text }, { from: 'business', text: step.reply });
    return step;
  };
  const steps = ['عايزة الطقم الماليزي', 'كحلي', '2', 'منى أحمد', '01012345678', 'الجيزة', 'فيصل شارع العشرين عمارة 5'].map(say);
  for (const step of steps) {
    assert.ok((step.reply.match(/[?؟]/g) ?? []).length <= 1, `one question: ${step.reply}`);
    assert.doesNotMatch(step.reply, /(هنكلمك|هيكلمك|نتصل|مكالم)/);
  }
  assert.match(steps.at(-1)!.reply, /الشحن لـالجيزة: 55 جنيه/); assert.match(steps.at(-1)!.reply, /أأكدلك الطلب/);
  const done = say('أيوه تمام');
  assert.equal(done.dealReady, true); assert.match(done.reply, /هنا على واتساب/); assert.match(done.summary, /منى أحمد/);

  // Store orders: the contract, the secret, the owner's alert.
  const body = {
    event: 'order.created', project: 'dar-al-amira', orderNumber: 'AM-1001', createdAt: '2026-12-11T10:00:00Z',
    customer: { name: 'منى', phone: '01012345678', governorate: 'الجيزة', city: 'فيصل', address: 'شارع العشرين' },
    items: [{ name: 'الطقم الماليزي شريطة', slug: 'khimar-malaysian-set', color: 'كحلي', size: null, quantity: 2, unitPriceEgp: 350, lineTotalEgp: 700 }],
    subtotalEgp: 700, shippingEgp: 55, discountEgp: 0, totalEgp: 755, paymentMethod: 'cod', notes: null, adminUrl: 'https://shop.example.eg/admin/orders/AM-1001',
  };
  const order = orders.readOrder(body);
  const alert = orders.orderAlertText(order, 'دار الأميرة');
  for (const part of ['رقم AM-1001', 'https://wa.me/201012345678', 'الجيزة', '2 × الطقم الماليزي شريطة (كحلي): 700 جنيه', 'الإجمالي: 755 جنيه', 'كاش عند الاستلام', body.adminUrl]) {
    assert.ok(alert.includes(part), part);
  }
  assert.throws(() => orders.readOrder({ ...body, items: [] }), /items/);
  assert.throws(() => orders.readOrder({ ...body, event: 'order.updated' }));
  const secret = config.storeWebhookSecret;
  (config as { storeWebhookSecret: string }).storeWebhookSecret = 'right-secret';
  assert.equal(orders.storeTokenMatches('Bearer right-secret'), true);
  for (const wrong of [undefined, '', 'Bearer wrong', 'right-secret', 'Bearer right-secre']) assert.equal(orders.storeTokenMatches(wrong), false, String(wrong));
  (config as { storeWebhookSecret: string }).storeWebhookSecret = '';
  assert.equal(orders.storeTokenMatches('Bearer '), false, 'no secret set: every order is refused');
  (config as { storeWebhookSecret: string }).storeWebhookSecret = secret;
}

/** The owner's shipping table: governorates, areas and spellings, the 10-pound offer and the order-value tiers. */
async function testShipping(): Promise<void> {
  const table = shipping.shippingTableFor('dar-al-amira');
  assert.ok(table, 'dar-al-amira has shipping.json');
  const at = (text: string) => shipping.placeIn(text, table);
  const cases: Array<[string, string, number | undefined, string]> = [
    ['القاهرة', 'القاهرة', 75, 'governorate'],
    ['انا من القاهره', 'القاهرة', 75, 'governorate'],
    ['ساكنة في التجمع الخامس', 'القاهرة', 75, 'governorate'],
    ['مدينة نصر', 'القاهرة', 75, 'governorate'],
    ['الجيزه', 'الجيزة', 75, 'governorate'],
    ['٦ أكتوبر', 'الجيزة', 75, 'governorate'],
    ['6 اكتوبر', 'الجيزة', 75, 'governorate'],
    ['اسكندرية', 'الإسكندرية', 80, 'governorate'],
    ['الاسكندريه', 'الإسكندرية', 80, 'governorate'],
    ['إسكندرية', 'الإسكندرية', 80, 'governorate'],
    ['من الشرقيه', 'الشرقية', 80, 'governorate'],
    ['بالمنصورة', 'الدقهلية', 80, 'governorate'],
    ['شبرا الخيمة', 'القليوبية', 80, 'governorate'],
    ['اسيوط', 'أسيوط', 115, 'governorate'],
    ['بني سويف', 'بني سويف', 115, 'governorate'],
    ['الاقصر', 'الأقصر', 155, 'governorate'],
    ['اسوان', 'أسوان', 155, 'governorate'],
    ['مرسى مطروح', 'مطروح', 155, 'governorate'],
    ['الغردقة', 'البحر الأحمر', 155, 'governorate'],
    ['انا في الشروق', 'القاهرة', 80, 'area'],
    ['مدينتي', 'القاهرة', 80, 'area'],
    ['العبور', 'القاهرة', 80, 'area'],
    ['مدينة بدر', 'القاهرة', 80, 'area'],
    ['الحوامديه', 'الجيزة', 80, 'area'],
    ['البدرشين', 'الجيزة', 80, 'area'],
    ['الساحل الشمالي', 'مطروح', 155, 'area'],
    ['شرم الشيخ', 'جنوب سيناء', 185, 'area'],
    ['دهب', 'جنوب سيناء', 185, 'area'],
    ['جنوب سيناء', 'جنوب سيناء', 185, 'governorate'],
    ['العريش', 'شمال سيناء', undefined, 'unpriced'],
    ['شمال سيناء', 'شمال سيناء', undefined, 'unpriced'],
  ];
  for (const [text, gov, price, kind] of cases) {
    const place = at(text);
    assert.ok(place, text);
    assert.deepEqual([place!.governorate, place!.priceEgp, place!.kind], [gov, price, kind], text);
  }
  for (const none of ['عايزة الطقم الماليزي', 'تمام', 'بكام؟', 'سيناء']) assert.equal(at(none), null, none);

  // The offer: always the table price minus 10 below 1000; half from 1000; free from 2000.
  const cairo = at('القاهرة')!;
  const q = (subtotal: number) => shipping.quoteShipping(at('اسكندرية')!, table!, subtotal)!;
  assert.deepEqual([q(0).feeEgp, q(999).feeEgp, q(1000).feeEgp, q(1999).feeEgp, q(2000).feeEgp], [70, 70, 40, 40, 0]);
  assert.deepEqual([q(999).why, q(1000).why, q(2000).why], ['offer', 'half', 'free']);
  assert.deepEqual(q(900).next, { moreEgp: 100, feeEgp: 40, free: false });
  assert.deepEqual(q(1700).next, { moreEgp: 300, feeEgp: 0, free: true });
  assert.equal(q(2000).next, undefined);
  const line = shipping.shippingLine(shipping.quoteShipping(cairo, table!, 350)!, table!);
  assert.match(line, /بدل 75 جنيه هيبقى الشحن 65 بس/);
  assert.match(line, /مدينتي\/الشروق\/العبور\/مدينة بدر\/مدينة المستقبل الشحن 70 بعد العرض/);
  assert.match(shipping.shippingLine(q(900), table!), /لو زودتي قطعة بـ100 جنيه بس الشحن هيبقى بنص التمن/);
  assert.match(shipping.shippingLine(q(1000), table!), /بدل 80 جنيه هيبقى 40 جنيه بس/);
  assert.match(shipping.shippingLine(q(2000), table!), /الشحن عليكي مجاني/);
  assert.equal(shipping.quoteShipping(at('العريش')!, table!, 0), null, 'no made-up price for North Sinai');
  assert.doesNotMatch(line, /(هنكلمك|هيكلمك|نتصل|مكالم|دفع|كاش)/);
}

/** The cleaned real videos: one per catalogue product at most 16 MB, never studio pictures, and the media memory. */
async function testRealVideos(): Promise<void> {
  const files = realVideos.realVideoFiles('dar-al-amira');
  const slugs = new Set(files.map((f) => f.slug));
  for (const slug of ['khimar-malaysian-set', 'khimar-french-mudarraj', 'ninja-pinless-set', 'royal-giant-cape', 'khimar-triangular-set', 'khimar-guipure-set', 'niqab-saqr-satin']) {
    assert.ok(slugs.has(slug), `${slug} has a real video`);
  }
  assert.ok(!slugs.has(realVideos.UNMATCHED), 'unmatched footage is never attached to a product');
  for (const f of files) {
    assert.ok((await fs.stat(f.full)).size <= realVideos.MAX_REAL_VIDEO_BYTES, f.file);
    assert.equal(productSource.isStudioPicture(f.full), false, `${f.file} never goes into posts or reels`);
  }
  // What went out is remembered in the saved turn, so the next reply never sends it again.
  const note = wa.sentNote({ media: [
    { type: 'image', id: '11111111-2222-3333-4444-555555555555', url: 'https://x/media/a.jpg', path: '/media/a.jpg', caption: 'صورة' },
    { type: 'video', id: '66666666-7777-8888-9999-000000000000', url: 'https://x/media/b.mp4', path: '/media/b.mp4', caption: 'فيديو' },
  ] }, 'khimar-malaysian-set');
  assert.match(note, /اتبعت 1 صور وفيديو/);
  const seen = wa.sentBefore([{ from: 'business', text: `أهلاً${note}` }, { from: 'customer', text: 'm:zzzz p:fake' }]);
  assert.deepEqual([...seen.media], ['5555555555', '0000000000']);
  assert.equal(seen.media.size, 2);
  assert.ok(seen.products.has('khimar-malaysian-set'));
  assert.ok(!seen.products.has('fake'), 'only our own turns count');
}

/** Every product of dar-al-amira has real photos in the folder, and no file marked as never-send is there. */
async function testRealPhotoFolder(): Promise<void> {
  const root = path.join(real.BRANDS_DIR, 'dar-al-amira', 'real-photos');
  const names = JSON.parse(await fs.readFile(path.join(root, 'products.json'), 'utf8')) as Record<string, string>;
  for (const slug of Object.keys(names)) {
    const files = (await fs.readdir(path.join(root, slug)).catch(() => [] as string[])).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
    assert.ok(files.length > 0, `${slug} has real photos`);
    for (const f of files) assert.doesNotMatch(f, /(_CHROMA_SOURCE_|DO_NOT_UPLOAD|watermark|الحور|المحجبات)/i, `${slug}/${f}`);
  }
  assert.equal(real.colourOfFile('7-front-lead-grey.jpg'), 'رصاصي');
  assert.equal(real.colourOfFile('3-front-cafe.jpg'), 'كافيه');
}

/** Competitor radar facts rule, free-tier pacing and the owner's 24-hour window (pure parts). */
async function testRadarAndAlerts(): Promise<void> {
  assert.equal(radar.parseCount('1.2M views'), 1_200_000);
  assert.equal(radar.parseCount('١٢ ألف مشاهدة'), 12_000);
  assert.equal(radar.parseCount('45,300 views'), 45_300);
  assert.equal(radar.parseCount('2.5 مليون'), 2_500_000);
  for (const none of ['', 'viral', 'كتير جداً', undefined]) assert.equal(radar.parseCount(none), null, String(none));
  const hosts = new Set(['facebook.com', 'tiktok.com']);
  assert.equal(radar.linkAllowed('https://www.facebook.com/shop1', hosts), 'https://www.facebook.com/shop1');
  assert.equal(radar.linkAllowed('https://www.tiktok.com/@shop/video/1', hosts), 'https://www.tiktok.com/@shop/video/1');
  assert.equal(radar.linkAllowed('https://invented.example/x', hosts), null, 'a host the search did not return');
  assert.equal(radar.linkAllowed('javascript:alert(1)', hosts), null);
  const found = radar.cleanCompetitors({ competitors: [
    { name: 'محل أ', platform: 'facebook', url: 'https://facebook.com/a', sourceUrl: 'https://facebook.com/a', whatTheySell: 'خمارات', whyCustomersBuy: 'ألوان كتير', ourEdge: 'مقاسات', copyThis: ['جربي اللون'],
      posts: [
        { url: 'https://www.tiktok.com/@a/video/1', title: 'تجربة لون', viewsText: '1.2M views', hookFirst3s: 'شوفي اللون ده', format: 'تجربة', angle: 'لون', whyItWorked: 'لون باين', sourceUrl: 'https://www.tiktok.com/@a/video/1' },
        { url: 'https://www.tiktok.com/@a/video/2', title: 'بدون رقم', viewsText: 'كتير', hookFirst3s: 'x', format: 'y', angle: 'z', whyItWorked: 'w', sourceUrl: '' },
        { url: 'https://made-up.example/v', title: 'مخترع', viewsText: '9M', hookFirst3s: 'x', format: 'y', angle: 'z', whyItWorked: 'w', sourceUrl: 'https://made-up.example/v' },
      ] },
    { name: 'محل مخترع', platform: 'instagram', url: 'https://nowhere.example/b', sourceUrl: '', posts: [] },
  ] }, hosts);
  assert.equal(found.length, 1, 'a competitor without a searched link is dropped');
  assert.deepEqual(found[0].posts.map((p) => p.views), [1_200_000, null], 'views only from a stated count; invented hosts dropped');
  assert.equal(found[0].posts[0].platform, 'tiktok');
  assert.deepEqual(radar.jsonFromText('```json\n{"competitors":[]}\n```'), { competitors: [] });

  // Due: never searched; not again within 20 hours; weekly on Saturday from 10:00 Cairo.
  const sat = new Date('2026-12-19T09:30:00Z'); // Saturday 11:30 Cairo
  assert.equal(radar.radarDue(undefined, sat), true);
  assert.equal(radar.radarDue({ searched_at: null, last_attempt_at: new Date(sat.getTime() - 3_600_000) }, sat), false);
  assert.equal(radar.radarDue({ searched_at: new Date('2026-12-12T09:00:00Z'), last_attempt_at: new Date('2026-12-12T09:00:00Z') }, sat), true);
  assert.equal(radar.radarDue({ searched_at: new Date('2026-12-17T09:00:00Z'), last_attempt_at: new Date('2026-12-17T09:00:00Z') }, sat), false);
  assert.equal(radar.radarDue({ searched_at: new Date('2026-12-12T09:00:00Z'), last_attempt_at: new Date('2026-12-12T09:00:00Z') }, new Date('2026-12-18T09:30:00Z')), false, 'Friday waits for Saturday');

  // Google's 429: a short wait from retryDelay, an hour when the daily quota is gone.
  assert.equal(ai.cooldownAfter429('{"retryDelay":"37s"}'), 37_000);
  assert.equal(ai.cooldownAfter429('quotaId GenerateRequestsPerDayPerProjectPerModel-FreeTier'), 3_600_000);
  assert.equal(ai.geminiRestKey('gemini-3.8-flash', true), 'gemini-3.8-flash+tools', 'search quota is kept apart from replies');
  assert.ok(ai.geminiModels().length >= 1);

  // The owner's free 24-hour window (ten minutes of margin).
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(alerts.windowIsOpen(new Date(now - 23 * 3_600_000), now), true);
  assert.equal(alerts.windowIsOpen(new Date(now - 24 * 3_600_000 + 5 * 60_000), now), false);
  assert.equal(alerts.windowIsOpen(null, now), false);
}

async function testRealPhotos(): Promise<void> {
  for (const m of ['ممكن صور على الطبيعة؟', 'عايزة صور حقيقية للطقم', 'عايزة أشوفها في الحقيقة', 'صورة حقيقية للقطعة']) assert.equal(real.asksForRealPhotos(m), true, m);
  for (const m of ['بكام الطقم؟', 'عندكم كحلي؟']) assert.equal(real.asksForRealPhotos(m), false, m);
  assert.equal(real.asksForStudioPhotos('ابعتيلي صور الموقع'), true);
  assert.equal(real.colourOfFile('4-back-side-navy.jpg'), 'كحلي');
  assert.equal(real.colourOfFile('7-palette.jpg'), 'كل الألوان');
  assert.equal(real.colourOfFile('1.jpg'), undefined);

  const products = [
    { slug: 'khimar-malaysian-set', name: 'الطقم الماليزي شريطة', colors: ['كحلي', 'بيج', 'بني'] },
    { slug: 'khimar-triangular-set', name: 'الطقم المثلث', colors: ['كحلي', 'رمادي'] },
    { slug: 'ninja-pinless-set', name: 'طقم الطرحة بدون دبابيس (النينجا)', colors: ['كحلي'] },
    { slug: 'scarf-satin-trim', name: 'طرحة سادة بطرف ستان', colors: ['أسود'] },
  ];
  const photo = (slug: string, file: string) => ({ id: `${slug}/${file}`, label: '', fileName: `real-${slug}-${file}`, slug, colour: real.colourOfFile(file) });
  const photos = [
    ...['1-front-taupe.jpg', '2-front-purple.jpg', '4-back-side-navy.jpg', '5-front-beige.jpg', '6-front-brown.jpg', '7-palette.jpg'].map((f) => photo('khimar-malaysian-set', f)),
    ...['1-front-grey.jpg', '2-front-navy.jpg'].map((f) => photo('khimar-triangular-set', f)),
  ];
  const plan = (message: string, earlier: string[] = []) => real.planRealPhotos({ message, earlier, products, photos });

  const navy = plan('عايزة صور على الطبيعة للطقم الماليزي الكحلي');
  assert.equal(navy.kind, 'send');
  if (navy.kind === 'send') {
    assert.equal(navy.photos.length, real.MAX_REAL_PHOTOS);
    assert.equal(navy.photos[0].colour, 'كحلي', 'the colour she asked for comes first');
    assert.ok(navy.photos.every((p) => p.slug === 'khimar-malaysian-set'));
    assert.ok(!navy.photos.some((p) => p.colour === 'كل الألوان'), 'the colour palette comes last');
  }
  const fromHistory = plan('ممكن صور حقيقية؟', ['بكام المثلث؟']);
  assert.equal(fromHistory.kind, 'send');
  if (fromHistory.kind === 'send') assert.equal(fromHistory.slug, 'khimar-triangular-set');
  assert.equal(plan('ممكن صور على الطبيعة؟').kind, 'ask', 'which piece is unclear: one question');
  assert.equal(plan('صور على الطبيعة للطقم').kind, 'ask', 'several pieces are sets');
  assert.deepEqual(plan('صور حقيقية للنينجا'), { kind: 'none', slug: 'ninja-pinless-set' });
  assert.equal(real.productOf('الطرحة السادة', products)?.slug, 'scarf-satin-trim');

  // Through the seller: photos without a public address go to a person, never a promise left hanging.
  const reply = await services.handleWhatsAppMessage({ projectName: 'دار الأميرة', storeUrl: SHOP, messageText: 'ممكن صور على الطبيعة؟' });
  assert.match(reply.replyText, /أنهي قطعة/); assert.equal(reply.photos, undefined);
  const site = await services.handleWhatsAppMessage({ projectName: 'دار الأميرة', storeUrl: SHOP, messageText: 'ابعتيلي صور الطقم الماليزي اللي على الموقع' });
  assert.ok(site.replyText.includes(`${SHOP}/products/khimar-malaysian-set`), site.replyText);
}

async function testComments(): Promise<void> {
  const asked = { ...PAGER, platform: 'facebook' as const, commenterName: 'خالد', commentText: 'السعر كام يا فندم؟' };
  const reply = await services.generateCommentReply({ ...asked, publicPriceSummary: PRICE, whatsappNumber: '01005550100' });
  assert.equal(reply.includesPublicPrice, true);
  assert.equal(reply.needsHuman, false);
  assert.ok(reply.publicCommentReply.includes(PRICE), 'the price is public, not only in the DM');
  assert.ok(reply.dmFollowUp.includes('https://wa.me/201005550100'));

  const unknown = await services.generateCommentReply(asked);
  assert.equal(unknown.includesPublicPrice, false);
  assert.equal(unknown.needsHuman, true);
  assert.deepEqual(pricing.priceAmounts(unknown.publicCommentReply), []);
  assert.equal(unknown.whatsappLink, '');

  const praise = await services.generateCommentReply({ ...asked, commentText: 'تسلم ايديكم', publicPriceSummary: PRICE });
  assert.equal(praise.isPriceOrInfoInquiry, false);
}

async function testIntel(): Promise<void> {
  const audit = await services.runCompetitorAudit({ ...PAGER, competitorName: 'MenuTap QR Egypt' });
  assert.ok(audit.recommendedUpgrades.productUpgrades.length > 0 && audit.recommendedUpgrades.contentUpgrades.length > 0);
  assert.equal(audit.viralVideoInsight.estimatedViews, 0, 'view counts are never invented');

  const digest = await services.generateWeeklyDigest({
    ...PAGER, totalViews: 78400, totalLeads: 146, closedDeals: 6, totalSpendEgp: 5000, avgDealValueEgp: 1500,
  });
  assert.ok(digest.whatsappTextMessage.includes('78,400'));
  assert.equal(digest.kpiHighlights.estimatedRevenueEgp, 9000);
  assert.equal(digest.kpiHighlights.estimatedRoas, 1.8);
  assert.equal(digest.geminiTtsConfig.languageCode, 'ar-EG');
  const empty = await services.generateWeeklyDigest(PAGER);
  assert.equal(empty.kpiHighlights.totalViews, 0, 'missing figures stay 0');
}

async function testTextLayout(): Promise<void> {
  assert.equal(buttonText('احجز ديمو • Book a demo', 44), 'احجز ديمو');
  assert.equal(cleanDisplayText('قهوة ☕ {\\pos(0,0)}\nطازة'), 'قهوة (/pos(0,0)) طازة', 'no markup, emoji or line breaks');
  for (const text of ['وداعاً لأجهزة البيدجر اللي بتضيع في وقت الذروة', 'Instant QR notifications for your café', 'ك'.repeat(90)]) {
    const fitted = fitText(text, { maxWidth: 900, maxHeight: 350, maxLines: 4, maxEm: 128, minEm: 46, weight: 'bold' });
    assert.ok(fitted.lines.every((line) => measureText(line, fitted.emPx, 'bold') <= 901), `"${text}" leaves the box`);
    assert.ok(fitted.heightPx <= 351);
  }
}

function probe(file: string): Record<string, any> {
  const ffprobe = /ffmpeg(\.exe)?$/i.test(config.ffmpegPath)
    ? config.ffmpegPath.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1')
    : 'ffprobe';
  const result = spawnSync(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 0, `ffprobe failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

/** SSIM of two pictures: 1 = identical. */
function similarity(a: string, b: string): number {
  const graph = '[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]ssim';
  const result = spawnSync(config.ffmpegPath, ['-hide_banner', '-i', a, '-i', b, '-lavfi', graph, '-f', 'null', '-'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return Number(result.stderr.match(/All:([\d.]+)/)?.[1] ?? 0);
}

async function testImages(): Promise<string> {
  const sizes = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920], '16:9': [1920, 1080] } as const;
  let last = '';
  for (const [aspectRatio, [width, height]] of Object.entries(sizes)) {
    const image = await generateBrandImage({
      ...PAGER,
      prompt: 'Café counter',
      aspectRatio: aspectRatio as keyof typeof sizes,
      brandColor: '#0EA5E9',
      headline: 'خلي الزحمة تقعد مكانها',
      ctaText: 'احجز ديمو على واتساب',
    });
    assert.equal(image.mode, 'demo');
    assert.equal(image.mimeType, 'image/png');
    const png = await fs.readFile(image.filePath);
    assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
    assert.equal(image.publicUrl, `/media/${path.basename(image.filePath)}`);
    const jpeg = await fs.readFile(path.join(mediaDir, path.basename(image.jpegPublicUrl ?? '')));
    assert.equal(jpeg.readUInt16BE(0), 0xffd8);
    assert.ok(similarity(image.filePath, path.join(mediaDir, path.basename(image.jpegPublicUrl ?? ''))) > 0.9, 'the JPEG shows the same picture');
    last = image.filePath;
  }
  return last;
}

async function testVideo(poster: string): Promise<string> {
  const request = {
    ...PAGER,
    title: "It's 50% \"faster\": [x];drawtext=text='a' {\\b1}",
    ctaText: 'احجز ديمو على واتساب',
    brandColor: '#0EA5E9',
    outputFileName: '../../evil name.mp4',
    imagePaths: [poster],
    durationSeconds: 7,
    scenes: [
      { sceneNumber: 1, durationSeconds: 2, visualDescription: '', overlayTextAr: 'طلبي جهز؟ {\\fs300}', overlayTextEn: "Rock 'n' roll: 100%" },
      { sceneNumber: 2, durationSeconds: 2, visualDescription: '', overlayTextAr: 'موبايله ينبهه', overlayTextEn: '' },
    ],
  };
  const [video, second] = await Promise.all([buildShortVideo(request), buildShortVideo({ ...request, imagePaths: undefined })]);
  assert.equal(video.mode, 'rendered', video.notes);
  assert.equal(second.mode, 'rendered', second.notes);
  assert.ok(video.outputPath && second.outputPath && video.outputPath !== second.outputPath, 'same name, two files');
  assert.equal(path.dirname(video.outputPath), path.resolve(mediaDir));

  const info = probe(video.outputPath);
  const picture = info.streams.find((stream: any) => stream.codec_type === 'video');
  const sound = info.streams.find((stream: any) => stream.codec_type === 'audio');
  assert.equal(picture.codec_name, 'h264');
  assert.deepEqual([picture.width, picture.height], [1080, 1920]);
  assert.equal(picture.pix_fmt, 'yuv420p');
  assert.equal(picture.r_frame_rate, '30/1');
  assert.equal(sound.codec_name, 'aac');
  assert.ok(Math.abs(Number(info.format.duration) - 7) < 0.1, `duration is ${info.format.duration}`);
  const head = (await fs.readFile(video.outputPath)).toString('latin1');
  assert.ok(head.indexOf('moov') < head.indexOf('mdat'), 'faststart: the index comes first');

  const remotion = await buildShortVideo({ ...COFFEE, engine: 'remotion', title: 'Fresh roast' });
  assert.equal(remotion.mode, 'demo_manifest');
  assert.equal(remotion.publicUrl, '');
  return path.basename(video.outputPath);
}

async function testInputPaths(poster: string): Promise<void> {
  assert.equal(await resolveMediaImage(`/media/${path.basename(poster)}`), await fs.realpath(poster));
  const outside = path.join(os.tmpdir(), 'orbit-outside.png');
  for (const bad of ['../secret.png', outside, '/etc/passwd', 'x.mp4', 'missing.png', '', 'http://example.com/a.png']) {
    await assert.rejects(() => resolveMediaImage(bad), MediaInputError, `"${bad}" must be refused`);
  }
  await assert.rejects(() => buildShortVideo({ title: 'x', imagePaths: ['../../.env'] }), MediaInputError);
}

async function testQueue(): Promise<void> {
  const queue = createQueue(1, 1);
  let running = 0;
  const job = async (): Promise<void> => {
    running += 1;
    assert.equal(running, 1, 'one job at a time');
    await new Promise((resolve) => setTimeout(resolve, 10));
    running -= 1;
  };
  const accepted = [queue(job), queue(job)];
  await assert.rejects(() => queue(job), QueueFullError);
  await Promise.all(accepted);
  await queue(job);
}

async function testSpeech(): Promise<void> {
  const speech = await generateSpeech({ text: 'أهلاً', projectSlug: 'pocket-pager' });
  assert.deepEqual([speech.mode, speech.filePath, speech.publicUrl], ['demo', '', ''], 'no fake audio');
  const wav = pcmToWav(Buffer.alloc(4800), 24_000);
  assert.equal(wav.length, 4844);
  assert.equal(wav.readUInt32LE(24), 24_000);
}

/** node's fetch normalises "..", so traversal needs a raw request path. */
function rawStatus(port: number, requestPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    http
      .get({ port, host: '127.0.0.1', path: requestPath, agent: false }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
      .on('error', reject);
  });
}

async function withServer(server: http.Server, work: (port: number) => Promise<void>): Promise<void> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await work((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function testStaticMedia(videoName: string | undefined): Promise<void> {
  await fs.writeFile(path.join(mediaDir, 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await fs.writeFile(path.join(mediaDir, 'secret.json'), '{}');
  await fs.writeFile(path.join(mediaDir, 'clip.wav'), pcmToWav(Buffer.alloc(1000, 7), 24_000));
  assert.deepEqual(await publishMedia(path.join(mediaDir, 'a.svg')), { publicUrl: '/media/a.svg', storage: 'local' });

  const server = http.createServer(async (req, res) => {
    if (!(await serveMedia(req, res, (req.url ?? '').split('?')[0]))) res.writeHead(418).end();
  });
  await withServer(server, async (port) => {
    const get = (name: string, headers: Record<string, string> = {}, method = 'GET') =>
      fetch(`http://127.0.0.1:${port}${name}`, { method, headers: { Connection: 'close', ...headers } });

    const svg = await get('/media/a.svg');
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');

    const part = await get('/media/clip.wav', { Range: 'bytes=10-19' });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 10-19/1044');
    assert.equal((await part.arrayBuffer()).byteLength, 10);
    assert.equal((await get('/media/clip.wav', { Range: 'bytes=-4' })).headers.get('content-range'), 'bytes 1040-1043/1044');
    assert.equal((await get('/media/clip.wav', { Range: 'bytes=5000-' })).status, 416);
    const full = await get('/media/clip.wav', {}, 'HEAD');
    assert.equal(full.headers.get('content-length'), '1044');
    assert.equal((await get('/media/clip.wav', { 'If-None-Match': full.headers.get('etag') ?? '' })).status, 304);
    assert.equal((await get('/media/clip.wav', {}, 'DELETE')).status, 405);
    if (videoName) assert.equal((await get(`/media/${videoName}`, {}, 'HEAD')).headers.get('content-type'), 'video/mp4');

    assert.equal((await get('/media/secret.json')).status, 404);
    assert.equal((await get('/other')).status, 418, 'other paths are left to the caller');
    for (const attack of ['/media/../package.json', '/media/..%2F..%2F.env', '/media/%2e%2e%5c.env', '/media/.env', '/media/a.svg%00.png']) {
      assert.equal(await rawStatus(port, attack), 404, attack);
    }
    assert.equal(await rawStatus(port, '/media/%zz'), 400);
  });
}

async function testServerAuth(): Promise<void> {
  await withServer(createServicesServer(), async (port) => {
    const post = (token?: string) =>
      fetch(`http://127.0.0.1:${port}/api/whatsapp/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close', ...(token ? { 'X-Service-Token': token } : {}) },
        body: JSON.stringify({ ...PAGER, messageText: 'السلام عليكم', publicPriceSummary: PRICE }),
      });
    assert.equal((await post()).status, 401);
    const allowed = await post('smoke-test-token');
    assert.equal(allowed.status, 200);
    assert.equal(((await allowed.json()) as { handledBy: string }).handledBy, 'menu_bot');
  });
}

async function main(): Promise<void> {
  assert.equal(config.aiDemoMode, true);
  assert.equal(config.geminiApiKey + config.anthropicApiKey, '', 'this test must stay offline');

  await check('customer intents, Arabic and English', testIntents);
  await check('price rules', testPriceRules);
  await check('social copy: no invented prices, hook, season, feedback', testCopy);
  await check('WhatsApp replies', testWhatsApp);
  await check('comment replies', testComments);
  await check('online store: phones, catalog, links, the shop seller, orders', testStore);
  await check('real product photos', testRealPhotos);
  await check('real photos for every dar-al-amira product', testRealPhotoFolder);
  await check('shipping table: governorates, areas, spellings, offer and order tiers', testShipping);
  await check('real videos and the media memory of a chat', testRealVideos);
  await check('competitor radar facts, Gemini free-tier pacing, owner alert window', testRadarAndAlerts);
  await check('competitor audit and weekly digest', testIntel);
  await check('text layout', testTextLayout);
  await check('render queue', testQueue);
  await check('speech without a provider', testSpeech);

  let videoName: string | undefined;
  if (checkFfmpegAvailable()) {
    let poster = '';
    await check('posters in four formats', async () => {
      poster = await testImages();
    });
    await check('image path safety', () => testInputPaths(poster));
    await check('MP4 renders', async () => {
      videoName = await testVideo(poster);
    });
  } else {
    console.warn('[SKIP] ffmpeg was not found: posters and videos were not tested.');
  }
  await check('static media', () => testStaticMedia(videoName));
  await check('service token', testServerAuth);
  console.log('All service checks passed.');
}

try {
  await main();
} catch (error) {
  console.error('[FAIL]', error);
  process.exitCode = 1;
} finally {
  await fs.rm(mediaDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}
