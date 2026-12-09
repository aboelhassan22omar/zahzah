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
