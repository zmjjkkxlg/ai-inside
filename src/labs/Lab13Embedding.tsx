import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabNote, LabToggle } from '../components/lab-kit';
import { makeTextSprite, ThreeStage, type ThreeBuildApi, type ThreeHandle } from '../components/ThreeStage';

type Word = { id: string; w: string; v: [number, number, number]; cluster: ClusterKey };
type ClusterKey = 'people' | 'country' | 'animal' | 'food';

const CLUSTER: Record<ClusterKey, { label: string; color: string }> = {
  people: { label: '人物', color: '#ff7a4d' },
  country: { label: '国家与首都', color: '#7ea4ff' },
  animal: { label: '动物', color: '#3fd7c4' },
  food: { label: '食物', color: '#f1cf5a' },
};

const WORDS: Word[] = [
  { id: 'man', w: '男人', v: [-1.5, 0.4, 0.5], cluster: 'people' },
  { id: 'woman', w: '女人', v: [0.5, 0.4, 0.5], cluster: 'people' },
  { id: 'king', w: '国王', v: [-1.5, 1.6, 0.5], cluster: 'people' },
  { id: 'queen', w: '女王', v: [0.5, 1.6, 0.5], cluster: 'people' },
  { id: 'prince', w: '王子', v: [-1.5, 1.0, 0.95], cluster: 'people' },
  { id: 'princess', w: '公主', v: [0.5, 1.0, 0.95], cluster: 'people' },
  { id: 'france', w: '法国', v: [2.2, -0.9, 1.5], cluster: 'country' },
  { id: 'paris', w: '巴黎', v: [2.2, -0.15, 1.5], cluster: 'country' },
  { id: 'japan', w: '日本', v: [3.0, -0.9, 0.8], cluster: 'country' },
  { id: 'tokyo', w: '东京', v: [3.0, -0.15, 0.8], cluster: 'country' },
  { id: 'china', w: '中国', v: [2.4, -0.9, 0.2], cluster: 'country' },
  { id: 'beijing', w: '北京', v: [2.4, -0.15, 0.2], cluster: 'country' },
  { id: 'uk', w: '英国', v: [1.9, -0.9, 0.95], cluster: 'country' },
  { id: 'london', w: '伦敦', v: [1.9, -0.15, 0.95], cluster: 'country' },
  { id: 'cat', w: '猫', v: [-2.6, -0.8, 1.8], cluster: 'animal' },
  { id: 'dog', w: '狗', v: [-2.2, -1.2, 1.2], cluster: 'animal' },
  { id: 'tiger', w: '老虎', v: [-3.2, -0.4, 1.4], cluster: 'animal' },
  { id: 'lion', w: '狮子', v: [-3.0, -0.1, 2.0], cluster: 'animal' },
  { id: 'rabbit', w: '兔子', v: [-2.0, -1.0, 2.25], cluster: 'animal' },
  { id: 'fish', w: '鱼', v: [-2.8, -1.8, 0.6], cluster: 'animal' },
  { id: 'bird', w: '鸟', v: [-1.6, -1.5, 1.6], cluster: 'animal' },
  { id: 'apple', w: '苹果', v: [0.9, -2.0, 0.9], cluster: 'food' },
  { id: 'banana', w: '香蕉', v: [1.4, -2.2, 0.4], cluster: 'food' },
  { id: 'bread', w: '面包', v: [1.9, -1.7, 0.0], cluster: 'food' },
  { id: 'coffee', w: '咖啡', v: [2.3, -1.3, -0.4], cluster: 'food' },
  { id: 'cake', w: '蛋糕', v: [1.25, -1.55, 1.3], cluster: 'food' },
];

const PRESETS: { label: string; a: string; b: string; c: string }[] = [
  { label: '国王 − 男人 + 女人', a: 'king', b: 'man', c: 'woman' },
  { label: '王子 − 男人 + 女人', a: 'prince', b: 'man', c: 'woman' },
  { label: '巴黎 − 法国 + 日本', a: 'paris', b: 'france', c: 'japan' },
  { label: '东京 − 日本 + 中国', a: 'tokyo', b: 'japan', c: 'china' },
  { label: '巴黎 − 法国 + 英国', a: 'paris', b: 'france', c: 'uk' },
];

