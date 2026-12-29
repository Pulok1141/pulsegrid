'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Inbox,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ChaosMode,
  ChaosTargetConfig,
  OverviewMetrics,
  StreamPulse,
  SystemStatus,
} from '@/lib/types';
import { AnimatedNumber } from './AnimatedNumber';
import { LiveTopologyMap } from './LiveTopologyMap';

interface OverviewPanelProps {
  metrics: OverviewMetrics | null;
  system: SystemStatus | null;
  chaosTargets: ChaosTargetConfig[];
  streamEvents: StreamPulse[];
  onQuickChaosMode: (slug: string, mode: ChaosMode) => Promise<void>;
  onQuickSendToTarget: (slug: string) => Promise<void>;
  onResetCircuit: (endpointId: string) => void;
  onJumpToTab: (tab: 'chaos' | 'dlq' | 'triage') => void;
}

const STREAM_BADGE: Record<string, string> = {
  'delivery.succeeded': 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30',
  'delivery.retrying': 'text-amber-300 bg-amber-500/15 border-amber-400/30',
  'delivery.dead_letter': 'text-rose-300 bg-rose-500/15 border-rose-400/30',
  'circuit.transition': 'text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-400/35',
  'event.ingested': 'text-cyan-300 bg-cyan-500/15 border-cyan-400/30',
  'delivery.replayed': 'text-sky-300 bg-sky-500/15 border-sky-400/30',
  'triage.completed': 'text-violet-300 bg-violet-500/15 border-violet-400/35',
};

