import { describe, expect, it } from 'vitest';
import { signWebhookPayload, verifyWebhookSignature } from '../core/hmac.js';
import { computeRetryDelayMs } from '../core/backoff.js';
import {
  evaluateCircuitAfterAttempt,
  evaluateCircuitBeforeDispatch,
} from '../core/circuit-breaker.js';
import { MemoryBroker } from '../broker/memory-broker.js';

describe('HMAC-SHA256 signing & replay verification', () => {
  const secret = 'whsec_test_secret_123456';
  const body = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', data: { amount: 42 } });

  it('signs and verifies an intact payload within tolerance', () => {
    const now = 1_700_000_000;
    const signed = signWebhookPayload(secret, body, now);
    const verified = verifyWebhookSignature(secret, body, signed.header, {
      nowSec: now + 20,
      toleranceSec: 300,
    });
    expect(verified.valid).toBe(true);
    expect(verified.timestamp).toBe(now);
  });

  it('rejects a tampered body or wrong secret', () => {
    const now = 1_700_000_000;
    const signed = signWebhookPayload(secret, body, now);

    const tampered = verifyWebhookSignature(secret, `${body} `, signed.header, { nowSec: now });
    expect(tampered.valid).toBe(false);

    const wrongSecret = verifyWebhookSignature('whsec_wrong', body, signed.header, { nowSec: now });
    expect(wrongSecret.valid).toBe(false);
  });

  it('rejects replayed signatures outside the tolerance window', () => {
    const now = 1_700_000_000;
    const signed = signWebhookPayload(secret, body, now - 600);
    const verified = verifyWebhookSignature(secret, body, signed.header, {
      nowSec: now,
      toleranceSec: 300,
    });
    expect(verified.valid).toBe(false);
    expect(verified.reason).toContain('replay tolerance');
  });
});

describe('Full-jitter exponential backoff', () => {
  it('stays within [25% base, min(maxMs, base * 2^(attempt-1))]', () => {
    const minDelay = computeRetryDelayMs({
      attempt: 3,
      baseMs: 500,
      maxMs: 8000,
      rng: () => 0,
    });
    const maxDelay = computeRetryDelayMs({
      attempt: 3,
      baseMs: 500,
      maxMs: 8000,
      rng: () => 1,
    });
    expect(minDelay).toBe(125);
    expect(maxDelay).toBe(2000);
  });

  it('caps exponential growth at maxMs and honors Retry-After header', () => {
    const capped = computeRetryDelayMs({
      attempt: 10,
      baseMs: 500,
      maxMs: 5000,
      rng: () => 1,
    });
    expect(capped).toBe(5000);

    const retryAfter = computeRetryDelayMs({
      attempt: 1,
      baseMs: 500,
      maxMs: 10000,
      retryAfterHeader: '3',
    });
    expect(retryAfter).toBe(3000);
  });
});

describe('Per-endpoint circuit breaker state machine', () => {
  const cfg = { failureThreshold: 3, cooldownMs: 10_000 };

  it('opens after consecutive failure threshold and transitions to HALF_OPEN after cooldown', () => {
    const now = 1_700_000_000_000;
    const after2 = evaluateCircuitAfterAttempt(
      { circuit_state: 'CLOSED', consecutive_failures: 1, circuit_opened_at: null },
      false,
      cfg,
      now,
    );
    expect(after2.nextState).toBe('CLOSED');
    expect(after2.consecutiveFailures).toBe(2);

    const after3 = evaluateCircuitAfterAttempt(
      { circuit_state: 'CLOSED', consecutive_failures: 2, circuit_opened_at: null },
      false,
      cfg,
      now,
    );
    expect(after3.nextState).toBe('OPEN');
    expect(after3.transitioned).toBe(true);
    expect(after3.openedAt).not.toBeNull();

    const blocked = evaluateCircuitBeforeDispatch(
      { circuit_state: 'OPEN', circuit_opened_at: after3.openedAt },
      cfg,
      now + 4_000,
    );
    expect(blocked.allow).toBe(false);
    expect(blocked.nextState).toBe('OPEN');

    const probe = evaluateCircuitBeforeDispatch(
      { circuit_state: 'OPEN', circuit_opened_at: after3.openedAt },
      cfg,
      now + 10_001,
    );
    expect(probe.allow).toBe(true);
    expect(probe.nextState).toBe('HALF_OPEN');
    expect(probe.transitioned).toBe(true);

    const recovered = evaluateCircuitAfterAttempt(
      { circuit_state: 'HALF_OPEN', consecutive_failures: 3, circuit_opened_at: after3.openedAt },
      true,
      cfg,
      now + 10_500,
    );
    expect(recovered.nextState).toBe('CLOSED');
    expect(recovered.consecutiveFailures).toBe(0);
  });
});

describe('MemoryBroker delayed queue & sliding-window rate limiter', () => {
  it('pops due jobs ordered by timestamp and enforces per-minute rate limit', async () => {
    const broker = new MemoryBroker();
    const base = Date.now();
    await broker.enqueueDelivery('del_late', base + 5000);
    await broker.enqueueDelivery('del_now', base - 100);
    await broker.enqueueDelivery('del_first', base - 200);

    const due = await broker.popDueDeliveries(base, 10);
    expect(due).toEqual(['del_first', 'del_now']);
    expect(await broker.getQueueDepth()).toBe(1);

    const r1 = await broker.checkRateLimit('ep_1', 2);
    const r2 = await broker.checkRateLimit('ep_1', 2);
    const r3 = await broker.checkRateLimit('ep_1', 2);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterMs).toBeGreaterThan(0);

    await broker.close();
  });
});
