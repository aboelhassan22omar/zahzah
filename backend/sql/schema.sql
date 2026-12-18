-- ==============================================================================
-- Autonomous Multi-Project Growth Engine & Private Marketing Command Center
-- PostgreSQL 16+ Idempotent Schema (compatible with Docker Postgres & Supabase)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Owner Profile (single-owner private command center)
CREATE TABLE IF NOT EXISTS owner_profile (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    preferred_locale TEXT NOT NULL DEFAULT 'ar',
    bootstrap_email TEXT, -- last OWNER_EMAIL applied from .env (see backend/src/auth/owner.ts)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Projects (Pocket Pager, Nile Roast Coffee, and future ventures)
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES owner_profile(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    name_ar TEXT,
    industry TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'Egypt',
    currency TEXT NOT NULL DEFAULT 'EGP',
    brand_color TEXT NOT NULL DEFAULT '#0EA5E9',
    whatsapp_number TEXT,
    deal_alert_phone TEXT,
    escalation_phone TEXT,
    typing_delay_min_sec INT NOT NULL DEFAULT 4,
    typing_delay_max_sec INT NOT NULL DEFAULT 11,
    daily_posts_target INT NOT NULL DEFAULT 2,
    daily_videos_target INT NOT NULL DEFAULT 1,
    avg_deal_value_egp NUMERIC(12, 2) NOT NULL DEFAULT 1500.00,
    public_price_summary TEXT,
    brand_voice_rules TEXT,
    weekly_digest_phone TEXT,
    auto_learned_best_hook TEXT,
    fb_page_id TEXT,
    fb_page_url TEXT,
    ig_account_id TEXT,
    ig_profile_url TEXT,
    tiktok_handle TEXT,
    tiktok_profile_url TEXT,
    posting_cadence_per_day INT NOT NULL DEFAULT 3 CHECK (posting_cadence_per_day BETWEEN 1 AND 5),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Daily Analytics Snapshots (per project, platform, day)
CREATE TABLE IF NOT EXISTS daily_analytics_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'tiktok')),
    snapshot_date DATE NOT NULL,
    views INT NOT NULL DEFAULT 0,
    reach INT NOT NULL DEFAULT 0,
    followers INT NOT NULL DEFAULT 0,
    followers_delta INT NOT NULL DEFAULT 0,
    engagement INT NOT NULL DEFAULT 0,
    clicks INT NOT NULL DEFAULT 0,
    whatsapp_clicks INT NOT NULL DEFAULT 0,
    spend_egp NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    UNIQUE (project_id, platform, snapshot_date)
);

-- 4. Content Posts (organic + boosted AI-generated and scheduled posts)
CREATE TABLE IF NOT EXISTS content_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'tiktok')),
    media_type TEXT NOT NULL CHECK (media_type IN ('image', 'short_video', 'carousel')),
    title TEXT NOT NULL,
    caption TEXT NOT NULL,
    hashtags TEXT[] NOT NULL DEFAULT '{}',
    cta_text TEXT,
    asset_url TEXT,
    platform_url TEXT,
    generator_stack TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'failed')),
    approval_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (approval_status IN ('pending_review', 'approved', 'regenerating', 'rejected', 'regenerated')),
    revision_note TEXT,
    visual_headline TEXT,
    visual_style TEXT,
    video_duration_sec INT,
    video_scenes TEXT[],
    copy_version INT NOT NULL DEFAULT 1, -- bumped on regeneration so a late render cannot overwrite a newer one
    is_boosted BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_for TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    views INT NOT NULL DEFAULT 0,
    reach INT NOT NULL DEFAULT 0,
    likes INT NOT NULL DEFAULT 0,
    comments INT NOT NULL DEFAULT 0,
    shares INT NOT NULL DEFAULT 0,
    saves INT NOT NULL DEFAULT 0,
    clicks INT NOT NULL DEFAULT 0,
    external_post_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Paid Ad Campaigns (Meta boosted posts + Click-to-WhatsApp + TikTok)
