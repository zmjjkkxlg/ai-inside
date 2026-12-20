import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RefreshCw, Shuffle, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, sigmoid } from '../lib/math';

type DataKind = 'xor' | 'circle' | 'spiral' | 'moons' | 'linear';
type ActKind = 'tanh' | 'relu';
type Pt = { x: number; y: number; label: 0 | 1 };
type Layer = { W: number[][]; b: number[] };
type Cache = { aIn: number[]; z: number[]; h: number[] };

const DATA_LABEL: Record<DataKind, string> = {
  xor: '异或 XOR',
  circle: '同心圆',
  spiral: '双螺旋',
  moons: '双月牙',
  linear: '线性可分',
};
const EPOCHS_PER_TICK = 16;
const MAX_EPOCHS = 5000;

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function makeData(kind: DataKind, noise: number, seed: number): Pt[] {
  const rng = mulberry32(seed * 9301 + 49297);
  const pts: Pt[] = [];
  const jitter = noise * 0.34;
  const flip = noise * 0.42;
  const add = (x: number, y: number, label: 0 | 1) => {
    const nx = clamp(x + gauss(rng) * jitter, -1.1, 1.1);
    const ny = clamp(y + gauss(rng) * jitter, -1.1, 1.1);
    const lab = (rng() < flip ? 1 - label : label) as 0 | 1;
    pts.push({ x: nx, y: ny, label: lab });
  };
  if (kind === 'xor') {
    for (let i = 0; i < 128; i++) {
      const x = rng() * 2 - 1;
      const y = rng() * 2 - 1;
      add(x, y, x * y > 0 ? 1 : 0);
    }
  } else if (kind === 'circle') {
    for (let i = 0; i < 64; i++) {
      const t = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.48;
      add(Math.cos(t) * r, Math.sin(t) * r, 1);
    }
    for (let i = 0; i < 64; i++) {
      const t = rng() * Math.PI * 2;
      const r = 0.68 + Math.sqrt(rng()) * 0.35;
      add(Math.cos(t) * r, Math.sin(t) * r, 0);
    }
  } else if (kind === 'spiral') {
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < 64; i++) {
        const f = i / 63;
        const r = 0.08 + 0.92 * f;
        const th = f * Math.PI * 1.7 + c * Math.PI;
        add(Math.sin(th) * r * 1.02, Math.cos(th) * r, c as 0 | 1);
      }
    }
  } else if (kind === 'moons') {
    for (let i = 0; i < 64; i++) {
      const t = rng() * Math.PI;
      add(Math.cos(t) * 0.78 - 0.32, Math.sin(t) * 0.68 + 0.1, 1);
      add(-Math.cos(t) * 0.78 + 0.32, -Math.sin(t) * 0.68 - 0.1, 0);
    }
  } else {
    for (let i = 0; i < 128; i++) {
      const x = rng() * 2 - 1;
      const y = rng() * 2 - 1;
      add(x, y, x + y * 0.8 > 0 ? 1 : 0);
    }
  }
  return pts;
}

function initNet(layersCount: number, width: number, act: ActKind, seed: number): Layer[] {
  const rng = mulberry32(seed * 733 + layersCount * 31 + width * 7);
  const sizes = [2, ...Array(layersCount).fill(width), 1];
  const layers: Layer[] = [];
  for (let l = 0; l < sizes.length - 1; l++) {
    const fanIn = sizes[l];
    const fanOut = sizes[l + 1];
    const std = act === 'relu' ? Math.sqrt(2 / fanIn) : Math.sqrt(2 / (fanIn + fanOut));
    const W = Array.from({ length: fanOut }, () => Array.from({ length: fanIn }, () => gauss(rng) * std));
    const b = new Array(fanOut).fill(0);
    layers.push({ W, b });
  }
  return layers;
}

