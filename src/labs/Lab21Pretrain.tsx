import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RefreshCw, Shuffle, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, softmax, withAlpha } from '../lib/math';

const CORPORA = [
  {
    key: 'spring',
    label: '春天',
    text: '春天来了，小草从泥土里钻出来，柳树发出嫩芽，桃花开了。春风轻轻吹过田野，燕子从南方飞回来，溪水唱着歌向前流去。孩子们在草地上奔跑，笑声传得很远。春天真美啊，万物都在生长。',
  },
  {
    key: 'ai',
    label: '人工智能',
    text: '人工智能正在改变世界。机器从大量数据中学习规律，然后预测下一个词。它读过的书越多，学到的知识越丰富。训练需要数据、算力和时间，也需要不断调整参数，让错误越来越少。',
  },
  {
    key: 'stars',
    label: '星星',
    text: '夜空中的星星为什么会发光？因为它们的核心在不停地进行核聚变，把氢变成氦，同时释放出巨大的能量。光穿过漫长的宇宙来到地球，我们才看见了点点星光。',
  },
];

type Data = { chars: string[]; vocab: string[]; map: Map<string, number>; ids: number[] };

function buildData(text: string): Data {
  const chars = Array.from(text);
  const vocab = Array.from(new Set(chars));
  const map = new Map<string, number>();
  vocab.forEach((c, i) => map.set(c, i));
  const ids = chars.map((c) => map.get(c)!);
  return { chars, vocab, map, ids };
}

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function initModel(V: number, seed = 7) {
  const rng = mulberry32(seed * 131 + V);
  const W = new Float32Array(V * V);
  const b = new Float32Array(V);
  for (let i = 0; i < W.length; i++) W[i] = gauss(rng) * 0.12;
  return { W, b };
}

function trainEpoch(data: Data, W: Float32Array, b: Float32Array, lr: number) {
  const V = data.vocab.length;
  const ids = data.ids;
  const N = ids.length - 1;
  const gW = new Float32Array(V * V);
  const gB = new Float32Array(V);
  const counts = new Float32Array(V);
  let loss = 0;
  const logits = new Array<number>(V);
  for (let i = 0; i < N; i++) {
    const c = ids[i];
    const t = ids[i + 1];
    counts[c] += 1;
    const off = c * V;
    let m = -Infinity;
    for (let j = 0; j < V; j++) {
      const z = W[off + j] + b[j];
      logits[j] = z;
      if (z > m) m = z;
    }
    let sum = 0;
    for (let j = 0; j < V; j++) {
      logits[j] = Math.exp(logits[j] - m);
      sum += logits[j];
    }
    loss += Math.log(sum) - (W[off + t] + b[t] - m);
    for (let j = 0; j < V; j++) {
      const p = logits[j] / sum;
      const g = p - (j === t ? 1 : 0);
      gW[off + j] += g;
      gB[j] += g;
    }
  }
  // 按上文分组的平均梯度：每个上文行按自己出现的次数归一化，学得更快也更稳
  for (let c = 0; c < V; c++) {
    const cnt = counts[c];
    if (cnt <= 0) continue;
    const sc = lr / cnt;
    const off = c * V;
    for (let j = 0; j < V; j++) W[off + j] -= sc * gW[off + j];
  }
  const scB = lr / Math.max(1, N);
  for (let j = 0; j < V; j++) b[j] -= scB * gB[j];
  return loss / N;
}

function sampleText(data: Data, W: Float32Array, b: Float32Array, seed: number, startChar: string) {
  const V = data.vocab.length;
  const rng = mulberry32(seed * 9173 + 5);
  let c = data.map.get(startChar) ?? 0;
  const out: string[] = [data.vocab[c]];
  for (let step = 0; step < 38; step++) {
    const logits = new Array<number>(V);
    for (let j = 0; j < V; j++) logits[j] = W[c * V + j] + b[j];
    const probs = softmax(logits, 0.72);
    const r = rng();
    let acc = 0;
    let pick = V - 1;
    for (let j = 0; j < V; j++) {
      acc += probs[j];
      if (r < acc) {
        pick = j;
        break;
      }
    }
    c = pick;
    out.push(data.vocab[c]);
  }
  return out.join('');
}

// ===== scaling law calculator =====
const PARAMS = [0.1e9, 1e9, 7e9, 70e9, 405e9];
const DATA_TOKENS = [20e9, 50e9, 100e9, 200e9, 500e9, 1e12, 2e12, 5e12, 10e12];
const DATA_LABEL = ['200 亿', '500 亿', '1000 亿', '2000 亿', '5000 亿', '1 万亿', '2 万亿', '5 万亿', '10 万亿'];

function fmtBig(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  const exp = Math.floor(Math.log10(n));
  const mant = n / Math.pow(10, exp);
  const sup = String(exp).replace(/[0-9]/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);
  return `${mant.toFixed(2)} × 10${sup}`;
}

