#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Starting PulseGrid local stack..."
echo "  - API Control Plane : http://localhost:4000"
echo "  - AI Triage Service : http://localhost:8001"
echo "  - Mission Control   : http://localhost:3000"

trap 'kill 0' EXIT

(cd "$ROOT_DIR" && uv --directory services/ai-triage run uvicorn app.main:app --host 0.0.0.0 --port 8001) &
(cd "$ROOT_DIR" && npm --workspace @pulsegrid/api run dev) &
(cd "$ROOT_DIR" && npm --workspace @pulsegrid/web run dev) &

wait
