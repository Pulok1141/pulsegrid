# ADR-002: Delivery Guarantees, Idempotency, and Circuit Breaking

## Status
Accepted

## Context
Webhook consumers fail unpredictably: transient 5xx spikes, 429 rate-limit storms, slow upstream timeouts, and silent schema regressions. Naively retrying every failure immediately amplifies outages (retry storms), while dropping failures causes data loss.

## Decision
Implement a layered reliability pipeline in `@pulsegrid/api`:

1. **At-Least-Once Delivery + Ingestion Idempotency**:
   - Every event ingestion request supports an `Idempotency-Key` header (scoped per tenant).
   - A unique partial index `(tenant_id, idempotency_key)` guarantees duplicate producer retries return the original event without creating duplicate webhook deliveries.
2. **Cryptographic Authenticity (HMAC-SHA256)**:
   - Outbound deliveries include `X-PulseGrid-Signature: t=<unix_ts>,v1=<hmac_hex>` computed over `${timestamp}.${rawBody}` using the endpoint's signing secret, preventing tampering and replay attacks.
3. **Exponential Backoff with Full Jitter**:
   - Retry delay follows `delay = random(0, min(maxDelayMs, baseDelayMs * 2^(attempt - 1)))` (AWS Architecture Blog "Full Jitter" strategy) to prevent thundering herds when an endpoint recovers.
4. **Per-Endpoint Circuit Breaker**:
   - Transitions `CLOSED -> OPEN` after `N` consecutive failures (default `5`), short-circuiting new dispatches during a cooldown window (`15s` demo / configurable) before probing in `HALF_OPEN`. A successful probe closes the circuit; a failure re-opens it.
5. **Dead-Letter Queue (DLQ) & Controlled Replay**:
   - Exhausted deliveries transition to `dead_letter`, preserving full attempt history and payload snapshots for selective or batch replay once the incident is resolved.

## Consequences
- **Positive:** Protects degraded downstream consumers from retry storms while preserving 100% auditability and replayability.
- **Tradeoff:** Strict delivery ordering across retries is intentionally sacrificed in favor of head-of-line isolation; consumers are expected to handle events idempotently using `X-PulseGrid-Event-Id`.
