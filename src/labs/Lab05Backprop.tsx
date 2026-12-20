import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, SkipForward, Zap } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { roundRect, sigmoid } from '../lib/math';

const NW = 90;
const NH = 44;

const STEP_LABELS = ['① 乘法', '② 求和', '③ 激活', '④ 损失', '⑤ dL/da', '⑥ dL/du', '⑦ ∂L/∂w', '⑧ ∂L/∂b,x', '⑨ 更新'];
const STEP_SHORT = ['乘', '和', '激活', '损失', 'dL/da', 'dL/du', 'dL/dw', 'dL/db', '更新'];

type EdgeId = 'w1m1' | 'x1m1' | 'w2m2' | 'x2m2' | 'm1u' | 'm2u' | 'bu' | 'ua' | 'aL' | 'yL';

const EDGE_SETS: Record<number, EdgeId[]> = {
  0: ['w1m1', 'x1m1', 'w2m2', 'x2m2'],
  1: ['m1u', 'm2u', 'bu'],
  2: ['ua'],
  3: ['aL', 'yL'],
  4: ['aL'],
  5: ['ua'],
  6: ['w1m1', 'w2m2'],
  7: ['bu', 'x1m1', 'x2m2'],
  8: [],
};

const NODE_SETS: Record<number, string[]> = {
  0: ['w1', 'x1', 'w2', 'x2', 'm1', 'm2'],
  1: ['m1', 'm2', 'b', 'u'],
  2: ['u', 'a'],
  3: ['a', 'y', 'L'],
  4: ['a', 'L'],
  5: ['u', 'a'],
  6: ['w1', 'w2', 'x1', 'x2', 'm1', 'm2'],
  7: ['b', 'x1', 'x2', 'm1', 'm2'],
  8: ['w1', 'w2', 'b', 'L'],
};

