import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, MousePointerClick } from 'lucide-react';
import * as THREE from 'three';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { ThreeStage, type ThreeBuildApi, type ThreeHandle } from '../components/ThreeStage';
import { clamp } from '../lib/math';

type LayerSpec = { type: 'input' | 'conv' | 'pool'; size: number; k: number; stride: number; label: string; color: string };

const N0 = 10;
const CELL = 0.28;
const GAP = 0.55;
const LAYER_COLORS = ['#7ea4ff', '#ffb347', '#3fd7c4', '#ff7a4d', '#c4f26b', '#c89bff'];

function buildLayers(convCount: number, kernel: number, stride: number, usePool: boolean): LayerSpec[] {
  const layers: LayerSpec[] = [{ type: 'input', size: N0, k: 0, stride: 1, label: `输入 ${N0}×${N0}`, color: LAYER_COLORS[0] }];
  let size = N0;
  let ci = 0;
  let pi = 0;
  for (let i = 0; i < convCount; i++) {
    const ns = Math.floor((size - kernel) / stride) + 1;
    if (ns < 1) break;
    layers.push({
      type: 'conv',
      size: ns,
      k: kernel,
      stride,
      label: `卷积${++ci} · ${ns}×${ns}`,
      color: LAYER_COLORS[layers.length % LAYER_COLORS.length],
    });
    size = ns;
    if (usePool) {
      const ps = Math.floor(size / 2);
      if (ps >= 1) {
        layers.push({
          type: 'pool',
          size: ps,
          k: 2,
          stride: 2,
          label: `池化${++pi} · ${ps}×${ps}`,
          color: LAYER_COLORS[layers.length % LAYER_COLORS.length],
        });
        size = ps;
      }
    }
  }
  return layers;
}

type RF = { r0: number; r1: number; c0: number; c1: number };

function computeRanges(layers: LayerSpec[], target: number, r: number, c: number): RF[] {
  const ranges: RF[] = new Array(layers.length);
  ranges[target] = { r0: r, r1: r, c0: c, c1: c };
  for (let l = target; l >= 1; l--) {
    const sp = layers[l];
    const cur = ranges[l];
    ranges[l - 1] = {
      r0: cur.r0 * sp.stride,
      r1: cur.r1 * sp.stride + sp.k - 1,
      c0: cur.c0 * sp.stride,
      c1: cur.c1 * sp.stride + sp.k - 1,
    };
  }
  return ranges;
}

function layerXs(layers: LayerSpec[]): number[] {
  const widths = layers.map((l) => l.size * CELL);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (layers.length - 1);
  let cursor = -total / 2;
  return widths.map((w) => {
    const cx = cursor + w / 2;
    cursor += w + GAP;
    return cx;
  });
}

const POOL_START = [
  [3, 1, 4, 2],
  [7, 5, 2, 0],
  [1, 8, 3, 6],
  [4, 2, 9, 1],
];

function PoolWidget() {
  const [grid, setGrid] = useState<number[][]>(POOL_START.map((r) => [...r]));
  const [mode, setMode] = useState<'max' | 'avg'>('max');
  const blocks = [
    [0, 0],
    [0, 2],
    [2, 0],
    [2, 2],
  ];
  const winners = new Set<string>();
  const outputs = blocks.map(([r0, c0]) => {
    const vals: { v: number; r: number; c: number }[] = [];
    for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) vals.push({ v: grid[r0 + dr][c0 + dc], r: r0 + dr, c: c0 + dc });
    if (mode === 'max') {
      let win = vals[0];
      vals.forEach((x) => {
        if (x.v > win.v) win = x;
      });
      winners.add(`${win.r}-${win.c}`);
      return String(win.v);
    }
    return (vals.reduce((a, b) => a + b.v, 0) / 4).toFixed(1);
  });
  return (
    <div className="pool-widget">
      <div className="pool-widget-head">
        <span className="panel-title" style={{ margin: 0 }}>
          池化小窗 · <b>点数字可以改</b>
        </span>
        <div className="seg is-ghost" style={{ padding: 2 }}>
          <button type="button" className={mode === 'max' ? 'is-active' : ''} onClick={() => setMode('max')} style={{ padding: '3px 7px', fontSize: 10.5 }}>
            最大池化
          </button>
          <button type="button" className={mode === 'avg' ? 'is-active' : ''} onClick={() => setMode('avg')} style={{ padding: '3px 7px', fontSize: 10.5 }}>
            平均池化
          </button>
        </div>
      </div>
      <div className="pool-widget-body">
        <div className="pool-grid">
          {grid.map((row, r) =>
            row.map((v, c) => (
              <button
                type="button"
                key={`${r}-${c}`}
                className={`pool-cell ${winners.has(`${r}-${c}`) ? 'is-win' : ''}`}
                onClick={() =>
                  setGrid((prev) => prev.map((rw, ri) => rw.map((val, ci) => (ri === r && ci === c ? (val + 1) % 10 : val))))
                }
                title="点击 +1"
              >
                {v}
              </button>
            )),
          )}
        </div>
        <span className="pool-arrow">→</span>
        <div className="pool-grid is-out">
          {outputs.map((v, i) => (
            <span key={i} className="pool-cell is-res">
              {v}
            </span>
          ))}
        </div>
      </div>
      <p className="pool-widget-note">
        {mode === 'max'
          ? '最大池化：每个 2×2 窗口只留最大的那个数（橙色）。它回答“这个区域里有没有出现某种特征”。'
          : '平均池化：每个 2×2 窗口取四个数的平均，保留整体强度，对噪声更平滑。'}
      </p>
    </div>
  );
}

