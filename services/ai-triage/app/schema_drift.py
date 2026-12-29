from collections import Counter, defaultdict
from typing import Any
from .models import FailureSample, HealthyBaselineSample, SchemaDriftFinding


def _infer_type(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return type(value).__name__


def extract_field_types(payload: dict[str, Any], prefix: str = "") -> dict[str, str]:
    """Recursively flattens nested JSON payloads into dotted path -> primitive type maps."""
    fields: dict[str, str] = {}
    for key, value in payload.items():
        path = f"{prefix}.{key}" if prefix else key
        inferred = _infer_type(value)
        if inferred == "object" and isinstance(value, dict) and value:
            fields.update(extract_field_types(value, path))
        else:
            fields[path] = inferred
    return fields


def detect_schema_drift_for_event_type(
    event_type: str,
    baseline_payloads: list[dict[str, Any]],
    candidate_payloads: list[dict[str, Any]],
) -> list[SchemaDriftFinding]:
    """Compares JSON field schemas between healthy baselines and failing payloads."""
    if not baseline_payloads or not candidate_payloads:
        return []

    base_n = len(baseline_payloads)
    fail_n = len(candidate_payloads)

    base_types: dict[str, Counter[str]] = defaultdict(Counter)
    fail_types: dict[str, Counter[str]] = defaultdict(Counter)

    for p in baseline_payloads:
        for path, t in extract_field_types(p).items():
            base_types[path][t] += 1

    for p in candidate_payloads:
        for path, t in extract_field_types(p).items():
            fail_types[path][t] += 1

    findings: list[SchemaDriftFinding] = []
    all_paths = sorted(set(base_types.keys()) | set(fail_types.keys()))

    for path in all_paths:
        base_counter = base_types.get(path, Counter())
        fail_counter = fail_types.get(path, Counter())

        base_count = sum(base_counter.values())
        fail_count = sum(fail_counter.values())
        base_pct = round((base_count / base_n) * 100, 1)
        fail_pct = round((fail_count / fail_n) * 100, 1)

        dominant_base = base_counter.most_common(1)[0][0] if base_counter else None
        dominant_fail = fail_counter.most_common(1)[0][0] if fail_counter else None

        # 1. Missing required field (present in >=80% baseline, missing in >=50% failures)
        if base_pct >= 80.0 and fail_pct <= 50.0:
            findings.append(
                SchemaDriftFinding(
                    event_type=event_type,
                    field_path=path,
                    drift_type="missing_field",
                    severity="critical",
                    expected_type=dominant_base,
                    observed_type=None,
                    baseline_presence_pct=base_pct,
                    failure_presence_pct=fail_pct,
                    affected_deliveries=fail_n - fail_count,
                    explanation=(
                        f"Field `{path}` ({dominant_base}) appeared in {base_pct}% of healthy "
                        f"`{event_type}` payloads but is missing in {round(100 - fail_pct, 1)}% of failing deliveries."
                    ),
                )
            )
            continue

        # 2. Type mismatch (dominant type changed between baseline and failing payloads)
        if (
            dominant_base is not None
            and dominant_fail is not None
            and dominant_base != dominant_fail
            and base_pct >= 70.0
            and fail_pct >= 50.0
        ):
            findings.append(
                SchemaDriftFinding(
                    event_type=event_type,
                    field_path=path,
                    drift_type="type_mismatch",
                    severity="critical",
                    expected_type=dominant_base,
                    observed_type=dominant_fail,
                    baseline_presence_pct=base_pct,
                    failure_presence_pct=fail_pct,
                    affected_deliveries=fail_counter[dominant_fail],
                    explanation=(
                        f"Field `{path}` changed type from `{dominant_base}` (baseline) "
                        f"to `{dominant_fail}` across {fail_counter[dominant_fail]} failing `{event_type}` deliveries."
                    ),
                )
            )
            continue

        # 3. Unexpected new field (absent in baseline, present in >=50% failures)
        if base_pct == 0.0 and fail_pct >= 50.0:
            findings.append(
                SchemaDriftFinding(
                    event_type=event_type,
                    field_path=path,
                    drift_type="unexpected_field",
                    severity="warning",
                    expected_type=None,
                    observed_type=dominant_fail,
                    baseline_presence_pct=0.0,
                    failure_presence_pct=fail_pct,
                    affected_deliveries=fail_count,
                    explanation=(
                        f"Unrecognized field `{path}` ({dominant_fail}) introduced in {fail_pct}% "
                        f"of failing `{event_type}` payloads (possible unannounced producer schema rename)."
                    ),
                )
            )

    findings.sort(key=lambda f: (0 if f.severity == "critical" else 1, f.field_path))
    return findings


def detect_all_schema_drifts(
    failures: list[FailureSample],
    healthy_baselines: list[HealthyBaselineSample],
) -> list[SchemaDriftFinding]:
    base_by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
    fail_by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for b in healthy_baselines:
        if b.payload:
            base_by_type[b.event_type].append(b.payload)

    for f in failures:
        if f.payload:
            fail_by_type[f.event_type].append(f.payload)

    all_findings: list[SchemaDriftFinding] = []
    for event_type, fail_payloads in fail_by_type.items():
        baseline_payloads = base_by_type.get(event_type, [])
        if baseline_payloads:
            all_findings.extend(
                detect_schema_drift_for_event_type(event_type, baseline_payloads, fail_payloads)
            )

    return all_findings
