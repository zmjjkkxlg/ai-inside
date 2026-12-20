import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  FlaskConical,
  Layers,
  MousePointer2,
  PlayCircle,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { ACTS, CHAPTERS } from '../content';
import { useProgress } from '../lib/context';
import { NeuralSculpture } from '../components/NeuralSculpture';
import { BrandMark } from '../components/Sidebar';

const MARQUEE = [
  ['01', '神经元', 'NEURON'],
  ['04', '梯度下降', 'GRADIENT DESCENT'],
  ['05', '反向传播', 'BACKPROPAGATION'],
  ['09', '过拟合', 'OVERFITTING'],
  ['11', '卷积网络', 'CNN'],
  ['13', '词嵌入', 'EMBEDDINGS'],
  ['14', '注意力机制', 'ATTENTION'],
  ['15', 'Transformer', 'TRANSFORMER'],
  ['16', '分词', 'TOKENIZATION'],
  ['18', '位置编码', 'POSITIONAL ENCODING'],
  ['19', 'KV 缓存', 'KV CACHE'],
  ['21', '预训练', 'PRETRAINING'],
  ['23', 'LoRA', 'LOW-RANK ADAPTATION'],
  ['24', '强化学习', 'Q-LEARNING'],
  ['25', 'RLHF', 'ALIGNMENT'],
  ['27', 'RAG', 'RETRIEVAL'],
  ['28', '量化蒸馏', 'COMPRESSION'],
  ['30', '智能体', 'AI AGENT'],
];

function MarqueeGroup() {
  return (
    <div className="marquee-group" aria-hidden="true">
      {MARQUEE.map(([num, zh, en]) => (
        <span className="marquee-item" key={num + en}>
          <b>{num}</b>
          <span className="zh">{zh}</span>
          <span>{en}</span>
          <b>✦</b>
        </span>
      ))}
    </div>
  );
}

