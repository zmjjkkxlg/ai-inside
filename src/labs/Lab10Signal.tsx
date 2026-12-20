import { useMemo, useState } from 'react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, sigmoid, withAlpha } from '../lib/math';

type InitKey = 'tiny' | 'small' | 'xavier' | 'he' | 'large';
type ActKey = 'sigmoid' | 'tanh' | 'relu';

const INIT_OPTIONS: { value: InitKey; label: string }[] = [
  { value: 'tiny', label: '极小 0.03' },
  { value: 'small', label: '偏小 0.10' },
  { value: 'xavier', label: 'Xavier' },
  { value: 'he', label: 'He' },
  { value: 'large', label: '偏大 0.70' },
];

const D = 32;
const B = 24;

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function actValue(z: number, act: ActKey) {
  if (act === 'relu') return Math.max(0, z);
  if (act === 'tanh') return Math.tanh(z);
  return sigmoid(z);
}

function actDeriv(z: number, h: number, act: ActKey) {
  if (act === 'relu') return z > 0 ? 1 : 0;
  if (act === 'tanh') return 1 - h * h;
  return h * (1 - h);
}

function rmsOf(mat: number[][]) {
  let s = 0;
  let n = 0;
  for (const row of mat) {
    for (const v of row) {
      s += v * v;
      n++;
    }
  }
  return Math.sqrt(s / Math.max(1, n));
}

// 每个神经元在 batch 内的标准差：衡量“信号还有多少变化”，对 Sigmoid 的 0.5 饱和均值不敏感
function unitStd(mat: number[][]) {
  const Bn = mat.length;
  const out = new Array(D).fill(0);
  for (let j = 0; j < D; j++) {
    let mean = 0;
    for (let b = 0; b < Bn; b++) mean += mat[b][j];
    mean /= Bn;
    let v = 0;
    for (let b = 0; b < Bn; b++) v += (mat[b][j] - mean) ** 2;
    out[j] = Math.sqrt(v / Bn);
  }
  return out;
}

function stdOfMat(mat: number[][]) {
  const us = unitStd(mat);
  return Math.sqrt(us.reduce((a, b) => a + b * b, 0) / us.length);
}

type SimResult = {
  unitRms: number[][];
  actRms: number[];
  gradRms: number[];
  lastAct: number;
  minGrad: number;
  maxAct: number;
  inputGrad: number;
};

function simulate(depth: number, init: InitKey, act: ActKey, useLN: boolean, residual: boolean): SimResult {
  const rng = mulberry32(20260412);
  const std =
    init === 'tiny'
      ? 0.03
      : init === 'small'
        ? 0.1
        : init === 'xavier'
          ? Math.sqrt(1 / D)
          : init === 'he'
            ? Math.sqrt(2 / D)
            : 0.7;

  let A: number[][] = Array.from({ length: B }, () => Array.from({ length: D }, () => gauss(rng)));
  const Ws: number[][][] = [];
  for (let l = 0; l < depth; l++) {
    Ws.push(Array.from({ length: D }, () => Array.from({ length: D }, () => gauss(rng) * std)));
  }

  const units: number[][] = [unitStd(A)];
  const actRms: number[] = [stdOfMat(A)];
  type Cache = { post: number[][]; h: number[][]; preStd: number; hasRes: boolean };
  const caches: Cache[] = [];

  for (let l = 0; l < depth; l++) {
    const W = Ws[l];
    let pre: number[][] = A.map((a) => {
      const out = new Array(D);
      for (let j = 0; j < D; j++) {
        let s = 0;
        const row = W[j];
        for (let i = 0; i < D; i++) s += row[i] * a[i];
        out[j] = s;
      }
      return out;
    });
    let preStd = 1;
    if (useLN) {
      let vSum = 0;
      let cnt = 0;
      pre = pre.map((z) => {
        let mean = 0;
        for (let j = 0; j < D; j++) mean += z[j];
        mean /= D;
        let v = 0;
        for (let j = 0; j < D; j++) v += (z[j] - mean) * (z[j] - mean);
        v /= D;
        vSum += v;
        cnt++;
        const s = Math.sqrt(v + 1e-5);
        return z.map((x) => (x - mean) / s);
      });
      preStd = Math.sqrt(vSum / Math.max(1, cnt));
    }
    const h = pre.map((z) => z.map((v) => actValue(v, act)));
    const hasRes = residual && l > 0;
    const nextA = hasRes ? A.map((a, b) => a.map((v, j) => v + h[b][j])) : h;
    caches.push({ post: pre, h, preStd, hasRes });
    A = nextA;
    units.push(unitStd(A));
    actRms.push(stdOfMat(A));
  }

  // backward (gradient magnitudes; LayerNorm Jacobian approximated by 1/σ)
  let G: number[][] = Array.from({ length: B }, () => Array.from({ length: D }, () => gauss(rng) * 0.6));
  const gradRms: number[] = new Array(depth + 1).fill(0);
  gradRms[depth] = rmsOf(G);
  for (let l = depth - 1; l >= 0; l--) {
    const c = caches[l];
    let Gh = G.map((g, b) => g.map((v, j) => v * actDeriv(c.post[b][j], c.h[b][j], act)));
    if (useLN) {
      const scale = 1 / Math.max(1e-4, c.preStd);
      Gh = Gh.map((row) => row.map((v) => v * scale));
    }
    const W = Ws[l];
    const WTg = Gh.map((g) => {
      const out = new Array(D).fill(0);
      for (let i = 0; i < D; i++) {
        let s = 0;
        for (let j = 0; j < D; j++) s += W[j][i] * g[j];
        out[i] = s;
      }
      return out;
    });
    G = c.hasRes ? WTg.map((row, b) => row.map((v, i) => v + G[b][i])) : WTg;
    gradRms[l] = rmsOf(G);
  }

  return {
    unitRms: units,
    actRms,
    gradRms,
    lastAct: actRms[depth],
    minGrad: Math.min(...gradRms.slice(0, depth)),
    maxAct: Math.max(...actRms),
    inputGrad: gradRms[0],
  };
}

