'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Brain,
  Cpu,
  Database,
  Flame,
  Inbox,
  ListChecks,
  Radio,
  Send,
  Webhook,
} from 'lucide-react';
import { getStreamUrl, pulseApi } from '@/lib/api';
import type {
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

type TabKey = 'overview' | 'chaos' | 'deliveries' | 'dlq' | 'triage' | 'endpoints';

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
    }, 350);
  }, [refreshAll]);

  useEffect(() => {
    void refreshAll();
    const poll = setInterval(() => void refreshAll(), 6000);
    return () => clearInterval(poll);
  }, [refreshAll]);

  useEffect(() => {
    const es = new EventSource(getStreamUrl());
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('pulse', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as StreamPulse;
        setStreamEvents((prev) => [parsed, ...prev].slice(0, 40));
        scheduleRefresh();
      } catch {
        // Ignore malformed SSE payload
      }
    });
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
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
        `Ingested ${res.event.id} -> ${res.deliveries_scheduled} signed webhook delivery(s) queued`,
      );
      scheduleRefresh();
    } catch (err) {
      notify(`Failed to send test event: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRunTriage = async () => {
    setRunningTriage(true);
    try {
      const res = await pulseApi.runTriage();
      notify(
        `AI Triage complete (${res.report.mode}): ${res.report.clusters.length} cluster(s), ${res.report.schema_drifts.length} schema drift(s)`,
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
      notify('Circuit breaker manually reset to CLOSED');
      await refreshAll();
    } catch (err) {
      notify(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const tabs: Array<{
    key: TabKey;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { key: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { key: 'chaos', label: 'Chaos Lab', icon: <Flame className="w-4 h-4" /> },
    { key: 'deliveries', label: 'Deliveries', icon: <ListChecks className="w-4 h-4" /> },
    {
      key: 'dlq',
      label: 'Dead-Letter Queue',
      icon: <Inbox className="w-4 h-4" />,
      badge: metrics?.dead_letter_count,
    },
    { key: 'triage', label: 'AI Triage Studio', icon: <Brain className="w-4 h-4" /> },
    { key: 'endpoints', label: 'Endpoints & HMAC', icon: <Webhook className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#090b10] text-zinc-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-[#0b0e16]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Radio className="w-5 h-5 text-zinc-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">
                  PulseGrid
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                    sseConnected
                      ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                    }`}
                  />
                  {sseConnected ? 'SSE Live' : 'Connecting'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block">
                Fault-Tolerant Webhook Engine · Chaos Simulator · AI Root-Cause Triage
              </p>
            </div>
          </div>

          {/* Runtime Stack Pills + Quick CTAs */}
          <div className="flex items-center gap-2.5">
            {system && (
              <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300">
                  <Database className="w-3 h-3 text-cyan-400" />
                  {system.database_driver}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300">
                  <Cpu className="w-3 h-3 text-amber-400" />
                  {system.broker_driver}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border ${
                    system.ai_triage.reachable
                      ? 'bg-violet-500/10 border-violet-500/30 text-violet-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                  }`}
                >
                  <Brain className="w-3 h-3" />
                  {system.ai_triage.reachable
                    ? `AI: ${system.ai_triage.mode ?? 'ready'}`
                    : 'AI: offline'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleQuickEvent()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-white transition"
            >
              <Send className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Send Test Event</span>
            </button>

            <button
              type="button"
              disabled={runningTriage}
              onClick={() => void handleRunTriage()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-zinc-950 text-xs font-semibold transition disabled:opacity-50"
            >
              <Brain className="w-3.5 h-3.5" />
              {runningTriage ? 'Analyzing...' : 'AI Triage'}
            </button>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto border-t border-zinc-800/70">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition whitespace-nowrap ${
                activeTab === t.key
                  ? 'border-cyan-400 text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.icon}
              {t.label}
              {t.badge !== undefined && t.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[10px] tabular-nums">
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        {apiError && (
          <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
            <strong>Control Plane Disconnected:</strong> {apiError}. Start the API with{' '}
            <code className="font-mono text-white">npm run dev:api</code>.
          </div>
        )}

        {toast && (
          <div className="rounded-xl bg-cyan-950/50 border border-cyan-500/40 px-4 py-2.5 text-xs text-cyan-100 flex items-center justify-between">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-cyan-400 hover:text-white text-[11px] ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewPanel
            metrics={metrics}
            streamEvents={streamEvents}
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
      </main>
    </div>
  );
}
