import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect } from '../lib/math';

type PresetKey = 'shear' | 'rotate' | 'stretch' | 'mirror' | 'flatten';

const PRESETS: Record<PresetKey, { label: string; m: [number, number, number, number]; note: string }> = {
  shear: { label: '剪切', m: [1, 1, 0, 1], note: '横向推一把：上面的点往右滑，面积不变。' },
  rotate: { label: '旋转 90°', m: [0, -1, 1, 0], note: '整个平面逆时针转 90°，长度和面积都不变。' },
  stretch: { label: '拉伸', m: [1.5, 0, 0, 0.6], note: '横向拉长 1.5 倍，纵向压扁到 0.6 倍。' },
  mirror: { label: '镜像', m: [-1, 0, 0, 1], note: '左右翻转：面积大小不变，但方向反了（行列式为负）。' },
  flatten: { label: '压扁', m: [1, 1, 0.5, 0.5], note: '整个平面被压到一条直线上——信息丢失了，行列式为 0。' },
};

const RANGE = 3.4;

function arrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  width = 2,
  dashed = false,
) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 1) return;
  const head = Math.min(11, len * 0.32);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (dashed) ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1 - Math.cos(ang) * head * 0.7, y1 - Math.sin(ang) * head * 0.7);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(ang - 0.42) * head, y1 - Math.sin(ang - 0.42) * head);
  ctx.lineTo(x1 - Math.cos(ang + 0.42) * head, y1 - Math.sin(ang + 0.42) * head);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function Lab03Matrix() {
  const [preset, setPreset] = useState<PresetKey>('shear');
  const [a, setA] = useState(1);
  const [b, setB] = useState(1);
  const [c, setC] = useState(0);
  const [d, setD] = useState(1);
  const [vx, setVx] = useState(1.2);
  const [vy, setVy] = useState(0.6);
  const [t, setT] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [calcMode, setCalcMode] = useState<'vector' | 'row'>('vector');
  const rafRef = useRef(0);

  const reset = () => {
    const p = PRESETS.shear;
    setPreset('shear');
    [setA, setB, setC, setD].forEach((fn, i) => fn(p.m[i]));
    setVx(1.2);
    setVy(0.6);
    setT(1);
    setPlaying(false);
    setCalcMode('vector');
  };
  useLabReset(reset);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setT((prev) => Math.min(1, prev + dt * 0.7));
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

  useEffect(() => {
    if (playing && t >= 1) setPlaying(false);
  }, [t, playing]);

  const loadPreset = (key: PresetKey) => {
    const p = PRESETS[key];
    setPreset(key);
    setA(p.m[0]);
    setB(p.m[1]);
    setC(p.m[2]);
    setD(p.m[3]);
    setT(0);
    setPlaying(true);
  };

  const setEntry = (which: 'a' | 'b' | 'c' | 'd', v: number) => {
    setPlaying(false);
    setT(1);
    if (which === 'a') setA(v);
    else if (which === 'b') setB(v);
    else if (which === 'c') setC(v);
    else setD(v);
  };

  const togglePlay = () => {
    if (t >= 0.999) setT(0);
    setPlaying((p) => !p);
  };

  const det = a * d - b * c;
  const ax = a * vx + b * vy;
  const ay = c * vx + d * vy;
  // interpolated matrix for visuals
  const ma = 1 + (a - 1) * t;
  const mb = b * t;
  const mc = c * t;
  const md = 1 + (d - 1) * t;

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const pad = 26;
    const size = Math.min(w - pad * 2, h - pad * 2);
    const ox = w / 2;
    const oy = h / 2;
    const s = size / (RANGE * 2);
    const X = (x: number) => ox + x * s;
    const Y = (y: number) => oy - y * s;

    const plotL = X(-RANGE);
    const plotT = Y(RANGE);
    const plotS = RANGE * 2 * s;
    ctx.save();
    roundRect(ctx, plotL, plotT, plotS, plotS, 14);
    ctx.fillStyle = '#0a1019';
    ctx.fill();
    ctx.clip();

    // subtle original grid
    ctx.strokeStyle = 'rgba(243,240,230,0.055)';
    ctx.lineWidth = 1;
    for (let k = -Math.ceil(RANGE); k <= Math.ceil(RANGE); k++) {
      ctx.beginPath();
      ctx.moveTo(X(k), 0);
      ctx.lineTo(X(k), h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, Y(k));
      ctx.lineTo(w, Y(k));
      ctx.stroke();
    }
    // axes
    ctx.strokeStyle = 'rgba(243,240,230,0.2)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(w, Y(0));
    ctx.moveTo(X(0), 0);
    ctx.lineTo(X(0), h);
    ctx.stroke();

    // original unit square (dashed)
    ctx.strokeStyle = 'rgba(243,240,230,0.26)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    ctx.lineTo(X(1), Y(0));
    ctx.lineTo(X(1), Y(1));
    ctx.lineTo(X(0), Y(1));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    // transformed grid lines
    const M = (x: number, y: number) => [ma * x + mb * y, mc * x + md * y] as const;
    ctx.strokeStyle = 'rgba(255,115,70,0.30)';
    ctx.lineWidth = 1.1;
    const K = Math.ceil(RANGE) + 3;
    for (let k = -K; k <= K; k++) {
      const p1 = M(k, -K);
      const p2 = M(k, K);
      ctx.beginPath();
      ctx.moveTo(X(p1[0]), Y(p1[1]));
      ctx.lineTo(X(p2[0]), Y(p2[1]));
      ctx.stroke();
      const q1 = M(-K, k);
      const q2 = M(K, k);
      ctx.beginPath();
      ctx.moveTo(X(q1[0]), Y(q1[1]));
      ctx.lineTo(X(q2[0]), Y(q2[1]));
      ctx.stroke();
    }

    // transformed unit square
    const s0 = M(0, 0);
    const s1 = M(1, 0);
    const s2 = M(1, 1);
    const s3 = M(0, 1);
    ctx.beginPath();
    ctx.moveTo(X(s0[0]), Y(s0[1]));
    ctx.lineTo(X(s1[0]), Y(s1[1]));
    ctx.lineTo(X(s2[0]), Y(s2[1]));
    ctx.lineTo(X(s3[0]), Y(s3[1]));
    ctx.closePath();
    const grd = ctx.createLinearGradient(X(s3[0]), Y(s3[1]), X(s1[0]), Y(s1[1]));
    grd.addColorStop(0, 'rgba(255,106,61,0.34)');
    grd.addColorStop(1, 'rgba(255,179,71,0.14)');
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.strokeStyle = '#ff7a4d';
    ctx.lineWidth = 2;
    ctx.stroke();

    // basis vectors
    arrow(ctx, X(0), Y(0), X(ma), Y(mc), '#ffb347', 2.6);
    arrow(ctx, X(0), Y(0), X(mb), Y(md), '#3fd7c4', 2.6);
    // ghost original basis
    arrow(ctx, X(0), Y(0), X(1), Y(0), 'rgba(255,179,71,0.35)', 1.5, true);
    arrow(ctx, X(0), Y(0), X(0), Y(1), 'rgba(63,215,196,0.35)', 1.5, true);

    // test vector: original and transformed
    arrow(ctx, X(0), Y(0), X(vx), Y(vy), 'rgba(91,139,255,0.85)', 2, true);
    const tvx = ma * vx + mb * vy;
    const tvy = mc * vx + md * vy;
    arrow(ctx, X(0), Y(0), X(tvx), Y(tvy), '#f6f2e8', 3);

    // labels
    const label = (text: string, x: number, y: number, color: string, align: CanvasTextAlign = 'center') => {
      ctx.font = '600 11px "JetBrains Mono Variable", monospace';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width + 12;
      let bx = x;
      if (align === 'center') bx = x - tw / 2;
      else if (align === 'right') bx = x - tw;
      ctx.fillStyle = 'rgba(9,13,21,0.88)';
      roundRect(ctx, bx, y - 10, tw, 20, 6);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(text, bx + tw / 2, y + 0.5);
    };
    const off = (x: number, y: number, r: number) => {
      const len = Math.hypot(x, y) || 1;
      return [X(x) + (x / len) * r, Y(y) - (y / len) * r] as const;
    };
    if (Math.hypot(ma, mc) > 0.2) {
      const [lx, ly] = off(ma, mc, 18);
      label('î', lx, ly, '#ffb347');
    }
    if (Math.hypot(mb, md) > 0.2) {
      const [lx, ly] = off(mb, md, 18);
      label('ĵ', lx, ly, '#3fd7c4');
    }
    if (Math.hypot(tvx, tvy) > 0.2) {
      const [lx, ly] = off(tvx, tvy, 20);
      label(calcMode === 'vector' ? 'Av' : 'A·v', lx, ly, '#f6f2e8');
    }
    if (Math.hypot(vx, vy) > 0.2) {
      const [lx, ly] = off(vx, vy, 18);
      ctx.globalAlpha = t > 0.7 ? 0.45 : 1;
      label('v', lx, ly, '#8fb0ff');
      ctx.globalAlpha = 1;
    }

    // HUD top-left
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 10.5px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = 'rgba(192,197,207,0.78)';
    ctx.fillText(`M(t) = (1−t)·I + t·A     t = ${t.toFixed(2)}`, 14, 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = t < 0.02 ? 'rgba(255,179,71,0.85)' : 'rgba(255,122,77,0.9)';
    ctx.fillText(t < 0.02 ? '身份变换 I（还没动手）' : t > 0.98 ? '变换完成 A' : '正在变形…', w - 14, 12);

    ctx.restore();
    ctx.strokeStyle = 'rgba(243,240,230,0.15)';
    ctx.lineWidth = 1;
    roundRect(ctx, plotL, plotT, plotS, plotS, 14);
    ctx.stroke();
  };

  const ref = useCanvas(draw, [a, b, c, d, vx, vy, t, calcMode]);

  const detText =
    Math.abs(det) < 0.02
      ? '空间被压扁到一条线，面积变为 0，信息不可逆地丢失了。'
      : det < 0
        ? `面积被放大到原来的 ${Math.abs(det).toFixed(2)} 倍，同时发生了一次镜像翻转。`
        : `单位方格的面积变成原来的 ${det.toFixed(2)} 倍，方向保持。`;

  return (
    <LabFrame
      title="矩阵流水线"
      hint="矩阵不是一堆数字，而是一台“变形机器”：它把平面上的每个点搬到新位置。改矩阵、拖向量，再按播放看它一步步变形。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box" style={{ height: 460 }}>
            <canvas ref={ref} aria-label="矩阵对二维平面的线性变换动画" />
          </div>
          <div className="mat-calc">
            <div className="mat-calc-head">
              <span className="panel-title" style={{ margin: 0 }}>
                逐行点积 · <b>输出是怎么算出来的</b>
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--lab-muted)' }}>
                [2×2] × [2×1] = [2×1]
              </span>
            </div>
            <div className="mat-eq-row">
              <span className="mat-eq-lhs">x′</span>
              <span className="mat-eq-body">
                = {a.toFixed(2)} × {vx.toFixed(2)} + {b.toFixed(2)} × {vy.toFixed(2)} ={' '}
                <b style={{ color: '#ff8a5c' }}>{ax.toFixed(2)}</b>
              </span>
            </div>
            <div className="mat-eq-row">
              <span className="mat-eq-lhs">y′</span>
              <span className="mat-eq-body">
                = {c.toFixed(2)} × {vx.toFixed(2)} + {d.toFixed(2)} × {vy.toFixed(2)} ={' '}
                <b style={{ color: '#ff8a5c' }}>{ay.toFixed(2)}</b>
              </span>
            </div>
            <div className="lab-note" style={{ marginTop: 2 }}>
              <b>行列式 det(A) = ad − bc = {det.toFixed(2)}：</b>
              {detText}
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">预设变形 · 自动播放</div>
            <div className="chip-row">
              {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  className={`lab-chip ${preset === key ? 'is-active' : ''}`}
                  onClick={() => loadPreset(key)}
                >
                  {PRESETS[key].label}
                </button>
              ))}
            </div>
            <div className="lab-note">{PRESETS[preset].note}</div>
            <div className="btn-row">
              <LabBtn variant="primary" onClick={togglePlay}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停变形' : t >= 0.999 ? '重播变形' : '继续播放'}
              </LabBtn>
              <LabBtn onClick={() => { setT(0); }}>回到起点</LabBtn>
            </div>
            <LabSlider
              label="变形进度 t（0 = 原样，1 = 变形后）"
              value={t}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => { setPlaying(false); setT(v); }}
              format={(v) => v.toFixed(2)}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">矩阵 A · 四个旋钮</div>
            <div className="matrix-edit is-vertical">
              <div className="me-grid">
                <LabSlider label="a · 左上（x 的新 x 坐标）" value={a} min={-2} max={2} step={0.05} onChange={(v) => setEntry('a', v)} format={(v) => v.toFixed(2)} />
                <LabSlider label="b · 右上（y 对 x 的影响）" value={b} min={-2} max={2} step={0.05} onChange={(v) => setEntry('b', v)} format={(v) => v.toFixed(2)} />
                <LabSlider label="c · 左下（x 对 y 的影响）" value={c} min={-2} max={2} step={0.05} onChange={(v) => setEntry('c', v)} format={(v) => v.toFixed(2)} />
                <LabSlider label="d · 右下（y 的新 y 坐标）" value={d} min={-2} max={2} step={0.05} onChange={(v) => setEntry('d', v)} format={(v) => v.toFixed(2)} />
              </div>
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">输入向量 v · 被搬运的点</div>
            <LabSlider label="vₓ" value={vx} min={-2.2} max={2.2} step={0.1} onChange={setVx} format={(v) => v.toFixed(1)} />
            <LabSlider label="v_y" value={vy} min={-2.2} max={2.2} step={0.1} onChange={setVy} format={(v) => v.toFixed(1)} />
            <div className="stat-grid cols-3">
              <StatTile label="a·vₓ + b·v_y" value={ax.toFixed(2)} />
              <StatTile label="c·vₓ + d·v_y" value={ay.toFixed(2)} />
              <StatTile label="行列式 det" value={det.toFixed(2)} accent />
            </div>
            <LabNote>
              <b>矩阵 × 矩阵也一样：</b>把右边矩阵的每一列都当成一个向量 v，分别用左边矩阵去乘，再拼回一张新矩阵。第 i 行第 j 列的元素，就是“第 i 行 · 第 j 列”的点积。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
