import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type LandKey = 'valley' | 'curved' | 'saddle';
type OptKey = 'sgd' | 'momentum' | 'rmsprop' | 'adam';

const DOMAIN = 2.8;
const MAX_STEPS = 140;

const LANDS: Record<
  LandKey,
  {
    label: string;
    note: string;
    f: (x: number, y: number) => number;
    grad: (x: number, y: number) => [number, number];
    lr: number;
    start: [number, number];
    minima: [number, number][];
    tip: string;
  }
> = {
  valley: {
    label: '狭长峡谷',
    note: 'x 方向很平缓，y 方向是陡壁。SGD 在两个方向用同一个步长：陡的方向不敢迈大步，平的方向就挪得慢。',
    f: (x, y) => 0.04 * x * x + 0.9 * y * y,
    grad: (x, y) => [0.08 * x, 1.8 * y],
    lr: 0.08,
    start: [-2.4, 1.4],
    minima: [[0, 0]],
    tip: '把动量调到 0.9 再跑，看琥珀色曲线是否一骑绝尘。',
  },
  curved: {
    label: '弯曲峡谷',
    note: '谷底是一条弯弯曲曲的抛物线，最陡的方向并不总是指向终点，考验优化器转弯的能力。',
    f: (x, y) => 0.04 * (1 - x) * (1 - x) + 0.35 * (y - x * x) * (y - x * x),
    grad: (x, y) => [-0.08 * (1 - x) - 1.4 * x * (y - x * x), 0.7 * (y - x * x)],
    lr: 0.03,
    start: [-1.7, 1.2],
    minima: [[1, 1]],
    tip: '试试把学习率减半：Adam 和 RMSProp 对步长不那么敏感。',
  },
  saddle: {
    label: '鞍点地形',
    note: '中间看似平地，其实是马鞍：横着是谷，竖着是脊。起点稍偏一点，有的选手会先滑到鞍点附近再绕出去。',
    f: (x, y) => 0.05 + 0.08 * (x * x - y * y) + 0.04 * (x * x + y * y) * (x * x + y * y),
    grad: (x, y) => [
      0.16 * x + 0.16 * x * (x * x + y * y),
      -0.16 * y + 0.16 * y * (x * x + y * y),
    ],
    lr: 0.05,
    start: [1.7, 0.22],
    minima: [
      [0, 1],
      [0, -1],
    ],
    tip: '把起点 y₀ 调到 0.05 左右再跑：看看谁最快离开鞍点。',
  },
};

const OPT_DEFS: { key: OptKey; name: string; color: string; desc: string }[] = [
  { key: 'sgd', name: 'SGD', color: '#a7b0c0', desc: '只看当前梯度，老实迈步' },
  { key: 'momentum', name: 'Momentum', color: '#ffb347', desc: '带上历史惯性' },
  { key: 'rmsprop', name: 'RMSProp', color: '#3fd7c4', desc: '按方向缩放步长' },
  { key: 'adam', name: 'Adam', color: '#ff6a3d', desc: '动量 + 自适应步长' },
];

type OptState = {
  key: OptKey;
  name: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sx: number;
  sy: number;
  mx: number;
  my: number;
  t: number;
  trail: [number, number][];
  losses: number[];
  dead: boolean;
  diverged: boolean;
};

function makeOpt(def: (typeof OPT_DEFS)[number], land: LandKey): OptState {
  const [x0, y0] = LANDS[land].start;
  return {
    key: def.key,
    name: def.name,
    color: def.color,
    x: x0,
    y: y0,
    vx: 0,
    vy: 0,
    sx: 0,
    sy: 0,
    mx: 0,
    my: 0,
    t: 0,
    trail: [[x0, y0]],
    losses: [LANDS[land].f(x0, y0)],
    dead: false,
    diverged: false,
  };
}