export default function Lab21Pretrain() {
  const [corpusKey, setCorpusKey] = useState('spring');
  const [lr, setLr] = useState(0.6);
  const [targetEpochs, setTargetEpochs] = useState(60);
  const [epoch, setEpoch] = useState(0);
  const [loss, setLoss] = useState(0);
  const [version, setVersion] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [contextChar, setContextChar] = useState('');
  const [sampleSeed, setSampleSeed] = useState(1);
  const [sample, setSample] = useState('');

  const [pIdx, setPIdx] = useState(2);
  const [dIdx, setDIdx] = useState(6);

  const dataRef = useRef<Data>(buildData(CORPORA[0].text));
  const WRef = useRef<Float32Array>(new Float32Array(0));
  const bRef = useRef<Float32Array>(new Float32Array(0));
  const histRef = useRef<number[]>([]);
  const epochRef = useRef(0);
  const lrRef = useRef(lr);
  const targetRef = useRef(targetEpochs);
  const seedRef = useRef(sampleSeed);
  const ctxRef = useRef(contextChar);
  lrRef.current = lr;
  targetRef.current = targetEpochs;
  seedRef.current = sampleSeed;
  ctxRef.current = contextChar;

  const corpus = CORPORA.find((c) => c.key === corpusKey)!;
  const V = dataRef.current.vocab.length;
  const baseline = Math.log(Math.max(2, V));

  const resetModel = (text: string) => {
    const data = buildData(text);
    dataRef.current = data;
    const m = initModel(data.vocab.length);
    WRef.current = m.W;
    bRef.current = m.b;
    const initLoss = Math.log(data.vocab.length);
    histRef.current = [initLoss];
    epochRef.current = 0;
    const firstChar = data.vocab[0];
    setEpoch(0);
    setLoss(initLoss);
    setContextChar(firstChar);
    setSample(sampleText(data, m.W, m.b, seedRef.current, firstChar));
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    resetModel(corpus.text);
    setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corpusKey]);

  useEffect(() => {
    setSample(sampleText(dataRef.current, WRef.current, bRef.current, sampleSeed, ctxRef.current || dataRef.current.vocab[0]));
    setVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleSeed]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      if (epochRef.current >= targetRef.current) {
        setPlaying(false);
        return;
      }
      const data = dataRef.current;
      const L = trainEpoch(data, WRef.current, bRef.current, lrRef.current);
      epochRef.current += 1;
      histRef.current.push(L);
      if (histRef.current.length > 220) histRef.current.shift();
      setEpoch(epochRef.current);
      setLoss(L);
      setSample(sampleText(data, WRef.current, bRef.current, seedRef.current, ctxRef.current || data.vocab[0]));
      setVersion((v) => v + 1);
    }, 52);
    return () => clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (playing && epoch >= targetEpochs) setPlaying(false);
  }, [playing, epoch, targetEpochs]);

  const resetAll = () => {
    setCorpusKey('spring');
    setLr(0.6);
    setTargetEpochs(60);
    setSampleSeed(1);
    setPlaying(false);
    resetModel(CORPORA[0].text);
    // ensure after corpusKey state applies, effect re-inits cleanly
  };
  useLabReset(resetAll);

  const stepEpochs = (n: number) => {
    const data = dataRef.current;
    let L = loss;
    for (let i = 0; i < n && epochRef.current < targetRef.current; i++) {
      L = trainEpoch(data, WRef.current, bRef.current, lrRef.current);
      epochRef.current += 1;
      histRef.current.push(L);
      if (histRef.current.length > 220) histRef.current.shift();
    }
    setEpoch(epochRef.current);
    setLoss(L);
    setSample(sampleText(data, WRef.current, bRef.current, seedRef.current, ctxRef.current || data.vocab[0]));
    setVersion((v) => v + 1);
  };

  // top-5 next char predictions for selected context
  const topPreds = useMemo(() => {
    const data = dataRef.current;
    const vv = data.vocab.length;
    const c = data.map.get(contextChar) ?? 0;
    const logits = Array.from({ length: vv }, (_, j) => WRef.current[c * vv + j] + bRef.current[j]);
    const probs = softmax(logits, 1);
    return probs
      .map((p, j) => ({ ch: data.vocab[j], p }))
      .sort((a, b) => b.p - a.p)
      .slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextChar, version, corpusKey]);

  const lossRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);
      const padL = 38;
      const padR = 16;
      const padT = 16;
      const padB = 26;
      const pw = w - padL - padR;
      const ph = h - padT - padB;
      const hist = histRef.current;
      const yMax = Math.max(baseline * 1.12, ...hist) * 1.05;
      const X = (ep: number) => padL + clamp(ep / Math.max(1, targetEpochs), 0, 1) * pw;
      const Y = (v: number) => padT + ph - (v / yMax) * ph;

      // grid & labels
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= 3; i++) {
        const val = (yMax * i) / 3;
        const y = Y(val);
        ctx.strokeStyle = 'rgba(243,240,230,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillStyle = '#818b9c';
        ctx.fillText(val.toFixed(1), padL - 6, y);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
        ctx.fillStyle = '#818b9c';
        ctx.fillText(String(Math.round(f * targetEpochs)), X(f * targetEpochs), padT + ph + 7);
      });
      ctx.fillStyle = '#818b9c';
      ctx.fillText('训练轮数 epoch →', padL + pw / 2, padT + ph + 17);
      // baseline
      ctx.strokeStyle = 'rgba(243,240,230,0.32)';
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, Y(baseline));
      ctx.lineTo(w - padR, Y(baseline));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(192,197,207,0.7)';
      ctx.fillText(`瞎猜基线 ln(${V}) = ${baseline.toFixed(2)}`, w - padR - 2, Y(baseline) - 4);

      // loss curve
      if (hist.length > 1) {
        ctx.strokeStyle = '#ff8a5c';
        ctx.lineWidth = 2.4;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        hist.forEach((v, i) => {
          const x = X(i);
          const y = Y(v);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        // area
        ctx.lineTo(X(hist.length - 1), padT + ph);
        ctx.lineTo(X(0), padT + ph);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,138,92,0.08)';
        ctx.fill();
        // last point
        const lx = X(hist.length - 1);
        const ly = Y(hist[hist.length - 1]);
        ctx.fillStyle = '#fff3d6';
        ctx.beginPath();
        ctx.arc(lx, ly, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ff8a5c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    },
    [version, targetEpochs, corpusKey],
  );

  // scaling numbers
  const N = PARAMS[pIdx];
  const D = DATA_TOKENS[dIdx];
  const scalingLoss = 1.69 + 406.4 / Math.pow(N, 0.34) + 410.7 / Math.pow(D, 0.28);
  const flops = 6 * N * D;
  const h100Days = flops / (989e12 * 0.4 * 86400);
  const tokensPerParam = D / N;

  return (
    <LabFrame
      title="预训练驾驶舱"
      hint="上半场是真训练：你的浏览器正在从零训练一个小型字符级语言模型，看它把“随机吐字”变成有模有样的句子。下半场用缩放定律，算一算 GPT 级别的预训练要花多少算力。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="panel">
            <div className="panel-title">
              <span>交叉熵损失曲线 · 越低越好</span>
              <b>
                epoch {epoch} / {targetEpochs} · loss {loss.toFixed(3)} · 困惑度 {Math.exp(loss).toFixed(1)}
              </b>
            </div>
            <div className="pre-loss-canvas">
              <canvas ref={lossRef} aria-label="实时预训练损失曲线" />
            </div>
          </div>

          <div className="lab-two">
            <div className="panel pre-pred">
              <div className="panel-title">
                <span>此刻，模型看到「{contextChar}」会接什么？</span>
                <b>Top 5</b>
              </div>
              <select
                className="lab-select"
                value={contextChar}
                onChange={(e) => setContextChar(e.target.value)}
                aria-label="选择上文汉字"
              >
                {dataRef.current.vocab.map((c) => (
                  <option key={c} value={c}>
                    上文：{c}
                  </option>
                ))}
              </select>
              <div className="pre-bars">
                {topPreds.map((tp, i) => (
                  <div className="pre-bar-row" key={tp.ch + i}>
                    <span className="pre-char">{tp.ch}</span>
                    <div className="bar-track">
                      <i style={{ width: `${tp.p * 100}%` }} />
                    </div>
                    <b>{(tp.p * 100).toFixed(1)}%</b>
                  </div>
                ))}
              </div>
              <div className="lab-note">模型学到的就是“每个字后面最可能出现哪些字”。这正是一个最迷你的“下一词预测器”。</div>
            </div>

            <div className="panel pre-sample">
              <div className="panel-title">
                <span>模型现场写一段 · 同一个随机种子</span>
                <b>39 字</b>
              </div>
              <div className="pre-sample-text">{sample}</div>
              <div className="pre-sample-meta">
                同一段随机数，在训练前的模型里会吐出乱码，训练后逐渐拼出通顺的语料片段——预训练就是在调整“下一个字”的概率。
              </div>
            </div>
          </div>

          <div className="lab-note">
            <b>这个迷你模型是什么：</b>一个字符级 Bigram 语言模型——给定上一个字，用一张 V×V 的权重表打分并 softmax 出下一个字的概率。
            它的参数量只有几千，但训练循环（预测下一个词 → 交叉熵 → 反向传播 → 更新）和 GPT 的预训练完全同构。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">语料 · 喂给模型读什么</div>
            <div className="chip-row">
              {CORPORA.map((c) => (
                <button
                  type="button"
                  key={c.key}
                  className={`lab-chip ${corpusKey === c.key ? 'is-active' : ''}`}
                  onClick={() => { setCorpusKey(c.key); setPlaying(false); }}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="lab-note">
              {corpus.text}
            </div>
            <div className="lab-note">
              语料共 {corpus.text.length} 个字符、{V} 个不同字符。没有人标注答案——上一个字就是下一个字的“老师”，所以叫<b>自监督</b>。
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">训练旋钮</div>
            <LabSlider label="学习率 η" value={lr} min={0.05} max={1.4} step={0.05} onChange={setLr} format={(v) => v.toFixed(2)} />
            <LabSlider
              label="计划训练轮数（每轮 = 把语料过一遍）"
              value={targetEpochs}
              min={20}
              max={100}
              step={10}
              onChange={setTargetEpochs}
              format={(v) => `${v} 轮`}
            />
            <div className="btn-row">
              <LabBtn
                variant="primary"
                onClick={() => setPlaying((p) => !p)}
                disabled={!playing && epoch >= targetEpochs}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停预训练' : epoch >= targetEpochs ? '已完成计划' : '开始预训练'}
              </LabBtn>
              <LabBtn onClick={() => stepEpochs(10)} disabled={epoch >= targetEpochs}>
                <StepForward size={14} /> 再训 10 轮
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); resetModel(corpus.text); }}>
                <RefreshCw size={13} /> 重置模型
              </LabBtn>
            </div>
            <div className="btn-row">
              <LabBtn onClick={() => setSampleSeed((s) => s + 1)}>
                <Shuffle size={13} /> 换一个随机种子再写
              </LabBtn>
            </div>
            <div className="stat-grid">
              <StatTile label="已训练轮数" value={epoch} />
              <StatTile label="当前损失" value={loss.toFixed(3)} accent />
              <StatTile label="困惑度 PPL" value={Math.exp(loss).toFixed(1)} sub="≈ 在几个字里犹豫" />
              <StatTile label="词表大小 V" value={V} sub={`基线损失 ln V = ${baseline.toFixed(2)}`} />
            </div>
          </div>
        </div>
      </div>

      <div className="scaling-panel">
        <div className="sp-head">
          <div>
            <div className="sp-kicker">SCALING LAW CALCULATOR · 放大到 GPT 级别</div>
            <h4>如果把这个模型放大一万亿倍，会发生什么？</h4>
            <p>Chinchilla 论文给出的经验公式：损失会随着参数量 N 和数据量 D 的增加，按幂律平滑下降。</p>
          </div>
          <code className="sp-formula">L(N, D) ≈ 1.69 + 406.4 / N^0.34 + 410.7 / D^0.28</code>
        </div>
        <div className="scaling-grid">
          <div className="sp-controls">
            <LabSegmented
              label="模型参数量 N"
              compact
              options={['0.1B', '1B', '7B', '70B', '405B'].map((l, i) => ({ value: String(i), label: l }))}
              value={String(pIdx)}
              onChange={(v) => setPIdx(Number(v))}
            />
            <LabSlider
              label="训练数据量 D（token 数）"
              value={dIdx}
              min={0}
              max={DATA_TOKENS.length - 1}
              step={1}
              onChange={setDIdx}
              format={(v) => `${DATA_LABEL[v]} token`}
            />
            <div className="lab-note">
              经验法则（Chinchilla 最优）：训练 token 数大约是参数量的 <b>20 倍</b>；但现在为了降低推理成本，很多模型会“超额训练”——用远多于 20 倍的 token 去训一个更小的模型。
            </div>
          </div>
          <div className="sp-stats">
            <div className="stat-grid cols-2">
              <StatTile label="预测损失 L（越低越好）" value={scalingLoss.toFixed(3)} accent sub="交叉熵，nats / token" />
              <StatTile label="每个参数分到 token" value={`${tokensPerParam.toFixed(1)} : 1`} sub={tokensPerParam < 10 ? '数据偏少' : tokensPerParam > 100 ? '超额训练' : '接近最优区间'} />
              <StatTile label="训练算力 ≈ 6ND" value={`${fmtBig(flops)} FLOPs`} sub="前向 + 反向约 6 倍" />
              <StatTile label="H100 卡日（粗估）" value={h100Days >= 1000 ? `${Math.round(h100Days).toLocaleString()} 天` : h100Days.toFixed(1)} sub="按 989 TFLOPs × 40% 利用率" />
            </div>
            <div className="lab-note">
              以上是量级估算（忽略通信、失败重跑、数据清洗等开销），仅用于建立“参数量、数据量、算力”三者关系的直觉。
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
