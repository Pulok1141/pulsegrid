# PulseGrid REST & Streaming API Reference

- **Base URL:** `http://localhost:4000`
- **Authentication:** Include `X-API-Key: pg_demo_live_key_2026` (or `Authorization: Bearer <key>`) on all `/api/v1/*` routes.
- **OpenAPI Spec:** `GET /openapi.json`
- **Prometheus Metrics:** `GET /metrics`

---

## Core Endpoints

### 1. Ingest Event (with Idempotency)
```bash
curl -X POST http://localhost:4000/api/v1/events \
  -H "Content-Type: application/json" \
  -H "X-API-Key: pg_demo_live_key_2026" \
  -H "Idempotency-Key: order-9941-paid" \
  -d '{
    "event_type": "payment.succeeded",
    "source": "checkout-api",
    "payload": {
      "transaction_id": "tx_9941",
      "amount": 129.99,
      "currency": "USD",
      "customer_id": "cus_42"
    }
  }'
```
- Returns `202 Accepted` on first ingestion (`deduplicated: false`) and fans out async webhook deliveries to all matching subscribed endpoints.
- Returns `200 OK` on repeated calls with the same `Idempotency-Key` (`deduplicated: true`) with zero duplicate deliveries.

### 2. Inspect Delivery Waterfall
```bash
curl -H "X-API-Key: pg_demo_live_key_2026" \
  http://localhost:4000/api/v1/deliveries/<delivery_id>
```
Returns the delivery record, original event payload, and every attempt (`attempt_number`, `status_code`, `latency_ms`, `signature_valid`, `backoff_ms`, `response_body`).

### 3. Batch Replay Dead-Letter Queue
```bash
curl -X POST http://localhost:4000/api/v1/deliveries/replay-batch \
  -H "Content-Type: application/json" \
  -H "X-API-Key: pg_demo_live_key_2026" \
  -d '{ "reset_circuit": true, "limit": 50 }'
```

### 4. Trigger Chaos Scenario
```bash
# Available scenarios: payment-outage | rate-limit-storm | schema-drift | recover-all
curl -X POST http://localhost:4000/api/v1/chaos/scenarios/schema-drift \
  -H "X-API-Key: pg_demo_live_key_2026"
```

### 5. Run Python AI Root-Cause Triage
```bash
curl -X POST http://localhost:4000/api/v1/triage/analyze \
  -H "X-API-Key: pg_demo_live_key_2026"
```

### 6. Subscribe to Real-Time SSE Stream
```bash
curl -N "http://localhost:4000/api/v1/stream?api_key=pg_demo_live_key_2026"
```
Emits live `event: pulse` frames for `event.ingested`, `delivery.succeeded`, `delivery.retrying`, `delivery.dead_letter`, `circuit.transition`, `delivery.replayed`, and `triage.completed`.
