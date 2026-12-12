# Project Status & Master Plan (Shared Memory for Antigravity & Claude Code)

> **Purpose:** Single Source of Truth for this repository (`d:\workflow`). Both **Antigravity** and **Claude Code** must read this file first at the start of any session and update it whenever major milestones change.

**Last Updated:** 2026-12-08  
**Brand / Product:** **زهزه (Zahzah)**, called ORBIT until 2026-12-04 (containers and code names keep the old word): private marketing command center for the owner's own brands  
**Primary Launch Brand:** **Pocket Pager** (`pocket-pager` — QR/pager customer notifications for cafés & restaurants in Egypt, currency: EGP)  
**Secondary Demo Brand:** **Nile Roast Coffee** (`nile-roast`)  
**Current Mode:** `DEMO_MODE=true`, `AI_DEMO_MODE=false` (real AI writes WhatsApp replies and posts; Gemini now, Claude first once `ANTHROPIC_API_KEY` is set), `VITE_DEMO_MODE=false` (real API and database, nothing sent to Meta, TikTok or WhatsApp)

---

## 1. Clean 1-to-1 Folder & Container Architecture

Every top-level folder maps **1-to-1** to its Docker container in `docker-compose.yml` on shared bridge network `growth-net`:

| Folder | Docker Container | Port | Responsibility |
| :--- | :--- | :--- | :--- |
| `/frontend` | `growth-command-frontend` | `5173` (`-> 80`) | Vite + React 19 + TypeScript + Tailwind v4 SPA served via Nginx (`nginx.conf` proxies `/api/` to `backend:4000`) |
| `/backend` | `growth-command-backend` | `4000` | TypeScript ESM HTTP server with the Postgres API, owner login, Claude/Gemini text, Gemini images and speech, and FFmpeg posters and reels |
| `/database` | `growth-command-database` | `5434` here (`POSTGRES_PORT`, `-> 5432`) | PostgreSQL 16 Alpine with 14 tables (`schema.sql`) and one-time demo data (`seed.sql`) (Pocket Pager + Nile Roast Egyptian data) |
| `/workflows` | `growth-command-workflows` | `5678` | Self-hosted `n8n` with 6 workflows (`SERVICES_BASE_URL=http://backend:4000`) |

---

## 2. Agreed Product Rules & Architecture Decisions

Both **Antigravity** and **Claude Code** MUST preserve these owner-approved product rules across every future change:

1. **Brand Identity & Aesthetic (`زهزه`):**
   - Name **زهزه**, look "Black / Red / Silver" (owner, 2026-12-08): 60% black, 30% red, 10% silver, Apple-dark, dark only. Home opens on one red "دلوقتي" card with the single next thing. **Arabic only**, Egyptian colloquial, RTL. `DESIGN.md` and `PRODUCT.md` are the rule book. Rejected and never to come back: liquid glass, navy ORBIT, palm green + mango, violet Bloom.
   - Server errors carry an Arabic sentence (`messageAr`); the dashboard never shows an English one.
2. **7-Day Rolling Content Studio:**
   - Pre-generates **Today + next 6 days** ahead (per-project daily mix, e.g., `2 posts + 1 short video/day`), respecting free-tier/API limits via ramp-up and then generating **Day +7** daily.
   - Every queued item starts as `pending_review` with full visual card / 9:16 reel storyboard preview, hashtags, inline **Approve**, **Change / Regenerate with AI** (optional angle/revision note + Notification Center alert), and inline copy editing. Only `approved` items auto-publish.
3. **Published Post & Video Detail Inspector:**
   - Clicking any published post or video opens an in-dashboard inspector with full visual/storyboard preview, caption, hashtags, Boosted badge, direct platform link, and full 8-metric performance breakdown (**Views, Reach, Likes, Comments, Shares, Saves, Clicks, Engagement Rate %**) so the owner never has to open social apps to inspect performance.
4. **Human-Like WhatsApp Typing Delay:**
   - Automated WhatsApp replies MUST wait a realistic length-scaled **4–11 seconds** (`typingDelayMinSec`–`typingDelayMaxSec`, configurable per project) with a `typing... / يكتب الآن...` indicator before sending so conversations feel natural rather than instant AI bots.
