import { useMemo, useState } from 'react';
import { Dices } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, withAlpha } from '../lib/math';

type Strategy = 'greedy' | 'beam' | 'sample';
type Choice = { t: string; p: number };

const SUBJECTS: Choice[] = [
  { t: '小猫', p: 0.45 },
  { t: '小狗', p: 0.35 },
  { t: '男孩', p: 0.2 },
];

const TRANS: Record<string, Choice[]> = {
  小猫: [
    { t: '安静地', p: 0.45 },
    { t: '开心地', p: 0.4 },
    { t: '慢慢地', p: 0.15 },
  ],
  小狗: [
    { t: '开心地', p: 0.5 },
    { t: '安静地', p: 0.3 },
    { t: '慢慢地', p: 0.2 },
  ],
  男孩: [
    { t: '开心地', p: 0.45 },
    { t: '慢慢地', p: 0.35 },
    { t: '安静地', p: 0.2 },
  ],
  安静地: [
    { t: '睡觉', p: 0.5 },
    { t: '吃鱼', p: 0.3 },
    { t: '追蝴蝶', p: 0.2 },
  ],
  开心地: [
    { t: '追蝴蝶', p: 0.65 },
    { t: '吃鱼', p: 0.2 },
    { t: '睡觉', p: 0.15 },
  ],
  慢慢地: [
    { t: '吃鱼', p: 0.4 },
    { t: '追蝴蝶', p: 0.35 },
    { t: '睡觉', p: 0.25 },
  ],
};

type SeqInfo = { tokens: [string, string, string]; prob: number; key: string; s: number; a: number; c: number };

// all 27 complete sequences (3 subjects x 3 adverbs x 3 actions)
const ALL_SEQS: SeqInfo[] = (() => {
  const list: SeqInfo[] = [];
  SUBJECTS.forEach((sub, s) => {
    TRANS[sub.t].forEach((adv, a) => {
      TRANS[adv.t].forEach((act, c) => {
        list.push({
          tokens: [sub.t, adv.t, act.t],
          prob: sub.p * adv.p * act.p,
          key: `${sub.t}|${adv.t}|${act.t}`,
          s,
          a,
          c,
        });
      });
    });
  });
  return list;
})();

// displayed tree: 3 subjects x top-2 adverbs x top-2 actions = 12 leaves
type Leaf = {
  s: number;
  a: number;
  c: number;
  subj: string;
  adv: string;
  act: string;
  key: string;
  prob: number;
  leafIndex: number;
};

const LEAVES: Leaf[] = (() => {
  const list: Leaf[] = [];
  let idx = 0;
  SUBJECTS.forEach((sub, s) => {
    const advs = TRANS[sub.t].slice(0, 2);
    advs.forEach((adv, a) => {
      const acts = TRANS[adv.t].slice(0, 2);
      acts.forEach((act, c) => {
        list.push({
          s,
          a,
          c,
          subj: sub.t,
          adv: adv.t,
          act: act.t,
          key: `${sub.t}|${adv.t}|${act.t}`,
          prob: sub.p * adv.p * act.p,
          leafIndex: idx++,
        });
      });
    });
  });
  return list;
})();

const LEAF_BY_KEY = new Map(LEAVES.map((l) => [l.key, l]));
const SORTED_SEQS = [...ALL_SEQS].sort((a, b) => b.prob - a.prob);

const GREEDY_PATH = (() => {
  const steps: { options: Choice[]; picked: Choice; cond: string }[] = [];
  const sub = [...SUBJECTS].sort((a, b) => b.p - a.p)[0];
  steps.push({ options: SUBJECTS, picked: sub, cond: '第 1 个词：<s> → 主语' });
  const advs = TRANS[sub.t];
  const adv = [...advs].sort((a, b) => b.p - a.p)[0];
  steps.push({ options: advs, picked: adv, cond: `第 2 个词：已知「${sub.t}」→ 状语` });
  const acts = TRANS[adv.t];
  const act = [...acts].sort((a, b) => b.p - a.p)[0];
  steps.push({ options: acts, picked: act, cond: `第 3 个词：已知「${adv.t}」→ 动作` });
  const key = `${sub.t}|${adv.t}|${act.t}`;
  return { sub, adv, act, key, prob: sub.p * adv.p * act.p, steps };
})();

