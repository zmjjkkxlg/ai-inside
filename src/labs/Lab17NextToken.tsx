import { useEffect, useMemo, useState } from 'react';
import { Dices, Eraser, Sparkles } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, StatTile } from '../components/lab-kit';
import { clamp, softmax, withAlpha } from '../lib/math';

type Cand = { t: string; logit: number };
type Dist = { tokens: string[]; cands: Cand[]; note: string };

const PRESETS: { key: string; label: string; dist: Dist }[] = [
  {
    key: 'p0',
    label: '床前明月光',
    dist: {
      tokens: ['床前', '明月', '光', '，', '疑是', '地上'],
      cands: [
        { t: '霜', logit: 4.2 },
        { t: '雪', logit: 2.0 },
        { t: '水', logit: 1.6 },
        { t: '沙', logit: 1.0 },
        { t: '冰', logit: 0.6 },
        { t: '光', logit: 0.2 },
      ],
      note: '“霜”遥遥领先，但模型并没有把其他可能性降为 0：在它脑子里，这依然是一个概率分布。',
    },
  },
  {
    key: 'p1',
    label: '今天天气真',
    dist: {
      tokens: ['今天', '天气', '真'],
      cands: [
        { t: '好', logit: 3.4 },
        { t: '不错', logit: 2.5 },
        { t: '热', logit: 1.9 },
        { t: '冷', logit: 1.3 },
        { t: '适合', logit: 1.0 },
        { t: '奇怪', logit: 0.7 },
      ],
      note: '“好”最可能，但拉高温度后，“不错”“热”“冷”都会有机会冒出来。',
    },
  },
  {
    key: 'p2',
    label: '人工智能正在改变',
    dist: {
      tokens: ['人工智能', '正在', '改变', '我们的'],
      cands: [
        { t: '生活', logit: 3.1 },
        { t: '世界', logit: 2.9 },
        { t: '工作', logit: 2.2 },
        { t: '未来', logit: 1.7 },
        { t: '方式', logit: 1.4 },
        { t: '学习', logit: 0.9 },
      ],
      note: '“生活”和“世界”几乎打平：概率不是“标准答案”，只是模型对下一个词的信念分布。',
    },
  },
  {
    key: 'p3',
    label: '小猫盯着碗里的',
    dist: {
      tokens: ['这只', '小猫', '一直', '盯着', '碗里的'],
      cands: [
        { t: '鱼', logit: 3.6 },
        { t: '猫粮', logit: 2.4 },
        { t: '食物', logit: 1.8 },
        { t: '牛奶', logit: 1.2 },
        { t: '水', logit: 0.8 },
        { t: '东西', logit: 0.4 },
      ],
      note: '上下文越具体，概率分布越集中；同样的机制，放在几千亿参数的模型里，就撑起了整段对话。',
    },
  },
];

function parseCustom(ctx: string, candRaw: string): Dist {
  const tokens = ctx.trim().split(/\s+/).filter(Boolean).slice(0, 12);
  const parts = candRaw
    .split(/[,，\n;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const cands: Cand[] = [];
  for (const part of parts) {
    const m = part.match(/^(.+?)\s*[:=：]\s*(\d+(?:\.\d+)?)$/);
    if (m) {
      const w = Math.max(0.05, Number(m[2]));
      cands.push({ t: m[1].trim(), logit: Math.log(w) });
    }
    if (cands.length >= 8) break;
  }
  if (!cands.length) {
    cands.push({ t: '好', logit: Math.log(5) }, { t: '不错', logit: Math.log(3) }, { t: '还行', logit: Math.log(2) });
  }
  return {
    tokens: tokens.length ? tokens : ['（请输入上文）'],
    cands,
    note: '自定义模式把权重 w 直接当作未归一化的概率：T=1、不过滤时，概率正比于你填的权重。',
  };
}

function pickIndex(probs: number[], r: number) {
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i];
    if (r < acc) return i;
  }
  return probs.length - 1;
}

