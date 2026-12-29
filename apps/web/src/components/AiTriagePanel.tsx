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

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl bg-gradient-to-r from-violet-950/60 via-zinc-900/90 to-cyan-950/50 border border-violet-500/30 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Brain className="w-5 h-5 text-violet-400" />
            <h2 className="text-base font-semibold text-white">
              Python FastAPI AI Incident Triage & Schema-Drift Studio
            </h2>
          </div>
          <p className="text-xs text-zinc-300 max-w-2xl">
            Runs L2-normalized <strong>TF-IDF Cosine Failure Clustering</strong>, recursive{' '}
            <strong>JSON Schema-Drift Diffing</strong> against healthy baselines,{' '}
            <strong>Z-Score Latency Anomaly Detection</strong>, and hybrid Local ML / Gemini / OpenAI synthesis.
          </p>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void onRunTriage()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-zinc-950 font-semibold text-xs transition disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          {running ? 'Analyzing Failures...' : 'Run AI Root-Cause Analysis'}
        </button>
      </div>

      {!report ? (
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-10 text-center space-y-3">
          <Brain className="w-8 h-8 text-violet-400 mx-auto" />
          <h3 className="text-sm font-semibold text-white">No Triage Reports Yet</h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Click <strong>Run AI Root-Cause Analysis</strong> above to analyze current Dead-Letter Queue & retrying failures (seeded schema-drift and 503 incidents are already ready to inspect!).
          </p>
        </div>
      ) : (
        <>
          {/* Report Selector Pills */}
          {reports.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="text-xs text-zinc-500 shrink-0">History:</span>
              {reports.slice(0, 6).map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedIdx(i)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition ${
                    (selectedIdx === i || (selectedIdx >= reports.length && i === 0))
                      ? 'bg-violet-500/20 border-violet-500/50 text-violet-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {r.created_at.slice(11, 19)} · {r.analyzed_failures} fails ({r.mode})
                </button>
              ))}
            </div>
          )}

          {/* Executive Summary Card */}
          <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/40 font-mono text-[11px] text-violet-300">
                  {report.mode}
                </span>
                <span className="font-mono text-xs text-zinc-400">{report.model}</span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-zinc-400">
                  Analyzed: <strong className="text-white">{report.analyzed_failures}</strong>
                </span>
                <span className="text-emerald-400">
                  Confidence: <strong>{Math.round(report.confidence * 100)}%</strong>
                </span>
              </div>
            </div>
            <p className="text-sm text-zinc-100 leading-relaxed">{report.summary}</p>
          </div>

          {/* Schema Drift Findings */}
          <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">
                  Automatic JSON Schema-Drift Detection ({report.schema_drifts.length})
                </h3>
              </div>
              <span className="text-xs text-zinc-400">
                Failing payloads compared against healthy baseline contracts
              </span>
            </div>

            {report.schema_drifts.length === 0 ? (
              <div className="p-5 text-xs text-zinc-500">
                No breaking payload schema regressions detected relative to healthy baselines.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950/70 text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2.5 px-5 font-medium">Event Type</th>
                      <th className="py-2.5 px-4 font-medium">Field Path</th>
                      <th className="py-2.5 px-4 font-medium">Drift Type</th>
                      <th className="py-2.5 px-4 font-medium">Baseline &rarr; Failing</th>
                      <th className="py-2.5 px-4 font-medium">Presence</th>
                      <th className="py-2.5 px-5 font-medium">Diagnosis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {report.schema_drifts.map((drift, i) => (
                      <tr key={`${drift.event_type}-${drift.field_path}-${i}`}>
                        <td className="py-3 px-5 font-mono text-cyan-300">
                          {drift.event_type}
                        </td>
                        <td className="py-3 px-4 font-mono text-white font-semibold">
                          {drift.field_path}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                              drift.severity === 'critical'
                                ? 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                                : 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                            }`}
                          >
                            {drift.drift_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <span className="text-emerald-400">
                            {drift.expected_type ?? 'absent'}
                          </span>{' '}
                          <span className="text-zinc-500">-&gt;</span>{' '}
                          <span className="text-rose-400">
                            {drift.observed_type ?? 'missing'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-zinc-400 tabular-nums">
                          {drift.baseline_presence_pct}% -&gt; {drift.failure_presence_pct}%
                        </td>
                        <td className="py-3 px-5 text-zinc-300 max-w-md">
                          {drift.explanation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Clusters + Recommended Actions */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">
                  TF-IDF Cosine Failure Clusters ({report.clusters.length})
                </h3>
              </div>

              {report.clusters.length === 0 ? (
                <p className="text-xs text-zinc-500">No failure clusters found.</p>
              ) : (
                <div className="space-y-3">
                  {report.clusters.map((cls) => (
                    <div
                      key={cls.cluster_id}
                      className="rounded-lg bg-zinc-950/90 border border-zinc-800 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-white">
                            {cls.label}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
                            <span>{cls.count} delivery(s)</span>
                            <span>· cosine: {cls.avg_similarity.toFixed(2)}</span>
                            <span>· {cls.event_types.join(', ')}</span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-zinc-800 font-mono text-[10px] text-cyan-300">
                          {cls.category}
                        </span>
                      </div>

                      {cls.top_terms.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {cls.top_terms.map((term) => (
                            <span
                              key={term}
                              className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-[10px] text-zinc-400"
                            >
                              {term}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-[11px] font-mono text-rose-300/90 bg-rose-950/20 border border-rose-500/20 rounded p-2 break-all">
                        {cls.sample_error}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recommended Safe Replay Plan + Latency Anomalies */}
            <div className="space-y-6">
              <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Recommended Remediation & Replay Plan
                  </h3>
                </div>

                {report.recommended_actions.length === 0 ? (
                  <p className="text-xs text-zinc-500">No remediation needed.</p>
                ) : (
                  <div className="space-y-3">
                    {report.recommended_actions.map((act, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg bg-zinc-950/90 border border-zinc-800 p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-semibold text-white">
                            {act.title}
                          </div>
                          {act.safe_to_auto_replay ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono shrink-0">
                              <CheckCircle2 className="w-3 h-3" /> Safe Replay
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-mono shrink-0">
                              <AlertOctagon className="w-3 h-3" /> Hold Replay
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400">{act.rationale}</p>
                        {act.delivery_ids.length > 0 && (
                          <button
                            type="button"
                            disabled={replayingCluster !== null}
                            onClick={() =>
                              void replayDeliveryIds(`act-${idx}`, act.delivery_ids)
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                              act.safe_to_auto_replay
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200'
                                : 'bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300'
                            }`}
                          >
                            <Play className="w-3 h-3" />
                            {act.safe_to_auto_replay
                              ? `Replay ${act.delivery_ids.length} Delivery(s)`
                              : `Force Replay ${act.delivery_ids.length} Anyway`}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Latency Anomalies */}
              <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-orange-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Statistical Latency Anomalies ({report.anomalies.length})
                  </h3>
                </div>
                {report.anomalies.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    No Z-score (&gt;= 2.0) latency spikes detected against healthy endpoint baselines.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {report.anomalies.map((an, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-orange-950/20 border border-orange-500/30 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-mono">
                          <span className="text-orange-300 font-semibold">
                            {an.endpoint_slug}
                          </span>
                          <span className="text-orange-200">
                            z = {an.z_score} ({an.observed_mean_ms}ms vs {an.baseline_mean_ms}ms)
                          </span>
                        </div>
                        <p className="text-zinc-300">{an.description}</p>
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
