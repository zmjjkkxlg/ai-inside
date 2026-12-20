import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabToggle, StatTile } from '../components/lab-kit';
import { clamp, mulberry32, withAlpha } from '../lib/math';

const N = 12;

type PatternKey = 'smile' | 'cross' | 'frame' | 'blobs' | 'blank';
type KernelKey = 'hEdge' | 'vEdge' | 'emboss' | 'sharpen' | 'blur' | 'identity';

const KERNELS: Record<KernelKey, { label: string; k: number[]; note: string }> = {
  hEdge: { label: '横边检测', k: [-1, -1, -1, 0, 0, 0, 1, 1, 1], note: '上面减下面：亮暗在竖直方向发生突变的地方会被“点亮”。' },
  vEdge: { label: '竖边检测', k: [-1, 0, 1, -1, 0, 1, -1, 0, 1], note: '左边减右边：检测左右方向的明暗变化。' },
  emboss: { label: '浮雕', k: [-2, -1, 0, -1, 1, 1, 0, 1, 2], note: '给边缘加上方向感，像从侧面打光刻出来一样。' },
  sharpen: { label: '锐化', k: [0, -1, 0, -1, 5, -1, 0, -1, 0], note: '中心加重、四周减一点：让边缘的反差更明显。' },
  blur: { label: '模糊', k: [0.11, 0.11, 0.11, 0.11, 0.11, 0.11, 0.11, 0.11, 0.11], note: '取周围平均：抹掉细节和高频噪声，让图像更柔和。' },
  identity: { label: '恒等（原图）', k: [0, 0, 0, 0, 1, 0, 0, 0, 0], note: '只保留中心像素，特征图就是原图。' },
};

function makePattern(kind: PatternKey, seed = 1): number[] {
  const g = new Array(N * N).fill(0);
  if (kind === 'blank') return g;
  if (kind === 'blobs') {
    const rng = mulberry32(seed * 977 + 3);
    const blobs = Array.from({ length: 4 }, () => ({ r: 1.5 + rng() * 9, c: 1.5 + rng() * 9, rad: 1.6 + rng() * 1.8 }));
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        let v = 0;
        blobs.forEach((b) => {
          const d = Math.hypot(r - b.r, c - b.c);
          v = Math.max(v, clamp(1 - d / b.rad, 0, 1));
        });
        g[r * N + c] = Math.round(v * 4) / 4;
      }
    }
    return g;
  }
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      let v = 0;
      if (kind === 'smile') {
        const dx = c - 5.5;
        const dy = r - 5.5;
        const d = Math.hypot(dx, dy);
        if (d > 4.1 && d < 5.25) v = 1;
        if (Math.hypot(r - 4, c - 4) < 1.05 || Math.hypot(r - 4, c - 7) < 1.05) v = 1;
        if (r >= 6 && Math.abs(Math.hypot(dx, dy - 0.3) - 3.0) < 0.55) v = 1;
      } else if (kind === 'cross') {
        if (Math.abs(r - c) <= 1 || Math.abs(r + c - (N - 1)) <= 1) v = 1;
      } else if (kind === 'frame') {
        if (r === 1 || r === N - 2 || c === 1 || c === N - 2) v = 1;
        if (r >= 4 && r <= 7 && c >= 4 && c <= 7) v = 1;
      }
      g[r * N + c] = v;
    }
  }
  return g;
}