function forwardCaches(layers: Layer[], x: number, y: number, act: ActKind): Cache[] {
  let a = [x, y];
  const caches: Cache[] = [];
  for (let l = 0; l < layers.length; l++) {
    const { W, b } = layers[l];
    const isLast = l === layers.length - 1;
    const outN = W.length;
    const inN = a.length;
    const z = new Array<number>(outN);
    const h = new Array<number>(outN);
    for (let j = 0; j < outN; j++) {
      let s = b[j];
      const row = W[j];
      for (let i = 0; i < inN; i++) s += row[i] * a[i];
      z[j] = s;
      h[j] = isLast ? sigmoid(s) : act === 'relu' ? Math.max(0, s) : Math.tanh(s);
    }
    caches.push({ aIn: a, z, h });
    a = h;
  }
  return caches;
}

function forwardOut(layers: Layer[], x: number, y: number, act: ActKind) {
  let a0 = x;
  let a1 = y;
  let prev: number[] = [x, y];
  for (let l = 0; l < layers.length; l++) {
    const { W, b } = layers[l];
    const isLast = l === layers.length - 1;
    const outN = W.length;
    const next = new Array<number>(outN);
    for (let j = 0; j < outN; j++) {
      let s = b[j];
      const row = W[j];
      for (let i = 0; i < prev.length; i++) s += row[i] * prev[i];
      next[j] = isLast ? sigmoid(s) : act === 'relu' ? Math.max(0, s) : Math.tanh(s);
    }
    if (isLast) return next[0];
    prev = next;
  }
  return sigmoid(a0 * 0 + a1 * 0);
}

function evalNet(layers: Layer[], data: Pt[], act: ActKind) {
  let loss = 0;
  let correct = 0;
  for (const pt of data) {
    const caches = forwardCaches(layers, pt.x, pt.y, act);
    const p = clamp(caches[caches.length - 1].h[0], 1e-7, 1 - 1e-7);
    loss += -(pt.label * Math.log(p) + (1 - pt.label) * Math.log(1 - p));
    if ((p >= 0.5 ? 1 : 0) === pt.label) correct++;
  }
  return { loss: loss / data.length, acc: correct / data.length };
}

function trainOneEpoch(layers: Layer[], data: Pt[], act: ActKind, lr: number) {
  const grads = layers.map((l) => ({
    W: l.W.map((row) => row.map(() => 0)),
    b: l.b.map(() => 0),
  }));
  for (const pt of data) {
    const caches = forwardCaches(layers, pt.x, pt.y, act);
    const lastC = caches[caches.length - 1];
    let delta = [lastC.h[0] - pt.label];
    for (let l = layers.length - 1; l >= 0; l--) {
      const c = caches[l];
      const g = grads[l];
      const outN = delta.length;
      const inN = c.aIn.length;
      for (let j = 0; j < outN; j++) {
        const dj = delta[j];
        g.b[j] += dj;
        const row = g.W[j];
        for (let i = 0; i < inN; i++) row[i] += dj * c.aIn[i];
      }
      if (l > 0) {
        const pc = caches[l - 1];
        const prevN = pc.h.length;
        const nd = new Array<number>(prevN).fill(0);
        for (let j = 0; j < outN; j++) {
          const dj = delta[j];
          const wrow = layers[l].W[j];
          for (let i = 0; i < prevN; i++) nd[i] += wrow[i] * dj;
        }
        for (let i = 0; i < prevN; i++) {
          nd[i] *= act === 'relu' ? (pc.z[i] > 0 ? 1 : 0) : 1 - pc.h[i] * pc.h[i];
        }
        delta = nd;
      }
    }
  }
  const scale = lr / data.length;
  layers.forEach((l, li) => {
    for (let j = 0; j < l.b.length; j++) {
      l.b[j] -= scale * grads[li].b[j];
      const row = l.W[j];
      const grow = grads[li].W[j];
      for (let i = 0; i < row.length; i++) row[i] -= scale * grow[i];
    }
  });
}

