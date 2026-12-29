'use client';

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Inbox,
  RefreshCw,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OverviewMetrics, StreamPulse } from '@/lib/types';

interface OverviewPanelProps {
  metrics: OverviewMetrics | null;
  streamEvents: StreamPulse[];
  onResetCircuit: (endpointId: string) => void;
  onJumpToTab: (tab: 'chaos' | 'dlq' | 'triage') => void;
}

const STREAM_BADGE: Record<string, string> = {
  'delivery.succeeded': 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  'delivery.retrying': 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  'delivery.dead_letter': 'text-rose-300 bg-rose-500/10 border-rose-500/30',
  'circuit.transition': 'text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-500/30',
  'event.ingested': 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30',
  'delivery.replayed': 'text-sky-300 bg-sky-500/10 border-sky-500/30',
  'triage.completed': 'text-violet-300 bg-violet-500/10 border-violet-500/30',
};

export function OverviewPanel({
  metrics,
  streamEvents,
  onResetCircuit,
  onJumpToTab,
}: OverviewPanelProps) {
  if (!metrics) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 animate-pulse">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl bg-zinc-900/70 border border-zinc-800/80" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Delivery Success Rate</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-white">
              {metrics.success_rate_pct.toFixed(1)}%
            </span>
            <span className="text-xs text-zinc-500 tabular-nums">
              {metrics.delivered_count}/{metrics.total_deliveries}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${Math.min(100, metrics.success_rate_pct)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Latency Percentiles</span>
            <Clock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-white">
              {metrics.latency_ms.p95}ms
            </span>
            <span className="text-xs text-cyan-400">p95</span>
          </div>
          <div className="mt-2 flex items-center gap-3 text-[11px] font-mono text-zinc-400 tabular-nums">
            <span>p50: {metrics.latency_ms.p50}ms</span>
            <span>p99: {metrics.latency_ms.p99}ms</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onJumpToTab('dlq')}
          className="text-left rounded-xl bg-zinc-900/75 border border-zinc-800/90 hover:border-rose-500/50 transition p-4"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Dead-Letter Queue</span>
            <Inbox className="w-4 h-4 text-rose-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                metrics.dead_letter_count > 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              {metrics.dead_letter_count}
            </span>
            <span className="text-xs text-zinc-500">exhausted</span>
          </div>
          <div className="mt-2 text-[11px] text-zinc-400">
            {metrics.dead_letter_count > 0 ? 'Click to triage & replay ->' : 'DLQ completely clear'}
          </div>
        </button>

        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Open Circuit Breakers</span>
            <ShieldAlert className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                metrics.open_circuits > 0 ? 'text-amber-400' : 'text-white'
              }`}
            >
              {metrics.open_circuits}
            </span>
            <span className="text-xs text-zinc-500">
              / {metrics.endpoint_health.length} targets
            </span>
          </div>
          <div className="mt-2 text-[11px] text-zinc-400">
            {metrics.open_circuits > 0 ? 'Protecting degraded target(s)' : 'All circuits CLOSED'}
          </div>
        </div>

        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>In-Flight & Backoff Queue</span>
            <Zap className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-white">
              {metrics.queue_depth + metrics.retrying_count}
            </span>
            <span className="text-xs text-zinc-500">
              {metrics.retrying_count} retrying
            </span>
          </div>
          <div className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            Total events: {metrics.total_events}
          </div>
        </div>
      </div>

      {/* Main Chart + Live SSE Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Delivery Throughput & Latency Telemetry
              </h2>
              <p className="text-xs text-zinc-400">
                Minute-bucketed attempts (succeeded vs failed) with average delivery latency (ms)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Delivered
              </span>
              <span className="flex items-center gap-1.5 text-rose-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Failed
              </span>
              <span className="flex items-center gap-1.5 text-cyan-400">
                <span className="w-2.5 h-0.5 bg-cyan-400" /> Avg ms
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            {metrics.timeseries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-zinc-500">
                Trigger traffic in the Chaos Lab to populate live telemetry
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.timeseries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2533" vertical={false} />
                  <XAxis dataKey="bucket" stroke="#71717a" fontSize={11} />
                  <YAxis yAxisId="left" stroke="#71717a" fontSize={11} allowDecimals={false} />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="#22d3ee"
                    fontSize={11}
                    unit="ms"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111622',
                      border: '1px solid #273147',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="delivered"
                    stackId="a"
                    fill="#10b981"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="failed"
                    stackId="a"
                    fill="#f43f5e"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={28}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="avg_latency_ms"
                    stroke="#22d3ee"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#22d3ee' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Live SSE Feed */}
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white">Live SSE Event Stream</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-500">
              {streamEvents.length} live
            </span>
          </div>

          <div className="flex-1 max-h-64 overflow-y-auto space-y-2 pr-1">
            {streamEvents.length === 0 ? (
              <div className="h-full min-h-[12rem] flex flex-col items-center justify-center text-center text-xs text-zinc-500 gap-2">
                <p>Listening for real-time webhook deliveries & circuit transitions...</p>
                <button
                  type="button"
                  onClick={() => onJumpToTab('chaos')}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 transition"
                >
                  Open Chaos Lab &rarr;
                </button>
              </div>
            ) : (
              streamEvents.map((ev, idx) => (
                <div
                  key={`${ev.timestamp}-${idx}`}
                  className="rounded-lg bg-zinc-950/70 border border-zinc-800/80 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                        STREAM_BADGE[ev.type] ??
                        'text-zinc-300 bg-zinc-800 border-zinc-700'
                      }`}
                    >
                      {ev.type}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                      {ev.timestamp.slice(11, 19)}
                    </span>
                  </div>
                  <div className="mt-1 text-zinc-300 font-mono text-[11px] truncate">
                    {String(ev.data.endpoint_name ?? ev.data.event_type ?? ev.data.slug ?? '')}
                    {ev.data.status_code ? ` · HTTP ${ev.data.status_code}` : ''}
                    {ev.data.latency_ms ? ` · ${ev.data.latency_ms}ms` : ''}
                    {ev.data.to ? ` · ${ev.data.from} -> ${ev.data.to}` : ''}
                    {ev.data.backoff_ms ? ` · retry in ${ev.data.backoff_ms}ms` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Endpoint Circuit Breaker Health Table */}
      <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Endpoint Health & Circuit Breaker State Matrix
            </h2>
            <p className="text-xs text-zinc-400">
              Per-target isolation: trips OPEN after 5 consecutive failures and probes HALF_OPEN after cooldown
            </p>
          </div>
          {metrics.dead_letter_count > 0 && (
            <button
              type="button"
              onClick={() => onJumpToTab('triage')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/15 border border-violet-500/40 text-violet-300 text-xs font-medium hover:bg-violet-500/25 transition"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Diagnose {metrics.dead_letter_count} DLQ Failure(s) with AI
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800/80">
              <tr>
                <th className="py-3 px-5 font-medium">Endpoint</th>
                <th className="py-3 px-4 font-medium">Circuit State</th>
                <th className="py-3 px-4 font-medium">Consecutive Fails</th>
                <th className="py-3 px-4 font-medium">Delivered</th>
                <th className="py-3 px-4 font-medium">DLQ</th>
                <th className="py-3 px-4 font-medium">p95 Latency</th>
                <th className="py-3 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {metrics.endpoint_health.map((ep) => (
                <tr key={ep.id} className="hover:bg-zinc-800/30 transition">
                  <td className="py-3 px-5">
                    <div className="font-medium text-zinc-100">{ep.name}</div>
                    <div className="font-mono text-[11px] text-zinc-500">{ep.slug}</div>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[11px] border ${
                        ep.circuit_state === 'CLOSED'
                          ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                          : ep.circuit_state === 'HALF_OPEN'
                            ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                            : 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          ep.circuit_state === 'CLOSED'
                            ? 'bg-emerald-400'
                            : ep.circuit_state === 'HALF_OPEN'
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-rose-400 animate-ping'
                        }`}
                      />
                      {ep.circuit_state}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-zinc-300">
                    {ep.consecutive_failures} / 5
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-emerald-400">
                    {ep.delivered}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-rose-400">
                    {ep.dlq}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-zinc-300">
                    {ep.p95_latency_ms}ms
                  </td>
                  <td className="py-3 px-5 text-right">
                    {ep.circuit_state !== 'CLOSED' ? (
                      <button
                        type="button"
                        onClick={() => onResetCircuit(ep.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 transition"
                      >
                        <RefreshCw className="w-3 h-3" /> Reset Circuit
                      </button>
                    ) : (
                      <span className="text-zinc-600 font-mono">Nominal</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