export default function Lab11Conv() {
  const [pattern, setPattern] = useState<PatternKey>('smile');
  const [seed, setSeed] = useState(2);
  const [grid, setGrid] = useState<number[]>(() => makePattern('smile'));
  const [kernel, setKernel] = useState<number[]>([...KERNELS.hEdge.k]);
  const [kPreset, setKPreset] = useState<KernelKey | null>('hEdge');
  const [stride, setStride] = useState(1);
  const [padding, setPadding] = useState(0);
  const [relu, setRelu] = useState(false);
  const [focus, setFocus] = useState({ r: 4, c: 4 });
  const [scanning, setScanning] = useState(false);
  const paintRef = useRef<{ active: boolean; val: number } | null>(null);
  const inputRef = useRef<HTMLDivElement | null>(null);

  const outSize = Math.max(1, Math.floor((N + 2 * padding - 3) / stride) + 1);
  const fr = clamp(focus.r, 0, outSize - 1);
  const fc = clamp(focus.c, 0, outSize - 1);

  const outputs = useMemo(() => {
    const res: number[] = [];
    for (let or = 0; or < outSize; or++) {
      for (let oc = 0; oc < outSize; oc++) {
        let s = 0;
        for (let dr = 0; dr < 3; dr++) {
          for (let dc = 0; dc < 3; dc++) {
            const rr = or * stride - padding + dr;
            const cc = oc * stride - padding + dc;
            const p = rr >= 0 && rr < N && cc >= 0 && cc < N ? grid[rr * N + cc] : 0;
            s += p * kernel[dr * 3 + dc];
          }
        }
        if (relu && s < 0) s = 0;
        res.push(s);
      }
    }
    return res;
  }, [grid, kernel, stride, padding, outSize, relu]);

  const maxAbs = Math.max(0.5, ...outputs.map((v) => Math.abs(v)));

  // scanning animation
  useEffect(() => {
    if (!scanning) return;
    const id = setInterval(() => {
      setFocus((prev) => {
        const idx = (prev.r * outSize + prev.c + 1) % (outSize * outSize);
        return { r: Math.floor(idx / outSize), c: idx % outSize };
      });
    }, 280);
    return () => clearInterval(id);
  }, [scanning, outSize]);

  // clamp focus when output size changes
  useEffect(() => {
    setFocus((prev) => ({ r: clamp(prev.r, 0, outSize - 1), c: clamp(prev.c, 0, outSize - 1) }));
  }, [outSize]);

  const reset = () => {
    setPattern('smile');
    setSeed(2);
    setGrid(makePattern('smile'));
    setKernel([...KERNELS.hEdge.k]);
    setKPreset('hEdge');
    setStride(1);
    setPadding(0);
    setRelu(false);
    setFocus({ r: 4, c: 4 });
    setScanning(false);
  };
  useLabReset(reset);

  const loadPattern = (kind: PatternKey) => {
    setPattern(kind);
    if (kind === 'blobs') {
      const s = seed + 1;
      setSeed(s);
      setGrid(makePattern(kind, s));
    } else {
      setGrid(makePattern(kind));
    }
  };

  const loadKernel = (key: KernelKey) => {
    setKPreset(key);
    setKernel([...KERNELS[key].k]);
  };

  const setKCell = (i: number, v: number) => {
    setKernel((prev) => prev.map((x, idx) => (idx === i ? clamp(Number.isFinite(v) ? v : 0, -6, 6) : x)));
    setKPreset(null);
  };

  // paint interactions
  const cellFromEvent = (clientX: number, clientY: number) => {
    const el = inputRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const c = Math.floor(((clientX - rect.left) / rect.width) * N);
    const r = Math.floor(((clientY - rect.top) / rect.height) * N);
    if (r < 0 || r >= N || c < 0 || c >= N) return null;
    return r * N + c;
  };

  const onPaintDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = cellFromEvent(e.clientX, e.clientY);
    if (idx === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const val = grid[idx] > 0.45 ? 0 : 1;
    paintRef.current = { active: true, val };
    setGrid((prev) => prev.map((v, i) => (i === idx ? val : v)));
  };
  const onPaintMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!paintRef.current?.active) return;
    const idx = cellFromEvent(e.clientX, e.clientY);
    if (idx === null) return;
    const val = paintRef.current.val;
    setGrid((prev) => {
      if (prev[idx] === val) return prev;
      const next = [...prev];
      next[idx] = val;
      return next;
    });
  };
  const onPaintUp = () => {
    paintRef.current = null;
  };

  // top-left of 3x3 kernel window on the input grid
  const kTop = fr * stride - padding;
  const kLeft = fc * stride - padding;

  const terms: string[] = [];
  let rawSum = 0;
  for (let dr = 0; dr < 3; dr++) {
    for (let dc = 0; dc < 3; dc++) {
      const rr = kTop + dr;
      const cc = kLeft + dc;
      const p = rr >= 0 && rr < N && cc >= 0 && cc < N ? grid[rr * N + cc] : 0;
      const kv = kernel[dr * 3 + dc];
      rawSum += p * kv;
      terms.push(`${kv.toFixed(2).replace(/\.00$/, '')}×${p.toFixed(1)}`);
    }
  }
  const outVal = outputs[fr * outSize + fc];
  const hasPadOut = kTop < 0 || kLeft < 0 || kTop + 2 >= N || kLeft + 2 >= N;
  const outCellSize = outSize <= 5 ? 44 : outSize <= 8 ? 30 : outSize <= 10 ? 24 : 20;

  return (
    <LabFrame
      title="卷积滤镜台"
      hint="左边是一张 12×12 的小图，你可以直接用鼠标涂画。选一个卷积核，看一个 3×3 的小窗口从左到右扫过整张图，每停一下就算出一个新数字——这就是卷积。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="conv-stage">
            <div className="conv-block">
              <div className="conv-label">
                <span>输入图像 · 12×12</span>
                <em>点击 / 拖动涂画</em>
              </div>
              <div
                className="conv-grid is-input"
                ref={inputRef}
                onPointerDown={onPaintDown}
                onPointerMove={onPaintMove}
                onPointerUp={onPaintUp}
                onPointerCancel={onPaintUp}
                style={{ gridTemplateColumns: `repeat(${N}, 24px)`, gridTemplateRows: `repeat(${N}, 24px)` }}
                aria-label="可涂画的输入像素网格"
              >
                {grid.map((v, i) => {
                  const r = Math.floor(i / N);
                  const c = i % N;
                  const inK = r >= kTop && r < kTop + 3 && c >= kLeft && c < kLeft + 3;
                  const anchor = r === kTop && c === kLeft;
                  return (
                    <div
                      key={i}
                      className={`conv-in-cell ${inK ? 'is-kernel' : ''} ${anchor ? 'is-anchor' : ''}`}
                      style={{ background: `rgba(242,238,228,${0.05 + v * 0.82})` }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="conv-op">
              <div className="conv-kernel-badge">
                <div className="ckb-grid">
                  {kernel.map((k, i) => (
                    <span key={i}>{k.toFixed(1).replace(/\.0$/, '')}</span>
                  ))}
                </div>
                <span className="ckb-op">∗</span>
              </div>
              <span className="conv-op-text">
                {outSize}×{outSize}
              </span>
            </div>

            <div className="conv-block">
              <div className="conv-label">
                <span>特征图 · {outSize}×{outSize}</span>
                <em>点任意格子查看计算</em>
              </div>
              <div
                className="conv-grid is-output"
                style={{
                  gridTemplateColumns: `repeat(${outSize}, ${outCellSize}px)`,
                  gridTemplateRows: `repeat(${outSize}, ${outCellSize}px)`,
                }}
              >
                {outputs.map((v, i) => {
                  const r = Math.floor(i / outSize);
                  const c = i % outSize;
                  const norm = v / maxAbs;
                  const col = v >= 0 ? '#ff7a4d' : '#5b8bff';
                  const alpha = 0.06 + Math.min(1, Math.abs(norm)) * 0.82;
                  const isFocus = r === fr && c === fc;
                  return (
                    <button
                      type="button"
                      key={i}
                      className={`conv-out-cell ${isFocus ? 'is-focus' : ''}`}
                      style={{ background: withAlpha(col, alpha), fontSize: outCellSize >= 28 ? 10 : 8 }}
                      onClick={() => {
                        setScanning(false);
                        setFocus({ r, c });
                      }}
                      title={`输出 y[${r},${c}] = ${v.toFixed(2)}`}
                    >
                      {outCellSize >= 22 ? (Math.abs(v) < 0.05 ? '' : v.toFixed(1)) : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="conv-calc">
            <div className="conv-calc-head">
              <span className="panel-title" style={{ margin: 0 }}>
                此刻窗口 · <b>输出 y[{fr}, {fc}]</b>
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--lab-muted)' }}>
                {hasPadOut ? '超出边界的部分补 0' : '3×3 窗口完全落在图内'}
              </span>
            </div>
            <div className="conv-formula">
              <span>逐项相乘：</span>
              <code>{terms.join(' + ')}</code>
            </div>
            <div className="conv-result">
              求和 = <b>{rawSum.toFixed(2)}</b>
              <span className="arrow">→</span>
              {relu ? (
                <>
                  ReLU（负数归零） <b style={{ color: 'var(--lab-accent)' }}>{outVal.toFixed(2)}</b>
                </>
              ) : (
                <>
                  不经过 ReLU = <b style={{ color: 'var(--lab-accent)' }}>{outVal.toFixed(2)}</b>
                </>
              )}
            </div>
          </div>

          <div className="lab-note">
            <b>同一组 9 个权重，滑遍全图反复使用</b>——这就是“权值共享”。输入网格上的橙色方框是当前 3×3 窗口，它每次只移动 stride 格，用同样的卷积核再算一遍。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">输入图像 · 也可以直接涂画</div>
            <div className="chip-row">
              {(
                [
                  ['smile', '笑脸'],
                  ['cross', '叉号'],
                  ['frame', '方框'],
                  ['blobs', '随机光斑'],
                  ['blank', '清空'],
                ] as [PatternKey, string][]
              ).map(([k, label]) => (
                <button
                  type="button"
                  key={k}
                  className={`lab-chip ${pattern === k ? 'is-active' : ''}`}
                  onClick={() => loadPattern(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">卷积核 · 3×3 放大镜</div>
            <div className="chip-row">
              {(Object.keys(KERNELS) as KernelKey[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  className={`lab-chip ${kPreset === key ? 'is-active' : ''}`}
                  onClick={() => loadKernel(key)}
                >
                  {KERNELS[key].label}
                </button>
              ))}
            </div>
            <div className="kernel-grid">
              {kernel.map((v, i) => (
                <input
                  key={i}
                  className="kernel-input"
                  type="number"
                  step="0.5"
                  min={-6}
                  max={6}
                  value={v}
                  aria-label={`卷积核第 ${Math.floor(i / 3) + 1} 行第 ${(i % 3) + 1} 列`}
                  onChange={(e) => setKCell(i, Number(e.target.value))}
                />
              ))}
            </div>
            <div className="lab-note">
              {kPreset ? (
                <>
                  <b>{KERNELS[kPreset].label}：</b>
                  {KERNELS[kPreset].note}
                </>
              ) : (
                <>
                  <b>自定义卷积核：</b>改任意数字，特征图会立刻重算。把中心改成 1、其余清零试试“恒等”。
                </>
              )}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">滑动规则</div>
            <LabSegmented
              label="步幅 stride（每次挪几格）"
              compact
              options={[
                { value: '1', label: '1 格' },
                { value: '2', label: '2 格' },
                { value: '3', label: '3 格' },
              ]}
              value={String(stride)}
              onChange={(v) => setStride(Number(v))}
            />
            <LabSegmented
              label="填充 padding（边缘补几圈 0）"
              compact
              options={[
                { value: '0', label: '不补' },
                { value: '1', label: '补 1 圈' },
              ]}
              value={String(padding)}
              onChange={(v) => setPadding(Number(v))}
            />
            <LabToggle label="接 ReLU：把负的输出压成 0" checked={relu} onChange={setRelu} />
            <div className="btn-row">
              <LabBtn variant="primary" onClick={() => setScanning((s) => !s)}>
                {scanning ? <Pause size={14} /> : <Play size={14} />}
                {scanning ? '暂停扫描' : '自动扫描整张图'}
              </LabBtn>
              <LabBtn onClick={() => { setScanning(false); setFocus({ r: 0, c: 0 }); }}>
                <RotateCcw size={13} /> 回到左上角
              </LabBtn>
            </div>
            <div className="stat-grid cols-3">
              <StatTile label="输入" value={`${N}×${N}`} />
              <StatTile label="输出" value={`${outSize}×${outSize}`} accent />
              <StatTile label="窗口权重" value="9 个" sub="全图共享" />
            </div>
            <div className="lab-note">
              <b>公式：</b>输出边长 = ⌊(输入 + 2×padding − 核大小) ÷ stride⌋ + 1。现在 = ⌊({N} + 2×{padding} − 3) ÷ {stride}⌋ + 1 = {outSize}。
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
