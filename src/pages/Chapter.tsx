import { useEffect, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Compass,
  FlaskConical,
  GraduationCap,
  Lightbulb,
  ListChecks,
  Quote,
  Target,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { Act, Chapter } from '../types';
import { ACTS, CHAPTERS } from '../content';
import { ChapterContext, useProgress } from '../lib/context';
import { goSection } from '../lib/nav';
import { LabFrame, LabResetProvider } from '../components/LabFrame';
import { Quiz } from '../components/Quiz';

function accentInk(hex: string) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.32 ? '#08101a' : '#ffffff';
}

function SectionHead({
  index,
  kicker,
  title,
  desc,
}: {
  index: string;
  kicker: string;
  title: string;
  desc?: string;
}) {
  return (
    <div className="sec-head">
      <span className="sec-index">{index}</span>
      <div>
        <span className="sec-kicker">{kicker}</span>
        <h2 className="sec-title">{title}</h2>
        {desc && <p className="sec-desc">{desc}</p>}
      </div>
    </div>
  );
}

export function ChapterPage({ chapter, act }: { chapter: Chapter; act: Act }) {
  const idx = CHAPTERS.findIndex((c) => c.id === chapter.id);
  const prev = idx > 0 ? CHAPTERS[idx - 1] : null;
  const next = idx < CHAPTERS.length - 1 ? CHAPTERS[idx + 1] : null;
  const prevAct = prev ? ACTS.find((a) => a.number === prev.act) : null;
  const nextAct = next ? ACTS.find((a) => a.number === next.act) : null;
  const { markVisited, labs } = useProgress();
  const labDone = labs.includes(chapter.id);
  const Principles = chapter.Principles;

  useEffect(() => {
    markVisited(chapter.id);
  }, [chapter.id, markVisited]);

  return (
    <ChapterContext.Provider value={{ id: chapter.id, accent: act.color }}>
    <article
      className="chapter-page page-enter"
      style={
        {
          ['--act' as string]: act.color,
          ['--lab-on-accent' as string]: accentInk(act.color),
        } as React.CSSProperties
      }
    >
      <header className="ch-hero">
        <div className="ch-hero-main">
          <div className="eyebrow">
            <span className="dot" style={{ background: act.color, boxShadow: `0 0 0 4px color-mix(in srgb, ${act.color} 18%, transparent)` }} />
            第{['一', '二', '三', '四', '五', '六'][act.number - 1]}幕 · {act.name}
            <span className="sep" />
            <span className="ch-en">{chapter.en}</span>
          </div>
          <h1 className="ch-title">{chapter.title}</h1>
          <p className="ch-tagline">{chapter.tagline}</p>
          <div className="ch-summary">
            <span className="ch-summary-label">
              <Lightbulb size={15} /> 一句话讲明白
            </span>
            <p>{chapter.summary}</p>
          </div>
          <div className="ch-meta-row">
            <span className="meta-chip">
              <Clock size={13} /> 约 {chapter.minutes} 分钟
            </span>
            <span className="meta-chip">
              <GraduationCap size={13} /> {chapter.level}
            </span>
            <span className="meta-chip is-accent">
              <FlaskConical size={13} /> 互动实验：{chapter.labTitle}
            </span>
          </div>
        </div>
        <aside className="ch-hero-side">
          <div className="ch-bignum" aria-hidden="true">
            {chapter.id}
          </div>
          <div className="ch-objectives">
            <h4>学完这一页，你会明白</h4>
            <ul>
              {chapter.objectives.map((o, i) => (
                <li key={i}>
                  <Check size={14} strokeWidth={2.8} />
                  <span>{o}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </header>

      <div className="ch-tocbar">
        <div className="ch-toc-links">
          <button type="button" className="ch-toc-link" onClick={() => goSection('lab')}>
            <b>01</b> 先动手
          </button>
          <button type="button" className="ch-toc-link" onClick={() => goSection('principles')}>
            <b>02</b> 原理拆解
          </button>
          <button type="button" className="ch-toc-link" onClick={() => goSection('perspective')}>
            <b>03</b> 现实视角
          </button>
          <button type="button" className="ch-toc-link" onClick={() => goSection('quiz')}>
            <b>04</b> 小测验
          </button>
        </div>
        <div className="ch-toc-right">
          <span className={`lab-state ${labDone ? 'is-done' : ''}`}>
            {labDone ? <Check size={11} strokeWidth={3} /> : <FlaskConical size={11} />}
            {labDone ? '已动手' : '还没动手'}
          </span>
          <span className="mono">
            {chapter.id} / {String(CHAPTERS.length).padStart(2, '0')}
          </span>
        </div>
      </div>

      <section className="ch-section" id="lab">
        <SectionHead index="01" kicker="HANDS-ON LAB" title="先动手，把原理拧出来" desc={chapter.labTeaser} />
        <LabResetProvider>
          <chapter.Lab />
        </LabResetProvider>
      </section>

      <div className="ch-body-grid">
        <div className="ch-article">
          <section id="principles">
            <SectionHead
              index="02"
              kicker="UNDER THE HOOD"
              title="拆开来看：它到底怎么工作"
              desc="把刚才手上的感觉，翻译成一套能讲给别人听的模型。每个符号，都对应实验里你拧过的那只旋钮。"
            />
            <Principles />
          </section>

          <section id="perspective">
            <SectionHead
              index="03"
              kicker="ZOOM OUT"
              title="换个角度，把它放进现实"
              desc="一个生活化的类比、一个常见误区，以及它真正出现在哪里。"
            />
            <div className="analogy-card">
              <span className="analogy-tag">
                <Quote size={13} /> 生活类比
              </span>
              <h3>{chapter.analogy.title}</h3>
              <p>{chapter.analogy.body}</p>
            </div>
            <div className="reality-box">
              <span className="rb-label">
                <Compass size={13} /> 现实世界里，它在哪里
              </span>
              <p>{chapter.reality}</p>
            </div>
            <div className="myth-box">
              <div className="myth-row is-wrong">
                <span className="myth-tag no">
                  <X size={12} /> 常见误解
                </span>
                <p>{chapter.myth.wrong}</p>
              </div>
              <div className="myth-row is-right">
                <span className="myth-tag yes">
                  <Check size={12} /> 更准确地说
                </span>
                <p>{chapter.myth.right}</p>
              </div>
              <div className="myth-why">
                <b>为什么容易误会：</b>
                {chapter.myth.why}
              </div>
            </div>
          </section>

          <section id="quiz">
            <SectionHead
              index="04"
              kicker="QUICK CHECK"
              title="检验一下：你真的懂了吗？"
              desc="两道小题，选错立即解释。答完再往下看“带走三句话”。"
            />
            <Quiz questions={chapter.quiz} />
          </section>

          <section className="takeaways" aria-label="本章要点">
            <div className="takeaway-kicker">TAKEAWAYS · 带走三句话</div>
            <h3>如果只记住三件事</h3>
            <ul className="takeaway-list">
              {chapter.takeaways.map((t, i) => (
                <li key={i}>
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="ch-aside">
          <div className="aside-card">
            <div className="aside-title">
              <ListChecks size={12} /> 本页导航
            </div>
            <button type="button" className="ch-toc-link" onClick={() => goSection('lab')}>
              <b>01</b> 先动手：{chapter.labTitle}
            </button>
            <button type="button" className="ch-toc-link" onClick={() => goSection('principles')}>
              <b>02</b> 拆解原理
            </button>
            <button type="button" className="ch-toc-link" onClick={() => goSection('perspective')}>
              <b>03</b> 类比与误区
            </button>
            <button type="button" className="ch-toc-link" onClick={() => goSection('quiz')}>
              <b>04</b> 小测验
            </button>
          </div>
          <div className="aside-card">
            <div className="aside-title">
              <BookOpen size={12} /> 关键词小抄
            </div>
            <dl className="aside-gloss">
              {chapter.glossary.map((g) => (
                <div key={g.term}>
                  <dt>{g.term}</dt>
                  <dd>{g.def}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="aside-card aside-hint">
            <div className="aside-title">
              <Target size={12} /> 实验小贴士
            </div>
            <p>别怕调出“错误”的结果。把参数推到极端，再慢慢拉回来——理解往往就发生在那个边界上。</p>
            <button type="button" onClick={() => goSection('lab')}>
              回到上面的实验 <ArrowUp size={13} />
            </button>
          </div>
        </aside>
      </div>

      <nav className="prevnext" aria-label="章节切换">
        {prev ? (
          <a
            className="pn-card is-prev"
            href={`#/ch/${prev.id}`}
            style={{ ['--pn-accent' as string]: prevAct?.color }}
          >
            <span className="pn-kicker">
              <ArrowLeft size={13} /> 上一章 · {prev.id}
            </span>
            <span className="pn-title">{prev.title}</span>
            <span className="pn-sub">{prevAct?.roman} · {prevAct?.name}</span>
          </a>
        ) : (
          <span className="pn-card is-prev is-disabled">
            <span className="pn-kicker">
              <ArrowLeft size={13} /> 已经是第一章
            </span>
            <span className="pn-title">从一颗神经元开始</span>
            <span className="pn-sub">ACT I · 智能的零件</span>
          </span>
        )}
        {next ? (
          <a
            className="pn-card is-next"
            href={`#/ch/${next.id}`}
            style={{ ['--pn-accent' as string]: nextAct?.color }}
          >
            <span className="pn-kicker">
              下一章 · {next.id} <ChevronRight size={13} />
            </span>
            <span className="pn-title">{next.title}</span>
            <span className="pn-sub">{nextAct?.roman} · {nextAct?.name}</span>
          </a>
        ) : (
          <span className="pn-card is-next is-disabled">
            <span className="pn-kicker">课程终点</span>
            <span className="pn-title">你已经拆完了整台机器</span>
            <span className="pn-sub">回到图谱，再逛逛任意一章</span>
          </span>
        )}
      </nav>
      <div className="pn-back">
        <a href="#/">
          <ArrowLeft size={13} /> 返回课程图谱
        </a>
      </div>
    </article>
    </ChapterContext.Provider>
  );
}
