import { useMemo, useState } from 'react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, withAlpha } from '../lib/math';

type ModuleKey = 'q' | 'k' | 'v' | 'o' | 'ffn';

const MODULES: { key: ModuleKey; name: string; full: (d: number) => number; lora: (d: number, r: number) => number; desc: string }[] = [
  { key: 'q', name: 'W_q', full: (d) => d * d, lora: (d, r) => 2 * d * r, desc: '查询投影' },
  { key: 'k', name: 'W_k', full: (d) => d * d, lora: (d, r) => 2 * d * r, desc: '键投影' },
  { key: 'v', name: 'W_v', full: (d) => d * d, lora: (d, r) => 2 * d * r, desc: '值投影' },
  { key: 'o', name: 'W_o', full: (d) => d * d, lora: (d, r) => 2 * d * r, desc: '注意力输出' },
  { key: 'ffn', name: 'FFN', full: (d) => 8 * d * d, lora: (d, r) => 10 * d * r, desc: '升维+降维两个矩阵' },
];

const R = 8;
const WEIGHTS = [1, 0.8, 0.58, 0.42, 0.3, 0.21, 0.14, 0.08];

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const COMPS = (() => {
  const rng = mulberry32(20240423);
  const U: number[][] = [];
  const V: number[][] = [];
  for (let k = 0; k < R; k++) {
    const u = Array.from({ length: R }, () => gauss(rng));
    const v = Array.from({ length: R }, () => gauss(rng));
    const nu = Math.sqrt(u.reduce((a, b) => a + b * b, 0));
    const nv = Math.sqrt(v.reduce((a, b) => a + b * b, 0));
    U.push(u.map((x) => x / nu));
    V.push(v.map((x) => x / nv));
  }
  return { U, V };
})();

function matApprox(rank: number) {
  const M = Array.from({ length: R }, () => new Array(R).fill(0));
  for (let k = 0; k < rank; k++) {
    const w = WEIGHTS[k];
    for (let i = 0; i < R; i++) for (let j = 0; j < R; j++) M[i][j] += w * COMPS.U[k][i] * COMPS.V[k][j];
  }
  return M;
}

const TARGET = matApprox(R);
const MAXABS = Math.max(0.05, ...TARGET.flat().map(Math.abs));

function relError(rank: number) {
  if (rank >= R) return 0;
  const total = WEIGHTS.reduce((a, b) => a + b * b, 0);
  const tail = WEIGHTS.slice(rank).reduce((a, b) => a + b * b, 0);
  return Math.sqrt(tail / total);
}

