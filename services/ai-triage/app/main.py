import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .anomaly import detect_latency_anomalies
from .clustering import cluster_failures
from .models import SchemaDiffRequest, TriageRequest, TriageResponse
from .schema_drift import detect_all_schema_drifts, detect_schema_drift_for_event_type
from .synthesizer import synthesize_triage

app = FastAPI(
    title="PulseGrid AI Triage Service",
    version="1.0.0",
    description="Hybrid TF-IDF cosine failure clustering, recursive JSON schema-drift detection, and root-cause synthesis.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _active_mode() -> tuple[str, str]:
    if os.getenv("GEMINI_API_KEY", "").strip():
        return "hybrid-gemini", os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    if os.getenv("OPENAI_API_KEY", "").strip():
        return "hybrid-openai", os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    return "local-ml", "tfidf-cosine-schema-drift-v1"


@app.get("/health")
async def health() -> dict[str, str]:
    mode, model = _active_mode()
    return {
        "status": "ok",
        "service": "pulsegrid-ai-triage",
        "mode": mode,
        "model": model,
    }


@app.post("/api/v1/triage", response_model=TriageResponse)
async def run_triage(payload: TriageRequest) -> TriageResponse:
    clusters = cluster_failures(
        payload.failures, similarity_threshold=payload.similarity_threshold
    )
    schema_drifts = detect_all_schema_drifts(
        payload.failures, payload.healthy_baselines
    )
    anomalies = detect_latency_anomalies(
        payload.failures, payload.healthy_baselines
    )

    mode, model, summary, confidence, actions = await synthesize_triage(
        total_failures=len(payload.failures),
        clusters=clusters,
        schema_drifts=schema_drifts,
        anomalies=anomalies,
    )

    return TriageResponse(
        mode=mode,  # type: ignore[arg-type]
        model=model,
        summary=summary,
        confidence=confidence,
        analyzed_failures=len(payload.failures),
        clusters=clusters,
        schema_drifts=schema_drifts,
        anomalies=anomalies,
        recommended_actions=actions,
    )


@app.post("/api/v1/schema-diff")
async def run_schema_diff(payload: SchemaDiffRequest) -> dict[str, object]:
    drifts = detect_schema_drift_for_event_type(
        payload.event_type,
        payload.baseline_payloads,
        payload.candidate_payloads,
    )
    return {
        "event_type": payload.event_type,
        "drift_count": len(drifts),
        "drifts": [d.model_dump() for d in drifts],
    }
