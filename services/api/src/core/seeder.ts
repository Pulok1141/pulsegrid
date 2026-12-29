import crypto from 'node:crypto';
import type { AppConfig } from '../config.js';
import type { PulseGridRepository } from '../db/repository.js';

export const DEFAULT_TENANT_ID = 'tenant_demo';

export interface DemoEndpointTemplate {
  slug: string;
  name: string;
  subscribed_events: string[];
  rate_limit_per_min: number;
  base_latency_ms: number;
}

export const DEMO_ENDPOINTS: DemoEndpointTemplate[] = [
  {
    slug: 'billing-ledger',
    name: 'Billing Ledger Service',
    subscribed_events: ['payment.succeeded', 'payment.failed', 'invoice.finalized'],
    rate_limit_per_min: 180,
    base_latency_ms: 42,
  },
  {
    slug: 'order-fulfillment',
    name: 'Order Fulfillment API',
    subscribed_events: ['order.created', 'order.shipped', 'inventory.reserved'],
    rate_limit_per_min: 180,
    base_latency_ms: 58,
  },
  {
    slug: 'analytics-sink',
    name: 'Analytics Warehouse Sink',
    subscribed_events: ['*'],
    rate_limit_per_min: 300,
    base_latency_ms: 28,
  },
  {
    slug: 'crm-sync',
    name: 'CRM Customer Sync',
    subscribed_events: ['customer.created', 'subscription.updated', 'payment.failed'],
    rate_limit_per_min: 120,
    base_latency_ms: 75,
  },
];

export function generateRealisticEvent(
  eventType?: string,
  options: { driftedSchema?: boolean } = {},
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
  const seq = crypto.randomBytes(3).toString('hex');
  const amount = Math.round((19 + Math.random() * 480) * 100) / 100;

  if (options.driftedSchema) {
    // Intentionally breaks contract: amount becomes string, currency omitted, customer nested shape altered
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
          metadata: {
            region: 'us-east-1',
            schema_version: 'v1',
            retry_safe: true,
          },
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
          line_items: 3,
          due_days: 14,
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
          item_count: 1 + (parseInt(seq, 16) % 5),
        },
      };
    case 'subscription.updated':
      return {
        event_type: chosen,
        payload: {
          subscription_id: `sub_${seq}`,
          customer_id: `cus_${seq}`,
          plan: 'pro_annual',
          mrr_cents: 9900,
          status: 'active',
        },
      };
    default:
      return {
        event_type: 'customer.created',
        payload: {
          customer_id: `cus_${seq}`,
          email: `eng+${seq}@acme.dev`,
          tier: 'growth',
          country: 'US',
        },
      };
  }
}

