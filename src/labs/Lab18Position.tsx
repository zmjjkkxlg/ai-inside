import { useState } from 'react';
import type * as ThreeNS from 'three';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { makeTextSprite, ThreeStage, type ThreeBuildApi, type ThreeHandle } from '../components/ThreeStage';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type Mode = 'sin' | 'rope';

const BASE = 10000;
const DIMS = [16, 32, 64];

function theta(k: number, d: number) {
  return Math.pow(BASE, -(2 * k) / d);
}

function ropeScore(delta: number, d: number) {
  let s = 0;
  for (let k = 0; k < d / 2; k++) s += Math.cos(delta * theta(k, d));
  return s / (d / 2);
}

function diverging(v: number) {
  const c = clamp(v, -1, 1);
  const dark = [13, 21, 36];
  const orange = [255, 122, 77];
  const blue = [79, 125, 255];
  const tgt = c >= 0 ? orange : blue;
  const a = Math.abs(c);
  const r = Math.round(dark[0] + (tgt[0] - dark[0]) * a);
  const g = Math.round(dark[1] + (tgt[1] - dark[1]) * a);
  const b = Math.round(dark[2] + (tgt[2] - dark[2]) * a);
  return `rgb(${r},${g},${b})`;
}

function posColor(t: number) {
  const stops: [number, string][] = [
    [0, '#ff8a5c'],
    [0.35, '#f1cf5a'],
    [0.68, '#3fd7c4'],
    [1, '#7ea4ff'],
  ];
  const toRgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const tt = clamp(t, 0, 1);
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (tt >= stops[i][0] && tt <= stops[i + 1][0]) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const f = (tt - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const ca = toRgb(a[1]);
  const cb = toRgb(b[1]);
  return `rgb(${Math.round(ca[0] + (cb[0] - ca[0]) * f)},${Math.round(ca[1] + (cb[1] - ca[1]) * f)},${Math.round(ca[2] + (cb[2] - ca[2]) * f)})`;
}

export default function Lab18Position() {
  const [mode, setMode] = useState<Mode>('sin');
  const [dModel, setDModel] = useState(32);
  const [length, setLength] = useState(10);
  const [pair, setPair] = useState(0);
  const [m, setM] = useState(2);
  const [n, setN] = useState(5);
  const [autoRotate, setAutoRotate] = useState(true);

  const maxPair = Math.min(5, dModel / 2 - 1);
  const kSafe = Math.min(pair, maxPair);
  const L = length;
  const mS = clamp(m, 0, L - 1);
  const nS = clamp(n, 0, L - 1);
  const delta = Math.abs(mS - nS);
  const th = theta(kSafe, dModel);
  const score = ropeScore(delta, dModel);
  const displayStep = 0.95 / (1 + kSafe * 0.55);

  const reset = () => {
    setMode('sin');
    setDModel(32);
    setLength(10);
    setPair(0);
    setM(2);
    setN(5);
    setAutoRotate(true);
  };
  useLabReset(reset);

  const setDistance = (d: number) => {
    setM(0);
    setN(Math.min(L - 1, d));
  };

  // ================= 2D heatmap =================
  const drawHeat = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);
    const padL = 42;
    const padR = 14;
    const padT = 40;
    const padB = 34;
    const availW = w - padL - padR;
    const availH = h - padT - padB;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10.5px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText(mode === 'sin' ? '正弦位置编码矩阵 PE[位置, 维度]' : 'RoPE 相似度矩阵 S[m, n]', 14, 12);
    ctx.textAlign = 'right';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText(mode === 'sin' ? '蓝 −1 · 暗 0 · 橙 +1' : '只取决于 |m − n|：每条对角线颜色相同', w - 14, 13);

    if (mode === 'sin') {
      const cw = availW / dModel;
      const ch = Math.min(availH / L, 26);
      const totalW = cw * dModel;
      const totalH = ch * L;
      const ox = padL + (availW - totalW) / 2;
      const oy = padT + (availH - totalH) / 2;
      for (let pos = 0; pos < L; pos++) {
        for (let dim = 0; dim < dModel; dim++) {
          const k = Math.floor(dim / 2);
          const ang = pos * theta(k, dModel);
          const v = dim % 2 === 0 ? Math.sin(ang) : Math.cos(ang);
          ctx.fillStyle = diverging(v);
          ctx.fillRect(ox + dim * cw, oy + pos * ch, cw + 0.3, ch + 0.3);
        }
        if (pos === mS || pos === nS) {
          ctx.strokeStyle = pos === mS ? '#ffb347' : '#3fd7c4';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox - 1.5, oy + pos * ch - 1, totalW + 3, ch + 2);
        }
      }
      // row labels
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let pos = 0; pos < L; pos++) {
        if (L > 12 && pos % 2 === 1 && pos !== mS && pos !== nS) continue;
        ctx.fillStyle = pos === mS ? '#ffb347' : pos === nS ? '#3fd7c4' : '#818b9c';
        ctx.fillText(String(pos), ox - 8, oy + (pos + 0.5) * ch);
      }
      // dim ticks
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#818b9c';
      [0, Math.floor(dModel / 2), dModel - 1].forEach((dim) => {
        ctx.fillText(`d${dim}`, ox + (dim + 0.5) * cw, oy + totalH + 7);
      });
      ctx.fillStyle = '#c0c5cf';
      ctx.textAlign = 'left';
      ctx.fillText('↑ 位置 pos', 10, oy - 15);
    } else {
      const cell = Math.min(availW / L, availH / L, 34);
      const total = cell * L;
      const ox = padL + (availW - total) / 2;
      const oy = padT + (availH - total) / 2;
      for (let i = 0; i < L; i++) {
        for (let j = 0; j < L; j++) {
          const v = ropeScore(i - j, dModel);
          ctx.fillStyle = diverging(v * 1.15);
          ctx.fillRect(ox + j * cell, oy + i * cell, cell + 0.3, cell + 0.3);
          if (cell >= 24) {
            ctx.fillStyle = 'rgba(8,14,24,0.72)';
            ctx.font = '600 8.5px "JetBrains Mono Variable", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(v.toFixed(1), ox + (j + 0.5) * cell, oy + (i + 0.5) * cell);
          }
        }
      }
      // highlight cell
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(ox + nS * cell + 0.5, oy + mS * cell + 0.5, cell - 1, cell - 1);
      // labels
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let j = 0; j < L; j++) {
        if (L > 12 && j % 2 === 1 && j !== nS) continue;
        ctx.fillStyle = j === nS ? '#ffffff' : '#818b9c';
        ctx.fillText(String(j), ox + (j + 0.5) * cell, oy + total + 7);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < L; i++) {
        if (L > 12 && i % 2 === 1 && i !== mS) continue;
        ctx.fillStyle = i === mS ? '#ffffff' : '#818b9c';
        ctx.fillText(String(i), ox - 8, oy + (i + 0.5) * cell);
      }
      ctx.fillStyle = '#c0c5cf';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('m ↓ / n →', 8, oy - 16);
      // selected cell label
      const label = `S[${mS}, ${nS}] = ${score.toFixed(3)}`;
      ctx.font = '600 9.5px "JetBrains Mono Variable", monospace';
      const tw = ctx.measureText(label).width + 12;
      const lx = clamp(ox + nS * cell + cell / 2 - tw / 2, ox, ox + total - tw);
      const ly = clamp(oy + mS * cell - 23, oy, oy + total - 20);
      ctx.fillStyle = 'rgba(8,13,21,0.94)';
      roundRect(ctx, lx, ly, tw, 19, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx + tw / 2, ly + 10);
    }
  };
  const heatRef = useCanvas(drawHeat, [mode, dModel, L, mS, nS, score]);

  // ================= 3D helix =================
  const build = ({ THREE: T, root }: ThreeBuildApi): ThreeHandle => {
    const R = 1.15;
    const span = 5.8;
    const pts: ThreeNS.Vector3[] = [];
    for (let i = 0; i < L; i++) {
      const x = L === 1 ? 0 : -span / 2 + (i / (L - 1)) * span;
      pts.push(new T.Vector3(x, Math.sin(i * displayStep) * R, Math.cos(i * displayStep) * R));
    }

    // lights
    root.add(new T.AmbientLight(0xffffff, 0.95));
    const dl = new T.DirectionalLight(0xffffff, 2.0);
    dl.position.set(3, 6, 7);
    root.add(dl);
    const p1 = new T.PointLight(0xff8a5c, 30, 18, 2);
    p1.position.set(-3, 2, 4);
    root.add(p1);
    const p2 = new T.PointLight(0x5b8bff, 30, 18, 2);
    p2.position.set(3, -2, 4);
    root.add(p2);

    // axis
    root.add(
      new T.Line(
        new T.BufferGeometry().setFromPoints([new T.Vector3(-span / 2 - 0.5, 0, 0), new T.Vector3(span / 2 + 0.5, 0, 0)]),
        new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2 }),
      ),
    );

    // helix curve
    if (L > 1) {
      const curve = new T.CatmullRomCurve3(pts);
      root.add(
        new T.Mesh(
          new T.TubeGeometry(curve, Math.min(260, L * 18), 0.022, 6),
          new T.MeshBasicMaterial({ color: new T.Color('#9aa7bf'), transparent: true, opacity: 0.5 }),
        ),
      );
    }

    // orbital dashed rings every point? subtle circle around axis for first/last
    const sphereGeo = new T.SphereGeometry(1, 20, 16);
    const selM: ThreeNS.Mesh[] = [];
    const selN: ThreeNS.Mesh[] = [];
    pts.forEach((p, i) => {
      const isM = i === mS;
      const isN = i === nS;
      const sel = isM || isN;
      const col = new T.Color(isM ? '#ffb347' : isN ? '#3fd7c4' : posColor(L === 1 ? 0.5 : i / (L - 1)));
      const mesh = new T.Mesh(
        sphereGeo,
        new T.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: sel ? 2.2 : 1.1,
          roughness: 0.3,
          metalness: 0.3,
        }),
      );
      mesh.position.copy(p);
      mesh.scale.setScalar(sel ? 0.165 : 0.085);
      root.add(mesh);
      if (isM) selM.push(mesh);
      if (isN) selN.push(mesh);

      if (sel) {
        // radial line from axis to point
        const line = new T.Line(
          new T.BufferGeometry().setFromPoints([new T.Vector3(p.x, 0, 0), p]),
          new T.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 }),
        );
        root.add(line);
        // axis dot
        const dot = new T.Mesh(
          new T.SphereGeometry(0.06, 12, 8),
          new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.5 }),
        );
        dot.position.set(p.x, 0, 0);
        root.add(dot);
      }
    });

    // ring guides around helix for m and n
    const ringGeo = new T.TorusGeometry(R, 0.012, 6, 48);
    [mS, nS].forEach((idx, k) => {
      const ring = new T.Mesh(
        ringGeo,
        new T.MeshBasicMaterial({
          color: new T.Color(k === 0 ? '#ffb347' : '#3fd7c4'),
          transparent: true,
          opacity: mS === nS && k === 1 ? 0.25 : 0.55,
        }),
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.x = pts[idx]?.x ?? 0;
      root.add(ring);
    });

    // labels
    const lm = makeTextSprite(`m = ${mS}`, {
      color: '#ffe4bd',
      bg: 'rgba(255,179,71,0.22)',
      border: 'rgba(255,196,110,0.85)',
      worldHeight: 0.052,
      fontSize: 38,
      padX: 14,
      padY: 8,
      mono: true,
    });
    lm.position.set(pts[mS].x, pts[mS].y + 0.48, pts[mS].z);
    root.add(lm);
    const ln = makeTextSprite(`n = ${nS}`, {
      color: '#d3f7f1',
      bg: 'rgba(63,215,196,0.2)',
      border: 'rgba(63,215,196,0.85)',
      worldHeight: 0.052,
      fontSize: 38,
      padX: 14,
      padY: 8,
      mono: true,
    });
    ln.position.set(pts[nS].x, pts[nS].y + (mS === nS ? 0.92 : 0.48), pts[nS].z);
    root.add(ln);

    return {
      tick(t: number) {
        const s = 1 + 0.14 * Math.sin(t * 4);
        selM.forEach((mesh) => mesh.scale.setScalar(0.165 * s));
        selN.forEach((mesh) => mesh.scale.setScalar(0.165 * (1 + 0.14 * Math.sin(t * 4 + 1.4))));
      },
    };
  };

  return (
    <LabFrame
      title="位置编码转盘"
      hint="左边是编码矩阵，右边是三维螺旋。拖动旋转，改位置 m、n 和频率对 k：看 RoPE 的相似度是不是只跟 m−n 有关，而和它们各自在哪无关。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="pe-split">
            <div>
              <div className="canvas-box" style={{ height: 336 }}>
                <canvas ref={heatRef} aria-label="位置编码矩阵热力图" />
              </div>
            </div>
            <div>
              <div className="canvas-box pe3d-box" style={{ height: 336, background: 'radial-gradient(ellipse 70% 65% at 50% 46%, #152137, #080c13 76%)' }}>
                <ThreeStage
                  build={build}
                  deps={[mode, dModel, L, kSafe, mS, nS]}
                  cameraPos={[0.5, 2.1, 8.9]}
                  target={[0, 0, 0]}
                  fov={40}
                  orbit
                  autoRotate={autoRotate}
                  autoRotateSpeed={0.55}
                  minDistance={5}
                  maxDistance={16}
                  ariaLabel="三维螺旋位置编码示意，展示不同位置向量绕轴旋转的相位"
                />
                <div className="pe3d-cap">
                  <span>3D 示意 · {mode === 'sin' ? '相邻两维 (sin, cos)' : 'RoPE 位置向量'}绕轴旋转</span>
                  <b>显示角度已放大，方便观察</b>
                </div>
              </div>
            </div>
          </div>

          <div className="pe-readout">
            <StatTile label="相对距离 |m − n|" value={delta} sub={`m=${mS}，n=${nS}`} />
            <StatTile label={`第 ${kSafe} 对频率 θ`} value={th >= 0.01 ? th.toFixed(4) : th.toExponential(1)} sub="ω_k = 10000^(−2k/d)" />
            <StatTile label="平均相似度 S(Δ)" value={score.toFixed(3)} accent sub="cos(Δ·θ_k) 的均值" />
            <StatTile label="3D 每格转角（放大）" value={`${(displayStep * 57.3).toFixed(0)}°`} sub="仅用于示意" />
          </div>

          <div className="lab-note">
            <b>动手验证：</b>保持 <code>|m − n| = 3</code> 不变，把 m 从 1 拖到 6（n 跟着走）——RoPE 矩阵里的白框会沿着同一条对角线滑动，相似度 S 一动不动。再把距离改成 1 或 5，看 S 怎么变。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">编码方式</div>
            <LabSegmented
              options={[
                { value: 'sin', label: '正弦编码 Sin' },
                { value: 'rope', label: 'RoPE 旋转' },
              ]}
              value={mode}
              onChange={setMode}
            />
            <div className="lab-note">
              {mode === 'sin'
                ? '原始 Transformer 把不同频率的 sin/cos 波直接加到词向量上。每一行是一个位置的“指纹”，不同位置、不同维度各有一套频率。'
                : 'RoPE 不把位置“加”进去，而是把 Q、K 向量按位置旋转一个角度。两个位置做点积时，夹角里只剩下它们的差 m−n——相对位置天然内建。'}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">模型设置</div>
            <LabSegmented
              label="每个词的向量维度 d_model"
              compact
              options={DIMS.map((d) => ({ value: String(d), label: `${d} 维` }))}
              value={String(dModel)}
              onChange={(v) => { setDModel(Number(v)); setPair(0); }}
            />
            <LabSlider
              label="序列长度 L（一共有几个位置）"
              value={L}
              min={4}
              max={16}
              step={1}
              onChange={(v) => { setLength(v); setM((x) => Math.min(x, v - 1)); setN((y) => Math.min(y, v - 1)); }}
              format={(v) => `${v} 个位置`}
            />
            <LabSlider
              label="展示第几对频率 k（3D 螺旋疏密）"
              value={kSafe}
              min={0}
              max={maxPair}
              step={1}
              onChange={setPair}
              format={(v) => `第 ${v} 对`}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">挑两个位置比一比</div>
            <LabSlider label="位置 m" value={mS} min={0} max={L - 1} step={1} onChange={setM} format={(v) => `位置 ${v}`} />
            <LabSlider label="位置 n" value={nS} min={0} max={L - 1} step={1} onChange={setN} format={(v) => `位置 ${v}`} />
            <div className="chip-row">
              {[1, 2, 4, 7].filter((d) => d <= L - 1).map((d) => (
                <button type="button" key={d} className={`lab-chip ${delta === d && mS === 0 ? 'is-active' : ''}`} onClick={() => setDistance(d)}>
                  距离 = {d}
                </button>
              ))}
            </div>
            <LabToggle label="自动旋转 3D 螺旋" checked={autoRotate} onChange={setAutoRotate} />
            <div className="pe-formula">
              <code>θ_k = 10000^(−2k/d)</code>
              <code>S(Δ) = (2/d) · Σₖ cos(Δ · θ_k)</code>
            </div>
            <LabNote>
              <b>为什么需要位置？</b>注意力对输入顺序是“乱序不变”的：把“猫追狗”打乱成“狗追猫”，纯注意力算出的集合特征一样。位置编码把“谁先谁后”注进向量，模型才能理解语序。频率越低（k 大）的维度变化越慢，负责远距离；频率越高变化越快，负责精细的局部顺序。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
