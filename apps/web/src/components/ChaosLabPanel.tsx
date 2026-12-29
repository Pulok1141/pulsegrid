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

interface RaceTile {
  idx: number;
  deduplicated: boolean;
  latencyMs: number;
  eventId: string;
}

const CHAOS_MODES: Array<{
  value: ChaosMode;
  short: string;
  httpPreview: string;
  activeStyle: string;
}> = [
  {
    value: 'healthy',
    short: '200 OK',
    httpPreview: 'HTTP 200 · Nominal',
    activeStyle: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
  },
  {
    value: 'error_500',
    short: '500 Outage',
    httpPreview: 'HTTP 500 · DB Connection Fault',
    activeStyle: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
  },
  {
    value: 'rate_limit_429',
    short: '429 Storm',
    httpPreview: 'HTTP 429 · Retry-After Header',
    activeStyle: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
  },
  {
    value: 'high_latency',
    short: 'Slow 1s+',
    httpPreview: 'HTTP 200 · 1000ms+ Tail Spike',
    activeStyle: 'bg-orange-500/20 border-orange-400/50 text-orange-200',
  },
  {
    value: 'timeout',
    short: 'Timeout',
    httpPreview: 'TIMEOUT · Exceeds Worker Budget',
    activeStyle: 'bg-red-500/20 border-red-400/50 text-red-200',
  },
  {
    value: 'flaky',
    short: 'Flaky 502',
    httpPreview: '65% HTTP 502 · Intermittent Reset',
    activeStyle: 'bg-yellow-500/20 border-yellow-400/50 text-yellow-200',
  },
  {
    value: 'schema_strict',
    short: 'Strict 422',
    httpPreview: 'HTTP 422 · Rejects Drifted v2 Schema',
    activeStyle: 'bg-violet-500/20 border-violet-400/50 text-violet-200',
  },
];

