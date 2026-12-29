export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type DeliveryStatus =
  | 'pending'
  | 'delivering'
  | 'delivered'
  | 'retrying'
  | 'dead_letter';

export type ChaosMode =
  | 'healthy'
  | 'error_500'
  | 'rate_limit_429'
  | 'high_latency'
  | 'timeout'
  | 'flaky'
  | 'schema_strict';

export interface EndpointRecord {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  url: string;
  secret: string;
  subscribed_events: string[];
  enabled: boolean;
  rate_limit_per_min: number;
  circuit_state: CircuitState;
  consecutive_failures: number;
  circuit_opened_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventRecord {
  id: string;
  tenant_id: string;
  event_type: string;
  idempotency_key: string | null;
  payload: Record<string, unknown>;
  source: string;
  created_at: string;
}

export interface DeliveryRecord {
  id: string;
  tenant_id: string;
  event_id: string;
  endpoint_id: string;
  event_type: string;
  endpoint_name?: string;
  endpoint_url?: string;
  endpoint_slug?: string;
  status: DeliveryStatus;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string | null;
  last_status_code: number | null;
  last_latency_ms: number | null;
  last_error: string | null;
  last_response_body: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DeliveryAttemptRecord {
  id: string;
  delivery_id: string;
  endpoint_id: string;
  attempt_number: number;
  status_code: number | null;
  latency_ms: number;
  success: boolean;
  error_message: string | null;
  response_body: string | null;
  request_headers: Record<string, string>;
  signature_valid: boolean | null;
  backoff_ms: number | null;
  created_at: string;
}

export interface ChaosTargetConfig {
  slug: string;
  name: string;
  mode: ChaosMode;
  latency_ms: number;
  failure_rate: number;
  retry_after_sec: number;
  verify_hmac: boolean;
  updated_at: string;
}

export interface TriageReportRecord {
  id: string;
  tenant_id: string;
  mode: string;
  model: string;
  summary: string;
  confidence: number;
  analyzed_failures: number;
  clusters: unknown[];
  schema_drifts: unknown[];
  anomalies: unknown[];
  recommended_actions: unknown[];
  created_at: string;
}

export interface StreamEvent {
  type:
    | 'event.ingested'
    | 'delivery.attempt'
    | 'delivery.succeeded'
    | 'delivery.retrying'
    | 'delivery.dead_letter'
    | 'delivery.replayed'
    | 'circuit.transition'
    | 'chaos.updated'
    | 'triage.completed';
  timestamp: string;
  data: Record<string, unknown>;
}

export interface OverviewMetrics {
  window_minutes: number;
  total_events: number;
  total_deliveries: number;
  delivered_count: number;
  retrying_count: number;
  pending_count: number;
  dead_letter_count: number;
  success_rate_pct: number;
  latency_ms: {
    p50: number;
    p95: number;
    p99: number;
    avg: number;
  };
  open_circuits: number;
  queue_depth: number;
  timeseries: Array<{
    bucket: string;
    delivered: number;
    failed: number;
    avg_latency_ms: number;
  }>;
  endpoint_health: Array<{
    id: string;
    name: string;
    slug: string;
    circuit_state: CircuitState;
    consecutive_failures: number;
    delivered: number;
    failed: number;
    dlq: number;
    p95_latency_ms: number;
  }>;
}
