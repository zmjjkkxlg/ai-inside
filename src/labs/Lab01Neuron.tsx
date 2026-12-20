import { useState } from 'react';
import { Eraser, Plus } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, sigmoid, withAlpha } from '../lib/math';

type ActName = 'step' | 'sigmoid' | 'relu' | 'tanh';
type PresetName = 'AND' | 'OR' | 'NAND' | 'XOR';

type Pt = { x: number; y: number; label: 0 | 1 };

const PRESETS: Record<PresetName, { w1: number; w2: number; b: number; pts: Pt[]; desc: string }> = {
  AND: {
    w1: 0.8,
    w2: 0.8,
    b: -1.2,
    pts: [
      { x: 0, y: 0, label: 0 },
      { x: 1, y: 0, label: 0 },
      { x: 0, y: 1, label: 0 },
      { x: 1, y: 1, label: 1 },
    ],
    desc: '只有两个条件都满足（1 和 1），神经元才亮起。',
  },
  OR: {
    w1: 0.8,
    w2: 0.8,
    b: -0.3,
    pts: [
      { x: 0, y: 0, label: 0 },
      { x: 1, y: 0, label: 1 },
      { x: 0, y: 1, label: 1 },
      { x: 1, y: 1, label: 1 },
    ],
    desc: '只要有一个条件满足，神经元就亮起。',
  },
  NAND: {
    w1: -0.8,
    w2: -0.8,
    b: 1.2,
    pts: [
      { x: 0, y: 0, label: 1 },
      { x: 1, y: 0, label: 1 },
      { x: 0, y: 1, label: 1 },
      { x: 1, y: 1, label: 0 },
    ],
    desc: '把 AND 的结论反过来：只有全满足时反而熄灭。',
  },
  XOR: {
    w1: 0.8,
    w2: 0.8,
    b: -0.4,
    pts: [
      { x: 0, y: 0, label: 0 },
      { x: 1, y: 0, label: 1 },
      { x: 0, y: 1, label: 1 },
      { x: 1, y: 1, label: 0 },
    ],
    desc: '两个条件“恰好一个满足”才亮。试试看：一条直线能分开它们吗？',
  },
};

const D0 = -0.22;
const D1 = 1.22;
const TOP_H = 118;

function actFn(z: number, act: ActName) {
  if (act === 'step') return z >= 0 ? 1 : 0;
  if (act === 'relu') return clamp(z, 0, 1);
  if (act === 'tanh') return 0.5 + 0.5 * Math.tanh(z);
  return sigmoid(z);
}

const ACT_LABEL: Record<ActName, string> = {
  step: '阶跃',
  sigmoid: 'Sigmoid',
  relu: 'ReLU',
  tanh: 'Tanh',
};

function actThreshold(act: ActName) {
  if (act === 'relu') return 0.5;
  return 0;
}

function plotGeom(w: number, h: number) {
  const left = 46;
  const availW = w - left - 18;
  const availH = h - TOP_H - 22;
  const s = Math.max(120, Math.min(availW, availH));
  return { px: left + (availW - s) / 2, py: TOP_H + (availH - s) / 2, s };
}