function greedyOfProbs(probs: number[]) {
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
  return best;
}

function adjustedProbs(choices: Choice[], T: number, topK: number, topP: number) {
  const n = choices.length;
  const scaled = choices.map((c) => Math.pow(c.p, 1 / Math.max(0.05, T)));
  const sum = scaled.reduce((a, b) => a + b, 0) || 1;
  const norm = scaled.map((v) => v / sum);
  const order = norm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const kept: number[] = [];
  let cum = 0;
  for (let j = 0; j < Math.min(topK, n); j++) {
    kept.push(order[j].i);
    cum += order[j].p;
    if (cum >= topP - 1e-9) break;
  }
  const out = new Array(n).fill(0);
  let s = 0;
  kept.forEach((i) => {
    out[i] = norm[i];
    s += norm[i];
  });
  return out.map((v) => v / (s || 1));
}

function pick(probs: number[], r: number) {
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i];
    if (r < acc) return i;
  }
  return probs.length - 1;
}

function cubicAt(p0: number[], p1: number[], p2: number[], p3: number[], t: number) {
  const mt = 1 - t;
  return [
    mt ** 3 * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t ** 3 * p3[0],
    mt ** 3 * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t ** 3 * p3[1],
  ];
}

const STRAT_COLOR: Record<Strategy, string> = { greedy: '#ff8a5c', beam: '#7ea4ff', sample: '#c4f26b' };
const STRAT_LABEL: Record<Strategy, string> = { greedy: '贪心解码 Greedy', beam: '束搜索 Beam Search', sample: '随机采样 Sampling' };