export default function Lab12Receptive() {
  const [convCount, setConvCount] = useState(3);
  const [kernel, setKernel] = useState(3);
  const [stride, setStride] = useState(1);
  const [usePool, setUsePool] = useState(true);
  const [sel, setSel] = useState({ layer: 99, r: 0, c: 0 });
  const [tour, setTour] = useState(false);

  const layers = useMemo(() => buildLayers(convCount, kernel, stride, usePool), [convCount, kernel, stride, usePool]);
  const last = layers.length - 1;
  const targetLayer = Math.min(sel.layer, last);
  const targetSpec = layers[targetLayer];
  const r = clamp(sel.r, 0, targetSpec.size - 1);
  const c = clamp(sel.c, 0, targetSpec.size - 1);

  const ranges = useMemo(() => computeRanges(layers, targetLayer, r, c), [layers, targetLayer, r, c]);
  const rfInput = ranges[0];
  const rfW = rfInput.c1 - rfInput.c0 + 1;
  const rfH = rfInput.r1 - rfInput.r0 + 1;
  const jump = layers.reduce((acc, l, i) => (i >= 1 && i <= targetLayer ? acc * l.stride : acc), 1);

  // keep target valid when structure changes
  useEffect(() => {
    if (sel.layer > last) setSel({ layer: last, r: 0, c: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  // auto tour
  useEffect(() => {
    if (!tour) return;
    const id = setInterval(() => {
      setSel((prev) => {
        const tl = Math.min(prev.layer, last);
        const sz = layers[tl].size;
        const idx = prev.r * sz + prev.c + 1;
        const total = sz * sz;
        return { layer: tl, r: Math.floor((idx % total) / sz), c: (idx % total) % sz };
      });
    }, 850);
    return () => clearInterval(id);
  }, [tour, layers, last]);

  const reset = () => {
    setConvCount(3);
    setKernel(3);
    setStride(1);
    setUsePool(true);
    setSel({ layer: 99, r: 0, c: 0 });
    setTour(false);
  };
  useLabReset(reset);

  const selRef = useRef({ targetLayer, r, c });
  selRef.current = { targetLayer, r, c };

  const build = ({ THREE: T, renderer, camera, root }: ThreeBuildApi): ThreeHandle => {
    const nL = layers.length;
    const rfNow = computeRanges(layers, targetLayer, r, c);
    const xs = layerXs(layers);
    const cellMeshes: THREE.Mesh[] = [];

    root.add(new T.AmbientLight(0xffffff, 1.0));
    const dl = new T.DirectionalLight(0xffffff, 2.1);
    dl.position.set(3, 8, 9);
    root.add(dl);
    const pl = new T.PointLight(0xff8a4a, 40, 22, 2);
    pl.position.set(0, 3, 6);
    root.add(pl);

    // subtle floor line under all layers
    const axisGeo = new T.BufferGeometry().setFromPoints([
      new T.Vector3(xs[0] - 1.6, -2.15, 0),
      new T.Vector3(xs[nL - 1] + 0.9, -2.15, 0),
    ]);
    root.add(new T.Line(axisGeo, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 })));

    const linePts: number[] = [];

    layers.forEach((spec, li) => {
      const lx = xs[li];
      const isTarget = li === targetLayer;
      const rf = rfNow[li];
      const size = spec.size;
      const isRF = !!rf;

      const boxGeo = new T.BoxGeometry(CELL * 0.82, CELL * 0.82, 0.09);
      const baseCol = new T.Color('#223252').lerp(new T.Color(spec.color), 0.14);
      const baseMat = new T.MeshStandardMaterial({
        color: baseCol,
        emissive: new T.Color('#0c172b'),
        emissiveIntensity: 0.6,
        roughness: 0.5,
        metalness: 0.3,
      });
      const rfColor = new T.Color(spec.color);
      const rfMat = new T.MeshStandardMaterial({
        color: rfColor,
        emissive: rfColor,
        emissiveIntensity: 1.2,
        roughness: 0.35,
        metalness: 0.3,
      });
      const selMat = new T.MeshStandardMaterial({
        color: new T.Color('#ffe0cf'),
        emissive: new T.Color('#ff5b35'),
        emissiveIntensity: 2.2,
        roughness: 0.28,
        metalness: 0.3,
      });

      for (let rr = 0; rr < size; rr++) {
        for (let cc = 0; cc < size; cc++) {
          const inRF = isRF && rr >= rf.r0 && rr <= rf.r1 && cc >= rf.c0 && cc <= rf.c1;
          const isSelCell = isTarget && rr === r && cc === c;
          const mesh = new T.Mesh(boxGeo, isSelCell ? selMat : inRF ? rfMat : baseMat);
          const x = lx + (cc - (size - 1) / 2) * CELL;
          const y = (rr - (size - 1) / 2) * CELL;
          mesh.position.set(x, y, 0);
          mesh.userData = { layer: li, r: rr, c: cc };
          root.add(mesh);
          cellMeshes.push(mesh);
        }
      }

      // projection cone to previous layer
      if (li > 0 && rf) {
        const prevRF = rfNow[li - 1];
        const ps = layers[li - 1].size;
        const xPrev = xs[li - 1];
        const cx = lx + (c - (size - 1) / 2) * CELL;
        const cy = (r - (size - 1) / 2) * CELL;
        const corners: [number, number][] = [
          [prevRF.r0, prevRF.c0],
          [prevRF.r0, prevRF.c1],
          [prevRF.r1, prevRF.c0],
          [prevRF.r1, prevRF.c1],
        ];
        corners.forEach(([pr, pc]) => {
          linePts.push(
            cx,
            cy,
            0.05,
            xPrev + (pc - (ps - 1) / 2) * CELL,
            (pr - (ps - 1) / 2) * CELL,
            0.05,
          );
        });
      }
    });

    if (linePts.length) {
      const lg = new T.BufferGeometry();
      lg.setAttribute('position', new T.Float32BufferAttribute(linePts, 3));
      root.add(
        new T.LineSegments(
          lg,
          new T.LineBasicMaterial({ color: 0xffb38f, transparent: true, opacity: 0.45, depthWrite: false }),
        ),
      );
    }

    // click picking
    const down = { x: 0, y: 0, active: false };
    const dom = renderer.domElement;
    const raycaster = new T.Raycaster();
    const ndc = new T.Vector2();
    const onDown = (e: PointerEvent) => {
      down.x = e.clientX;
      down.y = e.clientY;
      down.active = true;
    };
    const onUp = (e: PointerEvent) => {
      if (!down.active) return;
      down.active = false;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const rect = dom.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(cellMeshes, false);
      if (hits.length) {
        const d = hits[0].object.userData as { layer: number; r: number; c: number };
        setSel({ layer: d.layer, r: d.r, c: d.c });
        setTour(false);
      }
    };
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointerup', onUp);

    return {
      tick(t: number) {
        pl.intensity = 34 + Math.sin(t * 2.2) * 7;
      },
      dispose() {
        dom.removeEventListener('pointerdown', onDown);
        dom.removeEventListener('pointerup', onUp);
      },
    };
  };

  const layerNames = layers.map((l, i) => ({ value: String(i), label: i === 0 ? '输入' : `${l.type === 'pool' ? '池' : '卷'}${l.size}` }));

  return (
    <LabFrame
      title="感受野与池化 · 3D 望远镜"
      hint="拖动旋转这座卷积“千层饼”，点任意一层上的方格：橙色亮起的是它，彩色亮起的是它在前面各层里能“看到”的区域。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box rf-box" style={{ height: 460, background: 'radial-gradient(ellipse 70% 60% at 50% 40%, #142033, #080c13 75%)' }}>
            <ThreeStage
              build={build}
              deps={[convCount, kernel, stride, usePool, targetLayer, r, c]}
              cameraPos={[0.3, 2.4, 11.2]}
              target={[0, -0.08, 0]}
              fov={40}
              orbit
              autoRotate={false}
              minDistance={6}
              maxDistance={18}
              ariaLabel="三维卷积神经网络层级视图，可点击方格查看感受野"
            />
            <div className="rf-hud">
              <span>
                <MousePointerClick size={12} /> 点击方格 · 从左到右：输入 → 卷积 → 池化，特征图逐层变小
              </span>
              <span>拖动旋转 · 滚轮缩放</span>
            </div>
          </div>
          <div className="rf-strip" aria-label="网络各层一览">
            {layers.map((l, i) => (
              <button
                type="button"
                key={i}
                className={`rf-strip-item ${i === targetLayer ? 'is-active' : ''} ${i === 0 ? 'is-first' : ''}`}
                style={{ ['--c' as string]: l.color }}
                onClick={() => { setTour(false); setSel({ layer: i, r: 0, c: 0 }); }}
              >
                <i style={{ background: l.color }} />
                {l.label}
              </button>
            ))}
            <span className="rf-strip-hint">← 输入在左，越往右特征图越小</span>
          </div>
          <div className="rf-readout">
            <div className="rf-readout-item">
              <span>当前选中</span>
              <b>
                {layers[targetLayer].label} 的 ({r}, {c})
              </b>
            </div>
            <div className="rf-readout-item">
              <span>它在输入层看到</span>
              <b style={{ color: 'var(--lab-accent)' }}>
                第 {rfInput.r0}–{rfInput.r1} 行 × 第 {rfInput.c0}–{rfInput.c1} 列
              </b>
            </div>
            <div className="rf-readout-item">
              <span>感受野大小</span>
              <b>
                {rfH} × {rfW} 像素（总跨度 ×{jump}）
              </b>
            </div>
          </div>
          <div className="lab-note">
            <b>感受野：</b>越深的格子，能看到的输入区域越大——网络就是这样从“看一条边”逐渐变成“看一整只眼睛、一张脸”。
            <b> 池化：</b>把 2×2 缩成 1，减少计算量，也让模型对小幅平移没那么敏感。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">卷积塔结构</div>
            <LabSegmented
              label="卷积层数"
              compact
              options={[
                { value: '1', label: '1 层' },
                { value: '2', label: '2 层' },
                { value: '3', label: '3 层' },
                { value: '4', label: '4 层' },
              ]}
              value={String(convCount)}
              onChange={(v) => { setConvCount(Number(v)); setTour(false); }}
            />
            <LabSegmented
              label="卷积核大小"
              compact
              options={[
                { value: '3', label: '3×3' },
                { value: '5', label: '5×5' },
              ]}
              value={String(kernel)}
              onChange={(v) => { setKernel(Number(v)); setTour(false); }}
            />
            <LabSegmented
              label="步幅 stride"
              compact
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
              ]}
              value={String(stride)}
              onChange={(v) => { setStride(Number(v)); setTour(false); }}
            />
            <LabToggle label="每次卷积后接 2×2 池化" checked={usePool} onChange={(v) => { setUsePool(v); setTour(false); }} />
            {layers.length - 1 < convCount && (
              <div className="lab-note">当前设置下特征图缩得太小，后面的层自动省略了（总层数 {layers.length}）。</div>
            )}
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">查看哪一层的哪一格</div>
            <div className="chip-row">
              {layerNames.map((o) => (
                <button
                  type="button"
                  key={o.value}
                  className={`lab-chip ${targetLayer === Number(o.value) ? 'is-active' : ''}`}
                  onClick={() => { setTour(false); setSel({ layer: Number(o.value), r: 0, c: 0 }); }}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <LabSlider label="选中行 r" value={r} min={0} max={targetSpec.size - 1} step={1} onChange={(v) => { setTour(false); setSel({ layer: targetLayer, r: v, c }); }} format={(v) => `${v}`} />
            <LabSlider label="选中列 c" value={c} min={0} max={targetSpec.size - 1} step={1} onChange={(v) => { setTour(false); setSel({ layer: targetLayer, r, c: v }); }} format={(v) => `${v}`} />
            <LabBtn active={tour} onClick={() => setTour((t) => !t)}>
              {tour ? <Pause size={13} /> : <Play size={13} />}
              {tour ? '暂停自动巡检' : '自动巡检每一格'}
            </LabBtn>
            <div className="stat-grid cols-3">
              <StatTile label="输入尺寸" value={`${N0}×${N0}`} />
              <StatTile label="当前层" value={`${targetSpec.size}×${targetSpec.size}`} />
              <StatTile label="感受野" value={`${rfH}×${rfW}`} accent />
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">池化到底怎么算</div>
            <PoolWidget />
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
