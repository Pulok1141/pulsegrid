import math
from collections import defaultdict
from .models import FailureSample, HealthyBaselineSample, LatencyAnomaly


def detect_latency_anomalies(
    failures: list[FailureSample],
    healthy_baselines: list[HealthyBaselineSample],
) -> list[LatencyAnomaly]:
    """Detects statistically significant latency spikes (Z-score >= 2.0) per endpoint."""
    base_latencies: dict[str, list[float]] = defaultdict(list)
    fail_latencies: dict[str, list[float]] = defaultdict(list)

    for b in healthy_baselines:
        base_latencies[b.endpoint_slug].append(float(b.latency_ms))

    for f in failures:
        if f.latency_ms is not None and f.latency_ms > 0:
            fail_latencies[f.endpoint_slug].append(float(f.latency_ms))

    anomalies: list[LatencyAnomaly] = []
    for slug, obs in fail_latencies.items():
        base = base_latencies.get(slug, [])
        if not base or not obs:
            continue

        mean_base = sum(base) / len(base)
        variance = sum((x - mean_base) ** 2 for x in base) / max(len(base), 1)
        stdev_base = max(math.sqrt(variance), 18.0)

        mean_obs = sum(obs) / len(obs)
        z_score = (mean_obs - mean_base) / stdev_base

        if z_score >= 2.0 and mean_obs >= mean_base * 1.6:
            ratio = round(mean_obs / max(mean_base, 1.0), 1)
            severity = "critical" if z_score >= 4.0 or mean_obs >= 800 else "warning"
            anomalies.append(
                LatencyAnomaly(
                    endpoint_slug=slug,
                    metric="delivery_latency_ms",
                    baseline_mean_ms=round(mean_base, 1),
                    observed_mean_ms=round(mean_obs, 1),
                    z_score=round(z_score, 2),
                    severity=severity,
                    description=(
                        f"Endpoint `{slug}` failing deliveries averaged {round(mean_obs)}ms "
                        f"({ratio}x healthy baseline of {round(mean_base)}ms, z={round(z_score, 2)})."
                    ),
                )
            )

    anomalies.sort(key=lambda a: a.z_score, reverse=True)
    return anomalies