export default function Lab20Decoding() {
  const [strategy, setStrategy] = useState<Strategy>('beam');
  const [beamK, setBeamK] = useState(2);
  const [temperature, setTemperature] = useState(0.9);
  const [topK, setTopK] = useState(3);
  const [topP, setTopP] = useState(0.95);
  const [seed, setSeed] = useState(1);

  const reset = () => {
    setStrategy('beam');
    setBeamK(2);
    setTemperature(0.9);
    setTopK(3);
    setTopP(0.95);
    setSeed(1);
  };
  useLabReset(reset);

  // beam results
  const beamResults = useMemo(() => SORTED_SEQS.slice(0, beamK), [beamK]);

  // sampling rollouts (200 samples)
  const sampleData = useMemo(() => {
    const rng = mulberry32(seed * 7919 + 31);
    const counts = new Map<string, number>();
    const N = 200;
    for (let r = 0; r < N; r++) {
      // step 1: subject
      const pSub = adjustedProbs(SUBJECTS, temperature, topK, topP);
      const sub = SUBJECTS[pick(pSub, rng())].t;
      // step 2: adverb
      const advChoices = TRANS[sub];
      const pAdv = adjustedProbs(advChoices, temperature, topK, topP);
      const adv = advChoices[pick(pAdv, rng())].t;
      // step 3: action
      const actChoices = TRANS[adv];
      const pAct = adjustedProbs(actChoices, temperature, topK, topP);
      const act = actChoices[pick(pAct, rng())].t;
      const key = `${sub}|${adv}|${act}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const list = [...counts.entries()]
      .map(([key, count]) => {
        const info = ALL_SEQS.find((s) => s.key === key)!;
        return { key, count, tokens: info.tokens, prob: info.prob, share: count / N };
      })
      .sort((a, b) => b.count - a.count || b.prob - a.prob);
    return { list, total: N };
  }, [temperature, topK, topP, seed]);

  // highlight map: leafKey -> weight [0..1]
  const highlight = useMemo(() => {
    const map = new Map<string, number>();
    if (strategy === 'greedy') {
      map.set(GREEDY_PATH.key, 1);
    } else if (strategy === 'beam') {
      beamResults.forEach((r, i) => map.set(r.key, 1 - i * 0.14));
    } else {
      const top = sampleData.list[0];
      if (top) map.set(top.key, Math.max(0.4, top.share / Math.max(0.01, sampleData.list[0].share)));
    }
    return map;
  }, [strategy, beamResults, sampleData]);

  const leafInTree = (key: string) => LEAF_BY_KEY.get(key);

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const color = STRAT_COLOR[strategy];
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const ox = Math.max(0, (w - 600) / 2);
    const yTop = 46;
    const yBot = h - 26;
    const leafGap = (yBot - yTop) / (LEAVES.length - 1);
    const leafY = (i: number) => yTop + i * leafGap;

    // header
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('解码树 · 3 步 × 每步 3 个候选（展示每层概率最高的 2 条分支）', 14, 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(STRAT_LABEL[strategy], w - 14, 12);

    const cols = [34, 152, 312, 486];
    const widths = [42, 58, 62, 66];
    const nodeH = 24;

    // node y positions
    const subjY = (s: number) => {
      const ls = LEAVES.filter((l) => l.s === s);
      return (leafY(ls[0].leafIndex) + leafY(ls[ls.length - 1].leafIndex)) / 2;
    };
    const advKeyOf = (s: number, a: number) => `${s}-${a}`;
    const advY = (s: number, a: number) => {
      const ls = LEAVES.filter((l) => l.s === s && l.a === a);
      return (leafY(ls[0].leafIndex) + leafY(ls[ls.length - 1].leafIndex)) / 2;
    };
    const rootY = (subjY(0) + subjY(1) + subjY(2)) / 3;

    // highlight weights on nodes & edges
    const nodeW = new Map<string, number>();
    const edgeW = new Map<string, number>();
    highlight.forEach((w, key) => {
      const leaf = LEAF_BY_KEY.get(key);
      if (!leaf) return;
      const bump = (m: Map<string, number>, k: string) => m.set(k, Math.max(m.get(k) || 0, w));
      bump(nodeW, `l:${key}`);
      bump(nodeW, `a:${leaf.s}-${leaf.a}`);
      bump(nodeW, `s:${leaf.s}`);
      bump(nodeW, 'r');
      bump(edgeW, `r-s${leaf.s}`);
      bump(edgeW, `s${leaf.s}-a${leaf.s}-${leaf.a}`);
      bump(edgeW, `a${leaf.s}-${leaf.a}-${key}`);
    });

    type EdgeDraw = { p: number[][]; w: number };
    const edgeDraws: EdgeDraw[] = [];
    const bez = (x0: number, y0: number, x1: number, y1: number) => {
      const dx = Math.max(24, (x1 - x0) * 0.45);
      return [
        [x0, y0],
        [x0 + dx, y0],
        [x1 - dx, y1],
        [x1, y1],
      ];
    };

    // root -> subjects
    SUBJECTS.forEach((sub, s) => {
      const p = bez(ox + cols[0] + widths[0] / 2, rootY, ox + cols[1] - widths[1] / 2, subjY(s));
      edgeDraws.push({ p, w: edgeW.get(`r-s${s}`) || 0 });
    });
    // subjects -> adverbs (display top 2)
    SUBJECTS.forEach((sub, s) => {
      const advs = TRANS[sub.t].slice(0, 2);
      advs.forEach((adv, a) => {
        const p = bez(ox + cols[1] + widths[1] / 2, subjY(s), ox + cols[2] - widths[2] / 2, advY(s, a));
        edgeDraws.push({ p, w: edgeW.get(`s${s}-a${s}-${a}`) || 0 });
      });
    });
    // adverbs -> leaves
    LEAVES.forEach((leaf) => {
      const p = bez(ox + cols[2] + widths[2] / 2, advY(leaf.s, leaf.a), ox + cols[3] - widths[3] / 2, leafY(leaf.leafIndex));
      edgeDraws.push({ p, w: edgeW.get(`a${leaf.s}-${leaf.a}-${leaf.key}`) || 0 });
    });

    // draw edges
    edgeDraws.forEach((e, idx) => {
      const active = e.w > 0.01;
      ctx.strokeStyle = active ? withAlpha(color, 0.22 + e.w * 0.78) : 'rgba(243,240,230,0.10)';
      ctx.lineWidth = active ? 1.4 + e.w * 2.6 : 1.1;
      ctx.beginPath();
      ctx.moveTo(e.p[0][0], e.p[0][1]);
      ctx.bezierCurveTo(e.p[1][0], e.p[1][1], e.p[2][0], e.p[2][1], e.p[3][0], e.p[3][1]);
      ctx.stroke();
      if (active) {
        const u = (t * 0.42 + idx * 0.07) % 1;
        const [px, py] = cubicAt(e.p[0], e.p[1], e.p[2], e.p[3], u);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // chip helper
    const chip = (cx: number, cy: number, cw: number, text: string, wgt: number, forceActive = false) => {
      const active = forceActive || wgt > 0.01;
      ctx.save();
      if (active) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 12 * Math.max(0.35, wgt);
      }
      ctx.fillStyle = active ? '#1b2233' : '#0f1623';
      roundRect(ctx, cx - cw / 2, cy - nodeH / 2, cw, nodeH, 9);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = active ? withAlpha(color, 0.55 + 0.45 * Math.max(wgt, forceActive ? 1 : 0)) : 'rgba(243,240,230,0.14)';
      ctx.lineWidth = active ? 1.8 : 1;
      roundRect(ctx, cx - cw / 2, cy - nodeH / 2, cw, nodeH, 9);
      ctx.stroke();
      ctx.fillStyle = active ? '#ffffff' : '#aab2c0';
      ctx.font = `${active ? 700 : 500} 12px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, cy + 0.5);
    };

    // nodes
    chip(ox + cols[0], rootY, widths[0], '<s>', nodeW.get('r') || 0, nodeW.has('r'));
    SUBJECTS.forEach((sub, s) => {
      chip(ox + cols[1], subjY(s), widths[1], sub.t, nodeW.get(`s:${s}`) || 0);
    });
    SUBJECTS.forEach((sub, s) => {
      const advs = TRANS[sub.t].slice(0, 2);
      advs.forEach((adv, a) => {
        chip(ox + cols[2], advY(s, a), widths[2], adv.t, nodeW.get(`a:${s}-${a}`) || 0);
      });
    });
    LEAVES.forEach((leaf) => {
      const cy = leafY(leaf.leafIndex);
      const wgt = nodeW.get(`l:${leaf.key}`) || 0;
      chip(ox + cols[3], cy, widths[3], leaf.act, wgt);
      // probability text
      const active = wgt > 0.01;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `${active ? 700 : 500} 10px "JetBrains Mono Variable", monospace`;
      ctx.fillStyle = active ? color : '#7d8797';
      ctx.fillText(`${(leaf.prob * 100).toFixed(1)}%`, ox + cols[3] + widths[3] / 2 + 8, cy + 0.5);
    });
  };

  const ref = useCanvas(draw, [strategy, beamK, highlight, sampleData], true);

  const greedyTop = GREEDY_PATH;
  const bestBeam = beamResults[0];
  const sampleTop = sampleData.list[0];

  return (
    <LabFrame
      title="生成策略驾驶舱"
      hint="同一棵概率树，三种走法。切到“束搜索”看它如何放弃眼前的 45%、找到总分更高的句子；切到“采样”，调温度与 Top-k/Top-p，再抽 200 条看看会写出什么。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box dec-box" style={{ height: 438 }}>
            <div className="dec-inner">
              <canvas ref={ref} aria-label="语言模型解码树与三种解码策略对比" />
            </div>
          </div>
          <div className="lab-legend">
            <span className="legend-item">
              <i style={{ background: 'rgba(243,240,230,0.25)' }} /> 未选中的分支
            </span>
            <span className="legend-item">
              <i style={{ background: STRAT_COLOR[strategy] }} /> 当前策略选中的路径（越亮权重越高）
            </span>
            <span className="legend-item">
              <i style={{ background: '#7d8797' }} /> 叶子右侧 = 这句话的联合概率
            </span>
          </div>
          <div className="lab-note">
            <b>这棵小模型怎么读：</b>先选主语（3 选 1），再根据主语选状语（3 选 1），再根据状语选动作（3 选 1）。整句话的概率 = 三步条件概率相乘。
            例如「小猫 开心地 追蝴蝶」= 0.45 × 0.40 × 0.65 = 0.117。「.」省略不影响比较。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">解码策略</div>
            <LabSegmented
              options={[
                { value: 'greedy', label: '贪心' },
                { value: 'beam', label: '束搜索' },
                { value: 'sample', label: '随机采样' },
              ]}
              value={strategy}
              onChange={setStrategy}
            />
            <div className="lab-note">
              {strategy === 'greedy' && '每一步只看当前概率最高的那一个词，绝不回头。快、确定，但目光短浅。'}
              {strategy === 'beam' && '每一步同时保留总概率最高的 k 条完整前缀，最后从这 k 条里选出总分最高的一句——用 k 倍计算换取“不后悔”。'}
              {strategy === 'sample' && '每一步按调整后的概率随机抽一个词。温度、Top-k、Top-p 决定分布被削得多尖、多平；同一问题每次结果都可能不同。'}
            </div>
          </div>

          {strategy === 'greedy' && (
            <div className="ctl-group">
              <div className="ctl-group-title">贪心逐步选择 · 每一步都拿局部第一</div>
              <div className="dec-steps">
                {greedyTop.steps.map((st, i) => (
                  <div className="dec-step" key={i}>
                    <div className="dec-step-cond">{st.cond}</div>
                    <div className="dec-step-options">
                      {[...st.options]
                        .sort((a, b) => b.p - a.p)
                        .map((o) => (
                          <span key={o.t} className={`dec-opt ${o.t === st.picked.t ? 'is-picked' : ''}`}>
                            {o.t} <b>{(o.p * 100).toFixed(0)}%</b>
                          </span>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="dec-result-card is-greedy">
                <div className="drc-kicker">贪心写出的句子</div>
                <div className="drc-sentence">{`${greedyTop.sub.t} ${greedyTop.adv.t} ${greedyTop.act.t}。`}</div>
                <div className="drc-metric">
                  联合概率 <b>{(greedyTop.prob * 100).toFixed(2)}%</b>
                </div>
              </div>
              <LabNote>
                <b>发现了什么？</b>第 2 步它选了「安静地」(45%)，放弃了「开心地」(40%)；可「开心地」后面跟着高概率的「追蝴蝶」(65%)，整句话反而更值。切到“束搜索 k=2”对比一下。
              </LabNote>
            </div>
          )}

          {strategy === 'beam' && (
            <div className="ctl-group">
              <div className="ctl-group-title">束搜索 · 保留 k 条最有希望的候选</div>
              <LabSlider label="束宽 k（每一步保留几条完整前缀）" value={beamK} min={1} max={4} step={1} onChange={setBeamK} format={(v) => `k = ${v}`} />
              <div className="dec-results">
                {beamResults.map((r, i) => (
                  <div key={r.key} className={`dec-res ${i === 0 ? 'is-best' : ''}`}>
                    <span className="dr-rank">{i + 1}</span>
                    <span className="dr-sentence">{`${r.tokens[0]} ${r.tokens[1]} ${r.tokens[2]}`}</span>
                    <span className="dr-bar">
                      <i style={{ width: `${(r.prob / bestBeam.prob) * 100}%` }} />
                    </span>
                    <b>{(r.prob * 100).toFixed(2)}%</b>
                  </div>
                ))}
              </div>
              <div className="dec-result-card is-beam">
                <div className="drc-kicker">束搜索（k = {beamK}）的最终选择</div>
                <div className="drc-sentence">{`${bestBeam.tokens[0]} ${bestBeam.tokens[1]} ${bestBeam.tokens[2]}。`}</div>
                <div className="drc-metric">
                  联合概率 <b>{(bestBeam.prob * 100).toFixed(2)}%</b>
                  <span>
                    {' '}
                    · 贪心只有 {(greedyTop.prob * 100).toFixed(2)}%
                  </span>
                </div>
              </div>
              <div className="stat-grid">
                <StatTile label="束宽 k" value={beamK} sub="保留的候选数" />
                <StatTile label="找到的句子概率" value={`${(bestBeam.prob * 100).toFixed(2)}%`} accent />
                <StatTile label="比贪心高" value={`+${(((bestBeam.prob - greedyTop.prob) / greedyTop.prob) * 100).toFixed(1)}%`} />
              </div>
              <LabNote>
                k = 1 时束搜索就退化成贪心。把 k 从 1 拖到 4：k = 2 已经找到了 11.7% 的句子；继续加大 k 计算量翻倍，但未必继续变好。真实模型词表有 10 万，束搜索通常只在翻译、语音等需要“稳妥输出”的场景使用。
              </LabNote>
            </div>
          )}

          {strategy === 'sample' && (
            <div className="ctl-group">
              <div className="ctl-group-title">采样参数 · 给冷门词留点机会</div>
              <LabSlider label="温度 T（越低越接近贪心，越高越平均）" value={temperature} min={0.2} max={2} step={0.05} onChange={setTemperature} format={(v) => v.toFixed(2)} />
              <LabSlider
                label="Top-k：每步只在概率最高的 k 个词里抽"
                value={Math.min(topK, 3)}
                min={1}
                max={3}
                step={1}
                onChange={setTopK}
                format={(v) => (v >= 3 ? '不限制' : `前 ${v} 个`)}
              />
              <LabSlider label="Top-p（核采样）：累计概率达到 p 就截断" value={topP} min={0.2} max={1} step={0.02} onChange={setTopP} format={(v) => `${(v * 100).toFixed(0)}%`} />
              <div className="btn-row">
                <LabBtn onClick={() => setSeed((v) => v + 1)}>
                  <Dices size={14} /> 再抽 200 条（第 {seed} 轮）
                </LabBtn>
              </div>
              <div className="dec-results">
                {sampleData.list.slice(0, 4).map((s, i) => (
                  <div key={s.key} className={`dec-res is-sample ${i === 0 ? 'is-best' : ''}`}>
                    <span className="dr-rank">{i + 1}</span>
                    <span className="dr-sentence">{`${s.tokens[0]} ${s.tokens[1]} ${s.tokens[2]}`}</span>
                    <span className="dr-bar">
                      <i style={{ width: `${(s.count / Math.max(1, sampleTop.count)) * 100}%` }} />
                    </span>
                    <b>
                      {s.count} 条 · {(s.share * 100).toFixed(1)}%
                    </b>
                  </div>
                ))}
              </div>
              <div className="dec-result-card is-sample">
                <div className="drc-kicker">抽 200 条里出现最多的是</div>
                <div className="drc-sentence">{`${sampleTop.tokens[0]} ${sampleTop.tokens[1]} ${sampleTop.tokens[2]}。`}</div>
                <div className="drc-metric">
                  {sampleTop.count} / 200 条 · 占 {(sampleTop.share * 100).toFixed(1)}% · 理论概率 {(sampleTop.prob * 100).toFixed(2)}%
                </div>
              </div>
              <LabNote>
                <b>抽样的代价与魅力：</b>温度调到 0.2、Top-k = 1 时，几乎每次都回到贪心那一句；温度调到 1.6，连「小狗 安静地 追蝴蝶」这种低概率组合也会冒出来——多样性增加，但胡说八道的风险也上升。聊天模型通常把温度放在 0.6～1.0、配合 Top-p 使用。
              </LabNote>
            </div>
          )}
        </div>
      </div>
    </LabFrame>
  );
}
