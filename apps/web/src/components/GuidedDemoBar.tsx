'use client';

import { useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronRight,
  Flame,
  Play,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';

interface GuidedDemoBarProps {
  onStepBurst: () => Promise<void>;
  onStepOutage: () => Promise<void>;
  onStepDrift: () => Promise<void>;
  onStepTriage: () => Promise<void>;
  onStepRecoverReplay: () => Promise<void>;
}

export function GuidedDemoBar({
  onStepBurst,
  onStepOutage,
  onStepDrift,
  onStepTriage,
  onStepRecoverReplay,
}: GuidedDemoBarProps) {
  const [dismissed, setDismissed] = useState(false);
  const [completed, setCompleted] = useState<number[]>([]);
  const [runningStep, setRunningStep] = useState<number | null>(null);

  if (dismissed) return null;

  const steps = [
    {
      num: 1,
      title: 'Send Healthy Burst',
      icon: <Zap className="w-3.5 h-3.5 text-cyan-300" />,
      action: onStepBurst,
    },
    {
      num: 2,
      title: 'Inject 500 Outage',
      icon: <Flame className="w-3.5 h-3.5 text-rose-300" />,
      action: onStepOutage,
    },
    {
      num: 3,
      title: 'Trigger Schema Drift',
      icon: <Sparkles className="w-3.5 h-3.5 text-amber-300" />,
      action: onStepDrift,
    },
    {
      num: 4,
      title: 'Run Python AI Triage',
      icon: <Brain className="w-3.5 h-3.5 text-violet-300" />,
      action: onStepTriage,
    },
    {
      num: 5,
      title: 'Recover & Replay DLQ',
      icon: <RotateCcw className="w-3.5 h-3.5 text-emerald-300" />,
      action: onStepRecoverReplay,
    },
  ];

  const handleRun = async (stepNum: number, fn: () => Promise<void>) => {
    setRunningStep(stepNum);
    try {
      await fn();
      setCompleted((prev) => (prev.includes(stepNum) ? prev : [...prev, stepNum]));
    } finally {
      setRunningStep(null);
    }
  };

  return (
    <div className="glass-panel rounded-2xl px-4 py-3 border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.06] via-violet-500/[0.05] to-transparent">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 font-mono text-[10px] text-cyan-200 uppercase tracking-wider">
            <Play className="w-2.5 h-2.5" /> Interactive Demo
          </span>
          <span className="text-xs text-slate-300 hidden md:inline">
            Click steps 1&ndash;5 to experience live webhook chaos, circuit breaking &amp; AI diagnosis:
          </span>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-slate-500 hover:text-slate-200 transition-colors p-1"
          title="Hide demo bar"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
        {steps.map((s, idx) => {
          const isDone = completed.includes(s.num);
          const isBusy = runningStep === s.num;
          const isNext =
            !isDone && (s.num === 1 || completed.includes(s.num - 1));

          return (
            <div
              key={s.num}
              className={`flex items-center gap-1.5 ${
                idx === steps.length - 1 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <button
                type="button"
                disabled={runningStep !== null}
                onClick={() => void handleRun(s.num, s.action)}
                className={`w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-medium border transition-all duration-200 disabled:opacity-50 ${
                  isDone
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : isNext
                      ? 'bg-white/[0.08] border-cyan-400/45 text-white shadow-sm shadow-cyan-500/15 hover:bg-white/[0.12]'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <span className="shrink-0">{s.icon}</span>
                )}
                <span className="font-mono text-[10px] text-slate-400">{s.num}.</span>
                <span className="truncate">{isBusy ? 'Running...' : s.title}</span>
              </button>
              {idx < steps.length - 1 && (
                <ChevronRight className="hidden sm:block w-3.5 h-3.5 text-slate-600 shrink-0" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
