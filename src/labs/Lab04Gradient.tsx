import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, StatTile } from '../components/lab-kit';
import { ThreeStage, type ThreeBuildApi, type ThreeHandle } from '../components/ThreeStage';
import { clamp } from '../lib/math';

type LandKey = 'bowl' | 'valley' | 'rugged';

const LANDS: Record<
  LandKey,
  {
    label: string;
    note: string;
    f: (x: number, y: number) => number;
    grad: (x: number, y: number) => [number, number];
    H: number;
    start: [number, number];
  }
> = {
  bowl: {
    label: '圆碗山谷',
    note: '最乖的地形：只有一个谷底，越靠近底部坡越缓。两侧坡壁很陡，学习率稍大就会一步跨过谷底、反弹得越来越高。',
    f: (x, y) => 4.1 * (x * x + y * y),
    grad: (x, y) => [8.2 * x, 8.2 * y],
    H: 0.032,
    start: [-2.5, 2.1],
  },
  valley: {
    label: '狭长峡谷',
    note: '两侧是陡壁、谷底却几乎是平的：普通梯度下降会在中间“挪不动”，试试加上动量。',
    f: (x, y) => 0.1 * x * x + 0.9 * y * y,
    grad: (x, y) => [0.2 * x, 1.8 * y],
    H: 0.3,
    start: [-2.8, 1.6],
  },
  rugged: {
    label: '崎岖山地',
    note: '坑坑洼洼的非凸地形：终点取决于你从哪里出发、每步迈多大。',
    f: (x, y) => 0.1 * (x * x + y * y) + 0.38 * Math.sin(1.6 * x) * Math.cos(1.5 * y),
    grad: (x, y) => [
      0.2 * x + 0.608 * Math.cos(1.6 * x) * Math.cos(1.5 * y),
      0.2 * y - 0.57 * Math.sin(1.6 * x) * Math.sin(1.5 * y),
    ],
    H: 0.6,
    start: [-2.4, 2.2],
  },
};

const DOMAIN = 3.4;
const MAX_STEPS = 170;

type Pt = { x: number; y: number; vx: number; vy: number; loss: number };

function makePoint(x: number, y: number, land: LandKey): Pt {
  return { x, y, vx: 0, vy: 0, loss: LANDS[land].f(x, y) };
}

const STOPS: [number, THREE.Color][] = [
  [0, new THREE.Color('#14254d')],
  [0.34, new THREE.Color('#155a7c')],
  [0.62, new THREE.Color('#2b9394')],
  [0.82, new THREE.Color('#e07a3f')],
  [1, new THREE.Color('#ffd28f')],
];

function heightColor(t: number) {
  let a = STOPS[0];
  let b = STOPS[STOPS.length - 1];
  for (let i = 0; i < STOPS.length - 1; i++) {
    if (t >= STOPS[i][0] && t <= STOPS[i + 1][0]) {
      a = STOPS[i];
      b = STOPS[i + 1];
      break;
    }
  }
  const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return new THREE.Color().copy(a[1]).lerp(b[1], f).convertSRGBToLinear();
}

type Viz = {
  ball: THREE.Group;
  line: THREE.Line;
  dots: THREE.Points;
  attr: THREE.BufferAttribute;
  arrow: THREE.ArrowHelper;
  capacity: number;
};

