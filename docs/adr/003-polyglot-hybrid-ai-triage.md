# ADR-003: Polyglot AI Triage Service with Hybrid Local/LLM Execution

## Status
Accepted

## Context
Diagnosing webhook failure bursts manually requires correlating hundreds of HTTP errors, latency anomalies, and subtle JSON payload changes across endpoints. Putting heavy NLP/statistical analysis inside the Node.js event loop risks degrading p99 webhook delivery latency.

## Decision
Extract incident analysis into a dedicated **Python 3.12 / FastAPI** microservice (`services/ai-triage`) communicating over typed HTTP/JSON contracts:

1. **Deterministic ML & Statistical Core (Always Runs)**:
   - **Failure Clustering**: Custom TF-IDF vectorization + cosine similarity clustering groups noisy failures by error signature, HTTP status, endpoint, and payload shape.
   - **Recursive Schema-Drift Detection**: Compares JSON structural signatures (field presence, primitive/nested types) of failing deliveries against recent healthy baseline payloads on the same event type to catch silent breaking schema changes (e.g., `amount: number -> string`, missing `currency`).
   - **Latency & Burst Anomaly Detection**: Computes Z-score spikes against rolling endpoint baselines.
2. **Hybrid Root-Cause Synthesis**:
   - When `GEMINI_API_KEY` or `OPENAI_API_KEY` is present, structured ML findings are passed to the LLM to synthesize executive root-cause explanations and replay checklists.
   - When no API key is set, a deterministic evidence-backed synthesis engine generates structured diagnoses, confidence scores, and actionable replay plans with zero external cost or network failure modes.

## Consequences
- **Positive:** Isolates analytical workloads from the latency-sensitive Node.js delivery loop, showcases idiomatic Python/FastAPI alongside TypeScript/Node.js, and guarantees the entire stack works reliably during offline demos and CI.
- **Tradeoff:** Introduces an internal service boundary (mitigated by strict timeouts and graceful degradation in the Node.js control plane).
