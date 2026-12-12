# زهزه (ORBIT) internal API contract

Shared contract between `/frontend`, `/backend`, `/database` and `/workflows`.
Canonical TypeScript shapes: `frontend/src/types/domain.ts` (camelCase). Postgres is snake_case; the backend maps.

## Modes
| Variable | Meaning |
| --- | --- |
| `DEMO_MODE` | `true` = never call Meta / TikTok / WhatsApp. Database, dashboard and n8n still run for real. |
| `AI_DEMO_MODE` | Defaults to `DEMO_MODE`. `false` = use Claude/Gemini whenever the matching key exists; a provider without a key falls back to the next one, then to templates. |
| `VITE_DEMO_MODE` | Frontend data source. `false` = `ApiRepository` (Postgres via `/api`), `true` = browser-only `LocalDemoRepository`. Independent of `DEMO_MODE`. Compose default: `false`. |
| `SERVICE_TOKEN` | Shared secret for n8n -> backend (`X-Service-Token` header). |

## Auth
- `POST /api/auth/login` `{email,password}` -> 200 `{ok:true}` + `orbit_session` cookie (HttpOnly, SameSite=Lax, HMAC-signed, 7 days) | 401 `{error,message}` | 429 after repeated failures.
- `POST /api/auth/logout` -> `{ok:true}`; `GET /api/auth/me` -> `{authenticated:boolean}` (always 200).
- Owner row is created/updated at startup from `OWNER_EMAIL` / `OWNER_PASSWORD` (scrypt hash). Nothing else can log in.
- Every other `/api/*` route needs a valid session cookie **or** `X-Service-Token`. Only `/health`, `/api/auth/*` and `GET /media/*` are public.

## State
`GET /api/bootstrap` -> `BootstrapState` (= `DemoStoreState` without `isAuthenticated` and `activeProjectId`).
**Every mutation below returns the complete fresh `BootstrapState`**, plus the extra keys listed.

| Method + path | Body | Extra response keys |
| --- | --- | --- |
| PATCH `/api/owner-profile` | `{fullName?,email?,phone?,preferredLocale?}` | |
| POST `/api/projects` | `NewProjectInput` | `createdProjectId` |
| PATCH `/api/projects/:id/channels` | `Partial<ProjectChannelsPatch>` | |
| POST `/api/projects/:id/rolling-queue/next-day` (`:id` may be `all` = project with the emptiest buffer, or a slug) | `{}` | `createdPostIds` |
| PATCH `/api/content-posts/:id` | `{title?,caption?,hashtags?,ctaText?}` | |
| POST `/api/content-posts/:id/approve` | `{}` | |
| POST `/api/content-posts/:id/regenerate` | `{feedback?}` | |
| PATCH `/api/paid-campaigns/:id` | `{performanceNotes}` | |
| POST `/api/whatsapp-leads` | `Omit<WhatsAppLead,'id'\|'createdAt'>` | |
| PATCH `/api/whatsapp-leads/:id` | `{status}` (contacted/demo_booked/won/lost clears `needsHuman`) | |
| POST `/api/notifications` | `Omit<AppNotification,'id'\|'createdAt'\|'read'>` | |
| POST `/api/notifications/:id/read`, POST `/api/notifications/read-all` | `{}` | |
| POST `/api/competitors` | `{projectId,name,platform,handleOrUrl,notes?}` (runs the AI audit, stores it) | |
| DELETE `/api/competitors/:id` | | |
| POST `/api/projects/:id/weekly-report` | `{}` (builds and stores the 7-day digest from real rows) | |
| POST `/api/automations/:id/toggle` | `{}` | |
| POST `/api/automations/:id/run` | `{}` (really triggers n8n; 502 with a clear message if n8n is unreachable) | |

Errors: `{error, message, messageAr?}` with 400 / 401 / 403 / 404 / 409 / 413 / 429 / 500 / 502 / 503. Never leak stack traces or SQL.
`messageAr` is the same sentence in Egyptian colloquial for errors the owner can meet; without it the dashboard shows a general Arabic sentence for the status, never the English one.

## Media buyer
Rules: `frontend/src/views/ads/mediaBuyer.ts` (copied to `backend/src/repo/mediaBuyer.engine.ts`). State: `buyerActions` in `BootstrapState` (open ones plus 60 days), `Project.mediaBuyerMode` (`off`/`suggest`/`auto`) and `Project.adMonthlyBudgetEgp` (0 = no limit).

