// The Docker build context is ./backend, so files owned by sibling folders are committed here as copies:
//   ../database/*.sql               -> backend/sql/
//   ../frontend/src/types/domain.ts -> backend/src/repo/domain.ts
//   ../frontend/src/views/growth/seasons.ts -> backend/src/repo/seasons.ts (the calendar the owner sees)
//   ../frontend/src/views/ads/mediaBuyer.ts -> backend/src/repo/mediaBuyer.engine.ts (the media buyer's rules)
//   ../frontend/src/data/arabicDemo.ts + demoArabic.json -> backend/src/repo/ (Arabic for the demo rows)
// Runs before dev / build / test:api. Inside the image the sources do not exist and the copies are used.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

const copies = [
  ['database/schema.sql', 'backend/sql/schema.sql'],
  ['database/seed.sql', 'backend/sql/seed.sql'],
  ['frontend/src/types/domain.ts', 'backend/src/repo/domain.ts'],
  ['frontend/src/views/growth/seasons.ts', 'backend/src/repo/seasons.ts', ["'../../data/dates'", "'./time.js'"]],
  ['frontend/src/views/ads/mediaBuyer.ts', 'backend/src/repo/mediaBuyer.engine.ts', ["'../../types/domain'", "'./domain.js'"]],
  ['frontend/src/data/demoArabic.json', 'backend/src/repo/demoArabic.json'],
  ['frontend/src/views/whatsapp/salesBot.ts', 'backend/src/claude/salesBot.engine.ts'],
  ['frontend/src/data/arabicDemo.ts', 'backend/src/repo/arabicDemo.ts', ["'../types/domain'", "'./domain.js'"], ["'./demoArabic.json'", "'./demoArabic.json' with { type: 'json' }"]],
];

for (const [from, to, ...rewrites] of copies) {
  const source = path.join(root, from);
  const target = path.join(root, to);
  if (!fs.existsSync(source)) continue;
  let content = fs.readFileSync(source);
  if (rewrites.length) {
    let text = content.toString('utf8');
    for (const [find, replace] of rewrites) text = text.replace(find, replace);
    content = Buffer.from(text);
  }
  // Only touch changed files: `tsx watch` would otherwise restart in a loop.
  if (!fs.existsSync(target) || !fs.readFileSync(target).equals(content)) fs.writeFileSync(target, content);
}
