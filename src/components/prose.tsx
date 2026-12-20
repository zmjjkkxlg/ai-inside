import type { ReactNode } from 'react';
import katex from 'katex';
import {
  ArrowRight,
  Check,
  Lightbulb,
  Quote,
  Sparkles,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';

export function Formula({
  children,
  block = true,
  label,
}: {
  children: string;
  block?: boolean;
  label?: string;
}) {
  const html = katex.renderToString(children, {
    displayMode: block,
    throwOnError: false,
    strict: false,
    trust: false,
  });
  if (!block) return <span className="formula-inline" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <div className="formula-block">
      {label && <span className="formula-label">{label}</span>}
      <div className="formula-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className="prose">{children}</div>;
}

export function P({ children, lead = false }: { children: ReactNode; lead?: boolean }) {
  return <p className={lead ? 'p-lead' : undefined}>{children}</p>;
}

export function SubH({ children, kicker }: { children: ReactNode; kicker?: string }) {
  return (
    <div className="subh">
      {kicker && <span className="subh-kicker">{kicker}</span>}
      <h3>{children}</h3>
    </div>
  );
}

export function B({ children }: { children: ReactNode }) {
  return <strong>{children}</strong>;
}

export function HL({ children }: { children: ReactNode }) {
  return <mark className="hl">{children}</mark>;
}

const calloutIcons: Record<string, LucideIcon> = {
  insight: Lightbulb,
  warn: TriangleAlert,
  tip: Sparkles,
  quote: Quote,
};

export function Callout({
  kind = 'insight',
  title,
  children,
}: {
  kind?: 'insight' | 'warn' | 'tip' | 'quote';
  title?: string;
  children: ReactNode;
}) {
  const Icon = calloutIcons[kind] || Lightbulb;
  const defaultTitles: Record<string, string> = {
    insight: '直觉一下',
    warn: '容易踩的坑',
    tip: '动手提示',
    quote: '换个说法',
  };
  return (
    <div className={`callout callout-${kind}`}>
      <div className="callout-head">
        <span className="callout-icon">
          <Icon size={16} strokeWidth={2.2} />
        </span>
        <span>{title || defaultTitles[kind]}</span>
      </div>
      <div className="callout-body">{children}</div>
    </div>
  );
}

export function StepList({
  items,
  numbered = true,
}: {
  items: { title: string; body: ReactNode }[];
  numbered?: boolean;
}) {
  return (
    <ol className={`step-list ${numbered ? '' : 'no-num'}`}>
      {items.map((it, i) => (
        <li key={i}>
          <span className="step-index">{numbered ? String(i + 1).padStart(2, '0') : <ArrowRight size={15} />}</span>
          <div className="step-content">
            <div className="step-title">{it.title}</div>
            <div className="step-body">{it.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function CompareTable({
  columns,
  rows,
  caption,
}: {
  columns: ReactNode[];
  rows: ReactNode[][];
  caption?: string;
}) {
  return (
    <figure className="compare-wrap">
      <div className="compare-scroll">
        <table className="compare-table">
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

export function FactCards({
  items,
  cols = 3,
}: {
  items: { value: string; label: string; sub?: string }[];
  cols?: 2 | 3 | 4;
}) {
  return (
    <div className={`fact-cards cols-${cols}`}>
      {items.map((it) => (
        <div className="fact-card" key={it.label}>
          <div className="fact-value">{it.value}</div>
          <div className="fact-label">{it.label}</div>
          {it.sub && <div className="fact-sub">{it.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function MiniDiagram({
  title,
  children,
  caption,
}: {
  title?: string;
  children: ReactNode;
  caption?: string;
}) {
  return (
    <figure className="mini-diagram">
      {title && <div className="mini-diagram-title">{title}</div>}
      <div className="mini-diagram-body">{children}</div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

export function KeyTerm({ term, children }: { term: string; children: ReactNode }) {
  return (
    <span className="key-term">
      <span className="key-term-name">{term}</span>
      {children}
    </span>
  );
}

export function MarkList({
  items,
  cross = false,
}: {
  items: ReactNode[];
  cross?: boolean;
}) {
  return (
    <ul className={`mark-list ${cross ? 'is-cross' : ''}`}>
      {items.map((it, i) => (
        <li key={i}>
          <span className="mark-icon">{cross ? <X size={13} /> : <Check size={13} />}</span>
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}