5. **Per-Project Dedicated Alert Numbers & Escalation SLA:**
   - Every project configures its own dedicated WhatsApp alert phone numbers:
     - `deal_alert_phone` (`dealAlertPhone`) — instant alert when a prospect confirms/closes a deal (`deal_ready = true`).
     - `escalation_phone` (`escalationPhone`) — instant alert when a conversation needs human takeover (`needs_human = true`, e.g., anger, manager request, multi-branch custom deal).
     - `weekly_digest_phone` (`weeklyDigestPhone`) — Friday executive summary destination.
   - Leads flagged `Needs Human Attention` display a live **SLA wait timer** (amber/red alert when waiting `> 15m`) and 1-click **Take Over / Mark Contacted**.
6. **Egypt Consumer Law Rule (Mandatory Public Price in Comments + DM):**
   - Under Egyptian consumer protection law (Law 181/2018), whenever a prospect asks about price or package details in Facebook/Instagram comments, the automation MUST **always state the explicit EGP price & package details PUBLICLY in the comment reply** (never "DM only" / "تم الرد على الخاص" alone), AND send a follow-up DM with the direct WhatsApp link.
7. **Competitor Gap AI Radar:**
   - Continuously compares Egyptian competitors (**What They Have vs What We Have**), tracks each competitor's **Top Viral Video** (title, views, viral hook breakdown), and outputs concrete **Product & Content Upgrade Recommendations** (with inline `+ Add Competitor` support).
8. **Autonomous Hook Learning (Zero Manual Hook-Picking):**
   - The AI automatically learns winning video hooks from past published performance (e.g., `+3.1x views` multiplier), applies the winning hook pattern automatically to upcoming 7-Day Studio reels without asking the owner to choose hooks manually, and reports its learnings transparently in Growth Lab and the weekly digest.
9. **Weekly Executive WhatsApp Digest (Text + Voice Note):**
   - Sent automatically every **Friday at 21:00 Cairo (`0 21 * * 5`)** to each project's `weekly_digest_phone`, summarizing 7-day KPIs, ad spend, leads, closed deals, top video, auto-learned hook, and competitor moves — paired with a Gemini TTS Arabic voice note script and an in-dashboard Voice Digest Preview Player.
10. **Growth Lab Executive Toolkit:**
    - Includes **Real ROI & ROAS Calculator (EGP)** (editable `avgDealValueEgp` + close rate slider -> estimated revenue, net profit, ROAS, break-even leads), **Auto-Boost Winner Detector** (`>= 1.8x` average views with suggested EGP boost), **Evergreen Repurpose Queue**, **Brand Voice & Guardrails Editor**, and **Egypt Promo & Café Season Calendar** (auto pre-generating themed content 7 days ahead of Champions League/Al-Ahly & Zamalek match nights, Cairo weekend rushes, Ramadan, Eid, and Sahel season).
11. **5 n8n Workflows & Backend Intelligence API Routes:**
    - Workflows: `01-daily-content-autopost.json`, `02-social-and-ads-metrics-sync.json`, `03-whatsapp-24-7-autoresponder.json`, `04-comment-to-dm-and-weekly-digest.json` `05-media-buyer.json` and `06-messenger-instagram-dm.json`.
    - Backend routes: `GET /health`, the dashboard API in `docs/API_CONTRACT.md`, `POST /api/copy/generate`, `POST /api/copy/regenerate`, `POST /api/whatsapp/reply`, `POST /api/media/image`, `POST /api/media/video`, `POST /api/intel/comment-reply`, `POST /api/intel/competitor-audit`, `POST /api/intel/weekly-digest`.

12. **Media Buyer (owner, 2026-12-08: "بيعلوا المبيعات جدا وأنا مش بفهم فيهم"):**
    - Twice a day (09:00, 18:00) it reads every running ad. One customer may cost at most a third of what a customer brings (deal value x share who buy, 20% until 10 customers are recorded). Ads under 70% of that with 5+ customers get +20%; over 150% get -30%; over 250% or nothing after twice the limit are stopped; an ad running 21+ days gets "make a new picture". The best free post of the week (1.8x the usual views) is suggested for a boost.
    - Never past the project's monthly ad budget; one change per ad every 3 days; a new ad learns until it spent twice the limit.
    - Modes per project: off / suggest (default, the owner approves) / auto (budget changes and stops alone; boosts and new pictures always ask).
    - Rules: `frontend/src/views/ads/mediaBuyer.ts` (copied to the backend). Screen: top of الإعلانات. Meta changes: workflow 05.

