# زهزه design system ("Black / Red / Silver", 2026-12-08)

Owner brief: black and red, 60-30-10 (the 10 chosen as silver/white), strong, close to Apple. Biggest complaint about the earlier looks: "didn't know where to start". Rejected and never to come back: liquid glass, navy ORBIT, palm green + mango, violet "Bloom". Reference implementation: `views/OverviewView.tsx` (the red Now card), `app/Shell.tsx`, `views/ads/MediaBuyerPanel.tsx`.

## The test for every screen
Someone who never did marketing opens it on a phone and knows within 3 seconds **what it says and what to press**. If a thing is not needed for that, it goes behind a button, or away.

1. **One job per screen, one primary (red) button visible.** Home opens on ONE red card: the single next thing, with one white button. Everything else is secondary or ghost.
2. **Show little, reveal on request.** Filters, history, comparisons and settings sit behind a plainly named button ("وريني التفاصيل", "فلتر"). No feature is deleted.
3. **Say it, don't chart it.** "العميل الواحد كلفك 58 ج.م، أرخص من المعتاد" beats a table. Max 4 numbers visible at first.
4. **One column on phones, at most two on desktop.** No side-scrolling anything. Big rows (min 56 px), buttons 44 px or more.
5. **Short.** Titles 1 to 3 words, explanations one sentence of at most 12 words, none if the title is enough.

## Words
- Egyptian colloquial as people speak it: "مستني بقاله 37 دقيقة", "مش هينزل غير لما توافق", "كله تمام". Never Fusha ("يرجى", "تم", "سوف", "من يحتاجك", "في انتظارك"), never translated English.
- Vocabulary: بوست، فيديو (not ريل/منشور), عميل (not lead), كلموك على واتساب, إعلان (not حملة), صرفت (not إنفاق), نزل (not نُشر), موافق, رد عليه, التنبيهات, المشروع (not براند).
- Banned in the UI: hook/هوك, CTA, ROAS, ROI, CPL, engagement rate, funnel, reach, SLA, workflow, webhook, n8n, API, AI-powered. Say what it means.
- Buttons are verbs: رد عليه، موافق، غيّره، احفظ، رجوع، اقفل. The toast repeats the verb: موافق → "تمام، هينزل الأحد 10 الصبح".
- Counting through `countAr(n, one, two, few, many)`. Latin digits. Full words for time ("37 دقيقة").
- **100% Arabic data too** (owner, 2026-12-08): post titles, captions, hashtags, ads, customer names and summaries. The AI writer and the templates write Arabic only; demo rows go through `data/arabicDemo.ts` (dictionary `data/demoArabic.json`, applied once to the database by `repo/arabizeDemo.ts`). The automation run log is shown as one Arabic sentence per run.
- **Arabic only** (owner, 2026-12-04): no language switch, no Latin words on screen except links, handles and phone numbers. `tr(en, ar)` always returns the Arabic.

## Look
- Tokens only (`src/index.css`). **Dark only**: the owner asked for black. No theme switch.
- **60 black**: ground `#000`, grouped cards `#161618` (`panel`, no border, no shadow), raised fills `#222225`, hairlines `#262629`. Like the iOS dark grouped lists.
- **30 red** `#e0141e` = "this needs you": the Now card on home, the one primary pill, the current place in the menus, unread/urgent counts, the logo tile. Red as text on black is `accent-ink` `#ff5a60`.
- **10 silver** `#d1d1d6`: figures in lists, icons in their chips, the selected section chip (silver pill, black text), quiet emphasis.
- States: good `#30d158`, warn `#ff9f0a`, bad `#ff453a`, always with a word or icon, because red is also the brand.
- Type: the system font first (SF Arabic on Apple devices), else Noto Sans Arabic. Headlines 700, page title 32 px, section 17/600, body 16, secondary 14, nothing under 12 except menu hints. Never letter-space Arabic.
- Shapes: pills for every button, badge, chip and segmented control; cards 18, Now card 22, inputs 12. Secondary buttons are grey pills (`bg-raised`), no borders.
- Lists, not tiles: numbers sit at the end of a row (label start, silver figure end), like Apple Settings. No "big number + small label" tiles.
- Every page title has one plain sentence under it saying what the page is for. Every menu item has a short hint under its name ("ابدأ من هنا", "وافق على اللي هينزل").
- Glass only where Apple uses it: the sticky top bar and the floating phone bar (black 80 to 88%, blur). Popovers and dialogs on `raised` with a deep shadow.
- Phones: floating bottom bar, the current place is a red pill around its icon; sticky things and toasts sit above it (`bottom: safe-area + 5.5rem`). Dialogs become bottom sheets under 640 px.
- Motion: 150 to 200 ms on state changes only; buttons press to 97%.
- RTL first, logical utilities only; "go" chevrons point left; phones and links `dir="ltr"`; user text `<bdi>` or `dir="auto"`. English names inside a generated Arabic sentence are wrapped in U+2068/U+2069.
- Every async control has loading, every list has an empty state that says what will appear.

## Posts and videos: one brand kit per project (owner, 2026-12-08)
The dashboard is the owner's tool; the posts carry each project's own identity, set in project settings > هوية المشروع (`brandColor`, `brandAccent`, `brandStyle`), with a live preview.
- One background style per project, never random: `deep` (dark, default), `flood` (the brand colour), `paper` (light).
- The same signature on every poster and video: the badge (rounded square with the brand's first letter, then the Arabic name and the @account), the accent bar under every headline, the same pill button. Videos keep the badge on screen through every scene and end on the same card.
- Drawn by `backend/src/media/brandKit.ts` for posters and videos and `views/content/PostVisual.tsx` (DraftArt) for the dashboard preview: change one, change the other.
- Changing the kit redraws every unpublished post.

## Mark
Four white petals on a red tile, black at the heart: "الدنيا بتزهزه". `ui/Logo.tsx`, `public/zahzah.svg`. On red surfaces use `<Mark bare />`.
