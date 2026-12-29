'use client';

import { useState } from 'react';
import {
  AlertOctagon,
  Brain,
  CheckCircle2,
  GitCompare,
  Layers,
  Play,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { pulseApi } from '@/lib/api';
import type { TriageReportRecord } from '@/lib/types';

interface AiTriagePanelProps {
  reports: TriageReportRecord[];
  onRunTriage: () => Promise<void>;
  running: boolean;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function AiTriagePanel({
  reports,
  onRunTriage,
  running,
  onRefresh,
  onNotify,
}: AiTriagePanelProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [replayingCluster, setReplayingCluster] = useState<string | null>(null);

  const report = reports[selectedIdx] ?? reports[0] ?? null;

  const replayDeliveryIds = async (key: string, deliveryIds: string[]) => {
    setReplayingCluster(key);
    try {
      const res = await pulseApi.replayBatch({
        delivery_ids: deliveryIds,
        reset_circuit: true,
      });
      onNotify(`Replayed ${res.replayed_count} deliveries from AI Triage plan`);
      onRefresh();
    } catch (err) {
      onNotify(`Replay failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setReplayingCluster(null);
    }
  };

  const confidencePct = report ? Math.round(report.confidence * 100) : 0;
  const ringR = 28;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC - (confidencePct / 100) * ringC;

  return (
    <div className="space-y-6 animate-slide-in">
      {/* Neural Studio Header */}
      <div className="glass-panel glow-violet rounded-2xl p-6 bg-gradient-to-r from-violet-600/[0.14] via-indigo-500/[0.08] to-cyan-500/[0.08] flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/40 flex items-center justify-center">
              <Brain className="w-5 h-5 text-violet-300" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                Python FastAPI AI Root-Cause &amp; Schema-Drift Studio
              </h2>
              <p className="text-xs text-slate-300 max-w-2xl">
                L2-normalized <strong className="text-white">TF-IDF Cosine Clustering</strong> &middot; Recursive{' '}
                <strong className="text-white">JSON Contract Diffing</strong> &middot;{' '}
                <strong className="text-white">Z-Score Latency Anomalies</strong> &middot; Hybrid Local ML / Gemini / OpenAI
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void onRunTriage()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 text-white font-semibold text-xs transition-all duration-200 shadow-lg shadow-violet-600/30 disabled:opacity-50"
        >
          <Sparkles className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
          {running ? 'Running ML Pipeline...' : 'Run AI Root-Cause Analysis'}
        </button>
      </div>

      {!report ? (
        <div className="glass-panel rounded-2xl p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center mx-auto">
            <Brain className="w-7 h-7 text-violet-300" />
          </div>
          <h3 className="text-base font-semibold text-white">Ready to Diagnose Incidents</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
            Click <strong className="text-white">Run AI Root-Cause Analysis</strong> above to analyze active DLQ failures against healthy baselines — seeded schema-drift and 503 outage samples are ready immediately.
          </p>
        </div>
      ) : (
        <>
          {reports.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="text-xs text-slate-500 shrink-0 font-mono">Snapshots:</span>
              {reports.slice(0, 6).map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedIdx(i)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-mono shrink-0 transition-all ${
                    selectedIdx === i || (selectedIdx >= reports.length && i === 0)
                      ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white'
                  }`}
                >
                  {r.created_at.slice(11, 19)} &middot; {r.analyzed_failures} fails ({r.mode})
                </button>
              ))}
            </div>
          )}

          {/* Executive Summary + Neural Confidence Gauge */}
          <div className="glass-panel rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="space-y-3 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 font-mono text-[11px] text-violet-200">
                  {report.mode}
                </span>
                <span className="font-mono text-xs text-slate-400">{report.model}</span>
                <span className="px-2 py-0.5 rounded-md bg-white/[0.05] font-mono text-[11px] text-slate-300">
                  {report.analyzed_failures} failures
                </span>
                <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 font-mono text-[11px] text-cyan-300">
                  {report.clusters.length} clusters
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/10 font-mono text-[11px] text-amber-300">
                  {report.schema_drifts.length} schema drifts
                </span>
              </div>
              <p className="text-sm text-slate-100 leading-relaxed">{report.summary}</p>
            </div>

            {/* Radial Confidence Ring */}
            <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-black/30 border border-white/[0.08] shrink-0">
              <div className="relative w-16 h-16 flex items-center justify-center">
                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 68 68">
                  <circle
                    cx="34"
                    cy="34"
                    r={ringR}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="34"
                    cy="34"
                    r={ringR}
                    fill="none"
                    stroke="#a78bfa"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringC}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <span className="absolute text-xs font-bold font-mono text-white tabular-nums">
                  {confidencePct}%
                </span>
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-violet-300">
                  Confidence
                </div>
                <div className="text-xs text-slate-400">Evidence-backed</div>
              </div>
            </div>
          </div>

          {/* Git-Diff Style Schema Drift Cards */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">
                  Automatic JSON Schema-Drift Diffs ({report.schema_drifts.length})
                </h3>
              </div>
              <span className="text-xs text-slate-400">
                Recursive contract comparison against recent healthy deliveries
              </span>
            </div>

            {report.schema_drifts.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                No breaking payload schema regressions detected relative to healthy baselines.
              </div>
            ) : (
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                {report.schema_drifts.map((drift, i) => (
                  <div
                    key={`${drift.event_type}-${drift.field_path}-${i}`}
                    className="rounded-xl bg-[#070a13] border border-white/[0.08] p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <span className="text-cyan-300">{drift.event_type}</span>
                        <span className="text-slate-600">/</span>
                        <span className="text-white font-bold">{drift.field_path}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                          drift.severity === 'critical'
                            ? 'text-rose-200 bg-rose-500/15 border-rose-400/40'
                            : 'text-amber-200 bg-amber-500/15 border-amber-400/40'
                        }`}
                      >
                        {drift.drift_type}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="rounded-lg bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-1.5 text-emerald-300">
                        <span className="text-[10px] text-emerald-400/70 block">v1 BASELINE</span>
                        - {drift.expected_type ?? 'absent'} ({drift.baseline_presence_pct}%)
                      </div>
                      <div className="rounded-lg bg-rose-500/10 border border-rose-400/25 px-2.5 py-1.5 text-rose-300">
                        <span className="text-[10px] text-rose-400/70 block">v2 FAILING</span>
                        + {drift.observed_type ?? 'missing'} ({drift.failure_presence_pct}%)
                      </div>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed">{drift.explanation}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Clusters + Recommended Remediation & Z-Score Anomalies */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="glass-panel rounded-2xl p-5 space-y-3.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">
                  TF-IDF Cosine Failure Clusters ({report.clusters.length})
                </h3>
              </div>

              {report.clusters.length === 0 ? (
                <p className="text-xs text-slate-500">No failure clusters found.</p>
              ) : (
                <div className="space-y-3">
                  {report.clusters.map((cls) => (
                    <div
                      key={cls.cluster_id}
                      className="rounded-xl bg-[#070a13] border border-white/[0.08] p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-white">{cls.label}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                            <span>{cls.count} delivery(s)</span>
                            <span>&middot; {cls.event_types.join(', ')}</span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-400/30 font-mono text-[10px] text-cyan-200">
                          {cls.category}
                        </span>
                      </div>

                      {/* Cosine Cohesion Meter */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                          <span>TF-IDF Cosine Cohesion</span>
                          <span className="text-violet-300">
                            {Math.round(cls.avg_similarity * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400"
                            style={{ width: `${Math.round(cls.avg_similarity * 100)}%` }}
                          />
                        </div>
                      </div>

                      {cls.top_terms.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {cls.top_terms.map((term) => (
                            <span
                              key={term}
                              className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] font-mono text-[10px] text-slate-300"
                            >
                              {term}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-[11px] font-mono text-rose-300/90 bg-rose-950/25 border border-rose-500/25 rounded-lg p-2.5 break-all">
                        {cls.sample_error}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-6">
              {/* Remediation Plan */}
              <div className="glass-panel rounded-2xl p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Safe Replay &amp; Remediation Plan
                  </h3>
                </div>

                {report.recommended_actions.length === 0 ? (
                  <p className="text-xs text-slate-500">No remediation required.</p>
                ) : (
                  <div className="space-y-3">
                    {report.recommended_actions.map((act, idx) => (
                      <div
                        key={idx}
                        className={`rounded-xl bg-[#070a13] border p-4 space-y-2.5 ${
                          act.safe_to_auto_replay
                            ? 'border-emerald-400/30'
                            : 'border-amber-400/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-semibold text-white">{act.title}</div>
                          {act.safe_to_auto_replay ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[10px] font-mono shrink-0">
                              <CheckCircle2 className="w-3 h-3" /> Safe Replay
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-mono shrink-0">
                              <AlertOctagon className="w-3 h-3" /> Hold Contract
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">{act.rationale}</p>
                        {act.delivery_ids.length > 0 && (
                          <button
                            type="button"
                            disabled={replayingCluster !== null}
                            onClick={() =>
                              void replayDeliveryIds(`act-${idx}`, act.delivery_ids)
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                              act.safe_to_auto_replay
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200'
                                : 'bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-slate-300'
                            }`}
                          >
                            <Play className="w-3 h-3" />
                            {act.safe_to_auto_replay
                              ? `Execute Safe Replay (${act.delivery_ids.length})`
                              : `Force Replay ${act.delivery_ids.length} Anyway`}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Latency Anomalies */}
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-orange-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Z-Score Latency Anomalies ({report.anomalies.length})
                  </h3>
                </div>
                {report.anomalies.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No statistical latency spikes (z &ge; 2.0) detected against healthy baselines.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {report.anomalies.map((an, i) => (
                      <div
                        key={i}
                        className="rounded-xl bg-orange-950/25 border border-orange-400/35 p-3.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between font-mono">
                          <span className="text-orange-200 font-semibold">
                            {an.endpoint_slug}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-orange-500/20 text-orange-200">
                            z = {an.z_score}
                          </span>
                        </div>
                        <p className="text-slate-300 leading-relaxed">{an.description}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
