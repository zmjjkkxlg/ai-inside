import { useRef, useState } from 'react';
import { LabBtn, LabNote, LabSegmented, LabSlider, StatTile } from '../components/lab-kit';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type Dtype = 'fp32' | 'fp16' | 'int8';
type PresetKey = 'scalar' | 'vector' | 'matrix' | 'image' | 'batch' | 'tokens';

const DTYPE_BYTES: Record<Dtype, number> = { fp32: 4, fp16: 2, int8: 1 };
const DTYPE_LABEL: Record<Dtype, string> = { fp32: 'FP32', fp16: 'FP16', int8: 'INT8' };
const PALETTE = ['#ff6a3d', '#ffb347', '#f1cf5a', '#9adf74', '#3fd7c4', '#5b8bff'];

const PRESETS: Record<PresetKey, { label: string; dims: number[]; names: string[]; note: string }> = {
  scalar: { label: '标量', dims: [], names: [], note: '一个孤零零的数字，比如一张照片的平均亮度 0.73。0 维张量。' },
  vector: { label: '向量', dims: [6], names: ['特征'], note: '一排数字。一句话、一个词的嵌入，最常用的就是向量。' },
  matrix: { label: '矩阵', dims: [4, 5], names: ['行', '列'], note: '一张表格：4 行 5 列，一共 20 个数字。' },
  image: { label: '彩色图片', dims: [3, 6, 6], names: ['通道 RGB', '高', '宽'], note: '一张 6×6 的彩色小图：红、绿、蓝三个 6×6 平面叠在一起。' },
  batch: { label: '图片批次', dims: [2, 3, 4, 5], names: ['批 N', '通道 C', '高 H', '宽 W'], note: '一批图片：最前面多出的“批”轴，让 GPU 一次并行处理多张图。' },
  tokens: { label: '词序列', dims: [2, 4, 5], names: ['批 B', '词 T', '特征 D'], note: '大模型的日常：2 句话 × 每句 4 个词 × 每个词 5 维向量。' },
};

const RANK_DEF: { label: string; dims: number[]; max: number[] }[] = [
  { label: '0 标量', dims: [], max: [] },
  { label: '1 向量', dims: [6], max: [10] },
  { label: '2 矩阵', dims: [4, 5], max: [6, 7] },
  { label: '3 三阶', dims: [3, 5, 5], max: [4, 5, 6] },
  { label: '4 四阶', dims: [2, 3, 4, 5], max: [2, 5, 4, 5] },
];

type Cube = { idx: number[]; flat: number; color: string; x: number; y: number; z: number };

function buildCubes(dims: number[], rank: number): Cube[] {
  const cubes: Cube[] = [];
  if (rank === 0) {
    cubes.push({ idx: [], flat: 0, color: PALETTE[0], x: 0, y: 0, z: 0 });
    return cubes;
  }
  const strides: number[] = [];
  let acc = 1;
  for (let d = dims.length - 1; d >= 0; d--) {
    strides[d] = acc;
    acc *= dims[d];
  }
  const gap = 1.05;
  for (let flat = 0; flat < acc; flat++) {
    const idx: number[] = [];
    let rem = flat;
    for (let d = 0; d < dims.length; d++) {
      idx[d] = Math.floor(rem / strides[d]);
      rem %= strides[d];
    }
    let x = 0;
    let y = 0;
    let z = 0;
    let ci = 0;
    if (rank === 1) {
      x = idx[0] * gap;
      ci = idx[0];
    } else if (rank === 2) {
      x = idx[1] * gap;
      z = idx[0] * gap;
      ci = idx[0];
    } else if (rank === 3) {
      y = idx[0] * gap;
      z = idx[1] * gap;
      x = idx[2] * gap;
      ci = idx[0];
    } else {
      x = idx[0] * (dims[3] * gap + 1.4) + idx[3] * gap;
      y = idx[1] * gap;
      z = idx[2] * gap;
      ci = idx[1];
    }
    cubes.push({ idx, flat, color: PALETTE[ci % PALETTE.length], x, y, z });
  }
  return cubes;
}

