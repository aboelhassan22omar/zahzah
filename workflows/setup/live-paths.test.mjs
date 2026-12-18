// Offline check of the live-mode code inside the workflow JSONs.
// Runs the real Code nodes against a fake Meta / TikTok / WhatsApp, so nothing is ever sent.
//   node workflows/setup/live-paths.test.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const load = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const files = ['01-daily-content-autopost.json', '02-social-and-ads-metrics-sync.json', '03-whatsapp-24-7-autoresponder.json', '04-comment-to-dm-and-weekly-digest.json', '05-media-buyer.json', '06-messenger-instagram-dm.json'];
const [content, metrics, whatsapp, digest, buyer, messenger] = files.map(load);
const LIVE = { DEMO_MODE: 'false', META_SYSTEM_USER_TOKEN: 'sys', WHATSAPP_ACCESS_TOKEN: 'wa', WHATSAPP_PHONE_NUMBER_ID: '555', SERVICES_BASE_URL: 'http://backend:4000', SERVICE_TOKEN: 'svc' };
const TIKTOK_CONNECTED = { accessToken: 'tt', source: 'stored', username: 'pocketpager.eg', expiresAt: null };
const TOKEN_PATH = '/api/integrations/tiktok/token';

// Runs one Code node. `answer(request)` plays the remote API: return a body, or { status, body }, or throw.
// The backend's TikTok token answer is played by `tiktok` and kept apart in `tokenCalls`.
async function run(workflow, nodeName, { input = [{}], nodes = {}, env = LIVE, answer = () => ({}), raw, tiktok = TIKTOK_CONNECTED } = {}) {
  const node = workflow.nodes.find((n) => n.name === nodeName);
  const wrap = (rows) => ({ all: () => rows.map((json) => ({ json })), first: () => ({ json: rows[0] }), last: () => ({ json: rows.at(-1) }), isExecuted: true });
  const calls = [], tokenCalls = [];
  const self = { helpers: {
    getBinaryDataBuffer: async () => Buffer.from(raw ?? ''),
    httpRequest: async (request) => {
      if (request.url.endsWith(TOKEN_PATH)) {
        tokenCalls.push(request);
        return tiktok?.status ? { statusCode: tiktok.status, body: tiktok.body } : { statusCode: 200, body: tiktok };
      }
      calls.push(request);
      const result = answer(request, calls.length);
      return result?.status ? { statusCode: result.status, body: result.body } : { statusCode: 200, body: result };
    },
  } };
  const body = new Function('$input', '$', '$env', '$runIndex', 'setTimeout', `return (async function () {${node.parameters.jsCode}\n}).call(this)`);
  const out = await body.call(self, wrap(input), (name) => wrap(nodes[name] ?? []), env, 0, (done) => done());
  return { out: out.map((i) => i.json), calls, tokenCalls };
}
const post = (over) => ({ id: 'p1', project_id: 'a', project_name: 'Pocket Pager', fb_page_id: '1234567', ig_account_id: '7654321', tiktok_handle: '@pocketpager.eg', platform: 'facebook', media_type: 'image', title: 'T', caption: 'نص', hashtags: ['#cafe'], asset_url: 'https://cdn.example.com/a.jpg', ...over });
const publish = (over, answer, env, tiktok) => run(content, 'Publish Post', { input: [post(over)], answer, env, tiktok });
const tests = {
  async 'Facebook photo uses the Page token and keeps the permalink'() {
    const { out, calls } = await publish({}, (r) => (r.url.endsWith('/photos') ? { id: '9', post_id: '1234567_9' } : r.qs.fields.includes('access_token') ? { access_token: 'page' } : { permalink_url: 'https://www.facebook.com/x' }));
    assert.equal(out[0].outcome, 'published'); assert.equal(out[0].external_post_id, '1234567_9'); assert.equal(out[0].platform_url, 'https://www.facebook.com/x');
    const sent = calls.find((c) => c.url.endsWith('/photos'));
    assert.equal(sent.body.url, 'https://cdn.example.com/a.jpg'); assert.equal(sent.headers.Authorization, 'Bearer page'); assert.match(sent.body.message, /#cafe/);
  },
  async 'Facebook video uses /videos with file_url'() {
    const { calls } = await publish({ media_type: 'short_video', asset_url: 'https://cdn.example.com/a.mp4' }, () => ({ id: '9', access_token: 'page' }));
    assert.equal(calls.find((c) => c.url.endsWith('/videos')).body.file_url, 'https://cdn.example.com/a.mp4');
  },
  async 'Instagram reel waits for FINISHED before publishing'() {
    let checks = 0;
    const { out, calls } = await publish({ platform: 'instagram', media_type: 'short_video', asset_url: 'https://cdn.example.com/a.mp4' }, (r) => {
      if (r.url.endsWith('/media')) return { id: 'c1' };
      if (r.url.endsWith('/c1')) return { status_code: ++checks < 3 ? 'IN_PROGRESS' : 'FINISHED' };
      if (r.url.endsWith('/media_publish')) return { id: 'm1' };
      return { permalink: 'https://www.instagram.com/reel/x/' };
    });
    assert.equal(checks, 3); assert.equal(out[0].external_post_id, 'm1'); assert.equal(calls.find((c) => c.url.endsWith('/media')).body.media_type, 'REELS');
  },
  async 'Instagram processing error publishes nothing'() {
    const { out, calls } = await publish({ platform: 'instagram' }, (r) => (r.url.endsWith('/media') ? { id: 'c1' } : { status_code: 'ERROR', status: 'bad file' }));
    assert.equal(out[0].outcome, 'failed'); assert.ok(!calls.some((c) => c.url.endsWith('/media_publish'))); assert.ok(!/already be online/.test(out[0].reason));
  },
  async 'TikTok pulls the video from its URL and stores the public id'() {
    const { out, calls } = await publish({ platform: 'tiktok', media_type: 'short_video', asset_url: 'https://cdn.example.com/a.mp4' }, (r) => {
      const ok = (data) => ({ data, error: { code: 'ok', message: '', log_id: '1' } });
      if (r.url.includes('creator_info')) return ok({ creator_username: 'pocketpager.eg', privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'] });
      if (r.url.includes('/init/')) return ok({ publish_id: 'v_1' });
      return ok({ status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ['777'] });
    });
    assert.equal(calls[1].body.source_info.source, 'PULL_FROM_URL'); assert.equal(out[0].external_post_id, '777');
    assert.ok(calls.every((c) => c.headers.Authorization === 'Bearer tt'));
  },
  async 'TikTok asks the backend for a fresh token, with the service token'() {
    const { tokenCalls } = await publish({ platform: 'tiktok' }, () => ({ data: { creator_username: 'pocketpager.eg', privacy_level_options: [] }, error: { code: 'ok', log_id: '1' } }));
    assert.equal(tokenCalls.length, 1); assert.equal(tokenCalls[0].url, `http://backend:4000${TOKEN_PATH}`); assert.equal(tokenCalls[0].headers['X-Service-Token'], 'svc');
  },
  async 'TikTok post is held with the reason when the connection ended'() {
    const reason = 'The TikTok connection has ended. Connect TikTok again from the project settings.';
    const ended = await publish({ platform: 'tiktok', media_type: 'short_video', asset_url: 'https://cdn.example.com/a.mp4' }, () => ({}), LIVE, { accessToken: null, source: 'stored', reason });
    assert.equal(ended.out[0].outcome, 'held'); assert.equal(ended.out[0].reason, reason); assert.equal(ended.calls.length, 0);
    const down = await publish({ platform: 'tiktok' }, () => ({}), LIVE, { status: 503, body: {} });
    assert.equal(down.out[0].outcome, 'failed'); assert.match(down.out[0].reason, /TikTok token failed \(HTTP 503\)/); assert.ok(!/already be online/.test(down.out[0].reason));
  },
  async 'Metrics: an ended TikTok connection is reported, the other accounts still sync'() {
    const { out, calls } = await run(metrics, 'Read Social Accounts', {
      tiktok: { accessToken: null, source: 'stored', reason: 'connect again' },
      input: [{ projects: [{ id: 'a', slug: 'a', name: 'A', fb_page_id: '1111111', tiktok_handle: '@a', snapshots: [], posts: [] }], campaigns: [] }],
      answer: (r) => (r.url.endsWith('/insights') ? { data: [] } : { access_token: 'page', followers_count: 5 }) });
    assert.match(out[0].warnings.join(), /TikTok: connect again/); assert.ok(!calls.some((c) => c.url.includes('tiktokapis'))); assert.equal(out[0].connected, 1);
  },
  async 'TikTok account of another project is refused'() {
    const { out } = await publish({ platform: 'tiktok' }, () => ({ data: { creator_username: 'someone', privacy_level_options: [] }, error: { code: 'ok', log_id: '1' } }));
    assert.equal(out[0].outcome, 'held');
  },
  async 'Media without a public https address is held, with no API call'() {
    for (const asset_url of ['/media/a.jpg', null, 'http://x/a.jpg', 'https://x/a.svg']) {
      const { out, calls } = await publish({ asset_url });
      assert.equal(out[0].outcome, 'held'); assert.equal(calls.length, 0);
    }
  },
  async 'Names and links from the dashboard are matched to the accounts the token manages'() {
    const accounts = { data: [{ id: '1', username: 'other', access_token: 'no' }, { id: '22222', username: 'PocketPager.eg', access_token: 'page', instagram_business_account: { id: '33333', username: 'pocketpager.eg' } }] };
    const answer = (r) => (r.url.endsWith('/me/accounts') ? accounts : r.url.endsWith('/33333/media') ? { id: 'c1' } : r.url.endsWith('/c1') ? { status_code: 'FINISHED' } : { id: 'x1' });
    const fb = await publish({ fb_page_id: 'https://www.facebook.com/pocketpager.eg/' }, answer);
    assert.ok(fb.calls.some((c) => c.url.endsWith('/22222/photos') && c.headers.Authorization === 'Bearer page'));
    const ig = await publish({ platform: 'instagram', ig_account_id: '@pocketpager.eg' }, answer);
    assert.ok(ig.calls.some((c) => c.url.endsWith('/33333/media_publish')));
    assert.equal((await publish({ fb_page_id: '@nobody' }, answer)).out[0].outcome, 'held');
  },
  async 'A lost answer warns that the post may be online'() {
    const { out } = await publish({}, (r) => { if (r.url.endsWith('/photos')) throw new Error('timeout'); return { access_token: 'page' }; });
    assert.equal(out[0].outcome, 'failed'); assert.match(out[0].reason, /already be online/);
  },
  async 'Metrics go to the project that owns the account, campaigns by external id'() {
    const project = (id, page) => ({ id, slug: id, name: id, fb_page_id: page, ig_account_id: 'placeholder', tiktok_handle: null, snapshots: [], posts: [] });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
    const end = new Date(Date.parse(`${day}T08:00:00Z`) + 86400000).toISOString();
    const { out } = await run(metrics, 'Read Social Accounts', {
      env: { ...LIVE, META_AD_ACCOUNT_ID: 'act_1000000' },
      tiktok: { accessToken: null, source: 'none', reason: 'no TikTok account is connected' },
      input: [{ projects: [project('one', '1111111'), project('two', '2222222')], campaigns: [{ id: 'c', project_id: 'two', external_campaign_id: '42' }] }],
      answer: (r) => {
        if (r.url.includes('act_')) return { data: [{ campaign_id: '42', account_currency: 'EGP', spend: '10.5', clicks: '3', publisher_platform: 'facebook', date_start: day, actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '2' }] }, { campaign_id: '43', spend: '1' }] };
        if (r.url.endsWith('/insights')) return { data: [{ name: 'page_media_view', values: [{ value: r.url.includes('2222222') ? 200 : 100, end_time: end }] }] };
        return { access_token: 'page', followers_count: 50 };
      } });
    const today = (id) => out[0].snapshots.find((s) => s.project_id === id && s.snapshot_date === day);
    assert.equal(today('one').views, 100); assert.equal(today('two').views, 200); assert.equal(today('one').spend_egp, 0); assert.equal(today('two').spend_egp, 10.5);
    assert.equal(today('two').whatsapp_clicks, 2); assert.equal(out[0].campaigns.length, 1); assert.match(out[0].warnings.join(), /1 campaign/);
  },
  async 'WhatsApp: reply, then the owner alert through the backend (free text, no template)'() {
    const draft = { project_id: 'a', project_name: 'PP', from: '201111', phone_number_id: '555', text: '3', reply_text: 'تمام', deliver: true, needs_human: true, escalation_phone: '+20 100', deal_alert_phone: '+20200', problem: null };
    const env = { ...LIVE, WHATSAPP_ALERT_TEMPLATE: 'paid_template' };
    const { out, calls } = await run(whatsapp, 'Send Reply And Alert', { env, nodes: { 'Draft Reply': [draft] }, answer: (r) => (r.url.endsWith('/api/owner-alerts') ? { sent: true, pending: false } : { messages: [{ id: 'w' }] }) });
    assert.equal(calls.length, 2); assert.ok(calls[0].url.endsWith('/555/messages')); assert.equal(calls[0].body.to, '201111');
    assert.equal(calls[1].url, 'http://backend:4000/api/owner-alerts'); assert.equal(calls[1].headers['X-Service-Token'], 'svc');
    assert.deepEqual([calls[1].body.phone, calls[1].body.kind, calls[1].body.projectId], ['20100', 'needs_human', 'a']); assert.match(calls[1].body.text, /^زهزه: /);
    assert.ok(!calls.some((c) => c.body?.type === 'template'), 'never a paid template'); assert.equal(out[0].alert_sent, true);
    const again = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': [{ ...draft, recently_flagged_human: true }] }, answer: () => ({}) });
    assert.equal(again.calls.length, 1);
    // The owner did not write in 24 hours: the backend keeps the alert, and that is not a problem.
    const kept = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': [draft] }, answer: (r) => (r.url.endsWith('/api/owner-alerts') ? { sent: false, pending: true } : { messages: [{ id: 'w' }] }) });
    assert.deepEqual([kept.out[0].alert_sent, kept.out[0].alert_pending, kept.out[0].problem], [false, true, null]);
  },
  async 'WhatsApp: the owner writing from his alert number gets his waiting alerts, never the sales flow'() {
    const ctx = { project_id: 'a', slug: 'dar-al-amira', project_name: 'DA', from: '201012345678', message_type: 'text', text: 'صباح الخير', phone_number_id: '', is_owner: true };
    const draft = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [ctx] }, input: [{ lead_id: null }], answer: () => ({ replyText: 'أهلاً 👋 فاتك تنبيهين', isOwner: true, ownerAlertsDelivered: 2, needsHuman: false }) });
    assert.equal(draft.calls[0].body.channel, 'whatsapp'); assert.equal(draft.calls[0].body.fromPhone, '+201012345678');
    assert.deepEqual([draft.out[0].is_owner, draft.out[0].owner_alerts_delivered, draft.out[0].needs_human], [true, 2, false]);
    // A sticker from the owner still reaches the backend.
    const sticker = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, text: '', message_type: 'sticker' }] }, input: [{ lead_id: null }], answer: () => ({ replyText: 'أهلاً', isOwner: true }) });
    assert.equal(sticker.calls[0].body.messageText, '[sticker]');
    const sent = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': [{ ...draft.out[0], reply_text: 'أهلاً', needs_human: true }] }, answer: () => ({ messages: [{ id: 'w' }] }) });
    assert.equal(sent.calls.length, 1); assert.equal(sent.calls[0].body.to, '201012345678'); assert.equal(sent.out[0].alert_kind, null);
    const find = whatsapp.nodes.find((n) => n.name === 'Find Project');
    assert.match(find.parameters.query, /AS is_owner/); assert.match(find.parameters.options.queryReplacement, /OWNER_PHONE/);
    assert.ok(!/LIMIT 1\n\) p ON TRUE;,/.test(find.parameters.query), 'the project query is one statement');
    const saveIn = whatsapp.nodes.find((n) => n.name === 'Save Incoming Message');
    assert.match(saveIn.parameters.query, /NOT \$6::boolean/); assert.match(saveIn.parameters.options.queryReplacement, /is_owner/);
  },
  async 'Friday report: through the backend, kept for the owner when he did not write in 24 hours'() {
    const report = { project_id: 'a', slug: 'pp', project_name: 'PP', phone: '201012345678', report_id: '7b0c6d1e-1111-4222-8333-944455556666', can_send: true, text: '📊 تقرير', voice_script: 'x' };
    const sent = await run(digest, 'Send Digest Text', { input: [report], answer: () => ({ sent: true, pending: false }) });
    assert.equal(sent.calls[0].url, 'http://backend:4000/api/owner-alerts'); assert.deepEqual([sent.calls[0].body.kind, sent.calls[0].body.refId], ['weekly_digest', report.report_id]);
    assert.equal(sent.out[0].text_sent, true);
    const kept = await run(digest, 'Send Digest Text', { input: [report], answer: () => ({ sent: false, pending: true, windowOpen: false }) });
    assert.deepEqual([kept.out[0].text_sent, kept.out[0].text_pending, kept.out[0].error], [false, true, null]);
    assert.ok(!JSON.stringify(digest).includes('WHATSAPP_ALERT_TEMPLATE'), 'no paid template in the workflow');
  },
  async 'WhatsApp: product photos from the library follow the text'() {
    const photos = [{ url: 'https://zahzah.aurexis.cc/media/lib-1.jpg', caption: 'خمار شيفون' }, { url: 'https://zahzah.aurexis.cc/media/lib-2.jpg', caption: '' }];
    const draft = { project_id: 'a', project_name: 'DA', from: '201111', phone_number_id: '555', text: 'صور على الطبيعة', reply_text: 'اتفضلي', deliver: true, photos, problem: null };
    const { out, calls } = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': [draft] }, answer: () => ({ messages: [{ id: 'w' }] }) });
    assert.deepEqual(calls.map((c) => c.body.type), ['text', 'image', 'image']);
    assert.equal(calls[1].body.image.link, photos[0].url); assert.equal(calls[1].body.image.caption, 'خمار شيفون'); assert.equal('caption' in calls[2].body.image, false);
    assert.equal(out[0].photos_sent, 2);
  },
  async 'WhatsApp: wrong signature and delivery receipts are dropped'() {
    const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: '555' }, contacts: [{ profile: { name: 'كريم' } }], messages: [{ id: 'm', from: '201', type: 'text', text: { body: 'اهلا' } }] } }] }] };
    const raw = JSON.stringify(body), env = { ...LIVE, META_APP_SECRET: 'secret' };
    const sign = (text) => `sha256=${createHmac('sha256', 'secret').update(text).digest('hex')}`;
    const read = (signature, payload = body, text = raw) => run(whatsapp, 'Read Messages', { env, raw: text, input: [{ headers: { 'x-hub-signature-256': signature }, body: payload }] });
    assert.equal((await read(sign(raw))).out.length, 1);
    assert.equal((await read(sign('other'))).out.length, 0); assert.equal((await read(undefined)).out.length, 0);
    const long = JSON.stringify({ x: 'ط'.repeat(5000) });
    assert.equal((await read(sign(long), { entry: [{ changes: [{ value: { statuses: [{ id: 'm', status: 'read' }] } }] }] }, long)).out.length, 0);
    assert.equal((await run(whatsapp, 'Read Messages', { env: LIVE, input: [{ headers: {}, body: { from: '1', text: 'x' } }] })).out.length, 0, 'short test form is demo only');
  },
  async 'WhatsApp: a 01… owner phone, the store order in the alert, a polite answer to photos and voice notes'() {
    const draft = { project_id: 'a', project_name: 'DA', name_ar: 'دار الأميرة', from: '201111', phone_number_id: '555', text: 'تمام أكدي', reply_text: 'تمام', deliver: true, deal_ready: true, reply_summary: '2 × الطقم الماليزي (كحلي)', deal_alert_phone: '٠١٠١٢٣٤٥٦٧٨', problem: null };
    const { out, calls } = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': [draft] }, answer: (r) => (r.url.endsWith('/api/owner-alerts') ? { sent: true } : { messages: [{ id: 'w' }] }) });
    assert.deepEqual([calls[0].body.to, calls[1].body.phone, calls[1].body.kind], ['201111', '201012345678', 'deal_ready']); assert.equal(out[0].alert_sent, true);
    assert.match(calls[1].body.text, /^زهزه: /); assert.match(calls[1].body.text, /الطقم الماليزي/); assert.ok(!/ORBIT/.test(calls[1].body.text));
    const ctx = (message_type) => ({ project_id: 'a', slug: 'dar-al-amira', project_name: 'DA', store_url: 'https://al-amira.aurexis.cc', from: '201111', message_type, text: '', phone_number_id: '', reply_mode: 'live' });
    const photo = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [ctx('image')] }, input: [{ lead_id: 'l' }] });
    assert.equal(photo.out[0].needs_human, false); assert.match(photo.out[0].reply_text, /اكتبيلي/); assert.equal(photo.calls.length, 0);
    const voice = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [ctx('audio')] }, input: [{ lead_id: 'l' }] });
    assert.equal(voice.out[0].needs_human, true); assert.match(voice.out[0].reply_text, /الفويس/);
    const text = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx('text'), text: 'بكام الخمار؟' }] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'ok' }) });
    assert.equal(text.calls[0].body.storeUrl, 'https://al-amira.aurexis.cc');
  },
  async 'Messenger and Instagram: signed messages only, echoes dropped, one item per customer message'() {
    const body = { object: 'page', entry: [{ id: '100200', messaging: [
      { sender: { id: '42' }, recipient: { id: '100200' }, timestamp: 1, message: { mid: 'm1', text: 'بكام الطقم؟' } },
      { sender: { id: '100200' }, recipient: { id: '42' }, timestamp: 2, message: { mid: 'm2', text: 'رد', is_echo: true } },
      { sender: { id: '42' }, recipient: { id: '100200' }, timestamp: 3, read: { watermark: 1 } },
      { sender: { id: '43' }, recipient: { id: '100200' }, timestamp: 4, message: { mid: 'm3', attachments: [{ type: 'audio', payload: {} }] } },
    ] }] };
    const raw = JSON.stringify(body), env = { ...LIVE, META_APP_SECRET: 'secret' };
    const sign = (text) => `sha256=${createHmac('sha256', 'secret').update(text).digest('hex')}`;
    const read = (signature, payload = body, text = raw) => run(messenger, 'Read Messages', { env, raw: text, input: [{ headers: { 'x-hub-signature-256': signature }, body: payload }] });
    const { out } = await read(sign(raw));
    assert.deepEqual(out.map((m) => [m.channel, m.account_id, m.from, m.message_type, m.text]), [['messenger', '100200', '42', 'text', 'بكام الطقم؟'], ['messenger', '100200', '43', 'audio', '']]);
    assert.equal((await read(sign('other'))).out.length, 0);
    const ig = { object: 'instagram', entry: [{ id: '7654321', messaging: [{ sender: { id: '99' }, recipient: { id: '7654321' }, timestamp: 1, message: { mid: 'i1', text: 'السلام عليكم' } }] }] };
    assert.deepEqual((await read(sign(JSON.stringify(ig)), ig, JSON.stringify(ig))).out.map((m) => [m.channel, m.account_id, m.from]), [['instagram', '7654321', '99']]);
  },
  async 'Messenger and Instagram: the same seller answers, through the Page, and the owner is alerted on WhatsApp'() {
    const ctx = { project_id: 'a', slug: 'dar-al-amira', project_name: 'DA', channel: 'messenger', account_id: '100200', from: '42', message_type: 'text', text: 'عايزة الطقم المثلث', store_url: 'https://al-amira.aurexis.cc' };
    const draft = await run(messenger, 'Draft Reply', { nodes: { 'Find Project': [ctx] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'تمام 🌸', dealReady: false }) });
    assert.equal(draft.calls[0].url, 'http://backend:4000/api/whatsapp/reply'); assert.equal(draft.calls[0].body.fromPhone, 'messenger:42'); assert.equal(draft.calls[0].body.channel, 'messenger');
    assert.ok(!draft.calls.some((c) => c.url.includes('graph.facebook.com')));
    for (const [channel, page] of [['messenger', '100200'], ['instagram', '900900']]) {
      const row = { ...ctx, channel, account_id: channel === 'instagram' ? '7654321' : '100200', reply_text: 'تمام 🌸', deliver: true, needs_human: true, human_reason: 'سألت على طلب', escalation_phone: '01012345678', photos: [{ url: 'https://al-amira.aurexis.cc/products/x/1.webp' }], problem: null };
      const { out, calls } = await run(messenger, 'Send Reply And Alert', { nodes: { 'Draft Reply': [row] }, answer: (r) => (r.url.endsWith('/me/accounts')
        ? { data: [{ id: '900900', access_token: 'page', instagram_business_account: { id: '7654321' } }] } : r.url.endsWith('/api/owner-alerts') ? { sent: true } : r.method === 'GET' ? { access_token: 'page' } : { message_id: 'x' }) });
      const dms = calls.filter((c) => c.url.endsWith(`/${page}/messages`));
      assert.deepEqual(dms.map((c) => [c.headers.Authorization, c.body.recipient.id]), [['Bearer page', '42'], ['Bearer page', '42']]);
      assert.equal(dms[0].body.message.text, 'تمام 🌸'); assert.equal(dms[1].body.message.attachment.payload.url, row.photos[0].url);
      const alert = calls.at(-1);
      assert.equal(alert.url, 'http://backend:4000/api/owner-alerts'); assert.equal(alert.body.phone, '201012345678'); assert.match(alert.body.text, /^زهزه: /);
      assert.equal(out[0].sent, true); assert.equal(out[0].alert_sent, true); assert.equal(out[0].problem, null);
    }
  },
  async 'Bot switch: draft and off send nothing to the customer, the owner is still alerted'() {
    const find = whatsapp.nodes.find((n) => n.name === 'Find Project').parameters.query;
    assert.match(find, /FROM bot_reply_modes WHERE project_id = p\.id AND channel = 'whatsapp'\), 'draft'\) AS reply_mode/);
    assert.match(messenger.nodes.find((n) => n.name === 'Find Project').parameters.query, /channel = m\.channel\), 'draft'\) AS reply_mode/);
    const ctx = { project_id: 'a', slug: 'dar-al-amira', project_name: 'DA', from: '201111', message_id: 'wamid.1', message_type: 'text', text: 'بكام الخمار؟', phone_number_id: '555', escalation_phone: '01012345678' };
    // No switch row: draft. The backend prepares the reply, the workflow keeps it, no read receipt or typing.
    const draft = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, reply_mode: 'draft' }] }, input: [{ lead_id: 'l' }],
      answer: () => ({ replyText: 'الخمار ب 350', deliver: false, replyMode: 'draft', needsHuman: true, humanReason: 'وضع المسودة' }) });
    assert.equal(draft.calls.length, 1, 'only the backend, no typing indicator'); assert.equal(draft.calls[0].body.messageId, 'wamid.1');
    assert.deepEqual([draft.out[0].deliver, draft.out[0].needs_human, draft.out[0].delay], [false, true, 0]);
    const sent = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': draft.out }, answer: (r) => (r.url.endsWith('/api/owner-alerts') ? { sent: true } : { messages: [{ id: 'w' }] }) });
    assert.ok(!sent.calls.some((c) => c.url.includes('graph.facebook.com')), 'nothing to the customer');
    assert.equal(sent.calls.length, 1); assert.equal(sent.calls[0].body.kind, 'needs_human');
    assert.deepEqual([sent.out[0].sent, sent.out[0].drafted], [false, true]);
    // The backend is down while in draft: no holding message goes out either.
    const down = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, reply_mode: 'draft' }] }, input: [{ lead_id: 'l' }], answer: () => ({ status: 500, body: { error: 'x' } }) });
    assert.equal(down.out[0].deliver, false);
    const downSend = await run(whatsapp, 'Send Reply And Alert', { nodes: { 'Draft Reply': down.out }, answer: () => ({ sent: true }) });
    assert.ok(!downSend.calls.some((c) => c.url.includes('graph.facebook.com')));
    // A photo while in draft: no polite auto-answer either.
    const photo = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, text: '', message_type: 'image', reply_mode: 'draft' }] }, input: [{ lead_id: 'l' }] });
    assert.deepEqual([photo.out[0].deliver, photo.out[0].needs_human], [false, true]);
    // Off: the backend is not even asked.
    const off = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, reply_mode: 'off' }] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'x' }) });
    assert.equal(off.calls.length, 0); assert.deepEqual([off.out[0].deliver, off.out[0].needs_human], [false, true]);
    // Live: sent, and only when the backend agrees.
    const live = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, reply_mode: 'live' }] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'الخمار ب 350', deliver: true }) });
    assert.equal(live.out[0].deliver, true);
    const old = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, reply_mode: 'live' }] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'x' }) });
    assert.equal(old.out[0].deliver, false, 'a backend without the switch never sends');
    // The owner's own number keeps getting his alerts in every mode.
    const owner = await run(whatsapp, 'Draft Reply', { nodes: { 'Find Project': [{ ...ctx, is_owner: true, reply_mode: 'off' }] }, input: [{ lead_id: null }], answer: () => ({ replyText: 'تنبيهاتك', isOwner: true }) });
    assert.equal(owner.out[0].deliver, true);
    // Messenger / Instagram in draft: nothing through the Page.
    const mctx = { project_id: 'a', slug: 'dar-al-amira', project_name: 'DA', channel: 'instagram', account_id: '7654321', from: '42', message_id: 'i1', message_type: 'text', text: 'بكام؟', reply_mode: 'draft' };
    const md = await run(messenger, 'Draft Reply', { nodes: { 'Find Project': [mctx] }, input: [{ lead_id: 'l' }], answer: () => ({ replyText: 'ب 350', deliver: false }) });
    assert.equal(md.calls[0].body.messageId, 'i1'); assert.equal(md.out[0].deliver, false);
    const ms = await run(messenger, 'Send Reply And Alert', { nodes: { 'Draft Reply': md.out }, answer: () => ({ sent: true }) });
    assert.ok(!ms.calls.some((c) => c.url.includes('graph.facebook.com'))); assert.equal(ms.out[0].drafted, true);
  },
  async 'Comments: own comments are ignored, right endpoints per platform, price always public'() {
    const read = (object, field, value) => run(digest, 'Read Comments', { input: [{ headers: {}, body: { object, entry: [{ id: '100200', changes: [{ field, value }] }] } }] });
    const fb = { item: 'comment', verb: 'add', comment_id: 'c1', message: 'بكام؟', from: { id: '5', name: 'Ali' } };
    assert.equal((await read('page', 'feed', fb)).out.length, 1);
    assert.equal((await read('page', 'feed', { ...fb, from: { id: '100200' } })).out.length, 0);
    assert.equal((await read('page', 'feed', { ...fb, verb: 'edited' })).out.length, 0);
    assert.equal((await read('instagram', 'comments', { id: 'i1', text: 'بكام', from: { id: '100200' } })).out.length, 0);
    // Instagram private replies go out from the linked Facebook Page (900900), with its token.
    for (const [platform, edge, sender] of [['facebook', 'c1/comments', '100200'], ['instagram', 'c1/replies', '900900']]) {
      const { out, calls } = await run(digest, 'Answer Comments', {
        input: [{ project_id: 'a', project_name: 'PP', slug: 'pp', platform, account_id: '100200', comment_id: 'c1', comment_text: 'بكام', public_price_summary: 'الباقة 1,200 ج.م' }],
        answer: (r) => (r.url.includes('comment-reply') ? { isPriceOrInfoInquiry: true, publicCommentReply: 'بعتنالك على الخاص', dmFollowUp: 'أهلاً' }
          : r.url.endsWith('/me/accounts') ? { data: [{ id: '777', access_token: 'other' }, { id: '900900', access_token: 'page', instagram_business_account: { id: '100200' } }] }
          : { id: 'x', access_token: 'page' }) });
      assert.equal(out[0].outcome, 'answered'); assert.match(out[0].public_reply, /1,200/); assert.equal(out[0].problem, null);
      assert.ok(calls.some((c) => c.url.endsWith(edge))); assert.deepEqual(calls.at(-1).body.recipient, { comment_id: 'c1' }); assert.ok(calls.at(-1).url.endsWith(`/${sender}/messages`));
      assert.equal(calls.at(-1).headers.Authorization, 'Bearer page');
    }
    // A store without a written price: the backend's reply (with the store prices) goes out as it is.
    const store = await run(digest, 'Answer Comments', {
      input: [{ project_id: 'a', project_name: 'DA', slug: 'dar-al-amira', platform: 'facebook', account_id: '100200', comment_id: 'c2', comment_text: 'بكام', public_price_summary: null, store_url: 'https://al-amira.aurexis.cc' }],
      answer: (r) => (r.url.includes('comment-reply') ? { isPriceOrInfoInquiry: true, includesPublicPrice: true, publicCommentReply: 'الأسعار من 270 لـ550 جنيه', dmFollowUp: 'أهلاً' } : { id: 'x', access_token: 'page' }) });
    assert.equal(store.out[0].outcome, 'answered'); assert.equal(store.out[0].public_reply, 'الأسعار من 270 لـ550 جنيه');
    assert.equal(store.calls[0].body.storeUrl, 'https://al-amira.aurexis.cc');
  },
  async 'Media buyer: demo mode sends nothing to Meta'() {
    const { out, calls } = await run(buyer, 'Plan And Apply', { answer: (r) => (r.url.endsWith('/run') ? { createdActionIds: ['x'] } : { demoMode: true, actions: [{ id: 'a1', kind: 'pause', external_campaign_id: '1234567', platform: 'facebook' }] }) });
    assert.ok(!calls.some((c) => c.url.includes('graph.facebook.com'))); assert.deepEqual([out[0].created, out[0].applied, out[0].demo], [1, 0, true]);
    assert.equal(calls[0].headers['X-Service-Token'], 'svc');
  },
  async 'Media buyer: campaign budget in piasters, stop, and the result goes back'() {
    const queue = { demoMode: false, actions: [
      { id: 'a1', kind: 'scale_up', proposed_daily_egp: 420, external_campaign_id: '1234567', platform: 'facebook', title: 'up' },
      { id: 'a2', kind: 'pause', proposed_daily_egp: 0, external_campaign_id: '7654321', platform: 'instagram', title: 'stop' },
    ] };
    const { out, calls } = await run(buyer, 'Plan And Apply', { answer: (r) => (r.url.endsWith('/run') ? { createdActionIds: [] } : r.url.endsWith('/queue') ? queue : r.method === 'GET' ? { daily_budget: '35000' } : { success: true }) });
    const posts = calls.filter((c) => c.method === 'POST' && c.url.includes('graph.facebook.com'));
    assert.deepEqual(posts.map((c) => [c.url.split('/').pop(), c.body]), [['1234567', { daily_budget: 42000 }], ['7654321', { status: 'PAUSED' }]]);
    const results = calls.filter((c) => c.url.endsWith('/result'));
    assert.deepEqual(results.map((c) => [c.url.split('/').at(-2), c.body.ok]), [['a1', true], ['a2', true]]); assert.equal(out[0].applied, 2);
  },
  async 'Media buyer: budget on the ad sets is shared in the same proportions'() {
    const queue = { demoMode: false, actions: [{ id: 'a1', kind: 'scale_down', proposed_daily_egp: 300, external_campaign_id: '1234567', platform: 'facebook', title: 'down' }] };
    const { calls } = await run(buyer, 'Plan And Apply', { answer: (r) => {
      if (r.url.endsWith('/run')) return {};
      if (r.url.endsWith('/queue')) return queue;
      if (r.url.endsWith('/adsets')) return { data: [{ id: '11', daily_budget: '30000', effective_status: 'ACTIVE' }, { id: '22', daily_budget: '10000', effective_status: 'ACTIVE' }, { id: '33', daily_budget: '9000', effective_status: 'PAUSED' }] };
      return r.method === 'GET' ? {} : { success: true };
    } });
    const sets = calls.filter((c) => c.method === 'POST' && c.url.includes('graph.facebook.com')).map((c) => [c.url.split('/').pop(), c.body.daily_budget]);
    assert.deepEqual(sets, [['11', 22500], ['22', 7500]]);
  },
  async 'Media buyer: TikTok, a missing campaign id and a Meta refusal are reported as failed'() {
    const queue = { demoMode: false, actions: [
      { id: 't', kind: 'pause', external_campaign_id: 'tt_1', platform: 'tiktok', title: 'tt' },
      { id: 'n', kind: 'pause', external_campaign_id: null, platform: 'facebook', title: 'none' },
      { id: 'm', kind: 'pause', external_campaign_id: '1234567', platform: 'facebook', title: 'refused' },
    ] };
    const { out, calls } = await run(buyer, 'Plan And Apply', { answer: (r) => (r.url.endsWith('/run') ? {} : r.url.endsWith('/queue') ? queue : r.url.endsWith('/result') ? { ok: true } : { status: 400, body: { error: { message: 'Permissions error' } } }) });
    const results = Object.fromEntries(calls.filter((c) => c.url.endsWith('/result')).map((c) => [c.url.split('/').at(-2), c.body]));
    assert.match(results.t.error, /TikTok/); assert.match(results.n.error, /campaign id/); assert.equal(results.m.error, 'Permissions error');
    assert.equal(out[0].failed.length, 3);
  },
};

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  try { await test(); console.log(`ok    ${name}`); } catch (error) { failed++; console.log(`FAIL  ${name}\n      ${error.message}`); }
}
process.exit(failed ? 1 : 0);
