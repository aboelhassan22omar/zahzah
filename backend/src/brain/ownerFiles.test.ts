import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { config } from '../config/env.js';
import { faqFor, parseFaq, parsePlan, planDayFor } from './ownerFiles.js';

test('FAQ: 80 answers, unconfirmed facts become "the team will confirm", the closest ones are picked', () => {
  const entries = parseFaq(fs.readFileSync(path.join(config.brainDir, 'dar-al-amira.faq.md'), 'utf8'));
  assert.equal(entries.length, 80);
  assert.ok(entries.every((e) => !e.answer.includes('محتاج تأكيد')));
  const hits = faqFor('dar-al-amira', 'الخمار الفرنسي المدرج بيشف؟');
  assert.ok(hits.length > 0 && hits.length <= 4);
  assert.deepEqual(faqFor('dar-al-amira', ''), []);
  assert.deepEqual(faqFor('no-such-project', 'بيشف؟'), []);
});

test('plan: 7 days of two posts and a reel (14 posts + 7 reels), deterministic by date', () => {
  const plan = parsePlan(fs.readFileSync(path.join(config.brainDir, 'dar-al-amira.plan.json'), 'utf8'));
  assert.equal(plan.length, 7);
  assert.ok(plan.every((d) => d.posts.length === 2 && d.reel && d.reel.scenes.length >= 2));
  assert.ok(plan.every((d) => [...d.posts, d.reel!].every((i) => i.caption.includes('اطلبي من الموقع أو تواصلي معانا على واتساب') && !/اتصل|كلمينا/.test(i.caption))));
  // Payment is never mentioned (owner, 2026-12-12): the shop takes cash on delivery and online payment.
  assert.ok(plan.every((d) => [...d.posts, d.reel!].every((i) => !/الدفع|الاستلام|كاش/.test(JSON.stringify(i)))));
  // Prices as in the store (catalog.json is in piasters, like /v1/products).
  const catalog = JSON.parse(fs.readFileSync(new URL('../../assets/brands/dar-al-amira/catalog/catalog.json', import.meta.url), 'utf8')).products;
  const price = new Map(catalog.map((p: { slug: string; price: number }) => [p.slug, p.price / 100]));
  assert.ok(plan.every((d) => [...d.posts, d.reel!].every((i) => price.get(i.productSlug) === i.priceEgp)));
  assert.deepEqual(planDayFor('dar-al-amira', '2026-12-12'), planDayFor('dar-al-amira', '2026-12-12'));
  assert.notDeepEqual(planDayFor('dar-al-amira', '2026-12-12'), planDayFor('dar-al-amira', '2026-12-13'));
  // Seven days, then it starts again; day 1 is Monday 2026-12-14, so the Friday day lands on Fridays.
  assert.deepEqual(planDayFor('dar-al-amira', '2026-12-12'), planDayFor('dar-al-amira', '2026-12-19'));
  assert.deepEqual(planDayFor('dar-al-amira', '2026-12-14'), plan[0]);
  assert.deepEqual(planDayFor('dar-al-amira', '2026-12-18'), plan[4]);
  assert.deepEqual(planDayFor('dar-al-amira', '2027-01-01'), plan[4]);
  assert.match(plan[4].posts[0].headline, /جمعة/);
  assert.equal(planDayFor('pocket-pager', '2026-12-12'), undefined);
});

test('competitor research: 15 hooks, formats, ideas, things to avoid, 10 competitors with links', async () => {
  const { parseResearch } = await import('./ownerFiles.js');
  const r = parseResearch(fs.readFileSync(path.join(config.brainDir, 'dar-al-amira.competitors.md'), 'utf8'));
  assert.ok(r);
  assert.equal(r.hooks.length, 15);
  assert.ok(r.hooks.every((h) => h.text.length > 10 && !h.text.includes('**')));
  assert.ok(r.formats.length >= 4 && r.ideas.length >= 4 && r.avoid.length >= 3);
  assert.equal(r.competitors.length, 10);
  assert.ok(r.sources.every((s) => /^https?:\/\//.test(s.url)));
});
