'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  RotateCcw,
  Search,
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
import { JsonHighlight } from './JsonHighlight';

interface DeliveriesPanelProps {
  mode: 'explorer' | 'dlq';
  deliveries: DeliveryRecord[];
  endpoints: EndpointRecord[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const STATUS_STYLE: Record<DeliveryStatus, string> = {
  delivered: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35',
  retrying: 'text-amber-200 bg-amber-500/15 border-amber-400/35',
  pending: 'text-sky-200 bg-sky-500/15 border-sky-400/35',
  delivering: 'text-cyan-200 bg-cyan-500/15 border-cyan-400/35',
  dead_letter: 'text-rose-200 bg-rose-500/15 border-rose-400/40',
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
  const [searchQuery, setSearchQuery] = useState('');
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
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${d.event_type} ${d.id} ${d.endpoint_name ?? ''} ${d.last_error ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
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
      onNotify(`Re-queued delivery ${id} for immediate signed dispatch`);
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
    <div className="space-y-4 animate-slide-in">
      {/* Glass Filter Bar */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {mode === 'explorer' && (
            <div className="flex items-center gap-1 rounded-xl bg-black/35 p-1 border border-white/[0.08]">
              {(['all', 'delivered', 'retrying', 'dead_letter', 'pending'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all duration-150 ${
                      statusFilter === st
                        ? 'bg-cyan-500/20 text-white border border-cyan-400/35'
                        : 'text-slate-400 hover:text-white border border-transparent'
                    }`}
                  >
                    {st.replace('_', ' ')}
                  </button>
                ),
              )}
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter event, ID, error..."
              className="rounded-xl bg-[#070a13] border border-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 w-48 sm:w-56"
            />
          </div>

          <select
            value={endpointFilter}
            onChange={(e) => setEndpointFilter(e.target.value)}
            className="rounded-xl bg-[#070a13] border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="all">All Endpoints</option>
            {endpoints.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.name}
              </option>
            ))}
          </select>

          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {filtered.length} shown
          </span>
        </div>

        {mode === 'dlq' && (
          <button
            type="button"
            disabled={replaying || filtered.length === 0}
            onClick={handleBatchReplay}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-400 hover:from-cyan-400 hover:to-sky-300 text-slate-950 text-xs font-semibold transition-all disabled:opacity-40 shadow-lg shadow-cyan-500/20"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Batch Replay {filtered.length} DLQ Item(s) &amp; Reset Circuits
          </button>
        )}
      </div>

      {/* Split Master-Detail Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3 glass-panel rounded-2xl overflow-hidden">
          {/* Mobile Tappable Delivery Cards */}
          <div className="md:hidden max-h-[28rem] overflow-y-auto p-3 space-y-2.5">
            {filtered.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                {mode === 'dlq'
                  ? 'Dead-Letter Queue is completely empty!'
                  : 'No deliveries match the active filters.'}
              </div>
            ) : (
              filtered.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  className={`rounded-xl p-3.5 border cursor-pointer transition-colors space-y-2 ${
                    selectedId === d.id
                      ? 'bg-cyan-500/15 border-cyan-400/50'
                      : 'bg-[#070a13] border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-white truncate">
                        {d.event_type}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {d.endpoint_name ?? d.endpoint_id}
                      </div>
                    </div>
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full border font-mono text-[10px] shrink-0 ${STATUS_STYLE[d.status]}`}
                    >
                      {d.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-white/[0.06]">
                    <span className="text-slate-400">
                      Try {d.attempt_count}/{d.max_attempts} &middot;{' '}
                      <span
                        className={
                          d.last_status_code && d.last_status_code < 300
                            ? 'text-emerald-300'
                            : 'text-rose-300'
                        }
                      >
                        {d.last_status_code ?? 'ERR'}
                      </span>
                      {d.last_latency_ms !== null ? ` · ${d.last_latency_ms}ms` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={replaying}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleSingleReplay(d.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-slate-200 text-[11px]"
                    >
                      <RefreshCw className="w-3 h-3" /> Replay
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Delivery Table */}
          <div className="hidden md:block max-h-[37rem] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#0b0f1b]/95 backdrop-blur-md text-slate-400 border-b border-white/[0.07]">
                <tr>
                  <th className="py-3 px-4 font-medium">Event / Delivery ID</th>
                  <th className="py-3 px-3 font-medium">Target</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 px-3 font-medium">Attempts</th>
                  <th className="py-3 px-3 font-medium">HTTP / ms</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-16 text-center text-slate-500">
                      {mode === 'dlq'
                        ? 'Dead-Letter Queue is completely empty!'
                        : 'No deliveries match the active filters.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((d) => (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedId(d.id)}
                      className={`cursor-pointer transition-colors duration-150 ${
                        selectedId === d.id
                          ? 'bg-cyan-500/15'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-white font-medium">{d.event_type}</div>
                        <div className="font-mono text-[10px] text-slate-500">{d.id}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {d.endpoint_name ?? d.endpoint_id}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full border font-mono text-[10px] ${STATUS_STYLE[d.status]}`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                        {d.attempt_count}/{d.max_attempts}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-400">
                        <span
                          className={
                            d.last_status_code && d.last_status_code < 300
                              ? 'text-emerald-300'
                              : 'text-rose-300'
                          }
                        >
                          {d.last_status_code ?? 'ERR'}
                        </span>
                        {d.last_latency_ms !== null ? ` · ${d.last_latency_ms}ms` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={replaying}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSingleReplay(d.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 text-[11px] transition-colors"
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

        {/* Attempt Gantt Waterfall & Syntax-Highlighted Payload */}
        <div className="xl:col-span-2 glass-panel rounded-2xl p-5 max-h-[37rem] overflow-y-auto">
          {!selectedId ? (
            <div className="h-full min-h-[20rem] flex flex-col items-center justify-center text-center text-xs text-slate-500 gap-2">
              <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mb-1">
                <Clock className="w-5 h-5 text-cyan-400" />
              </div>
              <p className="text-slate-300 font-medium">Delivery Trace Waterfall</p>
              <p className="max-w-xs">
                Click any delivery row to inspect attempt latency bars, HMAC verification shields, jitter backoff gaps, and syntax-highlighted JSON.
              </p>
            </div>
          ) : loadingDetail && !detail ? (
            <div className="text-xs text-slate-400 animate-pulse">
              Loading attempt trace...
            </div>
          ) : detail ? (
            <div className="space-y-4 animate-slide-in">
              <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-white font-mono">
                    {detail.delivery.event_type}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {detail.delivery.endpoint_name} &middot;{' '}
                    <span className="font-mono text-slate-500">{detail.delivery.id}</span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={replaying}
                  onClick={() => handleSingleReplay(detail.delivery.id)}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-medium hover:bg-cyan-500/30 transition-colors"
                >
                  Replay Now
                </button>
              </div>

              {/* Attempt Waterfall */}
              <div>
                <h4 className="text-xs font-semibold text-slate-300 mb-2.5">
                  Attempt Timeline ({detail.attempts.length})
                </h4>
                <div className="space-y-2.5">
                  {detail.attempts.map((att) => {
                    const widthPct = Math.max(
                      10,
                      Math.round((att.latency_ms / maxAttemptLatency) * 100),
                    );
                    return (
                      <div key={att.id} className="space-y-1.5">
                        <div className="rounded-xl bg-[#070a13] border border-white/[0.08] p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              {att.success ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400" />
                              )}
                              <span className="font-mono font-semibold text-white">
                                #{att.attempt_number}
                              </span>
                              <span className="font-mono text-[11px] text-slate-400">
                                HTTP {att.status_code ?? 'TIMEOUT'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {att.signature_valid && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-mono">
                                  <ShieldCheck className="w-3 h-3" /> HMAC OK
                                </span>
                              )}
                              <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                                {att.latency_ms}ms
                              </span>
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                att.success
                                  ? 'bg-gradient-to-r from-emerald-500 to-teal-300'
                                  : 'bg-gradient-to-r from-rose-600 to-rose-400'
                              }`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>

                          {att.error_message && (
                            <div className="text-[11px] font-mono text-rose-300/90 bg-rose-950/25 border border-rose-500/20 rounded-lg px-2.5 py-1.5 break-all">
                              {att.error_message.slice(0, 220)}
                            </div>
                          )}
                        </div>

                        {att.backoff_ms && (
                          <div className="pl-4 flex items-center gap-2 text-[10px] font-mono text-amber-300/90">
                            <span className="w-px h-3 bg-amber-400/40" />
                            <span>Full-jitter backoff wait: +{att.backoff_ms}ms</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Syntax-Highlighted JSON Payload */}
              {detail.event && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <h4 className="text-xs font-semibold text-slate-300">
                      Event Payload
                    </h4>
                    <span className="font-mono text-[10px] text-slate-500">
                      source: {detail.event.source}
                    </span>
                  </div>
                  <JsonHighlight data={detail.event.payload} maxHeightClass="max-h-56" />
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
