import { useEffect, useRef, type DependencyList } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export interface ThreeBuildApi {
  THREE: typeof THREE;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls?: OrbitControls;
  root: THREE.Group;
}

export interface ThreeHandle {
  tick?: (t: number, dt: number) => void;
  dispose?: () => void;
}

interface ThreeStageProps {
  build: (api: ThreeBuildApi) => ThreeHandle | void;
  deps: DependencyList;
  className?: string;
  cameraPos?: [number, number, number];
  target?: [number, number, number];
  fov?: number;
  orbit?: boolean;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  minDistance?: number;
  maxDistance?: number;
  ariaLabel?: string;
}

function disposeMaterial(mat: THREE.Material) {
  const m = mat as THREE.Material & Record<string, unknown>;
  for (const key of Object.keys(m)) {
    const val = m[key];
    if (val && (val as THREE.Texture).isTexture) (val as THREE.Texture).dispose();
  }
  mat.dispose();
}

export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) mat.forEach(disposeMaterial);
    else if (mat) disposeMaterial(mat);
  });
}

export function makeTextSprite(
  text: string,
  opts: {
    color?: string;
    bg?: string;
    border?: string;
    fontSize?: number;
    worldHeight?: number;
    padX?: number;
    padY?: number;
    weight?: number;
    mono?: boolean;
  } = {},
) {
  const {
    color = '#f2efe6',
    bg = 'rgba(10,14,22,0.72)',
    border = 'rgba(242,239,230,0.18)',
    fontSize = 40,
    worldHeight = 0.34,
    padX = 18,
    padY = 10,
    weight = 600,
    mono = false,
  } = opts;
  const scale = 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `${weight} ${fontSize}px ${
    mono ? '"JetBrains Mono Variable", monospace' : '"Noto Sans SC Variable", "PingFang SC", sans-serif'
  }`;
  ctx.font = font;
  const textW = Math.ceil(ctx.measureText(text).width);
  const w = textW + padX * 2;
  const h = fontSize + padY * 2;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.font = font;
  c.textBaseline = 'middle';
  if (bg !== 'transparent') {
    c.fillStyle = bg;
    const r = h / 2;
    c.beginPath();
    c.moveTo(r, 0);
    c.arcTo(w, 0, w, h, r);
    c.arcTo(w, h, 0, h, r);
    c.arcTo(0, h, 0, 0, r);
    c.arcTo(0, 0, w, 0, r);
    c.closePath();
    c.fill();
    if (border !== 'transparent') {
      c.strokeStyle = border;
      c.lineWidth = 1.5;
      c.stroke();
    }
  }
  c.fillStyle = color;
  c.textAlign = 'center';
  c.fillText(text, w / 2, h / 2 + 1.5);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  const aspect = w / h;
  const scaleWorld = worldHeight * 10;
  sprite.scale.set(scaleWorld * aspect, scaleWorld, 1);
  sprite.renderOrder = 30;
  return sprite;
}

export function ThreeStage({
  build,
  deps,
  className = '',
  cameraPos = [0, 2.4, 7],
  target = [0, 0, 0],
  fov = 42,
  orbit = true,
  autoRotate = false,
  autoRotateSpeed = 0.6,
  minDistance = 2.5,
  maxDistance = 24,
  ariaLabel = '三维交互演示',
}: ThreeStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls | null;
    builds: { root: THREE.Group; handle?: ThreeHandle }[];
    handle?: ThreeHandle | null;
  } | null>(null);
  const buildRef = useRef(build);
  buildRef.current = build;
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const autoRotateSpeedRef = useRef(autoRotateSpeed);
  autoRotateSpeedRef.current = autoRotateSpeed;
  const failedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      if (failedRef.current) failedRef.current.style.display = 'flex';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);
    if (failedRef.current) failedRef.current.style.display = 'none';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
    camera.position.set(...cameraPos);

    let controls: OrbitControls | null = null;
    if (orbit) {
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enablePan = false;
      controls.enableDamping = true;
      controls.dampingFactor = 0.085;
      controls.rotateSpeed = 0.7;
      controls.zoomSpeed = 0.8;
      controls.minDistance = minDistance;
      controls.maxDistance = maxDistance;
      controls.target.set(...target);
      controls.autoRotate = autoRotateRef.current;
      controls.autoRotateSpeed = autoRotateSpeedRef.current;
      controls.update();
    }

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w < 2 || h < 2) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const state = {
      renderer,
      scene,
      camera,
      controls,
      builds: [] as { root: THREE.Group; handle?: ThreeHandle }[],
      handle: null as ThreeHandle | null,
    };
    stateRef.current = state;

    let raf = 0;
    let lastT = performance.now();
    const startT = lastT;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(Math.max(0, (now - lastT) / 1000), 0.05);
      lastT = now;
      const t = (now - startT) / 1000;
      if (controls) {
        controls.autoRotate = autoRotateRef.current;
        controls.autoRotateSpeed = autoRotateSpeedRef.current;
      }
      state.handle?.tick?.(t, dt);
      controls?.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      state.builds.forEach(({ root, handle }) => {
        scene.remove(root);
        handle?.dispose?.();
        disposeObject(root);
      });
      controls?.dispose();
      stateRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    // clear previous builds
    for (const { root, handle } of st.builds) {
      st.scene.remove(root);
      handle?.dispose?.();
      disposeObject(root);
    }
    st.builds = [];
    const root = new THREE.Group();
    st.scene.add(root);
    const handle = buildRef.current({
      THREE,
      scene: st.scene,
      camera: st.camera,
      renderer: st.renderer,
      controls: st.controls ?? undefined,
      root,
    });
    st.builds.push({ root, handle: handle || undefined });
    st.handle = handle || null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return (
    <div className={`three-stage ${className}`} ref={hostRef} role="img" aria-label={ariaLabel}>
      <div className="three-fallback" ref={failedRef}>
        当前浏览器无法启用 WebGL 3D 渲染，请更换浏览器或开启硬件加速。
      </div>
    </div>
  );
}
