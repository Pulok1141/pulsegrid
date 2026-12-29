import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../config.js';
import { PgliteAdapter } from '../db/adapter.js';
import { runMigrations } from '../db/schema.js';
import { MemoryBroker } from '../broker/memory-broker.js';
import { createPulseGridApp } from '../app.js';
import type { DeliveryWorker } from '../core/worker.js';
import type { PulseGridRepository } from '../db/repository.js';

describe('PulseGrid API end-to-end delivery, chaos, circuit breaker & DLQ replay', () => {
  let app: FastifyInstance;
  let db: PgliteAdapter;
  let broker: MemoryBroker;
  let worker: DeliveryWorker;
  let repo: PulseGridRepository;
  let baseUrl: string;
  const apiKey = 'pg_test_key_999';

  async function requestJson<T = Record<string, unknown>>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ status: number; body: T; text: string; headers: Headers }> {
    const res = await fetch(`${baseUrl}${path}`, init);
    const text = await res.text();
    let body = {} as T;
    try {
      body = JSON.parse(text) as T;
    } catch {
      // Non-JSON response (e.g. Prometheus /metrics)
    }
    return { status: res.status, body, text, headers: res.headers };
  }

  beforeAll(async () => {
    db = new PgliteAdapter('memory://');
    await runMigrations(db);
    broker = new MemoryBroker();

    const config = loadConfig({
      port: 0,
      host: '127.0.0.1',
      apiKey,
      seedDemoData: false,
      defaultMaxAttempts: 2,
      backoffBaseMs: 40,
      backoffMaxMs: 120,
      circuitFailureThreshold: 2,
      circuitCooldownMs: 5000,
    });

    const ctx = await createPulseGridApp({ config, db, broker, logger: false });
    app = ctx.app;
    worker = ctx.worker;
    repo = ctx.repo;

    baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // Register a sandbox webhook endpoint pointing to our live Fastify server
    const created = await requestJson('/api/v1/endpoints', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        name: 'Test Billing Target',
        slug: 'test-billing',
        url: `${baseUrl}/sandbox/targets/test-billing`,
        subscribed_events: ['payment.succeeded'],
        rate_limit_per_min: 100,
      }),
    });
    expect(created.status).toBe(201);

    await repo.upsertChaosTarget({
      slug: 'test-billing',
      name: 'Test Billing Target',
      mode: 'healthy',
      latency_ms: 5,
      failure_rate: 0,
      retry_after_sec: 1,
      verify_hmac: true,
    });
  });

  afterAll(async () => {
    worker.stop();
    await app.close();
    await broker.close();
    await db.close();
  });

  it('rejects unauthenticated requests to /api/v1/* and exposes /health + /openapi.json', async () => {
    const unauth = await requestJson('/api/v1/endpoints');
    expect(unauth.status).toBe(401);

    const health = await requestJson<{ drivers: { database: string } }>('/health');
    expect(health.status).toBe(200);
    expect(health.body.drivers.database).toBe('pglite');
    expect(health.headers.get('x-request-id')).toBeTruthy();

    const openapi = await requestJson<{ openapi: string }>('/openapi.json');
    expect(openapi.status).toBe(200);
    expect(openapi.body.openapi).toBe('3.0.3');
  });

  it('enforces Idempotency-Key deduplication and delivers HMAC-verified webhooks', async () => {
    const first = await requestJson<{
      event: { id: string };
      deduplicated: boolean;
      deliveries_scheduled: number;
      deliveries: Array<{ id: string }>;
    }>('/api/v1/events', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'idempotency-key': 'idem_order_1001',
      },
      body: JSON.stringify({
        event_type: 'payment.succeeded',
        payload: { transaction_id: 'tx_1001', amount: 99.5, currency: 'USD' },
      }),
    });

    expect(first.status).toBe(202);
    expect(first.body.deduplicated).toBe(false);
    expect(first.body.deliveries_scheduled).toBe(1);

    // Duplicate ingest with same key must deduplicate without creating a second delivery
    const second = await requestJson<{
      event: { id: string };
      deduplicated: boolean;
    }>('/api/v1/events', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'idempotency-key': 'idem_order_1001',
      },
      body: JSON.stringify({
        event_type: 'payment.succeeded',
        payload: { transaction_id: 'tx_1001', amount: 99.5, currency: 'USD' },
      }),
    });

    expect(second.status).toBe(200);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.event.id).toBe(first.body.event.id);

    // Run worker tick to execute real signed HTTP delivery
    const processed = await worker.tick();
    expect(processed).toBe(1);

    const deliveryId = first.body.deliveries[0].id;
    const detail = await requestJson<{
      delivery: { status: string };
      attempts: Array<{ signature_valid: boolean; status_code: number }>;
    }>(`/api/v1/deliveries/${deliveryId}`, {
      headers: { 'x-api-key': apiKey },
    });

    expect(detail.status).toBe(200);
    expect(detail.body.delivery.status).toBe('delivered');
    expect(detail.body.attempts).toHaveLength(1);
    expect(detail.body.attempts[0].signature_valid).toBe(true);
    expect(detail.body.attempts[0].status_code).toBe(200);
  });

  it('moves exhausted 500 failures to DLQ, opens circuit breaker, and recovers on batch replay', async () => {
    // Inject HTTP 500 fault on test-billing
    const chaosOn = await requestJson('/api/v1/chaos/targets/test-billing', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        mode: 'error_500',
        latency_ms: 5,
        failure_rate: 1,
        retry_after_sec: 1,
        verify_hmac: true,
      }),
    });
    expect(chaosOn.status).toBe(200);

    const ingest = await requestJson<{ deliveries: Array<{ id: string }> }>('/api/v1/events', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        event_type: 'payment.succeeded',
        payload: { transaction_id: 'tx_fail_500', amount: 250, currency: 'USD' },
      }),
    });
    const deliveryId = ingest.body.deliveries[0].id;

    // Attempt 1 -> 500 -> retrying
    await worker.tick();
    const mid = await repo.getDeliveryById(deliveryId);
    expect(mid?.status).toBe('retrying');
    expect(mid?.attempt_count).toBe(1);

    // Wait for short retry backoff then run Attempt 2 -> exhausted -> dead_letter & circuit OPEN
    await new Promise((r) => setTimeout(r, 160));
    await worker.tick();

    const dlqDelivery = await repo.getDeliveryById(deliveryId);
    expect(dlqDelivery?.status).toBe('dead_letter');
    expect(dlqDelivery?.attempt_count).toBe(2);

    const ep = await repo.getEndpointBySlug('tenant_demo', 'test-billing');
    expect(ep?.circuit_state).toBe('OPEN');

    // Restore target to healthy and batch replay DLQ with reset_circuit=true
    await requestJson('/api/v1/chaos/targets/test-billing', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        mode: 'healthy',
        latency_ms: 5,
        failure_rate: 0,
        retry_after_sec: 1,
        verify_hmac: true,
      }),
    });

    const replay = await requestJson<{ replayed_count: number }>(
      '/api/v1/deliveries/replay-batch',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({ reset_circuit: true }),
      },
    );
    expect(replay.status).toBe(200);
    expect(replay.body.replayed_count).toBe(1);

    await worker.tick();
    const recovered = await repo.getDeliveryById(deliveryId);
    expect(recovered?.status).toBe('delivered');

    const metricsRes = await requestJson('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('pulsegrid_deliveries_total{status="delivered"}');
  });
});