export default function Lab06MLP() {
  const [kind, setKind] = useState<DataKind>('xor');
  const [noise, setNoise] = useState(0.1);
  const [layersCount, setLayersCount] = useState(2);
  const [width, setWidth] = useState(6);
  const [act, setAct] = useState<ActKind>('tanh');
  const [lr, setLr] = useState(0.2);
  const [seed, setSeed] = useState(3);
  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState({ epochs: 0, loss: 0.693, acc: 0.5 });
  const [version, setVersion] = useState(0);

  const dataRef = useRef<Pt[]>([]);
  const netRef = useRef<Layer[]>([]);
  const lrRef = useRef(lr);
  const epochsRef = useRef(0);
  const histRef = useRef<number[]>([]);
  const actRef = useRef(act);
  const kindRef = useRef(kind);

  useEffect(() => {
    lrRef.current = lr;
  }, [lr]);
  useEffect(() => {
    actRef.current = act;
    kindRef.current = kind;
  }, [act, kind]);

  // rebuild dataset + network whenever structure or data settings change
  useEffect(() => {
    const data = makeData(kind, noise, seed);
    const net = initNet(layersCount, width, act, seed);
    dataRef.current = data;
    netRef.current = net;
    epochsRef.current = 0;
    const st = evalNet(net, data, act);
    histRef.current = [st.loss];
    setStats({ epochs: 0, loss: st.loss, acc: st.acc });
    setRunning(false);
    setVersion((v) => v + 1);
  }, [kind, noise, layersCount, width, act, seed]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const layers = netRef.current;
      const data = dataRef.current;
      if (!layers.length || !data.length) return;
      let n = 0;
      while (n < EPOCHS_PER_TICK && epochsRef.current < MAX_EPOCHS) {
        trainOneEpoch(layers, data, actRef.current, lrRef.current);
        epochsRef.current += 1;
        n += 1;
      }
      const st = evalNet(layers, data, actRef.current);
      const hist = histRef.current;
      hist.push(st.loss);
      if (hist.length > 260) hist.shift();
      setStats({ epochs: epochsRef.current, loss: st.loss, acc: st.acc });
      setVersion((v) => v + 1);
      if (epochsRef.current >= MAX_EPOCHS) setRunning(false);
    }, 42);
    return () => clearInterval(id);
  }, [running]);

  const reset = () => {
    setKind('xor');
    setNoise(0.1);
    setLayersCount(2);
    setWidth(6);
    setAct('tanh');
    setLr(0.2);
    setSeed(3);
    setRunning(false);
  };
  useLabReset(reset);

  const stepEpochs = (n: number) => {
    const layers = netRef.current;
    const data = dataRef.current;
    if (!layers.length || !data.length) return;
    for (let i = 0; i < n && epochsRef.current < MAX_EPOCHS; i++) {
      trainOneEpoch(layers, data, actRef.current, lrRef.current);
      epochsRef.current += 1;
    }
    const st = evalNet(layers, data, actRef.current);
    histRef.current.push(st.loss);
    if (histRef.current.length > 260) histRef.current.shift();
    setStats({ epochs: epochsRef.current, loss: st.loss, acc: st.acc });
    setVersion((v) => v + 1);
  };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);
    const layers = netRef.current;
    const data = dataRef.current;
    if (!layers.length) return;

    const pad = 14;
    const s = Math.min(w - pad * 2, h - pad * 2);
    const px = (w - s) / 2;
    const py = (h - s) / 2;
    const D = 1.28;
    const X = (v: number) => px + ((v + D) / (2 * D)) * s;
    const Y = (v: number) => py + s - ((v + D) / (2 * D)) * s;

    // decision boundary heatmap
    const N = 58;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = N;
    const tctx = tmp.getContext('2d')!;
    const img = tctx.createImageData(N, N);
    const c0 = { r: 63, g: 123, b: 255 };
    const c1 = { r: 255, g: 106, b: 61 };
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const vx = -D + ((i + 0.5) / N) * 2 * D;
        const vy = D - ((j + 0.5) / N) * 2 * D;
        const p = forwardOut(layers, vx, vy, actRef.current);
        const conf = Math.abs(p - 0.5) * 2;
        const r = c0.r + (c1.r - c0.r) * p;
        const g = c0.g + (c1.g - c0.g) * p;
        const b = c0.b + (c1.b - c0.b) * p;
        const k = (j * N + i) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = (0.14 + conf * 0.62) * 255;
      }
    }
    tctx.putImageData(img, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, s, s);
    ctx.clip();
    ctx.fillStyle = '#0a1019';
    ctx.fillRect(px, py, s, s);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, px, py, s, s);
    // grid
    for (let g = -1; g <= 1; g += 0.5) {
      ctx.strokeStyle = g === 0 ? 'rgba(243,240,230,0.2)' : 'rgba(243,240,230,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(g), py);
      ctx.lineTo(X(g), py + s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px, Y(g));
      ctx.lineTo(px + s, Y(g));
      ctx.stroke();
    }
    // data points
    data.forEach((pt) => {
      const cx = X(pt.x);
      const cy = Y(pt.y);
      ctx.beginPath();
      ctx.arc(cx, cy, 5.4, 0, Math.PI * 2);
      ctx.fillStyle = pt.label === 1 ? '#ff8a5c' : '#6a9bff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(8,12,19,0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(243,240,230,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);

    // labels
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#818b9c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [-1, 0, 1].forEach((v) => ctx.fillText(String(v), X(v), py + s + 6));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [-1, 0, 1].forEach((v) => ctx.fillText(String(v), px - 5, Y(v)));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '600 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText(kindRef.current === 'linear' ? '线性可分' : DATA_LABEL[kindRef.current], px + 10, py + 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(243,240,230,0.66)';
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.fillText(`epoch ${stats.epochs} · 背景 = 模型的判断`, px + s - 10, py + 10);
  };

  const ref = useCanvas(draw, [version]);

  const lossRef = useCanvas(
    (ctx, w, h) => {
      const hist = histRef.current;
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(243,240,230,0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      if (hist.length < 2) return;
      const maxL = Math.max(0.7, ...hist) * 1.05;
      ctx.strokeStyle = '#ff7a4d';
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      hist.forEach((v, i) => {
        const x = (i / (hist.length - 1)) * (w - 4) + 2;
        const y = h - 4 - clamp(v / maxL, 0, 1) * (h - 8);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      const lastX = w - 2;
      const lastY = h - 4 - clamp(hist[hist.length - 1] / maxL, 0, 1) * (h - 8);
      ctx.fillStyle = '#ffe3a8';
      ctx.beginPath();
      ctx.arc(lastX, lastY, 2.8, 0, Math.PI * 2);
      ctx.fill();
    },
    [version],
  );

  const sizes = [2, ...Array(layersCount).fill(width), 1];

  return (
    <LabFrame
      title="MLP 分类工坊"
      hint="一个隐藏层都不够用？加层、加宽、换激活函数，然后按“开始训练”——你看到的是真实的神经网络在你的浏览器里一步步学会划分平面。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box" style={{ height: 480 }}>
            <canvas ref={ref} aria-label="多层感知机实时训练得到的二维决策边界" />
          </div>
          <div className="lab-note">
            <b>背景颜色</b>是模型对平面上每个点的预测：蓝色 = 类别 0，橙色 = 类别 1；越鲜艳说明模型越笃定。
            <b>点</b>是训练数据。训练时背景的边界会一点点“长”成能分开两类的形状。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">数据集 · 选一个难度的题</div>
            <div className="chip-row">
              {(Object.keys(DATA_LABEL) as DataKind[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  className={`lab-chip ${kind === k ? 'is-active' : ''}`}
                  onClick={() => setKind(k)}
                >
                  {DATA_LABEL[k]}
                </button>
              ))}
            </div>
            <div className="btn-row">
              <LabBtn onClick={() => setSeed((s) => s + 1)}>
                <Shuffle size={13} /> 换一批数据
              </LabBtn>
              <span className="lab-note" style={{ border: 'none', padding: 0 }}>
                {kind === 'xor'
                  ? '经典难题：单层神经元做不到'
                  : kind === 'linear'
                    ? '送分题：一条直线就够'
                    : kind === 'spiral'
                      ? '加层加宽 + 多训一会儿'
                      : '观察决策边界怎样变弯'}
              </span>
            </div>
            <LabSlider label="数据噪声（越大点越乱）" value={noise} min={0} max={0.35} step={0.01} onChange={setNoise} format={(v) => v.toFixed(2)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">网络结构 · 搭你的分类器</div>
            <div className="mlp-arch" aria-hidden="true">
              {sizes.map((n, li) => (
                <div className="mlp-col" key={li}>
                  <div className="mlp-dots">
                    {Array.from({ length: n }).map((_, i) => (
                      <i key={i} className={li === 0 ? 'is-in' : li === sizes.length - 1 ? 'is-out' : ''} />
                    ))}
                  </div>
                  <span>{li === 0 ? '输入' : li === sizes.length - 1 ? '输出' : `隐藏 ${li}`}</span>
                </div>
              ))}
            </div>
            <LabSegmented
              label="隐藏层数"
              compact
              options={[
                { value: '1', label: '1 层' },
                { value: '2', label: '2 层' },
                { value: '3', label: '3 层' },
              ]}
              value={String(layersCount)}
              onChange={(v) => setLayersCount(Number(v))}
            />
            <LabSlider label="每层神经元个数（宽度）" value={width} min={2} max={8} step={1} onChange={setWidth} format={(v) => `${v} 个`} />
            <LabSegmented
              label="隐藏层激活函数"
              options={[
                { value: 'tanh', label: 'Tanh 平滑' },
                { value: 'relu', label: 'ReLU 折线' },
              ]}
              value={act}
              onChange={setAct}
            />
            <LabSlider label="学习率 η" value={lr} min={0.02} max={0.8} step={0.01} onChange={setLr} format={(v) => v.toFixed(2)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">训练控制</div>
            <div className="btn-row">
              <LabBtn variant="primary" onClick={() => setRunning((r) => !r)} disabled={stats.epochs >= MAX_EPOCHS}>
                {running ? <Pause size={14} /> : <Play size={14} />}
                {running ? '暂停训练' : stats.epochs >= MAX_EPOCHS ? '已训练到上限' : stats.epochs === 0 ? '开始训练' : '继续训练'}
              </LabBtn>
              <LabBtn onClick={() => stepEpochs(30)} disabled={running || stats.epochs >= MAX_EPOCHS}>
                <StepForward size={14} /> 单步 30 轮
              </LabBtn>
              <LabBtn onClick={() => setSeed((s) => s + 100)} title="重新随机初始化权重与数据，但保留当前结构和设置">
                <RefreshCw size={13} /> 重来
              </LabBtn>
            </div>
            <div className="stat-grid cols-3">
              <StatTile label="已训练轮数" value={stats.epochs} />
              <StatTile label="损失（交叉熵）" value={stats.loss.toFixed(3)} accent />
              <StatTile label="准确率" value={`${Math.round(stats.acc * 100)}%`} />
            </div>
            <div className="panel" style={{ padding: '8px 10px 6px' }}>
              <div className="panel-title" style={{ marginBottom: 4 }}>
                <span>Loss 曲线</span>
                <b>{histRef.current.length} 个采样点</b>
              </div>
              <div className="mlp-loss-canvas">
                <canvas ref={lossRef} aria-label="训练损失曲线" />
              </div>
            </div>
            <LabNote>
              <b>小实验：</b>把隐藏层调到 1 层、宽度调到 2，再训练「双螺旋」——它几乎学不会。再加到 2 层、宽 6，感受“深度”和“宽度”分别买到了什么。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