export default function Lab04Gradient() {
  const [land, setLand] = useState<LandKey>('bowl');
  const [lr, setLr] = useState(0.08);
  const [momentum, setMomentum] = useState(0);
  const [startX, setStartX] = useState(LANDS.bowl.start[0]);
  const [startY, setStartY] = useState(LANDS.bowl.start[1]);
  const [path, setPath] = useState<Pt[]>([makePoint(LANDS.bowl.start[0], LANDS.bowl.start[1], 'bowl')]);
  const [running, setRunning] = useState(false);
  const vizRef = useRef<Viz | null>(null);

  const L = LANDS[land];
  const last = path[path.length - 1];
  const steps = path.length - 1;
  const gNow = L.grad(last.x, last.y);
  const gNorm = Math.hypot(gNow[0], gNow[1]);
  const escaped = Math.abs(last.x) > 4.05 || Math.abs(last.y) > 4.05;
  const converged = !escaped && gNorm < 0.02 && steps > 2;
  const finished = escaped || converged || steps >= MAX_STEPS;

  const reset = () => {
    setLand('bowl');
    setLr(0.08);
    setMomentum(0);
    setStartX(LANDS.bowl.start[0]);
    setStartY(LANDS.bowl.start[1]);
    setPath([makePoint(LANDS.bowl.start[0], LANDS.bowl.start[1], 'bowl')]);
    setRunning(false);
  };
  useLabReset(reset);

  const setStart = (x: number, y: number) => {
    setStartX(x);
    setStartY(y);
    setPath([makePoint(x, y, land)]);
    setRunning(false);
  };

  const changeLand = (key: LandKey) => {
    const s = LANDS[key].start;
    setLand(key);
    setStartX(s[0]);
    setStartY(s[1]);
    setPath([makePoint(s[0], s[1], key)]);
    setRunning(false);
  };

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setPath((prev) => {
        if (prev.length > MAX_STEPS + 1) return prev;
        const p = prev[prev.length - 1];
        const [gx, gy] = LANDS[land].grad(p.x, p.y);
        const vx = momentum * p.vx - lr * gx;
        const vy = momentum * p.vy - lr * gy;
        const nx = p.x + vx;
        const ny = p.y + vy;
        return [...prev, { x: nx, y: ny, vx, vy, loss: LANDS[land].f(nx, ny) }];
      });
    }, 70);
    return () => clearInterval(id);
  }, [running, lr, momentum, land]);

  useEffect(() => {
    if (running && finished) setRunning(false);
  }, [running, finished]);

  const stepOnce = () => {
    if (finished) return;
    setPath((prev) => {
      const p = prev[prev.length - 1];
      const [gx, gy] = LANDS[land].grad(p.x, p.y);
      const vx = momentum * p.vx - lr * gx;
      const vy = momentum * p.vy - lr * gy;
      const nx = p.x + vx;
      const ny = p.y + vy;
      return [...prev, { x: nx, y: ny, vx, vy, loss: LANDS[land].f(nx, ny) }];
    });
  };

  const start = () => {
    if (finished) {
      setPath([makePoint(startX, startY, land)]);
      setRunning(true);
    } else {
      setRunning(true);
    }
  };

  const build = ({ THREE: T, root }: ThreeBuildApi): ThreeHandle => {
    const landCfg = LANDS[land];
    const f = landCfg.f;
    const H = landCfg.H;
    const N = 66;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    let minH = Infinity;
    let maxH = -Infinity;
    const hs: number[] = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = -DOMAIN + (i / (N - 1)) * DOMAIN * 2;
        const z = -DOMAIN + (j / (N - 1)) * DOMAIN * 2;
        const h = f(x, z) * H;
        hs.push(h);
        minH = Math.min(minH, h);
        maxH = Math.max(maxH, h);
      }
    }
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const idx = j * N + i;
        const x = -DOMAIN + (i / (N - 1)) * DOMAIN * 2;
        const z = -DOMAIN + (j / (N - 1)) * DOMAIN * 2;
        positions.push(x, hs[idx], z);
        const t = (hs[idx] - minH) / Math.max(1e-5, maxH - minH);
        const c = heightColor(t);
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const a = j * N + i;
        const b = a + 1;
        const c = a + N;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const surfGeo = new T.BufferGeometry();
    surfGeo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    surfGeo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    surfGeo.setIndex(indices);
    surfGeo.computeVertexNormals();
    const surfMat = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.08,
      flatShading: true,
      side: T.DoubleSide,
    });
    root.add(new T.Mesh(surfGeo, surfMat));

    // sparse grid lines
    const linePts: number[] = [];
    const step = 4;
    const yOf = (i: number, j: number) => hs[j * N + i] + 0.012;
    const xOf = (i: number) => -DOMAIN + (i / (N - 1)) * DOMAIN * 2;
    for (let j = 0; j < N; j += step) {
      for (let i = 0; i < N - 1; i += step) {
        const i2 = Math.min(N - 1, i + step);
        linePts.push(xOf(i), yOf(i, j), xOf(j), xOf(i2), yOf(i2, j), xOf(j));
      }
    }
    for (let i = 0; i < N; i += step) {
      for (let j = 0; j < N - 1; j += step) {
        const j2 = Math.min(N - 1, j + step);
        linePts.push(xOf(i), yOf(i, j), xOf(j), xOf(i), yOf(i, j2), xOf(j2));
      }
    }
    const gridGeo = new T.BufferGeometry();
    gridGeo.setAttribute('position', new T.Float32BufferAttribute(linePts, 3));
    root.add(
      new T.LineSegments(
        gridGeo,
        new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, depthWrite: false }),
      ),
    );

    // lights
    root.add(new T.AmbientLight(0xffffff, 0.75));
    const d1 = new T.DirectionalLight(0xfff1dd, 2.4);
    d1.position.set(5, 9, 6);
    root.add(d1);
    const d2 = new T.DirectionalLight(0x5b8bff, 1.5);
    d2.position.set(-7, 4, -5);
    root.add(d2);

    // base frame grid (floor)
    const ringGeo = new T.BufferGeometry().setFromPoints([
      new T.Vector3(-DOMAIN, -0.02, -DOMAIN),
      new T.Vector3(DOMAIN, -0.02, -DOMAIN),
      new T.Vector3(DOMAIN, -0.02, DOMAIN),
      new T.Vector3(-DOMAIN, -0.02, DOMAIN),
      new T.Vector3(-DOMAIN, -0.02, -DOMAIN),
    ]);
    root.add(new T.Line(ringGeo, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 })));

    // ball
    const ball = new T.Group();
    const ballMesh = new T.Mesh(
      new T.SphereGeometry(0.16, 28, 20),
      new T.MeshStandardMaterial({
        color: 0xff6a3d,
        emissive: 0xff5b35,
        emissiveIntensity: 1.5,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );
    ball.add(ballMesh);
    const glow = new T.PointLight(0xff7a4d, 10, 4.5, 2);
    ball.add(glow);
    root.add(ball);

    // trail buffers
    const cap = MAX_STEPS + 12;
    const attr = new T.BufferAttribute(new Float32Array(cap * 3), 3);
    attr.setUsage(T.DynamicDrawUsage);
    const trailGeo = new T.BufferGeometry();
    trailGeo.setAttribute('position', attr);
    trailGeo.setDrawRange(0, 0);
    const line = new T.Line(
      trailGeo,
      new T.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 }),
    );
    root.add(line);
    const dotsGeo = new T.BufferGeometry();
    dotsGeo.setAttribute('position', attr);
    dotsGeo.setDrawRange(0, 0);
    const dots = new T.Points(
      dotsGeo,
      new T.PointsMaterial({
        color: 0xffe3a8,
        size: 0.085,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    root.add(dots);

    // gradient arrow
    const arrow = new T.ArrowHelper(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, 0), 1, 0xf6f2e8, 0.26, 0.15);
    root.add(arrow);

    vizRef.current = { ball, line, dots, attr, arrow, capacity: cap };

    return {
      tick(t: number) {
        if (vizRef.current) {
          vizRef.current.ball.scale.setScalar(1 + 0.1 * Math.sin(t * 5.5));
        }
      },
    };
  };

  // update 3D trail / ball / arrow whenever path changes
  useEffect(() => {
    const viz = vizRef.current;
    if (!viz) return;
    const cfg = LANDS[land];
    const H = cfg.H;
    const arr = viz.attr.array as Float32Array;
    const n = Math.min(path.length, viz.capacity);
    for (let i = 0; i < n; i++) {
      const p = path[i];
      const y = clamp(cfg.f(p.x, p.y) * H, -3, 9) + 0.075;
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = p.y;
    }
    viz.attr.needsUpdate = true;
    viz.line.geometry.setDrawRange(0, n);
    viz.line.geometry.computeBoundingSphere();
    viz.dots.geometry.setDrawRange(0, n);
    viz.dots.geometry.computeBoundingSphere();

    const p = path[path.length - 1];
    const base = cfg.f(p.x, p.y) * H;
    viz.ball.position.set(p.x, clamp(base, -3, 9) + 0.17, p.y);
    const [gx, gy] = cfg.grad(p.x, p.y);
    const gn = Math.hypot(gx, gy);
    if (gn > 0.04) {
      const dx = -gx / gn;
      const dz = -gy / gn;
      viz.arrow.visible = true;
      viz.arrow.position.set(p.x, clamp(base, -3, 9) + 0.2, p.y);
      viz.arrow.setDirection(new THREE.Vector3(dx * 0.72, -0.12, dz * 0.72).normalize());
      const len = clamp(0.45 + gn * 0.45, 0.4, 1.35);
      viz.arrow.setLength(len, 0.24, 0.15);
    } else {
      viz.arrow.visible = false;
    }
  }, [path, land]);

  const status = escaped
    ? '飞出地图！每一步都迈过了谷底，反而越弹越高——学习率太大了。'
    : converged
      ? `到达谷底附近：损失降到 ${last.loss.toFixed(4)}，梯度几乎为 0，可以收工了。`
      : steps >= MAX_STEPS
        ? `走了 ${MAX_STEPS} 步还在半路：尝试调大学习率，或加一点动量。`
        : running
          ? '正在沿着当前最陡的下坡方向迈步……'
          : steps === 0
            ? '选好起点和参数，按“开始下山”。地形上白色箭头是当前位置的下坡方向。'
            : '已暂停。可以继续，或者改参数后从头再跑。';

  const presets = useMemo(
    () => [
      { label: '步子太小', lr: 0.012, mom: 0 },
      { label: '刚刚好', lr: 0.08, mom: 0 },
      { label: '加动量', lr: 0.08, mom: 0.9 },
      { label: '步子太大', lr: 0.26, mom: 0 },
    ],
    [],
  );

  return (
    <LabFrame
      title="梯度下降 · 3D 山谷"
      hint="你是一颗被蒙住眼睛的小球，只能感知脚下哪边最陡。拖动旋转 3D 地形，调学习率与动量，看小球能不能走到谷底。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box gd-box" style={{ height: 490 }}>
            <ThreeStage
              build={build}
              deps={[land]}
              cameraPos={[0.4, 5.4, 7.2]}
              target={[0, 0.8, 0]}
              fov={40}
              orbit
              autoRotate={false}
              minDistance={4.5}
              maxDistance={14}
              ariaLabel="三维损失函数地形与梯度下降轨迹，可拖动旋转"
            />
            <div className="gd-hud">
              <div className="gd-hud-item">
                <span>当前损失 L</span>
                <b>{Number.isFinite(last.loss) ? last.loss.toFixed(4) : '∞'}</b>
              </div>
              <div className="gd-hud-item">
                <span>步数</span>
                <b>{steps}</b>
              </div>
              <div className="gd-hud-item">
                <span>位置 (x, y)</span>
                <b>
                  {last.x.toFixed(2)}, {last.y.toFixed(2)}
                </b>
              </div>
            </div>
            <div className="gd-legend">
              <span>
                <i style={{ background: '#ff6a3d' }} /> 小球（当前位置）
              </span>
              <span>
                <i style={{ background: '#ffd166' }} /> 走过的轨迹
              </span>
              <span>
                <i style={{ background: '#f6f2e8' }} /> 白色箭头：下坡方向 −∇L
              </span>
              <span className="gd-legend-hint">拖动旋转 · 滚轮缩放</span>
            </div>
          </div>
          <div className={`gd-status ${escaped ? 'is-bad' : converged ? 'is-good' : ''}`}>
            <span className="gd-status-dot" />
            {status}
          </div>
          <div className="lab-three">
            <div className="panel">
              <div className="panel-title">当前点 · 可把它拖回起点</div>
              <LabSlider label="起点 x₀" value={startX} min={-3} max={3} step={0.1} onChange={(v) => setStart(v, startY)} format={(v) => v.toFixed(1)} />
              <LabSlider label="起点 y₀" value={startY} min={-3} max={3} step={0.1} onChange={(v) => setStart(startX, v)} format={(v) => v.toFixed(1)} />
            </div>
            <div className="panel">
              <div className="panel-title">参数 · 决定怎么迈步</div>
              <LabSlider label="学习率 η（每步迈多大）" value={lr} min={0.005} max={0.26} step={0.005} onChange={setLr} format={(v) => v.toFixed(3)} />
              <LabSlider label="动量 μ（保留多少上一步的冲劲）" value={momentum} min={0} max={0.95} step={0.05} onChange={setMomentum} format={(v) => v.toFixed(2)} />
            </div>
            <div className="panel">
              <div className="panel-title">实时读数</div>
              <div className="stat-grid">
                <StatTile label="梯度长度 |∇L|" value={gNorm.toFixed(3)} sub="越接近 0，坡越平" />
                <StatTile label="损失 L" value={Number.isFinite(last.loss) ? last.loss.toFixed(3) : '∞'} accent />
              </div>
              <div className="btn-row" style={{ marginTop: 9 }}>
                <LabBtn variant="primary" onClick={running ? () => setRunning(false) : start}>
                  {running ? <Pause size={14} /> : finished ? <RotateCcw size={14} /> : <Play size={14} />}
                  {running ? '暂停' : finished ? '从头再跑' : '开始下山'}
                </LabBtn>
                <LabBtn onClick={stepOnce} disabled={running || finished}>
                  <StepForward size={14} /> 单步
                </LabBtn>
                <LabBtn
                  onClick={() => {
                    setPath([makePoint(startX, startY, land)]);
                    setRunning(false);
                  }}
                >
                  <RotateCcw size={14} /> 回到起点
                </LabBtn>
              </div>
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">地形 · 换一座山</div>
            <div className="chip-row">
              {(Object.keys(LANDS) as LandKey[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  className={`lab-chip ${land === key ? 'is-active' : ''}`}
                  onClick={() => changeLand(key)}
                >
                  {LANDS[key].label}
                </button>
              ))}
            </div>
            <div className="lab-note">{LANDS[land].note}</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">一键体验 · 会立即从头开跑</div>
            <div className="chip-row">
              {presets.map((p) => (
                <button
                  type="button"
                  key={p.label}
                  className={`lab-chip ${lr === p.lr && momentum === p.mom ? 'is-active' : ''}`}
                  onClick={() => {
                    setLr(p.lr);
                    setMomentum(p.mom);
                    setPath([makePoint(startX, startY, land)]);
                    setRunning(true);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="lab-note">
              <b>推荐玩法：</b>切到「狭长峡谷」，先点“步子太小”或“刚刚好”，再点“加动量”；最后切回「圆碗山谷」点“步子太大”看小球飞出去。
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">公式 · 每一步在做什么</div>
            <div className="formula-card">
              <div>
                <span>1. 求坡度（梯度）</span>
                <code>g = ∇L(θ)</code>
              </div>
              <div>
                <span>2. 带上动量更新</span>
                <code>v ← μ·v − η·g</code>
              </div>
              <div>
                <span>3. 挪一小步</span>
                <code>θ ← θ + v</code>
              </div>
            </div>
            <LabNote>
              梯度指向“上坡最快”的方向，所以我们要<b>减去</b>它。η 决定步子大小，μ=0 时就是最普通的梯度下降。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
