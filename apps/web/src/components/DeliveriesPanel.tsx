'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { pulseApi } from '@/lib/api';
import type {
  DeliveryAttemptRecord,
  DeliveryRecord,
  DeliveryStatus,
  EndpointRecord,
  EventRecord,
} from '@/lib/types';

interface DeliveriesPanelProps {
  mode: 'explorer' | 'dlq';
  deliveries: DeliveryRecord[];
  endpoints: EndpointRecord[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const STATUS_STYLE: Record<DeliveryStatus, string> = {
  delivered: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  retrying: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  pending: 'text-sky-300 bg-sky-500/10 border-sky-500/30',
  delivering: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30',
  dead_letter: 'text-rose-300 bg-rose-500/10 border-rose-500/30',
};

export function DeliveriesPanel({
  mode,
  deliveries,
  endpoints,
  onRefresh,
  onNotify,
}: DeliveriesPanelProps) {
  const [statusFilter, setStatusFilter] = useState<string>(
    mode === 'dlq' ? 'dead_letter' : 'all',
  );
  const [endpointFilter, setEndpointFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    delivery: DeliveryRecord;
    event: EventRecord | null;
    attempts: DeliveryAttemptRecord[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [replaying, setReplaying] = useState(false);

  useEffect(() => {
    setStatusFilter(mode === 'dlq' ? 'dead_letter' : 'all');
  }, [mode]);

  const filtered = deliveries.filter((d) => {
    if (mode === 'dlq' && d.status !== 'dead_letter') return false;
    if (mode === 'explorer' && statusFilter !== 'all' && d.status !== statusFilter) {
      return false;
    }
    if (endpointFilter !== 'all' && d.endpoint_id !== endpointFilter) return false;
    return true;
  });

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoadingDetail(true);
    pulseApi
      .getDeliveryDetail(selectedId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch(() => {
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, deliveries]);

  const handleSingleReplay = async (id: string) => {
    setReplaying(true);
    try {
      await pulseApi.replayDelivery(id);
      onNotify(`Re-queued delivery ${id} for immediate dispatch`);
      onRefresh();
    } catch (err) {
      onNotify(`Replay failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setReplaying(false);
    }
  };

  const handleBatchReplay = async () => {
    setReplaying(true);
    try {
      const res = await pulseApi.replayBatch({
        endpoint_id: endpointFilter === 'all' ? undefined : endpointFilter,
        reset_circuit: true,
      });
      onNotify(
        `Batch replayed ${res.replayed_count} DLQ deliveries (${res.circuits_reset.length} circuit(s) reset)`,
      );
      onRefresh();
    } catch (err) {
      onNotify(`Batch replay failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setReplaying(false);
    }
  };

  const maxAttemptLatency = Math.max(
    ...(detail?.attempts.map((a) => a.latency_ms) ?? [100]),
    100,
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {mode === 'explorer' && (
            <div className="flex items-center gap-1 rounded-lg bg-zinc-950 p-1 border border-zinc-800">
              {(['all', 'delivered', 'retrying', 'dead_letter', 'pending'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                      statusFilter === st
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {st.replace('_', ' ')}
                  </button>
                ),
              )}
            </div>
          )}

          <select
            value={endpointFilter}
            onChange={(e) => setEndpointFilter(e.target.value)}
            className="rounded-lg bg-zinc-950 border border-zinc-700/80 px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-cyan-500"
          >
            <option value="all">All Endpoints</option>
            {endpoints.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.name}
              </option>
            ))}
          </select>

          <span className="text-xs text-zinc-500 font-mono tabular-nums">
            {filtered.length} deliveries
          </span>
        </div>

        {mode === 'dlq' && (
          <button
            type="button"
            disabled={replaying || filtered.length === 0}
            onClick={handleBatchReplay}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-xs font-medium text-cyan-200 transition disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Batch Replay {filtered.length} DLQ Item(s) & Reset Circuits
          </button>
        )}
      </div>

      {/* Split Explorer + Waterfall Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3 rounded-xl bg-zinc-900/75 border border-zinc-800/90 overflow-hidden">
          <div className="max-h-[34rem] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-950 text-zinc-400 border-b border-zinc-800">
                <tr>
                  <th className="py-3 px-4 font-medium">Event / Delivery</th>
                  <th className="py-3 px-3 font-medium">Endpoint</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 px-3 font-medium">Attempts</th>
                  <th className="py-3 px-3 font-medium">HTTP / ms</th>
                  <th className="py-3 px-4 font-medium text-right">Replay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-zinc-500">
                      {mode === 'dlq'
                        ? 'Dead-Letter Queue is empty — all events delivered cleanly!'
                        : 'No deliveries match the current filters.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((d) => (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedId(d.id)}
                      className={`cursor-pointer transition ${
                        selectedId === d.id
                          ? 'bg-cyan-500/10'
                          : 'hover:bg-zinc-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-zinc-100">{d.event_type}</div>
                        <div className="font-mono text-[10px] text-zinc-500">{d.id}</div>
                      </td>
                      <td className="py-2.5 px-3 text-zinc-300">
                        {d.endpoint_name ?? d.endpoint_id}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full border font-mono text-[10px] ${STATUS_STYLE[d.status]}`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-300">
                        {d.attempt_count}/{d.max_attempts}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-400">
                        {d.last_status_code ?? 'ERR'}{' '}
                        {d.last_latency_ms !== null ? `· ${d.last_latency_ms}ms` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={replaying}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSingleReplay(d.id);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] transition"
                        >
                          <RefreshCw className="w-3 h-3" /> Replay
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Attempt Waterfall & Payload Inspector */}
        <div className="xl:col-span-2 rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 max-h-[34rem] overflow-y-auto">
          {!selectedId ? (
            <div className="h-full min-h-[18rem] flex flex-col items-center justify-center text-center text-xs text-zinc-500">
              <Clock className="w-6 h-6 text-zinc-600 mb-2" />
              <p>Select any delivery on the left to inspect its attempt waterfall,</p>
              <p>HMAC signature verification, backoff schedule, and JSON payload.</p>
            </div>
          ) : loadingDetail && !detail ? (
            <div className="text-xs text-zinc-400 animate-pulse">
              Loading attempt trace...
            </div>
          ) : detail ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white font-mono">
                    {detail.delivery.event_type}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {detail.delivery.endpoint_name} ·{' '}
                    <span className="font-mono text-zinc-500">{detail.delivery.id}</span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={replaying}
                  onClick={() => handleSingleReplay(detail.delivery.id)}
                  className="px-2.5 py-1 rounded-md bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs hover:bg-cyan-500/30 transition"
                >
                  Replay Now
                </button>
              </div>

              {/* Attempt Waterfall */}
              <div>
                <h4 className="text-xs font-semibold text-zinc-300 mb-2">
                  Delivery Attempt Waterfall ({detail.attempts.length})
                </h4>
                <div className="space-y-2">
                  {detail.attempts.map((att) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((att.latency_ms / maxAttemptLatency) * 100),
                    );
                    return (
                      <div
                        key={att.id}
                        className="rounded-lg bg-zinc-950/90 border border-zinc-800/80 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            {att.success ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-rose-400" />
                            )}
                            <span className="font-mono text-zinc-200">
                              Attempt #{att.attempt_number}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-400">
                              HTTP {att.status_code ?? 'TIMEOUT'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {att.signature_valid && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 text-[10px] font-mono">
                                <ShieldCheck className="w-3 h-3" /> HMAC OK
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                              {att.latency_ms}ms
                            </span>
                          </div>
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              att.success ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>

                        {att.backoff_ms && (
                          <div className="text-[10px] font-mono text-amber-300">
                            Full-jitter backoff scheduled: +{att.backoff_ms}ms
                          </div>
                        )}
                        {att.error_message && (
                          <div className="text-[11px] font-mono text-rose-300/90 break-all">
                            {att.error_message.slice(0, 220)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Event Payload JSON */}
              {detail.event && (
                <div>
                  <h4 className="text-xs font-semibold text-zinc-300 mb-1.5">
                    Event Payload ({detail.event.source})
                  </h4>
                  <pre className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 text-[11px] font-mono text-zinc-300 overflow-x-auto">
                    {JSON.stringify(detail.event.payload, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
