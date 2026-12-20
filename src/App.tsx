import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACTS, CHAPTERS } from './content';
import type { ProgressState } from './lib/context';
import { ProgressContext } from './lib/context';
import { goChapter, scrollToAtlas } from './lib/nav';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CommandPalette } from './components/CommandPalette';
import { Home } from './pages/Home';
import { ChapterPage } from './pages/Chapter';
import { AiTutor } from './ai/AiTutor';

const STORE_KEY = 'ai-inside:progress:v1';
const THEME_KEY = 'ai-inside:theme';

type Route = { type: 'home' } | { type: 'chapter'; id: string };

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const m = raw.match(/^ch\/(\d{2})/);
  if (m && CHAPTERS.some((c) => c.id === m[1])) return { type: 'chapter', id: m[1] };
  return { type: 'home' };
}

function loadProgress(): ProgressState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        visited: Array.isArray(p.visited) ? p.visited.filter((x: unknown) => typeof x === 'string') : [],
        labs: Array.isArray(p.labs) ? p.labs.filter((x: unknown) => typeof x === 'string') : [],
      };
    }
  } catch {
    /* ignore */
  }
  return { visited: [], labs: [] };
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const t = localStorage.getItem(THEME_KEY);
      return t === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [progress, setProgress] = useState<ProgressState>(() => loadProgress());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingAtlas, setPendingAtlas] = useState(false);
  const pendingAtlasRef = useRef(false);
  const [chapterText, setChapterText] = useState('');
  const isDesktop = typeof window !== 'undefined' && !!window.aiInside;

  const markVisited = useCallback((id: string) => {
    setProgress((p) => (p.visited.includes(id) ? p : { ...p, visited: [...p.visited, id] }));
  }, []);

  const markLab = useCallback((id: string) => {
    setProgress((p) => (p.labs.includes(id) ? p : { ...p, labs: [...p.labs, id] }));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(progress));
    } catch {
      /* ignore */
    }
  }, [progress]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f1ede3' : '#0b0d12');
  }, [theme]);

  useEffect(() => {
    const apply = () => {
      const next = parseHash();
      setRoute(next);
      setDrawerOpen(false);
      setPaletteOpen(false);
      if (pendingAtlasRef.current) return;
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  useEffect(() => {
    if (route.type === 'chapter') {
      const ch = CHAPTERS.find((c) => c.id === route.id);
      document.title = ch ? `${ch.id} ${ch.title} · AI 内景` : 'AI 内景';
    } else {
      document.title = 'AI 内景 · 30 个可以亲手拆开的智能原理';
    }
  }, [route]);

  useEffect(() => {
    if (pendingAtlas && route.type === 'home') {
      const t = setTimeout(() => {
        scrollToAtlas();
        pendingAtlasRef.current = false;
        setPendingAtlas(false);
      }, 140);
      return () => clearTimeout(t);
    }
  }, [pendingAtlas, route]);

  // 把当前章节的正文抽取成纯文本，作为 AI 助学的上下文
  useEffect(() => {
    if (route.type !== 'chapter') {
      setChapterText('');
      return;
    }
    const t = setTimeout(() => {
      const el = document.querySelector('.chapter-page');
      const text = el ? (el as HTMLElement).innerText : '';
      setChapterText(text.replace(/\n{3,}/g, '\n\n').slice(0, 9000));
    }, 60);
    return () => clearTimeout(t);
  }, [route]);

  useEffect(() => {
    if (isDesktop) document.documentElement.dataset.desktop = '1';
  }, [isDesktop]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openAtlas = useCallback(() => {
    setDrawerOpen(false);
    if (route.type === 'home') {
      scrollToAtlas();
    } else {
      pendingAtlasRef.current = true;
      setPendingAtlas(true);
      window.location.hash = '#/';
    }
  }, [route.type]);

  const goHome = useCallback(() => {
    setDrawerOpen(false);
    if (route.type !== 'home') {
      window.location.hash = '#/';
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [route.type]);

  const openRandom = useCallback(() => {
    setDrawerOpen(false);
    setPaletteOpen(false);
    const visited = new Set(progress.visited);
    const pool = CHAPTERS.filter((c) => !visited.has(c.id));
    const candidates = pool.length ? pool : CHAPTERS;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    if (route.type === 'chapter' && route.id === pick.id) {
      const others = candidates.filter((c) => c.id !== pick.id);
      goChapter((others[Math.floor(Math.random() * others.length)] || pick).id);
    } else {
      goChapter(pick.id);
    }
  }, [progress.visited, route]);

  const ctx = useMemo(
    () => ({ ...progress, markVisited, markLab }),
    [progress, markVisited, markLab],
  );

  const activeChapter = useMemo(
    () => (route.type === 'chapter' ? CHAPTERS.find((c) => c.id === route.id) ?? null : null),
    [route],
  );
  const activeAct = activeChapter ? ACTS.find((a) => a.number === activeChapter.act) ?? null : null;

  return (
    <ProgressContext.Provider value={ctx}>
      <div className={`app-shell ${isDesktop ? 'has-ai-dock' : ''}`}>
        <Sidebar
          open={drawerOpen}
          currentId={activeChapter?.id ?? null}
          onClose={() => setDrawerOpen(false)}
          onRandom={openRandom}
          onAtlas={openAtlas}
          onHome={goHome}
        />
        {drawerOpen && <div className="sidebar-scrim" onClick={() => setDrawerOpen(false)} />}
        <div className="app-main">
          <TopBar
            chapter={activeChapter}
            act={activeAct}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onOpenPalette={() => setPaletteOpen(true)}
            onOpenMenu={() => setDrawerOpen(true)}
          />
          <main id="main-content" key={activeChapter ? `ch-${activeChapter.id}` : 'home'}>
            {activeChapter && activeAct ? (
              <ChapterPage chapter={activeChapter} act={activeAct} />
            ) : (
              <Home onRandom={openRandom} />
            )}
          </main>
        </div>
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      </div>
      {isDesktop && (
        <AiTutor
          chapterId={activeChapter?.id ?? null}
          chapterTitle={activeChapter ? `${activeChapter.id} ${activeChapter.title}` : ''}
          chapterContext={chapterText}
        />
      )}
    </ProgressContext.Provider>
  );
}