CREATE TABLE IF NOT EXISTS paid_ad_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'tiktok')),
    campaign_name TEXT NOT NULL,
    post_id UUID NULL REFERENCES content_posts(id) ON DELETE SET NULL,
    objective TEXT NOT NULL CHECK (objective IN ('whatsapp_leads', 'reach', 'engagement', 'traffic')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
    is_boosted_post BOOLEAN NOT NULL DEFAULT FALSE,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    daily_budget_egp NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_spend_egp NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    impressions INT NOT NULL DEFAULT 0,
    reach INT NOT NULL DEFAULT 0,
    clicks INT NOT NULL DEFAULT 0,
    whatsapp_leads INT NOT NULL DEFAULT 0,
    performance_notes TEXT,
    external_campaign_id TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. WhatsApp Leads (Click-to-WhatsApp + deterministic menu + Claude AI replies)
CREATE TABLE IF NOT EXISTS whatsapp_leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ad_campaign_id UUID NULL REFERENCES paid_ad_campaigns(id) ON DELETE SET NULL,
    customer_name TEXT,
    phone TEXT NOT NULL,
    source_ad_name TEXT,
    menu_selection TEXT NOT NULL CHECK (menu_selection IN ('1', '2', '3', 'free_text')),
    last_message TEXT,
    ai_reply_summary TEXT,
    handled_by TEXT NOT NULL DEFAULT 'menu_bot' CHECK (handled_by IN ('menu_bot', 'claude_ai', 'owner_manual')),
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'qualified', 'demo_booked', 'won', 'lost')),
    needs_human BOOLEAN NOT NULL DEFAULT FALSE,
    human_reason TEXT,
    deal_ready BOOLEAN NOT NULL DEFAULT FALSE,
    deal_alert_sent_to TEXT,
    business_type TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Automation Runs (n8n workflow execution audit log)
CREATE TABLE IF NOT EXISTS automation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NULL REFERENCES projects(id) ON DELETE SET NULL,
    workflow_name TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('success', 'warning', 'failed', 'demo')),
    items_processed INT NOT NULL DEFAULT 0,
    summary TEXT, -- one plain sentence shown on the dashboard
    error_message TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ
);

-- 8. Owner Notification Center (content buffer, regenerations, human handoffs, deals)
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NULL REFERENCES projects(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('content_regenerated', 'human_handoff', 'deal_closed', 'buffer_ready')),
    title TEXT NOT NULL,
    title_ar TEXT,
    message TEXT NOT NULL,
    message_ar TEXT,
    target_tab TEXT, -- dashboard tab to open; NULL = derived from type
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Competitor Intelligence & Gap Analysis
CREATE TABLE IF NOT EXISTS competitors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    name_ar TEXT,
    platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'tiktok', 'website')),
    profile_url TEXT,
    their_strengths TEXT NOT NULL,
    our_advantage TEXT NOT NULL,
    recommended_upgrades TEXT NOT NULL,
    top_viral_video_title TEXT,
    top_viral_views INT NOT NULL DEFAULT 0,
    profile JSONB NOT NULL DEFAULT '{}'::jsonb, -- rich CompetitorProfile fields (bilingual lists, viral video, upgrades)
    analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Weekly Executive Reports & Voice Digests
CREATE TABLE IF NOT EXISTS weekly_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    week_start DATE NOT NULL,
    week_end DATE NOT NULL,
    summary_en TEXT NOT NULL,
    summary_ar TEXT NOT NULL,
    voice_script_ar TEXT,
    top_video_title TEXT,
    auto_learned_hook TEXT,
    competitor_summary TEXT,
    total_views INT NOT NULL DEFAULT 0,
    total_leads INT NOT NULL DEFAULT 0,
    total_spend_egp NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    sent_to_phone TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Workflow Settings (dashboard pause switch, read by every n8n workflow first)
