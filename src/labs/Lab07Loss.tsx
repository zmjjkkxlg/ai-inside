import { useState } from 'react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, softmax, withAlpha } from '../lib/math';

type Mode = 'regression' | 'classification';
type LossKind = 'mse' | 'mae' | 'huber';

const CLASS_NAMES = ['猫', '狗', '狐狸'];
const CLASS_COLORS = ['#ff7a4d', '#5b8bff', '#f1cf5a'];

function regLoss(e: number, kind: LossKind, delta: number) {
  const a = Math.abs(e);
  if (kind === 'mse') return e * e;
  if (kind === 'mae') return a;
  return a <= delta ? 0.5 * e * e : delta * (a - 0.5 * delta);
}

const LOSS_LABEL: Record<LossKind, string> = { mse: '平方误差 MSE', mae: '绝对误差 MAE', huber: 'Huber' };

export default function Lab07Loss() {
  const [mode, setMode] = useState<Mode>('regression');
  const [pred, setPred] = useState(3.2);
  const [lossKind, setLossKind] = useState<LossKind>('mse');
  const [delta, setDelta] = useState(1);
  const [outlierOn, setOutlierOn] = useState(true);
  const [outlier, setOutlier] = useState(9);
  const [logits, setLogits] = useState<number[]>([2.2, 1.1, -0.4]);
  const [trueClass, setTrueClass] = useState(0);

  const baseTargets = [2, 2.6, 3];
  const targets = outlierOn ? [...baseTargets, outlier] : baseTargets;
  const residuals = targets.map((t) => pred - t);
  const losses = residuals.map((e) => regLoss(e, lossKind, delta));
  const avgLoss = losses.reduce((a, b) => a + b, 0) / losses.length;
  const outlierLoss = outlierOn ? losses[losses.length - 1] : 0;
  const outlierShare = outlierOn && avgLoss > 1e-9 ? outlierLoss / losses.reduce((a, b) => a + b, 0) : 0;

  const probs = softmax(logits, 1);
  const pTrue = probs[trueClass];
  const ceLoss = -Math.log(clamp(pTrue, 1e-9, 1));
  const grad = probs.map((p, i) => p - (i === trueClass ? 1 : 0));
  const predClass = probs.indexOf(Math.max(...probs));

  const reset = () => {
    setMode('regression');
    setPred(3.2);
    setLossKind('mse');
    setDelta(1);
    setOutlierOn(true);
    setOutlier(9);
    setLogits([2.2, 1.1, -0.4]);
    setTrueClass(0);
  };
  useLabReset(reset);

  const setLogit = (i: number, v: number) => {
    setLogits((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
  };

  const drawRegression = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff7a4d';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== top: samples and prediction =====
    const topH = Math.min(190, h * 0.44);
    const left = 48;
    const right = 20;
    const topPad = 34;
    const bottomPad = 30;
    const x0 = left;
    const x1 = w - right;
    const yTop = topPad;
    const yBot = topH - bottomPad;
    const maxY = 12;
    const Y = (v: number) => yBot - (v / maxY) * (yBot - yTop);
    const X = (i: number) => x0 + ((i + 0.5) / targets.length) * (x1 - x0);

    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('样本真实值 vs 模型预测', 14, 12);
    ctx.fillStyle = '#818b9c';
    ctx.textAlign = 'right';
    ctx.fillText(`当前损失：${LOSS_LABEL[lossKind]}`, w - 14, 12);

    // grid & y ticks
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = 0; v <= maxY; v += 3) {
      ctx.strokeStyle = v === 0 ? 'rgba(243,240,230,0.18)' : 'rgba(243,240,230,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, Y(v));
      ctx.lineTo(x1, Y(v));
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.fillText(String(v), x0 - 8, Y(v));
    }

    // prediction line
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x0, Y(pred));
    ctx.lineTo(x1, Y(pred));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = accent;
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`预测 ŷ = ${pred.toFixed(1)}`, x0 + 6, Y(pred) - 5);

    // points & error bars
    targets.forEach((t, i) => {
      const cx = X(i);
      const isOutlier = outlierOn && i === targets.length - 1;
      const col = isOutlier ? '#ffb347' : '#6a9bff';
      // error bar
      ctx.strokeStyle = withAlpha(isOutlier ? '#ffb347' : '#ff7a4d', 0.9);
      ctx.lineWidth = isOutlier ? 4 : 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, Y(t));
      ctx.lineTo(cx, Y(pred));
      ctx.stroke();
      // sample dot
      ctx.beginPath();
      ctx.arc(cx, Y(t), 7.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = '#080c13';
      ctx.lineWidth = 2;
      ctx.stroke();
      // label
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isOutlier ? '#ffcf87' : '#c0c5cf';
      ctx.fillText(isOutlier ? `离群点 ${t.toFixed(1)}` : `${t.toFixed(1)}`, cx, yBot + 7);
      // residual badge
      const e = pred - t;
      const midY = (Y(t) + Y(pred)) / 2;
      const text = `e = ${e >= 0 ? '+' : '−'}${Math.abs(e).toFixed(2)}`;
      ctx.font = '600 9.5px "JetBrains Mono Variable", monospace';
      const tw = ctx.measureText(text).width + 10;
      const lx = clamp(cx + 12, x0, x1 - tw);
      ctx.fillStyle = 'rgba(8,13,21,0.9)';
      roundRect(ctx, lx, midY - 9, tw, 18, 6);
      ctx.fill();
      ctx.strokeStyle = withAlpha(isOutlier ? '#ffb347' : '#ff7a4d', 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = isOutlier ? '#ffcf87' : '#ffb08f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + tw / 2, midY + 0.5);
    });

    // ===== bottom: loss curve =====
    const bx0 = 48;
    const bx1 = w - 22;
    const by0 = topH + 34;
    const by1 = h - 30;
    const eMin = -9.6;
    const eMax = 5.4;
    let lMax = 0;
    for (let i = 0; i <= 120; i++) {
      const e = eMin + (i / 120) * (eMax - eMin);
      lMax = Math.max(lMax, regLoss(e, lossKind, delta));
    }
    lMax = Math.max(lMax, 1e-6) * 1.08;
    const EX = (e: number) => bx0 + ((e - eMin) / (eMax - eMin)) * (bx1 - bx0);
    const LY = (v: number) => by1 - (v / lMax) * (by1 - by0);

    ctx.strokeStyle = 'rgba(243,240,230,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx0 + 0.5, by0 + 0.5, bx1 - bx0 - 1, by1 - by0 - 1);
    // zero line
    ctx.strokeStyle = 'rgba(243,240,230,0.2)';
    ctx.beginPath();
    ctx.moveTo(EX(0), by0);
    ctx.lineTo(EX(0), by1);
    ctx.stroke();
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [-8, -4, 0, 4].forEach((e) => ctx.fillText(String(e), EX(e), by1 + 7));
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('误差 e = ŷ − y  →', (bx0 + bx1) / 2, h - 15);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('单点损失 L(e)', bx0 + 8, by0 - 20);
    ctx.textAlign = 'right';
    ctx.fillText(`峰值 ${lMax.toFixed(1)}`, bx1 - 2, by0 - 20);

    // curve fill + stroke
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const e = eMin + (i / 160) * (eMax - eMin);
      const v = regLoss(e, lossKind, delta);
      const px = EX(e);
      const py = LY(v);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineTo(bx1, by1);
    ctx.lineTo(bx0, by1);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,122,77,0.08)';
    ctx.fill();

    // residual markers on curve
    residuals.forEach((e, i) => {
      const ec = clamp(e, eMin, eMax);
      const v = regLoss(ec, lossKind, delta);
      const cx = EX(ec);
      const cy = LY(Math.min(v, lMax));
      const isOutlier = outlierOn && i === residuals.length - 1;
      ctx.fillStyle = isOutlier ? '#ffb347' : '#8fb0ff';
      ctx.strokeStyle = '#080c13';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, isOutlier ? 6.5 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // hint badge
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(192,197,207,0.75)';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText(
      lossKind === 'mse'
        ? 'MSE：误差平方 → 越远的点被罚得越狠'
        : lossKind === 'mae'
          ? 'MAE：误差绝对值 → 按距离线性罚，抗离群点'
          : `Huber：小误差像 MSE，大误差像 MAE（拐点在 ±${delta.toFixed(1)}）`,
      bx1,
      by0 - 20,
    );
  };

  const drawClassification = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff7a4d';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const split = w * 0.43;

    // left: probability bars
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('模型给出的三类概率（softmax）', 14, 12);
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('竖条越高 = 模型越觉得像这一类', 14, 28);

    const barBottom = h - 62;
    const barTop = 66;
    const bw = Math.min(64, (split - 70) / 3 - 12);
    const gap = (split - 36 - bw * 3) / 2;
    probs.forEach((p, i) => {
      const bx = 20 + i * (bw + gap);
      const bh = Math.max(3, p * (barBottom - barTop));
      const by = barBottom - bh;
      const isTrue = i === trueClass;
      // track
      ctx.fillStyle = 'rgba(243,240,230,0.045)';
      roundRect(ctx, bx, barTop, bw, barBottom - barTop, 8);
      ctx.fill();
      // bar
      ctx.save();
      ctx.shadowColor = isTrue ? accent : 'rgba(91,139,255,0.6)';
      ctx.shadowBlur = 16;
      const grd = ctx.createLinearGradient(0, by, 0, barBottom);
      grd.addColorStop(0, isTrue ? '#ff9a62' : '#6f9bff');
      grd.addColorStop(1, isTrue ? '#ff5b35' : '#3f6be0');
      ctx.fillStyle = grd;
      roundRect(ctx, bx, by, bw, bh, 8);
      ctx.fill();
      ctx.restore();
      // label & pct
      ctx.font = '700 12px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#f3f0e6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${(p * 100).toFixed(1)}%`, bx + bw / 2, by - 6);
      ctx.font = '600 12px "Noto Sans SC Variable", sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isTrue ? accent : '#c0c5cf';
      ctx.fillText(`${CLASS_NAMES[i]}${isTrue ? ' ✓ 正确' : ''}`, bx + bw / 2, barBottom + 8);
      // logit
      ctx.font = '500 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#818b9c';
      ctx.fillText(`z = ${logits[i].toFixed(1)}`, bx + bw / 2, barBottom + 26);
    });

    // divider
    ctx.strokeStyle = 'rgba(243,240,230,0.1)';
    ctx.beginPath();
    ctx.moveTo(split, 18);
    ctx.lineTo(split, h - 18);
    ctx.stroke();

    // right: -ln(p) curve
    const rx0 = split + 44;
    const rx1 = w - 24;
    const ry0 = 60;
    const ry1 = h - 58;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('交叉熵损失：−ln(p)', split + 16, 12);
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('模型越确信错误答案，罚得越狠', split + 16, 28);

    const PX = (p: number) => rx0 + clamp((p - 0.01) / 0.99, 0, 1) * (rx1 - rx0);
    const yMax = 4.8;
    const PY = (v: number) => ry1 - clamp(v / yMax, 0, 1) * (ry1 - ry0);
    // grid
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    for (let v = 0; v <= 4; v++) {
      ctx.strokeStyle = v === 0 ? 'rgba(243,240,230,0.18)' : 'rgba(243,240,230,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rx0, PY(v));
      ctx.lineTo(rx1, PY(v));
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(v.toFixed(0), rx0 - 7, PY(v));
    }
    [0.25, 0.5, 0.75, 1].forEach((p) => {
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.beginPath();
      ctx.moveTo(PX(p), ry0);
      ctx.lineTo(PX(p), ry1);
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${p}`, PX(p), ry1 + 7);
    });
    ctx.fillStyle = '#c0c5cf';
    ctx.textAlign = 'center';
    ctx.fillText('模型给正确答案的概率 p →', (rx0 + rx1) / 2, ry1 + 25);

    // curve
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const p = 0.01 + (i / 160) * 0.99;
      const v = -Math.log(p);
      if (i === 0) ctx.moveTo(PX(p), PY(v));
      else ctx.lineTo(PX(p), PY(v));
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // current marker
    const mx = PX(pTrue);
    const my = PY(ceLoss);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(mx, ry1);
    ctx.lineTo(mx, my);
    ctx.lineTo(rx0, my);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mx, my, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    // label
    const label = `p = ${pTrue.toFixed(3)}，损失 = ${ceLoss.toFixed(2)}`;
    ctx.font = '600 10.5px "JetBrains Mono Variable", monospace';
    const tw = ctx.measureText(label).width + 14;
    const lx = clamp(mx - tw - 12, rx0 + 4, rx1 - tw);
    const ly = clamp(my - 26, ry0 + 2, ry1 - 24);
    ctx.fillStyle = 'rgba(8,13,21,0.92)';
    roundRect(ctx, lx, ly, tw, 22, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,122,77,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffb08f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + tw / 2, ly + 11.5);
  };

  const ref = useCanvas(
    (ctx, w, h) => {
      if (mode === 'regression') drawRegression(ctx, w, h);
      else drawClassification(ctx, w, h);
    },
    [mode, pred, lossKind, delta, outlierOn, outlier, logits.join(','), trueClass],
  );

  return (
    <LabFrame
      title="损失函数调音台"
      hint="损失函数是模型学习的“指南针”。换一种罚法、加一个离群点、把预测概率调低——看模型收到的“痛苦信号”怎样变化。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box" style={{ height: 448 }}>
            <canvas ref={ref} aria-label="损失函数曲线与误差示意" />
          </div>
          <div className="lab-note">
            {mode === 'regression' ? (
              <>
                <b>怎么玩：</b>把“离群点”打开并拖大它，对比 MSE 和 MAE——平方会把一个离谱的点放大成灾难，绝对误差则稳得多。
              </>
            ) : (
              <>
                <b>怎么玩：</b>把三个 logits 调成“错误类别遥遥领先”，看损失如何飙升；再想想：如果模型给正确答案的概率只有 1%，−ln(0.01) ≈ 4.6 的惩罚会逼它赶紧改。
              </>
            )}
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">选择任务类型</div>
            <LabSegmented
              options={[
                { value: 'regression', label: '回归 · 猜数值' },
                { value: 'classification', label: '分类 · 猜类别' },
              ]}
              value={mode}
              onChange={setMode}
            />
          </div>

          {mode === 'regression' ? (
            <>
              <div className="ctl-group">
                <div className="ctl-group-title">数据与预测</div>
                <LabSlider label="模型的预测值 ŷ（所有样本共用）" value={pred} min={0} max={6} step={0.1} onChange={setPred} format={(v) => v.toFixed(1)} />
                <LabBtn active={outlierOn} onClick={() => setOutlierOn((v) => !v)}>
                  {outlierOn ? '已加入一个离群点' : '加入一个离群点试试'}
                </LabBtn>
                <LabSlider label="离群点的真实值" value={outlier} min={4} max={11} step={0.1} onChange={setOutlier} format={(v) => v.toFixed(1)} disabled={!outlierOn} />
                <LabSegmented
                  label="用哪种方式给错误打分"
                  options={[
                    { value: 'mse', label: 'MSE 平方' },
                    { value: 'mae', label: 'MAE 绝对值' },
                    { value: 'huber', label: 'Huber' },
                  ]}
                  value={lossKind}
                  onChange={setLossKind}
                />
                {lossKind === 'huber' && (
                  <LabSlider label="Huber 拐点 δ（小误差按平方，大误差按线性）" value={delta} min={0.3} max={3} step={0.1} onChange={setDelta} format={(v) => v.toFixed(1)} />
                )}
              </div>
              <div className="ctl-group">
                <div className="ctl-group-title">损失读数</div>
                <div className="stat-grid cols-3">
                  <StatTile label="平均损失" value={avgLoss.toFixed(2)} accent />
                  <StatTile label="离群点单点损失" value={outlierOn ? outlierLoss.toFixed(2) : '—'} />
                  <StatTile label="它占总损失" value={outlierOn ? `${Math.round(outlierShare * 100)}%` : '—'} />
                </div>
                <LabNote>
                  正常三个样本的误差都很小，但 {lossKind === 'mse' ? 'MSE 的平方项' : lossKind === 'huber' ? '超过 δ 后的线性项' : 'MAE 的线性项'}决定了总损失被离群点拉走多少。
                  {lossKind === 'mse' ? ' 切到 MAE 或 Huber 对比一下。' : ''}
                </LabNote>
              </div>
            </>
          ) : (
            <>
              <div className="ctl-group">
                <div className="ctl-group-title">模型输出（logits）· 未归一化分数</div>
                {CLASS_NAMES.map((name, i) => (
                  <LabSlider
                    key={name}
                    label={`${name} 的分数 z${i + 1}`}
                    value={logits[i]}
                    min={-4}
                    max={4}
                    step={0.1}
                    onChange={(v) => setLogit(i, v)}
                    format={(v) => v.toFixed(1)}
                  />
                ))}
                <LabSegmented
                  label="正确答案是哪一类"
                  options={CLASS_NAMES.map((c, i) => ({ value: String(i), label: c }))}
                  value={String(trueClass)}
                  onChange={(v) => setTrueClass(Number(v))}
                />
                <div className="chip-row">
                  <button type="button" className="lab-chip" onClick={() => { setLogits([4, 0.4, -1.5]); setTrueClass(0); }}>很确定且答对</button>
                  <button type="button" className="lab-chip" onClick={() => { setLogits([0.4, 4, -1.2]); setTrueClass(0); }}>很确定但答错</button>
                  <button type="button" className="lab-chip" onClick={() => { setLogits([0, 0, 0]); setTrueClass(0); }}>完全瞎猜</button>
                </div>
              </div>
              <div className="ctl-group">
                <div className="ctl-group-title">损失与梯度读数</div>
                <div className="stat-grid cols-3">
                  <StatTile label="交叉熵损失 −ln p" value={ceLoss.toFixed(3)} accent />
                  <StatTile label="正确答案概率" value={`${(pTrue * 100).toFixed(1)}%`} />
                  <StatTile label="模型预测类别" value={CLASS_NAMES[predClass]} />
                </div>
                <div className="loss-grad-box">
                  <div className="loss-grad-title">反向传播时，softmax + 交叉熵的梯度出奇简单：</div>
                  <code>∂L/∂z = p − y = [{grad.map((g) => g.toFixed(2)).join(', ')}]</code>
                  <p>预测概率减 1（正确类）/ 减 0（其他类）。哪个类别概率太高，它的 logit 就被往下压；正确类概率太低，就被往上提。</p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </LabFrame>
  );
}
