/**
 * Offline tests of the bot switch and the read-only insights (no database, no network, nothing sent).
 * Run: npx tsx --test src/insights/insights.test.ts (part of npm run smoke-test).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

Object.assign(process.env, {
  DEMO_MODE: 'true',
  AI_DEMO_MODE: 'true',
  GEMINI_API_KEY: '',
  ANTHROPIC_API_KEY: '',
  OWNER_EMAIL: 'owner@test.local',
  // Nothing listens here: every database call fails fast, like a database that is down.
  DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:9/none',
});

const { MemoryStore } = await import('./store.js');
const { loadWorkspaces, requireWorkspace, visibleWorkspaces, workspaceForAccount, setSwitch, CONFIG_DIR } = await import('./workspaces.js');
const { readCatalogFile } = await import('./catalog.js');
const scout = await import('./scout.js');
const ads = await import('./adsReport.js');
const report = await import('./dailyReport.js');
const { memoryMailer, smtpMailer } = await import('./mailer.js');
const rm = await import('../claude/replyMode.js');
const { handleWhatsAppMessage, shopInfo } = await import('../claude/whatsappService.js');
const { HttpError } = await import('../routes/http.js');

const list = loadWorkspaces();
const amira = list.find((w) => w.slug === 'dar-al-amira')!;
const fixture = list.find((w) => w.slug === 'fixture-isolation')!;
const owner = { kind: 'owner' as const, email: 'owner@test.local' };
const amiraCatalog = { source: 'baked' as const, items: readCatalogFile(path.resolve(CONFIG_DIR, '../assets/brands/dar-al-amira/catalog/catalog.json')) };
const fixtureCatalog = { source: 'fixture' as const, items: readCatalogFile(path.join(CONFIG_DIR, fixture.catalogFixture!)) };
const fixtureFile = (name: string) => fs.readFileSync(path.join(CONFIG_DIR, 'fixtures', name), 'utf8');

const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (err) {
    return err instanceof HttpError ? err.status : 500;
  }
};

/** A fake Tavily: counts calls and answers with the given results (or a status). */
function fakeTavily(answer: (body: any, n: number) => { status?: number; results?: any[] }) {
  const calls: any[] = [];
  const fetchFn = (async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push({ body, auth: init.headers.Authorization });
    const a = answer(body, calls.length);
    const code = a.status ?? 200;
    return new Response(JSON.stringify({ results: a.results ?? [] }), { status: code, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

// --- Workspaces --------------------------------------------------------------------------------------------

test('tenant isolation: membership is checked on the server, records never cross workspaces', async () => {
  assert.deepEqual(visibleWorkspaces(owner, list).map((w) => w.slug), ['dar-al-amira']);
  assert.equal(status(() => requireWorkspace('dar-al-amira', owner, list)), 200);
  assert.equal(status(() => requireWorkspace('fixture-isolation', owner, list)), 403, 'the owner is not a member of the fake workspace');
  assert.equal(status(() => requireWorkspace('fixture-isolation', { kind: 'service' }, list)), 403, 'n8n may not open it either');
  assert.equal(status(() => requireWorkspace('nope', owner, list)), 404);
  assert.equal(status(() => requireWorkspace('fixture-isolation', { kind: 'owner', email: 'FIXTURE-member@example.test' }, list)), 200);
  // Events map to the verified account only.
  assert.equal(workspaceForAccount('whatsapp', '000000000000001', list)?.slug, 'fixture-isolation');
  assert.equal(workspaceForAccount('page', '999', list), null);
  assert.equal(workspaceForAccount('page', '', list), null);

  const store = new MemoryStore();
  const t = fakeTavily(() => ({ results: [{ url: 'https://shop.example.eg/products/kofia', title: 'كوفية', content: 'كوفية رمادي 120 جنيه أضف للسلة' }] }));
  await scout.runScout(fixture, { store, catalog: fixtureCatalog, apiKey: 'tvly-test', monthlyCap: 10, maxQueries: 1, fetch: t.fetchFn });
  assert.equal((await store.list('fixture-isolation', 'scout-observation')).length, 1);
  assert.equal((await store.list('dar-al-amira', 'scout-observation')).length, 0, 'the real workspace sees nothing of the fake one');
  assert.equal((await store.list('dar-al-amira', 'scout-brief')).length, 0);
});

test('kill switch per workspace and per job', async () => {
  const store = new MemoryStore();
  const t = fakeTavily(() => ({ results: [] }));
  await setSwitch(store, amira, 'scout', true, 'owner');
  const paused = await scout.runScout(amira, { store, catalog: amiraCatalog, apiKey: 'k', monthlyCap: 10, maxQueries: 3, fetch: t.fetchFn });
  assert.equal(paused.status, 'paused');
  assert.equal(t.calls.length, 0);
  await setSwitch(store, amira, 'scout', false, 'owner');
  await setSwitch(store, amira, 'workspace', true, 'owner');
  assert.equal((await scout.runScout(amira, { store, catalog: amiraCatalog, apiKey: 'k', monthlyCap: 10, maxQueries: 3, fetch: t.fetchFn })).status, 'paused');
  assert.ok(store.audits.some((a) => a.action === 'switch' && a.detail.target === 'workspace'));
});

// --- Competitor scout ----------------------------------------------------------------------------------------

test('scout: Arabic queries from the real catalog categories, Egypt then Saudi Arabia, no seed links', () => {
  const qs = scout.deriveQueries(amira, amiraCatalog.items);
  assert.ok(qs.length >= 6);
  assert.ok(qs.every((q) => !/https?:|www\.|\.com/.test(q.query)), 'no links in any query');
  assert.ok(qs.every((q) => /[؀-ۿ]/.test(q.query)), 'Arabic');
  assert.deepEqual(qs.slice(0, 6).map((q) => q.market), ['EG', 'EG', 'EG', 'SA', 'SA', 'SA'], 'Egypt first, then Saudi Arabia');
  assert.deepEqual([...new Set(qs.map((q) => q.category))].sort(), ['khimar', 'niqab', 'veil']);
  // Breadth first: the default budget of 6 covers every category in both markets.
  assert.equal(new Set(qs.slice(0, 6).map((q) => `${q.market}:${q.category}`)).size, 6);
});

test('billing / quota stop: one shared free cap, cached answers, and Tavily\'s own limit stop the run', async () => {
  const store = new MemoryStore();
  const t = fakeTavily(() => ({ results: [] }));
  const deps = { store, catalog: amiraCatalog, apiKey: 'tvly-test', monthlyCap: 3, maxQueries: 10, fetch: t.fetchFn };
  const first = await scout.runScout(amira, deps);
  assert.equal(t.calls.length, 3, 'never past the cap');
  assert.equal(first.status, 'quota_exhausted');
  assert.match(first.messageAr, /من غير أي ترقية/);
  assert.ok(t.calls.every((c) => c.body.search_depth === 'basic' && c.auth === 'Bearer tvly-test'));
  // Same cap for the other workspace: nothing left.
  const other = await scout.runScout(fixture, { ...deps, catalog: fixtureCatalog });
  assert.equal(t.calls.length, 3);
  assert.equal(other.status, 'quota_exhausted');
  // A cached answer costs nothing.
  const store2 = new MemoryStore();
  const t2 = fakeTavily(() => ({ results: [] }));
  await scout.runScout(amira, { ...deps, store: store2, monthlyCap: 100, maxQueries: 2, fetch: t2.fetchFn });
  const again = await scout.runScout(amira, { ...deps, store: store2, monthlyCap: 100, maxQueries: 2, fetch: t2.fetchFn });
  assert.equal(t2.calls.length, 2);
  assert.equal(again.fromCache, 2);
  // 432 = plan limit: the cap is marked spent and the run stops at once.
  const store3 = new MemoryStore();
  const t3 = fakeTavily(() => ({ status: 432 }));
  const limited = await scout.runScout(amira, { ...deps, store: store3, monthlyCap: 100, maxQueries: 5, fetch: t3.fetchFn });
  assert.equal(t3.calls.length, 1);
  assert.equal(limited.status, 'quota_exhausted');
  assert.deepEqual(await store3.usage('tavily', scout.quotaPeriod(new Date())), { used: 100, cap: 100 });
  // No key: nothing runs.
  assert.equal((await scout.runScout(amira, { ...deps, apiKey: '' })).status, 'not_configured');
});

test('scout: verified only with category, shop and market; prices with their currency; views unavailable, not 0', async () => {
  const eg = amira.markets[0], sa = amira.markets[1];
  const q = { market: 'EG', category: 'niqab', query: 'نقاب أونلاين مصر سعر جنيه' };
  const at = new Date('2026-12-18T10:00:00Z');
  const shop = scout.observe({ url: 'https://www.niqab-shop.com.eg/products/x', title: 'نقاب طبقات', content: 'نقاب 3 طبقات السعر 280 جنيه، شحن مجاني فوق 1000. أضف للسلة' }, q, eg, amira.synonyms.niqab, at)!;
  assert.equal(shop.verified, true);
  assert.deepEqual(shop.prices.map((p) => [p.amount, p.currency]), [[280, 'EGP']]);
  assert.equal(shop.views, null);
  assert.equal(shop.viewsAvailable, false);
  assert.equal(shop.observedAt, at.toISOString());
  assert.ok(shop.offers.some((o) => /شحن مجاني/.test(o)));
  // A Saudi page found by an Egyptian query: not verified for Egypt, and its SAR price is not an Egyptian price.
  const saudi = scout.observe({ url: 'https://abaya.example.sa/p', title: 'نقاب', content: 'نقاب ب 150 ريال متجر الرياض' }, q, eg, amira.synonyms.niqab, at)!;
  assert.equal(saudi.verified, false);
  assert.deepEqual(saudi.prices, []);
  const saudiInSa = scout.observe({ url: 'https://abaya.example.sa/p', title: 'نقاب', content: 'نقاب ب 150 ريال متجر الرياض' }, { ...q, market: 'SA' }, sa, amira.synonyms.niqab, at)!;
  assert.equal(saudiInSa.verified, true);
  assert.deepEqual(saudiInSa.prices.map((p) => p.currency), ['SAR']);
  // Off-topic: not verified.
  assert.equal(scout.observe({ url: 'https://news.example.eg/a', title: 'أخبار', content: 'خبر عن الطقس في القاهرة' }, q, eg, amira.synonyms.niqab, at)!.verified, false);
  // Login wall: skipped, not worked around.
  assert.equal(scout.observe({ url: 'https://www.instagram.com/x', title: 'Instagram', content: 'Log in to see photos and videos from friends.' }, q, eg, amira.synonyms.niqab, at), null);
  // Views only when stated.
  assert.equal(scout.statedViews('فيديو نقاب 1.2M views'), 1_200_000);
  assert.equal(scout.statedViews('فيديو نقاب جديد'), null);
  assert.deepEqual(scout.extractPrices('EGP 420 و 350 ج.م و SAR 99'), [
    { amount: 350, currency: 'EGP', text: '350 ج.م' },
    { amount: 420, currency: 'EGP', text: 'egp 420' },
    { amount: 99, currency: 'SAR', text: 'sar 99' },
  ]);
});

test('scout brief: separate markets, honest pricing gaps, three original ideas from our own facts', async () => {
  const store = new MemoryStore();
  const t = fakeTavily((body) =>
    !String(body.query).includes('نقاب')
      ? { results: [] }
      : body.country === 'egypt'
        ? { results: [{ url: 'https://a.example.eg/products/niqab', title: 'نقاب', content: 'نقاب طبقات 200 جنيه أضف للسلة' }] }
        : { results: [{ url: 'https://b.example.sa/products/niqab', title: 'نقاب', content: 'نقاب 90 ريال السعودية متجر' }] }
  );
  const run = await scout.runScout(amira, { store, catalog: amiraCatalog, apiKey: 'k', monthlyCap: 50, maxQueries: 6, fetch: t.fetchFn });
  assert.equal(run.status, 'done');
  const eg = run.briefs.find((b) => b.market === 'EG')!, sa = run.briefs.find((b) => b.market === 'SA')!;
  assert.ok(eg && sa);
  assert.ok(eg.sources.every((s) => s.url.includes('.eg')) && sa.sources.every((s) => s.url.includes('.sa')), 'markets stay apart');
  assert.match(eg.pricingGaps.find((g) => g.startsWith('النقاب'))!, /270 لـ270 جنيه، ومتوسطهم 200 جنيه/);
  assert.match(sa.pricingGaps.find((g) => g.startsWith('النقاب'))!, /SAR.*مفيش سعر لينا بنفس العملة/);
  assert.match(eg.pricingGaps.find((g) => g.startsWith('الطرح'))!, /غير متاح، مش صفر/);
  assert.equal(eg.ideas.length, 3);
  // Ideas use our real facts (the Saqr niqab is black only), never a competitor's text.
  assert.ok(eg.ideas.some((i) => /\(أسود بس\)/.test(i)), 'a one-colour piece is said to be one colour');
  assert.ok(eg.ideas.some((i) => /الطقم الماليزي شريطة: 29 لون/.test(i)), 'the colour count is the catalog\'s');
  assert.ok(!eg.ideas.join(' ').includes('200 جنيه'));
  assert.ok(eg.manualChecks.every((m) => m.url.startsWith('https://')));
});

// --- Bot switch ----------------------------------------------------------------------------------------------

test('inbox classification: routine questions, and what always goes to a person', () => {
  const c = rm.classifyInbound;
  assert.equal(c('بكام الخمار الفرنسي؟'), 'price');
  assert.equal(c('الشحن لاسكندرية كام؟'), 'shipping');
  assert.equal(c('فيه ألوان تانية للنقاب؟'), 'colours');
  assert.equal(c('عايزة صور على الطبيعة'), 'photos');
  assert.equal(c('ينفع أرجّع لو المقاس مش مظبوط؟'), 'returns');
  assert.equal(c('الطقم المثلث متاح؟'), 'availability');
  assert.equal(c('عايزة ارجع الخمار اللي جالي'), 'transaction');
  assert.equal(c('عايزة الغي الطلب'), 'transaction');
  assert.equal(c('فين فلوسي؟ حولت فودافون كاش'), 'transaction');
  assert.equal(c('الطلب جالي غلط وانا زعلانة جدا'), 'complaint');
  assert.equal(c('رقم الكارت 4111 1111 1111 1111'), 'sensitive');
  assert.equal(c('الرقم القومي بتاعي ٢٩٠٠١٠١٠١٠١٠١٠'), 'sensitive');
  for (const k of ['complaint', 'transaction', 'sensitive'] as const) assert.ok(rm.humanReasonFor(k));
  assert.equal(rm.humanReasonFor('price'), undefined);
  assert.equal(rm.fallbackMessageId('+201', 'x', new Date('2026-12-18T10:00:10Z')), rm.fallbackMessageId('+201', 'x', new Date('2026-12-18T10:00:50Z')), 'a repeated delivery is the same message');
});

test('draft-only inbox: a customer message gets a prepared reply that is never marked to send', async () => {
  // The database is down here: the switch reads as draft (any doubt is draft, never live).
  assert.equal(await rm.replyModeFor('6f1c2c8e-3b1a-4a55-9c1e-0d4b7f9a2b11', 'whatsapp'), 'draft');
  assert.equal(await rm.replyModeFor('6f1c2c8e-3b1a-4a55-9c1e-0d4b7f9a2b11', 'tiktok'), 'draft');
  const r = await handleWhatsAppMessage({ channel: 'whatsapp', fromPhone: '+201099990001', messageText: 'بكام النقاب؟', messageId: 'wamid.T1' });
  assert.equal(r.deliver, false);
  assert.equal(r.replyMode, 'draft');
  assert.equal(r.needsHuman, true);
  assert.ok(r.replyText.length > 0, 'the reply is still prepared for the owner');
  const angry = await handleWhatsAppMessage({ channel: 'messenger', fromPhone: 'messenger:42', messageText: 'عايزة الغي الطلب وفين فلوسي' });
  assert.equal(angry.deliver, false);
  assert.equal(angry.category, 'transaction');
  // An unknown channel name is not the dashboard tester.
  const odd = await handleWhatsAppMessage({ channel: 'fax' as any, fromPhone: '+201099990003', messageText: 'اهلا' });
  assert.equal(odd.deliver, false);
  // The dashboard tester (no channel) sees the seller as live; it sends nothing itself.
  const tester = await handleWhatsAppMessage({ messageText: 'اهلا' });
  assert.equal(tester.deliver, true);
});

test('missing stock: a sold-out product is left out and every product keeps its own price', () => {
  const p = (slug: string, priceEgp: number, available: boolean) => ({
    slug, name: slug, category: 'khimar', priceEgp, maxPriceEgp: priceEgp, options: [], colors: ['أسود'], soldOutColors: [], about: '', url: `https://s.example/products/${slug}`, images: [], available,
  });
  const catalog = { storeUrl: 'https://s.example', syncedAt: '', products: [p('a', 100, true), p('b', 200, false), p('c', 300, true)], shipping: { zones: [], otherGovernoratesEgp: 0, freeFromEgp: 0 }, payment: [] };
  const info = shopInfo(catalog as any) as { products: Array<{ name: string; price?: string }> };
  assert.deepEqual(info.products.map((x) => x.name), ['a', 'c']);
  assert.match(String(info.products[1].price), /300/);
  assert.doesNotMatch(String(info.products[1].price), /200/);
});

// --- Ads report ----------------------------------------------------------------------------------------------

test('ads report: Meta purchases apart from delivered orders, no break-even without every cost', () => {
  const metaCsv = fixtureFile('FIXTURE-meta-ads-export.csv');
  const ordersCsv = fixtureFile('FIXTURE-store-orders.csv');
  const r = ads.buildAdsReport(metaCsv, ordersCsv, amira.costs, new Date('2026-12-18T10:00:00Z'));
  assert.equal(r.meta.spendEgp, 1000);
  assert.equal(r.meta.metaPurchases, 14);
  assert.equal(r.roas.meta, 6.15, "Meta's own figure");
  assert.deepEqual([r.orders.total, r.orders.delivered, r.orders.cancelled, r.orders.returned, r.orders.open, r.orders.fromMeta, r.orders.fromMetaDelivered], [8, 5, 1, 1, 1, 7, 4]);
  assert.equal(r.attribution.gap, 7);
  // Delivered from Meta: 505 + 415 + 390 + 525 = 1835.
  assert.equal(r.roas.verifiedDelivered, 1.84);
  assert.equal(r.deliveredOrderCacEgp, 250);
  assert.equal(r.contribution.breakEvenRoas, null);
  assert.ok(r.contribution.missing.length > 0);
  assert.equal(r.evidence.sufficient, false);
  assert.equal(r.testPlan.hypothetical, true);
  assert.equal(r.testPlan.tests.length, 2);
  assert.ok(r.testPlan.tests.reduce((s, t) => s + t.budgetEgp, 0) + r.testPlan.reserveEgp <= 1000, 'never past the EGP 1,000 cap');
  assert.match(r.testPlan.noteAr, /مش بيشغّل ولا بيعدّل/);
});

test('ads report: contribution and break-even ROAS only with a positive margin before ads', () => {
  const r = ads.buildAdsReport(fixtureFile('FIXTURE-meta-ads-export.csv'), fixtureFile('FIXTURE-store-orders.csv'), fixture.costs);
  assert.deepEqual(r.contribution.missing, []);
  // Revenue 1835; cogs 40% of 1620 = 648; 5 shipped (4 delivered + 1 returned) x 60 = 300; COD 3 x 5 = 15; card 2% of 390 = 7.8; 1 return x 60.
  assert.equal(r.contribution.preAdMarginEgp, 804.2);
  assert.equal(r.contribution.egp, -195.8);
  assert.equal(r.contribution.breakEvenRoas, 2.28);
  const losing = ads.buildAdsReport(fixtureFile('FIXTURE-meta-ads-export.csv'), fixtureFile('FIXTURE-store-orders.csv'), { ...fixture.costs, cogsPctOfSubtotal: 100 });
  assert.equal(losing.contribution.breakEvenRoas, null);
  assert.match(losing.contribution.noteAr, /مش موجب/);
  assert.deepEqual(ads.parseCsv('a,b\n"x, y","say ""hi"""\n'), [{ a: 'x, y', b: 'say "hi"' }]);
});

// --- Daily report --------------------------------------------------------------------------------------------

const facts = (over: Partial<import('./dailyReport.js').ReportFacts> = {}): import('./dailyReport.js').ReportFacts => ({
  pendingApprovals: { posts: 2, mediaBuyer: 1 },
  scheduledNext24h: 3,
  verifiedLinks: [{ platform: 'facebook', url: 'https://www.facebook.com/100/posts/1', publishedAt: '2026-12-18T09:00:00Z' }],
  failures: [{ workflow: 'ORBIT 01', count: 1 }],
  handoffs: { waitingCustomers: 4, botHandoffs24h: 6, botDrafts24h: 9 },
  botModes: [{ channel: 'whatsapp', mode: 'draft' }],
  overdueApproved: [],
  lostAccess: [],
  ...over,
});
const cairo = (hhmm: string, day = '2026-12-18') => new Date(`${day}T${hhmm}:00+02:00`);

test('test-report delivery: exact subject, counts only, a receipt; no sender = said plainly, never "sent"', async () => {
  const store = new MemoryStore();
  const mailer = memoryMailer('owner@example.test');
  const { delivery, report: rep } = await report.sendTestReport(amira, { store, mailer, facts: async () => facts(), now: () => cairo('11:00') });
  assert.equal(delivery.status, 'sent');
  assert.equal(delivery.messageId, '<mock-1@zahzah.test>');
  assert.equal(mailer.outbox[0].subject, '[ZAHZAH] Daily report | 2026-12-18 (test)');
  assert.equal(rep.subject, '[ZAHZAH] Daily report | 2026-12-18');
  const body = mailer.outbox[0].text;
  // Posts are off (CONTENT_ENGINE, owner 2026-12-18): the report speaks of no post at all.
  for (const want of ['مستني موافقتك: 1 اقتراح إعلانات', 'ORBIT 01 (1)', '4 مستنيين رد منك', 'واتساب مسودة', 'الخطوة الجاية: فيه 4 عميلة']) assert.ok(body.includes(want), want);
  assert.doesNotMatch(body, /بوست|متجدول|نزل فعلاً/);
  assert.doesNotMatch(body, /\+?20\d{9,}|01\d{9}|@(?!zahzah)/, 'no phone or e-mail in the report');
  // The same minute: no second e-mail.
  await report.sendTestReport(amira, { store, mailer, facts: async () => facts(), now: () => cairo('11:00') });
  assert.equal(mailer.outbox.length, 1);
  // No sender configured.
  const none = smtpMailer({});
  assert.equal(none.configured, false);
  const r2 = await report.sendTestReport(amira, { store: new MemoryStore(), mailer: none, facts: async () => facts(), now: () => cairo('11:00') });
  assert.equal(r2.delivery.status, 'no_sender');
  assert.match(r2.delivery.reasonAr!, /مفيش مرسل إيميل متظبط/);
});

test('missed schedule: the daily report goes once from 19:30, late after a restart, failures retried 3 times at most', async () => {
  const store = new MemoryStore();
  const mailer = memoryMailer();
  const deps = (hhmm: string, day?: string) => ({ store, mailer, facts: async () => facts(), now: () => cairo(hhmm, day) });
  assert.equal(await report.dailyReportStep(amira, deps('19:29')), null);
  // The server was down at 19:30 and comes back at 21:10.
  const late = await report.dailyReportStep(amira, deps('21:10'));
  assert.equal(late?.status, 'sent');
  assert.equal(late?.late, true);
  assert.match(mailer.outbox[0].text, /اتبعت متأخر/);
  assert.equal(mailer.outbox[0].subject, '[ZAHZAH] Daily report | 2026-12-18');
  assert.equal(await report.dailyReportStep(amira, deps('21:15')), null, 'once a day');
  assert.equal(await report.dailyReportStep(amira, deps('23:59')), null);
  // A failing sender: 3 attempts, 15 minutes apart, then it stops.
  const store2 = new MemoryStore();
  const bad = memoryMailer('owner@example.test', true);
  const at = (hhmm: string) => ({ store: store2, mailer: bad, facts: async () => facts(), now: () => cairo(hhmm) });
  assert.equal((await report.dailyReportStep(amira, at('19:30')))?.status, 'failed');
  assert.equal(await report.dailyReportStep(amira, at('19:35')), null);
  assert.equal((await report.dailyReportStep(amira, at('19:46')))?.attempts, 2);
  assert.equal((await report.dailyReportStep(amira, at('20:02')))?.attempts, 3);
  assert.equal(await report.dailyReportStep(amira, at('20:30')), null);
  // The report switch off: nothing.
  const store3 = new MemoryStore();
  await setSwitch(store3, amira, 'report', true, 'owner');
  assert.equal(await report.dailyReportStep(amira, { store: store3, mailer, facts: async () => facts(), now: () => cairo('20:00') }), null);
});

test('incidents: overdue approved post, lost access and a stopped queue are each sent once', async () => {
  const store = new MemoryStore();
  const mailer = memoryMailer();
  const f = facts({ overdueApproved: [{ id: 'p1', title: 'بوست', platform: 'instagram', scheduledFor: '2026-12-18T08:00:00Z' }], lostAccess: [{ provider: 'tiktok', reasonAr: 'الربط انتهى' }] });
  const deps = { store, mailer, facts: async () => f, now: () => cairo('13:00') };
  const first = await report.incidentStep(amira, deps, '2026-12-18T09:00:00Z');
  assert.deepEqual(first.map((i) => i.type).sort(), ['approved_post_overdue', 'lost_access', 'stopped_queue']);
  assert.equal(mailer.outbox.length, 3);
  assert.equal((await report.incidentStep(amira, deps, '2026-12-18T09:00:00Z')).length, 0, 'deduplicated');
  assert.equal(mailer.outbox.length, 3);
  // A post only 1 hour late is not an incident yet.
  assert.equal(report.detectIncidents(facts({ overdueApproved: [{ id: 'p2', title: 'x', platform: 'facebook', scheduledFor: '2026-12-18T10:30:00Z' }] }), null, cairo('13:00')).length, 0);
});