CREATE TABLE IF NOT EXISTS workflow_settings (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO workflow_settings (id, filename) VALUES
    ('wf-01', '01-daily-content-autopost.json'),
    ('wf-02', '02-social-and-ads-metrics-sync.json'),
    ('wf-03', '03-whatsapp-24-7-autoresponder.json'),
    ('wf-04', '04-comment-to-dm-and-weekly-digest.json'),
    ('wf-05', '05-media-buyer.json'),
    ('wf-06', '06-messenger-instagram-dm.json')
ON CONFLICT (id) DO NOTHING;

-- 12. One-time data steps that already ran (demo seed). Never edit by hand.
CREATE TABLE IF NOT EXISTS data_migrations (
    id TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Connected accounts whose tokens expire (TikTok). Tokens are AES-GCM encrypted by the backend.
CREATE TABLE IF NOT EXISTS integration_tokens (
    provider TEXT PRIMARY KEY CHECK (provider IN ('tiktok')),
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    refresh_expires_at TIMESTAMPTZ,
    account_id TEXT,
    account_name TEXT,
    scope TEXT,
    seed_fingerprint TEXT, -- which TIKTOK_REFRESH_TOKEN from .env started it, if any
    last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. WhatsApp conversations: what each customer wrote and what we answered, so the reply bot
--     continues the conversation instead of starting over with every message.
CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS whatsapp_messages_thread ON whatsapp_messages (project_id, phone, created_at DESC);

-- 14. Media buyer: the ad changes it suggests, and what happened to each one.
CREATE TABLE IF NOT EXISTS media_buyer_actions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    campaign_id UUID NULL REFERENCES paid_ad_campaigns(id) ON DELETE CASCADE,
    post_id UUID NULL REFERENCES content_posts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('scale_up', 'scale_down', 'pause', 'boost_post', 'new_creative')),
    status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'applied', 'dismissed', 'failed')),
    action_key TEXT NOT NULL, -- 'ad:<campaign id>' or 'post:<post id>': one open action per ad or post
    title TEXT NOT NULL, -- Arabic
    reason TEXT NOT NULL, -- Arabic
    current_daily_egp NUMERIC(12, 2),
    proposed_daily_egp NUMERIC(12, 2),
    automatic BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    applied_at TIMESTAMPTZ,
    error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS media_buyer_actions_one_open
    ON media_buyer_actions (project_id, action_key) WHERE status IN ('proposed', 'approved');
CREATE INDEX IF NOT EXISTS media_buyer_actions_recent ON media_buyer_actions (created_at DESC);

-- ==============================================================================
-- Idempotent Column Upgrades (safe when applying schema.sql to existing DBs)
-- ==============================================================================
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deal_alert_phone TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS escalation_phone TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS typing_delay_min_sec INT NOT NULL DEFAULT 4;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS typing_delay_max_sec INT NOT NULL DEFAULT 11;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS daily_posts_target INT NOT NULL DEFAULT 2;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS daily_videos_target INT NOT NULL DEFAULT 1;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS avg_deal_value_egp NUMERIC(12, 2) NOT NULL DEFAULT 1500.00;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS public_price_summary TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS brand_voice_rules TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS weekly_digest_phone TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS auto_learned_best_hook TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS fb_page_url TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS ig_profile_url TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS tiktok_profile_url TEXT;
-- What the reply bot may say about the product: one fact per line, written by the owner.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS sales_facts TEXT;
-- Brand kit: one fixed look for every post and video of the project.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS brand_accent TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS brand_style TEXT NOT NULL DEFAULT 'deep'
    CHECK (brand_style IN ('flood', 'deep', 'paper'));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS media_buyer_mode TEXT NOT NULL DEFAULT 'suggest'
    CHECK (media_buyer_mode IN ('off', 'suggest', 'auto'));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS ad_monthly_budget_egp NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (ad_monthly_budget_egp >= 0);
-- The project's online store (https://...). Its catalog feeds the bot; links to it are allowed in replies and posts.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS store_url TEXT;

ALTER TABLE owner_profile ADD COLUMN IF NOT EXISTS bootstrap_email TEXT;

ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS hashtags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS saves INT NOT NULL DEFAULT 0;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending_review';
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS revision_note TEXT;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS platform_url TEXT;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS visual_headline TEXT;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS visual_style TEXT;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS video_duration_sec INT;
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS video_scenes TEXT[];
ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS copy_version INT NOT NULL DEFAULT 1;

-- Databases created before the approval workflow have no CHECK here; older ones lack 'regenerating'.
ALTER TABLE content_posts DROP CONSTRAINT IF EXISTS content_posts_approval_status_check;
ALTER TABLE content_posts ADD CONSTRAINT content_posts_approval_status_check
    CHECK (approval_status IN ('pending_review', 'approved', 'regenerating', 'rejected', 'regenerated'));

ALTER TABLE whatsapp_leads ADD COLUMN IF NOT EXISTS needs_human BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE whatsapp_leads ADD COLUMN IF NOT EXISTS human_reason TEXT;
ALTER TABLE whatsapp_leads ADD COLUMN IF NOT EXISTS deal_ready BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE whatsapp_leads ADD COLUMN IF NOT EXISTS deal_alert_sent_to TEXT;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_tab TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS name_ar TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS profile JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE automation_runs ADD COLUMN IF NOT EXISTS summary TEXT;
-- workflow_name is the JSON filename; early rows were stored without the extension.
UPDATE automation_runs SET workflow_name = workflow_name || '.json'
    WHERE workflow_name ~ '^0[1-4]-' AND workflow_name NOT LIKE '%.json';