export function OverviewPanel({
  metrics,
  system,
  chaosTargets,
  streamEvents,
  onQuickChaosMode,
  onQuickSendToTarget,
  onResetCircuit,
  onJumpToTab,
}: OverviewPanelProps) {
  const [streamPaused, setStreamPaused] = useState(false);

  const handleSpotlightMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  if (!metrics) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-[420px] rounded-2xl glass-panel" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl glass-panel" />
          ))}
        </div>
      </div>
    );
  }

  const displayedEvents = streamPaused ? streamEvents.slice(0, 12) : streamEvents;
  const ringRadius = 21;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const successOffset =
    ringCircumference - (Math.min(100, metrics.success_rate_pct) / 100) * ringCircumference;

  return (
    <div className="space-y-6 animate-slide-in">
      {/* HERO: Interactive 60fps Live Signal Topology Map */}
      <LiveTopologyMap
        metrics={metrics}
        system={system}
        chaosTargets={chaosTargets}
        streamEvents={streamEvents}
        onQuickChaosMode={onQuickChaosMode}
        onQuickSendToTarget={onQuickSendToTarget}
        onOpenTriage={() => onJumpToTab('triage')}
        onResetCircuit={onResetCircuit}
      />

      {/* Luminous KPI Bento Row with 60fps Cursor Spotlight */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Radial Success Rate Card */}
        <div
          onMouseMove={handleSpotlightMove}
          className="glass-panel glass-panel-hover spotlight-card rounded-2xl p-4 flex items-center justify-between gap-3"
        >
          <div>
            <div className="text-[11px] font-medium text-slate-400">Success Rate</div>
            <div className="mt-1.5 text-2xl font-bold text-white tracking-tight">
              <AnimatedNumber value={metrics.success_rate_pct} decimals={1} suffix="%" />
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
              <span className="text-emerald-300">{metrics.delivered_count}</span> /{' '}
              {metrics.total_deliveries}
            </div>
          </div>
          <svg className="w-14 h-14 -rotate-90 shrink-0" viewBox="0 0 52 52">
            <circle
              cx="26"
              cy="26"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="4.5"
            />
            <circle
              cx="26"
              cy="26"
              r={ringRadius}
              fill="none"
              stroke={metrics.success_rate_pct >= 90 ? '#34d399' : '#fbbf24'}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={successOffset}
              className="transition-all duration-700 ease-out"
            />
          </svg>
        </div>

        {/* Latency Percentiles */}
        <div
          onMouseMove={handleSpotlightMove}
          className="glass-panel glass-panel-hover spotlight-card rounded-2xl p-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Tail Latency (p95)</span>
            <Clock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-white tracking-tight">
              <AnimatedNumber value={metrics.latency_ms.p95} suffix="ms" />
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] font-mono">
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] text-slate-300 tabular-nums">
              p50 {metrics.latency_ms.p50}ms
            </span>
            <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-300 tabular-nums">
              p99 {metrics.latency_ms.p99}ms
            </span>
          </div>
        </div>

        {/* Dead-Letter Queue */}
        <button
          type="button"
          onMouseMove={handleSpotlightMove}
          onClick={() => onJumpToTab('dlq')}
          className={`text-left glass-panel glass-panel-hover spotlight-card rounded-2xl p-4 flex flex-col justify-between ${
            metrics.dead_letter_count > 0 ? 'border-rose-500/35' : ''
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Dead-Letter Queue</span>
            <Inbox
              className={`w-4 h-4 ${
                metrics.dead_letter_count > 0 ? 'text-rose-400' : 'text-slate-500'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tracking-tight ${
                metrics.dead_letter_count > 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              <AnimatedNumber value={metrics.dead_letter_count} />
            </span>
            <span className="text-[11px] text-slate-500">exhausted</span>
          </div>
          <div className="mt-2 text-[11px] text-rose-300/90 font-medium">
            {metrics.dead_letter_count > 0 ? 'Inspect & batch replay →' : 'DLQ completely clear'}
          </div>
        </button>

        {/* Circuit Breakers */}
        <div
          onMouseMove={handleSpotlightMove}
          className={`glass-panel glass-panel-hover spotlight-card rounded-2xl p-4 flex flex-col justify-between ${
            metrics.open_circuits > 0 ? 'border-amber-400/45' : ''
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Open Circuits</span>
            <ShieldAlert
              className={`w-4 h-4 ${
                metrics.open_circuits > 0 ? 'text-amber-400 animate-pulse' : 'text-emerald-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tracking-tight ${
                metrics.open_circuits > 0 ? 'text-amber-300' : 'text-white'
              }`}
            >
              <AnimatedNumber value={metrics.open_circuits} />
            </span>
            <span className="text-[11px] text-slate-500">
              / {metrics.endpoint_health.length} targets
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            {metrics.open_circuits > 0 ? 'Isolating failing target' : 'All circuits CLOSED'}
          </div>
        </div>

        {/* Active Queue & Throughput */}
        <div
          onMouseMove={handleSpotlightMove}
          className="col-span-2 lg:col-span-1 glass-panel glass-panel-hover spotlight-card rounded-2xl p-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Queue &amp; Retrying</span>
            <Zap className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white tracking-tight">
              <AnimatedNumber value={metrics.queue_depth + metrics.retrying_count} />
            </span>
            <span className="text-[11px] text-amber-300 font-mono">
              {metrics.retrying_count} retry
            </span>
          </div>
          <div className="mt-2 text-[11px] font-mono text-slate-400 tabular-nums">
            Events: <span className="text-white">{metrics.total_events}</span>
          </div>
        </div>
      </div>

      {/* Telemetry Chart + Live Streaming Terminal */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-panel rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white tracking-tight">
                Delivery Throughput &amp; Latency Curve
              </h2>
              <p className="text-xs text-slate-400">
                Real-time attempt outcomes stacked against rolling average latency (ms)
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="flex items-center gap-1.5 text-emerald-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> Delivered
              </span>
              <span className="flex items-center gap-1.5 text-rose-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Failed
              </span>
              <span className="flex items-center gap-1.5 text-cyan-300">
                <span className="w-3 h-0.5 bg-cyan-400" /> Avg ms
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            {metrics.timeseries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Fire traffic from the Chaos Lab or Demo Bar to render live curves.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.timeseries}>
                  <defs>
                    <linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.1)"
                    vertical={false}
                  />
                  <XAxis dataKey="bucket" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    yAxisId="left"
                    stroke="#64748b"
                    fontSize={11}
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="#22d3ee"
                    fontSize={11}
                    unit="ms"
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(10, 14, 26, 0.92)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="delivered"
                    stackId="a"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="failed"
                    stackId="a"
                    fill="#f43f5e"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                  <Area
                    yAxisId="right"
                    type="monotone"
                    dataKey="avg_latency_ms"
                    stroke="#22d3ee"
                    strokeWidth={2.2}
                    fill="url(#latencyFill)"
                    dot={{ r: 3, fill: '#22d3ee', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: '#67e8f9' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Live Telemetry Terminal */}
        <div className="glass-panel rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white tracking-tight">
                Live SSE Stream
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setStreamPaused((p) => !p)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10px] font-mono text-slate-300 transition-colors"
            >
              {streamPaused ? (
                <>
                  <Play className="w-3 h-3 text-emerald-400" /> Resume
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 text-amber-400" /> Pause
                </>
              )}
            </button>
          </div>

          <div className="flex-1 max-h-64 overflow-y-auto space-y-2 pr-1">
            {displayedEvents.length === 0 ? (
              <div className="h-full min-h-[13rem] flex flex-col items-center justify-center text-center text-xs text-slate-500 gap-3">
                <div className="w-10 h-10 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                </div>
                <p>Awaiting live webhook traffic over SSE...</p>
                <button
                  type="button"
                  onClick={() => onJumpToTab('chaos')}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/25 transition-colors text-xs font-medium"
                >
                  Open Chaos Lab &rarr;
                </button>
              </div>
            ) : (
              displayedEvents.map((ev, idx) => (
                <div
                  key={`${ev.timestamp}-${idx}`}
                  className="rounded-xl bg-[#070a13]/90 border border-white/[0.07] px-3 py-2 text-xs animate-slide-in"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded-md border font-mono text-[10px] ${
                        STREAM_BADGE[ev.type] ??
                        'text-slate-300 bg-white/[0.06] border-white/10'
                      }`}
                    >
                      {ev.type}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {ev.timestamp.slice(11, 19)}
                    </span>
                  </div>
                  <div className="mt-1.5 text-slate-300 font-mono text-[11px] truncate">
                    {String(ev.data.endpoint_name ?? ev.data.event_type ?? ev.data.slug ?? '')}
                    {ev.data.status_code ? ` · HTTP ${ev.data.status_code}` : ''}
                    {ev.data.latency_ms ? ` · ${ev.data.latency_ms}ms` : ''}
                    {ev.data.to ? ` · ${ev.data.from} → ${ev.data.to}` : ''}
                    {ev.data.backoff_ms ? ` · backoff +${ev.data.backoff_ms}ms` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Circuit Breaker Health Matrix */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white tracking-tight">
              Endpoint Health &amp; Circuit Breaker Matrix
            </h2>
            <p className="text-xs text-slate-400">
              Bulkhead isolation trips OPEN after 5 consecutive errors and probes HALF_OPEN automatically
            </p>
          </div>
          {metrics.dead_letter_count > 0 && (
            <button
              type="button"
              onClick={() => onJumpToTab('triage')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-200 text-xs font-medium hover:bg-violet-500/30 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              AI Diagnose {metrics.dead_letter_count} DLQ Failure(s)
            </button>
          )}
        </div>

        {/* Mobile Endpoint Health Cards */}
        <div className="md:hidden p-3.5 space-y-2.5">
          {metrics.endpoint_health.map((ep) => {
            const pct = Math.min(100, (ep.consecutive_failures / 5) * 100);
            return (
              <div
                key={ep.id}
                className="rounded-xl bg-[#070a13] border border-white/[0.08] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">{ep.name}</div>
                    <div className="font-mono text-[10px] text-slate-500">{ep.slug}</div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                      ep.circuit_state === 'CLOSED'
                        ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/30'
                        : ep.circuit_state === 'HALF_OPEN'
                          ? 'text-amber-200 bg-amber-500/15 border-amber-400/40'
                          : 'text-rose-200 bg-rose-500/15 border-rose-400/45'
                    }`}
                  >
                    {ep.circuit_state}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-emerald-300">{ep.delivered} ok</span>
                  <span className="text-rose-300">{ep.dlq} dlq</span>
                  <span className="text-slate-300">p95 {ep.p95_latency_ms}ms</span>
                  <span className="text-slate-400">fail {ep.consecutive_failures}/5</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 80 ? 'bg-rose-400' : pct >= 40 ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {ep.circuit_state !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={() => onResetCircuit(ep.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-medium"
                    >
                      <RefreshCw className="w-3 h-3" /> Reset
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Endpoint Health Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-black/25 text-slate-400 border-b border-white/[0.06]">
              <tr>
                <th className="py-3 px-5 font-medium">Target Endpoint</th>
                <th className="py-3 px-4 font-medium">Circuit State</th>
                <th className="py-3 px-4 font-medium">Failure Threshold</th>
                <th className="py-3 px-4 font-medium">Delivered</th>
                <th className="py-3 px-4 font-medium">DLQ</th>
                <th className="py-3 px-4 font-medium">p95 Latency</th>
                <th className="py-3 px-5 font-medium text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {metrics.endpoint_health.map((ep) => {
                const pct = Math.min(100, (ep.consecutive_failures / 5) * 100);
                return (
                  <tr key={ep.id} className="hover:bg-white/[0.025] transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-white">{ep.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{ep.slug}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-mono text-[11px] border ${
                          ep.circuit_state === 'CLOSED'
                            ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/30'
                            : ep.circuit_state === 'HALF_OPEN'
                              ? 'text-amber-200 bg-amber-500/15 border-amber-400/40'
                              : 'text-rose-200 bg-rose-500/15 border-rose-400/45'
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
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-20 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              pct >= 80
                                ? 'bg-rose-400'
                                : pct >= 40
                                  ? 'bg-amber-400'
                                  : 'bg-emerald-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                          {ep.consecutive_failures}/5
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-emerald-300">
                      {ep.delivered}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-rose-300">
                      {ep.dlq}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300">
                      {ep.p95_latency_ms}ms
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      {ep.circuit_state !== 'CLOSED' ? (
                        <button
                          type="button"
                          onClick={() => onResetCircuit(ep.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 transition-colors font-medium"
                        >
                          <RefreshCw className="w-3 h-3" /> Reset
                        </button>
                      ) : (
                        <span className="text-slate-600 font-mono text-[11px]">Healthy</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
