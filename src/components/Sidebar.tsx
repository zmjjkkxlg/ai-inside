import { Compass, Home, Shuffle, Check } from 'lucide-react';
import { ACTS, CHAPTERS } from '../content';
import { useProgress } from '../lib/context';

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="2.6" fill="currentColor" />
        <path
          d="M12 2.6v4.6M12 16.8v4.6M2.6 12h4.6M16.8 12h4.6M5.4 5.4l3.2 3.2M15.4 15.4l3.2 3.2M18.6 5.4l-3.2 3.2M8.6 15.4l-3.2 3.2"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export function Sidebar({
  open,
  currentId,
  onClose,
  onRandom,
  onAtlas,
  onHome,
}: {
  open: boolean;
  currentId: string | null;
  onClose: () => void;
  onRandom: () => void;
  onAtlas: () => void;
  onHome: () => void;
}) {
  const { visited, labs } = useProgress();
  const pct = Math.round((visited.length / CHAPTERS.length) * 100);

  return (
    <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="课程导航">
      <div className="sidebar-brand">
        <BrandMark />
        <div className="brand-text">
          <span className="brand-name">AI 内景</span>
          <span className="brand-sub">INSIDE AI · 30 LABS</span>
        </div>
      </div>

      <div className="sidebar-quick">
        <button type="button" className={`sq-btn ${currentId === null ? 'is-active' : ''}`} onClick={onHome}>
          <Home size={14} /> 学习首页
        </button>
        <button type="button" className="sq-btn" onClick={onAtlas}>
          <Compass size={14} /> 课程图谱
        </button>
      </div>

      <div className="sidebar-progress">
        <div className="sp-top">
          <span>探索进度</span>
          <b>
            {visited.length} / {CHAPTERS.length}
          </b>
        </div>
        <div className="sp-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>

      <nav className="sidebar-nav">
        {ACTS.map((act) => (
          <div className="side-act" key={act.number} style={{ ['--act' as string]: act.color }}>
            <div className="side-act-head">
              <span className="act-badge">{act.roman}</span>
              <span>{act.name}</span>
            </div>
            <ul>
              {act.chapters.map((ch) => {
                const isCurrent = currentId === ch.id;
                const isVisited = visited.includes(ch.id);
                const isLab = labs.includes(ch.id);
                return (
                  <li key={ch.id}>
                    <a
                      href={`#/ch/${ch.id}`}
                      className={`side-link ${isCurrent ? 'is-current' : ''} ${isVisited ? 'is-visited' : ''}`}
                      onClick={onClose}
                      aria-current={isCurrent ? 'page' : undefined}
                    >
                      <span className="sl-num">{ch.id}</span>
                      <span className="sl-title">{ch.title}</span>
                      {isLab ? (
                        <Check size={11} strokeWidth={3} style={{ color: isCurrent ? act.color : 'var(--act)', flexShrink: 0 }} />
                      ) : (
                        <span className="sl-dot" />
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span>随手拆一个没看过的原理</span>
          <button
            type="button"
            onClick={onRandom}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              color: 'var(--ink)',
              fontWeight: 600,
              fontSize: 11.5,
              whiteSpace: 'nowrap',
            }}
          >
            <Shuffle size={12} /> 随机
          </button>
        </div>
      </div>
    </aside>
  );
}