export default function Lab08Optimizer() {
  const [land, setLand] = useState<LandKey>('valley');
  const [lr, setLr] = useState(LANDS.valley.lr);
  const [beta1, setBeta1] = useState(0.9);
  const [beta2, setBeta2] = useState(0.999);
  const [startX, setStartX] = useState(LANDS.valley.start[0]);
  const [startY, setStartY] = useState(LANDS.valley.start[1]);
  const [active, setActive] = useState<OptKey[]>(['sgd', 'momentum', 'rmsprop', 'adam']);
  const [speed, setSpeed] = useState('2');
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);
  const optsRef = useRef<OptState[]>([]);
  const stepsRef = useRef(0);

  const init = (
    landKey: LandKey,
    sx: number,
    sy: number,
    activeKeys: OptKey[],
  ) => {
    optsRef.current = OPT_DEFS.filter((d) => activeKeys.includes(d.key)).map((d) => {
      const o = makeOpt(d, landKey);
      o.x = sx;
      o.y = sy;
      o.trail = [[sx, sy]];
      o.losses = [LANDS[landKey].f(sx, sy)];
      return o;
    });
    stepsRef.current = 0;
    setTick((t) => t + 1);
  };

  const resetSim = () => {
    setRunning(false);
    init(land, startX, startY, active);
  };

  const resetAll = () => {
    const L = LANDS.valley;
    setLand('valley');
    setLr(L.lr);
    setBeta1(0.9);
    setBeta2(0.999);
    setStartX(L.start[0]);
    setStartY(L.start[1]);
    setActive(['sgd', 'momentum', 'rmsprop', 'adam']);
    setSpeed('2');
    setRunning(false);
    optsRef.current = OPT_DEFS.map((d) => makeOpt(d, 'valley'));
    stepsRef.current = 0;
    setTick((t) => t + 1);
  };
  useLabReset(resetAll);

  // whenever config changes, reset race to start line
  useEffect(() => {
    optsRef.current = OPT_DEFS.filter((d) => active.includes(d.key)).map((d) => {
      const o = makeOpt(d, land);
      o.x = startX;
      o.y = startY;
      o.trail = [[startX, startY]];
      o.losses = [LANDS[land].f(startX, startY)];
      return o;
    });
    stepsRef.current = 0;
    setRunning(false);
    setTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, lr, beta1, beta2, startX, startY, active.join(',')]);

  const advance = (n: number) => {
    const L = LANDS[land];
    let anyAlive = false;
    for (let s = 0; s < n; s++) {
      if (stepsRef.current >= MAX_STEPS) break;
      for (const o of optsRef.current) {
        if (o.dead) continue;
        const [gx, gy] = L.grad(o.x, o.y);
        let nx = o.x;
        let ny = o.y;
        o.t += 1;
        if (o.key === 'sgd') {
          nx -= lr * gx;
          ny -= lr * gy;
        } else if (o.key === 'momentum') {
          o.vx = beta1 * o.vx + gx;
          o.vy = beta1 * o.vy + gy;
          nx -= lr * o.vx;
          ny -= lr * o.vy;
        } else if (o.key === 'rmsprop') {
          o.sx = beta2 * o.sx + (1 - beta2) * gx * gx;
          o.sy = beta2 * o.sy + (1 - beta2) * gy * gy;
          nx -= (lr * gx) / (Math.sqrt(o.sx) + 1e-8);
          ny -= (lr * gy) / (Math.sqrt(o.sy) + 1e-8);
        } else {
          o.mx = beta1 * o.mx + (1 - beta1) * gx;
          o.my = beta1 * o.my + (1 - beta1) * gy;
          o.sx = beta2 * o.sx + (1 - beta2) * gx * gx;
          o.sy = beta2 * o.sy + (1 - beta2) * gy * gy;
          const mxh = o.mx / (1 - Math.pow(beta1, o.t));
          const myh = o.my / (1 - Math.pow(beta1, o.t));
          const sxh = o.sx / (1 - Math.pow(beta2, o.t));
          const syh = o.sy / (1 - Math.pow(beta2, o.t));
          nx -= (lr * mxh) / (Math.sqrt(sxh) + 1e-8);
          ny -= (lr * myh) / (Math.sqrt(syh) + 1e-8);
        }
        const moved = Math.hypot(nx - o.x, ny - o.y);
        o.x = nx;
        o.y = ny;
        const loss = L.f(nx, ny);
        o.trail.push([nx, ny]);
        o.losses.push(loss);
        if (!Number.isFinite(loss) || Math.abs(nx) > 3.9 || Math.abs(ny) > 3.9) {
          o.dead = true;
          o.diverged = true;
        } else {
          const [ngx, ngy] = L.grad(nx, ny);
          if (Math.hypot(ngx, ngy) < 1.5e-4 || moved < 1e-5) {
            o.dead = true;
            o.diverged = false;
          }
        }
      }
      stepsRef.current += 1;
      const alive = optsRef.current.some((o) => !o.dead);
      if (alive) anyAlive = true;
      else break;
    }
    setTick((t) => t + 1);
    if (!anyAlive || stepsRef.current >= MAX_STEPS) setRunning(false);
  };

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => advance(Number(speed)), 60);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, speed, land, lr, beta1, beta2]);

  const allDone = stepsRef.current >= MAX_STEPS || optsRef.current.every((o) => o.dead);

  const toggleOpt = (key: OptKey) => {
    setActive((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  function advanceOne() {
    if (allDone) return;
    setRunning(false);
    advance(1);
  }

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const opts = optsRef.current;
    const L = LANDS[land];
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== left: contour landscape + trails =====
    const leftW = w * 0.54;
    const s = Math.min(leftW - 26, h - 46);
    const px = (leftW - s) / 2;
    const py = 32;
    const X = (x: number) => px + ((x + DOMAIN) / (2 * DOMAIN)) * s;
    const Y = (y: number) => py + s - ((y + DOMAIN) / (2 * DOMAIN)) * s;

    // compute f range
    let fmin = Infinity;
    let fmax = -Infinity;
    const GN = 56;
    for (let j = 0; j < GN; j++) {
      for (let i = 0; i < GN; i++) {
        const x = -DOMAIN + ((i + 0.5) / GN) * 2 * DOMAIN;
        const y = DOMAIN - ((j + 0.5) / GN) * 2 * DOMAIN;
        const f = L.f(x, y);
        fmin = Math.min(fmin, f);
        fmax = Math.max(fmax, f);
      }
    }
    const range = Math.max(1e-6, fmax - fmin);
    const norm = (f: number) => Math.log1p(((f - fmin) / range) * 9) / Math.log(10);

    // offscreen terrain with contour bands
    const N = 150;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = N;
    const tctx = tmp.getContext('2d')!;
    const img = tctx.createImageData(N, N);
    const bands = 13;
    const lowC = [13, 27, 48];
    const highC = [46, 69, 104];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = -DOMAIN + ((i + 0.5) / N) * 2 * DOMAIN;
        const y = DOMAIN - ((j + 0.5) / N) * 2 * DOMAIN;
        const u = clamp(norm(L.f(x, y)), 0, 1);
        const band = Math.floor(u * bands);
        const u2 = clamp(u + (band % 2 === 0 ? 0.035 : -0.02), 0, 1);
        const r = lowC[0] + (highC[0] - lowC[0]) * u2;
        const g = lowC[1] + (highC[1] - lowC[1]) * u2;
        const b = lowC[2] + (highC[2] - lowC[2]) * u2;
        const k = (j * N + i) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
    }
    tctx.putImageData(img, 0, 0);
    ctx.save();
    roundRect(ctx, px, py, s, s, 12);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, px, py, s, s);

    // contour edge lines
    ctx.strokeStyle = 'rgba(8,13,22,0.35)';
    ctx.lineWidth = 0.7;
    for (let b = 1; b < bands; b++) {
      const tau = b / bands;
      // sample iso-contour via marching squares on coarse grid
      const M = 44;
      const val = (i: number, j: number) => {
        const x = -DOMAIN + (i / M) * 2 * DOMAIN;
        const y = -DOMAIN + (j / M) * 2 * DOMAIN;
        return norm(L.f(x, y)) - tau;
      };
      ctx.beginPath();
      for (let j = 0; j < M; j++) {
        for (let i = 0; i < M; i++) {
          const v00 = val(i, j);
          const v10 = val(i + 1, j);
          const v01 = val(i, j + 1);
          const v11 = val(i + 1, j + 1);
          const pts: [number, number][] = [];
          const x0 = -DOMAIN + (i / M) * 2 * DOMAIN;
          const x1 = -DOMAIN + ((i + 1) / M) * 2 * DOMAIN;
          const y0 = -DOMAIN + (j / M) * 2 * DOMAIN;
          const y1 = -DOMAIN + ((j + 1) / M) * 2 * DOMAIN;
          const interp = (a: number, b: number) => a / (a - b);
          if ((v00 < 0) !== (v10 < 0)) {
            const t = interp(v00, v10);
            pts.push([x0 + (x1 - x0) * t, y0]);
          }
          if ((v10 < 0) !== (v11 < 0)) {
            const t = interp(v10, v11);
            pts.push([x1, y0 + (y1 - y0) * t]);
          }
          if ((v01 < 0) !== (v11 < 0)) {
            const t = interp(v01, v11);
            pts.push([x0 + (x1 - x0) * t, y1]);
          }
          if ((v00 < 0) !== (v01 < 0)) {
            const t = interp(v00, v01);
            pts.push([x0, y0 + (y1 - y0) * t]);
          }
          if (pts.length >= 2) {
            ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
            ctx.lineTo(X(pts[1][0]), Y(pts[1][1]));
            if (pts.length === 4) {
              ctx.moveTo(X(pts[2][0]), Y(pts[2][1]));
              ctx.lineTo(X(pts[3][0]), Y(pts[3][1]));
            }
          }
        }
      }
      ctx.stroke();
    }

    // grid & axes
    ctx.strokeStyle = 'rgba(243,240,230,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(0), py);
    ctx.lineTo(X(0), py + s);
    ctx.moveTo(px, Y(0));
    ctx.lineTo(px + s, Y(0));
    ctx.stroke();
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#9aa6bb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [-2, 0, 2].forEach((v) => ctx.fillText(String(v), X(v), py + s + 6));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [-2, 0, 2].forEach((v) => ctx.fillText(String(v), px - 5, Y(v)));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillText(L.label, px + 10, py + 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(192,197,207,0.7)';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('等高线越密 = 坡越陡', px + s - 10, py + 10);

    // minima markers
    L.minima.forEach(([mx, my]) => {
      const cx = X(mx);
      const cy = Y(my);
      ctx.strokeStyle = 'rgba(196,242,107,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(196,242,107,0.95)';
      ctx.fill();
    });

    // trails
    opts.forEach((o) => {
      if (o.trail.length > 1) {
        ctx.strokeStyle = withAlpha(o.color, 0.9);
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        o.trail.forEach(([tx, ty], i) => {
          if (i === 0) ctx.moveTo(X(tx), Y(ty));
          else ctx.lineTo(X(tx), Y(ty));
        });
        ctx.stroke();
      }
      const cx = X(o.x);
      const cy = Y(o.y);
      if (o.dead && o.diverged) {
        ctx.strokeStyle = withAlpha(o.color, 0.8);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(clamp(cx, px + 12, px + s - 12), clamp(cy, py + 12, py + s - 12), 5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.shadowColor = o.color;
        ctx.shadowBlur = 12;
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#080c13';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(243,240,230,0.18)';
    ctx.lineWidth = 1;
    roundRect(ctx, px + 0.5, py + 0.5, s - 1, s - 1, 12);
    ctx.stroke();

    // ===== right: log-loss curves =====
    const rx0 = leftW + 42;
    const rx1 = w - 20;
    const ry0 = 44;
    const ry1 = h - 46;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillText('损失下降曲线 · 对数刻度', leftW + 14, 12);
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText(`第 ${stepsRef.current} / ${MAX_STEPS} 步`, leftW + 14, 27);

    const logs: number[] = [];
    opts.forEach((o) => o.losses.forEach((v) => logs.push(Math.log10(v + 1e-3))));
    let lo = Math.min(...logs, -1.2);
    let hi = Math.max(...logs, 0.4);
    if (hi - lo < 1) hi = lo + 1;
    lo = Math.floor(lo - 0.15);
    hi = Math.ceil(hi + 0.15);
    const TX = (i: number) => rx0 + (i / MAX_STEPS) * (rx1 - rx0);
    const TY = (v: number) => ry1 - ((v - lo) / (hi - lo)) * (ry1 - ry0);

    // frame
    ctx.strokeStyle = 'rgba(243,240,230,0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx0 + 0.5, ry0 + 0.5, rx1 - rx0 - 1, ry1 - ry0 - 1);
    // y grid ticks
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const v = lo + ((hi - lo) * i) / ticks;
      const yy = TY(v);
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.beginPath();
      ctx.moveTo(rx0, yy);
      ctx.lineTo(rx1, yy);
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`10^${v.toFixed(1)}`, rx0 - 6, yy);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [0, 35, 70, 105, 140].forEach((st) => {
      ctx.fillStyle = '#818b9c';
      ctx.fillText(String(st), TX(st), ry1 + 7);
    });
    ctx.fillStyle = '#818b9c';
    ctx.fillText('迭代步数 →', (rx0 + rx1) / 2, ry1 + 23);

    opts.forEach((o) => {
      if (o.losses.length < 2) return;
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      o.losses.forEach((v, i) => {
        const px2 = TX(i);
        const py2 = TY(clamp(Math.log10(v + 1e-3), lo, hi));
        if (i === 0) ctx.moveTo(px2, py2);
        else ctx.lineTo(px2, py2);
      });
      ctx.stroke();
      const lastV = o.losses[o.losses.length - 1];
      const lx = TX(o.losses.length - 1);
      const ly = TY(clamp(Math.log10(lastV + 1e-3), lo, hi));
      ctx.fillStyle = '#080c13';
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  const ref = useCanvas(draw, [tick, land]);

  const startRace = () => {
    if (allDone) {
      init(land, startX, startY, active);
      setRunning(true);
    } else {
      setRunning(true);
    }
  };

  const opts = optsRef.current;

  return (
    <LabFrame
      title="优化器竞速场"
      hint="四个优化器从同一个点出发，在同一片地形上各自找路。调学习率、动量和起点，看谁先到谷底、谁在半路震荡。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box opt-box" style={{ height: 472 }}>
            <div className="opt-inner">
              <canvas ref={ref} aria-label="四种优化器在同一损失地形上的轨迹与损失曲线对比" />
            </div>
          </div>
          <div className="opt-legend">
            {OPT_DEFS.map((d) => (
              <span key={d.key} className="opt-legend-item">
                <i style={{ background: d.color }} />
                <b>{d.name}</b>
                <em>{d.desc}</em>
              </span>
            ))}
            <span className="opt-legend-min">
              <i />
              谷底候选点
            </span>
          </div>
          <div className="lab-note">
            <b>看哪里：</b>左边是轨迹（越直越快，打转说明在陡壁间震荡）；右边是对数刻度的损失曲线，一眼看出谁降了一个数量级。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">地形与起跑线</div>
            <div className="chip-row">
              {(Object.keys(LANDS) as LandKey[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  className={`lab-chip ${land === k ? 'is-active' : ''}`}
                  onClick={() => {
                    setLand(k);
                    setLr(LANDS[k].lr);
                    setStartX(LANDS[k].start[0]);
                    setStartY(LANDS[k].start[1]);
                  }}
                >
                  {LANDS[k].label}
                </button>
              ))}
            </div>
            <div className="lab-note">{LANDS[land].note}</div>
            <LabSlider label="起点 x₀" value={startX} min={-2.4} max={2.4} step={0.1} onChange={setStartX} format={(v) => v.toFixed(1)} />
            <LabSlider label="起点 y₀" value={startY} min={-2.4} max={2.4} step={0.1} onChange={setStartY} format={(v) => v.toFixed(1)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">参赛选手 · 点一下上/下场</div>
            <div className="opt-list">
              {OPT_DEFS.map((d) => {
                const on = active.includes(d.key);
                const st = opts.find((o) => o.key === d.key);
                return (
                  <button
                    type="button"
                    key={d.key}
                    className={`opt-item ${on ? 'is-on' : ''}`}
                    onClick={() => toggleOpt(d.key)}
                  >
                    <span className="opt-item-dot" style={{ background: d.color }} />
                    <span className="opt-item-name">
                      {d.name}
                      <em>{d.desc}</em>
                    </span>
                    <span className="opt-item-loss">
                      {on && st ? (st.diverged ? '飞出' : st.losses[st.losses.length - 1].toFixed(4)) : '未上场'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">超参数 · 改完自动回到起跑线</div>
            <LabSlider label="学习率 η（所有选手共用）" value={lr} min={0.005} max={0.25} step={0.005} onChange={setLr} format={(v) => v.toFixed(3)} />
            <LabSlider label="动量 β₁（Momentum 与 Adam 用）" value={beta1} min={0.5} max={0.99} step={0.01} onChange={setBeta1} format={(v) => v.toFixed(2)} />
            <LabSlider label="衰减率 β₂（RMSProp 与 Adam 用）" value={beta2} min={0.8} max={0.999} step={0.001} onChange={setBeta2} format={(v) => v.toFixed(3)} />
            <LabSegmented
              label="播放速度"
              compact
              options={[
                { value: '1', label: '1× 慢放' },
                { value: '2', label: '2×' },
                { value: '4', label: '4× 快进' },
              ]}
              value={speed}
              onChange={setSpeed}
            />
          </div>

          <div className="ctl-group">
            <div className="btn-row">
              <LabBtn variant="primary" onClick={running ? () => setRunning(false) : startRace}>
                {running ? <Pause size={14} /> : allDone ? <RotateCcw size={14} /> : <Play size={14} />}
                {running ? '暂停竞速' : allDone ? '重新竞速' : '开始竞速'}
              </LabBtn>
              <LabBtn onClick={advanceOne} disabled={running || allDone}>
                <StepForward size={14} /> 单步
              </LabBtn>
              <LabBtn onClick={resetSim}>
                <RotateCcw size={14} /> 回到起点
              </LabBtn>
            </div>
            <div className="stat-grid cols-3">
              <StatTile label="已跑步数" value={stepsRef.current} />
              <StatTile label="剩余选手" value={opts.filter((o) => !o.dead).length} />
              <StatTile label="当前学习率" value={lr.toFixed(3)} accent />
            </div>
            <LabNote>
              <b>试试：</b>{LANDS[land].tip}
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
