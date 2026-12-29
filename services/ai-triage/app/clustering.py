import math
import re
from collections import Counter
from .models import FailureCluster, FailureSample

STOP_WORDS = {
    "the", "and", "for", "with", "from", "that", "this", "http", "error",
    "message", "true", "false", "null", "none", "target", "endpoint",
}

HEX_OR_ID_RE = re.compile(r"\b(?:tx|evt|del|att|tr|cus|ord|inv|sub|req)_[a-z0-9]+\b|\b[0-9a-f]{8,}\b", re.I)
TOKEN_RE = re.compile(r"[a-zA-Z0-9_.:-]{2,}")


def _tokenize_failure(sample: FailureSample) -> list[str]:
    raw_parts = [
        f"ep_{sample.endpoint_slug}",
        f"evt_{sample.event_type}",
        f"status_{sample.status_code}" if sample.status_code is not None else "status_network",
        sample.error_message or "",
        sample.response_body or "",
        " ".join(f"key_{k}" for k in sorted(sample.payload.keys())),
    ]
    cleaned = HEX_OR_ID_RE.sub(" ", " ".join(raw_parts).lower())
    tokens = [
        tok for tok in TOKEN_RE.findall(cleaned)
        if tok not in STOP_WORDS and not tok.isdigit()
    ]
    # Weight endpoint and status code tokens slightly higher for accurate grouping
    tokens.append(f"ep_{sample.endpoint_slug}")
    tokens.append(f"status_{sample.status_code}" if sample.status_code is not None else "status_network")
    return tokens


def _compute_tfidf_vectors(docs: list[list[str]]) -> list[dict[str, float]]:
    n_docs = len(docs)
    if n_docs == 0:
        return []

    df: Counter[str] = Counter()
    for tokens in docs:
        for unique_tok in set(tokens):
            df[unique_tok] += 1

    vectors: list[dict[str, float]] = []
    for tokens in docs:
        tf = Counter(tokens)
        total = max(len(tokens), 1)
        vec: dict[str, float] = {}
        norm_sq = 0.0
        for tok, count in tf.items():
            idf = math.log((n_docs + 1) / (df[tok] + 1)) + 1.0
            weight = (count / total) * idf
            vec[tok] = weight
            norm_sq += weight * weight
        norm = math.sqrt(norm_sq) or 1.0
        vectors.append({k: v / norm for k, v in vec.items()})

    return vectors


def cosine_similarity(a: dict[str, float], b: dict[str, float]) -> float:
    if not a or not b:
        return 0.0
    smaller, larger = (a, b) if len(a) <= len(b) else (b, a)
    return sum(val * larger.get(key, 0.0) for key, val in smaller.items())


def _classify_category(
    status_code: int | None,
    error_text: str,
) -> str:
    lower = error_text.lower()
    if status_code == 422 or "schema" in lower or "validation" in lower:
        return "schema_drift"
    if status_code == 429 or "rate_limit" in lower or "too many" in lower:
        return "rate_limited"
    if status_code in (401, 403) or "signature" in lower or "hmac" in lower:
        return "auth_signature"
    if status_code is None or status_code == 504 or "timed out" in lower or "network" in lower:
        return "timeout_network"
    if status_code >= 500:
        return "upstream_5xx"
    return "client_4xx"


def cluster_failures(
    failures: list[FailureSample],
    similarity_threshold: float = 0.42,
) -> list[FailureCluster]:
    """Groups failures using L2-normalized TF-IDF vectors and cosine similarity."""
    if not failures:
        return []

    tokenized = [_tokenize_failure(f) for f in failures]
    vectors = _compute_tfidf_vectors(tokenized)

    # Greedy centroid clustering
    groups: list[dict[str, object]] = []
    for idx, (sample, vec) in enumerate(zip(failures, vectors)):
        best_group = None
        best_sim = -1.0
        for g in groups:
            centroid = g["centroid"]  # type: ignore[assignment]
            sim = cosine_similarity(vec, centroid)  # type: ignore[arg-type]
            if sim >= similarity_threshold and sim > best_sim:
                best_sim = sim
                best_group = g

        if best_group is None:
            groups.append({
                "indices": [idx],
                "sims": [1.0],
                "centroid": dict(vec),
            })
        else:
            indices: list[int] = best_group["indices"]  # type: ignore[assignment]
            sims: list[float] = best_group["sims"]  # type: ignore[assignment]
            indices.append(idx)
            sims.append(best_sim)
            # Recompute normalized centroid
            merged: dict[str, float] = {}
            for member_idx in indices:
                for tok, w in vectors[member_idx].items():
                    merged[tok] = merged.get(tok, 0.0) + w
            norm = math.sqrt(sum(v * v for v in merged.values())) or 1.0
            best_group["centroid"] = {k: v / norm for k, v in merged.items()}

    clusters: list[FailureCluster] = []
    for c_idx, g in enumerate(groups, start=1):
        indices = g["indices"]  # type: ignore[assignment]
        sims = g["sims"]  # type: ignore[assignment]
        centroid: dict[str, float] = g["centroid"]  # type: ignore[assignment]
        members = [failures[i] for i in indices]

        status_counts = Counter(m.status_code for m in members)
        dominant_status = status_counts.most_common(1)[0][0]
        primary = members[0]

        combined_err = " ".join(
            filter(None, [primary.error_message, primary.response_body])
        )
        category = _classify_category(dominant_status, combined_err)

        top_terms = [
            tok for tok, _ in sorted(centroid.items(), key=lambda kv: kv[1], reverse=True)
            if not tok.startswith(("ep_", "evt_", "status_", "key_"))
        ][:5]

        event_types = sorted({m.event_type for m in members})
        status_label = f"HTTP {dominant_status}" if dominant_status is not None else "Timeout/Network"
        label = f"{primary.endpoint_name} — {category.replace('_', ' ').title()} ({status_label})"

        clusters.append(
            FailureCluster(
                cluster_id=f"cls_{c_idx}",
                label=label,
                category=category,  # type: ignore[arg-type]
                count=len(members),
                avg_similarity=round(sum(sims) / len(sims), 3),
                dominant_status_code=dominant_status,
                endpoint_id=primary.endpoint_id,
                endpoint_name=primary.endpoint_name,
                endpoint_slug=primary.endpoint_slug,
                event_types=event_types,
                top_terms=top_terms,
                sample_error=(primary.error_message or primary.response_body or "Delivery failed")[:280],
                delivery_ids=[m.delivery_id for m in members],
            )
        )

    clusters.sort(key=lambda c: c.count, reverse=True)
    return clusters
