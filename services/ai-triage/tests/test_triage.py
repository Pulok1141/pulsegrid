from fastapi.testclient import TestClient
from app.anomaly import detect_latency_anomalies
from app.clustering import cluster_failures
from app.main import app
from app.models import FailureSample, HealthyBaselineSample
from app.schema_drift import detect_schema_drift_for_event_type

client = TestClient(app)


def _sample_failures() -> list[FailureSample]:
    return [
        FailureSample(
            delivery_id="del_1",
            event_id="evt_1",
            event_type="payment.succeeded",
            endpoint_id="ep_billing",
            endpoint_name="Billing Ledger Service",
            endpoint_slug="billing-ledger",
            status_code=422,
            latency_ms=55,
            error_message="HTTP 422: SCHEMA_VALIDATION_FAILED expected numeric amount",
            response_body='{"error":"SCHEMA_VALIDATION_FAILED","field":"amount"}',
            payload={
                "transaction_id": "tx_a1b2c3",
                "amount": "$120.00",
                "customer_ref": "cus_11",
                "metadata": {"region": "us-east-1", "retry_safe": "yes"},
            },
        ),
        FailureSample(
            delivery_id="del_2",
            event_id="evt_2",
            event_type="payment.succeeded",
            endpoint_id="ep_billing",
            endpoint_name="Billing Ledger Service",
            endpoint_slug="billing-ledger",
            status_code=422,
            latency_ms=61,
            error_message="HTTP 422: SCHEMA_VALIDATION_FAILED expected numeric amount",
            response_body='{"error":"SCHEMA_VALIDATION_FAILED","field":"amount"}',
            payload={
                "transaction_id": "tx_d4e5f6",
                "amount": "$89.50",
                "customer_ref": "cus_22",
                "metadata": {"region": "us-east-1", "retry_safe": "yes"},
            },
        ),
        FailureSample(
            delivery_id="del_3",
            event_id="evt_3",
            event_type="order.created",
            endpoint_id="ep_orders",
            endpoint_name="Order Fulfillment API",
            endpoint_slug="order-fulfillment",
            status_code=503,
            latency_ms=1450,
            error_message="HTTP 503: UPSTREAM_POOL_EXHAUSTED database pool saturated",
            response_body='{"error":"UPSTREAM_POOL_EXHAUSTED"}',
            payload={"order_id": "ord_99", "amount": 45.0, "currency": "USD"},
        ),
    ]


def _sample_baselines() -> list[HealthyBaselineSample]:
    return [
        HealthyBaselineSample(
            event_type="payment.succeeded",
            endpoint_slug="billing-ledger",
            latency_ms=42,
            payload={
                "transaction_id": "tx_001",
                "amount": 120.0,
                "currency": "USD",
                "customer_id": "cus_01",
                "metadata": {"region": "us-east-1", "retry_safe": True},
            },
        ),
        HealthyBaselineSample(
            event_type="payment.succeeded",
            endpoint_slug="billing-ledger",
            latency_ms=48,
            payload={
                "transaction_id": "tx_002",
                "amount": 49.0,
                "currency": "USD",
                "customer_id": "cus_02",
                "metadata": {"region": "us-east-1", "retry_safe": True},
            },
        ),
        HealthyBaselineSample(
            event_type="order.created",
            endpoint_slug="order-fulfillment",
            latency_ms=52,
            payload={"order_id": "ord_01", "amount": 80.0, "currency": "USD"},
        ),
        HealthyBaselineSample(
            event_type="order.created",
            endpoint_slug="order-fulfillment",
            latency_ms=64,
            payload={"order_id": "ord_02", "amount": 35.0, "currency": "USD"},
        ),
    ]


def test_tfidf_clustering_separates_schema_errors_from_503_outages() -> None:
    clusters = cluster_failures(_sample_failures())
    assert len(clusters) == 2
    categories = {c.category: c.count for c in clusters}
    assert categories["schema_drift"] == 2
    assert categories["upstream_5xx"] == 1


def test_recursive_schema_drift_detects_type_change_missing_and_unexpected_fields() -> None:
    baselines = [b.payload for b in _sample_baselines() if b.event_type == "payment.succeeded"]
    failures = [f.payload for f in _sample_failures() if f.event_type == "payment.succeeded"]

    drifts = detect_schema_drift_for_event_type("payment.succeeded", baselines, failures)
    by_path = {d.field_path: d for d in drifts}

    assert by_path["amount"].drift_type == "type_mismatch"
    assert by_path["amount"].expected_type == "number"
    assert by_path["amount"].observed_type == "string"

    assert by_path["currency"].drift_type == "missing_field"
    assert by_path["metadata.retry_safe"].drift_type == "type_mismatch"
    assert by_path["customer_ref"].drift_type == "unexpected_field"


def test_latency_anomaly_flags_high_zscore_spike() -> None:
    anomalies = detect_latency_anomalies(_sample_failures(), _sample_baselines())
    assert len(anomalies) == 1
    assert anomalies[0].endpoint_slug == "order-fulfillment"
    assert anomalies[0].z_score >= 10.0
    assert anomalies[0].severity == "critical"


def test_fastapi_triage_endpoint_returns_safe_vs_hold_replay_plan() -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    resp = client.post(
        "/api/v1/triage",
        json={
            "failures": [f.model_dump() for f in _sample_failures()],
            "healthy_baselines": [b.model_dump() for b in _sample_baselines()],
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["analyzed_failures"] == 3
    assert len(data["clusters"]) == 2
    assert len(data["schema_drifts"]) >= 3
    assert len(data["anomalies"]) == 1

    actions_by_type = {a["action_type"]: a for a in data["recommended_actions"]}
    assert actions_by_type["fix_schema_contract"]["safe_to_auto_replay"] is False
    assert actions_by_type["replay_cluster"]["safe_to_auto_replay"] is True


def test_schema_diff_endpoint() -> None:
    resp = client.post(
        "/api/v1/schema-diff",
        json={
            "event_type": "invoice.paid",
            "baseline_payloads": [{"total": 100, "currency": "USD"}],
            "candidate_payloads": [{"total": "100"}],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["drift_count"] == 2


def test_triage_handles_empty_failures_and_rate_limit_429() -> None:
    empty_resp = client.post("/api/v1/triage", json={"failures": [], "healthy_baselines": []})
    assert empty_resp.status_code == 200
    assert empty_resp.json()["analyzed_failures"] == 0
    assert empty_resp.json()["clusters"] == []

    rl_failure = FailureSample(
        delivery_id="del_rl_1",
        event_id="evt_rl_1",
        event_type="order.created",
        endpoint_id="ep_orders",
        endpoint_name="Order Fulfillment API",
        endpoint_slug="order-fulfillment",
        status_code=429,
        latency_ms=80,
        error_message="HTTP 429: RATE_LIMIT_EXCEEDED burst capacity exceeded",
        response_body='{"error":"RATE_LIMIT_EXCEEDED","retry_after_sec":2}',
        payload={"order_id": "ord_101", "amount": 50.0, "currency": "USD"},
    )
    rl_resp = client.post(
        "/api/v1/triage",
        json={"failures": [rl_failure.model_dump()], "healthy_baselines": []},
    )
    assert rl_resp.status_code == 200
    body = rl_resp.json()
    assert body["clusters"][0]["category"] == "rate_limited"
    assert body["recommended_actions"][0]["action_type"] == "tune_rate_limit"
    assert body["recommended_actions"][0]["safe_to_auto_replay"] is True

