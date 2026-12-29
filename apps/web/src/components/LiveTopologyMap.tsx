'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Flame,
  Lock,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  ChaosMode,
  ChaosTargetConfig,
  OverviewMetrics,
  StreamPulse,
  SystemStatus,
} from '@/lib/types';

interface LiveTopologyMapProps {
  metrics: OverviewMetrics | null;
  system: SystemStatus | null;
  chaosTargets: ChaosTargetConfig[];
  streamEvents: StreamPulse[];
  onQuickChaosMode: (slug: string, mode: ChaosMode) => Promise<void>;
  onQuickSendToTarget: (slug: string) => Promise<void>;
  onOpenTriage: () => void;
  onResetCircuit: (endpointId: string) => void;
}

interface PacketParticle {
  id: string;
  pathId: string;
  color: string;
  durationSec: number;
}

const TARGET_Y = [54, 134, 214, 294];

const QUICK_MODES: Array<{ mode: ChaosMode; label: string; style: string }> = [
  {
    mode: 'healthy',
    label: '200 OK',
    style: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
  },
  {
    mode: 'error_500',
    label: '500 Outage',
    style: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
  },
  {
    mode: 'rate_limit_429',
    label: '429 Storm',
    style: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
  },
  {
    mode: 'high_latency',
    label: 'Slow 1s+',
    style: 'bg-orange-500/20 border-orange-400/50 text-orange-200',
  },
  {
    mode: 'schema_strict',
    label: 'Strict 422',
    style: 'bg-violet-500/20 border-violet-400/50 text-violet-200',
  },
];

