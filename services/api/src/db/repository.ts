import crypto from 'node:crypto';
import type { DatabaseAdapter } from './adapter.js';
import type {
  ChaosMode,
  ChaosTargetConfig,
  CircuitState,
  DeliveryAttemptRecord,
  DeliveryRecord,
  DeliveryStatus,
  EndpointRecord,
  EventRecord,
  OverviewMetrics,
  TriageReportRecord,
} from '../types.js';

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function toNullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function mapEndpoint(row: Record<string, unknown>): EndpointRecord {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    name: String(row.name),
    slug: String(row.slug),
    url: String(row.url),
    secret: String(row.secret),
    subscribed_events: parseJson<string[]>(row.subscribed_events, ['*']),
    enabled: Boolean(row.enabled),
    rate_limit_per_min: Number(row.rate_limit_per_min),
    circuit_state: String(row.circuit_state) as CircuitState,
    consecutive_failures: Number(row.consecutive_failures),
    circuit_opened_at: toNullableIso(row.circuit_opened_at),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

function mapEvent(row: Record<string, unknown>): EventRecord {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    event_type: String(row.event_type),
    idempotency_key: row.idempotency_key ? String(row.idempotency_key) : null,
    payload: parseJson<Record<string, unknown>>(row.payload, {}),
    source: String(row.source ?? 'api'),
    created_at: toIso(row.created_at),
  };
}

function mapDelivery(row: Record<string, unknown>): DeliveryRecord {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    event_id: String(row.event_id),
    endpoint_id: String(row.endpoint_id),
    event_type: String(row.event_type),
    endpoint_name: row.endpoint_name ? String(row.endpoint_name) : undefined,
    endpoint_url: row.endpoint_url ? String(row.endpoint_url) : undefined,
    endpoint_slug: row.endpoint_slug ? String(row.endpoint_slug) : undefined,
    status: String(row.status) as DeliveryStatus,
    attempt_count: Number(row.attempt_count),
    max_attempts: Number(row.max_attempts),
    next_attempt_at: toNullableIso(row.next_attempt_at),
    last_status_code:
      row.last_status_code === null || row.last_status_code === undefined
        ? null
        : Number(row.last_status_code),
    last_latency_ms:
      row.last_latency_ms === null || row.last_latency_ms === undefined
        ? null
        : Number(row.last_latency_ms),
    last_error: row.last_error ? String(row.last_error) : null,
    last_response_body: row.last_response_body ? String(row.last_response_body) : null,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
    completed_at: toNullableIso(row.completed_at),
  };
}

function mapAttempt(row: Record<string, unknown>): DeliveryAttemptRecord {
  return {
    id: String(row.id),
    delivery_id: String(row.delivery_id),
    endpoint_id: String(row.endpoint_id),
    attempt_number: Number(row.attempt_number),
    status_code:
      row.status_code === null || row.status_code === undefined
        ? null
        : Number(row.status_code),
    latency_ms: Number(row.latency_ms),
    success: Boolean(row.success),
    error_message: row.error_message ? String(row.error_message) : null,
    response_body: row.response_body ? String(row.response_body) : null,
    request_headers: parseJson<Record<string, string>>(row.request_headers, {}),
    signature_valid:
      row.signature_valid === null || row.signature_valid === undefined
        ? null
        : Boolean(row.signature_valid),
    backoff_ms:
      row.backoff_ms === null || row.backoff_ms === undefined
        ? null
        : Number(row.backoff_ms),
    created_at: toIso(row.created_at),
  };
}

function mapChaosTarget(row: Record<string, unknown>): ChaosTargetConfig {
  return {
    slug: String(row.slug),
    name: String(row.name),
    mode: String(row.mode) as ChaosMode,
    latency_ms: Number(row.latency_ms),
    failure_rate: Number(row.failure_rate),
    retry_after_sec: Number(row.retry_after_sec),
    verify_hmac: Boolean(row.verify_hmac),
    updated_at: toIso(row.updated_at),
  };
}