| Method + path | Who | Body / answer |
| --- | --- | --- |
| PATCH `/api/projects/:id/media-buyer` | owner | `{mode?, monthlyBudgetEgp?}`, then plans again; `off` withdraws open suggestions. Fresh state. |
| POST `/api/media-buyer/run` | owner or n8n | `{projectId?}` (`all` default). Fresh state + `createdActionIds`. In `auto` the automatic ones start `approved`. |
| POST `/api/media-buyer/actions/:id/approve` | owner | Budget changes and stops: `approved` and n8n is nudged (`/webhook/orbit-run-buyer`); in demo mode applied at once. Boosts and new pictures: `applied` (the owner does them). 409 if already decided. |
| POST `/api/media-buyer/actions/:id/dismiss` | owner | `dismissed` |
| GET `/api/media-buyer/queue` | **service token only** | `{demoMode, actions:[{id, kind, proposed_daily_egp, platform, external_campaign_id, ...}]}` approved Meta changes |
| POST `/api/media-buyer/actions/:id/result` | **service token only** | `{ok, error?}`: ok applies it to the ad row, else `failed` |

Meta budgets are sent in piasters (EGP x 100), to the campaign when it has a daily budget, else shared over its active ad sets in the same proportions.

## TikTok connection
| Method + path | Who | Answer |
| --- | --- | --- |
| GET `/api/integrations/tiktok` | owner or service | `{connected, username, reconnectBy, canConnect, source: 'stored'\|'env'\|'none', lastError}` |
| GET `/api/integrations/tiktok/token` | **service token only** (403 for the dashboard) | `{accessToken \| null, source, username, expiresAt, reason?}`; refreshed when < 10 min are left. Never an error for TikTok trouble: `accessToken: null` + `reason`. |
| POST `/api/integrations/tiktok/connect` | owner | `{url}` of TikTok's login page; 409 + `messageAr` when `TIKTOK_CLIENT_KEY`/`SECRET`/`REDIRECT_URI` are missing |
| DELETE `/api/integrations/tiktok` | owner | the status above |
| GET `/api/integrations/tiktok/callback?code&state` | public | 302 to `/?tiktok=connected\|cancelled\|failed`; `state` is HMAC-signed and valid 15 minutes |

Tokens live in `integration_tokens`, AES-256-GCM encrypted with a key derived from `SESSION_SECRET` (changing the secret means connecting again). Scopes: `user.info.basic,user.info.profile,user.info.stats,video.list,video.publish`.

Stateless AI/media routes keep their existing request/response shapes (`backend/src/types/index.ts`):
`/api/copy/generate`, `/api/copy/regenerate`, `/api/whatsapp/reply`, `/api/media/image`, `/api/media/video`,
`/api/intel/comment-reply`, `/api/intel/competitor-audit`, `/api/intel/weekly-digest`, plus new `POST /api/media/tts {text}`.
Media responses additionally carry `publicUrl` (absolute when `PUBLIC_MEDIA_BASE_URL` or object storage is set, else `/media/<file>`).

## Automations
| id | file | manual-run webhook (POST, `X-Service-Token`) |
| --- | --- | --- |
| `wf-01` | `01-daily-content-autopost.json` | `/webhook/orbit-run-content` |
| `wf-02` | `02-social-and-ads-metrics-sync.json` | `/webhook/orbit-run-metrics` |
| `wf-03` | `03-whatsapp-24-7-autoresponder.json` | none: backend runs the Meta verify handshake `GET /webhook/whatsapp?...` as a health check |
| `wf-04` | `04-comment-to-dm-and-weekly-digest.json` | `/webhook/orbit-run-digest` |
| `wf-05` | `05-media-buyer.json` | `/webhook/orbit-run-buyer` |
| `wf-06` | `06-messenger-instagram-dm.json` | none: same health check as wf-03, on `GET /webhook/messenger?...` |

- Table `workflow_settings(id TEXT PK, filename, is_active BOOLEAN, updated_at)` stores the pause switch.
  Each workflow reads its own row first and stops when paused, so the dashboard toggle works without an n8n API key.
- Each execution writes one `automation_runs` row. `workflow_name` = the JSON **filename**; `summary` (new TEXT column) = one plain sentence.

