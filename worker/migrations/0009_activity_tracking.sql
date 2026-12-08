-- =====================================================================
-- !!! DEPLOYMENT ORDER (REQUIRED — LIVE CRM) !!!
--   1. Apply THIS migration to D1 FIRST:
--        cd worker && npx wrangler d1 migrations apply avnideep-crm-db --remote
--   2. THEN deploy the worker (npx wrangler deploy) and the frontend build.
--   If the worker is deployed before this migration, crm_call_logs pushes
--   (which now carry call_type) and /api/performance* queries will fail with
--   'no such column' — retried pushes would be dead-lettered and LOST.
--   The migration itself is ADDITIVE: existing rows are untouched and old
--   rows keep working with NULL call_type / telecaller_id.
-- =====================================================================
-- =====================================================================
-- 0009 — Telecaller Activity tracking (real-time Admin performance)
-- ADDITIVE ONLY, backward compatible. No existing data is touched.
--
--   * crm_call_logs.call_type
--       'dialer' = the CRM [Call] button opened the dialer (CALL ATTEMPT).
--       'manual' = telecaller used the "Log Call" form after a conversation.
--       NULL     = legacy rows created before this migration.
--     Only 'dialer' rows count toward CALL ATTEMPTS / UNIQUE NUMBERS DIALED.
--     Status changes NEVER create call_logs rows (anti-manipulation rule).
--
--   * crm_timeline_logs.telecaller_id
--       Telecaller user id for robust day-wise status attribution. Falls back
--       to agent_name (legacy rows) when NULL.
-- =====================================================================

ALTER TABLE crm_call_logs ADD COLUMN call_type TEXT;
ALTER TABLE crm_timeline_logs ADD COLUMN telecaller_id TEXT;

-- Day-wise activity hot paths (Admin Performance activity endpoint).
CREATE INDEX IF NOT EXISTS idx_crm_calllogs_created ON crm_call_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_crm_calllogs_tc_created ON crm_call_logs(telecaller_id, created_at);
CREATE INDEX IF NOT EXISTS idx_crm_timeline_tc_created ON crm_timeline_logs(telecaller_id, created_at);
