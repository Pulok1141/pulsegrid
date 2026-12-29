'use client';

import { useState } from 'react';
import {
  Flame,
  Gauge,
  KeyRound,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { pulseApi } from '@/lib/api';
import type { ChaosMode, ChaosTargetConfig } from '@/lib/types';

interface ChaosLabPanelProps {
  targets: ChaosTargetConfig[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const CHAOS_MODES: Array<{ value: ChaosMode; label: string; tone: string }> = [
  { value: 'healthy', label: 'Healthy (200 OK)', tone: 'text-emerald-400' },
  { value: 'error_500', label: '500 Server Cascade', tone: 'text-rose-400' },
  { value: 'rate_limit_429', label: '429 Rate Limit Storm', tone: 'text-amber-400' },
  { value: 'high_latency', label: 'High Latency (1000ms+)', tone: 'text-orange-400' },
  { value: 'timeout', label: 'Network Timeout (Hang)', tone: 'text-red-400' },
  { value: 'flaky', label: 'Intermittent 502 (65%)', tone: 'text-yellow-400' },
  { value: 'schema_strict', label: 'Strict Schema (422)', tone: 'text-violet-400' },
];

export function ChaosLabPanel({
  targets,
  onRefresh,
  onNotify,
}: ChaosLabPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('order_idem_demo_001');
  const [idemLog, setIdemLog] = useState<string | null>(null);

  const runScenario = async (
    scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all',
  ) => {
    setBusy(scenario);
    try {
      const res = await pulseApi.runScenario(scenario);
      onNotify(`${res.description} (${res.deliveries_scheduled} deliveries queued)`);
      onRefresh();
    } catch (err) {
      onNotify(`Scenario failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const updateTarget = async (
    target: ChaosTargetConfig,
    patch: Partial<ChaosTargetConfig>,
  ) => {
    setBusy(target.slug);
    try {
      await pulseApi.updateChaosTarget(target.slug, {
        mode: patch.mode ?? target.mode,
        latency_ms: patch.latency_ms ?? target.latency_ms,
        failure_rate: patch.failure_rate ?? target.failure_rate,
        retry_after_sec: patch.retry_after_sec ?? target.retry_after_sec,
        verify_hmac: patch.verify_hmac ?? target.verify_hmac,
      });
      onNotify(`Updated ${target.name} -> ${patch.mode ?? target.mode}`);
      onRefresh();
    } catch (err) {
      onNotify(`Failed to update target: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const sendBurst = async (count: number, driftedSchema = false) => {
    setBusy(`burst-${count}-${driftedSchema}`);
    try {
      const res = await pulseApi.fireBurst({
        count,
        event_type: driftedSchema ? 'payment.succeeded' : undefined,
        drifted_schema: driftedSchema,
      });
      onNotify(
        `Fired ${res.events_created} ${driftedSchema ? 'drifted' : 'healthy'} events -> ${res.deliveries_scheduled} deliveries scheduled`,
      );
      onRefresh();
    } catch (err) {
      onNotify(`Burst failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const testIdempotency = async () => {
    setBusy('idempotency');
    try {
      const res = await pulseApi.ingestEvent({
        event_type: 'payment.succeeded',
        idempotency_key: idempotencyKey,
        source: 'idempotency-playground',
        payload: {
          transaction_id: 'tx_idem_9910',
          amount: 149.0,
          currency: 'USD',
          customer_id: 'cus_demo_01',
        },
      });
      setIdemLog(
        res.deduplicated
          ? `DEDUPLICATED (HTTP 200) — Returned existing event ${res.event.id}; 0 duplicate deliveries dispatched.`
          : `ACCEPTED (HTTP 202) — Created ${res.event.id} and scheduled ${res.deliveries_scheduled} deliveries. Click again with the same key to verify deduplication!`,
      );
      onRefresh();
    } catch (err) {
      setIdemLog(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* One-Click Interview Demo Scenarios */}
      <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5">
        <div className="flex items-center gap-2 mb-1">
          <Flame className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">
            One-Click Chaos Scenarios (Live Interview Demo)
          </h2>
        </div>
        <p className="text-xs text-zinc-400 mb-4">
          Inject real HTTP faults against built-in sandbox webhook receivers and watch exponential backoff, circuit breakers, DLQ, and AI Triage react live.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('payment-outage')}
            className="text-left rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/15 p-4 transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-300">
                1. Payment Gateway 500 Outage
              </span>
              <Play className="w-3.5 h-3.5 text-rose-400" />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              Injects HTTP 500 cascade on Billing Ledger and fires 8 payment events to trip the circuit breaker OPEN.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('rate-limit-storm')}
            className="text-left rounded-xl bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/15 p-4 transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-300">
                2. Rate-Limit 429 Storm
              </span>
              <Gauge className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              Forces HTTP 429 + Retry-After headers on Order Fulfillment to demonstrate backoff compliance.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('schema-drift')}
            className="text-left rounded-xl bg-violet-500/10 border border-violet-500/30 hover:bg-violet-500/15 p-4 transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-violet-300">
                3. Schema Drift Regression
              </span>
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              Fires v2 breaking payloads (string amount, missing currency) &rarr; HTTP 422 &rarr; detected automatically by Python AI Triage.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('recover-all')}
            className="text-left rounded-xl bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/15 p-4 transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-300">
                4. Recover All & Send Wave
              </span>
              <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              Restores all sandbox receivers to 200 OK, resets circuit breakers, and dispatches a healthy recovery wave.
            </p>
          </button>
        </div>
      </div>

      {/* Per-Target Fault Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {targets.map((target) => (
          <div
            key={target.slug}
            className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">{target.name}</h3>
                <p className="font-mono text-[11px] text-zinc-500">
                  POST /sandbox/targets/{target.slug}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-mono border ${
                  target.mode === 'healthy'
                    ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                    : 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                }`}
              >
                {target.mode}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Fault Injection Profile
                </label>
                <select
                  value={target.mode}
                  disabled={busy === target.slug}
                  onChange={(e) =>
                    updateTarget(target, { mode: e.target.value as ChaosMode })
                  }
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-700/80 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
                >
                  {CHAOS_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Simulated Latency: <span className="font-mono text-zinc-200">{target.latency_ms}ms</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={1800}
                  step={25}
                  value={target.latency_ms}
                  onChange={(e) =>
                    updateTarget(target, { latency_ms: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400 mt-2"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80 text-xs">
              <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={target.verify_hmac}
                  onChange={(e) =>
                    updateTarget(target, { verify_hmac: e.target.checked })
                  }
                  className="rounded border-zinc-600 bg-zinc-950 accent-cyan-400"
                />
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Enforce HMAC-SHA256 verification
              </label>
              <span className="font-mono text-[11px] text-zinc-500">
                Retry-After: {target.retry_after_sec}s
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Burst Traffic + Idempotency Deduplication Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5">
          <div className="flex items-center gap-2 mb-2">
            <Zap className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">Traffic Burst Generator</h3>
          </div>
          <p className="text-xs text-zinc-400 mb-4">
            Emit concurrent events across subscribed endpoints to stress-test rate limits, worker concurrency, and latency percentiles.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(5, false)}
              className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-white transition"
            >
              Send 5 Healthy Events
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(20, false)}
              className="px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-medium text-cyan-200 transition"
            >
              Burst 20 Events
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(5, true)}
              className="px-3 py-2 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-xs font-medium text-violet-200 transition"
            >
              Send 5 Drifted-Schema Events
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5">
          <div className="flex items-center gap-2 mb-2">
            <KeyRound className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Idempotency-Key Deduplication Proof
            </h3>
          </div>
          <p className="text-xs text-zinc-400 mb-3">
            Send twice with the same <code className="text-cyan-300">Idempotency-Key</code> header — PostgreSQL unique partial indexing prevents duplicate dispatches.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="flex-1 rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 font-mono text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="button"
              disabled={busy !== null || !idempotencyKey.trim()}
              onClick={testIdempotency}
              className="px-3.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-medium text-emerald-200 transition"
            >
              Send with Key
            </button>
          </div>
          {idemLog && (
            <div className="mt-3 rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-[11px] text-cyan-200">
              {idemLog}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