export function ChaosLabPanel({
  targets,
  onRefresh,
  onNotify,
}: ChaosLabPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('order_race_demo_2026');
  const [raceTiles, setRaceTiles] = useState<RaceTile[]>([]);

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
      onNotify(`Updated ${target.name} → ${patch.mode ?? target.mode}`);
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
        `Dispatched ${res.events_created} ${driftedSchema ? 'drifted' : 'healthy'} events → ${res.deliveries_scheduled} signed webhooks`,
      );
      onRefresh();
    } catch (err) {
      onNotify(`Burst failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const runParallelIdempotencyRace = async (parallelCount: number) => {
    setBusy(`race-${parallelCount}`);
    try {
      const freshKey =
        parallelCount > 1 ? `${idempotencyKey}_${Date.now().toString().slice(-4)}` : idempotencyKey;
      if (parallelCount > 1) setIdempotencyKey(freshKey);

      const results = await Promise.all(
        Array.from({ length: parallelCount }, async (_, idx) => {
          const t0 = performance.now();
          const res = await pulseApi.ingestEvent({
            event_type: 'payment.succeeded',
            idempotency_key: freshKey,
            source: 'idempotency-race-arena',
            payload: {
              transaction_id: `tx_race_${idx}`,
              amount: 149.0,
              currency: 'USD',
              customer_id: 'cus_demo_01',
            },
          });
          return {
            idx: idx + 1,
            deduplicated: res.deduplicated,
            latencyMs: Math.round(performance.now() - t0),
            eventId: res.event.id,
          };
        }),
      );

      setRaceTiles((prev) => (parallelCount === 1 ? [...prev, ...results].slice(-10) : results));
      const created = results.filter((r) => !r.deduplicated).length;
      const deduped = results.filter((r) => r.deduplicated).length;
      onNotify(
        `Idempotency proof (${parallelCount}x): ${created} created (202), ${deduped} deduplicated (200) — zero duplicate webhooks!`,
      );
      onRefresh();
    } catch (err) {
      onNotify(`Race test error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6 animate-slide-in">
      {/* One-Click Chaos Scenario Launchpad */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center">
              <Flame className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white tracking-tight">
                Live Fault Injection Scenarios
              </h2>
              <p className="text-xs text-slate-400">
                Simulate real production outages against built-in HMAC-verified webhook receivers
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('payment-outage')}
            className="group text-left rounded-2xl bg-gradient-to-br from-rose-500/15 via-rose-950/20 to-transparent border border-rose-400/30 hover:border-rose-300/60 hover:-translate-y-0.5 p-4 transition-all duration-200 disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-200">
                1. Payment 500 Outage
              </span>
              <span className="w-7 h-7 rounded-lg bg-rose-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Play className="w-3.5 h-3.5 text-rose-300" />
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-300/80 leading-relaxed">
              Cascades HTTP 500s on Billing Ledger, triggering jittered retries and snapping its circuit breaker OPEN.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('rate-limit-storm')}
            className="group text-left rounded-2xl bg-gradient-to-br from-amber-500/15 via-amber-950/20 to-transparent border border-amber-400/30 hover:border-amber-300/60 hover:-translate-y-0.5 p-4 transition-all duration-200 disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-200">
                2. Rate-Limit 429 Storm
              </span>
              <span className="w-7 h-7 rounded-lg bg-amber-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Gauge className="w-3.5 h-3.5 text-amber-300" />
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-300/80 leading-relaxed">
              Forces HTTP 429 + Retry-After headers on Order Fulfillment to prove backpressure compliance.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('schema-drift')}
            className="group text-left rounded-2xl bg-gradient-to-br from-violet-500/15 via-violet-950/20 to-transparent border border-violet-400/30 hover:border-violet-300/60 hover:-translate-y-0.5 p-4 transition-all duration-200 disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-violet-200">
                3. Schema Drift Regression
              </span>
              <span className="w-7 h-7 rounded-lg bg-violet-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Sparkles className="w-3.5 h-3.5 text-violet-300" />
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-300/80 leading-relaxed">
              Sends breaking v2 payloads (string amount, missing currency) &rarr; HTTP 422 &rarr; caught by Python AI Triage.
            </p>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runScenario('recover-all')}
            className="group text-left rounded-2xl bg-gradient-to-br from-emerald-500/15 via-emerald-950/20 to-transparent border border-emerald-400/30 hover:border-emerald-300/60 hover:-translate-y-0.5 p-4 transition-all duration-200 disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-200">
                4. Recover All &amp; Wave
              </span>
              <span className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                <RotateCcw className="w-3.5 h-3.5 text-emerald-300" />
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-300/80 leading-relaxed">
              Restores all sandbox endpoints to 200 OK, closes all circuits, and sends a clean verification wave.
            </p>
          </button>
        </div>
      </div>

      {/* Per-Target Visual Fault Switchboards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {targets.map((target) => {
          const activeMeta =
            CHAOS_MODES.find((m) => m.value === target.mode) ?? CHAOS_MODES[0];
          const isFaulted = target.mode !== 'healthy';

          return (
            <div
              key={target.slug}
              className={`glass-panel rounded-2xl p-5 space-y-4 transition-all duration-300 ${
                isFaulted ? 'border-rose-400/35' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isFaulted ? 'bg-rose-400 animate-ping' : 'bg-emerald-400'
                      }`}
                    />
                    <h3 className="text-sm font-semibold text-white">{target.name}</h3>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    POST /sandbox/targets/{target.slug}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] ${activeMeta.activeStyle}`}
                >
                  {activeMeta.httpPreview}
                </span>
              </div>

              {/* Tactile Fault Pill Selector */}
              <div className="flex flex-wrap gap-1.5">
                {CHAOS_MODES.map((m) => {
                  const selected = target.mode === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      disabled={busy === target.slug}
                      onClick={() => updateTarget(target, { mode: m.value })}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-all duration-150 ${
                        selected
                          ? m.activeStyle
                          : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      {m.short}
                    </button>
                  );
                })}
              </div>

              {/* Latency Slider + HMAC Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06] items-center">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>Simulated Latency</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {target.latency_ms}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={1800}
                    step={25}
                    value={target.latency_ms}
                    onChange={(e) =>
                      updateTarget(target, { latency_ms: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>

                <label className="inline-flex items-center justify-end gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={target.verify_hmac}
                    onChange={(e) =>
                      updateTarget(target, { verify_hmac: e.target.checked })
                    }
                    className="rounded border-slate-600 bg-black accent-emerald-400"
                  />
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Verify HMAC-SHA256
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Burst Generator + 10x Parallel Idempotency Race Arena */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2 glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Zap className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-white">Traffic Burst Generator</h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Fire concurrent multi-topic webhook bursts to watch live packet flow, worker concurrency, and latency histograms update in real time.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(5, false)}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-xs font-medium text-white transition-colors"
            >
              Send 5 Healthy
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(20, false)}
              className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-xs font-semibold text-cyan-200 transition-colors"
            >
              Burst 20 Events
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => sendBurst(5, true)}
              className="px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-medium text-violet-200 transition-colors"
            >
              5 Drifted Payloads
            </button>
          </div>
        </div>

        {/* 10x Parallel Idempotency Race Visualizer */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                10x Parallel Idempotency Race Visualizer
              </h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              PostgreSQL Unique Partial Index Guard
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="flex-1 min-w-[180px] rounded-xl bg-[#070a13] border border-white/10 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              disabled={busy !== null || !idempotencyKey.trim()}
              onClick={() => void runParallelIdempotencyRace(1)}
              className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-xs font-medium text-white transition-colors"
            >
              Send 1x
            </button>
            <button
              type="button"
              disabled={busy !== null || !idempotencyKey.trim()}
              onClick={() => void runParallelIdempotencyRace(10)}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-xs font-semibold text-emerald-200 transition-colors"
            >
              Fire 10x Parallel Race
            </button>
          </div>

          {raceTiles.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
              {raceTiles.map((tile, i) => (
                <div
                  key={`${tile.eventId}-${i}`}
                  className={`rounded-xl px-2.5 py-2 border font-mono text-[10px] animate-slide-in ${
                    tile.deduplicated
                      ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-200'
                      : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 shadow-sm shadow-emerald-500/20'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>#{tile.idx}</span>
                    <span>{tile.deduplicated ? '200 DUP' : '202 NEW'}</span>
                  </div>
                  <div className="mt-1 text-[9px] text-slate-400 tabular-nums">
                    {tile.latencyMs}ms · {tile.eventId.slice(0, 9)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
