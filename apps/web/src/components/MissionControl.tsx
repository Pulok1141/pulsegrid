'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Brain,
  Command,
  Cpu,
  Database,
  Flame,
  Inbox,
  ListChecks,
  Moon,
  Send,
  Sparkles,
  Sun,
  Webhook,
  X,
} from 'lucide-react';
import { pulseApi, subscribeTelemetryStream } from '@/lib/api';
import type {
  ChaosMode,
  ChaosTargetConfig,
  DeliveryRecord,
  EndpointRecord,
  OverviewMetrics,
  StreamPulse,
  SystemStatus,
  TriageReportRecord,
} from '@/lib/types';
import { OverviewPanel } from './OverviewPanel';
import { ChaosLabPanel } from './ChaosLabPanel';
import { DeliveriesPanel } from './DeliveriesPanel';
import { AiTriagePanel } from './AiTriagePanel';
import { EndpointsPanel } from './EndpointsPanel';
import { CommandPalette } from './CommandPalette';
import { GuidedDemoBar } from './GuidedDemoBar';
import { PulseGridLogo } from './PulseGridLogo';

type TabKey = 'overview' | 'chaos' | 'deliveries' | 'dlq' | 'triage' | 'endpoints';

const TAB_TITLES: Record<TabKey, { title: string; subtitle: string }> = {
  overview: {
    title: 'Mission Control',
    subtitle: 'Live packet topology, latency percentiles & per-endpoint circuit health',
  },
  chaos: {
    title: 'Chaos Engineering Lab',
    subtitle: 'Inject live HTTP faults, stress-test concurrency & prove zero-duplicate idempotency',
  },
  deliveries: {
    title: 'Delivery Explorer',
    subtitle: 'Inspect attempt waterfalls, HMAC signatures, jitter backoffs & payloads',
  },
  dlq: {
    title: 'Dead-Letter Queue',
    subtitle: 'Triage exhausted webhook deliveries and execute safe filtered batch replays',
  },
  triage: {
    title: 'AI Triage Studio',
    subtitle: 'Python FastAPI TF-IDF clustering, recursive JSON schema diffing & anomaly scoring',
  },
  endpoints: {
    title: 'Endpoints & HMAC Lab',
    subtitle: 'Manage webhook subscriptions, rotate secrets & test constant-time tamper detection',
  },
};

