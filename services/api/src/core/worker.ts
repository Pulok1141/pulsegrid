import type { AppConfig } from '../config.js';
import type { QueueBroker } from '../broker/adapter.js';
import type { PulseGridRepository } from '../db/repository.js';
import { signWebhookPayload } from './hmac.js';
import { computeRetryDelayMs } from './backoff.js';
import {
  evaluateCircuitAfterAttempt,
  evaluateCircuitBeforeDispatch,
} from './circuit-breaker.js';

export class DeliveryWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private inFlight = 0;

  constructor(
    private readonly repo: PulseGridRepository,
    private readonly broker: QueueBroker,
    private readonly config: AppConfig,
  ) {}

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.recoverPendingDeliveries();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.config.workerPollIntervalMs);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async recoverPendingDeliveries(): Promise<number> {
    const pending = await this.repo.listPendingDeliveriesForRecovery();
    for (const del of pending) {
      const runAt = del.next_attempt_at ? Date.parse(del.next_attempt_at) : Date.now();
      await this.broker.enqueueDelivery(del.id, Number.isFinite(runAt) ? runAt : Date.now());
    }
    return pending.length;
  }

  /**
   * Processes one batch of due deliveries. Also callable directly in tests for deterministic runs.
   */
  async tick(): Promise<number> {
    const availableSlots = this.config.workerConcurrency - this.inFlight;
    if (availableSlots <= 0) return 0;

    const deliveryIds = await this.broker.popDueDeliveries(Date.now(), availableSlots);
    if (deliveryIds.length === 0) return 0;

    await Promise.all(deliveryIds.map((id) => this.processDelivery(id)));
    return deliveryIds.length;
  }

  async processDelivery(deliveryId: string): Promise<void> {
    this.inFlight += 1;
    try {
      const delivery = await this.repo.getDeliveryById(deliveryId);
      if (!delivery || delivery.status === 'delivered' || delivery.status === 'dead_letter') {
        return;
      }

      const [event, endpoint] = await Promise.all([
        this.repo.getEventById(delivery.event_id),
        this.repo.getEndpointById(delivery.endpoint_id),
      ]);

      if (!event || !endpoint || !endpoint.enabled) {
        await this.repo.updateDeliveryState(delivery.id, {
          status: 'dead_letter',
          last_error: !endpoint?.enabled
            ? 'Endpoint disabled before delivery'
            : 'Missing event or endpoint record',
          next_attempt_at: null,
        });
        return;
      }

      const circuitConfig = {
        failureThreshold: this.config.circuitFailureThreshold,
        cooldownMs: this.config.circuitCooldownMs,
      };

      // 1. Evaluate Circuit Breaker before dispatch
      const cbDecision = evaluateCircuitBeforeDispatch(endpoint, circuitConfig);
      if (cbDecision.transitioned) {
        await this.repo.updateEndpointCircuit(
          endpoint.id,
          cbDecision.nextState,
          endpoint.consecutive_failures,
          endpoint.circuit_opened_at,
        );
        await this.broker.publishStream({
          type: 'circuit.transition',
          timestamp: new Date().toISOString(),
          data: {
            endpoint_id: endpoint.id,
            endpoint_name: endpoint.name,
            endpoint_slug: endpoint.slug,
            from: endpoint.circuit_state,
            to: cbDecision.nextState,
          },
        });
      }

      if (!cbDecision.allow) {
        const deferMs = Math.min(cbDecision.retryAfterMs ?? 3000, this.config.backoffMaxMs);
        const nextAt = new Date(Date.now() + deferMs).toISOString();
        const nextAttemptNum = delivery.attempt_count + 1;

        await this.repo.recordAttempt({
          delivery_id: delivery.id,
          endpoint_id: endpoint.id,
          attempt_number: nextAttemptNum,
          status_code: 503,
          latency_ms: 1,
          success: false,
          error_message: `Circuit breaker OPEN for ${endpoint.name}; short-circuited`,
          response_body: JSON.stringify({
            error: 'CIRCUIT_OPEN',
            endpoint: endpoint.slug,
            retry_after_ms: deferMs,
          }),
          request_headers: {},
          signature_valid: null,
          backoff_ms: nextAttemptNum < delivery.max_attempts ? deferMs : null,
        });

        if (nextAttemptNum >= delivery.max_attempts) {
          await this.repo.updateDeliveryState(delivery.id, {
            status: 'dead_letter',
            attempt_count: nextAttemptNum,
            next_attempt_at: null,
            last_status_code: 503,
            last_latency_ms: 1,
            last_error: `Circuit breaker OPEN — exhausted ${delivery.max_attempts} attempts`,
            last_response_body: JSON.stringify({ error: 'CIRCUIT_OPEN' }),
          });
          await this.broker.publishStream({
            type: 'delivery.dead_letter',
            timestamp: new Date().toISOString(),
            data: {
              delivery_id: delivery.id,
              event_id: event.id,
              event_type: event.event_type,
              endpoint_name: endpoint.name,
              reason: 'CIRCUIT_OPEN',
            },
          });
        } else {
          await this.repo.updateDeliveryState(delivery.id, {
            status: 'retrying',
            attempt_count: nextAttemptNum,
            next_attempt_at: nextAt,
            last_status_code: 503,
            last_latency_ms: 1,
            last_error: `Circuit breaker OPEN; deferred ${deferMs}ms`,
            last_response_body: JSON.stringify({ error: 'CIRCUIT_OPEN' }),
          });
          await this.broker.enqueueDelivery(delivery.id, Date.now() + deferMs);
          await this.broker.publishStream({
            type: 'delivery.retrying',
            timestamp: new Date().toISOString(),
            data: {
              delivery_id: delivery.id,
              event_type: event.event_type,
              endpoint_name: endpoint.name,
              attempt: nextAttemptNum,
              backoff_ms: deferMs,
              status_code: 503,
            },
          });
        }
        return;
      }

      // 2. Enforce Per-Endpoint Sliding-Window Rate Limit
      const rl = await this.broker.checkRateLimit(endpoint.id, endpoint.rate_limit_per_min);
      if (!rl.allowed) {
        const deferMs = Math.min(rl.retryAfterMs, this.config.backoffMaxMs);
        await this.repo.updateDeliveryState(delivery.id, {
          status: 'retrying',
          next_attempt_at: new Date(Date.now() + deferMs).toISOString(),
          last_error: `Local endpoint rate limit (${endpoint.rate_limit_per_min}/min) reached; deferred ${deferMs}ms`,
        });
        await this.broker.enqueueDelivery(delivery.id, Date.now() + deferMs);
        return;
      }

      // 3. Dispatch Signed HTTP Webhook
      const attemptNumber = delivery.attempt_count + 1;
      await this.repo.updateDeliveryState(delivery.id, { status: 'delivering' });

      const rawBody = JSON.stringify({
        id: event.id,
        type: event.event_type,
        created_at: event.created_at,
        data: event.payload,
      });

      const signed = signWebhookPayload(endpoint.secret, rawBody);
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'user-agent': 'PulseGrid-Webhook-Engine/1.0',
        'x-pulsegrid-event-id': event.id,
        'x-pulsegrid-delivery-id': delivery.id,
        'x-pulsegrid-event-type': event.event_type,
        'x-pulsegrid-attempt': String(attemptNumber),
        'x-pulsegrid-signature': signed.header,
      };

      const start = performance.now();
      let statusCode: number | null = null;
      let responseBody: string | null = null;
      let errorMessage: string | null = null;
      let retryAfterHeader: string | null = null;
      let signatureValid: boolean | null = null;
      let success = false;

      try {
        const res = await fetch(endpoint.url, {
          method: 'POST',
          headers,
          body: rawBody,
          signal: AbortSignal.timeout(this.config.deliveryTimeoutMs),
        });

        statusCode = res.status;
        retryAfterHeader = res.headers.get('retry-after');
        const sigHeader = res.headers.get('x-pulsegrid-hmac-verified');
        if (sigHeader === 'true') signatureValid = true;
        else if (sigHeader === 'false') signatureValid = false;

        const text = await res.text();
        responseBody = text.slice(0, 1500);
        success = res.status >= 200 && res.status < 300;
        if (!success) {
          errorMessage = `HTTP ${res.status}: ${responseBody || res.statusText}`;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errorMessage =
          msg.includes('Timeout') || msg.includes('aborted')
            ? `Delivery timed out after ${this.config.deliveryTimeoutMs}ms`
            : `Network error: ${msg}`;
      }

      const latencyMs = Math.max(1, Math.round(performance.now() - start));

      // 4. Update Circuit Breaker state based on outcome
      const refreshedEndpoint = {
        ...endpoint,
        circuit_state: cbDecision.nextState,
      };
      const cbOutcome = evaluateCircuitAfterAttempt(refreshedEndpoint, success, circuitConfig);
      await this.repo.updateEndpointCircuit(
        endpoint.id,
        cbOutcome.nextState,
        cbOutcome.consecutiveFailures,
        cbOutcome.openedAt,
      );

      if (cbOutcome.transitioned) {
        await this.broker.publishStream({
          type: 'circuit.transition',
          timestamp: new Date().toISOString(),
          data: {
            endpoint_id: endpoint.id,
            endpoint_name: endpoint.name,
            endpoint_slug: endpoint.slug,
            from: refreshedEndpoint.circuit_state,
            to: cbOutcome.nextState,
            consecutive_failures: cbOutcome.consecutiveFailures,
          },
        });
      }

      // 5. Persist attempt & next delivery state
      if (success) {
        await this.repo.recordAttempt({
          delivery_id: delivery.id,
          endpoint_id: endpoint.id,
          attempt_number: attemptNumber,
          status_code: statusCode,
          latency_ms: latencyMs,
          success: true,
          error_message: null,
          response_body: responseBody,
          request_headers: headers,
          signature_valid: signatureValid,
          backoff_ms: null,
        });

        await this.repo.updateDeliveryState(delivery.id, {
          status: 'delivered',
          attempt_count: attemptNumber,
          next_attempt_at: null,
          last_status_code: statusCode,
          last_latency_ms: latencyMs,
          last_error: null,
          last_response_body: responseBody,
          completed_at: new Date().toISOString(),
        });

        await this.broker.publishStream({
          type: 'delivery.succeeded',
          timestamp: new Date().toISOString(),
          data: {
            delivery_id: delivery.id,
            event_id: event.id,
            event_type: event.event_type,
            endpoint_id: endpoint.id,
            endpoint_name: endpoint.name,
            status_code: statusCode,
            latency_ms: latencyMs,
            attempt: attemptNumber,
          },
        });
        return;
      }

      // Non-2xx or network error
      const isExhausted = attemptNumber >= delivery.max_attempts;
      const backoffMs = isExhausted
        ? null
        : computeRetryDelayMs({
            attempt: attemptNumber,
            baseMs: this.config.backoffBaseMs,
            maxMs: this.config.backoffMaxMs,
            retryAfterHeader,
          });

      await this.repo.recordAttempt({
        delivery_id: delivery.id,
        endpoint_id: endpoint.id,
        attempt_number: attemptNumber,
        status_code: statusCode,
        latency_ms: latencyMs,
        success: false,
        error_message: errorMessage,
        response_body: responseBody,
        request_headers: headers,
        signature_valid: signatureValid,
        backoff_ms: backoffMs,
      });

      if (isExhausted) {
        await this.repo.updateDeliveryState(delivery.id, {
          status: 'dead_letter',
          attempt_count: attemptNumber,
          next_attempt_at: null,
          last_status_code: statusCode,
          last_latency_ms: latencyMs,
          last_error: errorMessage,
          last_response_body: responseBody,
        });

        await this.broker.publishStream({
          type: 'delivery.dead_letter',
          timestamp: new Date().toISOString(),
          data: {
            delivery_id: delivery.id,
            event_id: event.id,
            event_type: event.event_type,
            endpoint_id: endpoint.id,
            endpoint_name: endpoint.name,
            status_code: statusCode,
            latency_ms: latencyMs,
            error: errorMessage,
          },
        });
      } else {
        const nextRunAt = Date.now() + (backoffMs ?? this.config.backoffBaseMs);
        await this.repo.updateDeliveryState(delivery.id, {
          status: 'retrying',
          attempt_count: attemptNumber,
          next_attempt_at: new Date(nextRunAt).toISOString(),
          last_status_code: statusCode,
          last_latency_ms: latencyMs,
          last_error: errorMessage,
          last_response_body: responseBody,
        });
        await this.broker.enqueueDelivery(delivery.id, nextRunAt);

        await this.broker.publishStream({
          type: 'delivery.retrying',
          timestamp: new Date().toISOString(),
          data: {
            delivery_id: delivery.id,
            event_id: event.id,
            event_type: event.event_type,
            endpoint_id: endpoint.id,
            endpoint_name: endpoint.name,
            status_code: statusCode,
            latency_ms: latencyMs,
            attempt: attemptNumber,
            backoff_ms: backoffMs,
          },
        });
      }
    } finally {
      this.inFlight = Math.max(0, this.inFlight - 1);
    }
  }
}
