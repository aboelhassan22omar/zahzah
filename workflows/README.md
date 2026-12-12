# زهزه workflows (n8n)

Six workflows run inside the `growth-command-workflows` container (n8n 3.4.1, http://localhost:5678). Times are Africa/Cairo.

| File | Dashboard id | Starts | What it does |
| --- | --- | --- | --- |
| `01-daily-content-autopost.json` | `wf-01` | 10:00, 15:00, 20:00 daily. `POST /webhook/orbit-run-content` | Publishes approved posts that are due. Then asks the backend for missing days until today + 7 is covered (each day adds the day a week later), at most 2 days per run. |
| `02-social-and-ads-metrics-sync.json` | `wf-02` | Every 6 hours. `POST /webhook/orbit-run-metrics` | Reads each project's own Facebook, Instagram and TikTok numbers, plus the ad campaigns. |
| `03-whatsapp-24-7-autoresponder.json` | `wf-03` | `GET` and `POST /webhook/whatsapp` | Answers customers after a human typing delay, saves the lead, alerts the owner. |
| `04-comment-to-dm-and-weekly-digest.json` | `wf-04` | Fridays 21:00. `POST /webhook/orbit-run-digest`. `GET` and `POST /webhook/social-comments` | Sends the weekly report as text and voice note. Answers price comments with the public EGP price and a private message. |
| `05-media-buyer.json` | `wf-05` | 09:00 and 18:00 daily. `POST /webhook/orbit-run-buyer` (also right after the owner approves) | The media buyer: asks the backend to read every ad, then makes the approved budget changes and stops on Meta and reports each result. TikTok ads are not changed (marked failed with the reason). |
| `06-messenger-instagram-dm.json` | `wf-06` | `GET` and `POST /webhook/messenger` | Private messages to the Facebook Page and the Instagram account: the same seller as WhatsApp (`/api/whatsapp/reply`), replies through the Page (token from `META_SYSTEM_USER_TOKEN`), customer saved as `messenger:<id>` / `instagram:<id>`, owner alerted on WhatsApp. Same verify token (`WHATSAPP_VERIFY_TOKEN`) and signature check (`META_APP_SECRET`). In Meta: subscribe the app to the Page `messages` field and to Instagram `messages`, callback `https://zahzah.aurexis.cc/webhook/messenger`. |

## Setup

Run this once, and again after any change to a JSON file (from Git Bash or PowerShell):

```bash
docker compose up -d workflows
docker exec growth-command-workflows sh /home/node/workflows/setup/import.sh
docker restart growth-command-workflows
```

The script creates the `Growth Command Postgres` credential from the container's environment, imports the 6 workflows with fixed ids and publishes them. It is safe to repeat. It overwrites changes made in the n8n editor, so export those to the JSON files first. No secret is written to this folder.

The first visit to http://localhost:5678 asks you to create the n8n owner account. The workflows run without it, but create it before the port is reachable from outside: whoever opens the page first becomes the owner.

## Online stores (2026-12-11)

- A project with `store_url` sells retail: `wf-03` and `wf-06` pass `storeUrl`/`industry` to the backend, which answers from the store catalog (read every 30 minutes), takes the order in the chat, links only to the store and never promises a call. `wf-04` comment replies use the store prices when the project has no written price; Instagram private replies now go out from the linked Facebook Page.
- Owner numbers may be written 01xxxxxxxxx, +20…, 0020… or in Arabic digits: every send normalizes them (`waNumber`). Alerts start with "زهزه:".
- `wf-03`: a photo without text gets a polite ask to write (no alert); a voice note gets an apology and goes to a person.
- New store orders do not pass through n8n: the store calls the backend (`POST /api/integrations/store/orders`), which alerts the owner itself.

## Rules the workflows follow

- **Pause switch.** Every workflow reads its row in `workflow_settings` first and stops when it is paused. While `wf-03` is paused, customer messages are **not** answered or saved as leads; only the run log mentions them.
- **Run log.** One `automation_runs` row per run, with a plain sentence in `summary`. Unexpected errors are logged as `failed` by the error branch. Deliveries with nothing to do (read receipts, repeated deliveries, our own comments, wrong signatures, webhook checks) write no row.
- **Manual-run webhooks** need the `X-Service-Token` header. They answer 202 at once (401 without the token) and the work continues in the background.
- **No double posts.** A post is claimed before publishing. A failed post is never retried automatically. If the answer was lost, the notification says the post may already be online.
- **A post that cannot go out** (no public https media, preview file, no connected account) stays scheduled, gives one notification a day, and goes out once the cause is fixed.
- **Prices** come only from the project's public price text. If it is empty, price comments are not answered and the run is logged as failed.
- **WhatsApp project.** The number the customer wrote to is matched with the project's WhatsApp number. `WHATSAPP_PHONE_NUMBER_ID` falls back to the oldest active project.
- **Owner alerts** go to the project's escalation or deal phone, one per open conversation within 60 minutes.

`DEMO_MODE` is on unless it is exactly `false`. In demo mode nothing is sent to Meta, TikTok or WhatsApp. Approved posts are marked published without metrics, replies and alerts are only prepared, weekly reports are stored but stay unsent, and `wf-02` saves one estimated snapshot for today.

## Tests (demo mode, Git Bash, from the project root)

```bash
TOKEN=$(grep '^SERVICE_TOKEN=' .env | cut -d= -f2- | tr -d '\r')
VERIFY=$(grep '^WHATSAPP_VERIFY_TOKEN=' .env | cut -d= -f2- | tr -d '\r')
N8N=http://localhost:5678/webhook

# Meta handshake: prints 12345. A wrong token gives 403.
curl "$N8N/whatsapp?hub.mode=subscribe&hub.verify_token=$VERIFY&hub.challenge=12345"

# Manual runs: 202 with the token, 401 without it
curl -X POST "$N8N/orbit-run-metrics" -H "X-Service-Token: $TOKEN"
curl -X POST "$N8N/orbit-run-metrics"

# WhatsApp message. Try "اهلا", "1", "3" or a question. This short form works in demo mode only.
printf '%s' '{"from":"209990000001","name":"Test","text":"اهلا","project_slug":"pocket-pager"}' |
  curl -X POST "$N8N/whatsapp" -H 'Content-Type: application/json' --data-binary @-

# Price comment
printf '%s' '{"project_slug":"pocket-pager","commenter_name":"Test","comment_text":"بكام الاشتراك؟"}' |
  curl -X POST "$N8N/social-comments" -H 'Content-Type: application/json' --data-binary @-

# What happened
docker exec growth-command-database psql -U postgres -d growth_command \
  -c "SELECT workflow_name, status, summary, error_message FROM automation_runs ORDER BY started_at DESC LIMIT 5"

# Clean up
docker exec growth-command-database psql -U postgres -d growth_command \
  -c "DELETE FROM whatsapp_leads WHERE phone LIKE '+20999%'"
```

`node workflows/setup/live-paths.test.mjs` runs the live-mode code against fake Meta, TikTok and WhatsApp answers. It sends nothing.

## Going live

1. **Public https address** for n8n (Cloudflare Tunnel or similar), set as `N8N_WEBHOOK_BASE_URL`. Expose only `/webhook/whatsapp` and `/webhook/social-comments`, not the editor.
2. **Public media.** Set `PUBLIC_MEDIA_BASE_URL` or the S3 settings. Instagram accepts JPEG images only. TikTok also needs the media domain verified in its developer portal.
3. **Meta system user token** in `META_SYSTEM_USER_TOKEN`, with the Pages, Instagram accounts and ad account assigned to that user. Permissions: `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_posts`, `pages_manage_engagement`, `pages_manage_metadata`, `pages_messaging`, `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `instagram_manage_messages`, `ads_read`, `ads_management` (the media buyer changes budgets and stops ads), `business_management`. Replies to the public need advanced access (app review).
4. **Accounts per project** in the dashboard: a numeric id, a @name or the page link all work, if the token manages that account.
5. **Ads.** Set `META_AD_ACCOUNT_ID` and fill `external_campaign_id` for each campaign (the media buyer can only change ads that have it). Campaigns without it are counted in the run log but not saved. The ad account must be billed in EGP.
6. **WhatsApp.** Set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_VERIFY_TOKEN`. In the Meta app, subscribe `/webhook/whatsapp` to `messages`.
7. **Comments.** Subscribe `/webhook/social-comments` to Page `feed` and Instagram `comments`, with the same verify token, and subscribe each Page to the app.
8. **`META_APP_SECRET`.** With it, every delivery must carry Meta's signature. Without it, anyone who finds the address can send fake messages, so set it before going live.
9. **TikTok.** Set `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and `TIKTOK_REDIRECT_URI` (public https address + `/api/integrations/tiktok/callback`, registered in the TikTok app), then press **اربط تيك توك** in the dashboard's project settings. The backend stores the token encrypted and renews it before its 24 hours end; the workflows ask `GET /api/integrations/tiktok/token` each time, so n8n holds no TikTok token. If the connection ends, posts wait with the reason "Connect TikTok again". One account covers all projects; projects with another handle are skipped. Public posts need TikTok's app audit.
10. Set `DEMO_MODE=false`, run `docker compose up -d`, and test one post, one message and one comment.

### Owner alerts are free (the 24-hour window)

WhatsApp delivers free text only to a phone that wrote to the business number in the last 24 hours. Replies to customers are always inside that window. Owner alerts (needs a person, deal ready, store order, Friday report) no longer call Meta from n8n: wf-03, wf-04 and wf-06 send them to the backend (`POST /api/owner-alerts`, service token), which:

- sends free text when the owner's phone wrote to the bot number in the last 24 hours;
- otherwise keeps the alert, puts a "التنبيهات مستنية رسالة منك" notice on the dashboard, and delivers every waiting alert (compact) the moment the owner writes;
- always shows it in the dashboard notifications.

**The owner sends any message (e.g. "صباح الخير") from his alert phone to the bot number once a day.** The bot recognises his number (any project's deal, escalation or Friday report phone, or `OWNER_PHONE`) and answers with his waiting alerts or a short status, never the sales flow; no lead is saved for him. `WHATSAPP_ALERT_TEMPLATE` is optional and paid per message; when set, it is used only when the window is closed. The voice note follows the Friday report only when the text went out right away.

### Competitor radar

The backend (not n8n) searches with Gemini + Google Search every Saturday from 10:00 Cairo, and when the owner presses "دوّر دلوقتي" on the competitors screen. Two searches per run, at most one manual run per 6 hours. `COMPETITOR_RADAR=off` keeps only the button. With the free key, Google may refuse search (429); the screen then says so in Arabic and it retries the next day.

### Optional variables

| Variable | Use |
| --- | --- |
| `META_GRAPH_VERSION` | Graph API version for every call, default `v26.0` |
| `META_APP_SECRET` | Signature check on both Meta webhooks |
| `PUBLIC_MEDIA_BASE_URL` | Turns stored `/media/...` paths into public addresses |
| `WHATSAPP_ALERT_TEMPLATE`, `WHATSAPP_ALERT_TEMPLATE_LANG` | Optional, paid: template for owner alerts when the owner has not written in 24 hours (backend only) |
| `OWNER_PHONE` | Also counts as the owner's number for the bot (wf-03) |

These must also be listed under the `workflows` service in `docker-compose.yml`, otherwise n8n does not see them.
