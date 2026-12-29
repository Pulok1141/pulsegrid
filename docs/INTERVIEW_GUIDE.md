# PulseGrid — Interview Walkthrough & System Design Defense Guide

This guide helps you present **PulseGrid** confidently in technical interviews and answer deep follow-up questions from Senior/Staff engineers.

---

## 1. The 30-Second Elevator Pitch

> "I built **PulseGrid**, a fault-tolerant webhook and event delivery platform with a built-in chaos engineering lab and a polyglot Python AI triage service. It ingests events with PostgreSQL-backed idempotency deduplication, delivers HMAC-SHA256 signed webhooks asynchronously with full-jitter exponential backoff, isolates failing targets using per-endpoint circuit breakers and sliding-window rate limits, and routes exhausted deliveries to a Dead-Letter Queue. When failures happen, a dedicated FastAPI ML microservice clusters errors via TF-IDF cosine similarity, detects breaking JSON schema drift against healthy baselines, and recommends which deliveries are safe to batch-replay."

---

## 2. The 2-Minute Live Demo Script

Run all 3 services locally (`npm run dev:api`, `npm run dev:ai`, `npm run dev:web`) or via `docker compose up`, then open `http://localhost:3000`:

1. **Overview Tab (20s):** Point out the live SSE indicator, runtime stack pills (`Postgres/PGlite`, `Redis/Memory`, `Python AI`), latency percentiles (`p50/p95/p99`), and endpoint circuit breaker matrix.
2. **Idempotency Proof (20s):** Switch to **Chaos Lab** -> click **Send with Key** twice with the same `Idempotency-Key`. Show HTTP `202` on first call and HTTP `200 (deduplicated)` on the second call — zero duplicate deliveries.
3. **Live Outage & Circuit Breaker (30s):** Click **1. Payment Gateway 500 Outage** -> switch back to **Overview** and watch real-time SSE retries with full-jitter backoff, Billing Ledger tripping `CLOSED -> OPEN`, and failures landing in the Dead-Letter Queue.
4. **Schema Drift + Python AI Triage (30s):** Click **3. Schema Drift Regression** -> click **AI Triage** in the header. Show how Python FastAPI separates the HTTP 422 schema regression from the HTTP 500 outage, flags `amount: number -> string` and missing `currency`, and marks schema-drifted items **Hold Replay** while marking transient 500s **Safe Replay**.
5. **Recovery & Replay (20s):** Click **4. Recover All**, open **Dead-Letter Queue**, and hit **Batch Replay** — watch the circuit reset and deliveries succeed live!

---

## 3. High-Frequency Interview Questions & Strong Answers

### Q1: How do you guarantee duplicate producer retries don't send duplicate webhooks?
- **Answer:** Every event ingestion supports an `Idempotency-Key` header backed by a **PostgreSQL unique partial index** `CREATE UNIQUE INDEX ON events (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`. Under concurrent race conditions, the unique constraint violation (`23505`) is caught cleanly and resolves to the original event (`HTTP 200`, `deduplicated: true`) without scheduling extra deliveries. Our `scripts/benchmark.mjs` proves this with 20 simultaneous identical requests (`1 created, 19 deduplicated`).

### Q2: Why Full-Jitter Exponential Backoff instead of fixed delays or plain exponential backoff?
- **Answer:** Plain exponential backoff (`1s, 2s, 4s, 8s`) causes synchronized retry waves (thundering herds) when an upstream service recovers after a brief outage. Full jitter (`random(floor, min(cap, base * 2^(attempt-1)))`) spreads retries uniformly across the window. Additionally, PulseGrid inspects HTTP `Retry-After` headers on `429`/`503` responses so we respect downstream backpressure.

### Q3: Why use a Per-Endpoint Circuit Breaker if you already have retries?
- **Answer:** Retries handle transient blips; circuit breakers prevent **retry storms** during prolonged outages and protect worker concurrency for *other* healthy tenants/endpoints. After 5 consecutive failures on one target, its circuit transitions `CLOSED -> OPEN`, short-circuiting dispatches during cooldown before probing in `HALF_OPEN`. Healthy endpoints continue operating unaffected (bulkhead isolation).

### Q4: How do consumers verify webhook authenticity and prevent replay attacks?
- **Answer:** Outbound requests include `X-PulseGrid-Signature: t=<unix_ts>,v1=<hex_hmac>` computed via `HMAC-SHA256(secret, "${ts}.${rawBody}")`. Receivers verify the digest using `crypto.timingSafeEqual` (preventing timing side-channel leaks) and reject timestamps outside a 5-minute tolerance window to stop replay attacks.

### Q5: Why split AI Triage into a separate Python FastAPI service instead of writing it in Node.js?
- **Answer:** Two reasons: (1) **Workload isolation** — CPU-bound text vectorization, cosine clustering, and recursive payload diffing shouldn't block the latency-sensitive Node.js event loop dispatching webhooks; (2) **Ecosystem alignment** — Python/FastAPI with Pydantic v2 is the standard runtime for ML/AI orchestration. The Node.js API also implements strict timeouts and a graceful degraded fallback if the AI service is offline.

### Q6: How does the system scale horizontally in production?
- **Answer:** When `DATABASE_URL` (PostgreSQL) and `REDIS_URL` (Redis) are configured:
  - Multiple stateless API & worker instances share durable state in PostgreSQL.
  - Redis Sorted Sets (`ZRANGEBYSCORE` + `ZREM` inside an atomic Lua script) coordinate delayed retry scheduling so two workers never pop the same due delivery twice.
  - Atomic Redis Lua sliding-window rate limiters enforce global per-endpoint quotas across all worker replicas.
  - Redis Pub/Sub fans out SSE telemetry events to every connected dashboard instance.