export function MissionControl() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [system, setSystem] = useState<SystemStatus | null>(null);
  const [metrics, setMetrics] = useState<OverviewMetrics | null>(null);
  const [endpoints, setEndpoints] = useState<EndpointRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [chaosTargets, setChaosTargets] = useState<ChaosTargetConfig[]>([]);
  const [triageReports, setTriageReports] = useState<TriageReportRecord[]>([]);
  const [streamEvents, setStreamEvents] = useState<StreamPulse[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [runningTriage, setRunningTriage] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [colorTheme, setColorTheme] = useState<'oceanic' | 'emerald' | 'royal' | 'daylight'>('oceanic');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('pulsegrid-theme');
      if (saved === 'oceanic' || saved === 'emerald' || saved === 'royal' || saved === 'daylight') {
        setColorTheme(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.palette = colorTheme;
  }, [colorTheme]);

  const selectTheme = (next: 'oceanic' | 'emerald' | 'royal' | 'daylight') => {
    setColorTheme(next);
    try {
      window.localStorage.setItem('pulsegrid-theme', next);
    } catch {
      // Ignore storage errors
    }
  };

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [sys, ov, eps, dels, chaos, reports] = await Promise.all([
        pulseApi.getSystem(),
        pulseApi.getOverview(),
        pulseApi.listEndpoints(),
        pulseApi.listDeliveries({ limit: 120 }),
        pulseApi.listChaosTargets(),
        pulseApi.listTriageReports(),
      ]);
      setSystem(sys);
      setMetrics(ov);
      setEndpoints(eps.endpoints);
      setDeliveries(dels.deliveries);
      setChaosTargets(chaos.targets);
      setTriageReports(reports.reports);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to reach PulseGrid API');
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      void refreshAll();
    }, 320);
  }, [refreshAll]);

  useEffect(() => {
    void refreshAll();
    const poll = setInterval(() => void refreshAll(), 6000);
    return () => clearInterval(poll);
  }, [refreshAll]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Live SSE telemetry stream (auto-switches cleanly to standalone live simulation on Vercel!)
  useEffect(() => {
    const unsub = subscribeTelemetryStream(
      (parsed) => {
        setStreamEvents((prev) => [parsed, ...prev].slice(0, 40));
        scheduleRefresh();
      },
      (connected) => setSseConnected(connected),
    );
    return () => {
      unsub();
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [scheduleRefresh]);

  const handleQuickEvent = async () => {
    try {
      const res = await pulseApi.ingestEvent({
        event_type: 'payment.succeeded',
        source: 'mission-control-quick-test',
        payload: {
          transaction_id: `tx_${Math.random().toString(16).slice(2, 8)}`,
          amount: Math.round((45 + Math.random() * 250) * 100) / 100,
          currency: 'USD',
          customer_id: 'cus_quick_test',
          metadata: { region: 'us-east-1', schema_version: 'v1', retry_safe: true },
        },
      });
      notify(
        `Ingested ${res.event.id} → ${res.deliveries_scheduled} signed webhook delivery(s) queued`,
      );
      scheduleRefresh();
    } catch (err) {
      notify(`Failed to send event: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleBurst = async (count = 12) => {
    try {
      const res = await pulseApi.fireBurst({ count, drifted_schema: false });
      notify(`Fired ${res.events_created} healthy events → ${res.deliveries_scheduled} signed webhooks`);
      scheduleRefresh();
    } catch (err) {
      notify(`Burst failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleScenario = async (
    scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all',
  ) => {
    try {
      const res = await pulseApi.runScenario(scenario);
      notify(`${res.description} (${res.deliveries_scheduled} queued)`);
      scheduleRefresh();
    } catch (err) {
      notify(`Scenario error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleBatchReplayAll = async () => {
    try {
      const res = await pulseApi.replayBatch({ reset_circuit: true });
      notify(`Replayed ${res.replayed_count} DLQ deliveries (${res.circuits_reset.length} circuits reset)`);
      scheduleRefresh();
    } catch (err) {
      notify(`Batch replay error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRunTriage = async () => {
    setRunningTriage(true);
    try {
      const res = await pulseApi.runTriage();
      notify(
        `AI Triage (${res.report.mode}): ${res.report.clusters.length} cluster(s), ${res.report.schema_drifts.length} schema drift(s)`,
      );
      setActiveTab('triage');
      await refreshAll();
    } catch (err) {
      notify(`AI Triage error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunningTriage(false);
    }
  };

  const handleResetCircuit = async (endpointId: string) => {
    try {
      await pulseApi.resetCircuit(endpointId);
      notify('Circuit breaker reset to CLOSED');
      await refreshAll();
    } catch (err) {
      notify(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleQuickChaosMode = async (slug: string, mode: ChaosMode) => {
    const existing = chaosTargets.find((t) => t.slug === slug);
    try {
      await pulseApi.updateChaosTarget(slug, {
        mode,
        latency_ms: existing?.latency_ms ?? 45,
        failure_rate: mode === 'flaky' ? 0.65 : mode === 'healthy' ? 0 : 1,
        retry_after_sec: existing?.retry_after_sec ?? 2,
        verify_hmac: existing?.verify_hmac ?? true,
      });
      notify(`Switched ${existing?.name ?? slug} → ${mode}`);
      await refreshAll();
    } catch (err) {
      notify(`Fault toggle failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleQuickSendToTarget = async (slug: string) => {
    const eventMap: Record<string, string> = {
      'billing-ledger': 'payment.succeeded',
      'order-fulfillment': 'order.created',
      'crm-sync': 'customer.created',
      'analytics-sink': 'payment.succeeded',
    };
    const chaos = chaosTargets.find((t) => t.slug === slug);
    const drifted = chaos?.mode === 'schema_strict';
    try {
      const res = await pulseApi.fireBurst({
        count: 5,
        event_type: eventMap[slug] ?? 'payment.succeeded',
        drifted_schema: drifted,
      });
      notify(
        `Sent 5 ${drifted ? 'drifted' : 'live'} events targeting ${slug} → ${res.deliveries_scheduled} deliveries`,
      );
      scheduleRefresh();
    } catch (err) {
      notify(`Send failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const activeFaultCount = chaosTargets.filter((t) => t.mode !== 'healthy').length;
  const openCircuits = metrics?.open_circuits ?? 0;
  const retryingCount = metrics?.retrying_count ?? 0;

  const healthState =
    openCircuits > 0 ? 'incident' : retryingCount > 0 || activeFaultCount > 0 ? 'degraded' : 'nominal';

  const navItems: Array<{
    key: TabKey;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'rose' | 'amber';
  }> = [
    {
      key: 'overview',
      label: 'Overview',
      shortLabel: 'Home',
      icon: <Activity className="w-4 h-4" />,
    },
    {
      key: 'chaos',
      label: 'Chaos Lab',
      shortLabel: 'Chaos',
      icon: <Flame className="w-4 h-4" />,
      badge: activeFaultCount || undefined,
      badgeTone: 'amber',
    },
    {
      key: 'deliveries',
      label: 'Deliveries',
      shortLabel: 'Logs',
      icon: <ListChecks className="w-4 h-4" />,
    },
    {
      key: 'dlq',
      label: 'Dead-Letter Queue',
      shortLabel: 'DLQ',
      icon: <Inbox className="w-4 h-4" />,
      badge: metrics?.dead_letter_count || undefined,
      badgeTone: 'rose',
    },
    {
      key: 'triage',
      label: 'AI Triage Studio',
      shortLabel: 'AI',
      icon: <Brain className="w-4 h-4" />,
    },
    {
      key: 'endpoints',
      label: 'Endpoints & HMAC',
      shortLabel: 'Hooks',
      icon: <Webhook className="w-4 h-4" />,
    },
  ];

  return (
    <div
      data-palette={colorTheme}
      className="min-h-screen bg-[var(--bg-canvas)] text-slate-100 relative overflow-x-clip transition-colors duration-500"
    >
      {/* Adaptive Ambient Aurora Backdrop (smoothly responds to live system health & palette!) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className={`absolute -top-40 -left-32 w-[540px] h-[540px] rounded-full blur-[130px] animate-aurora transition-colors duration-1000 ${
            healthState === 'incident'
              ? 'bg-rose-600/20'
              : healthState === 'degraded'
                ? 'bg-amber-500/15'
                : colorTheme === 'emerald'
                  ? 'bg-emerald-500/18'
                  : colorTheme === 'royal'
                    ? 'bg-violet-500/18'
                    : 'bg-sky-500/16'
          }`}
        />
        <div
          className={`absolute top-1/3 -right-40 w-[520px] h-[520px] rounded-full blur-[140px] animate-aurora transition-colors duration-1000 ${
            healthState === 'incident'
              ? 'bg-fuchsia-600/15'
              : colorTheme === 'emerald'
                ? 'bg-teal-500/14'
                : 'bg-indigo-600/15'
          }`}
        />
        <div className="absolute inset-0 bg-grid-lines opacity-40" />
      </div>

      {/* App Shell Layout: Fixed Glass Sidebar (Desktop) + Main Stage */}
      <div className="relative z-10 flex min-h-screen">
        {/* Desktop Glass Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-white/[0.07] bg-[#070a13]/85 backdrop-blur-2xl px-4 py-5 justify-between">
          <div className="space-y-6">
            {/* Brand Emblem */}
            <div className="flex items-center gap-3 px-1.5">
              <div className="relative shrink-0">
                <PulseGridLogo size={42} className="drop-shadow-[0_6px_16px_rgba(56,189,248,0.28)]" />
                <span className="absolute inset-0 rounded-2xl border border-cyan-300/35 animate-pulse-ring pointer-events-none" />
              </div>
              <div>
                <div className="text-base font-bold tracking-tight text-white flex items-center gap-1.5">
                  PulseGrid
                </div>
                <div className="text-[10px] font-mono text-cyan-300/80 uppercase tracking-widest">
                  Reliability OS
                </div>
              </div>
            </div>

            {/* Sidebar Navigation */}
            <nav className="space-y-1">
              {navItems.map((item) => {
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveTab(item.key)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all duration-200 ${
                      active
                        ? 'bg-gradient-to-r from-cyan-500/20 to-violet-500/10 text-white border border-cyan-400/35 shadow-sm shadow-cyan-500/10'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={active ? 'text-cyan-300' : 'text-slate-500'}>
                        {item.icon}
                      </span>
                      {item.label}
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] tabular-nums ${
                          item.badgeTone === 'amber'
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                            : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Atmosphere Switcher + Live Runtime Stack Card */}
          <div className="space-y-3">
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Color Theme
              </span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'oceanic', label: 'Oceanic Cyan (Dark)', dot: 'bg-sky-400' },
                    { key: 'emerald', label: 'Emerald Pulse (Dark)', dot: 'bg-emerald-400' },
                    { key: 'royal', label: 'Royal Violet (Dark)', dot: 'bg-violet-400' },
                    { key: 'daylight', label: 'Arctic Daylight (Light)', dot: 'bg-amber-300 ring-1 ring-slate-400/50' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    title={p.label}
                    onClick={() => selectTheme(p.key)}
                    className={`w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
                      colorTheme === p.key
                        ? 'border-sky-400 scale-110 bg-sky-400/15'
                        : 'border-white/15 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${p.dot}`} />
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
              <span>Runtime Stack</span>
              <span
                className={`inline-flex items-center gap-1 ${
                  sseConnected ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                {sseConnected ? 'SSE Live' : 'Retry'}
              </span>
            </div>

            <div className="space-y-1.5 text-[11px] font-mono">
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Database className="w-3 h-3 text-cyan-400" /> Storage
                </span>
                <span>{system?.database_driver ?? 'pglite'}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Cpu className="w-3 h-3 text-amber-400" /> Broker
                </span>
                <span>{system?.broker_driver ?? 'memory'}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Brain className="w-3 h-3 text-violet-400" /> Python AI
                </span>
                <span
                  className={
                    system?.ai_triage.reachable ? 'text-violet-300' : 'text-slate-500'
                  }
                >
                  {system?.ai_triage.reachable ? system.ai_triage.mode : 'offline'}
                </span>
              </div>
            </div>
            </div>
          </div>
        </aside>

        {/* Main Content Workspace */}
        <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
          {/* Floating Frosted Command Topbar */}
          <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#070a13]/75 backdrop-blur-xl">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="lg:hidden shrink-0">
                  <PulseGridLogo size={34} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <h1 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                      {TAB_TITLES[activeTab].title}
                    </h1>
                    <span
                      className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                        healthState === 'incident'
                          ? 'bg-rose-500/15 border-rose-400/45 text-rose-200'
                          : healthState === 'degraded'
                            ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                            : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          healthState === 'incident'
                            ? 'bg-rose-400 animate-ping'
                            : healthState === 'degraded'
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-emerald-400'
                        }`}
                      />
                      {healthState === 'incident'
                        ? 'CIRCUIT OPEN'
                        : healthState === 'degraded'
                          ? 'ACTIVE FAULT'
                          : 'NOMINAL'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 hidden md:block truncate">
                    {TAB_TITLES[activeTab].subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Mobile Command Palette Button */}
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  title="Open Command Palette"
                  className="sm:hidden inline-flex items-center justify-center w-8 h-8 rounded-xl bg-white/[0.05] border border-white/[0.09] text-slate-300"
                >
                  <Command className="w-3.5 h-3.5 text-cyan-400" />
                </button>

                {/* Quick Daylight / Dark Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    selectTheme(colorTheme === 'daylight' ? 'oceanic' : 'daylight')
                  }
                  title={
                    colorTheme === 'daylight'
                      ? 'Switch to Obsidian Dark Mode'
                      : 'Switch to Arctic Daylight Mode'
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs text-slate-300 transition-colors"
                >
                  {colorTheme === 'daylight' ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-indigo-600" />
                      <span className="hidden sm:inline font-medium">Dark</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-300" />
                      <span className="hidden sm:inline font-medium">Light</span>
                    </>
                  )}
                </button>

                {/* Command Palette Trigger */}
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] text-xs text-slate-300 transition-colors"
                >
                  <Command className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="text-slate-400">Actions...</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 font-mono text-[10px] text-slate-400">
                    Ctrl K
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={() => void handleQuickEvent()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-xs font-medium text-white transition-colors"
                >
                  <Send className="w-3.5 h-3.5 text-cyan-300" />
                  <span className="hidden md:inline">Send Event</span>
                </button>

                <button
                  type="button"
                  disabled={runningTriage}
                  onClick={() => void handleRunTriage()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 text-white text-xs font-semibold transition-all shadow-lg shadow-violet-600/25 disabled:opacity-50"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${runningTriage ? 'animate-spin' : ''}`} />
                  {runningTriage ? 'Analyzing...' : 'AI Triage'}
                </button>
              </div>
            </div>

            {/* Mobile Quick Status & Theme Strip (zero nav clipping — primary nav is the native bottom dock!) */}
            <div className="lg:hidden px-4 py-1.5 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[10px] font-mono">
              <div className="flex items-center gap-2 text-slate-400 truncate">
                <span className="inline-flex items-center gap-1 text-emerald-300 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {sseConnected ? 'Live' : 'Sync'}
                </span>
                <span>&middot;</span>
                <span>{system?.database_driver ?? 'pglite'}</span>
                <span>&middot;</span>
                <span className="text-violet-300">{system?.ai_triage.mode ?? 'local-ml'}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {(
                  [
                    { key: 'oceanic', label: 'Oceanic Cyan', dot: 'bg-sky-400' },
                    { key: 'emerald', label: 'Emerald Pulse', dot: 'bg-emerald-400' },
                    { key: 'royal', label: 'Royal Violet', dot: 'bg-violet-400' },
                    { key: 'daylight', label: 'Arctic Daylight', dot: 'bg-amber-300 ring-1 ring-slate-400/50' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    title={p.label}
                    onClick={() => selectTheme(p.key)}
                    className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                      colorTheme === p.key ? 'border-sky-400 scale-110' : 'border-white/15 opacity-70'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${p.dot}`} />
                  </button>
                ))}
              </div>
            </div>
          </header>

          {/* Main Scrollable Canvas */}
          <main className="max-w-7xl w-full mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-24 lg:pb-8 space-y-4 sm:space-y-5 flex-1">
            {apiError && (
              <div className="glass-panel rounded-2xl border-rose-400/40 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
                <strong>Control Plane Offline:</strong> {apiError}. Start the local stack with{' '}
                <code className="font-mono text-white">.\scripts\dev-local.ps1</code>.
              </div>
            )}

            {/* 5-Step Guided Interactive Demo Bar */}
            <GuidedDemoBar
              onStepBurst={async () => {
                setActiveTab('overview');
                await handleBurst(8);
              }}
              onStepOutage={async () => {
                setActiveTab('overview');
                await handleScenario('payment-outage');
              }}
              onStepDrift={async () => {
                await handleScenario('schema-drift');
              }}
              onStepTriage={async () => {
                await handleRunTriage();
              }}
              onStepRecoverReplay={async () => {
                await handleScenario('recover-all');
                await handleBatchReplayAll();
                setActiveTab('overview');
              }}
            />

            {/* Tab Views (keyed for silky-smooth entrance glide) */}
            <div key={activeTab}>
              {activeTab === 'overview' && (
                <OverviewPanel
                  metrics={metrics}
                  system={system}
                  chaosTargets={chaosTargets}
                  streamEvents={streamEvents}
                  onQuickChaosMode={handleQuickChaosMode}
                  onQuickSendToTarget={handleQuickSendToTarget}
                  onResetCircuit={handleResetCircuit}
                  onJumpToTab={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'chaos' && (
                <ChaosLabPanel
                  targets={chaosTargets}
                  onRefresh={scheduleRefresh}
                  onNotify={notify}
                />
              )}

              {activeTab === 'deliveries' && (
                <DeliveriesPanel
                  mode="explorer"
                  deliveries={deliveries}
                  endpoints={endpoints}
                  onRefresh={scheduleRefresh}
                  onNotify={notify}
                />
              )}

              {activeTab === 'dlq' && (
                <DeliveriesPanel
                  mode="dlq"
                  deliveries={deliveries}
                  endpoints={endpoints}
                  onRefresh={scheduleRefresh}
                  onNotify={notify}
                />
              )}

              {activeTab === 'triage' && (
                <AiTriagePanel
                  reports={triageReports}
                  onRunTriage={handleRunTriage}
                  running={runningTriage}
                  onRefresh={scheduleRefresh}
                  onNotify={notify}
                />
              )}

              {activeTab === 'endpoints' && (
                <EndpointsPanel
                  endpoints={endpoints}
                  onRefresh={scheduleRefresh}
                  onNotify={notify}
                />
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Native-App Fixed Mobile Bottom Navigation Dock (6 unclipped thumb-friendly tabs) */}
      <nav
        data-mobile-dock="true"
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/[0.09] bg-[#070a13]/92 backdrop-blur-2xl px-1.5 pt-1.5 safe-bottom"
      >
        <div className="grid grid-cols-6 gap-1 max-w-lg mx-auto">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[10px] font-medium transition-all ${
                  active
                    ? 'bg-cyan-500/15 text-white border border-cyan-400/35'
                    : 'text-slate-400 border border-transparent'
                }`}
              >
                <span className={active ? 'text-cyan-300' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <span className="mt-0.5 truncate max-w-full">{item.shortLabel}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`absolute top-0.5 right-1.5 min-w-[14px] h-[14px] px-1 rounded-full font-mono text-[9px] leading-[14px] text-center ${
                      item.badgeTone === 'amber'
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'bg-rose-500 text-white font-bold'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Floating Bottom-Right Glass Toast (Zero Layout Shift & clears mobile dock!) */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 sm:max-w-md glass-panel glow-cyan rounded-2xl px-4 py-3 text-xs text-cyan-50 flex items-center gap-3 animate-slide-in">
          <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0 animate-pulse" />
          <span className="leading-snug">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Keyboard Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(tab) => setActiveTab(tab)}
        onScenario={(sc) => void handleScenario(sc)}
        onSendTestEvent={() => void handleQuickEvent()}
        onBurst={() => void handleBurst(15)}
        onRunTriage={() => void handleRunTriage()}
        onBatchReplay={() => void handleBatchReplayAll()}
      />
    </div>
  );
}
