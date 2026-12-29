'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Brain,
  Flame,
  Inbox,
  ListChecks,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Webhook,
  Zap,
} from 'lucide-react';

export interface CommandItem {
  id: string;
  group: 'Navigate' | 'Chaos Scenarios' | 'Quick Actions';
  label: string;
  hint: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: 'overview' | 'chaos' | 'deliveries' | 'dlq' | 'triage' | 'endpoints') => void;
  onScenario: (scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all') => void;
  onSendTestEvent: () => void;
  onBurst: () => void;
  onRunTriage: () => void;
  onBatchReplay: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onScenario,
  onSendTestEvent,
  onBurst,
  onRunTriage,
  onBatchReplay,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo<CommandItem[]>(
    () => [
      {
        id: 'act-triage',
        group: 'Quick Actions',
        label: 'Run Python AI Root-Cause Analysis',
        hint: 'TF-IDF + Schema Drift + Z-Score',
        icon: <Brain className="w-4 h-4 text-violet-400" />,
        run: onRunTriage,
      },
      {
        id: 'act-event',
        group: 'Quick Actions',
        label: 'Send Single Signed Test Event',
        hint: 'payment.succeeded',
        icon: <Send className="w-4 h-4 text-cyan-400" />,
        run: onSendTestEvent,
      },
      {
        id: 'act-burst',
        group: 'Quick Actions',
        label: 'Fire 15-Event Traffic Burst',
        hint: 'Stress worker concurrency',
        icon: <Zap className="w-4 h-4 text-sky-400" />,
        run: onBurst,
      },
      {
        id: 'act-replay',
        group: 'Quick Actions',
        label: 'Batch Replay Dead-Letter Queue & Reset Circuits',
        hint: 'Drain DLQ',
        icon: <RotateCcw className="w-4 h-4 text-emerald-400" />,
        run: onBatchReplay,
      },
      {
        id: 'sc-outage',
        group: 'Chaos Scenarios',
        label: 'Inject Payment Gateway 500 Outage',
        hint: 'Trips Billing Ledger circuit OPEN',
        icon: <Flame className="w-4 h-4 text-rose-400" />,
        run: () => onScenario('payment-outage'),
      },
      {
        id: 'sc-429',
        group: 'Chaos Scenarios',
        label: 'Trigger 429 Rate-Limit Storm',
        hint: 'Tests Retry-After backoff',
        icon: <Flame className="w-4 h-4 text-amber-400" />,
        run: () => onScenario('rate-limit-storm'),
      },
      {
        id: 'sc-drift',
        group: 'Chaos Scenarios',
        label: 'Trigger Breaking Schema Drift Regression',
        hint: 'HTTP 422 -> AI Drift Diff',
        icon: <Sparkles className="w-4 h-4 text-violet-400" />,
        run: () => onScenario('schema-drift'),
      },
      {
        id: 'sc-recover',
        group: 'Chaos Scenarios',
        label: 'Recover All Targets & Send Healthy Wave',
        hint: 'Restore 200 OK everywhere',
        icon: <RotateCcw className="w-4 h-4 text-emerald-400" />,
        run: () => onScenario('recover-all'),
      },
      {
        id: 'nav-overview',
        group: 'Navigate',
        label: 'Go to Overview & Live Topology',
        hint: 'Tab 1',
        icon: <Activity className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('overview'),
      },
      {
        id: 'nav-chaos',
        group: 'Navigate',
        label: 'Go to Live Chaos Lab',
        hint: 'Tab 2',
        icon: <Flame className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('chaos'),
      },
      {
        id: 'nav-deliveries',
        group: 'Navigate',
        label: 'Go to Delivery Explorer & Waterfall',
        hint: 'Tab 3',
        icon: <ListChecks className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('deliveries'),
      },
      {
        id: 'nav-dlq',
        group: 'Navigate',
        label: 'Go to Dead-Letter Queue Console',
        hint: 'Tab 4',
        icon: <Inbox className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('dlq'),
      },
      {
        id: 'nav-triage',
        group: 'Navigate',
        label: 'Go to AI Triage Studio',
        hint: 'Tab 5',
        icon: <Brain className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('triage'),
      },
      {
        id: 'nav-endpoints',
        group: 'Navigate',
        label: 'Go to Endpoints & HMAC Tamper Lab',
        hint: 'Tab 6',
        icon: <Webhook className="w-4 h-4 text-slate-300" />,
        run: () => onNavigate('endpoints'),
      },
    ],
    [onBatchReplay, onBurst, onNavigate, onRunTriage, onScenario, onSendTestEvent],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((prev) => (prev + 1) % Math.max(1, filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx(
          (prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length),
        );
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/70 backdrop-blur-sm animate-slide-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl glass-panel rounded-2xl overflow-hidden border border-white/15 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, chaos scenario, or view..."
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors duration-150 ${
                  idx === activeIdx
                    ? 'bg-cyan-500/15 border border-cyan-400/30 text-white'
                    : 'border border-transparent text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{item.label}</div>
                    <div className="text-[10px] text-slate-400 font-mono truncate">
                      {item.group}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                  {item.hint}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.07] bg-black/30 flex items-center justify-between text-[10px] font-mono text-slate-500">
          <span>Use &uarr;&darr; to navigate &middot; Enter to execute</span>
          <span>PulseGrid Command Palette</span>
        </div>
      </div>
    </div>
  );
}