export function LiveTopologyMap({
  metrics,
  system,
  chaosTargets,
  streamEvents,
  onQuickChaosMode,
  onQuickSendToTarget,
  onOpenTriage,
  onResetCircuit,
}: LiveTopologyMapProps) {
  const [packets, setPackets] = useState<PacketParticle[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('billing-ledger');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const lastSeenRef = useRef<string | null>(null);

  const targets = useMemo(() => {
    const list = metrics?.endpoint_health ?? [];
    return list.slice(0, 4);
  }, [metrics]);

  const activeEndpoint =
    targets.find((t) => t.slug === selectedSlug) ?? targets[0] ?? null;
  const activeChaos =
    chaosTargets.find((c) => c.slug === activeEndpoint?.slug) ?? null;

  // Spawn hardware-accelerated SMIL SVG particles whenever live SSE events arrive
  useEffect(() => {
    const latest = streamEvents[0];
    if (!latest) return;
    const sig = `${latest.timestamp}-${latest.type}-${String(latest.data.delivery_id ?? latest.data.event_id ?? '')}`;
    if (sig === lastSeenRef.current) return;
    lastSeenRef.current = sig;

    const endpointName = String(latest.data.endpoint_name ?? '');
    const endpointSlug = String(latest.data.endpoint_slug ?? '');
    const targetIdx = targets.findIndex(
      (t) =>
        (endpointSlug && t.slug === endpointSlug) ||
        (endpointName && t.name === endpointName),
    );

    const spawned: PacketParticle[] = [];
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (latest.type === 'event.ingested') {
      spawned.push({
        id: `in-${uid}`,
        pathId: 'path-producer-core',
        color: '#38bdf8',
        durationSec: 0.72,
      });
    } else if (latest.type === 'delivery.succeeded') {
      const idx = targetIdx >= 0 ? targetIdx : 0;
      spawned.push({
        id: `ok-${uid}`,
        pathId: `path-core-target-${idx}`,
        color: '#34d399',
        durationSec: 0.82,
      });
    } else if (latest.type === 'delivery.retrying') {
      const idx = targetIdx >= 0 ? targetIdx : 0;
      spawned.push({
        id: `ret-${uid}`,
        pathId: `path-core-target-${idx}`,
        color: '#fbbf24',
        durationSec: 0.92,
      });
    } else if (latest.type === 'delivery.dead_letter') {
      const idx = targetIdx >= 0 ? targetIdx : 0;
      spawned.push(
        {
          id: `dlq-t-${uid}`,
          pathId: `path-core-target-${idx}`,
          color: '#fb7185',
          durationSec: 0.78,
        },
        {
          id: `dlq-ai-${uid}`,
          pathId: 'path-core-ai',
          color: '#f43f5e',
          durationSec: 0.88,
        },
      );
    } else if (latest.type === 'triage.completed') {
      spawned.push({
        id: `ai-${uid}`,
        pathId: 'path-core-ai',
        color: '#a78bfa',
        durationSec: 0.88,
      });
    } else if (latest.type === 'delivery.replayed') {
      spawned.push({
        id: `rep-${uid}`,
        pathId: 'path-producer-core',
        color: '#38bdf8',
        durationSec: 0.72,
      });
    }

    if (spawned.length > 0) {
      setPackets((prev) => [...prev.slice(-18), ...spawned]);
      const timer = setTimeout(() => {
        const ids = new Set(spawned.map((p) => p.id));
        setPackets((prev) => prev.filter((p) => !ids.has(p.id)));
      }, 1050);
      return () => clearTimeout(timer);
    }
  }, [streamEvents, targets]);

  const openCircuits = metrics?.open_circuits ?? 0;
  const dlqCount = metrics?.dead_letter_count ?? 0;
  const queueDepth = (metrics?.queue_depth ?? 0) + (metrics?.retrying_count ?? 0);

  return (
    <div
      className={`glass-panel rounded-2xl overflow-hidden transition-all duration-500 ${
        openCircuits > 0 ? 'glow-rose' : 'glow-cyan'
      }`}
    >
      {/* Topology Header */}
      <div className="px-5 py-3.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 bg-white/[0.015]">
        <div className="flex items-center gap-2.5">
          <div className="relative flex items-center justify-center w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/35">
            <Radio className="w-4 h-4 text-sky-300" />
            <span className="absolute inset-0 rounded-lg border border-sky-400/40 animate-pulse-ring" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white tracking-tight">
              Interactive Live Signal Topology
            </h2>
            <p className="text-[11px] text-slate-400">
              Click any target node below to inject live faults or fire events and watch packets flow at 60fps
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5 text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            200 OK
          </span>
          <span className="flex items-center gap-1.5 text-amber-300">
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24]" />
            Retry
          </span>
          <span className="flex items-center gap-1.5 text-rose-300">
            <span className="w-2 h-2 rounded-full bg-rose-400 shadow-[0_0_8px_#fb7185]" />
            Circuit / DLQ
          </span>
          <span className="flex items-center gap-1.5 text-violet-300">
            <span className="w-2 h-2 rounded-full bg-violet-400 shadow-[0_0_8px_#a78bfa]" />
            AI Triage
          </span>
        </div>
      </div>

      {/* Interactive SVG Topology Canvas (smooth touch-scroll on mobile, full view on desktop) */}
      <div className="relative bg-grid-dots px-3 sm:px-4 py-4 overflow-x-auto">
        <div className="min-w-[740px] relative">
          <svg
            viewBox="0 0 960 362"
            className="w-full h-auto select-none"
            role="img"
            aria-label="PulseGrid Live Architecture Signal Map"
          >
            <defs>
              <linearGradient id="grad-ingest" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.88" />
              </linearGradient>
              <linearGradient id="grad-ok" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.88" />
              </linearGradient>
              <linearGradient id="grad-open" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#fb7185" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.95" />
              </linearGradient>
              <linearGradient id="grad-ai" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.95" />
              </linearGradient>
              <filter id="glow-packet" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Producer -> Core Path */}
            <path
              id="path-producer-core"
              d="M 185 155 C 255 155, 275 155, 345 155"
              fill="none"
              stroke="url(#grad-ingest)"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              className="animate-dash-flow"
            />
            <circle r="3.2" fill="#38bdf8" opacity="0.6" filter="url(#glow-packet)">
              <animateMotion dur="2.6s" repeatCount="indefinite">
                <mpath href="#path-producer-core" />
              </animateMotion>
            </circle>

            {/* Core -> AI Triage Conduit */}
            <path
              id="path-core-ai"
              d="M 455 215 C 455 250, 455 262, 455 290"
              fill="none"
              stroke="url(#grad-ai)"
              strokeWidth="2.2"
              strokeDasharray="5 5"
              className="animate-dash-flow"
            />

            {/* Core -> Target Endpoints Bezier Conduits */}
            {targets.map((ep, idx) => {
              const ty = TARGET_Y[idx] ?? 170;
              const isOpen = ep.circuit_state === 'OPEN';
              const isHalf = ep.circuit_state === 'HALF_OPEN';
              const isSelected = ep.slug === activeEndpoint?.slug;
              const pathD = `M 565 155 C 635 155, 635 ${ty}, 702 ${ty}`;
              return (
                <g key={ep.id}>
                  <path
                    id={`path-core-target-${idx}`}
                    d={pathD}
                    fill="none"
                    stroke={
                      isOpen
                        ? 'url(#grad-open)'
                        : isHalf
                          ? '#fbbf24'
                          : 'url(#grad-ok)'
                    }
                    strokeWidth={isSelected ? 3.2 : isOpen ? 2.8 : 2.1}
                    strokeDasharray={isOpen ? '4 6' : '7 7'}
                    opacity={isSelected || isOpen ? 0.98 : 0.65}
                    className={isOpen ? '' : 'animate-dash-flow'}
                  />
                  {!isOpen && (
                    <circle
                      r="3"
                      fill="#34d399"
                      opacity="0.48"
                      filter="url(#glow-packet)"
                    >
                      <animateMotion
                        dur={`${2.5 + idx * 0.45}s`}
                        repeatCount="indefinite"
                      >
                        <mpath href={`#path-core-target-${idx}`} />
                      </animateMotion>
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Live Event-Driven Packets */}
            {packets.map((pkt) => (
              <circle
                key={pkt.id}
                r="5.5"
                fill={pkt.color}
                filter="url(#glow-packet)"
              >
                <animateMotion
                  dur={`${pkt.durationSec}s`}
                  repeatCount="1"
                  fill="freeze"
                >
                  <mpath href={`#${pkt.pathId}`} />
                </animateMotion>
              </circle>
            ))}

            {/* LEFT NODE: Event Producers */}
            <foreignObject x="16" y="96" width="172" height="118">
              <div className="h-full rounded-xl bg-[#0b101d]/95 border border-sky-400/25 p-3.5 flex flex-col justify-between shadow-lg">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-sky-300">
                    Ingest Plane
                  </span>
                  <Zap className="w-3.5 h-3.5 text-sky-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">Event Producers</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Idempotency-Key Guard
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-300 pt-1.5 border-t border-white/[0.06]">
                  <span>Total Events</span>
                  <span className="text-sky-300 font-semibold">
                    {metrics?.total_events ?? 0}
                  </span>
                </div>
              </div>
            </foreignObject>

            {/* CENTER HUB: PulseGrid Core Engine */}
            <foreignObject x="342" y="86" width="226" height="136">
              <div
                className={`h-full rounded-2xl bg-gradient-to-b from-[#111930]/95 to-[#0a0f1e]/95 border p-4 flex flex-col justify-between shadow-2xl ${
                  openCircuits > 0
                    ? 'border-rose-400/55 shadow-rose-500/20'
                    : 'border-sky-400/40 shadow-sky-500/15'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
                    <span className="text-[11px] font-bold tracking-tight text-white">
                      PulseGrid Core
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[9px]">
                    <Lock className="w-2.5 h-2.5" /> HMAC-256
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 my-1">
                  <div className="rounded-lg bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
                    <div className="text-[9px] text-slate-400 font-mono">QUEUE</div>
                    <div className="text-sm font-bold font-mono text-sky-300 tabular-nums">
                      {queueDepth}
                    </div>
                  </div>
                  <div className="rounded-lg bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
                    <div className="text-[9px] text-slate-400 font-mono">p95 LAT</div>
                    <div className="text-sm font-bold font-mono text-white tabular-nums">
                      {metrics?.latency_ms.p95 ?? 0}ms
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>{system?.database_driver ?? 'pglite'}</span>
                  <span>&middot;</span>
                  <span>{system?.broker_driver ?? 'memory'}</span>
                  <span>&middot;</span>
                  <span className={dlqCount > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                    DLQ: {dlqCount}
                  </span>
                </div>
              </div>
            </foreignObject>

            {/* BOTTOM NODE: Python AI Triage Engine */}
            <foreignObject x="330" y="288" width="250" height="64">
              <button
                type="button"
                onClick={onOpenTriage}
                className="w-full h-full text-left rounded-xl bg-gradient-to-r from-violet-950/90 to-indigo-950/85 border border-violet-400/40 hover:border-violet-300/80 px-3.5 py-2.5 flex items-center justify-between transition-all duration-200 shadow-lg shadow-violet-900/30 group"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-violet-500/20 border border-violet-400/30 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Brain className="w-4 h-4 text-violet-300" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      Python AI Triage
                      <Sparkles className="w-3 h-3 text-violet-300" />
                    </div>
                    <div className="text-[10px] font-mono text-violet-200/80">
                      TF-IDF &middot; Schema Drift &middot; Z-Score
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-[9px] font-mono text-violet-200">
                  {system?.ai_triage.mode ?? 'local-ml'}
                </span>
              </button>
            </foreignObject>

            {/* RIGHT NODES: Clickable Target Endpoints */}
            {targets.map((ep, idx) => {
              const ty = (TARGET_Y[idx] ?? 170) - 32;
              const isOpen = ep.circuit_state === 'OPEN';
              const isHalf = ep.circuit_state === 'HALF_OPEN';
              const isSelected = ep.slug === activeEndpoint?.slug;

              return (
                <foreignObject key={ep.id} x="702" y={ty} width="242" height="66">
                  <div
                    onClick={() => setSelectedSlug(ep.slug)}
                    className={`h-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-all duration-200 border ${
                      isOpen
                        ? 'bg-rose-950/65 border-rose-400/70 shadow-lg shadow-rose-950/60'
                        : isSelected
                          ? 'bg-[#121a30]/95 border-sky-400/70 shadow-lg shadow-sky-500/15'
                          : isHalf
                            ? 'bg-amber-950/55 border-amber-400/50'
                            : 'bg-[#0b101d]/95 border-white/[0.1] hover:border-white/25'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isOpen ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 animate-pulse" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-white truncate">
                          {ep.name}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
                        <span className="text-emerald-300">{ep.delivered} ok</span>
                        <span className="text-rose-300">{ep.dlq} dlq</span>
                        <span>{ep.p95_latency_ms}ms</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[9px] border ${
                          isOpen
                            ? 'text-rose-200 bg-rose-500/25 border-rose-400/50'
                            : isHalf
                              ? 'text-amber-200 bg-amber-500/25 border-amber-400/50'
                              : 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30'
                        }`}
                      >
                        {ep.circuit_state}
                      </span>
                      {isSelected && (
                        <span className="text-[9px] font-mono text-sky-300">Selected</span>
                      )}
                    </div>
                  </div>
                </foreignObject>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Inline Quick-Control Deck for Selected Node (Instant Interaction without leaving the map!) */}
      {activeEndpoint && (
        <div className="px-5 py-3 border-t border-white/[0.07] bg-black/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              {activeEndpoint.name}:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_MODES.map((m) => {
                const isCurrent = (activeChaos?.mode ?? 'healthy') === m.mode;
                return (
                  <button
                    key={m.mode}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      setBusyAction(m.mode);
                      try {
                        await onQuickChaosMode(activeEndpoint.slug, m.mode);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] transition-all ${
                      isCurrent
                        ? m.style
                        : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeEndpoint.circuit_state !== 'CLOSED' && (
              <button
                type="button"
                onClick={() => onResetCircuit(activeEndpoint.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-medium"
              >
                <RefreshCw className="w-3 h-3" /> Reset Circuit
              </button>
            )}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('send');
                try {
                  await onQuickSendToTarget(activeEndpoint.slug);
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3 h-3" />
              {busyAction === 'send' ? 'Sending...' : 'Fire 5 Live Events'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
