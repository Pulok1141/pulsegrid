# ADR-001: Dual-Adapter Persistence & Queue Architecture

## Status
Accepted

## Context
PulseGrid is a distributed webhook and event delivery platform designed for production deployments backed by **PostgreSQL** (transactional durability, JSONB payload storage, indexed audit history) and **Redis** (delayed retry scheduling via Sorted Sets, atomic sliding-window rate limiting via Lua scripts, and Pub/Sub for SSE fan-out).

However, requiring Docker + external Postgres + Redis just to run unit tests or evaluate the repository locally creates high friction for contributors and technical reviewers.

## Decision
Isolate storage and coordination behind strict TypeScript interfaces (`DatabaseAdapter` and `QueueBroker`):

1. **Database (`DatabaseAdapter`)**:
   - **Production (`PostgresAdapter`)**: Uses `pg.Pool` against PostgreSQL 16 when `DATABASE_URL` is configured.
   - **Local / Test (`PgliteAdapter`)**: Uses `@electric-sql/pglite` (WebAssembly PostgreSQL 16) when `DATABASE_URL` is omitted. Both adapters execute the **exact same PostgreSQL DDL, parameterized queries, JSONB operators, and migrations**.
2. **Queue, Rate Limiting & Pub/Sub (`QueueBroker`)**:
   - **Production (`RedisBroker`)**: Uses `ioredis` with Redis Sorted Sets (`ZADD`/`ZRANGEBYSCORE`) for delayed exponential-backoff retries, atomic Lua scripts for sliding-window rate limits, and Redis Pub/Sub for multi-instance SSE fan-out.
   - **Local / Test (`MemoryBroker`)**: Faithful in-memory implementation of the same Sorted Set scheduler, sliding-window rate limiter, and Pub/Sub primitives for fast deterministic tests and zero-infra demos.

## Consequences
- **Positive:** Identical SQL dialect and reliability semantics in CI, Docker, and zero-dependency local runs; millisecond integration tests without container startup overhead.
- **Tradeoff:** Horizontal multi-worker scaling requires `DATABASE_URL` and `REDIS_URL` to be enabled so state is shared across processes (documented in deployment config).