export async function seedDemoWorkspace(
  repo: PulseGridRepository,
  config: AppConfig,
): Promise<void> {
  const existingEndpoints = await repo.listEndpoints(DEFAULT_TENANT_ID);
  const endpointsBySlug = new Map(existingEndpoints.map((e) => [e.slug, e]));

  for (const tpl of DEMO_ENDPOINTS) {
    if (!endpointsBySlug.has(tpl.slug)) {
      const created = await repo.createEndpoint({
        tenant_id: DEFAULT_TENANT_ID,
        name: tpl.name,
        slug: tpl.slug,
        url: `${config.apiBaseUrl}/sandbox/targets/${tpl.slug}`,
        subscribed_events: tpl.subscribed_events,
        rate_limit_per_min: tpl.rate_limit_per_min,
      });
      endpointsBySlug.set(tpl.slug, created);
    }

    const existingTarget = await repo.getChaosTarget(tpl.slug);
    if (!existingTarget) {
      await repo.upsertChaosTarget({
        slug: tpl.slug,
        name: tpl.name,
        mode: 'healthy',
        latency_ms: tpl.base_latency_ms,
        failure_rate: 0,
        retry_after_sec: 2,
        verify_hmac: true,
      });
    }
  }

  // Only seed baseline historical telemetry when the database has zero events
  const existingEvents = await repo.listEvents(DEFAULT_TENANT_ID, { limit: 1 });
  if (existingEvents.length > 0) return;

  const now = Date.now();
  const billingEp = endpointsBySlug.get('billing-ledger');
  const orderEp = endpointsBySlug.get('order-fulfillment');
  const analyticsEp = endpointsBySlug.get('analytics-sink');
  const crmEp = endpointsBySlug.get('crm-sync');

  // Seed 14 realistic baseline healthy events over the last 10 minutes
  const baselineTypes = [
    'payment.succeeded',
    'order.created',
    'payment.succeeded',
    'invoice.finalized',
    'customer.created',
    'payment.succeeded',
    'order.shipped',
    'payment.succeeded',
    'subscription.updated',
    'order.created',
    'payment.succeeded',
    'invoice.finalized',
    'payment.failed',
    'payment.succeeded',
  ];

  for (let i = 0; i < baselineTypes.length; i++) {
    const ts = new Date(now - (baselineTypes.length - i) * 42_000).toISOString();
    const generated = generateRealisticEvent(baselineTypes[i]);
    const { event } = await repo.createEvent({
      tenant_id: DEFAULT_TENANT_ID,
      event_type: generated.event_type,
      idempotency_key: `seed_healthy_${i + 1}`,
      payload: generated.payload,
      source: 'seed-baseline',
      created_at: ts,
    });

    const subscribed = await repo.findSubscribedEndpoints(
      DEFAULT_TENANT_ID,
      event.event_type,
    );
    for (const ep of subscribed) {
      const latency = 24 + ((i * 17) % 68);
      const del = await repo.createDelivery({
        tenant_id: DEFAULT_TENANT_ID,
        event_id: event.id,
        endpoint_id: ep.id,
        event_type: event.event_type,
        max_attempts: config.defaultMaxAttempts,
        status: 'delivered',
        attempt_count: 1,
        next_attempt_at: null,
        last_status_code: 200,
        last_latency_ms: latency,
        last_response_body: JSON.stringify({ accepted: true, endpoint: ep.slug }),
        created_at: ts,
        completed_at: ts,
      });

      await repo.recordAttempt({
        delivery_id: del.id,
        endpoint_id: ep.id,
        attempt_number: 1,
        status_code: 200,
        latency_ms: latency,
        success: true,
        error_message: null,
        response_body: JSON.stringify({ accepted: true, endpoint: ep.slug }),
        request_headers: {
          'x-pulsegrid-event-id': event.id,
          'x-pulsegrid-event-type': event.event_type,
        },
        signature_valid: true,
        backoff_ms: null,
        created_at: ts,
      });
    }
  }

  // Seed 3 realistic Dead-Letter incidents so DLQ & AI Triage work immediately on first visit!
  if (billingEp && analyticsEp) {
    for (let i = 0; i < 2; i++) {
      const ts = new Date(now - (120_000 - i * 20_000)).toISOString();
      const drifted = generateRealisticEvent('payment.succeeded', { driftedSchema: true });
      const { event } = await repo.createEvent({
        tenant_id: DEFAULT_TENANT_ID,
        event_type: drifted.event_type,
        idempotency_key: `seed_drift_${i + 1}`,
        payload: drifted.payload,
        source: 'checkout-v2-canary',
        created_at: ts,
      });

      const errBody = JSON.stringify({
        error: 'SCHEMA_VALIDATION_FAILED',
        message: 'Expected numeric amount and required currency field',
        violations: [
          { field: 'amount', expected: 'number', received: 'string' },
          { field: 'currency', expected: 'string', received: 'undefined' },
        ],
      });

      const del = await repo.createDelivery({
        tenant_id: DEFAULT_TENANT_ID,
        event_id: event.id,
        endpoint_id: billingEp.id,
        event_type: event.event_type,
        max_attempts: 3,
        status: 'dead_letter',
        attempt_count: 3,
        next_attempt_at: null,
        last_status_code: 422,
        last_latency_ms: 52 + i * 9,
        last_error: `HTTP 422: ${errBody}`,
        last_response_body: errBody,
        created_at: ts,
      });

      for (let attempt = 1; attempt <= 3; attempt++) {
        await repo.recordAttempt({
          delivery_id: del.id,
          endpoint_id: billingEp.id,
          attempt_number: attempt,
          status_code: 422,
          latency_ms: 48 + attempt * 7,
          success: false,
          error_message: `HTTP 422: ${errBody}`,
          response_body: errBody,
          request_headers: {
            'x-pulsegrid-event-id': event.id,
            'x-pulsegrid-event-type': event.event_type,
          },
          signature_valid: true,
          backoff_ms: attempt < 3 ? 650 * attempt : null,
          created_at: ts,
        });
      }
    }
  }

  if (orderEp && crmEp) {
    const ts = new Date(now - 75_000).toISOString();
    const generated = generateRealisticEvent('order.created');
    const { event } = await repo.createEvent({
      tenant_id: DEFAULT_TENANT_ID,
      event_type: generated.event_type,
      idempotency_key: 'seed_upstream_502',
      payload: generated.payload,
      source: 'storefront-api',
      created_at: ts,
    });
    const errBody = JSON.stringify({
      error: 'UPSTREAM_POOL_EXHAUSTED',
      message: 'PostgreSQL connection pool saturated on fulfillment-db-primary',
    });
    const del = await repo.createDelivery({
      tenant_id: DEFAULT_TENANT_ID,
      event_id: event.id,
      endpoint_id: orderEp.id,
      event_type: event.event_type,
      max_attempts: 4,
      status: 'dead_letter',
      attempt_count: 4,
      next_attempt_at: null,
      last_status_code: 503,
      last_latency_ms: 1420,
      last_error: `HTTP 503: ${errBody}`,
      last_response_body: errBody,
      created_at: ts,
    });
    for (let attempt = 1; attempt <= 4; attempt++) {
      await repo.recordAttempt({
        delivery_id: del.id,
        endpoint_id: orderEp.id,
        attempt_number: attempt,
        status_code: 503,
        latency_ms: 980 + attempt * 110,
        success: false,
        error_message: `HTTP 503: ${errBody}`,
        response_body: errBody,
        request_headers: {
          'x-pulsegrid-event-id': event.id,
          'x-pulsegrid-event-type': event.event_type,
        },
        signature_valid: true,
        backoff_ms: attempt < 4 ? 700 * attempt : null,
        created_at: ts,
      });
    }
  }
}