export default function Lab01Neuron() {
  const [preset, setPreset] = useState<PresetName>('AND');
  const [w1, setW1] = useState(0.8);
  const [w2, setW2] = useState(0.8);
  const [b, setB] = useState(-1.2);
  const [act, setAct] = useState<ActName>('sigmoid');
  const [x1, setX1] = useState(1);
  const [x2, setX2] = useState(1);
  const [points, setPoints] = useState<Pt[]>(PRESETS.AND.pts);
  const [addLabel, setAddLabel] = useState<0 | 1>(1);

  const loadPreset = (name: PresetName) => {
    const p = PRESETS[name];
    setPreset(name);
    setW1(p.w1);
    setW2(p.w2);
    setB(p.b);
    setPoints(p.pts.map((pt) => ({ ...pt })));
  };

  const reset = () => {
    loadPreset('AND');
    setAct('sigmoid');
    setX1(1);
    setX2(1);
    setAddLabel(1);
  };
  useLabReset(reset);

  const z = w1 * x1 + w2 * x2 + b;
  const out = actFn(z, act);
  const correct = points.filter((pt) => (actFn(w1 * pt.x + w2 * pt.y + b, act) >= 0.5 ? 1 : 0) === pt.label).length;
  const acc = points.length ? correct / points.length : 0;

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff5b35';
    const c0 = { r: 73, g: 125, b: 255 };
    const c1 = { r: 255, g: 112, b: 61 };
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ================= circuit =================
    const compact = w < 560;
    const yA = compact ? 28 : 32;
    const yB = compact ? 72 : 86;
    const sy = compact ? 50 : 59;
    const sx = compact ? 132 : Math.min(w * 0.43, 250);
    const ax = compact ? sx + 50 : Math.min(sx + 78, w - 196);
    const ox = compact ? w - 28 : w - 42;
    const rSum = compact ? 16 : 20;
    const rOut = compact ? 17 : 21;
    const inBoxW = compact ? 50 : 66;
    const inBoxH = compact ? 22 : 26;
    const smallFont = compact ? 9.5 : 11;
    const drawBox = (x: number, y: number, bw: number, bh: number, text: string, sub?: string) => {
      ctx.fillStyle = '#131b29';
      roundRect(ctx, x, y, bw, bh, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(243,240,230,0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f3f0e6';
      ctx.font = `600 ${smallFont}px "JetBrains Mono Variable", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + bw / 2, y + bh / 2 + 0.5);
      if (sub) {
        ctx.fillStyle = '#818b9c';
        ctx.font = '500 9px "JetBrains Mono Variable", monospace';
        ctx.fillText(sub, x + bw / 2, y - 9);
      }
    };

    drawBox(compact ? 8 : 10, yA - inBoxH / 2, inBoxW, inBoxH, compact ? `${x1.toFixed(1)}` : `x₁ = ${x1.toFixed(2)}`);
    drawBox(compact ? 8 : 10, yB - inBoxH / 2, inBoxW, inBoxH, compact ? `${x2.toFixed(1)}` : `x₂ = ${x2.toFixed(2)}`);
    if (compact) {
      ctx.fillStyle = '#818b9c';
      ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('x₁', 8, yA - inBoxH / 2 - 8);
      ctx.fillText('x₂', 8, yB - inBoxH / 2 - 8);
    }

    // edges with weights
    const drawWeightedEdge = (fromX: number, fromY: number, toX: number, toY: number, weight: number, label: string) => {
      const pos = weight >= 0;
      const col = pos ? '#ff8a5c' : '#6c9cff';
      ctx.strokeStyle = withAlpha(pos ? '#ff7a4d' : '#5b8cff', 0.28 + Math.min(0.65, Math.abs(weight) * 0.45));
      ctx.lineWidth = 1.2 + Math.min(3.2, Math.abs(weight) * 1.9);
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.bezierCurveTo(fromX + 42, fromY, toX - 40, toY, toX, toY);
      ctx.stroke();
      // moving dot proportional to weight
      const mx = fromX + (toX - fromX) * 0.5;
      const my = fromY + (toY - fromY) * 0.5;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(mx, my, compact ? 2.1 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      // weight pill
      const txt = compact ? `${label}${weight >= 0 ? '+' : ''}${weight.toFixed(1)}` : `${label} ${weight >= 0 ? '+' : ''}${weight.toFixed(2)}`;
      const ph = compact ? 16 : 18;
      ctx.font = `600 ${compact ? 8.5 : 10}px "JetBrains Mono Variable", monospace`;
      const tw = ctx.measureText(txt).width + (compact ? 8 : 12);
      const py = compact ? my - ph - 3 : my - 22;
      ctx.fillStyle = '#0b111b';
      roundRect(ctx, mx - tw / 2, py, tw, ph, 6);
      ctx.fill();
      ctx.strokeStyle = withAlpha(pos ? '#ff7a4d' : '#5b8cff', 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, mx, py + ph / 2 + 0.5);
    };

    drawWeightedEdge(10 + inBoxW, yA, sx - rSum - 2, sy - 5, w1, 'w₁');
    drawWeightedEdge(10 + inBoxW, yB, sx - rSum - 2, sy + 5, w2, 'w₂');

    // bias pill
    ctx.strokeStyle = 'rgba(243,240,230,0.2)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, sy + rSum + 2);
    ctx.lineTo(sx, sy + rSum + (compact ? 14 : 18));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 ${compact ? 8.5 : 10}px "JetBrains Mono Variable", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const btxt = compact ? `b=${b >= 0 ? '+' : ''}${b.toFixed(1)}` : `b = ${b >= 0 ? '+' : ''}${b.toFixed(2)}`;
    const bpy = sy + rSum + (compact ? 8 : 8);
    const bph = compact ? 16 : 18;
    const btw = ctx.measureText(btxt).width + (compact ? 8 : 12);
    ctx.fillStyle = '#182234';
    roundRect(ctx, sx - btw / 2, bpy, btw, bph, 6);
    ctx.fill();
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText(btxt, sx, bpy + bph / 2 + 0.5);

    // sum node
    ctx.fillStyle = '#141d2c';
    ctx.beginPath();
    ctx.arc(sx, sy, rSum, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#f3f0e6';
    ctx.font = `700 ${compact ? 14 : 17}px "Space Grotesk Variable", sans-serif`;
    ctx.fillText('Σ', sx, sy + 0.5);

    // arrow sum -> activation
    ctx.strokeStyle = 'rgba(243,240,230,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx + rSum, sy);
    ctx.lineTo(ax, sy);
    ctx.stroke();
    ctx.fillStyle = 'rgba(243,240,230,0.65)';
    ctx.beginPath();
    ctx.moveTo(ax, sy);
    ctx.lineTo(ax - 6, sy - 4);
    ctx.lineTo(ax - 6, sy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.font = `600 ${compact ? 8.5 : 10}px "JetBrains Mono Variable", monospace`;
    ctx.fillText(compact ? `z=${z.toFixed(1)}` : `z = ${z.toFixed(2)}`, (sx + rSum + ax) / 2 + (compact ? 1 : 0), sy - (compact ? 9 : 12));

    // activation box
    const boxW = compact ? 46 : 64;
    const boxH = compact ? 36 : 42;
    const bx = ax + 6;
    ctx.fillStyle = '#101827';
    roundRect(ctx, bx, sy - boxH / 2, boxW, boxH, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(243,240,230,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // mini curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx + 6, sy - boxH / 2 + 5, boxW - 12, boxH - 10);
    ctx.clip();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const zz = -5 + (i / 32) * 10;
      const yy = actFn(zz, act);
      const cxp = bx + 8 + (i / 32) * (boxW - 16);
      const cyp = sy + boxH / 2 - 7 - yy * (boxH - 14);
      if (i === 0) ctx.moveTo(cxp, cyp);
      else ctx.lineTo(cxp, cyp);
    }
    ctx.stroke();
    // current point on curve
    const curY = sy + boxH / 2 - 7 - out * (boxH - 14);
    const curX = bx + 8 + clamp((z + 5) / 10, 0, 1) * (boxW - 16);
    ctx.fillStyle = '#f3f0e6';
    ctx.beginPath();
    ctx.arc(curX, curY, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(ACT_LABEL[act], bx + boxW / 2, sy + boxH / 2 + (compact ? 10 : 12));

    // arrow -> output
    const arrowStart = bx + boxW + 2;
    const arrowEnd = ox - rOut - 3;
    if (arrowEnd > arrowStart + 8) {
      ctx.strokeStyle = 'rgba(243,240,230,0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(arrowStart, sy);
      ctx.lineTo(arrowEnd, sy);
      ctx.stroke();
      ctx.fillStyle = 'rgba(243,240,230,0.65)';
      ctx.beginPath();
      ctx.moveTo(arrowEnd, sy);
      ctx.lineTo(arrowEnd - 6, sy - 4);
      ctx.lineTo(arrowEnd - 6, sy + 4);
      ctx.closePath();
      ctx.fill();
    }
    // output node
    const on = out >= 0.5;
    if (on) {
      const grd = ctx.createRadialGradient(ox, sy, 4, ox, sy, 44);
      grd.addColorStop(0, 'rgba(255,106,61,0.35)');
      grd.addColorStop(1, 'rgba(255,106,61,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(ox, sy, 44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#141d2c';
    ctx.beginPath();
    ctx.arc(ox, sy, rOut, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = on ? accent : '#4f8cff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f3f0e6';
    ctx.font = `700 ${compact ? 10 : 12}px "JetBrains Mono Variable", monospace`;
    ctx.fillText(compact ? out.toFixed(2) : out.toFixed(2), ox, sy + 0.5);
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
    ctx.fillText(compact ? '输出' : '输出 a', ox, sy + rOut + (compact ? 11 : 13));

    // ================= plot =================
    const { px, py, s } = plotGeom(w, h);
    const X = (v: number) => px + ((v - D0) / (D1 - D0)) * s;
    const Y = (v: number) => py + s - ((v - D0) / (D1 - D0)) * s;

    // heatmap
    const N = 64;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = N;
    const tctx = tmp.getContext('2d')!;
    const img = tctx.createImageData(N, N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const vx = D0 + ((i + 0.5) / N) * (D1 - D0);
        const vy = D1 - ((j + 0.5) / N) * (D1 - D0);
        const a = actFn(w1 * vx + w2 * vy + b, act);
        const p = clamp(a, 0, 1);
        const r = c0.r + (c1.r - c0.r) * p;
        const g = c0.g + (c1.g - c0.g) * p;
        const bl = c0.b + (c1.b - c0.b) * p;
        const alpha = 0.16 + 0.58 * Math.abs(p - 0.5) * 2;
        const k = (j * N + i) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = bl;
        img.data[k + 3] = alpha * 255;
      }
    }
    tctx.putImageData(img, 0, 0);
    ctx.save();
    roundRect(ctx, px, py, s, s, 10);
    ctx.fillStyle = '#0a1019';
    ctx.fill();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, px, py, s, s);
    // grid
    for (let g = 0; g <= 10; g++) {
      const gx = X(g / 10);
      const gy = Y(g / 10);
      ctx.strokeStyle = g === 5 ? 'rgba(243,240,230,0.15)' : 'rgba(243,240,230,0.065)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, py);
      ctx.lineTo(gx, py + s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px, gy);
      ctx.lineTo(px + s, gy);
      ctx.stroke();
    }
    // boundary line (f = 0 crossings)
    const zT = actThreshold(act);
    const f = (vx: number, vy: number) => w1 * vx + w2 * vy + b - zT;
    const corners: [number, number][] = [
      [D0, D0],
      [D1, D0],
      [D1, D1],
      [D0, D1],
    ];
    const hits: [number, number][] = [];
    for (let e = 0; e < 4; e++) {
      const [xA, yA2] = corners[e];
      const [xB, yB2] = corners[(e + 1) % 4];
      const fA = f(xA, yA2);
      const fB = f(xB, yB2);
      if ((fA <= 0 && fB > 0) || (fA > 0 && fB <= 0)) {
        const t = fA / (fA - fB);
        hits.push([xA + (xB - xA) * t, yA2 + (yB2 - yA2) * t]);
      }
    }
    if (hits.length >= 2) {
      ctx.strokeStyle = 'rgba(255,255,255,0.88)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(X(hits[0][0]), Y(hits[0][1]));
      ctx.lineTo(X(hits[1][0]), Y(hits[1][1]));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    // border
    ctx.strokeStyle = 'rgba(243,240,230,0.16)';
    ctx.lineWidth = 1;
    roundRect(ctx, px, py, s, s, 10);
    ctx.stroke();

    // axis marks
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [0, 0.5, 1].forEach((v) => {
      ctx.fillText(String(v), X(v), py + s + 8);
    });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [0, 0.5, 1].forEach((v) => {
      ctx.fillText(String(v), px - 8, Y(v));
    });
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('x₁ →', px + s - 30, py + s + 20);
    ctx.save();
    ctx.translate(px - 30, py + 30);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'left';
    ctx.fillText('x₂ →', 0, 0);
    ctx.restore();

    // points
    points.forEach((pt) => {
      const cx = X(pt.x);
      const cy = Y(pt.y);
      const col = pt.label === 1 ? '#ff7a4d' : '#5b8cff';
      ctx.beginPath();
      ctx.arc(cx, cy, 13, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(col, 0.18);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = '#0a0f17';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#08101a';
      ctx.font = '700 9px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pt.label), cx, cy + 0.5);
    });

    // test input marker
    const tx = X(x1);
    const ty = Y(x2);
    const predOn = out >= 0.5;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(tx, ty, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = predOn ? accent : '#5b8cff';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(tx, ty, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // legend top-right of plot
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5b8cff';
    ctx.beginPath();
    ctx.arc(px + s - 96, py + 16, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('类别 0', px + s - 88, py + 16.5);
    ctx.fillStyle = '#ff7a4d';
    ctx.beginPath();
    ctx.arc(px + s - 44, py + 16, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('类别 1', px + s - 36, py + 16.5);

    // click hint if custom points? small bottom-left text
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(129,139,156,0.85)';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('点击坐标图可以添加自己的数据点', 14, h - 10);
  };

  const ref = useCanvas(draw, [w1, w2, b, act, x1, x2, points]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { px, py, s } = plotGeom(rect.width, rect.height);
    if (mx < px || mx > px + s || my < py || my > py + s) return;
    const vx = D0 + ((mx - px) / s) * (D1 - D0);
    const vy = D1 - ((my - py) / s) * (D1 - D0);
    setPoints((prev) => [...prev, { x: clamp(vx, 0, 1), y: clamp(vy, 0, 1), label: addLabel }]);
  };

  const msg =
    acc >= 0.999
      ? '这条直线把两类点完全分开了，说明当前权重和偏置刚好合适。'
      : preset === 'XOR'
        ? '无论怎么移动这条直线，都没法把 XOR 的两类点完全分开——单层神经元的天花板就在这里。'
        : `有 ${points.length - correct} 个点站错了队。试试调大某个权重，或者移动偏置这条“门槛”。`;

  return (
    <LabFrame
      title="单神经元调参台"
      hint="调权重 w、偏置 b 和激活函数，看神经元的判断边界怎样移动；点击坐标图还能添加自己的数据点。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box" style={{ height: 500 }}>
            <canvas ref={ref} onClick={onCanvasClick} style={{ cursor: 'crosshair' }} aria-label="神经元计算与二维分类边界图" />
          </div>
          <div className="lab-note">
            <b>正在发生什么：</b>
            {msg}
          </div>
        </div>
        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">数据任务 · 点一下换题</div>
            <div className="chip-row">
              {(Object.keys(PRESETS) as PresetName[]).map((name) => (
                <button
                  type="button"
                  key={name}
                  className={`lab-chip ${preset === name ? 'is-active' : ''}`}
                  onClick={() => loadPreset(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="lab-note">{PRESETS[preset].desc}</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">旋钮 · 权重与偏置</div>
            <LabSlider label="权重 w₁（x₁ 的话语权）" value={w1} min={-2} max={2} step={0.05} onChange={setW1} format={(v) => v.toFixed(2)} />
            <LabSlider label="权重 w₂（x₂ 的话语权）" value={w2} min={-2} max={2} step={0.05} onChange={setW2} format={(v) => v.toFixed(2)} />
            <LabSlider label="偏置 b（门槛的高低）" value={b} min={-2} max={2} step={0.05} onChange={setB} format={(v) => v.toFixed(2)} />
            <LabSegmented
              label="激活函数 · 要不要“压一下”"
              options={[
                { value: 'sigmoid', label: 'Sigmoid' },
                { value: 'tanh', label: 'Tanh' },
                { value: 'relu', label: 'ReLU' },
                { value: 'step', label: '阶跃' },
              ]}
              value={act}
              onChange={setAct}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">测试一个输入</div>
            <LabSlider label="输入 x₁" value={x1} min={0} max={1} step={0.05} onChange={setX1} format={(v) => v.toFixed(2)} />
            <LabSlider label="输入 x₂" value={x2} min={0} max={1} step={0.05} onChange={setX2} format={(v) => v.toFixed(2)} />
            <div className="stat-grid cols-3">
              <StatTile label="加权和 z" value={z.toFixed(2)} />
              <StatTile label="输出 a" value={out.toFixed(2)} accent />
              <StatTile label="当前准确率" value={`${Math.round(acc * 100)}%`} />
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">自定义数据点</div>
            <LabSegmented
              label="点击画布时添加的类别"
              compact
              options={[
                { value: '1', label: '类别 1（橙）' },
                { value: '0', label: '类别 0（蓝）' },
              ]}
              value={String(addLabel) as '0' | '1'}
              onChange={(v) => setAddLabel(Number(v) as 0 | 1)}
            />
            <div className="btn-row">
              <LabBtn onClick={() => setPoints(PRESETS[preset].pts.map((p) => ({ ...p })))}>
                <Eraser size={13} /> 清空我加的点
              </LabBtn>
              <span className="lab-note" style={{ border: 'none', padding: 0 }}>
                <Plus size={11} style={{ verticalAlign: -1 }} /> 共 {points.length} 个点
              </span>
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