function fmtSci(v: number) {
  if (!Number.isFinite(v)) return '∞';
  if (v === 0) return '0';
  if (v >= 0.01 && v < 1000) return v.toFixed(v >= 10 ? 1 : 3);
  return v.toExponential(1);
}

const HEAT_STOPS: [number, [number, number, number]][] = [
  [0, [18, 30, 58]],
  [0.28, [38, 68, 128]],
  [0.6, [255, 108, 61]],
  [0.82, [255, 190, 120]],
  [1, [255, 244, 214]],
];

function heatColor(t: number) {
  const tt = clamp(t, 0, 1);
  let a = HEAT_STOPS[0];
  let b = HEAT_STOPS[HEAT_STOPS.length - 1];
  for (let i = 0; i < HEAT_STOPS.length - 1; i++) {
    if (tt >= HEAT_STOPS[i][0] && tt <= HEAT_STOPS[i + 1][0]) {
      a = HEAT_STOPS[i];
      b = HEAT_STOPS[i + 1];
      break;
    }
  }
  const f = (tt - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const r = Math.round(a[1][0] + (b[1][0] - a[1][0]) * f);
  const g = Math.round(a[1][1] + (b[1][1] - a[1][1]) * f);
  const bl = Math.round(a[1][2] + (b[1][2] - a[1][2]) * f);
  return `rgb(${r},${g},${bl})`;
}

export default function Lab10Signal() {
  const [depth, setDepth] = useState(10);
  const [init, setInit] = useState<InitKey>('he');
  const [act, setAct] = useState<ActKey>('relu');
  const [useLN, setUseLN] = useState(false);
  const [residual, setResidual] = useState(false);

  const sim = useMemo(() => simulate(depth, init, act, useLN, residual), [depth, init, act, useLN, residual]);

  const reset = () => {
    setDepth(10);
    setInit('he');
    setAct('relu');
    setUseLN(false);
    setResidual(false);
  };
  useLabReset(reset);

  const presets: { label: string; v: { depth: number; init: InitKey; act: ActKey; ln: boolean; res: boolean } }[] = [
    { label: '信号消失', v: { depth: 12, init: 'small', act: 'sigmoid', ln: false, res: false } },
    { label: '梯度爆炸', v: { depth: 11, init: 'large', act: 'relu', ln: false, res: false } },
    { label: '归一化稳前向', v: { depth: 12, init: 'small', act: 'tanh', ln: true, res: false } },
    { label: '残差高速路', v: { depth: 14, init: 'small', act: 'relu', ln: false, res: true } },
    { label: '健康配方', v: { depth: 16, init: 'he', act: 'relu', ln: true, res: true } },
  ];

  const applyPreset = (v: (typeof presets)[number]['v']) => {
    setDepth(v.depth);
    setInit(v.init);
    setAct(v.act);
    setUseLN(v.ln);
    setResidual(v.res);
  };

  const badLow = sim.lastAct < 0.05;
  const badHigh = sim.lastAct > 40 || sim.maxAct > 80;
  const gradLow = sim.minGrad < 5e-3;
  const gradHigh = sim.minGrad > 200 || Math.max(...sim.gradRms) > 400;

  let statusKind: 'good' | 'warn' | 'bad' = 'good';
  let status = '健康：前向信号与反向梯度在绝大多数层都保持在合理量级，深层也能收到有效的学习信号。';
  if (badLow && gradLow) {
    statusKind = 'bad';
    status = '信号几乎消失：每过一层都缩一圈，传到深层时已经接近 0，反向梯度也回不来——前面的层几乎学不到东西。';
  } else if (badHigh || gradHigh) {
    statusKind = 'bad';
    status = '信号爆炸：每层把数值放大好几倍，越往后越离谱，梯度也跟着冲上天——真实训练里很快就会变成 NaN。';
  } else if (gradLow) {
    statusKind = 'warn';
    status = '前向信号还算健康，但传回浅层的梯度非常小。深层“看得见”，却很难把学习信号传回前面的层——加个残差连接试试。';
  } else if (badLow) {
    statusKind = 'warn';
    status = '浅层信号正常，但越往深层越弱，末端激活已经很小；归一化或残差连接可以帮信号走得更远。';
  } else if (gradHigh) {
    statusKind = 'warn';
    status = '前向激活没爆，但反向梯度在部分层偏大，训练可能会抖动。';
  }

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff7a4d';
    const cyan = '#3fd7c4';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== heatmap =====
    const left = 20;
    const top = 34;
    const scanH = 158;
    const plotW = w - left - 20;
    const cols = depth + 1;
    const colW = plotW / cols;
    const gap = Math.min(3, Math.max(1, colW * 0.16));
    const cellH = Math.min(4.8, scanH / D);
    const gridH = cellH * D;
    const scanTop = top + (scanH - gridH) / 2 + 8;

    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('逐层信号强度热图 · 每一列一层（32 个神经元），越亮 = 跨样本波动越大', left, 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(192,197,207,0.6)';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('输入在最左，第 1 层 → 第 ' + depth + ' 层', w - 20, 12);

    for (let l = 0; l < cols; l++) {
      const x = left + l * colW + gap / 2;
      const cw = colW - gap;
      if (l === depth) {
        ctx.strokeStyle = 'rgba(255,122,77,0.5)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x - 2, scanTop - 3, cw + 4, gridH + 6);
      }
      const units = sim.unitRms[l];
      for (let j = 0; j < D; j++) {
        const v = units[j];
        const logv = Math.log10(v + 1e-10);
        const t = (clamp(logv, -10, 1.4) + 10) / 11.4;
        ctx.fillStyle = heatColor(t);
        ctx.fillRect(x, scanTop + j * cellH, cw, Math.max(1, cellH - 0.7));
      }
    }

    // layer labels under heatmap
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#818b9c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const stepLabel = depth > 14 ? 3 : depth > 9 ? 2 : 1;
    for (let l = 0; l <= depth; l++) {
      if (l !== 0 && l !== depth && l % stepLabel !== 0) continue;
      const cx = left + l * colW + colW / 2;
      ctx.fillText(l === 0 ? 'in' : String(l), cx, scanTop + gridH + 8);
    }

    // ===== line chart =====
    const cx0 = 62;
    const cx1 = w - 26;
    const cy0 = scanTop + gridH + 44;
    const cy1 = h - 42;
    const logAct = sim.actRms.map((v) => Math.log10(v + 1e-14));
    const logGrad = sim.gradRms.map((v) => Math.log10(v + 1e-12));
    let lo = Math.floor(Math.min(...logAct, ...logGrad, -1) - 0.4);
    let hi = Math.ceil(Math.max(...logAct, ...logGrad, 1) + 0.4);
    lo = Math.max(-12, lo);
    hi = Math.min(8.5, hi);
    if (hi - lo < 4) {
      const mid = (hi + lo) / 2;
      lo = mid - 2;
      hi = mid + 2;
    }
    const LX = (l: number) => cx0 + (l / depth) * (cx1 - cx0);
    const LY = (v: number) => cy1 - ((clamp(v, lo, hi) - lo) / (hi - lo)) * (cy1 - cy0);

    // chart heading/legend
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('信号强度随层数变化 · 对数刻度', 20, cy0 - 28);
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText('— 前向激活强度', cx1 - 92, cy0 - 28);
    ctx.fillStyle = cyan;
    ctx.fillText('--- 反向梯度强度', cx1, cy0 - 28);

    // frame & healthy zone
    ctx.strokeStyle = 'rgba(243,240,230,0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx0 + 0.5, cy0 + 0.5, cx1 - cx0 - 1, cy1 - cy0 - 1);
    const bandTop = LY(0.5);
    const bandBot = LY(-1);
    if (bandBot > cy0 && bandTop < cy1) {
      ctx.fillStyle = 'rgba(99,215,199,0.07)';
      ctx.fillRect(cx0, Math.max(cy0, bandTop), cx1 - cx0, Math.min(cy1, bandBot) - Math.max(cy0, bandTop));
      ctx.strokeStyle = withAlpha(cyan, 0.28);
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx0, bandTop);
      ctx.lineTo(cx1, bandTop);
      ctx.moveTo(cx0, bandBot);
      ctx.lineTo(cx1, bandBot);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // y grid
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    const tickStep = hi - lo > 8 ? 3 : hi - lo > 5 ? 2 : 1;
    for (let v = Math.ceil(lo); v <= hi; v += tickStep) {
      const yy = LY(v);
      ctx.strokeStyle = 'rgba(243,240,230,0.065)';
      ctx.beginPath();
      ctx.moveTo(cx0, yy);
      ctx.lineTo(cx1, yy);
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`10^${v}`, cx0 - 7, yy);
    }
    // x ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xStep = depth > 14 ? 3 : depth > 9 ? 2 : 1;
    for (let l = 0; l <= depth; l++) {
      if (l !== 0 && l !== depth && l % xStep !== 0) continue;
      ctx.fillStyle = '#818b9c';
      ctx.fillText(l === 0 ? 'in' : String(l), LX(l), cy1 + 7);
    }
    ctx.fillStyle = '#818b9c';
    ctx.fillText('网络层数（越往右越深）→', (cx0 + cx1) / 2, cy1 + 23);

    // curves
    const plotSeries = (vals: number[], color: string, dashed: boolean) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.3;
      ctx.setLineDash(dashed ? [6, 5] : []);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      vals.forEach((v, i) => {
        const px = LX(i);
        const py = LY(v);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      vals.forEach((v, i) => {
        ctx.beginPath();
        ctx.arc(LX(i), LY(v), 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#0a1019';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      });
    };
    plotSeries(logAct, accent, false);
    plotSeries(logGrad, cyan, true);

    // right-side label on final layer
    const lx = LX(depth);
    const la = LY(logAct[depth]);
    ctx.fillStyle = accent;
    ctx.font = '600 9.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`末端 ${fmtSci(sim.lastAct)}`, Math.min(cx1 - 2, lx + 36), clamp(la - 8, cy0 + 14, cy1 - 4));
  };

  const ref = useCanvas(draw, [depth, init, act, useLN, residual, sim]);

  return (
    <LabFrame
      title="深层信号急救室"
      hint="数据从左边进入深层网络，再从右边反向传回梯度。切换初始化、激活函数和稳定化装备，观察信号是在半路消失、爆炸，还是一路健康。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box sig-box" style={{ height: 446 }}>
            <div className="sig-inner">
              <canvas ref={ref} aria-label="深层网络逐层激活与梯度强度可视化" />
            </div>
          </div>
          <div className={`gd-status ${statusKind === 'bad' ? 'is-bad' : statusKind === 'good' ? 'is-good' : ''}`}>
            <span className="gd-status-dot" />
            {status}
          </div>
          <div className="lab-note">
            <b>看图窍门：</b>热图每一列是一层，越亮信号越强；下方两条线分别是前向激活强度和反向梯度强度。绿色带是“健康量级”（约 0.1～10），线跑出带子太多就是出事了。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">急诊案例 · 一键切换</div>
            <div className="chip-row">
              {presets.map((p) => (
                <button type="button" key={p.label} className="lab-chip" onClick={() => applyPreset(p.v)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">网络与初始化</div>
            <LabSlider label="网络深度（层数）" value={depth} min={4} max={18} step={1} onChange={setDepth} format={(v) => `${v} 层`} />
            <LabSegmented
              label="权重初始化标准差（每层权重的大小）"
              options={INIT_OPTIONS}
              value={init}
              onChange={setInit}
            />
            <LabSegmented
              label="隐藏层激活函数"
              options={[
                { value: 'sigmoid', label: 'Sigmoid' },
                { value: 'tanh', label: 'Tanh' },
                { value: 'relu', label: 'ReLU' },
              ]}
              value={act}
              onChange={setAct}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">稳定化装备</div>
            <LabToggle
              label="LayerNorm：每层线性输出后先标准化"
              checked={useLN}
              onChange={setUseLN}
            />
            <LabToggle
              label="残差连接：a ← a + f(a)，给信号修一条高速路"
              checked={residual}
              onChange={setResidual}
            />
            <div className="lab-note">
              归一化把每层输入的“音量”拉回标准范围，稳住前向；残差让信号和梯度都能沿恒等路径直接穿过很多层。两者都是现代 Transformer 的标配。
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">信号读数</div>
            <div className="stat-grid cols-3">
              <StatTile label="末端激活 std" value={fmtSci(sim.lastAct)} accent />
              <StatTile label="底层梯度 RMS" value={fmtSci(sim.inputGrad)} />
              <StatTile label="最小梯度 RMS" value={fmtSci(sim.minGrad)} />
            </div>
            <LabNote>
              试试把 16 层「健康配方」里的 LayerNorm 关掉、或把残差关掉，看看是哪一样装备在关键时刻托住了信号。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
