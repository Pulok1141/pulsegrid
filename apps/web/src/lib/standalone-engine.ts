import type {
  ChaosMode,
  ChaosTargetConfig,
  CircuitState,
  DeliveryAttemptRecord,
  DeliveryRecord,
  DeliveryStatus,
  EndpointRecord,
  EventRecord,
  FailureCluster,
  LatencyAnomaly,
  OverviewMetrics,
  RecommendedAction,
  SchemaDriftFinding,
  StreamPulse,
  SystemStatus,
  TriageReportRecord,
} from './types';

type PulseListener = (event: StreamPulse) => void;

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash if SubtleCrypto is unavailable
  let h = 2166136261;
  const input = `${secret}:${message}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h).toString(16).padStart(64, '0');
}

function generatePayload(
  eventType?: string,
  driftedSchema = false,
): { event_type: string; payload: Record<string, unknown> } {
  const types = [
    'payment.succeeded',
    'payment.failed',
    'invoice.finalized',
    'order.created',
    'order.shipped',
    'customer.created',
    'subscription.updated',
  ];
  const chosen = eventType ?? types[Math.floor(Math.random() * types.length)];
  const seq = Math.random().toString(16).slice(2, 8);
  const amount = Math.round((25 + Math.random() * 440) * 100) / 100;

  if (driftedSchema) {
    return {
      event_type: chosen === 'order.created' ? 'order.created' : 'payment.succeeded',
      payload: {
        transaction_id: `tx_${seq}`,
        amount: `$${amount.toFixed(2)}`,
        customer_ref: `cus_${seq}`,
        metadata: {
          region: 'us-east-1',
          schema_version: 'v2-breaking',
          retry_safe: 'yes',
        },
      },
    };
  }

  switch (chosen) {
    case 'payment.succeeded':
    case 'payment.failed':
      return {
        event_type: chosen,
        payload: {
          transaction_id: `tx_${seq}`,
          amount,
          currency: 'USD',
          customer_id: `cus_${seq}`,
          payment_method: 'card_visa_4242',
          metadata: { region: 'us-east-1', schema_version: 'v1', retry_safe: true },
        },
      };
    case 'order.created':
    case 'order.shipped':
      return {
        event_type: chosen,
        payload: {
          order_id: `ord_${seq}`,
          amount,
          currency: 'USD',
          customer_id: `cus_${seq}`,
          warehouse: 'wh-central-02',
          item_count: 2,
        },
      };
    case 'invoice.finalized':
      return {
        event_type: chosen,
        payload: {
          invoice_id: `inv_${seq}`,
          amount,
          currency: 'USD',
          customer_id: `cus_${seq}`,
          due_days: 14,
        },
      };
    default:
      return {
        event_type: chosen,
        payload: {
          customer_id: `cus_${seq}`,
          email: `eng+${seq}@acme.dev`,
          tier: 'growth',
          country: 'US',
        },
      };
  }
}

function flattenTypes(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v === null) out[path] = 'null';
    else if (Array.isArray(v)) out[path] = 'array';
    else if (typeof v === 'object') {
      Object.assign(out, flattenTypes(v as Record<string, unknown>, path));
    } else {
      out[path] = typeof v;
    }
  }
  return out;
}

class StandalonePulseEngine {
  private endpoints: EndpointRecord[] = [];
  private events: EventRecord[] = [];
  private deliveries: DeliveryRecord[] = [];
  private attemptsByDelivery = new Map<string, DeliveryAttemptRecord[]>();
  private chaosTargets: ChaosTargetConfig[] = [];
  private triageReports: TriageReportRecord[] = [];
  private listeners = new Set<PulseListener>();
  private bootedAt = Date.now();

  constructor() {
    this.seed();
  }

  subscribe(listener: PulseListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(type: string, data: Record<string, unknown>) {
    const pulse: StreamPulse = { type, timestamp: new Date().toISOString(), data };
    for (const l of this.listeners) {
      try {
        l(pulse);
      } catch {
        // Ignore listener errors
      }
    }
  }

  private seed() {
    const nowIso = new Date().toISOString();
    const defs = [
      {
        id: 'ep_billing',
        slug: 'billing-ledger',
        name: 'Billing Ledger Service',
        events: ['payment.succeeded', 'payment.failed', 'invoice.finalized'],
        rl: 180,
        lat: 42,
      },
      {
        id: 'ep_orders',
        slug: 'order-fulfillment',
        name: 'Order Fulfillment API',
        events: ['order.created', 'order.shipped', 'inventory.reserved'],
        rl: 180,
        lat: 56,
      },
      {
        id: 'ep_analytics',
        slug: 'analytics-sink',
        name: 'Analytics Warehouse Sink',
        events: ['*'],
        rl: 300,
        lat: 28,
      },
      {
        id: 'ep_crm',
        slug: 'crm-sync',
        name: 'CRM Customer Sync',
        events: ['customer.created', 'subscription.updated', 'payment.failed'],
        rl: 120,
        lat: 72,
      },
    ];

    this.endpoints = defs.map((d) => ({
      id: d.id,
      name: d.name,
      slug: d.slug,
      url: `https://sandbox.pulsegrid.dev/targets/${d.slug}`,
      secret: `whsec_demo_${d.slug.replace(/-/g, '')}_98a7f6`,
      subscribed_events: d.events,
      enabled: true,
      rate_limit_per_min: d.rl,
      circuit_state: 'CLOSED' as CircuitState,
      consecutive_failures: 0,
      circuit_opened_at: null,
      created_at: nowIso,
    }));

    this.chaosTargets = defs.map((d) => ({
      slug: d.slug,
      name: d.name,
      mode: 'healthy' as ChaosMode,
      latency_ms: d.lat,
      failure_rate: 0,
      retry_after_sec: 2,
      verify_hmac: true,
      updated_at: nowIso,
    }));

    // Seed 12 historical healthy events
    const baseTypes = [
      'payment.succeeded',
      'order.created',
      'payment.succeeded',
      'invoice.finalized',
      'customer.created',
      'payment.succeeded',
      'order.shipped',
      'payment.succeeded',
      'order.created',
      'payment.succeeded',
      'invoice.finalized',
      'payment.succeeded',
    ];

    const now = Date.now();
    baseTypes.forEach((et, i) => {
      const ts = new Date(now - (baseTypes.length - i) * 45_000).toISOString();
      const gen = generatePayload(et, false);
      const ev: EventRecord = {
        id: `evt_seed_${i + 1}`,
        event_type: gen.event_type,
        idempotency_key: `seed_ok_${i + 1}`,
        payload: gen.payload,
        source: 'seed-baseline',
        created_at: ts,
      };
      this.events.unshift(ev);

      for (const ep of this.findSubscribed(ev.event_type)) {
        const lat = 26 + ((i * 19) % 64);
        const delId = `del_seed_${i + 1}_${ep.slug}`;
        const del: DeliveryRecord = {
          id: delId,
          event_id: ev.id,
          endpoint_id: ep.id,
          event_type: ev.event_type,
          endpoint_name: ep.name,
          endpoint_url: ep.url,
          endpoint_slug: ep.slug,
          status: 'delivered',
          attempt_count: 1,
          max_attempts: 4,
          next_attempt_at: null,
          last_status_code: 200,
          last_latency_ms: lat,
          last_error: null,
          last_response_body: JSON.stringify({ accepted: true, target: ep.slug }),
          created_at: ts,
          updated_at: ts,
          completed_at: ts,
        };
        this.deliveries.unshift(del);
        this.attemptsByDelivery.set(delId, [
          {
            id: uid('att'),
            delivery_id: delId,
            endpoint_id: ep.id,
            attempt_number: 1,
            status_code: 200,
            latency_ms: lat,
            success: true,
            error_message: null,
            response_body: JSON.stringify({ accepted: true, target: ep.slug }),
            request_headers: { 'x-pulsegrid-event-id': ev.id },
            signature_valid: true,
            backoff_ms: null,
            created_at: ts,
          },
        ]);
      }
    });

    // Seed 2 schema-drift DLQ items + 1 503 latency spike DLQ item for immediate AI Triage!
    const billing = this.endpoints[0];
    const orders = this.endpoints[1];

    for (let i = 0; i < 2; i++) {
      const ts = new Date(now - (90_000 - i * 18_000)).toISOString();
      const drifted = generatePayload('payment.succeeded', true);
      const ev: EventRecord = {
        id: `evt_drift_${i + 1}`,
        event_type: drifted.event_type,
        idempotency_key: `seed_drift_${i + 1}`,
        payload: drifted.payload,
        source: 'checkout-v2-canary',
        created_at: ts,
      };
      this.events.unshift(ev);
      const errBody = JSON.stringify({
        error: 'SCHEMA_VALIDATION_FAILED',
        message: 'Expected numeric amount and required currency field',
      });
      const delId = `del_drift_${i + 1}`;
      this.deliveries.unshift({
        id: delId,
        event_id: ev.id,
        endpoint_id: billing.id,
        event_type: ev.event_type,
        endpoint_name: billing.name,
        endpoint_url: billing.url,
        endpoint_slug: billing.slug,
        status: 'dead_letter',
        attempt_count: 3,
        max_attempts: 3,
        next_attempt_at: null,
        last_status_code: 422,
        last_latency_ms: 54 + i * 7,
        last_error: `HTTP 422: ${errBody}`,
        last_response_body: errBody,
        created_at: ts,
        updated_at: ts,
        completed_at: null,
      });
      this.attemptsByDelivery.set(
        delId,
        [1, 2, 3].map((n) => ({
          id: uid('att'),
          delivery_id: delId,
          endpoint_id: billing.id,
          attempt_number: n,
          status_code: 422,
          latency_ms: 48 + n * 6,
          success: false,
          error_message: `HTTP 422: ${errBody}`,
          response_body: errBody,
          request_headers: { 'x-pulsegrid-event-id': ev.id },
          signature_valid: true,
          backoff_ms: n < 3 ? 620 * n : null,
          created_at: ts,
        })),
      );
    }

    const ts503 = new Date(now - 60_000).toISOString();
    const ordGen = generatePayload('order.created', false);
    const ev503: EventRecord = {
      id: 'evt_503_1',
      event_type: ordGen.event_type,
      idempotency_key: 'seed_503_1',
      payload: ordGen.payload,
      source: 'storefront-api',
      created_at: ts503,
    };
    this.events.unshift(ev503);
    const err503 = JSON.stringify({
      error: 'UPSTREAM_POOL_EXHAUSTED',
      message: 'PostgreSQL connection pool saturated on fulfillment-db-primary',
    });
    const del503Id = 'del_503_1';
    this.deliveries.unshift({
      id: del503Id,
      event_id: ev503.id,
      endpoint_id: orders.id,
      event_type: ev503.event_type,
      endpoint_name: orders.name,
      endpoint_url: orders.url,
      endpoint_slug: orders.slug,
      status: 'dead_letter',
      attempt_count: 4,
      max_attempts: 4,
      next_attempt_at: null,
      last_status_code: 503,
      last_latency_ms: 1420,
      last_error: `HTTP 503: ${err503}`,
      last_response_body: err503,
      created_at: ts503,
      updated_at: ts503,
      completed_at: null,
    });
    this.attemptsByDelivery.set(
      del503Id,
      [1, 2, 3, 4].map((n) => ({
        id: uid('att'),
        delivery_id: del503Id,
        endpoint_id: orders.id,
        attempt_number: n,
        status_code: 503,
        latency_ms: 980 + n * 110,
        success: false,
        error_message: `HTTP 503: ${err503}`,
        response_body: err503,
        request_headers: { 'x-pulsegrid-event-id': ev503.id },
        signature_valid: true,
        backoff_ms: n < 4 ? 720 * n : null,
        created_at: ts503,
      })),
    );
  }

  private findSubscribed(eventType: string): EndpointRecord[] {
    return this.endpoints.filter(
      (ep) =>
        ep.enabled &&
        ep.subscribed_events.some(
          (p) => p === '*' || p === eventType || (p.endsWith('.*') && eventType.startsWith(p.slice(0, -1))),
        ),
    );
  }

  private scheduleSimulatedDelivery(del: DeliveryRecord, delayMs: number) {
    setTimeout(() => {
      const current = this.deliveries.find((d) => d.id === del.id);
      if (!current || current.status === 'delivered' || current.status === 'dead_letter') return;
      const ep = this.endpoints.find((e) => e.id === current.endpoint_id);
      const ev = this.events.find((e) => e.id === current.event_id);
      if (!ep || !ev) return;

      const chaos = this.chaosTargets.find((c) => c.slug === ep.slug);
      const attemptNum = current.attempt_count + 1;
      const nowIso = new Date().toISOString();

      // Circuit breaker OPEN short-circuit
      if (ep.circuit_state === 'OPEN') {
        const openedMs = ep.circuit_opened_at ? Date.parse(ep.circuit_opened_at) : Date.now();
        if (Date.now() - openedMs < 15_000) {
          this.finishAttempt(current, ep, attemptNum, 503, 2, false, 'Circuit breaker OPEN — short-circuited', JSON.stringify({ error: 'CIRCUIT_OPEN' }), null, true);
          return;
        }
        ep.circuit_state = 'HALF_OPEN';
        this.emit('circuit.transition', {
          endpoint_id: ep.id,
          endpoint_name: ep.name,
          endpoint_slug: ep.slug,
          from: 'OPEN',
          to: 'HALF_OPEN',
        });
      }

      const mode = chaos?.mode ?? 'healthy';
      const baseLat = chaos?.latency_ms ?? 45;
      const jitter = Math.floor(Math.random() * 28);
      let lat = mode === 'high_latency' ? Math.max(baseLat, 960) + jitter * 5 : baseLat + jitter;
      let status = 200;
      let ok = true;
      let errMsg: string | null = null;
      let respBody = JSON.stringify({ accepted: true, target: ep.slug, hmac_verified: true });

      if (mode === 'error_500') {
        status = 500;
        ok = false;
        respBody = JSON.stringify({ error: 'INTERNAL_SERVER_ERROR', message: `Upstream ${ep.slug} DB fault` });
        errMsg = `HTTP 500: ${respBody}`;
      } else if (mode === 'rate_limit_429') {
        status = 429;
        ok = false;
        respBody = JSON.stringify({ error: 'RATE_LIMIT_EXCEEDED', retry_after_sec: chaos?.retry_after_sec ?? 2 });
        errMsg = `HTTP 429: ${respBody}`;
      } else if (mode === 'timeout') {
        status = 504;
        lat = 2500;
        ok = false;
        respBody = JSON.stringify({ error: 'GATEWAY_TIMEOUT' });
        errMsg = 'Delivery timed out after 2500ms';
      } else if (mode === 'flaky' && Math.random() < 0.65) {
        status = 502;
        ok = false;
        respBody = JSON.stringify({ error: 'BAD_GATEWAY_TRANSIENT' });
        errMsg = `HTTP 502: ${respBody}`;
      } else if (mode === 'schema_strict') {
        if (
          (ev.event_type === 'payment.succeeded' || ev.event_type === 'order.created') &&
          (typeof ev.payload.amount !== 'number' || typeof ev.payload.currency !== 'string')
        ) {
          status = 422;
          ok = false;
          respBody = JSON.stringify({
            error: 'SCHEMA_VALIDATION_FAILED',
            message: 'Expected numeric amount and string currency',
          });
          errMsg = `HTTP 422: ${respBody}`;
        }
      }

      // Update circuit breaker state
      const prevCircuit = ep.circuit_state;
      if (ok) {
        ep.consecutive_failures = 0;
        ep.circuit_state = 'CLOSED';
        ep.circuit_opened_at = null;
      } else {
        ep.consecutive_failures += 1;
        if (ep.consecutive_failures >= 5 || prevCircuit === 'HALF_OPEN') {
          ep.circuit_state = 'OPEN';
          ep.circuit_opened_at = nowIso;
        }
      }

      if (ep.circuit_state !== prevCircuit) {
        this.emit('circuit.transition', {
          endpoint_id: ep.id,
          endpoint_name: ep.name,
          endpoint_slug: ep.slug,
          from: prevCircuit,
          to: ep.circuit_state,
          consecutive_failures: ep.consecutive_failures,
        });
      }

      this.finishAttempt(current, ep, attemptNum, status, lat, ok, errMsg, respBody, true, false);
    }, delayMs);
  }

  private finishAttempt(
    del: DeliveryRecord,
    ep: EndpointRecord,
    attemptNum: number,
    statusCode: number,
    latencyMs: number,
    success: boolean,
    errorMessage: string | null,
    responseBody: string,
    signatureValid: boolean | null,
    shortCircuited: boolean,
  ) {
    const nowIso = new Date().toISOString();
    const isExhausted = !success && attemptNum >= del.max_attempts;
    const backoffMs =
      success || isExhausted
        ? null
        : Math.round(450 + Math.random() * Math.min(2200, 600 * Math.pow(2, attemptNum - 1)));

    const list = this.attemptsByDelivery.get(del.id) ?? [];
    list.push({
      id: uid('att'),
      delivery_id: del.id,
      endpoint_id: ep.id,
      attempt_number: attemptNum,
      status_code: statusCode,
      latency_ms: latencyMs,
      success,
      error_message: errorMessage,
      response_body: responseBody,
      request_headers: { 'x-pulsegrid-event-id': del.event_id },
      signature_valid: signatureValid,
      backoff_ms: backoffMs,
      created_at: nowIso,
    });
    this.attemptsByDelivery.set(del.id, list);

    del.attempt_count = attemptNum;
    del.last_status_code = statusCode;
    del.last_latency_ms = latencyMs;
    del.last_error = errorMessage;
    del.last_response_body = responseBody;
    del.updated_at = nowIso;

    if (success) {
      del.status = 'delivered';
      del.next_attempt_at = null;
      del.completed_at = nowIso;
      this.emit('delivery.succeeded', {
        delivery_id: del.id,
        event_id: del.event_id,
        event_type: del.event_type,
        endpoint_id: ep.id,
        endpoint_name: ep.name,
        endpoint_slug: ep.slug,
        status_code: statusCode,
        latency_ms: latencyMs,
      });
    } else if (isExhausted) {
      del.status = 'dead_letter';
      del.next_attempt_at = null;
      this.emit('delivery.dead_letter', {
        delivery_id: del.id,
        event_id: del.event_id,
        event_type: del.event_type,
        endpoint_id: ep.id,
        endpoint_name: ep.name,
        endpoint_slug: ep.slug,
        status_code: statusCode,
        latency_ms: latencyMs,
        reason: shortCircuited ? 'CIRCUIT_OPEN' : errorMessage,
      });
    } else {
      del.status = 'retrying';
      del.next_attempt_at = new Date(Date.now() + (backoffMs ?? 800)).toISOString();
      this.emit('delivery.retrying', {
        delivery_id: del.id,
        event_id: del.event_id,
        event_type: del.event_type,
        endpoint_id: ep.id,
        endpoint_name: ep.name,
        endpoint_slug: ep.slug,
        status_code: statusCode,
        latency_ms: latencyMs,
        backoff_ms: backoffMs,
      });
      this.scheduleSimulatedDelivery(del, backoffMs ?? 800);
    }
  }

  getSystem(): SystemStatus {
    return {
      service: 'pulsegrid-standalone-demo',
      database_driver: 'pglite',
      broker_driver: 'memory',
      queue_depth: this.deliveries.filter((d) => d.status === 'pending' || d.status === 'retrying').length,
      ai_triage: {
        reachable: true,
        mode: 'local-ml',
        model: 'tfidf-cosine-schema-drift-v1',
      },
      uptime_seconds: Math.round((Date.now() - this.bootedAt) / 1000),
    };
  }

  getOverview(): OverviewMetrics {
    const delivered = this.deliveries.filter((d) => d.status === 'delivered').length;
    const retrying = this.deliveries.filter((d) => d.status === 'retrying').length;
    const pending = this.deliveries.filter((d) => d.status === 'pending' || d.status === 'delivering').length;
    const dlq = this.deliveries.filter((d) => d.status === 'dead_letter').length;
    const settled = delivered + dlq;
    const successRate = settled > 0 ? Math.round((delivered / settled) * 1000) / 10 : 100;

    const allAttempts = Array.from(this.attemptsByDelivery.values()).flat();
    const lats = allAttempts.map((a) => a.latency_ms).sort((a, b) => a - b);
    const pct = (p: number) =>
      lats.length === 0 ? 0 : lats[Math.min(lats.length - 1, Math.ceil((p / 100) * lats.length) - 1)];

    const buckets = new Map<string, { delivered: number; failed: number; sum: number; count: number }>();
    for (const att of allAttempts.slice(-250)) {
      const label = att.created_at.slice(11, 16);
      const b = buckets.get(label) ?? { delivered: 0, failed: 0, sum: 0, count: 0 };
      if (att.success) b.delivered += 1;
      else b.failed += 1;
      b.sum += att.latency_ms;
      b.count += 1;
      buckets.set(label, b);
    }

    const timeseries = Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([bucket, s]) => ({
        bucket,
        delivered: s.delivered,
        failed: s.failed,
        avg_latency_ms: s.count > 0 ? Math.round(s.sum / s.count) : 0,
      }));

    return {
      window_minutes: 60,
      total_events: this.events.length,
      total_deliveries: this.deliveries.length,
      delivered_count: delivered,
      retrying_count: retrying,
      pending_count: pending,
      dead_letter_count: dlq,
      success_rate_pct: successRate,
      latency_ms: {
        p50: Math.round(pct(50)),
        p95: Math.round(pct(95)),
        p99: Math.round(pct(99)),
        avg: lats.length > 0 ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : 0,
      },
      open_circuits: this.endpoints.filter((e) => e.circuit_state !== 'CLOSED').length,
      queue_depth: pending + retrying,
      timeseries,
      endpoint_health: this.endpoints.map((ep) => {
        const epDels = this.deliveries.filter((d) => d.endpoint_id === ep.id);
        const epLats = epDels
          .map((d) => d.last_latency_ms)
          .filter((n): n is number => n !== null)
          .sort((a, b) => a - b);
        const p95 =
          epLats.length === 0
            ? 0
            : epLats[Math.min(epLats.length - 1, Math.ceil(0.95 * epLats.length) - 1)];
        return {
          id: ep.id,
          name: ep.name,
          slug: ep.slug,
          circuit_state: ep.circuit_state,
          consecutive_failures: ep.consecutive_failures,
          delivered: epDels.filter((d) => d.status === 'delivered').length,
          failed: epDels.filter((d) => d.status === 'retrying' || d.status === 'dead_letter').length,
          dlq: epDels.filter((d) => d.status === 'dead_letter').length,
          p95_latency_ms: Math.round(p95),
        };
      }),
    };
  }

  listEndpoints() {
    return { endpoints: [...this.endpoints] };
  }

  createEndpoint(body: {
    name: string;
    url: string;
    subscribed_events: string[];
    rate_limit_per_min: number;
  }) {
    const slug = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const ep: EndpointRecord = {
      id: uid('ep'),
      name: body.name,
      slug,
      url: body.url,
      secret: `whsec_${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`,
      subscribed_events: body.subscribed_events,
      enabled: true,
      rate_limit_per_min: body.rate_limit_per_min,
      circuit_state: 'CLOSED',
      consecutive_failures: 0,
      circuit_opened_at: null,
      created_at: new Date().toISOString(),
    };
    this.endpoints.push(ep);
    return { endpoint: ep };
  }

  rotateSecret(id: string) {
    const ep = this.endpoints.find((e) => e.id === id);
    if (!ep) throw new Error('Endpoint not found');
    ep.secret = `whsec_${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
    return { endpoint: { ...ep } };
  }

  resetCircuit(id: string) {
    const ep = this.endpoints.find((e) => e.id === id);
    if (!ep) throw new Error('Endpoint not found');
    const prev = ep.circuit_state;
    ep.circuit_state = 'CLOSED';
    ep.consecutive_failures = 0;
    ep.circuit_opened_at = null;
    this.emit('circuit.transition', {
      endpoint_id: ep.id,
      endpoint_name: ep.name,
      endpoint_slug: ep.slug,
      from: prev,
      to: 'CLOSED',
    });
    return { endpoint: { ...ep } };
  }

  async verifyHmac(body: {
    secret: string;
    payload: string;
    signature?: string;
    action: 'sign' | 'verify';
  }) {
    if (body.action === 'sign') {
      const ts = Math.floor(Date.now() / 1000);
      const sig = await computeHmacHex(body.secret, `${ts}.${body.payload}`);
      return { action: 'sign', header: `t=${ts},v1=${sig}`, signature: sig, timestamp: ts };
    }
    if (!body.signature) {
      return { action: 'verify', valid: false, reason: 'Missing X-PulseGrid-Signature header' };
    }
    const parts = Object.fromEntries(body.signature.split(',').map((s) => s.trim().split('=')));
    const ts = Number(parts.t);
    const v1 = parts.v1;
    if (!Number.isFinite(ts) || !v1) {
      return { action: 'verify', valid: false, reason: 'Malformed signature header format' };
    }
    const expected = await computeHmacHex(body.secret, `${ts}.${body.payload}`);
    const valid = expected === v1;
    return {
      action: 'verify',
      valid,
      timestamp: ts,
      reason: valid ? undefined : 'Signature digest mismatch',
    };
  }

  ingestEvent(body: {
    event_type: string;
    payload: Record<string, unknown>;
    idempotency_key?: string;
    source?: string;
  }) {
    if (body.idempotency_key) {
      const existing = this.events.find((e) => e.idempotency_key === body.idempotency_key);
      if (existing) {
        const dels = this.deliveries.filter((d) => d.event_id === existing.id);
        return { event: existing, deduplicated: true, deliveries_scheduled: dels.length };
      }
    }

    const nowIso = new Date().toISOString();
    const ev: EventRecord = {
      id: uid('evt'),
      event_type: body.event_type,
      idempotency_key: body.idempotency_key ?? null,
      payload: body.payload,
      source: body.source ?? 'api',
      created_at: nowIso,
    };
    this.events.unshift(ev);

    const targets = this.findSubscribed(ev.event_type);
    targets.forEach((ep, idx) => {
      const del: DeliveryRecord = {
        id: uid('del'),
        event_id: ev.id,
        endpoint_id: ep.id,
        event_type: ev.event_type,
        endpoint_name: ep.name,
        endpoint_url: ep.url,
        endpoint_slug: ep.slug,
        status: 'pending',
        attempt_count: 0,
        max_attempts: 3,
        next_attempt_at: nowIso,
        last_status_code: null,
        last_latency_ms: null,
        last_error: null,
        last_response_body: null,
        created_at: nowIso,
        updated_at: nowIso,
        completed_at: null,
      };
      this.deliveries.unshift(del);
      this.scheduleSimulatedDelivery(del, 220 + idx * 140);
    });

    this.emit('event.ingested', {
      event_id: ev.id,
      event_type: ev.event_type,
      deliveries_scheduled: targets.length,
    });

    return { event: ev, deduplicated: false, deliveries_scheduled: targets.length };
  }

  listDeliveries(params?: { status?: DeliveryStatus; endpoint_id?: string; limit?: number }) {
    let list = [...this.deliveries];
    if (params?.status) list = list.filter((d) => d.status === params.status);
    if (params?.endpoint_id) list = list.filter((d) => d.endpoint_id === params.endpoint_id);
    return { deliveries: list.slice(0, params?.limit ?? 120) };
  }

  getDeliveryDetail(id: string) {
    const delivery = this.deliveries.find((d) => d.id === id);
    if (!delivery) throw new Error('Delivery not found');
    const event = this.events.find((e) => e.id === delivery.event_id) ?? null;
    const attempts = this.attemptsByDelivery.get(id) ?? [];
    return { delivery, event, attempts };
  }

  replayDelivery(id: string) {
    const del = this.deliveries.find((d) => d.id === id);
    if (!del) throw new Error('Delivery not found');
    del.status = 'pending';
    del.attempt_count = 0;
    del.last_error = null;
    del.completed_at = null;
    del.updated_at = new Date().toISOString();
    this.scheduleSimulatedDelivery(del, 260);
    this.emit('delivery.replayed', {
      delivery_id: del.id,
      event_type: del.event_type,
      endpoint_name: del.endpoint_name,
    });
    return { replayed: true, delivery: del };
  }

  replayBatch(body: {
    delivery_ids?: string[];
    endpoint_id?: string;
    event_type?: string;
    reset_circuit?: boolean;
  }) {
    let targets = this.deliveries.filter((d) => d.status === 'dead_letter');
    if (body.endpoint_id) targets = targets.filter((d) => d.endpoint_id === body.endpoint_id);
    if (body.event_type) targets = targets.filter((d) => d.event_type === body.event_type);
    if (body.delivery_ids && body.delivery_ids.length > 0) {
      const set = new Set(body.delivery_ids);
      targets = targets.filter((d) => set.has(d.id));
    }

    const resetCircuits = new Set<string>();
    targets.forEach((d, idx) => {
      if (body.reset_circuit !== false && !resetCircuits.has(d.endpoint_id)) {
        const ep = this.endpoints.find((e) => e.id === d.endpoint_id);
        if (ep) {
          ep.circuit_state = 'CLOSED';
          ep.consecutive_failures = 0;
          ep.circuit_opened_at = null;
          resetCircuits.add(ep.id);
        }
      }
      d.status = 'pending';
      d.attempt_count = 0;
      d.last_error = null;
      d.completed_at = null;
      this.scheduleSimulatedDelivery(d, 220 + idx * 120);
    });

    if (targets.length > 0) {
      this.emit('delivery.replayed', { batch_count: targets.length });
    }
    return {
      replayed_count: targets.length,
      delivery_ids: targets.map((d) => d.id),
      circuits_reset: Array.from(resetCircuits),
    };
  }

  listChaosTargets() {
    return { targets: [...this.chaosTargets] };
  }

  updateChaosTarget(
    slug: string,
    body: {
      mode: ChaosMode;
      latency_ms: number;
      failure_rate: number;
      retry_after_sec: number;
      verify_hmac: boolean;
    },
  ) {
    const existing = this.chaosTargets.find((t) => t.slug === slug);
    const updated: ChaosTargetConfig = {
      slug,
      name: existing?.name ?? slug,
      ...body,
      updated_at: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, updated);
    else this.chaosTargets.push(updated);
    this.emit('chaos.updated', { slug, mode: body.mode });
    return { target: updated };
  }

  fireBurst(body: { count: number; event_type?: string; drifted_schema?: boolean }) {
    let scheduled = 0;
    for (let i = 0; i < body.count; i++) {
      const gen = generatePayload(body.event_type, Boolean(body.drifted_schema));
      const res = this.ingestEvent({
        event_type: gen.event_type,
        payload: gen.payload,
        source: body.drifted_schema ? 'checkout-v2-canary' : 'chaos-burst',
      });
      scheduled += res.deliveries_scheduled;
    }
    return { events_created: body.count, deliveries_scheduled: scheduled };
  }

  runScenario(
    scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all',
  ) {
    if (scenario === 'payment-outage') {
      this.updateChaosTarget('billing-ledger', {
        mode: 'error_500',
        latency_ms: 210,
        failure_rate: 1,
        retry_after_sec: 2,
        verify_hmac: true,
      });
      const b = this.fireBurst({ count: 7, event_type: 'payment.succeeded', drifted_schema: false });
      return {
        scenario,
        description: 'Injected HTTP 500 cascade on Billing Ledger and fired 7 payment events.',
        deliveries_scheduled: b.deliveries_scheduled,
      };
    }
    if (scenario === 'rate-limit-storm') {
      this.updateChaosTarget('order-fulfillment', {
        mode: 'rate_limit_429',
        latency_ms: 120,
        failure_rate: 1,
        retry_after_sec: 2,
        verify_hmac: true,
      });
      const b = this.fireBurst({ count: 7, event_type: 'order.created', drifted_schema: false });
      return {
        scenario,
        description: 'Triggered HTTP 429 rate-limit storm on Order Fulfillment API.',
        deliveries_scheduled: b.deliveries_scheduled,
      };
    }
    if (scenario === 'schema-drift') {
      this.updateChaosTarget('billing-ledger', {
        mode: 'schema_strict',
        latency_ms: 55,
        failure_rate: 0,
        retry_after_sec: 2,
        verify_hmac: true,
      });
      const b = this.fireBurst({ count: 5, event_type: 'payment.succeeded', drifted_schema: true });
      return {
        scenario,
        description: 'Enabled strict 422 schema check on Billing Ledger and fired 5 drifted v2 payloads.',
        deliveries_scheduled: b.deliveries_scheduled,
      };
    }

    for (const t of this.chaosTargets) {
      t.mode = 'healthy';
      t.latency_ms = 45;
      t.failure_rate = 0;
    }
    for (const ep of this.endpoints) {
      ep.circuit_state = 'CLOSED';
      ep.consecutive_failures = 0;
      ep.circuit_opened_at = null;
    }
    const b = this.fireBurst({ count: 5, drifted_schema: false });
    return {
      scenario,
      description: 'Restored all targets to 200 OK, reset circuits, and sent recovery wave.',
      deliveries_scheduled: b.deliveries_scheduled,
    };
  }

  runTriage() {
    const failures = this.deliveries.filter(
      (d) => d.status === 'dead_letter' || d.status === 'retrying',
    );
    const healthy = this.deliveries.filter((d) => d.status === 'delivered');

    // Group failures into semantic clusters
    const groups = new Map<string, DeliveryRecord[]>();
    for (const f of failures) {
      const key = `${f.endpoint_slug}::${f.last_status_code ?? 'net'}`;
      const list = groups.get(key) ?? [];
      list.push(f);
      groups.set(key, list);
    }

    const clusters: FailureCluster[] = Array.from(groups.entries()).map(([, items], i) => {
      const first = items[0];
      const code = first.last_status_code;
      const cat =
        code === 422
          ? 'schema_drift'
          : code === 429
            ? 'rate_limited'
            : code && code >= 500
              ? 'upstream_5xx'
              : 'timeout_network';
      return {
        cluster_id: `cls_${i + 1}`,
        label: `${first.endpoint_name ?? first.endpoint_id} — ${cat.replace('_', ' ')} (HTTP ${code ?? 'ERR'})`,
        category: cat,
        count: items.length,
        avg_similarity: items.length > 1 ? 0.96 : 1.0,
        dominant_status_code: code,
        endpoint_id: first.endpoint_id,
        endpoint_name: first.endpoint_name ?? first.endpoint_id,
        endpoint_slug: first.endpoint_slug ?? 'target',
        event_types: Array.from(new Set(items.map((x) => x.event_type))),
        top_terms:
          cat === 'schema_drift'
            ? ['schema_validation_failed', 'amount', 'currency', 'expected', 'number']
            : cat === 'rate_limited'
              ? ['rate_limit_exceeded', 'retry_after', 'burst']
              : ['upstream_fault', 'connection_pool', 'timeout'],
        sample_error: first.last_error ?? 'Delivery failed',
        delivery_ids: items.map((x) => x.id),
      };
    });

    // Recursive JSON Schema-Drift Detection
    const drifts: SchemaDriftFinding[] = [];
    const failedEventTypes = Array.from(new Set(failures.map((f) => f.event_type)));

    for (const et of failedEventTypes) {
      const basePayloads = healthy
        .filter((h) => h.event_type === et)
        .map((h) => this.events.find((e) => e.id === h.event_id)?.payload)
        .filter((p): p is Record<string, unknown> => Boolean(p));
      const failPayloads = failures
        .filter((f) => f.event_type === et)
        .map((f) => this.events.find((e) => e.id === f.event_id)?.payload)
        .filter((p): p is Record<string, unknown> => Boolean(p));

      if (!basePayloads.length || !failPayloads.length) continue;

      const baseMap = new Map<string, Record<string, number>>();
      const failMap = new Map<string, Record<string, number>>();
      for (const p of basePayloads) {
        for (const [path, t] of Object.entries(flattenTypes(p))) {
          const rec = baseMap.get(path) ?? {};
          rec[t] = (rec[t] ?? 0) + 1;
          baseMap.set(path, rec);
        }
      }
      for (const p of failPayloads) {
        for (const [path, t] of Object.entries(flattenTypes(p))) {
          const rec = failMap.get(path) ?? {};
          rec[t] = (rec[t] ?? 0) + 1;
          failMap.set(path, rec);
        }
      }

      const allPaths = Array.from(new Set([...baseMap.keys(), ...failMap.keys()])).sort();
      for (const path of allPaths) {
        const bc = baseMap.get(path) ?? {};
        const fc = failMap.get(path) ?? {};
        const bCount = Object.values(bc).reduce((a, b) => a + b, 0);
        const fCount = Object.values(fc).reduce((a, b) => a + b, 0);
        const bPct = Math.round((bCount / basePayloads.length) * 1000) / 10;
        const fPct = Math.round((fCount / failPayloads.length) * 1000) / 10;
        const domBase = Object.entries(bc).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        const domFail = Object.entries(fc).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

        if (bPct >= 80 && fPct <= 50) {
          drifts.push({
            event_type: et,
            field_path: path,
            drift_type: 'missing_field',
            severity: 'critical',
            expected_type: domBase,
            observed_type: null,
            baseline_presence_pct: bPct,
            failure_presence_pct: fPct,
            affected_deliveries: failPayloads.length - fCount,
            explanation: `Field \`${path}\` (${domBase}) appeared in ${bPct}% of healthy \`${et}\` baselines but is missing in failing deliveries.`,
          });
        } else if (domBase && domFail && domBase !== domFail && bPct >= 70 && fPct >= 50) {
          drifts.push({
            event_type: et,
            field_path: path,
            drift_type: 'type_mismatch',
            severity: 'critical',
            expected_type: domBase,
            observed_type: domFail,
            baseline_presence_pct: bPct,
            failure_presence_pct: fPct,
            affected_deliveries: fc[domFail] ?? 0,
            explanation: `Field \`${path}\` changed type from \`${domBase}\` to \`${domFail}\` across failing \`${et}\` deliveries.`,
          });
        } else if (bPct === 0 && fPct >= 50) {
          drifts.push({
            event_type: et,
            field_path: path,
            drift_type: 'unexpected_field',
            severity: 'warning',
            expected_type: null,
            observed_type: domFail,
            baseline_presence_pct: 0,
            failure_presence_pct: fPct,
            affected_deliveries: fCount,
            explanation: `Unrecognized field \`${path}\` (${domFail}) introduced in ${fPct}% of failing \`${et}\` payloads.`,
          });
        }
      }
    }

    // Z-score latency anomalies
    const anomalies: LatencyAnomaly[] = [];
    for (const ep of this.endpoints) {
      const baseLats = healthy
        .filter((h) => h.endpoint_id === ep.id && h.last_latency_ms)
        .map((h) => h.last_latency_ms as number);
      const failLats = failures
        .filter((f) => f.endpoint_id === ep.id && f.last_latency_ms)
        .map((f) => f.last_latency_ms as number);
      if (!baseLats.length || !failLats.length) continue;
      const meanB = baseLats.reduce((a, b) => a + b, 0) / baseLats.length;
      const meanF = failLats.reduce((a, b) => a + b, 0) / failLats.length;
      const stdev = Math.max(
        18,
        Math.sqrt(baseLats.reduce((s, x) => s + (x - meanB) ** 2, 0) / baseLats.length),
      );
      const z = (meanF - meanB) / stdev;
      if (z >= 2.0 && meanF >= meanB * 1.6) {
        anomalies.push({
          endpoint_slug: ep.slug,
          metric: 'delivery_latency_ms',
          baseline_mean_ms: Math.round(meanB * 10) / 10,
          observed_mean_ms: Math.round(meanF * 10) / 10,
          z_score: Math.round(z * 100) / 100,
          severity: z >= 4 ? 'critical' : 'warning',
          description: `Endpoint \`${ep.slug}\` failing deliveries averaged ${Math.round(meanF)}ms (${(meanF / meanB).toFixed(1)}x healthy baseline, z=${z.toFixed(2)}).`,
        });
      }
    }

    const actions: RecommendedAction[] = clusters.map((c) =>
      c.category === 'schema_drift'
        ? {
            action_type: 'fix_schema_contract',
            title: `Hold replay & fix payload contract for ${c.endpoint_name}`,
            rationale: `${c.count} deliveries failed HTTP 422 schema validation. Replaying before reconciling the schema will re-fail immediately.`,
            priority: 'high',
            safe_to_auto_replay: false,
            endpoint_id: c.endpoint_id,
            delivery_ids: c.delivery_ids,
          }
        : {
            action_type: 'replay_cluster',
            title: `Reset circuit & replay ${c.count} transient failures on ${c.endpoint_name}`,
            rationale: `Cluster matches transient downstream degradation (${c.dominant_status_code ?? 'timeout'}). Safe to batch-replay once target is healthy.`,
            priority: 'high',
            safe_to_auto_replay: true,
            endpoint_id: c.endpoint_id,
            delivery_ids: c.delivery_ids,
          },
    );

    const report: TriageReportRecord = {
      id: uid('trg'),
      mode: 'local-ml',
      model: 'tfidf-cosine-schema-drift-v1',
      summary:
        failures.length === 0
          ? 'System healthy: zero failed or dead-lettered deliveries detected.'
          : `Analyzed ${failures.length} failed/retrying deliveries into ${clusters.length} cluster(s). ${
              drifts.length > 0
                ? `Detected ${drifts.length} breaking JSON schema drift(s) against healthy baselines (${drifts
                    .slice(0, 3)
                    .map((d) => d.field_path)
                    .join(', ')}). Hold replay for drifted payloads; transient 5xx/429 clusters are safe to replay.`
                : 'No schema drift detected — failures match transient upstream degradation safe for batch replay.'
            }`,
      confidence: drifts.length > 0 ? 0.97 : 0.91,
      analyzed_failures: failures.length,
      clusters,
      schema_drifts: drifts,
      anomalies,
      recommended_actions: actions,
      created_at: new Date().toISOString(),
    };

    this.triageReports.unshift(report);
    this.emit('triage.completed', {
      report_id: report.id,
      analyzed_failures: report.analyzed_failures,
      clusters_found: clusters.length,
      drifts_found: drifts.length,
    });
    return { report };
  }

  listTriageReports() {
    return { reports: [...this.triageReports] };
  }
}

export const standaloneEngine = new StandalonePulseEngine();
