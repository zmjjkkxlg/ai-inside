import type * as ThreeNS from 'three';
import { ThreeStage, type ThreeBuildApi } from './ThreeStage';

const LAYERS = [
  { color: '#ff6a3d', count: 6, radius: 0.85, x: -3.7 },
  { color: '#ff9d4d', count: 9, radius: 1.38, x: -2.25 },
  { color: '#f1cf5a', count: 12, radius: 1.78, x: -0.75 },
  { color: '#9adf74', count: 12, radius: 1.78, x: 0.75 },
  { color: '#3fd7c4', count: 9, radius: 1.38, x: 2.25 },
  { color: '#5b8bff', count: 6, radius: 0.85, x: 3.7 },
];

function glowTexture(THREE: typeof ThreeNS) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSculpture({ THREE, root }: ThreeBuildApi) {
  const glow = glowTexture(THREE);

  type NodeInfo = { pos: ThreeNS.Vector3; layer: number; angle: number; mesh: ThreeNS.Mesh; phase: number };
  const nodePositions: ThreeNS.Vector3[][] = [];
  const nodes: NodeInfo[] = [];
  const nodeSphere = new THREE.SphereGeometry(0.072, 18, 16);

  LAYERS.forEach((layer, li) => {
    const phase = li * 0.62;
    const posList: ThreeNS.Vector3[] = [];
    const color = new THREE.Color(layer.color);
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.75,
      roughness: 0.32,
      metalness: 0.35,
    });
    for (let k = 0; k < layer.count; k++) {
      const angle = phase + (k / layer.count) * Math.PI * 2;
      const p = new THREE.Vector3(layer.x, Math.cos(angle) * layer.radius, Math.sin(angle) * layer.radius);
      const mesh = new THREE.Mesh(nodeSphere, mat);
      mesh.position.copy(p);
      root.add(mesh);
      posList.push(p);
      nodes.push({ pos: p, layer: li, angle, mesh, phase: li * 0.9 + k * 0.55 });
    }
    nodePositions.push(posList);

    const ringGeo = new THREE.TorusGeometry(layer.radius, 0.0055, 6, 110);
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.24 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = layer.x;
    root.add(ring);
  });

  const haloPos = new Float32Array(nodes.length * 3);
  nodes.forEach((n, i) => {
    haloPos[i * 3] = n.pos.x;
    haloPos[i * 3 + 1] = n.pos.y;
    haloPos[i * 3 + 2] = n.pos.z;
  });
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
  const haloMat = new THREE.PointsMaterial({
    size: 0.62,
    map: glow,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#ffd9b0'),
    opacity: 0.55,
    sizeAttenuation: true,
  });
  const halos = new THREE.Points(haloGeo, haloMat);
  root.add(halos);

  type Edge = { a: ThreeNS.Vector3; b: ThreeNS.Vector3; from: number; to: number; layer: number };
  const edges: Edge[] = [];
  const edgePositions: number[] = [];
  const edgeColors: number[] = [];
  const adj: number[][][] = LAYERS.slice(0, -1).map((_, li) =>
    Array.from({ length: LAYERS[li].count }, () => [] as number[]),
  );
  const colA = new THREE.Color();
  const colB = new THREE.Color();

  for (let li = 0; li < LAYERS.length - 1; li++) {
    const srcNodes = nodes.filter((n) => n.layer === li);
    const dstNodes = nodes.filter((n) => n.layer === li + 1);
    colA.set(LAYERS[li].color);
    colB.set(LAYERS[li + 1].color);
    const linksPerNode = li < 3 ? 3 : 2;
    srcNodes.forEach((sn, si) => {
      const sorted = dstNodes
        .map((dn) => {
          let d = Math.abs(dn.angle - sn.angle) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          return { dn, d };
        })
        .sort((p, q) => p.d - q.d)
        .slice(0, linksPerNode);
      sorted.forEach(({ dn }) => {
        const edgeIndex = edges.length;
        edges.push({ a: sn.pos, b: dn.pos, from: si, to: dstNodes.indexOf(dn), layer: li });
        adj[li][si].push(edgeIndex);
        edgePositions.push(sn.pos.x, sn.pos.y, sn.pos.z, dn.pos.x, dn.pos.y, dn.pos.z);
        const mid = new THREE.Color().copy(colA).lerp(colB, 0.5);
        edgeColors.push(colA.r, colA.g, colA.b, mid.r, mid.g, mid.b);
      });
    });
  }

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3));
  const edgeMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  root.add(new THREE.LineSegments(edgeGeo, edgeMat));

  const pulseCount = 18;
  type Pulse = { path: number[]; seg: number; t: number; speed: number; color: string };
  const randomPath = () => {
    const edgeList: number[] = [];
    let nodeIdx = Math.floor(Math.random() * LAYERS[0].count);
    for (let li = 0; li < LAYERS.length - 1; li++) {
      const options = adj[li][nodeIdx] || [];
      if (!options.length) break;
      const pick = options[Math.floor(Math.random() * options.length)];
      edgeList.push(pick);
      nodeIdx = edges[pick].to;
    }
    return edgeList;
  };
  const pulses: Pulse[] = Array.from({ length: pulseCount }, () => {
    const path = randomPath();
    return {
      path,
      seg: 0,
      t: Math.random(),
      speed: 0.28 + Math.random() * 0.34,
      color: LAYERS[Math.floor(Math.random() * LAYERS.length)].color,
    };
  });
  const pulseSphere = new THREE.SphereGeometry(0.036, 10, 8);
  const pulseMats = new Map<string, ThreeNS.MeshBasicMaterial>();
  const pulseMeshes = pulses.map((p) => {
    if (!pulseMats.has(p.color)) pulseMats.set(p.color, new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color) }));
    const m = new THREE.Mesh(pulseSphere, pulseMats.get(p.color)!);
    root.add(m);
    return m;
  });
  const pPos = new Float32Array(pulseCount * 3);
  const pulseGlowGeo = new THREE.BufferGeometry();
  pulseGlowGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pulseGlowMat = new THREE.PointsMaterial({
    size: 0.4,
    map: glow,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#fff3dc'),
    opacity: 0.85,
    sizeAttenuation: true,
  });
  const pulseGlow = new THREE.Points(pulseGlowGeo, pulseGlowMat);
  root.add(pulseGlow);

  const tmp = new THREE.Vector3();
  const placePulse = (p: Pulse, idx: number, dt: number) => {
    let guard = 0;
    while (guard++ < 4) {
      if (!p.path.length) {
        p.path = randomPath();
        p.seg = 0;
        p.t = 0;
      }
      p.t += dt * p.speed;
      if (p.t >= 1) {
        p.t -= 1;
        p.seg += 1;
        if (p.seg >= p.path.length) {
          p.path = randomPath();
          p.seg = 0;
          p.t *= 0.4;
          p.speed = 0.28 + Math.random() * 0.34;
          p.color = LAYERS[Math.floor(Math.random() * LAYERS.length)].color;
          pulseMeshes[idx].material = pulseMats.get(p.color)!;
        }
      } else {
        break;
      }
    }
    const edge = edges[p.path[Math.min(p.seg, p.path.length - 1)]];
    if (!edge) return;
    tmp.copy(edge.a).lerp(edge.b, p.t);
    pulseMeshes[idx].position.copy(tmp);
    pPos[idx * 3] = tmp.x;
    pPos[idx * 3 + 1] = tmp.y;
    pPos[idx * 3 + 2] = tmp.z;
  };
  pulses.forEach((p, i) => placePulse(p, i, 0));

  const dustCount = 190;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const r = 4.2 + Math.random() * 5;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    dustPos[i * 3] = Math.cos(theta) * Math.sin(phi) * r;
    dustPos[i * 3 + 1] = Math.cos(phi) * r * 0.7;
    dustPos[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * r;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 0.05,
    color: new THREE.Color('#9fb4ff'),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  root.add(dust);

  const axisGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-4.5, 0, 0), new THREE.Vector3(4.5, 0, 0)]);
  root.add(
    new THREE.Line(axisGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1 })),
  );

  for (let i = 0; i < 2; i++) {
    const g = new THREE.TorusGeometry(2.25 + i * 0.55, 0.004, 6, 140);
    const m = new THREE.MeshBasicMaterial({ color: i === 0 ? '#5b8bff' : '#ff6a3d', transparent: true, opacity: 0.13 });
    const ring = new THREE.Mesh(g, m);
    ring.rotation.x = Math.PI / 2.35 + i * 0.2;
    ring.rotation.y = 0.3 + i * 0.25;
    root.add(ring);
  }

  return {
    tick(t: number, dt: number) {
      pulses.forEach((p, i) => placePulse(p, i, dt));
      pulseGlowGeo.attributes.position.needsUpdate = true;
      nodes.forEach((n) => {
        const s = 1 + 0.16 * Math.sin(t * 2.1 + n.phase);
        n.mesh.scale.setScalar(s);
      });
      dust.rotation.y = t * 0.025;
      haloMat.opacity = 0.5 + 0.08 * Math.sin(t * 1.4);
    },
  };
}

export function NeuralSculpture() {
  return (
    <ThreeStage
      className="hero-sculpture"
      build={buildSculpture}
      deps={[]}
      cameraPos={[0.5, 1.55, 10.9]}
      target={[0, 0, 0]}
      fov={38}
      orbit
      autoRotate
      autoRotateSpeed={0.42}
      minDistance={6.5}
      maxDistance={16}
      ariaLabel="可以拖动旋转的三维神经网络雕塑，信号沿连接在六层神经元之间流动"
    />
  );
}
