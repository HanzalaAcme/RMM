SELECT pg_advisory_xact_lock(hashtext(current_schema() || '.rmm-employee-audit'));

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_name_snapshot TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_role TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS correlation_id TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS details_json TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'workflow';
ALTER TABLE auth_events ADD COLUMN IF NOT EXISTS actor_name_snapshot TEXT;
ALTER TABLE auth_events ADD COLUMN IF NOT EXISTS actor_role TEXT;

CREATE INDEX IF NOT EXISTS idx_rmm_audit_employee_created ON audit_logs (tenant_id, actor_user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_rmm_staff_auth_created ON auth_events (tenant_id, created_at DESC, id DESC) WHERE actor_type = 'staff';

CREATE OR REPLACE FUNCTION rmm_audit_snapshot(snapshot jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(jsonb_object_agg(entry.key,
    CASE
      WHEN entry.value = 'null'::jsonb THEN entry.value
      WHEN entry.key ~* '(password|token|secret|credential|hash|salt|api.?key|private.?key|email|phone|address|birth|passport|salary|ctc|compensation|base_amount|allowance|benefit|blob|storage|payload|content|body|signature|(^|_)url($|_)|(^|_)link($|_))'
        THEN to_jsonb('[redacted]'::text)
      WHEN entry.key ~* '(_json|_html|_base64)$' OR jsonb_typeof(entry.value) IN ('object', 'array')
        THEN to_jsonb('[structured value changed]'::text)
      WHEN jsonb_typeof(entry.value) = 'string' AND length(entry.value #>> '{}') > 2000
        THEN to_jsonb(left(entry.value #>> '{}', 2000) || '…')
      ELSE entry.value
    END
  ), '{}'::jsonb)
  FROM jsonb_each(snapshot) AS entry;
$$;

CREATE OR REPLACE FUNCTION rmm_capture_employee_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  context jsonb := NULLIF(current_setting('rmm.employee_audit_context', true), '')::jsonb;
  prior jsonb;
  next_value jsonb;
  row_data jsonb;
  changed jsonb;
  tenant_value bigint;
  entity_value bigint;
BEGIN
  IF context IS NULL OR context->>'actor_user_id' IS NULL THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN prior := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN next_value := to_jsonb(NEW); END IF;
  row_data := COALESCE(next_value, prior);
  tenant_value := COALESCE(NULLIF(row_data->>'tenant_id', '')::bigint, (context->>'tenant_id')::bigint);
  IF tenant_value IS DISTINCT FROM (context->>'tenant_id')::bigint THEN RETURN NULL; END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(entry.key, entry.value) INTO changed
    FROM jsonb_each(next_value) AS entry
    WHERE entry.key NOT IN ('updated_at', 'last_activity_at')
      AND entry.value IS DISTINCT FROM prior->entry.key;
    IF changed IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(entry.key, entry.value) INTO prior
    FROM jsonb_each(prior) AS entry WHERE changed ? entry.key;
    next_value := changed;
  END IF;

  entity_value := COALESCE(
    (row_data->>'id')::bigint, (row_data->>'user_id')::bigint,
    (row_data->>'interview_id')::bigint, (row_data->>'company_id')::bigint,
    (row_data->>'candidate_id')::bigint, tenant_value
  );

  INSERT INTO audit_logs (
    tenant_id, entity, entity_id, action, actor_user_id, actor_name_snapshot,
    actor_role, correlation_id, before_json, after_json, details_json, source, created_at
  ) VALUES (
    tenant_value, TG_TABLE_NAME, entity_value,
    CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END,
    (context->>'actor_user_id')::bigint, context->>'actor_name', context->>'actor_role',
    context->>'correlation_id',
    CASE WHEN prior IS NOT NULL THEN rmm_audit_snapshot(prior)::text END,
    CASE WHEN next_value IS NOT NULL THEN rmm_audit_snapshot(next_value)::text END,
    jsonb_strip_nulls(jsonb_build_object('method', context->>'method',
      'acting_as_user_id', context->'acting_as_user_id', 'acting_as_name', context->>'acting_as_name'))::text,
    'record_change',
    to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  relation record;
BEGIN
  FOR relation IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> ALL (ARRAY[
      'audit_logs', 'auth_events', 'user_sessions', 'refresh_tokens', 'token_revocations',
      'client_portal_tokens', 'security_rate_limits', 'idempotency_keys',
      'outbox_events', 'webhook_receipts', 'provider_call_logs', 'ai_request_logs',
      'notification_deliveries', 'vector_index_documents', 'embedding_refresh_jobs',
      'candidate_feature_snapshots', 'requisition_feature_profiles', 'analytics_projection_runs', 'analytics_pipeline_daily'
    ])
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger AS trigger
      JOIN pg_class AS target ON target.oid = trigger.tgrelid
      WHERE trigger.tgname = 'rmm_employee_change'
        AND target.relnamespace = to_regnamespace(current_schema())
        AND target.relname = relation.tablename
    ) THEN
      EXECUTE format('CREATE TRIGGER rmm_employee_change AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION %I.rmm_capture_employee_change()',
        current_schema(), relation.tablename, current_schema());
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE VIEW rmm_audit_events AS
  SELECT id, tenant_id, entity, entity_id, action, actor_user_id, actor_name_snapshot,
    actor_role, correlation_id, before_json, after_json, details_json, source, created_at
  FROM audit_logs
  UNION ALL
  SELECT -id, tenant_id, 'Staff authentication', COALESCE(user_id, 0), event_type, user_id, actor_name_snapshot,
    actor_role, correlation_id, NULL, NULL,
    jsonb_strip_nulls(jsonb_build_object('result', auth_result, 'provider', provider,
      'acting_as_user_id', details_json::jsonb->'target_user_id',
      'previous_target_user_id', details_json::jsonb->'previous_target_user_id'))::text,
    'authentication', created_at
  FROM auth_events
  WHERE actor_type = 'staff' AND NOT (event_type = 'login.success' AND provider = 'super-admin-impersonation');
