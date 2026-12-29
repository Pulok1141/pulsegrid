'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { pulseApi } from '@/lib/api';
import type { EndpointRecord } from '@/lib/types';

interface EndpointsPanelProps {
  endpoints: EndpointRecord[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function EndpointsPanel({
  endpoints,
  onRefresh,
  onNotify,
}: EndpointsPanelProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://127.0.0.1:4000/sandbox/targets/custom-hook');
  const [eventsCsv, setEventsCsv] = useState('payment.succeeded, order.created');
  const [rateLimit, setRateLimit] = useState(120);
  const [creating, setCreating] = useState(false);

  // Interactive HMAC Playground state
  const [hmacSecret, setHmacSecret] = useState(endpoints[0]?.secret ?? 'whsec_demo_secret');
  const [hmacPayload, setHmacPayload] = useState(
    '{"id":"evt_demo","type":"payment.succeeded","data":{"amount":99.5,"currency":"USD"}}',
  );
  const [hmacHeader, setHmacHeader] = useState('');
  const [hmacResult, setHmacResult] = useState<{
    valid?: boolean;
    reason?: string;
  } | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setCreating(true);
    try {
      const subscribed = eventsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await pulseApi.createEndpoint({
        name: name.trim(),
        url: url.trim(),
        subscribed_events: subscribed.length > 0 ? subscribed : ['*'],
        rate_limit_per_min: rateLimit,
      });
      setName('');
      onNotify(`Created endpoint "${name.trim()}"`);
      onRefresh();
    } catch (err) {
      onNotify(`Create failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const handleSign = async () => {
    const res = await pulseApi.verifyHmac({
      action: 'sign',
      secret: hmacSecret,
      payload: hmacPayload,
    });
    if (res.header) {
      setHmacHeader(res.header);
      setHmacResult({ valid: true, reason: 'Computed valid HMAC-SHA256 signature header' });
    }
  };

  const handleVerify = async () => {
    const res = await pulseApi.verifyHmac({
      action: 'verify',
      secret: hmacSecret,
      payload: hmacPayload,
      signature: hmacHeader,
    });
    setHmacResult({ valid: res.valid, reason: res.reason ?? 'Signature cryptographically valid!' });
  };

  return (
    <div className="space-y-6">
      {/* Registered Endpoints */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {endpoints.map((ep) => (
          <div
            key={ep.id}
            className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">{ep.name}</h3>
                <p className="font-mono text-[11px] text-zinc-400 break-all">{ep.url}</p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                  ep.circuit_state === 'CLOSED'
                    ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                    : 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                }`}
              >
                {ep.circuit_state}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ep.subscribed_events.map((ev) => (
                <span
                  key={ev}
                  className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 font-mono text-[10px] text-cyan-300"
                >
                  {ev}
                </span>
              ))}
              <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 font-mono text-[10px] text-zinc-400">
                limit: {ep.rate_limit_per_min}/min
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs">
              <div className="font-mono text-[11px] text-zinc-400 truncate">
                Secret: <span className="text-zinc-200">{ep.secret}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setHmacSecret(ep.secret);
                    void navigator.clipboard?.writeText(ep.secret);
                    onNotify(`Copied & loaded secret for ${ep.name} into HMAC Tester`);
                  }}
                  className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
                  title="Copy & load into HMAC tester"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await pulseApi.rotateSecret(ep.id);
                    onNotify(`Rotated signing secret for ${ep.name}`);
                    onRefresh();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200"
                >
                  <RefreshCw className="w-3 h-3" /> Rotate
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Endpoint + HMAC Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreate}
          className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">Register New Endpoint</h3>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Endpoint Name</label>
            <input
              type="text"
              required
              placeholder="e.g., Fraud Detection Webhook"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Target URL</label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Subscribed Events (comma-separated)
              </label>
              <input
                type="text"
                value={eventsCsv}
                onChange={(e) => setEventsCsv(e.target.value)}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Rate Limit (req/min)
              </label>
              <input
                type="number"
                min={5}
                max={10000}
                value={rateLimit}
                onChange={(e) => setRateLimit(Number(e.target.value))}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-semibold text-xs transition disabled:opacity-50"
          >
            {creating ? 'Registering...' : 'Create Webhook Endpoint'}
          </button>
        </form>

        {/* HMAC-SHA256 Playground */}
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              HMAC-SHA256 Signature & Replay Verifier
            </h3>
          </div>
          <p className="text-xs text-zinc-400">
            Demonstrates Stripe-style <code className="text-cyan-300">t=&lt;ts&gt;,v1=&lt;hmac&gt;</code> constant-time verification. Tamper with 1 character in the payload and click Verify!
          </p>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Signing Secret</label>
            <input
              type="text"
              value={hmacSecret}
              onChange={(e) => setHmacSecret(e.target.value)}
              className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-1.5 font-mono text-xs text-zinc-200"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Raw JSON Body</label>
            <textarea
              rows={2}
              value={hmacPayload}
              onChange={(e) => setHmacPayload(e.target.value)}
              className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-1.5 font-mono text-xs text-zinc-200"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">
              X-PulseGrid-Signature Header
            </label>
            <input
              type="text"
              value={hmacHeader}
              onChange={(e) => setHmacHeader(e.target.value)}
              placeholder="Click Generate Signature first..."
              className="w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-1.5 font-mono text-xs text-cyan-200"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSign()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-white"
            >
              <KeyRound className="w-3.5 h-3.5" /> Generate Signature
            </button>
            <button
              type="button"
              onClick={() => void handleVerify()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs text-emerald-200"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Verify Constant-Time
            </button>
          </div>

          {hmacResult && (
            <div
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-mono border ${
                hmacResult.valid
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {hmacResult.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{hmacResult.reason}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
