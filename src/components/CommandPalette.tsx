import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { ACTS, CHAPTERS } from '../content';
import { goChapter } from '../lib/nav';

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const actByNum = useMemo(() => new Map(ACTS.map((a) => [a.number, a])), []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CHAPTERS;
    const terms = q.split(/\s+/);
    return CHAPTERS.filter((ch) => {
      const hay = [ch.id, ch.title, ch.en, ch.tagline, ch.summary, ch.labTitle, ...ch.tags].join(' ').toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      const t = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(results.length - 1, a + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const pick = results[active];
        if (pick) {
          goChapter(pick.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, active, onClose]);

  useEffect(() => {
    const el = listRef.current?.querySelector('.palette-item.is-active') as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  return (
    <div className="palette-overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="搜索课程">
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <Search size={19} />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索：注意力、KV Cache、RLHF、过拟合…"
            aria-label="搜索课程"
          />
          <span className="palette-esc">ESC</span>
        </div>
        <div className="palette-list" ref={listRef}>
          {results.length === 0 && (
            <div className="palette-empty">
              没有找到「{query}」。试试搜索「微调」「注意力」「梯度」或章节编号。
            </div>
          )}
          {results.map((ch, i) => {
            const act = actByNum.get(ch.act);
            return (
              <button
                type="button"
                key={ch.id}
                className={`palette-item ${i === active ? 'is-active' : ''}`}
                style={{ ['--act' as string]: act?.color }}
                onMouseEnter={() => setActive(i)}
                onClick={() => {
                  goChapter(ch.id);
                  onClose();
                }}
              >
                <span className="pi-num">{ch.id}</span>
                <span className="pi-text">
                  <span className="pi-title">
                    {ch.title}
                    <small>{ch.en}</small>
                  </span>
                  <span className="pi-sub">
                    {act?.roman} · {ch.labTitle} — {ch.tagline}
                  </span>
                </span>
                <span className="pi-enter">
                  <CornerDownLeft size={13} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择 · <kbd>↵</kbd> 打开
          </span>
          <span>
            {results.length} / {CHAPTERS.length} 个原理
          </span>
        </div>
      </div>
    </div>
  );
}
