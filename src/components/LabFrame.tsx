import { createContext, useContext, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useChapterInfo, useProgress } from '../lib/context';

const LabResetContext = createContext<MutableRefObject<(() => void) | null>>({ current: null });

export function LabResetProvider({ children }: { children: ReactNode }) {
  const ref = useRef<(() => void) | null>(null);
  return <LabResetContext.Provider value={ref}>{children}</LabResetContext.Provider>;
}

/** Register the reset handler for the surrounding LabFrame's "重置实验" button. */
export function useLabReset(fn: () => void) {
  const ref = useContext(LabResetContext);
  ref.current = fn;
}

export function LabFrame({
  title,
  hint,
  children,
  footer,
}: {
  title?: string;
  hint?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { id, accent } = useChapterInfo();
  const { labs, markLab } = useProgress();
  const [done, setDone] = useState(labs.includes(id));
  const resetRef = useContext(LabResetContext);

  const mark = () => {
    if (done) return;
    setDone(true);
    markLab(id);
  };

  return (
    <div
      className="lab-frame"
      style={{ ['--lab-accent' as string]: accent }}
      onPointerDownCapture={mark}
      onKeyDownCapture={mark}
    >
      <div className="lab-frame-top">
        <div className="lab-frame-titles">
          <div className="lab-frame-kicker">
            <span className="live-dot" />
            LIVE LAB · 亲自动手
            <span className="lab-done-pill">{done ? '已动手 · 随便折腾' : '拖动、点击、修改参数'}</span>
          </div>
          {title && <h3>{title}</h3>}
          {hint && <p>{hint}</p>}
        </div>
        <div className="lab-frame-actions">
          <span className="lab-frame-tip">
            <SlidersHorizontal size={13} /> 每个参数都能调
          </span>
          <button type="button" className="lab-reset" onClick={() => resetRef.current?.()}>
            <RotateCcw size={14} /> 重置实验
          </button>
        </div>
      </div>
      <div className="lab-frame-body">{children}</div>
      {footer && <div className="lab-frame-footer">{footer}</div>}
    </div>
  );
}