const ROLE_COLORS = { a: '#ff8a5c', b: '#7ea4ff', c: '#f1cf5a', res: '#c4f26b' };
const byId = (id: string) => WORDS.find((w) => w.id === id)!;
const vecAdd = (a: number[], b: number[], s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => Math.hypot(a[0], a[1], a[2]);
const cosSim = (a: number[], b: number[]) => dot(a, b) / (norm(a) * norm(b) + 1e-9);

function glowTex(THREE: typeof import('three')) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function Lab13Embedding() {
  const [aId, setAId] = useState('king');
  const [bId, setBId] = useState('man');
  const [cId, setCId] = useState('woman');
  const [showClusters, setShowClusters] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);

  const A = byId(aId);
  const B = byId(bId);
  const C = byId(cId);
  const R = vecAdd(vecAdd(A.v, B.v, -1), C.v, 1);

  const matches = useMemo(() => {
    return WORDS.filter((w) => ![aId, bId, cId].includes(w.id))
      .map((w) => ({ word: w, sim: cosSim(R, w.v) }))
      .sort((x, y) => y.sim - x.sim);
  }, [aId, bId, cId, R[0], R[1], R[2]]);

  const topId = matches[0]?.word.id;
  const activePreset = PRESETS.findIndex((p) => p.a === aId && p.b === bId && p.c === cId);

  const reset = () => {
    setAId('king');
    setBId('man');
    setCId('woman');
    setShowClusters(true);
    setAutoRotate(true);
  };
  useLabReset(reset);

  const build = ({ THREE: T, root }: ThreeBuildApi): ThreeHandle => {
    const glow = glowTex(T);
    const activeRole: Record<string, { role: 'a' | 'b' | 'c' | 'res'; color: string }> = {};
    activeRole[A.id] = { role: 'a', color: ROLE_COLORS.a };
    activeRole[B.id] = { role: 'b', color: ROLE_COLORS.b };
    activeRole[C.id] = { role: 'c', color: ROLE_COLORS.c };
    if (topId) activeRole[topId] = { role: 'res', color: ROLE_COLORS.res };
    if (activeRole[A.id] && topId === A.id) activeRole[A.id] = { role: 'a', color: ROLE_COLORS.a };

    // lights
    root.add(new T.AmbientLight(0xffffff, 0.85));
    const dl = new T.DirectionalLight(0xffffff, 2.1);
    dl.position.set(4, 7, 8);
    root.add(dl);
    const p1 = new T.PointLight(0xff7a4d, 35, 22, 2);
    p1.position.set(-4, 2, 6);
    root.add(p1);
    const p2 = new T.PointLight(0x5b8bff, 35, 22, 2);
    p2.position.set(4, -2, 5);
    root.add(p2);

    // cluster constellation lines
    if (showClusters) {
      const pos: number[] = [];
      const cols: number[] = [];
      (Object.keys(CLUSTER) as ClusterKey[]).forEach((ck) => {
        const list = WORDS.filter((w) => w.cluster === ck);
        const cen = [0, 0, 0];
        list.forEach((w) => {
          cen[0] += w.v[0] / list.length;
          cen[1] += w.v[1] / list.length;
          cen[2] += w.v[2] / list.length;
        });
        const c = new T.Color(CLUSTER[ck].color);
        list.forEach((w) => {
          pos.push(cen[0], cen[1], cen[2], w.v[0], w.v[1], w.v[2]);
          cols.push(c.r * 0.7, c.g * 0.7, c.b * 0.7, c.r, c.g, c.b);
        });
      });
      const lg = new T.BufferGeometry();
      lg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      lg.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
      root.add(
        new T.LineSegments(
          lg,
          new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false }),
        ),
      );
    }

    // points + glows
    const glowPos = new Float32Array(WORDS.length * 3);
    const glowCol = new Float32Array(WORDS.length * 3);
    const sphereGeo = new T.SphereGeometry(1, 20, 16);
    WORDS.forEach((w, i) => {
      const act = activeRole[w.id];
      const baseColor = act ? act.color : CLUSTER[w.cluster].color;
      const r = act ? 0.105 : 0.07;
      const mat = new T.MeshStandardMaterial({
        color: new T.Color(baseColor),
        emissive: new T.Color(baseColor),
        emissiveIntensity: act ? 2.0 : 1.25,
        roughness: 0.35,
        metalness: 0.3,
      });
      const mesh = new T.Mesh(sphereGeo, mat);
      mesh.position.set(w.v[0], w.v[1], w.v[2]);
      mesh.scale.setScalar(r);
      root.add(mesh);

      glowPos[i * 3] = w.v[0];
      glowPos[i * 3 + 1] = w.v[1];
      glowPos[i * 3 + 2] = w.v[2];
      const c = new T.Color(baseColor);
      const k = act ? 1 : 0.7;
      glowCol[i * 3] = c.r * k;
      glowCol[i * 3 + 1] = c.g * k;
      glowCol[i * 3 + 2] = c.b * k;

      // label
      const sprite = makeTextSprite(w.w, {
        color: act ? '#ffffff' : '#dfe3ea',
        bg: act ? 'rgba(12,16,26,0.92)' : 'rgba(9,13,21,0.7)',
        border: act ? act.color : 'rgba(243,240,230,0.16)',
        worldHeight: act ? 0.068 : 0.054,
        fontSize: 38,
        padX: 15,
        padY: 9,
        weight: act ? 700 : 500,
      });
      sprite.position.set(w.v[0], w.v[1] + (act ? 0.3 : 0.23), w.v[2]);
      root.add(sprite);
    });

    const gg = new T.BufferGeometry();
    gg.setAttribute('position', new T.BufferAttribute(glowPos, 3));
    gg.setAttribute('color', new T.BufferAttribute(glowCol, 3));
    const glowMat = new T.PointsMaterial({
      size: 0.75,
      map: glow,
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: T.AdditiveBlending,
      sizeAttenuation: true,
    });
    root.add(new T.Points(gg, glowMat));

    // analogy arrows
    const pa = new T.Vector3(...A.v);
    const pb = new T.Vector3(...B.v);
    const pc = new T.Vector3(...C.v);
    const pr = new T.Vector3(R[0], R[1], R[2]);

    const ab = new T.Vector3().subVectors(pa, pb);
    if (ab.length() > 0.05) {
      root.add(new T.ArrowHelper(ab.clone().normalize(), pb, ab.length(), new T.Color('#7ea4ff'), 0.22, 0.13));
    }
    const cr = new T.Vector3().subVectors(pr, pc);
    if (cr.length() > 0.05) {
      root.add(new T.ArrowHelper(cr.clone().normalize(), pc, cr.length(), new T.Color('#ffb347'), 0.22, 0.13));
    }
    // parallelogram guide lines A→R and B→C
    const guide = new T.BufferGeometry().setFromPoints([pa, pr, pb, pc]);
    root.add(
      new T.LineSegments(guide, new T.LineBasicMaterial({ color: 0xf3f0e6, transparent: true, opacity: 0.24 })),
    );

    // result marker
    const marker = new T.Mesh(
      new T.OctahedronGeometry(0.17, 0),
      new T.MeshBasicMaterial({ color: new T.Color(ROLE_COLORS.res), wireframe: true, transparent: true, opacity: 0.95 }),
    );
    marker.position.copy(pr);
    root.add(marker);

    const ring = new T.Mesh(
      new T.SphereGeometry(0.17, 18, 12),
      new T.MeshBasicMaterial({ color: new T.Color(ROLE_COLORS.res), transparent: true, opacity: 0.22, wireframe: false }),
    );
    ring.position.copy(pr);
    root.add(ring);

    return {
      tick(t: number) {
        marker.rotation.y = t * 1.3;
        marker.rotation.x = t * 0.7;
        const s = 1 + 0.14 * Math.sin(t * 3.2);
        marker.scale.setScalar(s);
        ring.scale.setScalar(1 + 0.3 * ((t * 0.9) % 1));
        (ring.material as import('three').MeshBasicMaterial).opacity = 0.28 * (1 - ((t * 0.9) % 1));
      },
    };
  };

  return (
    <LabFrame
      title="词向量星系"
      hint="拖动旋转这片三维“语义星空”。选三个词做 A − B + C：箭头把“A 与 B 的差别”原样搬到 C 身上，看看落点离谁最近。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box emb-box" style={{ height: 505 }}>
            <ThreeStage
              build={build}
              deps={[aId, bId, cId, showClusters]}
              cameraPos={[0.4, 1.5, 10.4]}
              target={[0, -0.35, 0.9]}
              fov={40}
              orbit
              autoRotate={autoRotate}
              autoRotateSpeed={0.5}
              minDistance={6}
              maxDistance={17}
              ariaLabel="三维词向量星系，展示词语之间的向量类比关系"
            />
            <div className="emb-hud">
              <span className="stage-chip">
                <Sparkles size={11} /> {WORDS.length} 个词 · 4 个词族
              </span>
              <span className="stage-chip stage-chip-soft">拖动旋转 · 滚轮缩放</span>
            </div>
            <div className="emb-legend">
              {(Object.keys(CLUSTER) as ClusterKey[]).map((k) => (
                <span key={k}>
                  <i style={{ background: CLUSTER[k].color }} />
                  {CLUSTER[k].label}
                </span>
              ))}
              <span className="emb-role"><i style={{ background: ROLE_COLORS.a }} />A</span>
              <span className="emb-role"><i style={{ background: ROLE_COLORS.b }} />B（被减）</span>
              <span className="emb-role"><i style={{ background: ROLE_COLORS.c }} />C</span>
              <span className="emb-role"><i style={{ background: ROLE_COLORS.res }} />落点 / 最近词</span>
            </div>
          </div>
          <div className="lab-note">
            <b>坐标系只是教学示意：</b>为了让类比关系一眼可见，这些三维坐标是手工设计的。真实的词嵌入由模型从海量文本里自己学出来，通常有几千个维度，人眼无法直接看见——但“意思相近的词靠得近、向量差能迁移关系”这两点是真实存在的。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">经典类比 · 点一下换题</div>
            <div className="chip-row">
              {PRESETS.map((p, i) => (
                <button
                  type="button"
                  key={p.label}
                  className={`lab-chip ${activePreset === i ? 'is-active' : ''}`}
                  onClick={() => {
                    setAId(p.a);
                    setBId(p.b);
                    setCId(p.c);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">自己搭一个类比 · A − B + C</div>
            <div className="emb-builder">
              <label>
                <span style={{ color: ROLE_COLORS.a }}>A · 起点</span>
                <select className="lab-select" value={aId} onChange={(e) => setAId(e.target.value)}>
                  {WORDS.map((w) => (
                    <option key={w.id} value={w.id}>{w.w}</option>
                  ))}
                </select>
              </label>
              <label>
                <span style={{ color: ROLE_COLORS.b }}>− B · 减掉</span>
                <select className="lab-select" value={bId} onChange={(e) => setBId(e.target.value)}>
                  {WORDS.map((w) => (
                    <option key={w.id} value={w.id}>{w.w}</option>
                  ))}
                </select>
              </label>
              <label>
                <span style={{ color: ROLE_COLORS.c }}>+ C · 搬过去</span>
                <select className="lab-select" value={cId} onChange={(e) => setCId(e.target.value)}>
                  {WORDS.map((w) => (
                    <option key={w.id} value={w.id}>{w.w}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="emb-equation">
              <b style={{ color: ROLE_COLORS.a }}>{A.w}</b>
              <span>−</span>
              <b style={{ color: ROLE_COLORS.b }}>{B.w}</b>
              <span>+</span>
              <b style={{ color: ROLE_COLORS.c }}>{C.w}</b>
              <span>=</span>
              <code>({R[0].toFixed(2)}, {R[1].toFixed(2)}, {R[2].toFixed(2)})</code>
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">落点附近的词 · 余弦相似度</div>
            <div className="emb-matches">
              {matches.slice(0, 4).map((m, i) => (
                <div key={m.word.id} className={`emb-match ${i === 0 ? 'is-top' : ''}`}>
                  <span className="em-rank">{i + 1}</span>
                  <span className="em-word">
                    {m.word.w}
                    <em>{CLUSTER[m.word.cluster].label}</em>
                  </span>
                  <span className="em-bar">
                    <i style={{ width: `${Math.max(2, Math.max(0, m.sim) * 100)}%` }} />
                  </span>
                  <b>{m.sim.toFixed(3)}</b>
                </div>
              ))}
            </div>
            <LabNote>
              <b>为什么是它？</b>从 B 指向 A 的箭头代表“同一个关系”，把它平移到 C 上，箭头尖端就是结果。余弦相似度越接近 1，方向越一致。
            </LabNote>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">视角与连线</div>
            <LabToggle label="自动旋转星系" checked={autoRotate} onChange={setAutoRotate} />
            <LabToggle label="显示同词族的连线" checked={showClusters} onChange={setShowClusters} />
            <div className="lab-note">
              试试组合两个不同词族的词（比如「国王 − 男人 + 猫」）：落点可能谁也不挨着——有些关系能类比，有些不能，真实的词向量也一样。
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
