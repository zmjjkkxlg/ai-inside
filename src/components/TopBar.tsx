import { ChevronRight, Menu, Moon, Search, Sun } from 'lucide-react';
import type { Act, Chapter } from '../types';
import { CHAPTERS } from '../content';
import { useProgress } from '../lib/context';

export function TopBar({
  chapter,
  act,
  theme,
  onToggleTheme,
  onOpenPalette,
  onOpenMenu,
}: {
  chapter: Chapter | null;
  act: Act | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  onOpenMenu: () => void;
}) {
  const { visited } = useProgress();
  const pct = (visited.length / CHAPTERS.length) * 360;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="icon-btn menu-btn" onClick={onOpenMenu} aria-label="打开课程目录">
          <Menu size={18} />
        </button>
        <div className="crumbs">
          {chapter && act ? (
            <>
              <span className="crumb-act" style={{ ['--act' as string]: act.color }}>
                <span className="crumb-dot" style={{ background: act.color }} />
                {act.roman} · {act.name}
              </span>
              <ChevronRight size={13} />
              <span className="crumb-cur">
                {chapter.id} {chapter.title}
              </span>
            </>
          ) : (
            <>
              <span className="crumb-act">互动式 AI 百科</span>
              <ChevronRight size={13} />
              <span className="crumb-cur">30 个可以亲手拆开的智能原理</span>
            </>
          )}
        </div>
      </div>
      <div className="topbar-right">
        <button type="button" className="search-pill" onClick={onOpenPalette} aria-label="搜索课程">
          <Search size={15} />
          <span>搜索 30 个原理…</span>
          <kbd>⌘ K</kbd>
        </button>
        <div className="topbar-progress" title={`已探索 ${visited.length} / ${CHAPTERS.length} 个原理`}>
          <span className="tp-ring" style={{ ['--deg' as string]: `${pct}deg` }} />
          <span>
            已探索 <b>{visited.length}</b> / {CHAPTERS.length}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
          title={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
        >
          {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
        </button>
      </div>
    </header>
  );
}
