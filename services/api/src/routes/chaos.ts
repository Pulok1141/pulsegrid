import crypto from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { PulseGridRepository } from '../db/repository.js';
import type { QueueBroker } from '../broker/adapter.js';
import { verifyWebhookSignature } from '../core/hmac.js';
import { DEFAULT_TENANT_ID, generateRealisticEvent } from '../core/seeder.js';

const updateChaosSchema = z.object({
  mode: z.enum([
    'healthy',
    'error_500',
    'rate_limit_429',
    'high_latency',
    'timeout',
    'flaky',
    'schema_strict',
  ]),
  latency_ms: z.number().int().min(0).max(5000).default(45),
  failure_rate: z.number().min(0).max(1).default(0),
  retry_after_sec: z.number().int().min(1).max(30).default(2),
  verify_hmac: z.boolean().default(true),
});

const burstSchema = z.object({
  count: z.number().int().min(1).max(60).default(15),
  event_type: z.string().optional(),
  drifted_schema: z.boolean().default(false),
  source: z.string().default('chaos-burst'),
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function registerChaosRoutes(
  app: FastifyInstance,
  deps: { repo: PulseGridRepository; broker: QueueBroker; config: AppConfig },
): void {
  // ---------- Built-in Realistic Webhook Sandbox Target ----------
  // Receives REAL signed HTTP webhooks from DeliveryWorker so live demos require zero external URLs.
  app.post('/sandbox/targets/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const target = await deps.repo.getChaosTarget(slug);
    const endpoint = await deps.repo.getEndpointBySlug(DEFAULT_TENANT_ID, slug);

    const rawBody =
      typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});

    // Verify real HMAC-SHA256 signature if configured
    let hmacValid = true;
    if (endpoint && (target?.verify_hmac ?? true)) {
      const sigHeader = req.headers['x-pulsegrid-signature'];
      const verification = verifyWebhookSignature(
        endpoint.secret,
        rawBody,
        typeof sigHeader === 'string' ? sigHeader : undefined,
      );
      hmacValid = verification.valid;
      reply.header('x-pulsegrid-hmac-verified', String(hmacValid));
      if (!hmacValid) {
        return reply.status(401).send({
          error: 'INVALID_SIGNATURE',
          reason: verification.reason,
          target: slug,
        });
      }
    }

    const mode = target?.mode ?? 'healthy';
    const baseLatency = target?.latency_ms ?? 40;

    if (mode === 'timeout') {
      await delay(deps.config.deliveryTimeoutMs + 750);
      return reply.status(504).send({
        error: 'GATEWAY_TIMEOUT',
        target: slug,
      });
    }

    const jitter = Math.floor(Math.random() * 25);
    const effectiveLatency =
      mode === 'high_latency' ? Math.max(baseLatency, 950) + jitter * 6 : baseLatency + jitter;
    if (effectiveLatency > 0) {
      await delay(effectiveLatency);
    }

    if (mode === 'error_500') {
      return reply.status(500).send({
        error: 'INTERNAL_SERVER_ERROR',
        target: slug,
        message: `Upstream ${slug} experienced an unhandled database connection fault`,
        trace_id: `tr_${crypto.randomBytes(4).toString('hex')}`,
      });
    }

    if (mode === 'rate_limit_429') {
      const retryAfter = target?.retry_after_sec ?? 2;
      reply.header('retry-after', String(retryAfter));
      return reply.status(429).send({
        error: 'RATE_LIMIT_EXCEEDED',
        target: slug,
        retry_after_sec: retryAfter,
        message: `Consumer ${slug} burst capacity exceeded`,
      });
    }

    if (mode === 'flaky') {
      const rate = target?.failure_rate && target.failure_rate > 0 ? target.failure_rate : 0.65;
      if (Math.random() < rate) {
        return reply.status(502).send({
          error: 'BAD_GATEWAY_TRANSIENT',
          target: slug,
          message: `Intermittent upstream reset (${Math.round(rate * 100)}% fault profile)`,
        });
      }
    }

    if (mode === 'schema_strict') {
      let parsedBody: { type?: string; data?: Record<string, unknown> } = {};
      try {
        parsedBody = JSON.parse(rawBody) as { type?: string; data?: Record<string, unknown> };
      } catch {
        return reply.status(400).send({ error: 'MALFORMED_JSON' });
      }
      const data = parsedBody.data ?? {};
      const violations: Array<{ field: string; expected: string; received: string }> = [];

      if (
        (parsedBody.type === 'payment.succeeded' || parsedBody.type === 'order.created') &&
        typeof data.amount !== 'number'
      ) {
        violations.push({
          field: 'amount',
          expected: 'number',
          received: typeof data.amount,
        });
      }
      if (
        (parsedBody.type === 'payment.succeeded' || parsedBody.type === 'order.created') &&
        typeof data.currency !== 'string'
      ) {
        violations.push({
          field: 'currency',
          expected: 'string',
          received: typeof data.currency,
        });
      }

      if (violations.length > 0) {
        return reply.status(422).send({
          error: 'SCHEMA_VALIDATION_FAILED',
          target: slug,
          message: 'Incoming event payload violated strict consumer contract',
          violations,
        });
      }
    }

    return reply.status(200).send({
      accepted: true,
      target: slug,
      hmac_verified: hmacValid,
      latency_ms: effectiveLatency,
      received_at: new Date().toISOString(),
    });
  });

  // ---------- Chaos Lab Control Plane ----------
  app.get('/api/v1/chaos/targets', async () => {
    const targets = await deps.repo.listChaosTargets();
    return { targets };
  });

  app.put('/api/v1/chaos/targets/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const parsed = updateChaosSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const existing = await deps.repo.getChaosTarget(slug);
    const endpoint = await deps.repo.getEndpointBySlug(DEFAULT_TENANT_ID, slug);
    const name = existing?.name ?? endpoint?.name ?? slug;

    const updated = await deps.repo.upsertChaosTarget({
      slug,
      name,
      mode: parsed.data.mode,
      latency_ms: parsed.data.latency_ms,
      failure_rate: parsed.data.failure_rate,
      retry_after_sec: parsed.data.retry_after_sec,
      verify_hmac: parsed.data.verify_hmac,
    });

    await deps.broker.publishStream({
      type: 'chaos.updated',
      timestamp: new Date().toISOString(),
      data: {
        slug: updated.slug,
        mode: updated.mode,
        latency_ms: updated.latency_ms,
      },
    });

    return { target: updated };
  });

  // Burst traffic generator for live demos & stress visualizations
  app.post('/api/v1/chaos/burst', async (req, reply) => {
    const parsed = burstSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const { count, event_type, drifted_schema, source } = parsed.data;
    const createdEventIds: string[] = [];
    let deliveriesScheduled = 0;

    for (let i = 0; i < count; i++) {
      const generated = generateRealisticEvent(event_type, {
        driftedSchema: drifted_schema,
      });

      const { event } = await deps.repo.createEvent({
        tenant_id: DEFAULT_TENANT_ID,
        event_type: generated.event_type,
        payload: generated.payload,
        source,
      });
      createdEventIds.push(event.id);

      const endpoints = await deps.repo.findSubscribedEndpoints(
        DEFAULT_TENANT_ID,
        event.event_type,
      );

      for (const ep of endpoints) {
        const delivery = await deps.repo.createDelivery({
          tenant_id: DEFAULT_TENANT_ID,
          event_id: event.id,
          endpoint_id: ep.id,
          event_type: event.event_type,
          max_attempts: deps.config.defaultMaxAttempts,
        });
        await deps.broker.enqueueDelivery(delivery.id, Date.now());
        deliveriesScheduled += 1;
      }
    }

    await deps.broker.publishStream({
      type: 'event.ingested',
      timestamp: new Date().toISOString(),
      data: {
        burst_count: count,
        deliveries_scheduled: deliveriesScheduled,
        drifted_schema,
        source,
      },
    });

    return reply.status(202).send({
      events_created: createdEventIds.length,
      deliveries_scheduled: deliveriesScheduled,
      event_ids: createdEventIds,
    });
  });

  // One-click Interview Demo Scenarios
  app.post('/api/v1/chaos/scenarios/:scenario', async (req, reply) => {
    const { scenario } = req.params as { scenario: string };

    const fireBurst = async (
      count: number,
      eventType: string | undefined,
      driftedSchema: boolean,
      source: string,
    ): Promise<number> => {
      let scheduled = 0;
      for (let i = 0; i < count; i++) {
        const gen = generateRealisticEvent(eventType, { driftedSchema });
        const { event } = await deps.repo.createEvent({
          tenant_id: DEFAULT_TENANT_ID,
          event_type: gen.event_type,
          payload: gen.payload,
          source,
        });
        const endpoints = await deps.repo.findSubscribedEndpoints(
          DEFAULT_TENANT_ID,
          event.event_type,
        );
        for (const ep of endpoints) {
          const del = await deps.repo.createDelivery({
            tenant_id: DEFAULT_TENANT_ID,
            event_id: event.id,
            endpoint_id: ep.id,
            event_type: event.event_type,
            max_attempts: 3,
          });
          await deps.broker.enqueueDelivery(del.id, Date.now());
          scheduled += 1;
        }
      }
      return scheduled;
    };

    switch (scenario) {
      case 'payment-outage': {
        await deps.repo.upsertChaosTarget({
          slug: 'billing-ledger',
          name: 'Billing Ledger Service',
          mode: 'error_500',
          latency_ms: 210,
          failure_rate: 1,
          retry_after_sec: 2,
          verify_hmac: true,
        });
        const scheduled = await fireBurst(8, 'payment.succeeded', false, 'scenario-payment-outage');
        return {
          scenario,
          description: 'Injected HTTP 500 cascade on Billing Ledger and fired 8 payment events to trigger retries & circuit breaker.',
          deliveries_scheduled: scheduled,
        };
      }

      case 'rate-limit-storm': {
        await deps.repo.upsertChaosTarget({
          slug: 'order-fulfillment',
          name: 'Order Fulfillment API',
          mode: 'rate_limit_429',
          latency_ms: 120,
          failure_rate: 1,
          retry_after_sec: 2,
          verify_hmac: true,
        });
        const scheduled = await fireBurst(10, 'order.created', false, 'scenario-rate-limit-storm');
        return {
          scenario,
          description: 'Triggered 429 Too Many Requests with Retry-After headers on Order Fulfillment API.',
          deliveries_scheduled: scheduled,
        };
      }

      case 'schema-drift': {
        await deps.repo.upsertChaosTarget({
          slug: 'billing-ledger',
          name: 'Billing Ledger Service',
          mode: 'schema_strict',
          latency_ms: 55,
          failure_rate: 0,
          retry_after_sec: 2,
          verify_hmac: true,
        });
        const scheduled = await fireBurst(6, 'payment.succeeded', true, 'checkout-v2-canary');
        return {
          scenario,
          description: 'Enabled strict schema validation on Billing Ledger and fired 6 drifted v2 payloads (string amount, missing currency).',
          deliveries_scheduled: scheduled,
        };
      }

      case 'recover-all': {
        const targets = await deps.repo.listChaosTargets();
        for (const t of targets) {
          await deps.repo.upsertChaosTarget({
            ...t,
            mode: 'healthy',
            latency_ms: 45,
            failure_rate: 0,
          });
        }
        const endpoints = await deps.repo.listEndpoints(DEFAULT_TENANT_ID);
        for (const ep of endpoints) {
          if (ep.circuit_state !== 'CLOSED' || ep.consecutive_failures > 0) {
            await deps.repo.updateEndpointCircuit(ep.id, 'CLOSED', 0, null);
          }
        }
        const scheduled = await fireBurst(6, undefined, false, 'scenario-recovery-wave');
        return {
          scenario,
          description: 'Restored all chaos targets to healthy, closed all circuit breakers, and sent a 6-event recovery wave.',
          deliveries_scheduled: scheduled,
        };
      }

      default:
        return reply.status(400).send({
          error: 'UNKNOWN_SCENARIO',
          available: ['payment-outage', 'rate-limit-storm', 'schema-drift', 'recover-all'],
        });
    }
  });
}
