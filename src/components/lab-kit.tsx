import type { CSSProperties, ReactNode } from 'react';

export function LabSlider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  hint,
  disabled = false,
}: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
  disabled?: boolean;
}) {
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  return (
    <label className={`ctl ${disabled ? 'is-disabled' : ''}`} title={hint}>
      <span className="ctl-top">
        <span className="ctl-label">{label}</span>
        <span className="ctl-val">{format ? format(value) : String(value)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
      />
    </label>
  );
}

export function LabSegmented<T extends string>({
  label,
  options,
  value,
  onChange,
  compact = false,
}: {
  label?: ReactNode;
  options: { value: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  compact?: boolean;
}) {
  return (
    <div className={`ctl ctl-seg ${compact ? 'is-compact' : ''}`}>
      {label && <span className="ctl-label">{label}</span>}
      <div className="seg" role="group" aria-label={typeof label === 'string' ? label : undefined}>
        {options.map((o) => (
          <button
            type="button"
            key={o.value}
            title={o.title}
            aria-pressed={value === o.value}
            className={value === o.value ? 'is-active' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LabToggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ctl-toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
      title={hint}
    >
      <span className="ctl-toggle-track">
        <span className="ctl-toggle-thumb" />
      </span>
      <span className="ctl-toggle-label">{label}</span>
    </button>
  );
}

export function LabBtn({
  children,
  onClick,
  variant = 'default',
  active = false,
  disabled = false,
  title,
  style,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  active?: boolean;
  disabled?: boolean;
  title?: string;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      className={`lbtn lbtn-${variant} ${active ? 'is-active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={style}
    >
      {children}
    </button>
  );
}

export function StatTile({
  label,
  value,
  sub,
  accent = false,
  wide = false,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  accent?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`stat-tile ${accent ? 'is-accent' : ''} ${wide ? 'is-wide' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function LabNote({ children }: { children: ReactNode }) {
  return <div className="lab-note">{children}</div>;
}

export function Legend({
  items,
}: {
  items: { color: string; label: string; dashed?: boolean }[];
}) {
  return (
    <div className="lab-legend">
      {items.map((it) => (
        <span key={it.label} className="legend-item">
          <i style={{ background: it.color, borderStyle: it.dashed ? 'dashed' : 'solid' }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function ControlGroup({
  title,
  children,
  className = '',
}: {
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ctl-group ${className}`}>
      {title && <div className="ctl-group-title">{title}</div>}
      {children}
    </div>
  );
}
