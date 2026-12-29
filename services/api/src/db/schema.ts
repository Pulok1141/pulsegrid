import type { DatabaseAdapter } from './adapter.js';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS endpoints (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  subscribed_events JSONB NOT NULL DEFAULT '["*"]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
  circuit_state TEXT NOT NULL DEFAULT 'CLOSED',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_endpoints_tenant_slug
  ON endpoints (tenant_id, slug);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  idempotency_key TEXT,
  payload JSONB NOT NULL,
  source TEXT NOT NULL DEFAULT 'api',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_events_tenant_idempotency
  ON events (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_events_tenant_created
  ON events (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  next_attempt_at TIMESTAMPTZ,
  last_status_code INTEGER,
  last_latency_ms INTEGER,
  last_error TEXT,
  last_response_body TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_status
  ON deliveries (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deliveries_event_id
  ON deliveries (event_id);

CREATE INDEX IF NOT EXISTS idx_deliveries_endpoint_status
  ON deliveries (endpoint_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS delivery_attempts (
  id TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status_code INTEGER,
  latency_ms INTEGER NOT NULL,
  success BOOLEAN NOT NULL,
  error_message TEXT,
  response_body TEXT,
  request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  signature_valid BOOLEAN,
  backoff_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attempts_delivery
  ON delivery_attempts (delivery_id, attempt_number ASC);

CREATE INDEX IF NOT EXISTS idx_attempts_created
  ON delivery_attempts (created_at DESC);

CREATE TABLE IF NOT EXISTS chaos_targets (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'healthy',
  latency_ms INTEGER NOT NULL DEFAULT 45,
  failure_rate DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  retry_after_sec INTEGER NOT NULL DEFAULT 2,
  verify_hmac BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS triage_reports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  model TEXT NOT NULL,
  summary TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  analyzed_failures INTEGER NOT NULL,
  clusters JSONB NOT NULL DEFAULT '[]'::jsonb,
  schema_drifts JSONB NOT NULL DEFAULT '[]'::jsonb,
  anomalies JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_triage_tenant_created
  ON triage_reports (tenant_id, created_at DESC);
`;

export async function runMigrations(db: DatabaseAdapter): Promise<void> {
  await db.exec(SCHEMA_SQL);
}
