'use client';

interface JsonHighlightProps {
  data: unknown;
  maxHeightClass?: string;
}

function renderValue(value: unknown, indent = 0): React.ReactNode {
  const pad = '  '.repeat(indent);
  const nextPad = '  '.repeat(indent + 1);

  if (value === null) {
    return <span className="text-zinc-500 italic">null</span>;
  }
  if (typeof value === 'boolean') {
    return <span className="text-amber-300">{String(value)}</span>;
  }
  if (typeof value === 'number') {
    return <span className="text-cyan-300">{value}</span>;
  }
  if (typeof value === 'string') {
    return <span className="text-emerald-300">&quot;{value}&quot;</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-zinc-400">[]</span>;
    return (
      <>
        <span className="text-zinc-400">[</span>
        {'\n'}
        {value.map((item, i) => (
          <span key={i}>
            {nextPad}
            {renderValue(item, indent + 1)}
            {i < value.length - 1 ? <span className="text-zinc-500">,</span> : null}
            {'\n'}
          </span>
        ))}
        {pad}
        <span className="text-zinc-400">]</span>
      </>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <span className="text-zinc-400">{'{}'}</span>;
    return (
      <>
        <span className="text-zinc-400">{'{'}</span>
        {'\n'}
        {entries.map(([k, v], i) => (
          <span key={k}>
            {nextPad}
            <span className="text-sky-300">&quot;{k}&quot;</span>
            <span className="text-zinc-500">: </span>
            {renderValue(v, indent + 1)}
            {i < entries.length - 1 ? <span className="text-zinc-500">,</span> : null}
            {'\n'}
          </span>
        ))}
        {pad}
        <span className="text-zinc-400">{'}'}</span>
      </>
    );
  }

  return <span className="text-zinc-300">{String(value)}</span>;
}

export function JsonHighlight({
  data,
  maxHeightClass = 'max-h-64',
}: JsonHighlightProps) {
  return (
    <pre
      className={`rounded-xl bg-[#070a12] border border-white/[0.08] p-3.5 text-[11px] leading-relaxed font-mono overflow-auto ${maxHeightClass}`}
    >
      <code>{renderValue(data)}</code>
    </pre>
  );
}
