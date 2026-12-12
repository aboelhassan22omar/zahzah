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

test('plan: 30 days of two posts and a reel, the same day of the plan for the same date', () => {
  const plan = parsePlan(fs.readFileSync(path.join(config.brainDir, 'dar-al-amira.plan.json'), 'utf8'));
  assert.equal(plan.length, 30);
  assert.ok(plan.every((d) => d.posts.length === 2 && d.reel && d.reel.scenes.length >= 2));
  assert.ok(plan.every((d) => [...d.posts, d.reel!].every((i) => i.caption.includes('واتساب') && !/اتصل|كلمينا/.test(i.caption))));
  assert.deepEqual(planDayFor('dar-al-amira', '2026-12-12'), planDayFor('dar-al-amira', '2026-12-12'));
  assert.notDeepEqual(planDayFor('dar-al-amira', '2026-12-12'), planDayFor('dar-al-amira', '2026-12-13'));
  assert.equal(planDayFor('pocket-pager', '2026-12-12'), undefined);
});