function scrollToAct(n: number) {
  document.getElementById(`act-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function Home({ onRandom }: { onRandom: () => void }) {
  const { visited, labs } = useProgress();

  return (
    <div className="home page-enter">
      <section className="home-hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="dot" />
            互动式 AI 百科
            <span className="sep" />
            30 LABS · 6 ACTS
          </div>
          <h1 className="hero-title">
            <span className="ht-line">
              把 <span className="ht-ai">AI</span>
            </span>
            <span className="ht-line">
              <span className="ht-mark">拆开</span>
              <span className="ht-tail">给你看</span>
            </span>
          </h1>
          <p className="hero-lead">
            从一颗会投票的神经元，到会写诗、会思考、会用工具的智能体——
            <b>30 个可以亲手调节的交互实验</b>，把黑箱里的每一层齿轮都摊开在你面前。
            不需要数学基础，只需要一点好奇心。
          </p>
          <div className="hero-cta">
            <a className="btn btn-primary" href="#/ch/01">
              从第 01 个实验开始 <ArrowUpRight size={17} />
            </a>
            <button type="button" className="btn btn-ghost" onClick={onRandom}>
              <Shuffle size={16} /> 随机拆一个
            </button>
          </div>
          <dl className="hero-stats">
            <div className="hstat">
              <dt className="hstat-num">
                30<small>篇</small>
              </dt>
              <dd className="hstat-label">图文原理 + 互动实验</dd>
            </div>
            <div className="hstat">
              <dt className="hstat-num">
                6<small>幕</small>
              </dt>
              <dd className="hstat-label">从零件、架构到对齐</dd>
            </div>
            <div className="hstat">
              <dt className="hstat-num">
                100<small>%</small>
              </dt>
              <dd className="hstat-label">参数可调 · 结果实时变化</dd>
            </div>
          </dl>
        </div>

        <div className="hero-stage">
          <span className="stage-corner tl" />
          <span className="stage-corner tr" />
          <span className="stage-corner bl" />
          <span className="stage-corner br" />
          <div className="hero-stage-canvas">
            <NeuralSculpture />
          </div>
          <div className="hero-stage-ui">
            <div className="hero-stage-top">
              <span className="stage-chip">
                <span className="live-dot" />
                LIVE · 神经网络雕塑
              </span>
              <span className="stage-chip stage-chip-soft">
                <MousePointer2 size={11} /> 拖动旋转 · 滚轮缩放
              </span>
            </div>
            <div className="hero-stage-bottom">
              <div className="hero-stage-legend">
                <span className="hsl-title">SIGNAL FLOW · 信号沿连接向前流动</span>
                <div className="hsl-dots">
                  <i style={{ background: '#ff6a3d', color: '#ff6a3d' }} />
                  <i style={{ background: '#ff9d4d', color: '#ff9d4d' }} />
                  <i style={{ background: '#f1cf5a', color: '#f1cf5a' }} />
                  <span className="hsl-arrow">
                    <ArrowRight size={13} />
                  </span>
                  <i style={{ background: '#9adf74', color: '#9adf74' }} />
                  <i style={{ background: '#3fd7c4', color: '#3fd7c4' }} />
                  <i style={{ background: '#5b8bff', color: '#5b8bff' }} />
                </div>
                <span className="hsl-title" style={{ letterSpacing: '0.04em', textTransform: 'none' }}>
                  输入层 → 隐藏层 → 输出层
                </span>
              </div>
              <div className="hero-stage-stats">
                <div className="hss-item">
                  <b>6</b>
                  <span>层 LAYERS</span>
                </div>
                <div className="hss-item">
                  <b>54</b>
                  <span>神经元 NODES</span>
                </div>
                <div className="hss-item">
                  <b>123</b>
                  <span>连接 EDGES</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="topic-marquee" aria-label="课程主题速览">
        <div className="marquee-track">
          <MarqueeGroup />
          <MarqueeGroup />
        </div>
      </div>

      <section className="atlas-intro" id="route">
        <div>
          <div className="eyebrow">
            <span className="dot" /> THE MAP
            <span className="sep" />
            6 ACTS · 30 CHAPTERS
          </div>
          <h2>一条从零件到智能的路线</h2>
          <p>
            每一幕回答一个大问题，每一章只拆一个零件。按顺序走最稳；当然，也可以从你最想拆的那个开始。
          </p>
        </div>
        <div className="hero-cta" style={{ marginTop: 0 }}>
          <button type="button" className="btn btn-ghost" onClick={() => scrollToAct(1)}>
            向下浏览路线 <ArrowDown size={16} />
          </button>
        </div>
      </section>

      <div className="route-map" role="navigation" aria-label="六幕路线图">
        {ACTS.map((act) => (
          <button
            key={act.number}
            type="button"
            className="route-step"
            style={{ ['--act' as string]: act.color }}
            onClick={() => scrollToAct(act.number)}
          >
            <span className="rs-num">ACT {act.roman}</span>
            <span className="rs-name">{act.name}</span>
            <span className="rs-range">
              {act.chapters[0]?.id} — {act.chapters[act.chapters.length - 1]?.id}
            </span>
          </button>
        ))}
      </div>

      <section className="atlas" id="atlas" aria-label="全部 30 个原理">
        {ACTS.map((act) => (
          <div
            className="act-block"
            key={act.number}
            id={`act-${act.number}`}
            data-act={act.number}
            style={{ ['--act' as string]: act.color }}
          >
            <header className="act-head">
              <div className="act-numeral">{act.roman}</div>
              <div className="act-intro">
                <div className="eyebrow">
                  第 {['一', '二', '三', '四', '五', '六'][act.number - 1]} 幕 · {act.en}
                </div>
                <h2>{act.name}</h2>
                <p>{act.blurb}</p>
              </div>
              <div className="act-count">
                05<span>个可动手实验</span>
              </div>
            </header>

            <div className="chapter-grid">
              {act.chapters.map((ch) => {
                const isVisited = visited.includes(ch.id);
                const labDone = labs.includes(ch.id);
                return (
                  <a className="chapter-card" key={ch.id} href={`#/ch/${ch.id}`}>
                    <div className="cc-top">
                      <span className="cc-num">{ch.id}</span>
                      <span className={`cc-state ${labDone ? 'is-lab' : isVisited ? 'is-visited' : ''}`}>
                        {labDone ? (
                          <>
                            <Check size={10} strokeWidth={3} /> 已动手
                          </>
                        ) : isVisited ? (
                          '已探索'
                        ) : (
                          '待拆解'
                        )}
                      </span>
                    </div>
                    <div className="cc-body">
                      <h3 className="cc-title">{ch.title}</h3>
                      <p className="cc-tagline">{ch.tagline}</p>
                    </div>
                    <div className="cc-foot">
                      <span className="cc-lab">
                        <b>LAB</b>
                        <span>{ch.labTitle}</span>
                      </span>
                      <ArrowUpRight size={15} className="cc-arrow" />
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="method" id="method">
        <div className="method-head">
          <div>
            <div className="eyebrow">
              <span className="dot" /> HOW IT WORKS
              <span className="sep" />
              怎么用这个网站
            </div>
            <h2>别先背定义，先去拧旋钮。</h2>
          </div>
          <p>
            每一页都遵循同一种节奏：先动手玩一个模型，再回头读原理，最后用类比和小测把知识钉牢。
            所有计算都实时发生在你的浏览器里，没有预设动画在“演戏”。
          </p>
        </div>
        <div className="method-grid">
          <div className="method-card">
            <div className="mc-visual">
              <div className="mc-viz-slider" aria-hidden="true">
                <span className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>
                  η
                </span>
                <div className="track">
                  <span className="knob" style={{ left: '68%' }} />
                </div>
                <span className="mono" style={{ fontSize: 10, color: 'var(--signal)' }}>
                  0.08
                </span>
              </div>
            </div>
            <div className="mc-num">01</div>
            <h3 className="mc-title">先动手拧旋钮</h3>
            <p>
              每个模型都有滑杆、开关、画布或 3D 场景。把学习率推爆、把网络加深、把温度调到零——看着结果当场变化，直觉就长出来了。
            </p>
            <span className="mc-tag">
              <SlidersHorizontal size={12} /> 30 个实时可交互实验
            </span>
          </div>
          <div className="method-card">
            <div className="mc-visual">
              <div className="mc-viz-bars" aria-hidden="true">
                <i style={{ height: '35%', animationDelay: '0s' }} />
                <i style={{ height: '62%', animationDelay: '.15s' }} />
                <i style={{ height: '48%', animationDelay: '.3s' }} />
                <i style={{ height: '88%', animationDelay: '.45s', background: 'var(--cobalt)' }} />
                <i style={{ height: '70%', animationDelay: '.6s' }} />
                <i style={{ height: '96%', animationDelay: '.75s' }} />
              </div>
            </div>
            <div className="mc-num">02</div>
            <h3 className="mc-title">再读拆解原理</h3>
            <p>
              用生活里的类比讲清机制，再给出真正的那条公式。每个符号都对应刚才你在实验里拧过的那只旋钮，不堆术语。
            </p>
            <span className="mc-tag">
              <Layers size={12} /> 直觉 · 公式 · 类比 · 误区
            </span>
          </div>
          <div className="method-card">
            <div className="mc-visual">
              <div className="mc-viz-pulse" aria-hidden="true">
                <i style={{ animationDelay: '0s' }} />
                <i style={{ animationDelay: '.25s', background: 'var(--signal)' }} />
                <i style={{ animationDelay: '.5s', background: 'var(--teal)' }} />
                <i style={{ animationDelay: '.75s', background: 'var(--cobalt)' }} />
              </div>
            </div>
            <div className="mc-num">03</div>
            <h3 className="mc-title">用小测钉牢它</h3>
            <p>
              每章末尾两道小题，答错立刻解释；再带走三句话。下次看到新闻里的“RLHF”“上下文窗口”，你会知道它到底在说什么。
            </p>
            <span className="mc-tag">
              <FlaskConical size={12} /> 60 道即时反馈小测
            </span>
          </div>
        </div>
      </section>

      <section className="home-cta-band">
        <div className="hcb-text">
          <div className="eyebrow" style={{ color: 'var(--signal)', marginBottom: 10 }}>
            <Sparkles size={13} /> START SMALL
          </div>
          <h2>所有智能，都从一颗小小的神经元开始。</h2>
          <p>
            第 01 个实验只需要你拖动三根滑杆，就能让一个神经元学会 AND、OR，甚至看懂它为什么学不会 XOR。
          </p>
        </div>
        <div className="hcb-actions">
          <a className="btn btn-on-dark" href="#/ch/01">
            <PlayCircle size={17} /> 进入第 01 个实验
          </a>
          <button type="button" className="btn btn-outline-dark" onClick={onRandom}>
            <Shuffle size={16} /> 随机探索
          </button>
        </div>
      </section>

      <footer className="site-footer">
        <div>
          <div className="sf-brand">
            <BrandMark /> AI 内景 · INSIDE AI
          </div>
          <p style={{ marginTop: 8, maxWidth: 420, lineHeight: 1.7 }}>
            30 个可以亲手拆开的智能原理。所有演示均在浏览器本地实时计算，不上传任何数据。
          </p>
        </div>
        <div className="sf-meta">
          <div className="mono">FROM A SINGLE NEURON TO AN AGENT</div>
          <div>神经元 → 学习 → 架构 → 生成 → 训练 → 系统</div>
          <div style={{ color: 'var(--faint)', marginTop: 4 }}>{CHAPTERS.length} chapters · 6 acts · 100% interactive</div>
        </div>
      </footer>
    </div>
  );
}
