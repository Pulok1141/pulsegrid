'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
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
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Interactive HMAC-SHA256 Tamper Lab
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
      onNotify(`Registered webhook endpoint "${name.trim()}"`);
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
      setHmacResult({
        valid: true,
        reason: 'Signed payload with HMAC-SHA256 + timestamp replay header',
      });
    }
  };

  const handleVerify = async (payloadOverride?: string) => {
    const res = await pulseApi.verifyHmac({
      action: 'verify',
      secret: hmacSecret,
      payload: payloadOverride ?? hmacPayload,
      signature: hmacHeader,
    });
    setHmacResult({
      valid: res.valid,
      reason: res.reason ?? 'Cryptographic HMAC-SHA256 match (constant-time verified)!',
    });
  };

  const handleTamperDemo = async () => {
    let headerToUse = hmacHeader;
    if (!headerToUse) {
      const signed = await pulseApi.verifyHmac({
        action: 'sign',
        secret: hmacSecret,
        payload: hmacPayload,
      });
      headerToUse = signed.header ?? '';
      setHmacHeader(headerToUse);
    }
    const tampered = hmacPayload.includes('99.5')
      ? hmacPayload.replace('99.5', '9999.5')
      : `${hmacPayload} `;
    setHmacPayload(tampered);

    const res = await pulseApi.verifyHmac({
      action: 'verify',
      secret: hmacSecret,
      payload: tampered,
      signature: headerToUse,
    });
    setHmacResult({
      valid: res.valid,
      reason: `TAMPER BLOCKED: ${res.reason ?? 'Digest mismatch detected'}`,
    });
  };

  return (
    <div className="space-y-6 animate-slide-in">
      {/* Registered Endpoints */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {endpoints.map((ep) => {
          const revealed = Boolean(revealedIds[ep.id]);
          const masked = `${ep.secret.slice(0, 10)}${'•'.repeat(16)}${ep.secret.slice(-4)}`;

          return (
            <div
              key={ep.id}
              className="glass-panel glass-panel-hover rounded-2xl p-5 space-y-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">{ep.name}</h3>
                  <p className="font-mono text-[11px] text-slate-400 break-all mt-0.5">
                    {ep.url}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] border shrink-0 ${
                    ep.circuit_state === 'CLOSED'
                      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                      : 'text-rose-200 bg-rose-500/15 border-rose-400/45'
                  }`}
                >
                  {ep.circuit_state}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ep.subscribed_events.map((ev) => (
                  <span
                    key={ev}
                    className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-400/25 font-mono text-[10px] text-cyan-200"
                  >
                    {ev}
                  </span>
                ))}
                <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] font-mono text-[10px] text-slate-400">
                  {ep.rate_limit_per_min} req/min
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#070a13] border border-white/[0.08] px-3 py-2 text-xs">
                <div className="font-mono text-[11px] text-slate-400 truncate">
                  <span className="text-slate-500 mr-1.5">SECRET</span>
                  <span className="text-slate-200">{revealed ? ep.secret : masked}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedIds((prev) => ({ ...prev, [ep.id]: !prev[ep.id] }))
                    }
                    className="p-1.5 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white transition-colors"
                    title={revealed ? 'Mask secret' : 'Reveal secret'}
                  >
                    {revealed ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHmacSecret(ep.secret);
                      void navigator.clipboard?.writeText(ep.secret);
                      onNotify(`Loaded secret for ${ep.name} into HMAC Tamper Lab`);
                    }}
                    className="p-1.5 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white transition-colors"
                    title="Copy & load into HMAC lab"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await pulseApi.rotateSecret(ep.id);
                      onNotify(`Rotated HMAC signing secret for ${ep.name}`);
                      onRefresh();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-slate-200 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" /> Rotate
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Endpoint + Interactive HMAC Tamper Lab */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreate} className="glass-panel rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">Register New Endpoint</h3>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Endpoint Name</label>
            <input
              type="text"
              required
              placeholder="e.g., Fraud Risk Webhook"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Target URL</label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Subscribed Topics
              </label>
              <input
                type="text"
                value={eventsCsv}
                onChange={(e) => setEventsCsv(e.target.value)}
                className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Rate Limit (req/min)
              </label>
              <input
                type="number"
                min={5}
                max={10000}
                value={rateLimit}
                onChange={(e) => setRateLimit(Number(e.target.value))}
                className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-400 hover:from-cyan-400 hover:to-sky-300 text-slate-950 font-semibold text-xs transition-all disabled:opacity-50"
          >
            {creating ? 'Registering...' : 'Create Webhook Endpoint'}
          </button>
        </form>

        {/* Interactive HMAC Tamper Lab */}
        <div className="glass-panel rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                HMAC-SHA256 Signing &amp; Tamper Lab
              </h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">timingSafeEqual</span>
          </div>
          <p className="text-xs text-slate-400">
            Generate a timestamped <code className="text-cyan-300">t=&lt;ts&gt;,v1=&lt;hmac&gt;</code> header, verify it, then click <strong className="text-rose-300">Tamper Payload</strong> to prove cryptographic tamper rejection live.
          </p>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Signing Secret</label>
            <input
              type="text"
              value={hmacSecret}
              onChange={(e) => setHmacSecret(e.target.value)}
              className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-1.5 font-mono text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Raw JSON Body</label>
            <textarea
              rows={2}
              value={hmacPayload}
              onChange={(e) => setHmacPayload(e.target.value)}
              className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-1.5 font-mono text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              X-PulseGrid-Signature Header
            </label>
            <input
              type="text"
              value={hmacHeader}
              onChange={(e) => setHmacHeader(e.target.value)}
              placeholder="Click 1. Sign Payload first..."
              className="w-full rounded-xl bg-[#070a13] border border-white/10 px-3 py-1.5 font-mono text-xs text-cyan-200"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSign()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-xs text-white transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-cyan-300" /> 1. Sign Payload
            </button>
            <button
              type="button"
              onClick={() => void handleVerify()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs text-emerald-200 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> 2. Verify
            </button>
            <button
              type="button"
              onClick={() => void handleTamperDemo()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs text-rose-200 transition-colors"
            >
              <ShieldAlert className="w-3.5 h-3.5" /> 3. Tamper Payload!
            </button>
          </div>

          {hmacResult && (
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-mono border animate-slide-in ${
                hmacResult.valid
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-400/45 text-rose-200'
              }`}
            >
              {hmacResult.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span>{hmacResult.reason}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