-- ==============================================================================
-- Indexes for Dashboard & Automation Queries
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_daily_snapshots_project_date
    ON daily_analytics_snapshots (project_id, snapshot_date DESC);

CREATE INDEX IF NOT EXISTS idx_content_posts_project_status
    ON content_posts (project_id, status);

CREATE INDEX IF NOT EXISTS idx_content_posts_project_approval
    ON content_posts (project_id, approval_status, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_content_posts_project_created
    ON content_posts (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_paid_campaigns_project_status
    ON paid_ad_campaigns (project_id, status);

CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_project_status
    ON whatsapp_leads (project_id, status);

CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_project_alerts
    ON whatsapp_leads (project_id, needs_human, deal_ready);

CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_project_created
    ON whatsapp_leads (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_runs_project_status
    ON automation_runs (project_id, status);

CREATE INDEX IF NOT EXISTS idx_automation_runs_workflow_started
    ON automation_runs (workflow_name, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_project_read_created
    ON notifications (project_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_competitors_project_analyzed
    ON competitors (project_id, analyzed_at DESC);

CREATE INDEX IF NOT EXISTS idx_weekly_reports_project_week
    ON weekly_reports (project_id, week_end DESC);

-- Project library (owner, 2026-12-09): photos and videos the owner uploads.
--   product: real photos of the products; the WhatsApp and Messenger bot sends them when a customer
--            asks to see them ("صور على الطبيعة"). label = which product it shows.
--   style:   references for the look of posts and videos. note = what to take from it.
-- The file lives in the media volume as file_name and is served at /media/<file_name>.
CREATE TABLE IF NOT EXISTS library_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('product', 'style')),
    media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
    file_name TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT '',
    note TEXT,
    size_bytes BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_library_items_project_kind
    ON library_items (project_id, kind, created_at DESC);

-- Online store link (2026-12-11): the catalog read from the project's store (store_url), every 30 minutes.
--   catalog: products (name, price in EGP, colours, options, material, link, photos), shipping and payment.
--   derived_price_summary: the price line made from it; it fills projects.public_price_summary while the
--   owner left that empty (and follows the catalog as long as nobody edited it).
CREATE TABLE IF NOT EXISTS store_catalogs (
    project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    store_url TEXT NOT NULL,
    catalog JSONB,
    product_count INT NOT NULL DEFAULT 0,
    derived_price_summary TEXT,
    synced_at TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error TEXT
);

-- Orders placed on the online store, sent by the store to POST /api/integrations/store/orders.
-- One row per order number and project: a repeated delivery changes nothing and alerts nobody.
CREATE TABLE IF NOT EXISTS store_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL,
    placed_at TIMESTAMPTZ NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    governorate TEXT,
    city TEXT,
    address TEXT,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtotal_egp NUMERIC(12, 2) NOT NULL DEFAULT 0,
    shipping_egp NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_egp NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_egp NUMERIC(12, 2) NOT NULL DEFAULT 0,
    payment_method TEXT,
    notes TEXT,
    admin_url TEXT,
    alert_sent_to TEXT,
    alert_error TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, order_number)
);

CREATE INDEX IF NOT EXISTS idx_store_orders_project_received
    ON store_orders (project_id, received_at DESC);

-- Owner alerts on WhatsApp without paid templates (owner, 2026-12-12: no card, nothing paid).
-- WhatsApp delivers free text only to a phone that wrote to the bot number in the last 24 hours. So every
-- owner alert (store order, customer needs you, deal ready, Friday report) is written here first: sent at
-- once while the owner's window is open, else kept pending and delivered together the moment the owner
-- sends any message to the bot number. It is also on the dashboard (notifications / weekly reports).
CREATE TABLE IF NOT EXISTS owner_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NULL REFERENCES projects(id) ON DELETE CASCADE,
    phone TEXT NOT NULL, -- +20…, the project's alert phone or OWNER_PHONE
    kind TEXT NOT NULL CHECK (kind IN ('store_order', 'needs_human', 'deal_ready', 'weekly_digest', 'other')),
    body TEXT NOT NULL, -- the full alert, Egyptian Arabic
    short_body TEXT, -- one or two lines for the pending summary
    ref_id UUID NULL, -- weekly_reports.id for a Friday report: marked sent when it is delivered
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivered_at TIMESTAMPTZ,
    delivered_via TEXT CHECK (delivered_via IN ('direct', 'template', 'owner_reply')),
    last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_owner_alerts_pending ON owner_alerts (phone, created_at) WHERE delivered_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_owner_alerts_recent ON owner_alerts (created_at DESC);

-- When each owner phone last wrote to the bot number (opens WhatsApp's free 24-hour window).
CREATE TABLE IF NOT EXISTS owner_contacts (
    phone TEXT PRIMARY KEY, -- +20…
    last_inbound_at TIMESTAMPTZ NOT NULL,
    last_text TEXT,
    nudged_at TIMESTAMPTZ -- last dashboard reminder "send any message so the alerts reach you"
);

-- Competitor radar (owner, 2026-12-12: "هو اللي يدور على النت على المنافسين"): Gemini with Google Search
-- finds the project's competitors and their best posts by itself, weekly and on demand.
--   competitors.source = 'radar' for rows it found ('owner' = added by hand); source_urls = where it read it.
--   competitors.profile.radarPosts = their best posts: url, title, views only when a source states it.
--   competitor_radar = one row per project: the "winning patterns" the content generator reads
--   (backend/src/intel/competitorRadar.ts getWinningPatterns), the sources, and when it last ran.
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS source_urls JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS competitor_radar (
    project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    patterns JSONB, -- WinningPatterns (hooks, formats, angles, offers, ctas, avoid, summaryAr)
    sources JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{url, title}] from Google Search
    searched_at TIMESTAMPTZ, -- last run that produced results
    last_attempt_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'never' CHECK (status IN ('never', 'running', 'done', 'partial', 'failed')),
    error TEXT,
    searches_used INT NOT NULL DEFAULT 0
);

-- Bot reply switch (owner, 2026-12-18: "ما يكتبش حاجة لحد ما انا اديله بيرميشن"). One row per project and channel:
--   off   = the bot prepares nothing; every customer message goes to the owner;
--   draft = the bot prepares the reply and keeps it in bot_drafts, nothing is sent to the customer (default);
--   live  = the bot answers by itself (only the routine questions: the rest still goes to the owner).
-- A missing row means draft. Undo: database/migrations/2026-12-18-autopilot.down.sql
CREATE TABLE IF NOT EXISTS bot_reply_modes (
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'messenger', 'instagram', 'tiktok')),
    mode TEXT NOT NULL DEFAULT 'draft' CHECK (mode IN ('off', 'draft', 'live')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, channel)
);
-- Replies the bot prepared but did not send (draft mode). message_id makes a repeated delivery one draft.
CREATE TABLE IF NOT EXISTS bot_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    message_id TEXT NOT NULL,
    phone TEXT,
    incoming TEXT NOT NULL,
    reply_text TEXT NOT NULL,
    category TEXT NOT NULL,
    needs_human BOOLEAN NOT NULL DEFAULT FALSE,
    human_reason TEXT,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'used', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, channel, message_id)
);
CREATE INDEX IF NOT EXISTS idx_bot_drafts_recent ON bot_drafts (project_id, created_at DESC);

-- Insights jobs (competitor scout, ads report, daily report): read-only, per workspace.
--   autopilot_records = small JSON records keyed per workspace (scout results, reports, deliveries, incidents);
--     the primary key is the idempotency key, so a retry or a restart never makes a second one.
--   autopilot_quota = free provider credits per period, shared by every workspace (Tavily: one free cap).
--   autopilot_audit = who did what, append only.
CREATE TABLE IF NOT EXISTS autopilot_records (
    workspace TEXT NOT NULL,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (workspace, kind, key)
);
CREATE TABLE IF NOT EXISTS autopilot_quota (
    provider TEXT NOT NULL,
    period TEXT NOT NULL,
    used INT NOT NULL DEFAULT 0,
    cap INT NOT NULL,
    PRIMARY KEY (provider, period)
);
CREATE TABLE IF NOT EXISTS autopilot_audit (
    id BIGSERIAL PRIMARY KEY,
    workspace TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    detail JSONB NOT NULL DEFAULT '{}'::jsonb,
    at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_autopilot_audit_recent ON autopilot_audit (workspace, at DESC);