const FACES: { n: [number, number, number]; corners: [number, number, number][]; shade: number }[] = [
  { n: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], shade: 1.0 },
  { n: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], shade: 0.8 },
  { n: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], shade: 0.66 },
  { n: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]], shade: 0.52 },
  { n: [0, 0, -1], corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], shade: 0.58 },
  { n: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], shade: 0.42 },
];

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

type HitInfo = { unit: number; items: { flat: number; sx: number; sy: number; depth: number }[] };

export default function Lab02Tensor() {
  const [preset, setPreset] = useState<PresetKey>('image');
  const [dims, setDims] = useState<number[]>([...PRESETS.image.dims]);
  const [names, setNames] = useState<string[]>([...PRESETS.image.names]);
  const [dtype, setDtype] = useState<Dtype>('fp32');
  const [yaw, setYaw] = useState(-0.68);
  const [pitch, setPitch] = useState(0.55);
  const [selected, setSelected] = useState<number | null>(93);
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const hitRef = useRef<HitInfo>({ unit: 20, items: [] });

  const rank = dims.length;
  const total = dims.reduce((a, b) => a * b, 1);
  const bytes = total * DTYPE_BYTES[dtype];
  const cubes = buildCubes(dims, rank);

  const loadPreset = (key: PresetKey) => {
    setPreset(key);
    setDims([...PRESETS[key].dims]);
    setNames([...PRESETS[key].names]);
    setSelected(PRESETS[key].dims.length ? 0 : null);
  };

  const changeRank = (r: number) => {
    setPreset('matrix');
    setDims([...RANK_DEF[r].dims]);
    setNames(RANK_DEF[r].dims.map((_, i) => `轴 ${i}`));
    setSelected(r === 0 ? null : 0);
  };

  const changeDim = (i: number, v: number) => {
    setDims((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
    setSelected(null);
  };

  const reset = () => {
    setPreset('image');
    setDims([...PRESETS.image.dims]);
    setNames([...PRESETS.image.names]);
    setDtype('fp32');
    setYaw(-0.68);
    setPitch(0.55);
    setSelected(93);
  };
  useLabReset(reset);

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const view = (x: number, y: number, z: number) => {
      const rx = x * cosY - z * sinY;
      const rz = x * sinY + z * cosY;
      const up = y * cosP - rz * sinP;
      const depth = -(y * sinP + rz * cosP);
      return { rx, up, depth };
    };

    let minX = Infinity;
    let maxX = -Infinity;
    let minUp = Infinity;
    let maxUp = -Infinity;
    const projected = cubes.map((c) => {
      const v = view(c.x, c.y, c.z);
      minX = Math.min(minX, v.rx);
      maxX = Math.max(maxX, v.rx);
      minUp = Math.min(minUp, v.up);
      maxUp = Math.max(maxUp, v.up);
      return { cube: c, ...v };
    });

    const spanX = Math.max(0.8, maxX - minX + 0.95);
    const spanUp = Math.max(0.8, maxUp - minUp + 0.95);
    const unit = Math.min((w - 84) / spanX, (h - 86) / spanUp, 54);
    const midX = (minX + maxX) / 2;
    const midUp = (minUp + maxUp) / 2;
    const cx = w / 2;
    const cy = h / 2 + 8;

    // camera direction in world space (for face culling)
    const camX = cosP * sinY;
    const camY = sinP;
    const camZ = cosP * cosY;
    const half = 0.36;

    const sorted = [...projected].sort((a, b) => b.depth - a.depth);

    // soft ground ellipse
    ctx.save();
    const grd = ctx.createRadialGradient(cx, cy + spanUp * unit * 0.36, 10, cx, cy + spanUp * unit * 0.36, Math.max(80, spanX * unit * 0.55));
    grd.addColorStop(0, 'rgba(91,139,255,0.12)');
    grd.addColorStop(1, 'rgba(91,139,255,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(cx, cy + spanUp * unit * 0.36, spanX * unit * 0.56, spanUp * unit * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const hitItems: HitInfo['items'] = [];

    sorted.forEach(({ cube, rx, up, depth }) => {
      const sx = cx + (rx - midX) * unit;
      const sy = cy - (up - midUp) * unit;
      hitItems.push({ flat: cube.flat, sx, sy, depth });
      const isSel = selected === cube.flat;
      const base = hexToRgb(cube.color);

      for (const face of FACES) {
        const dot = face.n[0] * camX + face.n[1] * camY + face.n[2] * camZ;
        if (dot <= 0.02) continue;
        const pts = face.corners.map(([ox, oy, oz]) => {
          const wx = cube.x + ox * half;
          const wy = cube.y + oy * half;
          const wz = cube.z + oz * half;
          const v = view(wx, wy, wz);
          return [cx + (v.rx - midX) * unit, cy - (v.up - midUp) * unit] as [number, number];
        });
        const boost = isSel ? 1.18 : 1;
        const r = Math.min(255, Math.round(base.r * face.shade * boost + (isSel ? 18 : 0)));
        const g = Math.min(255, Math.round(base.g * face.shade * boost + (isSel ? 18 : 0)));
        const b = Math.min(255, Math.round(base.b * face.shade * boost + (isSel ? 18 : 0)));
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < 4; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.closePath();
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fill();
        ctx.strokeStyle = isSel ? 'rgba(255,255,255,0.95)' : 'rgba(8,12,19,0.85)';
        ctx.lineWidth = isSel ? 1.6 : 1.05;
        ctx.stroke();
      }

      if (isSel && selected !== null) {
        const label = `[${cube.idx.join(', ')}]`;
        ctx.font = '600 11px "JetBrains Mono Variable", monospace';
        const tw = ctx.measureText(label).width + 14;
        const lx = sx - tw / 2;
        const ly = sy - unit * 0.95 - 26;
        ctx.fillStyle = 'rgba(9,13,21,0.92)';
        roundRect(ctx, lx, ly, tw, 21, 7);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sx, ly + 11);
        // connector
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.moveTo(sx, ly + 21);
        ctx.lineTo(sx, sy - unit * 0.55);
        ctx.stroke();
      }
    });

    hitRef.current = { unit, items: hitItems };

    // HUD text
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(192,197,207,0.72)';
    ctx.font = '500 10.5px "JetBrains Mono Variable", monospace';
    ctx.fillText(`shape = (${dims.join(', ')})`, 14, 12);
    ctx.fillStyle = 'rgba(129,139,156,0.8)';
    ctx.font = '500 10.5px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('拖动旋转 · 点击方块查看地址', w - 14, 12);

    // axis indicator bottom-left
    ctx.save();
    ctx.translate(26, h - 26);
    ctx.font = '600 9px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const axisNames = ['x', 'y', 'z'];
    const axes: [number, number, number][] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    axes.forEach((a, i) => {
      const v = view(a[0], a[1], a[2]);
      const dx = v.rx * 17;
      const dy = -v.up * 17;
      ctx.strokeStyle = withAlpha(PALETTE[5 - i * 2], 0.9);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dx, dy);
      ctx.stroke();
      ctx.fillStyle = withAlpha(PALETTE[5 - i * 2], 0.95);
      ctx.fillText(axisNames[i], dx * 1.42, dy * 1.42);
    });
    ctx.restore();
  };

  const ref = useCanvas(draw, [dims.join(','), yaw, pitch, selected]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    setYaw(clamp(d.yaw + dx * 0.009, -3.2, 3.2));
    setPitch(clamp(d.pitch + dy * 0.007, 0.1, 1.3));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.moved) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: { flat: number; dist: number } | null = null;
    for (const it of hitRef.current.items) {
      const dist = Math.hypot(it.sx - mx, it.sy - my);
      if (dist < Math.max(20, hitRef.current.unit * 0.62) && (!best || dist < best.dist)) {
        best = { flat: it.flat, dist };
      }
    }
    if (best) setSelected(best.flat);
  };

  const selCube = selected !== null ? cubes.find((c) => c.flat === selected) ?? null : null;
  const axisNamesForRank = (r: number) => RANK_DEF[r].max;
  const maxes = rank === 0 ? [] : [...axisNamesForRank(rank)];
  // allow current dims to fit
  dims.forEach((d, i) => {
    if (maxes[i] !== undefined && maxes[i] < d) maxes[i] = d;
  });

  return (
    <LabFrame
      title="张量变形工坊"
      hint="拖一拖三维方块堆，再从不同角度看看“形状”到底在说什么。点任意方块，读出它的坐标与内存地址。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box" style={{ height: 460 }}>
            <canvas
              ref={ref}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => (dragRef.current = null)}
              style={{ cursor: 'grab', touchAction: 'none' }}
              aria-label="可旋转的三维张量方块堆"
            />
          </div>
          <div className="tensor-inspect">
            {selCube ? (
              <>
                <div className="ti-cell">
                  <span>选中位置</span>
                  <b>{selCube.idx.length ? `[${selCube.idx.join(', ')}]` : '标量 · 无坐标'}</b>
                </div>
                <div className="ti-cell">
                  <span>展平编号（从 0 起）</span>
                  <b>#{selCube.flat}</b>
                </div>
                <div className="ti-cell">
                  <span>占用字节（{DTYPE_LABEL[dtype]}）</span>
                  <b>
                    {selCube.flat * DTYPE_BYTES[dtype]} – {selCube.flat * DTYPE_BYTES[dtype] + DTYPE_BYTES[dtype] - 1} B
                  </b>
                </div>
              </>
            ) : (
              <div className="ti-cell" style={{ gridColumn: '1 / -1' }}>
                <span>点击任意方块</span>
                <b>查看它的多维坐标、展平编号与内存字节</b>
              </div>
            )}
          </div>
          <LabNote>
            <b>张量的“形”就是每一层叠了几个：</b> ({dims.join(' × ') || '一个数'}) = {total} 个数字，每个占{' '}
            {DTYPE_BYTES[dtype]} 字节。颜色代表最外层（或通道）的分组。
          </LabNote>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">常见张量 · 点一下载入</div>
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
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">自定义形状</div>
            <LabSegmented
              label="维度数量（阶 rank）"
              compact
              options={RANK_DEF.map((r, i) => ({ value: String(i), label: r.label }))}
              value={String(rank)}
              onChange={(v) => changeRank(Number(v))}
            />
            {rank === 0 && <div className="lab-note">标量没有轴，也不能再切分。试试把阶数调高。</div>}
            {dims.map((d, i) => (
              <LabSlider
                key={i}
                label={`${names[i] || `轴 ${i}`} 的长度`}
                value={d}
                min={1}
                max={maxes[i]}
                step={1}
                onChange={(v) => changeDim(i, v)}
                format={(v) => `${v}`}
              />
            ))}
            <LabSegmented
              label="每个数字用什么格式存"
              options={[
                { value: 'fp32', label: 'FP32' },
                { value: 'fp16', label: 'FP16' },
                { value: 'int8', label: 'INT8' },
              ]}
              value={dtype}
              onChange={setDtype}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">实时读数</div>
            <div className="stat-grid">
              <StatTile label="形状 shape" value={`(${dims.join(', ')})`} />
              <StatTile label="元素个数" value={total} />
              <StatTile label="每个数字" value={`${DTYPE_BYTES[dtype]} 字节`} sub={DTYPE_LABEL[dtype]} />
              <StatTile label="总内存" value={bytes >= 1024 ? `${(bytes / 1024).toFixed(2)} KB` : `${bytes} B`} accent />
            </div>
            <div className="btn-row">
              <LabBtn onClick={() => { setYaw(-0.68); setPitch(0.55); }}>回正视角</LabBtn>
              <LabBtn onClick={() => loadPreset('batch')}>看 4 阶长什么样</LabBtn>
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