function mapTriageReport(row: Record<string, unknown>): TriageReportRecord {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    mode: String(row.mode),
    model: String(row.model),
    summary: String(row.summary),
    confidence: Number(row.confidence),
    analyzed_failures: Number(row.analyzed_failures),
    clusters: parseJson<unknown[]>(row.clusters, []),
    schema_drifts: parseJson<unknown[]>(row.schema_drifts, []),
    anomalies: parseJson<unknown[]>(row.anomalies, []),
    recommended_actions: parseJson<unknown[]>(row.recommended_actions, []),
    created_at: toIso(row.created_at),
  };
}

export class PulseGridRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  // ---------- Endpoints ----------

  async listEndpoints(tenantId: string): Promise<EndpointRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM endpoints WHERE tenant_id = $1 ORDER BY created_at ASC`,
      [tenantId],
    );
    return res.rows.map(mapEndpoint);
  }

  async getEndpointById(id: string): Promise<EndpointRecord | null> {
    const res = await this.db.query(`SELECT * FROM endpoints WHERE id = $1`, [id]);
    return res.rows[0] ? mapEndpoint(res.rows[0]) : null;
  }

  async getEndpointBySlug(tenantId: string, slug: string): Promise<EndpointRecord | null> {
    const res = await this.db.query(
      `SELECT * FROM endpoints WHERE tenant_id = $1 AND slug = $2`,
      [tenantId, slug],
    );
    return res.rows[0] ? mapEndpoint(res.rows[0]) : null;
  }

  async createEndpoint(input: {
    id?: string;
    tenant_id: string;
    name: string;
    slug: string;
    url: string;
    secret?: string;
    subscribed_events: string[];
    rate_limit_per_min?: number;
  }): Promise<EndpointRecord> {
    const id = input.id ?? `ep_${crypto.randomBytes(6).toString('hex')}`;
    const secret =
      input.secret ?? `whsec_${crypto.randomBytes(20).toString('hex')}`;
    const res = await this.db.query(
      `INSERT INTO endpoints (id, tenant_id, name, slug, url, secret, subscribed_events, rate_limit_per_min)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       RETURNING *`,
      [
        id,
        input.tenant_id,
        input.name,
        input.slug,
        input.url,
        secret,
        JSON.stringify(input.subscribed_events),
        input.rate_limit_per_min ?? 120,
      ],
    );
    return mapEndpoint(res.rows[0]);
  }

  async updateEndpoint(
    id: string,
    patch: Partial<{
      name: string;
      url: string;
      subscribed_events: string[];
      enabled: boolean;
      rate_limit_per_min: number;
      secret: string;
    }>,
  ): Promise<EndpointRecord | null> {
    const existing = await this.getEndpointById(id);
    if (!existing) return null;

    const res = await this.db.query(
      `UPDATE endpoints
       SET name = $2,
           url = $3,
           subscribed_events = $4::jsonb,
           enabled = $5,
           rate_limit_per_min = $6,
           secret = $7,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.name ?? existing.name,
        patch.url ?? existing.url,
        JSON.stringify(patch.subscribed_events ?? existing.subscribed_events),
        patch.enabled ?? existing.enabled,
        patch.rate_limit_per_min ?? existing.rate_limit_per_min,
        patch.secret ?? existing.secret,
      ],
    );
    return res.rows[0] ? mapEndpoint(res.rows[0]) : null;
  }

  async updateEndpointCircuit(
    id: string,
    state: CircuitState,
    consecutiveFailures: number,
    openedAt: string | null,
  ): Promise<EndpointRecord | null> {
    const res = await this.db.query(
      `UPDATE endpoints
       SET circuit_state = $2,
           consecutive_failures = $3,
           circuit_opened_at = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, state, consecutiveFailures, openedAt],
    );
    return res.rows[0] ? mapEndpoint(res.rows[0]) : null;
  }

  async deleteEndpoint(id: string): Promise<boolean> {
    const res = await this.db.query(`DELETE FROM endpoints WHERE id = $1`, [id]);
    return res.rowCount > 0;
  }

  async findSubscribedEndpoints(
    tenantId: string,
    eventType: string,
  ): Promise<EndpointRecord[]> {
    const all = await this.listEndpoints(tenantId);
    return all.filter((ep) => {
      if (!ep.enabled) return false;
      return ep.subscribed_events.some((pattern) => {
        if (pattern === '*') return true;
        if (pattern.endsWith('.*')) {
          return eventType.startsWith(pattern.slice(0, -1));
        }
        return pattern === eventType;
      });
    });
  }

  // ---------- Events ----------

  async findEventByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<EventRecord | null> {
    const res = await this.db.query(
      `SELECT * FROM events WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey],
    );
    return res.rows[0] ? mapEvent(res.rows[0]) : null;
  }

  async createEvent(input: {
    id?: string;
    tenant_id: string;
    event_type: string;
    idempotency_key?: string | null;
    payload: Record<string, unknown>;
    source?: string;
    created_at?: string;
  }): Promise<{ event: EventRecord; deduplicated: boolean }> {
    if (input.idempotency_key) {
      const existing = await this.findEventByIdempotencyKey(
        input.tenant_id,
        input.idempotency_key,
      );
      if (existing) {
        return { event: existing, deduplicated: true };
      }
    }

    const id = input.id ?? `evt_${crypto.randomBytes(7).toString('hex')}`;
    const createdAt = input.created_at ?? new Date().toISOString();

    try {
      const res = await this.db.query(
        `INSERT INTO events (id, tenant_id, event_type, idempotency_key, payload, source, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
         RETURNING *`,
        [
          id,
          input.tenant_id,
          input.event_type,
          input.idempotency_key ?? null,
          JSON.stringify(input.payload),
          input.source ?? 'api',
          createdAt,
        ],
      );
      return { event: mapEvent(res.rows[0]), deduplicated: false };
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === '23505' && input.idempotency_key) {
        const existing = await this.findEventByIdempotencyKey(
          input.tenant_id,
          input.idempotency_key,
        );
        if (existing) {
          return { event: existing, deduplicated: true };
        }
      }
      throw err;
    }
  }

  async getEventById(id: string): Promise<EventRecord | null> {
    const res = await this.db.query(`SELECT * FROM events WHERE id = $1`, [id]);
    return res.rows[0] ? mapEvent(res.rows[0]) : null;
  }

  async listEvents(
    tenantId: string,
    options: { eventType?: string; limit?: number } = {},
  ): Promise<EventRecord[]> {
    const limit = Math.min(options.limit ?? 50, 200);
    if (options.eventType) {
      const res = await this.db.query(
        `SELECT * FROM events
         WHERE tenant_id = $1 AND event_type = $2
         ORDER BY created_at DESC LIMIT $3`,
        [tenantId, options.eventType, limit],
      );
      return res.rows.map(mapEvent);
    }
    const res = await this.db.query(
      `SELECT * FROM events WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [tenantId, limit],
    );
    return res.rows.map(mapEvent);
  }

  // ---------- Deliveries & Attempts ----------

  async createDelivery(input: {
    id?: string;
    tenant_id: string;
    event_id: string;
    endpoint_id: string;
    event_type: string;
    max_attempts: number;
    status?: DeliveryStatus;
    attempt_count?: number;
    next_attempt_at?: string | null;
    last_status_code?: number | null;
    last_latency_ms?: number | null;
    last_error?: string | null;
    last_response_body?: string | null;
    created_at?: string;
    completed_at?: string | null;
  }): Promise<DeliveryRecord> {
    const id = input.id ?? `del_${crypto.randomBytes(7).toString('hex')}`;
    const createdAt = input.created_at ?? new Date().toISOString();
    const res = await this.db.query(
      `INSERT INTO deliveries (
         id, tenant_id, event_id, endpoint_id, event_type, status,
         attempt_count, max_attempts, next_attempt_at,
         last_status_code, last_latency_ms, last_error, last_response_body,
         created_at, updated_at, completed_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,$15)
       RETURNING *`,
      [
        id,
        input.tenant_id,
        input.event_id,
        input.endpoint_id,
        input.event_type,
        input.status ?? 'pending',
        input.attempt_count ?? 0,
        input.max_attempts,
        input.next_attempt_at ?? createdAt,
        input.last_status_code ?? null,
        input.last_latency_ms ?? null,
        input.last_error ?? null,
        input.last_response_body ?? null,
        createdAt,
        input.completed_at ?? null,
      ],
    );
    return mapDelivery(res.rows[0]);
  }

  async getDeliveryById(id: string): Promise<DeliveryRecord | null> {
    const res = await this.db.query(
      `SELECT d.*, e.name AS endpoint_name, e.url AS endpoint_url, e.slug AS endpoint_slug
       FROM deliveries d
       JOIN endpoints e ON e.id = d.endpoint_id
       WHERE d.id = $1`,
      [id],
    );
    return res.rows[0] ? mapDelivery(res.rows[0]) : null;
  }

  async listDeliveries(
    tenantId: string,
    filters: {
      status?: DeliveryStatus;
      endpointId?: string;
      eventId?: string;
      eventType?: string;
      limit?: number;
    } = {},
  ): Promise<DeliveryRecord[]> {
    const clauses: string[] = ['d.tenant_id = $1'];
    const params: unknown[] = [tenantId];
    let idx = 2;

    if (filters.status) {
      clauses.push(`d.status = $${idx++}`);
      params.push(filters.status);
    }
    if (filters.endpointId) {
      clauses.push(`d.endpoint_id = $${idx++}`);
      params.push(filters.endpointId);
    }
    if (filters.eventId) {
      clauses.push(`d.event_id = $${idx++}`);
      params.push(filters.eventId);
    }
    if (filters.eventType) {
      clauses.push(`d.event_type = $${idx++}`);
      params.push(filters.eventType);
    }

    const limit = Math.min(filters.limit ?? 100, 250);
    params.push(limit);

    const res = await this.db.query(
      `SELECT d.*, e.name AS endpoint_name, e.url AS endpoint_url, e.slug AS endpoint_slug
       FROM deliveries d
       JOIN endpoints e ON e.id = d.endpoint_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY d.updated_at DESC
       LIMIT $${idx}`,
      params,
    );
    return res.rows.map(mapDelivery);
  }

  async updateDeliveryState(
    id: string,
    patch: {
      status: DeliveryStatus;
      attempt_count?: number;
      next_attempt_at?: string | null;
      last_status_code?: number | null;
      last_latency_ms?: number | null;
      last_error?: string | null;
      last_response_body?: string | null;
      completed_at?: string | null;
    },
  ): Promise<DeliveryRecord | null> {
    const existing = await this.getDeliveryById(id);
    if (!existing) return null;

    const res = await this.db.query(
      `UPDATE deliveries
       SET status = $2,
           attempt_count = $3,
           next_attempt_at = $4,
           last_status_code = $5,
           last_latency_ms = $6,
           last_error = $7,
           last_response_body = $8,
           completed_at = $9,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.status,
        patch.attempt_count ?? existing.attempt_count,
        patch.next_attempt_at !== undefined ? patch.next_attempt_at : existing.next_attempt_at,
        patch.last_status_code !== undefined ? patch.last_status_code : existing.last_status_code,
        patch.last_latency_ms !== undefined ? patch.last_latency_ms : existing.last_latency_ms,
        patch.last_error !== undefined ? patch.last_error : existing.last_error,
        patch.last_response_body !== undefined
          ? patch.last_response_body
          : existing.last_response_body,
        patch.completed_at !== undefined ? patch.completed_at : existing.completed_at,
      ],
    );
    return res.rows[0] ? mapDelivery(res.rows[0]) : null;
  }

  async recordAttempt(input: {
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
    created_at?: string;
  }): Promise<DeliveryAttemptRecord> {
    const id = `att_${crypto.randomBytes(7).toString('hex')}`;
    const createdAt = input.created_at ?? new Date().toISOString();
    const res = await this.db.query(
      `INSERT INTO delivery_attempts (
         id, delivery_id, endpoint_id, attempt_number, status_code, latency_ms,
         success, error_message, response_body, request_headers, signature_valid,
         backoff_ms, created_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)
       RETURNING *`,
      [
        id,
        input.delivery_id,
        input.endpoint_id,
        input.attempt_number,
        input.status_code,
        input.latency_ms,
        input.success,
        input.error_message,
        input.response_body,
        JSON.stringify(input.request_headers),
        input.signature_valid,
        input.backoff_ms,
        createdAt,
      ],
    );
    return mapAttempt(res.rows[0]);
  }

  async listAttemptsForDelivery(deliveryId: string): Promise<DeliveryAttemptRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM delivery_attempts
       WHERE delivery_id = $1
       ORDER BY attempt_number ASC, created_at ASC`,
      [deliveryId],
    );
    return res.rows.map(mapAttempt);
  }

  async listPendingDeliveriesForRecovery(): Promise<DeliveryRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM deliveries
       WHERE status IN ('pending', 'retrying', 'delivering')
       ORDER BY created_at ASC`,
    );
    return res.rows.map(mapDelivery);
  }

  // ---------- Chaos Targets ----------

  async listChaosTargets(): Promise<ChaosTargetConfig[]> {
    const res = await this.db.query(`SELECT * FROM chaos_targets ORDER BY slug ASC`);
    return res.rows.map(mapChaosTarget);
  }

  async getChaosTarget(slug: string): Promise<ChaosTargetConfig | null> {
    const res = await this.db.query(`SELECT * FROM chaos_targets WHERE slug = $1`, [slug]);
    return res.rows[0] ? mapChaosTarget(res.rows[0]) : null;
  }

  async upsertChaosTarget(input: {
    slug: string;
    name: string;
    mode: ChaosMode;
    latency_ms: number;
    failure_rate: number;
    retry_after_sec: number;
    verify_hmac: boolean;
  }): Promise<ChaosTargetConfig> {
    const res = await this.db.query(
      `INSERT INTO chaos_targets (slug, name, mode, latency_ms, failure_rate, retry_after_sec, verify_hmac, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         mode = EXCLUDED.mode,
         latency_ms = EXCLUDED.latency_ms,
         failure_rate = EXCLUDED.failure_rate,
         retry_after_sec = EXCLUDED.retry_after_sec,
         verify_hmac = EXCLUDED.verify_hmac,
         updated_at = NOW()
       RETURNING *`,
      [
        input.slug,
        input.name,
        input.mode,
        input.latency_ms,
        input.failure_rate,
        input.retry_after_sec,
        input.verify_hmac,
      ],
    );
    return mapChaosTarget(res.rows[0]);
  }

  // ---------- Triage ----------

  async getRecentFailuresForTriage(tenantId: string, limit = 80): Promise<
    Array<{
      delivery_id: string;
      event_id: string;
      event_type: string;
      endpoint_id: string;
      endpoint_name: string;
      endpoint_slug: string;
      status: string;
      status_code: number | null;
      latency_ms: number | null;
      error_message: string | null;
      response_body: string | null;
      payload: Record<string, unknown>;
      created_at: string;
    }>
  > {
    const res = await this.db.query(
      `SELECT d.id AS delivery_id, d.event_id, d.event_type, d.endpoint_id,
              ep.name AS endpoint_name, ep.slug AS endpoint_slug,
              d.status, d.last_status_code AS status_code, d.last_latency_ms AS latency_ms,
              d.last_error AS error_message, d.last_response_body AS response_body,
              ev.payload, d.updated_at AS created_at
       FROM deliveries d
       JOIN events ev ON ev.id = d.event_id
       JOIN endpoints ep ON ep.id = d.endpoint_id
       WHERE d.tenant_id = $1 AND d.status IN ('dead_letter', 'retrying')
       ORDER BY d.updated_at DESC
       LIMIT $2`,
      [tenantId, limit],
    );

    return res.rows.map((r) => ({
      delivery_id: String(r.delivery_id),
      event_id: String(r.event_id),
      event_type: String(r.event_type),
      endpoint_id: String(r.endpoint_id),
      endpoint_name: String(r.endpoint_name),
      endpoint_slug: String(r.endpoint_slug),
      status: String(r.status),
      status_code: r.status_code !== null && r.status_code !== undefined ? Number(r.status_code) : null,
      latency_ms: r.latency_ms !== null && r.latency_ms !== undefined ? Number(r.latency_ms) : null,
      error_message: r.error_message ? String(r.error_message) : null,
      response_body: r.response_body ? String(r.response_body) : null,
      payload: parseJson<Record<string, unknown>>(r.payload, {}),
      created_at: toIso(r.created_at),
    }));
  }

  async getRecentHealthyBaselines(tenantId: string, limit = 80): Promise<
    Array<{
      event_type: string;
      endpoint_slug: string;
      latency_ms: number;
      payload: Record<string, unknown>;
      created_at: string;
    }>
  > {
    const res = await this.db.query(
      `SELECT d.event_type, ep.slug AS endpoint_slug,
              COALESCE(d.last_latency_ms, 45) AS latency_ms,
              ev.payload, d.completed_at AS created_at
       FROM deliveries d
       JOIN events ev ON ev.id = d.event_id
       JOIN endpoints ep ON ep.id = d.endpoint_id
       WHERE d.tenant_id = $1 AND d.status = 'delivered'
       ORDER BY d.completed_at DESC NULLS LAST
       LIMIT $2`,
      [tenantId, limit],
    );

    return res.rows.map((r) => ({
      event_type: String(r.event_type),
      endpoint_slug: String(r.endpoint_slug),
      latency_ms: Number(r.latency_ms),
      payload: parseJson<Record<string, unknown>>(r.payload, {}),
      created_at: toIso(r.created_at),
    }));
  }

  async saveTriageReport(input: {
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
  }): Promise<TriageReportRecord> {
    const id = `trg_${crypto.randomBytes(6).toString('hex')}`;
    const res = await this.db.query(
      `INSERT INTO triage_reports (
         id, tenant_id, mode, model, summary, confidence, analyzed_failures,
         clusters, schema_drifts, anomalies, recommended_actions
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb)
       RETURNING *`,
      [
        id,
        input.tenant_id,
        input.mode,
        input.model,
        input.summary,
        input.confidence,
        input.analyzed_failures,
        JSON.stringify(input.clusters),
        JSON.stringify(input.schema_drifts),
        JSON.stringify(input.anomalies),
        JSON.stringify(input.recommended_actions),
      ],
    );
    return mapTriageReport(res.rows[0]);
  }

  async listTriageReports(tenantId: string, limit = 10): Promise<TriageReportRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM triage_reports WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [tenantId, limit],
    );
    return res.rows.map(mapTriageReport);
  }

  // ---------- Observability & Metrics ----------

  async getOverviewMetrics(tenantId: string, queueDepth: number): Promise<OverviewMetrics> {
    const [eventsCount, deliveryCounts, latencyStats, openCircuits, endpointRows, attemptsRecent] =
      await Promise.all([
        this.db.query<{ total: string }>(
          `SELECT COUNT(*) AS total FROM events WHERE tenant_id = $1`,
          [tenantId],
        ),
        this.db.query<{ status: string; count: string }>(
          `SELECT status, COUNT(*) AS count FROM deliveries WHERE tenant_id = $1 GROUP BY status`,
          [tenantId],
        ),
        this.db.query<{
          p50: number | null;
          p95: number | null;
          p99: number | null;
          avg: number | null;
        }>(
          `SELECT
             PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY a.latency_ms) AS p50,
             PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY a.latency_ms) AS p95,
             PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY a.latency_ms) AS p99,
             AVG(a.latency_ms) AS avg
           FROM delivery_attempts a
           JOIN deliveries d ON d.id = a.delivery_id
           WHERE d.tenant_id = $1`,
          [tenantId],
        ),
        this.db.query<{ total: string }>(
          `SELECT COUNT(*) AS total FROM endpoints WHERE tenant_id = $1 AND circuit_state != 'CLOSED'`,
          [tenantId],
        ),
        this.db.query(
          `SELECT
             e.id, e.name, e.slug, e.circuit_state, e.consecutive_failures,
             COUNT(*) FILTER (WHERE d.status = 'delivered') AS delivered,
             COUNT(*) FILTER (WHERE d.status IN ('retrying', 'dead_letter')) AS failed,
             COUNT(*) FILTER (WHERE d.status = 'dead_letter') AS dlq,
             COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY d.last_latency_ms), 0) AS p95_latency_ms
           FROM endpoints e
           LEFT JOIN deliveries d ON d.endpoint_id = e.id
           WHERE e.tenant_id = $1
           GROUP BY e.id, e.name, e.slug, e.circuit_state, e.consecutive_failures
           ORDER BY e.created_at ASC`,
          [tenantId],
        ),
        this.db.query<{
          created_at: string;
          success: boolean;
          latency_ms: number;
        }>(
          `SELECT a.created_at, a.success, a.latency_ms
           FROM delivery_attempts a
           JOIN deliveries d ON d.id = a.delivery_id
           WHERE d.tenant_id = $1
           ORDER BY a.created_at DESC
           LIMIT 300`,
          [tenantId],
        ),
      ]);

    const statusMap = new Map<string, number>();
    let totalDeliveries = 0;
    for (const row of deliveryCounts.rows) {
      const n = Number(row.count);
      statusMap.set(row.status, n);
      totalDeliveries += n;
    }

    const deliveredCount = statusMap.get('delivered') ?? 0;
    const retryingCount = statusMap.get('retrying') ?? 0;
    const pendingCount = (statusMap.get('pending') ?? 0) + (statusMap.get('delivering') ?? 0);
    const deadLetterCount = statusMap.get('dead_letter') ?? 0;
    const settled = deliveredCount + deadLetterCount;
    const successRate =
      settled > 0
        ? Math.round((deliveredCount / settled) * 1000) / 10
        : totalDeliveries > 0
          ? 100
          : 100;

    // Group recent attempts into 1-minute buckets (up to 12 most recent buckets)
    const bucketMap = new Map<
      string,
      { delivered: number; failed: number; latencySum: number; count: number }
    >();
    for (const row of attemptsRecent.rows) {
      const dt = new Date(row.created_at);
      dt.setSeconds(0, 0);
      const label = dt.toISOString().slice(11, 16);
      const entry = bucketMap.get(label) ?? {
        delivered: 0,
        failed: 0,
        latencySum: 0,
        count: 0,
      };
      if (row.success) entry.delivered += 1;
      else entry.failed += 1;
      entry.latencySum += Number(row.latency_ms);
      entry.count += 1;
      bucketMap.set(label, entry);
    }

    const timeseries = Array.from(bucketMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([bucket, stats]) => ({
        bucket,
        delivered: stats.delivered,
        failed: stats.failed,
        avg_latency_ms: stats.count > 0 ? Math.round(stats.latencySum / stats.count) : 0,
      }));

    const lRow = latencyStats.rows[0];

    return {
      window_minutes: 60,
      total_events: Number(eventsCount.rows[0]?.total ?? 0),
      total_deliveries: totalDeliveries,
      delivered_count: deliveredCount,
      retrying_count: retryingCount,
      pending_count: pendingCount,
      dead_letter_count: deadLetterCount,
      success_rate_pct: successRate,
      latency_ms: {
        p50: Math.round(Number(lRow?.p50 ?? 0)),
        p95: Math.round(Number(lRow?.p95 ?? 0)),
        p99: Math.round(Number(lRow?.p99 ?? 0)),
        avg: Math.round(Number(lRow?.avg ?? 0)),
      },
      open_circuits: Number(openCircuits.rows[0]?.total ?? 0),
      queue_depth: queueDepth,
      timeseries,
      endpoint_health: endpointRows.rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        slug: String(r.slug),
        circuit_state: String(r.circuit_state) as CircuitState,
        consecutive_failures: Number(r.consecutive_failures),
        delivered: Number(r.delivered),
        failed: Number(r.failed),
        dlq: Number(r.dlq),
        p95_latency_ms: Math.round(Number(r.p95_latency_ms ?? 0)),
      })),
    };
  }
}