export default function Lab17NextToken() {
  const [activeKey, setActiveKey] = useState('p0');
  const [temperature, setTemperature] = useState(0.8);
  const [topK, setTopK] = useState(8);
  const [topP, setTopP] = useState(0.95);
  const [customCtx, setCustomCtx] = useState('春天来了，');
  const [customCands, setCustomCands] = useState('花:5, 草:3, 风:2, 雨:1.5, 鸟:1');
  const [sampled, setSampled] = useState<{ idx: number; u: number; p: number; token: string } | null>(null);
  const [counts, setCounts] = useState<number[]>([]);
  const [draws, setDraws] = useState(0);

  const customDist = useMemo(() => parseCustom(customCtx, customCands), [customCtx, customCands]);
  const dist = activeKey === 'custom' ? customDist : PRESETS.find((p) => p.key === activeKey)!.dist;
  const n = dist.cands.length;
  const logits = dist.cands.map((c) => c.logit);
  const baseProbs = softmax(logits, 1);

  const kEff = clamp(topK, 1, n);
  const { finalProbs, order, kept } = useMemo(() => {
    const T = clamp(temperature, 0.05, 3);
    const tp = softmax(logits, T);
    const ord = tp.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
    const keptIdx: number[] = [];
    let cum = 0;
    for (let j = 0; j < Math.min(kEff, n); j++) {
      keptIdx.push(ord[j].i);
      cum += ord[j].p;
      if (cum >= topP - 1e-9) break;
    }
    const allowed = new Set(keptIdx);
    const filtered = tp.map((p, i) => (allowed.has(i) ? p : 0));
    const sum = filtered.reduce((a, b) => a + b, 0) || 1;
    const fp = filtered.map((p) => p / sum);
    return { finalProbs: fp, order: ord, kept: allowed };
  }, [logits.join(','), temperature, kEff, topP, n]);

  const entropy = -finalProbs.reduce((acc, p) => acc + (p > 1e-12 ? p * Math.log2(p) : 0), 0);
  const activeCount = finalProbs.filter((p) => p > 1e-9).length;
  const maxScale = Math.max(0.05, ...baseProbs, ...finalProbs);

  // reset histogram whenever distribution or filters change
  const paramKey = `${activeKey}|${temperature}|${kEff}|${topP}|${customCtx}|${customCands}`;
  useEffect(() => {
    setCounts(new Array(n).fill(0));
    setDraws(0);
    setSampled(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramKey, n]);

  const reset = () => {
    setActiveKey('p0');
    setTemperature(0.8);
    setTopK(8);
    setTopP(0.95);
    setCustomCtx('春天来了，');
    setCustomCands('花:5, 草:3, 风:2, 雨:1.5, 鸟:1');
    setCounts([]);
    setDraws(0);
    setSampled(null);
  };
  useLabReset(reset);

  const sampleOnce = () => {
    const r = Math.random();
    const idx = pickIndex(finalProbs, r);
    const arr = Array.from({ length: n }, (_, i) => counts[i] ?? 0);
    arr[idx] += 1;
    setCounts(arr);
    setDraws((d) => d + 1);
    setSampled({ idx, u: r, p: finalProbs[idx], token: dist.cands[idx].t });
  };

  const sampleMany = () => {
    const arr = Array.from({ length: n }, (_, i) => counts[i] ?? 0);
    let lastIdx = 0;
    let lastU = 0;
    let lastR = 0;
    for (let k = 0; k < 30; k++) {
      const r = Math.random();
      const idx = pickIndex(finalProbs, r);
      arr[idx] += 1;
      lastIdx = idx;
      lastR = r;
      lastU = r;
    }
    setCounts(arr);
    setDraws((d) => d + 30);
    setSampled({ idx: lastIdx, u: lastU, p: finalProbs[lastIdx], token: dist.cands[lastIdx].t });
    void lastR;
  };

  const clearCounts = () => {
    setCounts(new Array(n).fill(0));
    setDraws(0);
    setSampled(null);
  };

  const applyMode = (mode: 'strict' | 'balanced' | 'wild') => {
    if (mode === 'strict') {
      setTemperature(0.2);
      setTopK(1);
      setTopP(1);
    } else if (mode === 'balanced') {
      setTemperature(0.8);
      setTopK(8);
      setTopP(0.9);
    } else {
      setTemperature(1.6);
      setTopK(8);
      setTopP(1);
    }
  };

  // cumulative segments for roulette
  const segments = dist.cands
    .map((c, i) => ({ t: c.t, p: finalProbs[i], i }))
    .filter((s) => s.p > 1e-9);

  return (
    <LabFrame
      title="下一词概率实验室"
      hint="大语言模型每生成一个词，只做一件事：给所有候选词打分，再按概率抽一个。调温度、Top-k、Top-p，看分布怎样变形；按“抽取”掷一次骰子。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="nt-context">
            <div className="nt-context-row">
              <span className="nt-ctx-label">上文</span>
              {dist.tokens.map((t, i) => (
                <span key={i} className="nt-ctx-tok">
                  {t}
                </span>
              ))}
              <span className="nt-ctx-arrow">→</span>
              <span key={sampled ? `s-${draws}-${sampled.idx}` : 'empty'} className={`nt-slot ${sampled ? 'is-filled' : ''}`}>
                {sampled ? sampled.token : '下一个词？'}
              </span>
            </div>
            <div className="nt-context-sub">{dist.note}</div>
          </div>

          <div className="nt-chart">
            <div className="nt-chart-head">
              <span className="panel-title" style={{ margin: 0 }}>
                候选词概率分布 · <b>实心 = 过滤后实际用于抽取</b>
              </span>
              <span className="nt-legend">
                <i className="ghost" /> 原始概率
                <i className="solid" /> 调整后
              </span>
            </div>
            <div className="nt-bars">
              {dist.cands.map((c, i) => {
                const base = baseProbs[i];
                const p = finalProbs[i];
                const isSampled = sampled?.idx === i;
                return (
                  <div
                    key={c.t + i}
                    className={`nt-bar-col ${p <= 1e-9 ? 'is-filtered' : ''} ${isSampled ? 'is-sampled' : ''}`}
                    title={`${c.t}：原始概率 ${(base * 100).toFixed(1)}%，调整后 ${(p * 100).toFixed(1)}%`}
                  >
                    <div className="nt-bar-area">
                      <div className="nt-ghost" style={{ height: `${(base / maxScale) * 100}%` }}>
                        <span>{(base * 100).toFixed(0)}%</span>
                      </div>
                      <div className="nt-solid" style={{ height: `${(p / maxScale) * 100}%` }}>
                        {p > 0.045 && <span>{(p * 100).toFixed(0)}%</span>}
                      </div>
                      {draws > 0 && (counts[i] ?? 0) > 0 && <span className="nt-count-badge">×{counts[i]}</span>}
                    </div>
                    <div className="nt-bar-label">
                      <b>{c.t}</b>
                      <span>{p > 1e-9 ? `${(p * 100).toFixed(1)}%` : '已过滤'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="nt-roulette-wrap">
            <div className="nt-roulette-head">
              <span className="panel-title" style={{ margin: 0 }}>
                随机数轮盘 · <b>均匀随机数落在哪一段，就抽中哪个词</b>
              </span>
              <span className="nt-roulette-result">
                {sampled ? (
                  <>
                    抽中 <b>{sampled.token}</b> · 概率 {(sampled.p * 100).toFixed(1)}%
                  </>
                ) : (
                  '还没抽取：按一下“抽取下一个词”'
                )}
              </span>
            </div>
            <div className="nt-roulette">
              {segments.map((seg, k) => (
                <span
                  key={seg.i}
                  className={`nt-seg ${sampled?.idx === seg.i ? 'is-picked' : ''}`}
                  style={{
                    width: `${seg.p * 100}%`,
                    background: withAlpha(k % 2 === 0 ? '#ff7a4d' : '#ffb347', 0.22 + (k % 2 === 0 ? 0.12 : 0)),
                    borderRight: '1px solid rgba(8,12,19,0.6)',
                  }}
                >
                  {seg.p > 0.08 ? seg.t : ''}
                </span>
              ))}
              {sampled && <span className="nt-pointer" style={{ left: `${sampled.u * 100}%` }} />}
            </div>
            <div className="nt-roulette-scale">
              <span>0</span>
              <span>0.5</span>
              <span>1</span>
            </div>
          </div>

          <div className="nt-insights">
            <div className="nt-insight">
              <span>温度 T = {temperature.toFixed(2)}</span>
              <b>
                {temperature < 0.55
                  ? '分布很尖'
                  : temperature > 1.25
                    ? '分布被压平'
                    : '分布适中'}
              </b>
              <p>
                {temperature < 0.55
                  ? '高概率词几乎独吞全部机会，回答更稳定、更保守。'
                  : temperature > 1.25
                    ? '冷门词的概率被明显抬高，更有创意，也更容易跑偏。'
                    : '在“别胡说”和“有变化”之间相对平衡。'}
              </p>
            </div>
            <div className="nt-insight">
              <span>Top-k = {kEff >= n ? '不限制' : `前 ${kEff} 个`}</span>
              <b>{n} 个候选里留下 {kEff >= n ? n : kEff} 个</b>
              <p>
                {kEff >= n
                  ? '没有按名次砍尾巴，长尾里的低概率词仍保留机会（除非被 Top-p 截掉）。'
                  : `只允许概率最高的 ${kEff} 个词参与抽签，其余的全部清零。`}
              </p>
            </div>
            <div className="nt-insight">
              <span>Top-p = {(topP * 100).toFixed(0)}%</span>
              <b>实际保留 {activeCount} 个候选</b>
              <p>
                从高到低累加概率，达到 {Math.round(topP * 100)}% 就截断；分布越尖，留下的候选越少，分布越平则自动放宽。
              </p>
            </div>
          </div>
          <div className="lab-note">
            <b>概率的数学：</b>原始概率 pᵢ ∝ exp(zᵢ)，温度 T 把它变成 pᵢ ∝ exp(zᵢ / T) = pᵢ<sup>1/T</sup>。T &lt; 1 把分布“掐尖”（更确定），T &gt; 1 把分布压平（更意外）。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">上文 · 选一个场景</div>
            <div className="chip-row">
              {PRESETS.map((p) => (
                <button
                  type="button"
                  key={p.key}
                  className={`lab-chip ${activeKey === p.key ? 'is-active' : ''}`}
                  onClick={() => setActiveKey(p.key)}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                className={`lab-chip ${activeKey === 'custom' ? 'is-active' : ''}`}
                onClick={() => setActiveKey('custom')}
              >
                自定义
              </button>
            </div>
            {activeKey === 'custom' && (
              <div className="nt-custom">
                <label>
                  <span>上文（用空格分词）</span>
                  <input className="lab-input" value={customCtx} onChange={(e) => setCustomCtx(e.target.value)} placeholder="春天来了，" />
                </label>
                <label>
                  <span>候选词 : 权重（逗号或换行分隔）</span>
                  <textarea
                    className="lab-textarea"
                    rows={2}
                    value={customCands}
                    onChange={(e) => setCustomCands(e.target.value)}
                    placeholder="花:5, 草:3, 风:2"
                  />
                </label>
                <div className="lab-note">已解析 {customDist.cands.length} 个候选词（最多 8 个）；权重越大，原始概率越高。</div>
              </div>
            )}
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">抽样参数 · 三只旋钮</div>
            <div className="chip-row">
              <button type="button" className="lab-chip" onClick={() => applyMode('strict')}>严谨（几乎总选最高）</button>
              <button type="button" className="lab-chip" onClick={() => applyMode('balanced')}>平衡</button>
              <button type="button" className="lab-chip" onClick={() => applyMode('wild')}>天马行空</button>
            </div>
            <LabSlider
              label="温度 T（越低越保守，越高越有创意）"
              value={temperature}
              min={0.1}
              max={2}
              step={0.05}
              onChange={setTemperature}
              format={(v) => v.toFixed(2)}
            />
            <LabSlider
              label="Top-k：只在概率最高的 k 个词里抽"
              value={kEff}
              min={1}
              max={Math.max(1, n)}
              step={1}
              onChange={(v) => setTopK(v >= n ? 8 : v)}
              format={(v) => (v >= n ? '不限制' : `前 ${v} 个`)}
            />
            <LabSlider
              label="Top-p（核采样）：累计概率达到 p 就截断"
              value={topP}
              min={0.05}
              max={1}
              step={0.01}
              onChange={setTopP}
              format={(v) => `${(v * 100).toFixed(0)}%`}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">抽取下一个词</div>
            <div className="btn-row">
              <LabBtn variant="primary" onClick={sampleOnce}>
                <Dices size={14} /> 抽取下一个词
              </LabBtn>
              <LabBtn onClick={sampleMany}>
                <Sparkles size={13} /> 连抽 30 次
              </LabBtn>
              <LabBtn onClick={clearCounts}>
                <Eraser size={13} /> 清空记录
              </LabBtn>
            </div>
            <div className="stat-grid cols-3">
              <StatTile label="过滤后候选数" value={activeCount} sub={`共 ${n} 个候选`} />
              <StatTile label="分布熵（bit）" value={entropy.toFixed(2)} accent sub="越高越不确定" />
              <StatTile label="累计抽样次数" value={draws} sub={draws > 0 ? `最高频 ×${Math.max(...(counts.length ? counts : [0]))}` : '按一次试试'} />
            </div>
            <LabNote>
              <b>为什么要随机？</b>如果永远选概率最高的词（贪心），同一个问题每次都会得到一模一样的回答；温度 + Top-k / Top-p 在“别胡说”和“有变化”之间调平衡。下一页把解码策略放到一棵树上看得更清楚。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