function fmtParams(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function fmtMem(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function heat(v: number, norm: number) {
  const c = clamp(v / norm, -1, 1);
  const a = Math.abs(c);
  const dark = [13, 21, 36];
  const pos = [255, 125, 80];
  const neg = [79, 125, 255];
  const tgt = c >= 0 ? pos : neg;
  return `rgb(${Math.round(dark[0] + (tgt[0] - dark[0]) * a)},${Math.round(dark[1] + (tgt[1] - dark[1]) * a)},${Math.round(dark[2] + (tgt[2] - dark[2]) * a)})`;
}

export default function Lab23LoRA() {
  const [r, setR] = useState(8);
  const [alpha, setAlpha] = useState(16);
  const [dModel, setDModel] = useState(4096);
  const [layers, setLayers] = useState(32);
  const [mods, setMods] = useState<ModuleKey[]>(['q', 'v']);

  const reset = () => {
    setR(8);
    setAlpha(16);
    setDModel(4096);
    setLayers(32);
    setMods(['q', 'v']);
  };
  useLabReset(reset);

  const rVis = Math.min(R, r);
  const approx = useMemo(() => matApprox(rVis), [rVis]);
  const err = relError(rVis);
  const scaleFactor = alpha / r;

  // parameter accounting
  const fullPerLayer = MODULES.reduce((acc, m) => acc + m.full(dModel), 0);
  const fullTotal = layers * fullPerLayer;
  const loraPerLayer = MODULES.filter((m) => mods.includes(m.key)).reduce((acc, m) => acc + m.lora(dModel, r), 0);
  const loraTotal = layers * loraPerLayer;
  const ratio = (loraTotal / Math.max(1, fullTotal)) * 100;
  const fullMemBytes = fullTotal * 16;
  const loraMemBytes = loraTotal * 16;

  const toggleMod = (key: ModuleKey) => {
    setMods((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const applyPreset = (p: { r: number; alpha: number; d: number; layers: number; mods: ModuleKey[] }) => {
    setR(p.r);
    setAlpha(p.alpha);
    setDModel(p.d);
    setLayers(p.layers);
    setMods(p.mods);
  };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff8a5c';
    const cyan = '#3fd7c4';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== top: target & approx heatmaps =====
    const cell = 22;
    const size = cell * R;
    const tx = 26;
    const ty = 54;
    const ax = w - 26 - size;

    const drawMatrix = (M: number[][], ox: number, oy: number, norm: number, label: string, sub: string, color = '#c0c5cf') => {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = color;
      ctx.fillText(label, ox, oy - 32);
      ctx.font = '500 9px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#818b9c';
      ctx.fillText(sub, ox, oy - 17);
      for (let i = 0; i < R; i++) {
        for (let j = 0; j < R; j++) {
          ctx.fillStyle = heat(M[i][j], norm);
          ctx.fillRect(ox + j * cell, oy + i * cell, cell - 1, cell - 1);
        }
      }
      ctx.strokeStyle = 'rgba(243,240,230,0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox - 0.5, oy - 0.5, size + 1, size + 1);
    };

    drawMatrix(TARGET, tx, ty, MAXABS, '目标更新 ΔW（全秩，8×8 示意）', '假如全量微调会把权重改成这样');
    drawMatrix(approx, ax, ty, MAXABS, `低秩近似 B·A（示意未乘 α/r）· r = ${rVis}`, `相对误差 ${(err * 100).toFixed(1)}%`, '#ffd2bb');
    // redraw approx scaled by visual? Keep B·A (not alpha) but label says scaled; to be accurate, label without alpha:
    // (handled in caption below)

    // formula in middle
    const midX = (tx + size + ax) / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 15px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#f3f0e6';
    ctx.fillText('≈', midX, ty + 54);
    ctx.font = '600 11px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = accent;
    ctx.fillText('B · A', midX, ty + 80);
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('8×r 乘 r×8', midX, ty + 100);
    ctx.fillText('冻结 W₀，只学 B、A', midX, ty + 122);
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText(`r = ${r}`, midX, ty + 146);
    ctx.fillStyle = err < 0.2 ? cyan : '#ffb347';
    ctx.fillText(err === 0 ? 'r≥8：误差归零' : err < 0.2 ? '误差 < 20%' : '误差偏大', midX, ty + 164);

    // ===== bottom left: factors A and B =====
    const lowY = 304;
    const fc = 15;
    // A: rVis x 8 (rows k, cols j), value sqrt(w_k)*V[k][j]
    const A = Array.from({ length: rVis }, (_, k) => Array.from({ length: R }, (_, j) => Math.sqrt(WEIGHTS[k]) * COMPS.V[k][j]));
    // B: 8 x rVis
    const B = Array.from({ length: R }, (_, i) => Array.from({ length: rVis }, (_, k) => Math.sqrt(WEIGHTS[k]) * COMPS.U[k][i]));
    const fmax = 0.9;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = accent;
    ctx.fillText('A：低秩因子', 26, 270);
    ctx.fillStyle = cyan;
    ctx.fillText('B：低秩因子', 172, 270);
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#818b9c';
    ctx.fillText(`${rVis} × 8`, 26, 285);
    ctx.fillText(`8 × ${rVis}`, 172, 285);

    A.forEach((row, k) =>
      row.forEach((v, j) => {
        ctx.fillStyle = heat(v, fmax);
        ctx.fillRect(26 + j * fc, lowY + k * fc, fc - 1, fc - 1);
      }),
    );
    B.forEach((row, i) =>
      row.forEach((v, k) => {
        ctx.fillStyle = heat(v, fmax);
        ctx.fillRect(172 + k * fc, lowY + i * fc, fc - 1, fc - 1);
      }),
    );
    ctx.strokeStyle = 'rgba(243,240,230,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(25.5, lowY - 0.5, R * fc + 1, rVis * fc + 1);
    ctx.strokeRect(171.5, lowY - 0.5, rVis * fc + 1, R * fc + 1);
    ctx.fillStyle = '#818b9c';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillText(`B·A 恰好是 r 个秩-1 小块的和`, 26, lowY + R * fc + 8);
    ctx.fillText('r 越大，能拼出的 ΔW 越复杂', 26, lowY + R * fc + 24);

    // ===== bottom right: error vs rank =====
    const ex0 = 336;
    const ex1 = w - 26;
    const ey0 = 284;
    const ey1 = h - 56;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('相对误差 vs 秩 r（8×8 示意矩阵）', ex0, ey0 - 22);
    const maxE = 0.85;
    const EXr = (k: number) => ex0 + ((k - 1) / (R - 1)) * (ex1 - ex0);
    const EYe = (v: number) => ey1 - clamp(v / maxE, 0, 1) * (ey1 - ey0);
    ctx.strokeStyle = 'rgba(243,240,230,0.12)';
    ctx.strokeRect(ex0 + 0.5, ey0 + 0.5, ex1 - ex0 - 1, ey1 - ey0 - 1);
    for (let i = 0; i <= 2; i++) {
      const val = (maxE * i) / 2;
      const yy = EYe(val);
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.beginPath();
      ctx.moveTo(ex0, yy);
      ctx.lineTo(ex1, yy);
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(val * 100)}%`, ex0 - 5, yy);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let k = 1; k <= R; k++) {
      ctx.fillStyle = k === rVis ? '#ffffff' : '#818b9c';
      ctx.fillText(String(k), EXr(k), ey1 + 7);
    }
    ctx.fillStyle = '#818b9c';
    ctx.fillText('秩 r →', (ex0 + ex1) / 2, ey1 + 24);
    // curve
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let k = 1; k <= R; k++) {
      const x = EXr(k);
      const y = EYe(relError(k));
      if (k === 1) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let k = 1; k <= R; k++) {
      const x = EXr(k);
      const y = EYe(relError(k));
      ctx.beginPath();
      ctx.arc(x, y, k === rVis ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = k === rVis ? '#fff' : '#0a1019';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    // current marker line
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(EXr(rVis), ey0);
    ctx.lineTo(EXr(rVis), ey1);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  const ref = useCanvas(draw, [rVis]);

  return (
    <LabFrame
      title="LoRA 低秩适配器"
      hint="全量微调要给整个大矩阵 W 做更新；LoRA 说：不用，只学两个又瘦又长的小矩阵 A 和 B，让它们的乘积去近似 ΔW。拖秩 r、换目标模块，看参数和显存怎样断崖式下降。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box lora-box" style={{ height: 448 }}>
            <div className="lora-inner">
              <canvas ref={ref} aria-label="LoRA 低秩矩阵分解热力图与误差曲线" />
            </div>
          </div>
          <div className="lab-legend">
            <span className="legend-item"><i style={{ background: 'rgb(79,125,255)' }} /> 负值</span>
            <span className="legend-item"><i style={{ background: 'rgb(13,21,36)', border: '1px solid rgba(243,240,230,.2)' }} /> 接近 0</span>
            <span className="legend-item"><i style={{ background: 'rgb(255,125,80)' }} /> 正值</span>
            <span className="legend-item">上方：大矩阵 ΔW 对比；左下：A、B 两个小因子；右下：误差随秩变化</span>
          </div>
          <div className="lab-note">
            <b>读图：</b>全量微调要更新的 ΔW 是 d×d 的大矩阵；LoRA 把它写成 B(d×r) · A(r×d)。示意矩阵只有 8×8，所以 r ≥ 8 时误差归零。
            真实模型里 d = 4096，r 通常只取 8～64——相对 4096，这已经足够“瘦”。缩放系数 α/r = {(scaleFactor).toFixed(2)} 会乘在 B·A 上，用来调节适配器输出的幅度。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">LoRA 配方 · 一键切换</div>
            <div className="chip-row">
              <button type="button" className="lab-chip" onClick={() => applyPreset({ r: 8, alpha: 16, d: 4096, layers: 32, mods: ['q', 'v'] })}>
                经典 Q+V · 7B
              </button>
              <button type="button" className="lab-chip" onClick={() => applyPreset({ r: 8, alpha: 16, d: 4096, layers: 32, mods: ['q', 'k', 'v', 'o', 'ffn'] })}>
                全部线性层
              </button>
              <button type="button" className="lab-chip" onClick={() => applyPreset({ r: 32, alpha: 64, d: 4096, layers: 32, mods: ['q', 'v'] })}>
                高秩 r=32
              </button>
              <button type="button" className="lab-chip" onClick={() => applyPreset({ r: 2, alpha: 8, d: 4096, layers: 32, mods: ['q', 'v'] })}>
                极致省 r=2
              </button>
              <button type="button" className="lab-chip" onClick={() => applyPreset({ r: 16, alpha: 32, d: 8192, layers: 80, mods: ['q', 'v'] })}>
                70B 级 · 80 层
              </button>
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">低秩设置</div>
            <LabSlider label="秩 r（低秩因子的“宽度”）" value={r} min={1} max={64} step={1} onChange={setR} format={(v) => `r = ${v}`} />
            <LabSlider label="缩放系数 α（实际缩放 α / r）" value={alpha} min={4} max={128} step={4} onChange={setAlpha} format={(v) => `α = ${v} → ×${(v / r).toFixed(2)}`} />
            <div className="lab-note">
              {r > R ? 'r 已超过示意矩阵的秩 8，误差显示为 0；参数计算仍按实际 r 进行。' : '秩 r 越大，B·A 能表达的变化越复杂，但可训练参数也线性增加。'}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">挂载到哪些权重上（可多选）</div>
            <div className="lora-mods">
              {MODULES.map((m) => {
                const on = mods.includes(m.key);
                return (
                  <button
                    type="button"
                    key={m.key}
                    className={`lora-mod ${on ? 'is-on' : ''}`}
                    onClick={() => toggleMod(m.key)}
                  >
                    <span className="lm-check">{on ? '✓' : ''}</span>
                    <span className="lm-name">
                      {m.name}
                      <em>{m.desc}</em>
                    </span>
                    <span className="lm-num">{fmtParams(m.lora(dModel, r) * layers)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">模型规模 · 用来算参数账</div>
            <LabSegmented
              label="模型宽度 d_model"
              compact
              options={[
                { value: '1024', label: '1024' },
                { value: '2048', label: '2048' },
                { value: '4096', label: '4096' },
                { value: '8192', label: '8192' },
              ]}
              value={String(dModel)}
              onChange={(v) => setDModel(Number(v))}
            />
            <LabSlider label="Transformer 层数 L" value={layers} min={8} max={80} step={8} onChange={setLayers} format={(v) => `${v} 层`} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">算一算省了多少</div>
            <div className="stat-grid">
              <StatTile label="LoRA 可训练参数" value={fmtParams(loraTotal)} accent sub={`${layers} 层 × 所选模块`} />
              <StatTile label="占全量微调" value={`${ratio < 0.01 ? ratio.toExponential(1) : ratio.toFixed(3)}%`} sub={`全量 ${fmtParams(fullTotal)}`} />
              <StatTile label="每层 LoRA 参数" value={fmtParams(loraPerLayer)} sub="2dr / 10dr 每个模块" />
              <StatTile label="训练显存粗估" value={fmtMem(loraMemBytes)} sub={`全量约 ${fmtMem(fullMemBytes)}（16B/参数）`} />
            </div>
            <LabNote>
              <b>按公式算：</b>每个 d×d 线性层的 LoRA 参数量是 <b>2·d·r</b>（A 有 r×d，B 有 d×r），全量微调是 d²。d = {dModel}、r = {r} 时，单个矩阵只占全量的{' '}
              {((2 * dModel * r) / (dModel * dModel) * 100).toFixed(2)}%。FFN 的升维、降维两个矩阵分别按 5·d·r 计。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