## Business rules every layer must respect
1. Price text has ONE source: `projects.public_price_summary`. Never hardcode an EGP price in a bot reply, menu option, comment reply or template for a project.
2. Price comments always get the explicit EGP price publicly, plus the DM.
3. WhatsApp replies wait `typing_delay_min_sec..typing_delay_max_sec`, scaled by reply length.
4. Only `approval_status='approved'` posts are published.
5. Slugs: `pocket-pager`, `nile-roast` (the frontend mock's `nile-roast-coffee` is wrong).
6. Times are Africa/Cairo for the owner. DB stores TIMESTAMPTZ.

## Online store (2026-12-11)

| Route | Auth | What |
| --- | --- | --- |
| POST `/api/integrations/store/orders` | `Authorization: Bearer ${STORE_WEBHOOK_SECRET}` (no login) | New order from the project's store. Body: `{"event":"order.created","project":"<slug>","orderNumber","createdAt","customer":{"name","phone","governorate","city","address"},"items":[{"name","slug","color","size","quantity","unitPriceEgp","lineTotalEgp"}],"subtotalEgp","shippingEgp","discountEgp","totalEgp","paymentMethod","notes","adminUrl"}`. 401 wrong secret, 400 bad body, 404 unknown project. Saved once per order number (a repeat answers `{ok:true,duplicate:true}`), notification on the customers screen, WhatsApp alert to the project's deal alert phone (else `OWNER_PHONE`). |
| POST `/api/projects/:id/store/sync` | owner | Reads the store again (products, prices, colours, shipping, payment). Also done on start, every 30 minutes and when `storeUrl` changes. |
| PATCH `/api/projects/:id/channels` | owner | Accepts `storeUrl` (https origin). |

Bootstrap adds `projects[].storeUrl`, `projects[].storeSync {syncedAt, productCount, error?}` and `storeOrders[]`. `/api/whatsapp/reply` accepts `industry`, `storeUrl` and `channel` (`whatsapp` | `messenger` | `instagram`); `/api/intel/comment-reply` accepts `projectId`, `storeUrl`, `industry`.

## AI, owner alerts and competitor radar (2026-12-12)

AI is Google Gemini only (free AI Studio key): `GEMINI_TEXT_MODEL` (default `gemini-3.8-flash`), then `GEMINI_BACKUP_MODEL` (default `gemini-flash-lite-latest`) on 429/errors, then templates. Calls are paced under `GEMINI_RPM` (default 8) per model; a 429 rests that model for its `retryDelay` (an hour when the daily quota is gone). Search (Google Search grounding) is rested separately from plain replies. `ANTHROPIC_API_KEY` is optional and unused unless set.

| Route | Auth | What |
| --- | --- | --- |
| POST `/api/owner-alerts` | owner or service token | `{kind: store_order\|needs_human\|deal_ready\|weekly_digest\|other, text, projectId?, phone?, short?, refId?}`. Free WhatsApp text when that phone wrote to the bot number in the last 24 h (else the optional template), otherwise kept until his next message. Returns `{id, phone, sent, pending, windowOpen, via?, reason?}`. `weekly_digest` with `refId` sets `weekly_reports.sent_at` when delivered. |
| GET `/api/owner-alerts/status` | owner | Per owner phone: `{phone, lastInboundAt, windowOpen, pending}`. |
| POST `/api/projects/:id/competitor-radar/run` | owner (6 h throttle, 429) or service token | Gemini + Google Search: Egyptian competitors, their best posts with links, why they worked; saves them in `competitors` (`source='radar'`, `source_urls`) and the project's winning patterns. 409 when already running or no Gemini key. Returns bootstrap plus `radar`. Automatic every Saturday from 10:00 Cairo. |
| GET `/api/projects/:id/winning-patterns` | owner or service token | `{projectId, patterns: WinningPatterns \| null}`. |

`/api/whatsapp/reply` with `channel: 'whatsapp'` from an owner phone (any active project's deal, escalation or Friday report phone, or `OWNER_PHONE`) answers with his waiting alerts or a short status: `isOwner: true`, `ownerAlertsDelivered`, no lead, no escalation. The dashboard tester sends no channel and always gets the seller.

Inside the backend: `import { getWinningPatterns } from '../intel/competitorRadar.js'`; `await getWinningPatterns(projectIdOrSlug)` gives `WinningPatterns | null` = `{summaryAr, hooks[{text, why, exampleUrl?}], formats[{format, length, why}], angles[], offers[], closingLines[], commentThemes[], ideas[], avoid[], sources[{url, title}], updatedAt}`. Numbers (views, likes) are kept only when a found page stated them (`viewsKnown`); links only from hosts Google Search returned. The Friday report puts `winningPatternsDigest(projectId)` in its competitor line.

Bootstrap adds `competitorRadar[] {projectId, status: never|running|done|partial|failed, searchedAt, lastAttemptAt, error (Arabic), searchesUsed, patterns}` and `competitors[].source`, `sourceUrls`, `radarPosts`, `topViralVideo.url`, `topViralVideo.viewsKnown`.