function cubicAt(p0: number[], p1: number[], p2: number[], p3: number[], t: number) {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function forward(x1: number, x2: number, w1: number, w2: number, b: number, y: number) {
  const m1 = w1 * x1;
  const m2 = w2 * x2;
  const u = m1 + m2 + b;
  const a = sigmoid(u);
  const L = (a - y) * (a - y);
  return { m1, m2, u, a, L };
}

const fmt = (v: number) => (v >= 0 ? ' ' : '−') + Math.abs(v).toFixed(3);
const num = (v: number) => (v >= 0 ? v.toFixed(3) : `−${Math.abs(v).toFixed(3)}`);

export default function Lab05Backprop() {
  const [x1, setX1] = useState(1);
  const [x2, setX2] = useState(0.6);
  const [y, setY] = useState(1);
  const [w1, setW1] = useState(0.8);
  const [w2, setW2] = useState(-0.4);
  const [b, setB] = useState(0.3);
  const [eta, setEta] = useState(0.6);
  const [step, setStep] = useState(3);
  const [playing, setPlaying] = useState(false);
  const [applied, setApplied] = useState(0);

  const fwd = forward(x1, x2, w1, w2, b, y);
  const dA = 2 * (fwd.a - y);
  const dU = dA * fwd.a * (1 - fwd.a);
  const dW1 = dU * x1;
  const dW2 = dU * x2;
  const dB = dU;
  const dX1 = dU * w1;
  const dX2 = dU * w2;
  const nw1 = w1 - eta * dW1;
  const nw2 = w2 - eta * dW2;
  const nb = b - eta * dB;
  const fwdNew = forward(x1, x2, nw1, nw2, nb, y);
  const shown = step === 8 ? fwdNew : fwd;
  const sw1 = step === 8 ? nw1 : w1;
  const sw2 = step === 8 ? nw2 : w2;
  const sb = step === 8 ? nb : b;

  const pauseEditing = () => {
    setPlaying(false);
    setStep((s) => (s >= 4 ? 3 : s));
  };

  const reset = () => {
    setX1(1);
    setX2(0.6);
    setY(1);
    setW1(0.8);
    setW2(-0.4);
    setB(0.3);
    setEta(0.6);
    setStep(3);
    setPlaying(false);
    setApplied(0);
  };
  useLabReset(reset);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((s) => Math.min(8, s + 1)), 1150);
    return () => clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (playing && step >= 8) setPlaying(false);
  }, [playing, step]);

  const presets = useMemo(
    () => [
      { label: '预测偏低', v: { x1: 1, x2: 0.6, y: 1, w1: 0.8, w2: -0.4, b: 0.3 } },
      { label: '预测偏高', v: { x1: 1, x2: 0.6, y: 0.15, w1: 0.8, w2: -0.4, b: 0.3 } },
      { label: '几乎猜中', v: { x1: 1, x2: 0.6, y: 0.72, w1: 0.8, w2: -0.4, b: 0.3 } },
    ],
    [],
  );

  const applyPreset = (v: (typeof presets)[number]['v']) => {
    setX1(v.x1);
    setX2(v.x2);
    setY(v.y);
    setW1(v.w1);
    setW2(v.w2);
    setB(v.b);
    setStep(3);
    setPlaying(false);
  };

  const applyUpdate = () => {
    setW1(nw1);
    setW2(nw2);
    setB(nb);
    setApplied((n) => n + 1);
    setStep(3);
    setPlaying(false);
  };

  const gradReveal: Record<string, number> = { dW1: 6, dW2: 6, dB: 7, dX1: 7, dX2: 7 };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const accent = '#ff7a4d';
    const accent2 = '#63d7c7';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const c0 = 58;
    const c1 = Math.max(160, w * 0.255);
    const c2 = w * 0.46;
    const c3 = w * 0.645;
    const c4 = w * 0.845;

    const nodes: Record<string, { x: number; y: number; label: string; value: number }> = {
      w1: { x: c0, y: 76, label: 'w₁', value: sw1 },
      x1: { x: c0, y: 148, label: 'x₁', value: x1 },
      w2: { x: c0, y: 236, label: 'w₂', value: sw2 },
      x2: { x: c0, y: 308, label: 'x₂', value: x2 },
      m1: { x: c1, y: 112, label: 'm₁ = w₁·x₁', value: shown.m1 },
      m2: { x: c1, y: 268, label: 'm₂ = w₂·x₂', value: shown.m2 },
      b: { x: c1, y: 400, label: 'b', value: sb },
      u: { x: c2, y: 190, label: 'u 加权和', value: shown.u },
      a: { x: c3, y: 190, label: 'a = σ(u)', value: shown.a },
      L: { x: c4, y: 190, label: 'L 损失', value: shown.L },
      y: { x: c4, y: 342, label: 'y 目标', value: y },
    };

    const activeNodes = new Set(NODE_SETS[step] || []);
    const activeEdges = new Set(EDGE_SETS[step] || []);
    const edgeDefs: { id: EdgeId; from: string; to: string; back?: boolean; gradKey?: string }[] = [
      { id: 'w1m1', from: 'w1', to: 'm1', back: step >= 6, gradKey: 'dW1' },
      { id: 'x1m1', from: 'x1', to: 'm1', back: step >= 7, gradKey: 'dX1' },
      { id: 'w2m2', from: 'w2', to: 'm2', back: step >= 6, gradKey: 'dW2' },
      { id: 'x2m2', from: 'x2', to: 'm2', back: step >= 7, gradKey: 'dX2' },
      { id: 'm1u', from: 'm1', to: 'u' },
      { id: 'm2u', from: 'm2', to: 'u' },
      { id: 'bu', from: 'b', to: 'u', back: step >= 7, gradKey: 'dB' },
      { id: 'ua', from: 'u', to: 'a', back: step >= 5 },
      { id: 'aL', from: 'a', to: 'L', back: step >= 4 },
      { id: 'yL', from: 'y', to: 'L' },
    ];

    const edgePaths = new Map<EdgeId, { p: number[][]; back: boolean }>();

    const edgeGeom = (from: string, to: string) => {
      const s = nodes[from];
      const d = nodes[to];
      const dx = d.x - s.x;
      const dy = d.y - s.y;
      let sx = s.x;
      let sy = s.y;
      let ex = d.x;
      let ey = d.y;
      if (Math.abs(dx) >= Math.abs(dy) * 0.72) {
        sx = s.x + Math.sign(dx) * (NW / 2 + 2);
        ex = d.x - Math.sign(dx) * (NW / 2 + 2);
        sy = s.y;
        ey = d.y;
        const c = Math.min(80, Math.max(22, Math.abs(ex - sx) * 0.45));
        return [
          [sx, sy],
          [sx + Math.sign(dx) * c, sy],
          [ex - Math.sign(dx) * c, ey],
          [ex, ey],
        ];
      }
      sy = s.y + Math.sign(dy) * (NH / 2 + 2);
      ey = d.y - Math.sign(dy) * (NH / 2 + 2);
      sx = s.x;
      ex = d.x;
      const c = Math.min(70, Math.max(20, Math.abs(ey - sy) * 0.45));
      return [
        [sx, sy],
        [sx, sy + Math.sign(dy) * c],
        [ex, ey - Math.sign(dy) * c],
        [ex, ey],
      ];
    };

    // edges
    edgeDefs.forEach((e) => {
      const p = edgeGeom(e.from, e.to);
      edgePaths.set(e.id, { p, back: !!e.back });
      const active = activeEdges.has(e.id);
      const isGrad = step >= 4 && active && e.back;
      const col = active ? accent : 'rgba(243,240,230,0.15)';
      ctx.strokeStyle = col;
      ctx.lineWidth = active ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(p[0][0], p[0][1]);
      ctx.bezierCurveTo(p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]);
      ctx.stroke();
      if (active) {
        // moving pulse along the edge
        const dir = isGrad ? 1 - ((t * 0.55) % 1) : (t * 0.55) % 1;
        const [mx, my] = cubicAt(p[0], p[1], p[2], p[3], dir);
        ctx.fillStyle = isGrad ? accent2 : '#ffe3a8';
        ctx.beginPath();
        ctx.arc(mx, my, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isGrad ? 'rgba(99,215,199,0.25)' : 'rgba(255,227,168,0.25)';
        ctx.beginPath();
        ctx.arc(mx, my, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // nodes
    Object.entries(nodes).forEach(([id, n]) => {
      const active = activeNodes.has(id);
      const isUpdated = step === 8 && (id === 'w1' || id === 'w2' || id === 'b');
      ctx.save();
      if (active) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 18;
      }
      ctx.fillStyle = active ? '#1a2333' : '#101725';
      roundRect(ctx, n.x - NW / 2, n.y - NH / 2, NW, NH, 11);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = isUpdated ? accent2 : active ? accent : 'rgba(243,240,230,0.17)';
      ctx.lineWidth = active ? 1.8 : 1;
      roundRect(ctx, n.x - NW / 2, n.y - NH / 2, NW, NH, 11);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = active ? '#ffb08f' : '#818b9c';
      ctx.fillText(n.label, n.x, n.y - 10.5);
      ctx.font = '700 14px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = active ? '#ffffff' : '#c0c5cf';
      ctx.fillText(num(n.value), n.x, n.y + 8.5);
    });

    // gradient label badges
    const badgeFor: Record<number, Partial<Record<EdgeId, { text: string; color: string; dy?: number }>>> = {
      4: { aL: { text: `dL/da = ${num(dA)}`, color: accent2 } },
      5: { ua: { text: `dL/du = ${num(dU)}`, color: accent2 } },
      6: {
        w1m1: { text: `∂L/∂w₁ = ${num(dW1)}`, color: accent2 },
        w2m2: { text: `∂L/∂w₂ = ${num(dW2)}`, color: accent2 },
      },
      7: {
        bu: { text: `∂L/∂b = ${num(dB)}`, color: accent2, dy: -28 },
        x1m1: { text: `∂L/∂x₁ = ${num(dX1)}`, color: accent2 },
        x2m2: { text: `∂L/∂x₂ = ${num(dX2)}`, color: accent2 },
      },
    };
    const badges = badgeFor[step] || {};
    (Object.keys(badges) as EdgeId[]).forEach((eid) => {
      const bd = badges[eid]!;
      const ep = edgePaths.get(eid);
      if (!ep) return;
      const [mx, my] = cubicAt(ep.p[0], ep.p[1], ep.p[2], ep.p[3], 0.5);
      const text = bd.text;
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      const tw = ctx.measureText(text).width + 14;
      const bx = mx - tw / 2;
      const by = my - 11 + (bd.dy ?? 0) + (eid === 'w1m1' || eid === 'x1m1' ? 0 : -20);
      ctx.fillStyle = 'rgba(8,14,22,0.94)';
      roundRect(ctx, bx, by, tw, 21, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(99,215,199,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = bd.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, mx, by + 11);
    });

    // direction caption
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = step >= 4 && step <= 7 ? '#63d7c7' : 'rgba(192,197,207,0.7)';
    ctx.fillText(
      step >= 4 && step <= 7
        ? `◀ 反向传播：误差信号从后往前“分账” · 第 ${step} / 8 步`
        : step === 8
          ? '✓ 更新参数后，再算一遍前向（绿字是新参数）'
          : `▶ 前向传播：数据从左往右流 · 第 ${step} / 4 步`,
      14,
      12,
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(243,240,230,0.45)';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('绿色脉冲 = 梯度倒着流回来', w - 14, 12);
  };

  const ref = useCanvas(draw, [step, x1, x2, y, sw1, sw2, sb, shown, dA, dU, dW1, dW2, dB, dX1, dX2], true);

  const narration = (() => {
    switch (step) {
      case 0:
        return `先算两条乘法支路：m₁ = w₁·x₁ = ${w1.toFixed(2)} × ${x1.toFixed(2)} = ${num(fwd.m1)}，m₂ = w₂·x₂ = ${w2.toFixed(2)} × ${x2.toFixed(2)} = ${num(fwd.m2)}。`;
      case 1:
        return `把两支汇合，再加上偏置：u = m₁ + m₂ + b = ${num(fwd.u)}。`;
      case 2:
        return `激活函数把任意大小的 u 压进 (0, 1)：a = σ(u) = σ(${num(fwd.u)}) = ${num(fwd.a)}。它代表模型认为“答案是 1”的概率。`;
      case 3:
        return `和正确答案 y = ${y.toFixed(2)} 比一比：L = (a − y)² = (${num(fwd.a)} − ${y.toFixed(2)})² = ${num(fwd.L)}。前向结束，接下来要把这笔误差“分账”给每个参数。`;
      case 4:
        return `损失对输出求导：dL/da = 2(a − y) = ${num(dA)}。意思是：a 再增大一点点，损失会变化多少。`;
      case 5:
        return `链式法则穿过 Sigmoid：dL/du = dL/da × a(1 − a) = ${num(dA)} × ${num(fwd.a * (1 - fwd.a))} = ${num(dU)}。`;
      case 6:
        return `误差继续分给权重：∂L/∂w₁ = dL/du × x₁ = ${num(dW1)}，∂L/∂w₂ = dL/du × x₂ = ${num(dW2)}。谁的输入更大，谁就分到更多责任。`;
      case 7:
        return `偏置和输入的梯度也出来了：∂L/∂b = dL/du = ${num(dB)}；∂L/∂x₁ = dL/du × w₁ = ${num(dX1)}，∂L/∂x₂ = dL/du × w₂ = ${num(dX2)}。反向传播到此结束。`;
      default:
        return `沿梯度反方向走一步：w₁ ${w1.toFixed(3)} → ${nw1.toFixed(3)}，w₂ ${w2.toFixed(3)} → ${nw2.toFixed(3)}，b ${b.toFixed(3)} → ${nb.toFixed(3)}。损失从 ${fwd.L.toFixed(4)} 降到 ${fwdNew.L.toFixed(4)}。点下面的按钮把这一步真正落袋。`;
    }
  })();

  return (
    <LabFrame
      title="反向传播分账台"
      hint="前向传播算出预测和损失，反向传播把“责任”沿原路分给每个参数。点“下一步”或按播放，看梯度怎样一步步流回去。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="bp-steps" role="tablist" aria-label="反向传播步骤">
            {STEP_LABELS.map((label, i) => (
              <button
                type="button"
                key={label}
                className={`bp-step ${step === i ? 'is-current' : ''} ${step > i ? 'is-past' : ''}`}
                onClick={() => { setPlaying(false); setStep(i); }}
                title={label}
              >
                <span>{i < 4 ? '前' : i < 8 ? '反' : '更'}</span>
                <b>{STEP_SHORT[i]}</b>
              </button>
            ))}
          </div>
          <div className="canvas-box bp-canvas-box" style={{ height: 446 }}>
            <div className="bp-inner">
              <canvas ref={ref} aria-label="神经网络计算图的前向与反向传播动画" />
            </div>
          </div>
          <div className="bp-narration">
            <span className="bp-n-badge">{STEP_LABELS[step]}</span>
            <p>{narration}</p>
          </div>

          <div className="bp-grads">
            {[
              { key: 'dW1', name: '∂L/∂w₁', val: dW1 },
              { key: 'dW2', name: '∂L/∂w₂', val: dW2 },
              { key: 'dB', name: '∂L/∂b', val: dB },
              { key: 'dX1', name: '∂L/∂x₁', val: dX1 },
              { key: 'dX2', name: '∂L/∂x₂', val: dX2 },
            ].map((g) => {
              const open = step >= gradReveal[g.key];
              return (
                <div className={`bp-grad ${open ? 'is-open' : ''}`} key={g.key}>
                  <span>{g.name}</span>
                  <b>{open ? num(g.val) : '?'}</b>
                </div>
              );
            })}
          </div>

          <div className="bp-actions">
            <div className="btn-row">
              <LabBtn onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }} disabled={step === 0}>
                <ChevronLeft size={14} /> 上一步
              </LabBtn>
              <LabBtn variant="primary" onClick={() => { setPlaying(false); setStep((s) => Math.min(8, s + 1)); }} disabled={step === 8}>
                <ChevronRight size={14} /> 下一步
              </LabBtn>
              <LabBtn active={playing} onClick={() => { if (step >= 8) setStep(3); setPlaying((p) => !p); }}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停演示' : '自动播放'}
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setStep(8); }}>
                <SkipForward size={14} /> 跳到更新
              </LabBtn>
            </div>
            {step === 8 && (
              <div className="bp-apply">
                <div className="bp-apply-info">
                  损失 <b>{fwd.L.toFixed(4)}</b> <span>→</span> <b style={{ color: '#63d7c7' }}>{fwdNew.L.toFixed(4)}</b>
                  <span className="bp-apply-sub">
                    下降 {(((fwd.L - fwdNew.L) / Math.max(1e-9, fwd.L)) * 100).toFixed(1)}%
                  </span>
                </div>
                <LabBtn variant="primary" onClick={applyUpdate}>
                  <Zap size={14} /> 应用这次更新，再来一轮
                </LabBtn>
              </div>
            )}
          </div>
          {applied > 0 && (
            <div className="lab-note">
              你已经应用了 <b>{applied}</b> 次梯度更新。每更新一次，就跳回前向传播（第 ④ 步）重新算损失——这就是神经网络训练的主循环。
            </div>
          )}
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">场景预设 · 先看结果差多少</div>
            <div className="chip-row">
              {presets.map((p) => (
                <button type="button" key={p.label} className="lab-chip" onClick={() => applyPreset(p.v)}>
                  {p.label}
                </button>
              ))}
            </div>
            <LabNote>
              点任意预设会回到第 ④ 步；然后按“下一步”看它怎么把误差分给每个参数。
            </LabNote>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">输入与目标 · 这次要学什么</div>
            <LabSlider label="输入 x₁" value={x1} min={-1} max={2} step={0.05} onChange={(v) => { setX1(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
            <LabSlider label="输入 x₂" value={x2} min={-1} max={2} step={0.05} onChange={(v) => { setX2(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
            <LabSlider label="正确答案 y" value={y} min={0} max={1} step={0.02} onChange={(v) => { setY(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">模型参数 · 待会儿要更新它们</div>
            <LabSlider label="权重 w₁" value={w1} min={-2} max={2} step={0.05} onChange={(v) => { setW1(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
            <LabSlider label="权重 w₂" value={w2} min={-2} max={2} step={0.05} onChange={(v) => { setW2(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
            <LabSlider label="偏置 b" value={b} min={-2} max={2} step={0.05} onChange={(v) => { setB(v); pauseEditing(); }} format={(v) => v.toFixed(2)} />
            <LabSlider label="学习率 η（更新时走多大步）" value={eta} min={0.05} max={2} step={0.05} onChange={setEta} format={(v) => v.toFixed(2)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">当前读数</div>
            <div className="stat-grid cols-3">
              <StatTile label="预测 a" value={fwd.a.toFixed(3)} />
              <StatTile label="目标 y" value={y.toFixed(2)} />
              <StatTile label="损失 L" value={fwd.L.toFixed(4)} accent />
            </div>
            <LabNote>
              整张图只有 <b>3 个参数</b>（w₁、w₂、b），却能完整演示大模型里数十亿参数用的同一套链式法则：每个节点只需把“上游传来的梯度 × 自己的局部导数”继续往前传。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