---

## 3. Where We Stand Right Now (2026-12-08)

**The dashboard, API, database and automations run together on the 4 containers.** Everything below works with `DEMO_MODE=true`; section 4 lists what has not been run against live accounts.

- **Dashboard (`/frontend`)** rebuilt. Sidebar shell; the Overview opens on "Needs you", then what goes out today, then performance. Views: `src/views/*`, shared parts: `src/ui`, `src/app`. Design rules: `DESIGN.md`. With `VITE_DEMO_MODE=false` (current) it reads and writes Postgres through the API; with `true` it runs alone on sample data in the browser.
- **Backend (`/backend`)** Postgres-backed API with an owner login (session cookie, throttled) and a service token for n8n. Contract: `docs/API_CONTRACT.md`.
  - Text: Claude, then Gemini, then Gemini's small model, then templates. Invented prices and discounts are rejected.
  - Media: real posters (PNG + JPEG) and 1080x1920 MP4 reels rendered with FFmpeg and the bundled Arabic font; voice notes through Gemini TTS. Files are served at `/media` and uploaded to S3/R2/Supabase when `S3_*` is set.
- **Database (`/database`)** 14 tables. Schema changes apply on backend start; the demo seed runs once, only in demo mode. See `database/README.md`.
- **n8n (`/workflows`)** 6 workflows, imported by script. See `workflows/README.md`.
- **TikTok** is connected once from the dashboard (project settings > حساب تيك توك). The backend keeps the token encrypted and renews it before it ends (TikTok tokens last 24 hours); n8n asks the backend for it each time. `TIKTOK_ACCESS_TOKEN` still works as a 24-hour fallback.
- **WhatsApp seller (2026-12-09):** an AI salesperson, not a menu bot. Before every reply it reads the project's brain file `brain/<slug>.md` (owner-written knowledge, benefits per kind of business, objections), the "البوت يعرف إيه" facts, the public price, and the last 30 messages with that customer (`whatsapp_messages`). It tailors benefits to the customer's business and leads to the sale; without AI it falls back to `views/whatsapp/salesBot.ts`.
- **Going live** has two commands: `npm run golive:check` lists what is missing, `npm run golive:reset -- --yes` backs up the database and deletes the demo data.
- **Product price** has one source: `projects.public_price_summary` (dashboard > Channels and alerts). Comments, WhatsApp and posts all read it.

---

