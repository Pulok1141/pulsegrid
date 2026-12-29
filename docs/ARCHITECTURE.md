# PulseGrid System Architecture

## 1. End-to-End Request & Delivery Flow

```mermaid
flowchart LR
  Producer["Upstream Event Producer"] -->|"POST /api/v1/events + Idempotency-Key"| API["Node.js Fastify Control Plane (:4000)"]
  API -->|"Unique Partial Index Check + Fan-out"| PG[("PostgreSQL 16 / PGlite")]
  API -->|"ZADD Delayed Score"| Redis[("Redis 7 / Memory Broker")]
  Redis -->|"Atomic Lua ZRANGEBYSCORE"| Worker["Async Delivery Worker"]
  Worker -->|"Sliding Window Rate Limit + Circuit Breaker"| Target["Webhook Target / Chaos Sandbox"]
  Target -->|"HTTP 2xx / 422 / 429 / 5xx"| Worker
  Worker -->|"Full-Jitter Backoff Retry or DLQ"| PG
  Worker -->|"Pub/Sub Events"| SSE["SSE Telemetry Stream"]
  SSE -->|"Live Updates"| Web["Next.js Mission Control UI (:3000)"]
  API -->|"POST /api/v1/triage (Failures + Baselines)"| AI["Python FastAPI AI Triage (:8001)"]
  AI -->|"TF-IDF Clusters + Schema Drift + Z-Score"| API
```

## 2. Circuit Breaker State Machine

```mermaid
stateDiagram-v2
  [*] --> CLOSED
  CLOSED --> OPEN: consecutive_failures >= 5
  OPEN --> HALF_OPEN: cooldown window elapsed
  HALF_OPEN --> CLOSED: probe attempt succeeds (2xx)
  HALF_OPEN --> OPEN: probe attempt fails
  OPEN --> CLOSED: operator manual reset / batch replay
```

## 3. Relational Data Model

```mermaid
erDiagram
  ENDPOINTS ||--o{ DELIVERIES : receives
  EVENTS ||--o{ DELIVERIES : fans_out_to
  DELIVERIES ||--o{ DELIVERY_ATTEMPTS : records

  ENDPOINTS {
    text id PK
    text tenant_id
    text slug
    text url
    text secret
    jsonb subscribed_events
    int rate_limit_per_min
    text circuit_state
    int consecutive_failures
  }

  EVENTS {
    text id PK
    text tenant_id
    text event_type
    text idempotency_key
    jsonb payload
    timestamptz created_at
  }

  DELIVERIES {
    text id PK
    text event_id FK
    text endpoint_id FK
    text status
    int attempt_count
    int max_attempts
    int last_status_code
    int last_latency_ms
  }

  DELIVERY_ATTEMPTS {
    text id PK
    text delivery_id FK
    int attempt_number
    int status_code
    int latency_ms
    boolean success
    boolean signature_valid
    int backoff_ms
  }
```

## 4. Failure Modes & Mitigations

| Failure Mode | PulseGrid Mechanism |
| :--- | :--- |
| Producer retries same event twice | PostgreSQL unique partial index `(tenant_id, idempotency_key)` catches races & deduplicates atomically |
| Payload tampering or replay attack | HMAC-SHA256 `t=<ts>,v1=<digest>` verified via constant-time comparison + 300s replay window |
| Downstream 500 outage / retry storm | AWS Full-Jitter exponential backoff + per-endpoint circuit breaker (`OPEN` after 5 consecutive failures) |
| Downstream 429 rate-limit storm | Honors HTTP `Retry-After` header + atomic Redis Lua sliding-window rate limiter |
| Breaking producer JSON schema change | Python FastAPI compares failing vs. healthy payload trees recursively & flags `Hold Replay` |
| Python AI Triage service unreachable | Strict timeout in Node.js API + degraded local endpoint-grouping fallback so core delivery never blocks |
