import os
import httpx
from .models import (
    FailureCluster,
    LatencyAnomaly,
    RecommendedAction,
    SchemaDriftFinding,
)


def build_recommended_actions(
    clusters: list[FailureCluster],
    schema_drifts: list[SchemaDriftFinding],
) -> list[RecommendedAction]:
    actions: list[RecommendedAction] = []
    drift_event_types = {d.event_type for d in schema_drifts if d.severity == "critical"}

    for cluster in clusters:
        has_drift = cluster.category == "schema_drift" or any(
            et in drift_event_types for et in cluster.event_types
        )

        if has_drift:
            actions.append(
                RecommendedAction(
                    action_type="fix_schema_contract",
                    title=f"Hold replay & fix payload contract for {cluster.endpoint_name}",
                    rationale=(
                        f"{cluster.count} deliveries failed validation (HTTP {cluster.dominant_status_code}). "
                        "Replaying without fixing the producer schema drift will re-fail immediately."
                    ),
                    priority="high",
                    safe_to_auto_replay=False,
                    endpoint_id=cluster.endpoint_id,
                    delivery_ids=cluster.delivery_ids,
                )
            )
        elif cluster.category == "rate_limited":
            actions.append(
                RecommendedAction(
                    action_type="tune_rate_limit",
                    title=f"Throttle & replay {cluster.count} rate-limited deliveries on {cluster.endpoint_name}",
                    rationale=(
                        "Downstream returned HTTP 429 Too Many Requests. Lowering per-endpoint "
                        "rate limit or replaying after Retry-After window prevents repeat throttling."
                    ),
                    priority="medium",
                    safe_to_auto_replay=True,
                    endpoint_id=cluster.endpoint_id,
                    delivery_ids=cluster.delivery_ids,
                )
            )
        elif cluster.category in ("upstream_5xx", "timeout_network"):
            actions.append(
                RecommendedAction(
                    action_type="replay_cluster",
                    title=f"Reset circuit & replay {cluster.count} transient failures on {cluster.endpoint_name}",
                    rationale=(
                        f"Cluster matches transient downstream degradation ({cluster.dominant_status_code or 'timeout'}). "
                        "Once target health recovers, safe to batch-replay from Dead-Letter Queue."
                    ),
                    priority="high",
                    safe_to_auto_replay=True,
                    endpoint_id=cluster.endpoint_id,
                    delivery_ids=cluster.delivery_ids,
                )
            )
        else:
            actions.append(
                RecommendedAction(
                    action_type="reset_circuit",
                    title=f"Inspect {cluster.count} client/auth failures on {cluster.endpoint_name}",
                    rationale=f"Verify endpoint signing secret and request contract ({cluster.sample_error[:120]}).",
                    priority="medium",
                    safe_to_auto_replay=False,
                    endpoint_id=cluster.endpoint_id,
                    delivery_ids=cluster.delivery_ids,
                )
            )

    return actions


def _build_local_summary(
    total_failures: int,
    clusters: list[FailureCluster],
    schema_drifts: list[SchemaDriftFinding],
    anomalies: list[LatencyAnomaly],
) -> tuple[str, float]:
    if total_failures == 0:
        return (
            "System healthy: zero failed or dead-lettered webhook deliveries detected across active endpoints.",
            0.99,
        )

    parts: list[str] = [
        f"Analyzed {total_failures} failed/retrying deliveries and grouped them into {len(clusters)} distinct root-cause cluster(s)."
    ]

    if clusters:
        top = clusters[0]
        parts.append(
            f"Primary hotspot is {top.endpoint_name} ({top.count} deliveries, "
            f"{top.category.replace('_', ' ')}, cosine cohesion {top.avg_similarity:.2f})."
        )

    critical_drifts = [d for d in schema_drifts if d.severity == "critical"]
    if critical_drifts:
        fields = ", ".join(f"{d.field_path} ({d.drift_type})" for d in critical_drifts[:3])
        parts.append(
            f"Breaking JSON schema drift detected against healthy baselines: {fields}. "
            "Do not blindly replay drifted deliveries until the payload contract is reconciled."
        )

    if anomalies:
        worst = anomalies[0]
        parts.append(
            f"Latency spike anomaly confirmed on `{worst.endpoint_slug}` "
            f"({worst.observed_mean_ms}ms vs {worst.baseline_mean_ms}ms baseline, z={worst.z_score})."
        )

    confidence = min(
        0.97,
        round(
            0.76
            + (0.10 if critical_drifts else 0.0)
            + (0.07 if anomalies else 0.0)
            + (0.04 if clusters and clusters[0].avg_similarity >= 0.7 else 0.0),
            2,
        ),
    )
    return " ".join(parts), confidence


async def _try_gemini_summary(prompt: str) -> tuple[str, str] | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                json={"contents": [{"parts": [{"text": prompt}]}]},
            )
            if resp.status_code == 200:
                data = resp.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                if text:
                    return text, model
    except Exception:
        return None
    return None


async def _try_openai_summary(prompt: str) -> tuple[str, str] | None:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model,
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are a Staff SRE diagnosing webhook pipeline incidents. Respond in 2-3 crisp sentences grounded strictly in the provided metrics.",
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "max_tokens": 180,
                },
            )
            if resp.status_code == 200:
                data = resp.json()
                text = data["choices"][0]["message"]["content"].strip()
                if text:
                    return text, model
    except Exception:
        return None
    return None


async def synthesize_triage(
    total_failures: int,
    clusters: list[FailureCluster],
    schema_drifts: list[SchemaDriftFinding],
    anomalies: list[LatencyAnomaly],
) -> tuple[str, str, str, float, list[RecommendedAction]]:
    """
    Hybrid synthesis:
      1. Always runs deterministic ML evidence & action planning.
      2. Optionally enriches executive summary using Gemini or OpenAI when API keys exist.
    """
    actions = build_recommended_actions(clusters, schema_drifts)
    local_summary, confidence = _build_local_summary(
        total_failures, clusters, schema_drifts, anomalies
    )

    if total_failures == 0:
        return "local-ml", "tfidf-cosine-schema-drift-v1", local_summary, confidence, actions

    llm_prompt = (
        f"Summarize this webhook incident in 2-3 concise engineering sentences.\n"
        f"Failures: {total_failures}\n"
        f"Clusters: {[c.model_dump(include={'label','count','category','sample_error'}) for c in clusters[:4]]}\n"
        f"SchemaDrifts: {[d.model_dump(include={'event_type','field_path','drift_type','expected_type','observed_type'}) for d in schema_drifts[:5]]}\n"
        f"LatencyAnomalies: {[a.model_dump(include={'endpoint_slug','baseline_mean_ms','observed_mean_ms','z_score'}) for a in anomalies[:3]]}"
    )

    gemini_res = await _try_gemini_summary(llm_prompt)
    if gemini_res:
        text, model = gemini_res
        return "hybrid-gemini", model, text, min(0.98, round(confidence + 0.03, 2)), actions

    openai_res = await _try_openai_summary(llm_prompt)
    if openai_res:
        text, model = openai_res
        return "hybrid-openai", model, text, min(0.98, round(confidence + 0.03, 2)), actions

    return "local-ml", "tfidf-cosine-schema-drift-v1", local_summary, confidence, actions