### 2026-12-11: دار الأميرة sells from its store
- `projects.store_url` (default https://al-amira.aurexis.cc for dar-al-amira). The backend reads the store's products, prices, colours, shipping and payment on start, every 30 minutes and from the settings button ("حدّث المنتجات"); the price summary is made from it when empty.
- The WhatsApp / Messenger / Instagram seller has a retail flow for shops (feminine, one question per message, takes the order in chat, links only to the store, never promises a call) and sends the owner's real product photos ("على الطبيعة") from `backend/assets/brands/dar-al-amira/real-photos` (imported into the library on start). Pocket Pager keeps the B2B flow.
- New store orders: `POST /api/integrations/store/orders` (`STORE_WEBHOOK_SECRET`), shown under "طلبات الموقع" on the customers screen, WhatsApp alert to the owner.
- Phones: any Egyptian form is accepted and stored as +20…; new workflow `wf-06` (Messenger and Instagram DMs).
- Still open: Meta app subscriptions for Page/Instagram messages, the store admin must send orders with the secret, exchange period and branch address unknown (brain/dar-al-amira.md).

### 2026-12-12: free only (Gemini, free WhatsApp alerts), real photos, competitor radar
- **AI = Gemini only**, free AI Studio key: gemini-3.8-flash, then gemini-flash-lite-latest on 429, then templates; paced per model (`GEMINI_RPM`), 429 backoff. No Claude key needed (golive no longer warns). gemini-2.5-* answer 404 for new keys.
- **Owner alerts are free text** (`backend/src/alerts/ownerAlerts.ts`, tables `owner_alerts`, `owner_contacts`): sent while the owner's phone wrote to the bot number in 24 h, else kept and delivered with his next message; always on the dashboard. wf-03/04/06 call `POST /api/owner-alerts`. The bot answers the owner's number with his alerts or a status. **Owner: send "صباح الخير" to the bot number daily.** `WHATSAPP_ALERT_TEMPLATE` optional.
- **Real photos for every dar-al-amira product**: added royal-giant-cape (8) and scarf-satin-trim (2) from the store's studio pictures; the library import now follows moved/removed files and never imports watermarked ones.
- **Competitor radar** (`backend/src/intel/competitorRadar.ts`): Gemini + Google Search, Saturday 10:00 Cairo and the "دوّر دلوقتي" button; saves competitors with source links and the project's winning patterns (`getWinningPatterns`), shown on the competitors screen and in the Friday report. On 2026-12-12 Google refused search with the free key (429) on every model; it retries daily.

## 4. What Happens Next

### Done
- [x] Phase A repo, UI and containers
- [x] Phase B2: live database upgraded in place, REST API, `ApiRepository`
- [x] Phase B3: media upload code for S3-compatible storage (not run: no credentials yet)
- [x] Phase B4: workflows imported; Meta, TikTok and WhatsApp request code written (not run: no credentials yet)
- [x] 2026-12-08: TikTok token renewal and dashboard connect button, Arabic server errors, `golive:check` / `golive:reset`
- [x] 2026-12-08: media buyer (rules, screen, API, workflow 05); dashboard redesigned twice, now black / red / silver with a "start here" red card

### Owner, before going live
1. Confirm the real Pocket Pager price. It is set to 1,200 EGP/month; older files said 499.
2. Enter real page IDs and the deal, escalation and weekly report phone numbers in **Channels and alerts**. The current ones are samples.
3. Put in `.env`: `GEMINI_API_KEY` (free, https://aistudio.google.com/apikey), the Meta and WhatsApp values, `TIKTOK_CLIENT_KEY`/`SECRET`/`REDIRECT_URI`, the `S3_*` values (Instagram and TikTok need public HTTPS media), a 12+ character `OWNER_PASSWORD` and a real `N8N_BASIC_AUTH_PASSWORD`. Then connect TikTok from the dashboard.
4. Enable image billing on the Gemini key. Image calls returned 429 on 2026-12-04, so posters are drawn by the backend instead.
5. Create the n8n owner account at http://localhost:5678 and expose the WhatsApp and comment webhooks over HTTPS (Cloudflare Tunnel).

### Go live
1. `npm run golive:check` until it says nothing blocks going live.
2. `AI_DEMO_MODE=false` first, alone: real AI text while nothing is published.
3. **Delete the demo data:** `npm run golive:reset -- --yes` (backs up first; add `--drop-sample` to remove Nile Roast). Approved demo posts would otherwise be published for real.
4. Set each project's monthly ad budget on the Ads screen and fill `external_campaign_id` for every ad, so the media buyer can change it on Meta. Keep it on "يقترح وانت توافق" for the first two weeks.
5. `DEMO_MODE=false`, then test one post, one metrics sync, one public price comment, one WhatsApp reply with escalation and deal alert, and one Friday report.

---

## 5. Quick Commands (Run from `d:\workflow`)

```powershell
# Local Dev Mode
npm run dev              # Frontend -> http://localhost:5173
npm run dev:backend      # Backend  -> http://localhost:4000
npm test                 # Dashboard data, AI/media services and n8n live-path checks (all offline)
npm run test:api         # API against a throwaway Postgres database
npm run typecheck        # TypeScript check across frontend + backend
npm run build            # Production build for frontend + backend
npm run golive:check     # What is still missing before DEMO_MODE=false (changes nothing)
npm run golive:reset     # Shows what the demo cleanup deletes; add `-- --yes` to back up and delete

# Full 4-Container Docker Mode (requires Docker Desktop running)
npm run docker:build     # Builds & starts database, backend, frontend, workflows
npm run workflows:import # Re-import the 4 n8n workflows (overwrites edits made in the n8n editor)
npm run docker:down      # Stops all containers
```
