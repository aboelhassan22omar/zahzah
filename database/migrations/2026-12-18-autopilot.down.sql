-- Undoes the 2026-12-18 additions (bot reply switch, drafts, insights jobs). Run by hand:
--   docker exec -i growth-command-database psql -U postgres -d growth_command < database/migrations/2026-12-18-autopilot.down.sql
-- Then remove the matching block at the end of database/schema.sql, or the backend makes the tables again on start.
-- Nothing else depends on these tables. Without bot_reply_modes the backend treats every channel as draft.
BEGIN;
DROP TABLE IF EXISTS autopilot_audit;
DROP TABLE IF EXISTS autopilot_quota;
DROP TABLE IF EXISTS autopilot_records;
DROP TABLE IF EXISTS bot_drafts;
DROP TABLE IF EXISTS bot_reply_modes;
COMMIT;
