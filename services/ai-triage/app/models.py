from typing import Any, Literal
from pydantic import BaseModel, Field


class FailureSample(BaseModel):
    delivery_id: str
    event_id: str
    event_type: str
    endpoint_id: str
    endpoint_name: str
    endpoint_slug: str
    status: str = "dead_letter"
    status_code: int | None = None
    latency_ms: int | None = None
    error_message: str | None = None
    response_body: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    created_at: str | None = None


class HealthyBaselineSample(BaseModel):
    event_type: str
    endpoint_slug: str
    latency_ms: int = 45
    payload: dict[str, Any] = Field(default_factory=dict)
    created_at: str | None = None


class TriageRequest(BaseModel):
    failures: list[FailureSample] = Field(default_factory=list)
    healthy_baselines: list[HealthyBaselineSample] = Field(default_factory=list)
    similarity_threshold: float = Field(default=0.42, ge=0.1, le=0.95)


class FailureCluster(BaseModel):
    cluster_id: str
    label: str
    category: Literal[
        "schema_drift",
        "upstream_5xx",
        "rate_limited",
        "timeout_network",
        "auth_signature",
        "client_4xx",
    ]
    count: int
    avg_similarity: float
    dominant_status_code: int | None
    endpoint_id: str
    endpoint_name: str
    endpoint_slug: str
    event_types: list[str]
    top_terms: list[str]
    sample_error: str
    delivery_ids: list[str]


class SchemaDriftFinding(BaseModel):
    event_type: str
    field_path: str
    drift_type: Literal["type_mismatch", "missing_field", "unexpected_field"]
    severity: Literal["critical", "warning"]
    expected_type: str | None
    observed_type: str | None
    baseline_presence_pct: float
    failure_presence_pct: float
    affected_deliveries: int
    explanation: str


class LatencyAnomaly(BaseModel):
    endpoint_slug: str
    metric: str
    baseline_mean_ms: float
    observed_mean_ms: float
    z_score: float
    severity: Literal["critical", "warning"]
    description: str


class RecommendedAction(BaseModel):
    action_type: Literal["replay_cluster", "fix_schema_contract", "reset_circuit", "tune_rate_limit"]
    title: str
    rationale: str
    priority: Literal["high", "medium", "low"]
    safe_to_auto_replay: bool
    endpoint_id: str | None = None
    delivery_ids: list[str] = Field(default_factory=list)


class TriageResponse(BaseModel):
    mode: Literal["local-ml", "hybrid-gemini", "hybrid-openai"]
    model: str
    summary: str
    confidence: float
    analyzed_failures: int
    clusters: list[FailureCluster]
    schema_drifts: list[SchemaDriftFinding]
    anomalies: list[LatencyAnomaly]
    recommended_actions: list[RecommendedAction]


class SchemaDiffRequest(BaseModel):
    event_type: str
    baseline_payloads: list[dict[str, Any]]
    candidate_payloads: list[dict[str, Any]]
