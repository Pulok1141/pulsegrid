# PulseGrid

**Fault-Tolerant Webhook & Event Delivery Engine · Live Chaos Lab · Python AI Root-Cause Triage**

**Live Interactive Demo:** [https://pulsegrid-wine.vercel.app](https://pulsegrid-wine.vercel.app/) &nbsp;|&nbsp; **Repository:** [github.com/Pulok1141/pulsegrid](https://github.com/Pulok1141/pulsegrid)

PulseGrid is a full-stack, polyglot distributed-systems platform built to showcase production-grade backend reliability, real-time observability, and applied AI incident diagnostics.

> **Zero-friction evaluation:** Runs locally in seconds with **zero external databases or paid API keys** (embedded WASM PostgreSQL via PGlite, in-memory Redis-compatible broker, and a local TF-IDF/schema-drift ML engine) — and switches seamlessly to **PostgreSQL 16 + Redis 7 + Gemini/OpenAI** via environment variables or `docker compose up`.

---

## Architecture

```mermaid
flowchart LR
  Client["Event Producer / Chaos Lab"] -->|"POST /api/v1/events\nIdempotency-Key"| API["Node.js Fastify API (:4000)"]
  API -->|"Unique Partial Index\nJSONB Audit Trail"| DB[("PostgreSQL 16 / PGlite")]
  API -->|"Delayed Sorted Set\nLua Rate Limiter"| Broker[("Redis 7 / Memory Broker")]
  Broker -->|"Atomic Pop Due Jobs"| Worker["Async Delivery Worker"]
  Worker -->|"HMAC-SHA256 Signed HTTP\nCircuit Breaker + Full-Jitter Backoff"| Target["Webhook Targets / Chaos Sandbox"]
  Worker -->|"Pub/Sub Stream"| SSE["SSE Real-Time Feed"]
  SSE --> UI["Next.js Mission Control (:3000)"]
  API -->|"Failures + Healthy Baselines"| AI["Python FastAPI AI Triage (:8001)"]
  AI -->|"TF-IDF Clusters\nSchema Drift + Z-Score"| API
```

Read the full deep dive in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and our Architecture Decision Records in [docs/adr/](docs/adr/).

---

## 6 Core Engineering Pillars

1. **Idempotent Event Ingestion & Fan-Out (`Node.js / Fastify / PostgreSQL`)**
   - `Idempotency-Key` deduplication enforced by a PostgreSQL unique partial index `(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
   - Wildcard & exact topic routing (`*`, `payment.*`, `order.created`) with tenant isolation and API-key auth.
2. **Cryptographic Signing, Full-Jitter Retries & Circuit Breakers**
   - Stripe/Svix-style `X-PulseGrid-Signature: t=<unix_ts>,v1=<hmac_sha256>` verified with constant-time `crypto.timingSafeEqual` and a 300s replay tolerance window.
   - AWS **Full-Jitter Exponential Backoff** honoring HTTP `Retry-After` headers on `429`/`503`.
   - Per-endpoint **Circuit Breaker** (`CLOSED -> OPEN -> HALF_OPEN -> CLOSED`) + atomic Redis Lua **Sliding-Window Rate Limiter**.
3. **Dead-Letter Queue (DLQ) & Controlled Replay**
   - Exhausted deliveries transition to `dead_letter` with complete per-attempt latency waterfalls, headers, and response snapshots.
   - Single-delivery and filtered batch replay with automatic circuit reset.
4. **Built-In Live Chaos Engineering Lab**
   - Realistic local sandbox receivers (`/sandbox/targets/:slug`) verify real HMAC signatures and inject live faults: `500 Cascade`, `429 Rate-Limit Storm`, `High Latency`, `Network Timeout`, `Intermittent 502`, and `Strict Schema (422)`.
   - Four one-click demo scenarios (`payment-outage`, `rate-limit-storm`, `schema-drift`, `recover-all`) plus a live burst & idempotency race tester.
5. **Polyglot Python FastAPI AI Root-Cause Triage (`services/ai-triage`)**
   - **TF-IDF + Cosine Similarity Clustering**: Normalizes random IDs and groups noisy delivery failures by root cause.
   - **Recursive JSON Schema-Drift Detector**: Compares failing payload trees against recent healthy baselines to catch breaking type changes (`amount: number -> string`), missing required fields (`currency`), and field renames.
   - **Statistical Latency Anomaly Detection**: Flags per-endpoint Z-score latency spikes against rolling healthy baselines.
   - **Hybrid Synthesis**: Works offline with zero API keys (`local-ml`), and automatically upgrades executive summaries when `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured — always separating **Safe Replay** clusters from **Hold Replay (Fix Schema First)** clusters.
6. **Real-Time Mission Control UI & Observability (`Next.js / TypeScript / Recharts`)**
   - Live Server-Sent Events (SSE) stream, `p50`/`p95`/`p99` latency analytics, Prometheus `/metrics` exposition, OpenAPI 3.0 `/openapi.json`, and an interactive HMAC-SHA256 Sign & Verify playground.

---

## Quick Start

### Option A: Zero-Docker Local Mode (Fastest — 60 seconds)

Prerequisites: **Node.js 20+** and **[uv](https://docs.astral.sh/uv/)** (Python 3.11+ managed automatically).

```bash
# 1. Install Node.js workspace & Python dependencies
npm install
uv --directory services/ai-triage sync

# 2. Launch all 3 services together:
# Windows PowerShell:
.\scripts\dev-local.ps1

# macOS / Linux:
./scripts/dev-local.sh
```

Or start each service in its own terminal:
```bash
npm run dev:ai    # Python FastAPI AI Triage -> http://localhost:8001
npm run dev:api   # Node.js Control Plane    -> http://localhost:4000
npm run dev:web   # Next.js Mission Control  -> http://localhost:3000
```

Open **http://localhost:3000** — demo endpoints, historical healthy baselines, and sample DLQ incidents are pre-seeded automatically!

### Option B: Full Production Stack with Docker Compose (`PostgreSQL 16 + Redis 7`)

```bash
cp .env.example .env
# Optional: add GEMINI_API_KEY or OPENAI_API_KEY in .env for hybrid LLM summaries
docker compose up --build
```

---

## Verified Tests & Benchmark Results

### Automated Test Suite (`16 / 16` Passing)

```bash
npm run test:api   # Vitest: 10/10 unit + end-to-end integration tests (real embedded Postgres + HTTP delivery)
npm run test:ai    # Pytest:  6/6 ML clustering, recursive schema-drift, Z-score anomaly & FastAPI tests
npm run build      # TypeScript compile (@pulsegrid/api) + Next.js production build (@pulsegrid/web)
```

### Live Load & Concurrency Benchmark (`node scripts/benchmark.mjs 200 20`)

Measured locally against the single-process embedded PGlite + Memory broker (`200` events, `20` concurrent workers):

| Metric | Measured Result | Notes |
| :--- | :--- | :--- |
| Events Ingested | **200 / 200 (0 failed)** | 100% acceptance under 20-way concurrency |
| Embedded Throughput | **45.6 events/sec** (`4.39s`) | Serialized by single-connection WASM PGlite; scales via `pg.Pool` + Redis in Docker/Prod |
| Ingestion Latency | `p50: 458.4ms` · `p95: 597.4ms` · `p99: 621.1ms` | Includes transactional event + fan-out delivery persistence |
| **20-Way Idempotency Race** | **1 Created (202) · 19 Deduped (200)** | **PASS — 0 duplicate deliveries** via unique partial index |
| **Live AI Triage Detection** | **2 clusters · 6 schema drifts · 1 latency anomaly (`z=76.3`)** | **0.97 confidence** (`local-ml`, zero external API keys) |

---

## Project Structure

```text
.
├── apps/web/                     # Next.js 15 + TypeScript + Tailwind + Recharts Mission Control UI
├── services/
│   ├── api/                      # Node.js Fastify Control Plane, Async Worker, Chaos Sandbox, Vitest suite
│   └── ai-triage/                # Python 3.12 FastAPI ML Triage (TF-IDF, Schema Drift, Z-Score, Pytest)
├── scripts/
│   ├── benchmark.mjs             # Concurrency & 20-way idempotency race benchmark harness
│   ├── dev-local.ps1             # 1-command Windows local stack launcher
│   └── dev-local.sh              # 1-command macOS/Linux local stack launcher
├── docs/
│   ├── ARCHITECTURE.md           # System, circuit-breaker, and ER Mermaid diagrams
│   ├── API.md                    # cURL examples, SSE streaming & OpenAPI guide
│   ├── INTERVIEW_GUIDE.md        # 2-minute live demo script & system design Q&A
│   └── adr/                      # Architecture Decision Records (001–003)
├── .github/workflows/ci.yml      # GitHub Actions CI across Node.js, Python, and Next.js
└── docker-compose.yml            # PostgreSQL 16 (pgvector) + Redis 7 + all 3 services
```

---

## Documentation & Interview Resources

- [System Architecture & Diagrams](docs/ARCHITECTURE.md)
- [REST & SSE API Reference](docs/API.md)
- [Architecture Decision Records (ADRs)](docs/adr/001-dual-adapter-persistence-and-queue.md)
- [2-Minute Demo Script & Interview Defense Guide](docs/INTERVIEW_GUIDE.md)

## License

[MIT](LICENSE)
