# Bot switch and read-only insights (2026-12-18)

The owner, 2026-12-18: the bot writes nothing to anyone until he allows it. Images, videos and posts are out of scope for now (he will handle them himself).

## 1. Bot switch (WhatsApp, Messenger, Instagram)

Each project and channel has one switch (`bot_reply_modes`, `backend/src/claude/replyMode.ts`):

| Mode | What happens |
| :--- | :--- |
| `off` | Nothing is prepared. Every message goes to the owner (alert plus "waiting for you" on the customers screen). |
| `draft` (default, also when there is no row or no database) | The seller prepares the reply as usual. It is kept in `bot_drafts`, once per webhook message id, and nothing reaches the customer: no reply, no read receipt, no "typing...". The owner sees it on the customers screen and can copy it. |
| `live` | The seller answers by itself. Complaints, changes to orders, payments, refunds or cancellations, and private details (card numbers, national IDs, passwords) always go to the owner as well. |

- Only the owner's login can change a switch. n8n's service token gets 403. `live` needs `confirm: true`, which the dashboard asks for.
- Workflows 03 and 06 read the switch straight from the database (`Find Project`). If the backend is down, a channel that is not `live` still sends nothing.
- TikTok stays `off`. This system has no TikTok message API it is allowed to use.
- Duplicate deliveries are dropped twice: once in n8n ("Skip Repeated Deliveries") and once in `bot_drafts` (unique message id). Echoes of our own messages are already dropped in workflow 06.
- Screen: Customers > "البوت".

## 2. Read-only insights (`backend/src/insights`)

Workspaces live in `backend/config/workspaces.json`. Dar Al-Amira is the only real one. `fixture-isolation` is fake and exists only to prove isolation. Membership is checked on the server for every call. Kill switches cover the whole workspace and each job (scout, ads, report), and every change is written to `autopilot_audit`.

| Job | Source | Limits |
| :--- | :--- | :--- |
| Competitor scout | Tavily free plan, basic search, 1 credit a query | One monthly cap shared by all workspaces (`TAVILY_MONTHLY_CAP`, 900, never above 1,000). 6 queries a run, answers cached for 7 days. Stops on the cap, on 432/433 or on 429. Runs weekly on Sunday from 09:00 Cairo, or from the button (at most once every 6 hours). |
| Ads report | Meta Ads Manager CSV and store orders CSV, uploaded on the screen | Read-only. Never calls Meta and never changes an ad. |
| Daily report | E-mail at 19:30 Cairo with the subject `[ZAHZAH] Daily report \| YYYY-MM-DD` | Sent once a day. Sent late if the server was down at 19:30. At most 3 attempts. Without `SMTP_URL` and `REPORT_EMAIL_TO` it is kept and marked "not sent". |
| Incidents | Approved post overdue by more than 2 h, lost TikTok access, insights timer stopped for more than 45 min | Each one is e-mailed once. |

Screen: Growth Lab > "تقريري اليومي، السوق، وملفات الإعلانات".

There was no e-mail sender in Zahzah before this change and no evening digest (the only digest is the Friday WhatsApp report). The daily report is the new evening e-mail.

## Run locally

```powershell
npm --prefix backend install
npm run dev:backend
npm run dev
npm run test:backend
npm run test:api
node workflows/setup/live-paths.test.mjs
```

The schema applies on start, from `database/schema.sql` (copied to `backend/sql` by `npm run sync`). To undo it, see `database/migrations/2026-12-18-autopilot.down.sql`.

New `.env` values (see `.env.example`): `TAVILY_API_KEY`, `TAVILY_MONTHLY_CAP`, `SCOUT_MAX_QUERIES`, `SMTP_URL`, `REPORT_EMAIL_TO`, `REPORT_EMAIL_FROM`, `INSIGHTS_SCHEDULE`.

## Mocked or not live

- Tavily, SMTP and the ads CSVs are mocked in the tests. The CSVs in `backend/config/fixtures/FIXTURE-*` are labelled fake data.
- Dar Al-Amira's per-order costs are `null` in `workspaces.json`. Until the owner fills them in, the ads report shows no contribution and no break-even.
- Nothing has been run against live Tavily, SMTP or Meta.

## Posts, reels and videos: off (owner, 2026-12-18)

- The dashboard has no Posts tab, no post cards on the home page, no posts or video-openings ideas, and no posting run in "runs by itself" (`frontend/src/app/features.ts`, `CONTENT_ENABLED = false`).
- The server makes, draws and publishes nothing: `CONTENT_ENGINE` is off unless set to `on`. On every start the posting run (wf-01) is stopped, it cannot be turned on or run by hand, the next-day call makes no post, and the daily report speaks of no post.
- Posts prepared earlier stay in the database untouched. To bring it all back: `CONTENT_ENGINE=on` in the server's `.env`, `CONTENT_ENABLED = true`, then turn the posting run on.
