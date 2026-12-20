import { useEffect, useRef, useState } from 'react';
import { Pause, Play, FastForward, Trash2, Shuffle, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, withAlpha } from '../lib/math';

const N = 6;
type EditTool = 'none' | 'wall' | 'trap' | 'erase';

const MAP_PRESETS: { key: string; label: string; rows: string[]; note: string }[] = [
  {
    key: 'classic',
    label: '经典寻路',
    rows: ['....G.', '.##.#.', '....#.', '.T..#.', '.##...', 'S.....'],
    note: '有墙有陷阱：学习之前，智能体只会到处乱撞；学会之后，箭头会自己画出一条绕开陷阱的路。',
  },
  {
    key: 'cliff',
    label: '悬崖行走',
    rows: ['......', '......', '..T...', '......', '......', 'STTTTG'],
    note: '终点就在右边，但中间一排是陷阱。每步只扣 0.04、掉坑扣 1：只有绕远路才是长期最优。',
  },
  {
    key: 'maze',
    label: '小迷宫',
    rows: ['S.#...', '.#.#.#', '...#..', '##.#.#', '...#.T', '.....G'],
    note: '墙变多了，探索更难。把 ε 衰减关掉，观察“永远保留一点随机探索”对找到更优路径的帮助。',
  },
];

function parseRows(rows: string[]) {
  return rows.join('').split('');
}

function randomMap(seed: number) {
  const rng = mulberry32(seed * 3571 + 11);
  for (let attempt = 0; attempt < 80; attempt++) {
    const cells = new Array<string>(N * N).fill('.');
    const start = N * (N - 1) + 0; // row 5 col 0
    const goal = 0 * N + (N - 1); // row 0 col 5
    cells[start] = 'S';
    cells[goal] = 'G';
    for (let i = 0; i < N * N; i++) {
      if (i === start || i === goal) continue;
      const r = rng();
      if (r < 0.2) cells[i] = '#';
      else if (r < 0.27) cells[i] = 'T';
    }
    // BFS reachability
    const seen = new Set<number>([start]);
    const queue = [start];
    while (queue.length) {
      const s = queue.shift()!;
      const r = Math.floor(s / N);
      const c = s % N;
      [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ].forEach(([nr, nc]) => {
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) return;
        const ni = nr * N + nc;
        if (seen.has(ni)) return;
        if (cells[ni] === '#' || cells[ni] === 'T') return;
        seen.add(ni);
        queue.push(ni);
      });
    }
    if (seen.has(goal)) return cells;
  }
  return parseRows(MAP_PRESETS[0].rows);
}

const ACTIONS: [number, number][] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

type Episode = { episode: number; steps: number; reward: number; trail: number[] };
type Hist = { rewards: number[]; steps: number[]; success: number[] };

export default function Lab24QLearning() {
  const [mapKey, setMapKey] = useState('classic');
  const [cells, setCells] = useState<string[]>(() => parseRows(MAP_PRESETS[0].rows));
  const [alpha, setAlpha] = useState(0.18);
  const [gamma, setGamma] = useState(0.95);
  const [epsStart, setEpsStart] = useState(0.35);
  const [decay, setDecay] = useState(true);
  const [stepReward, setStepReward] = useState(-0.04);
  const [goalReward, setGoalReward] = useState(1);
  const [trapReward, setTrapReward] = useState(-1);
  const [speed, setSpeed] = useState(2);
  const [running, setRunning] = useState(false);
  const [tool, setTool] = useState<EditTool>('none');
  const [version, setVersion] = useState(0);

  const qRef = useRef<Float64Array>(new Float64Array(N * N * 4));
  const agentRef = useRef(30);
  const epRef = useRef<Episode>({ episode: 0, steps: 0, reward: 0, trail: [30] });
  const lastTrailRef = useRef<number[]>([]);
  const histRef = useRef<Hist>({ rewards: [], steps: [], success: [] });
  const startRef = useRef(30);
  const goalRef = useRef(4);
  const cellsRef = useRef<string[]>(cells);
  const paramRef = useRef({ alpha, gamma, epsStart, decay, stepReward, goalReward, trapReward, speed });
  paramRef.current = { alpha, gamma, epsStart, decay, stepReward, goalReward, trapReward, speed };
  cellsRef.current = cells;
  startRef.current = Math.max(0, cells.indexOf('S'));
  goalRef.current = Math.max(0, cells.indexOf('G'));

  const resetLearning = () => {
    qRef.current = new Float64Array(N * N * 4);
    agentRef.current = startRef.current;
    epRef.current = { episode: 0, steps: 0, reward: 0, trail: [startRef.current] };
    lastTrailRef.current = [];
    histRef.current = { rewards: [], steps: [], success: [] };
    setRunning(false);
    setVersion((v) => v + 1);
  };

  // reset learning when map or hyperparams change
  useEffect(() => {
    resetLearning();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, alpha, gamma, epsStart, decay, stepReward, goalReward, trapReward]);

  const epsilonNow = () => {
    const { epsStart: e0, decay: dc } = paramRef.current;
    const ep = epRef.current.episode;
    return dc ? Math.max(0.05, e0 * Math.pow(0.988, ep)) : e0;
  };

  const envStep = () => {
    const cellsNow = cellsRef.current;
    const q = qRef.current;
    const ep = epRef.current;
    const p = paramRef.current;
    const s = agentRef.current;
    const eps = p.decay ? Math.max(0.05, p.epsStart * Math.pow(0.988, ep.episode)) : p.epsStart;

    let a: number;
    if (Math.random() < eps) {
      a = Math.floor(Math.random() * 4);
    } else {
      let best = 0;
      let bestV = -Infinity;
      let allZero = true;
      for (let k = 0; k < 4; k++) {
        const v = q[s * 4 + k];
        if (Math.abs(v) > 1e-9) allZero = false;
        if (v > bestV) {
          bestV = v;
          best = k;
        }
      }
      a = allZero ? Math.floor(Math.random() * 4) : best;
    }

    const r0 = Math.floor(s / N);
    const c0 = s % N;
    const nr = r0 + ACTIONS[a][0];
    const nc = c0 + ACTIONS[a][1];
    let next = s;
    let reward = p.stepReward;
    let done = false;
    let success = false;
    if (nr < 0 || nr >= N || nc < 0 || nc >= N || cellsNow[nr * N + nc] === '#') {
      reward = p.stepReward - 0.02; // 撞墙：留在原地并多扣一点
    } else {
      next = nr * N + nc;
      if (cellsNow[next] === 'T') {
        reward = p.trapReward;
        done = true;
      } else if (cellsNow[next] === 'G') {
        reward = p.goalReward;
        done = true;
        success = true;
      }
    }
    const maxNext = done ? 0 : Math.max(q[next * 4], q[next * 4 + 1], q[next * 4 + 2], q[next * 4 + 3]);
    q[s * 4 + a] += p.alpha * (reward + p.gamma * maxNext - q[s * 4 + a]);

    ep.steps += 1;
    ep.reward += reward;
    if (next !== s) ep.trail.push(next);
    agentRef.current = next;

    const maxSteps = 100;
    if (done || ep.steps >= maxSteps) {
      histRef.current.rewards.push(ep.reward);
      histRef.current.steps.push(ep.steps);
      histRef.current.success.push(success ? 1 : 0);
      lastTrailRef.current = ep.trail;
      const newEp: Episode = { episode: ep.episode + 1, steps: 0, reward: 0, trail: [startRef.current] };
      epRef.current = newEp;
      agentRef.current = startRef.current;
    }
  };

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const n = paramRef.current.speed;
      for (let i = 0; i < n; i++) envStep();
      if (epRef.current.episode >= 4000) {
        setRunning(false);
        return;
      }
      setVersion((v) => v + 1);
    }, 62);
    return () => clearInterval(id);
  }, [running]);

  const fastForward = (nEp: number) => {
    setRunning(false);
    const target = epRef.current.episode + nEp;
    let guard = 0;
    while (epRef.current.episode < target && guard++ < nEp * 400 + 2000) envStep();
    lastTrailRef.current = [];
    setVersion((v) => v + 1);
  };

  const stepOnce = () => {
    setRunning(false);
    for (let i = 0; i < 8; i++) envStep();
    setVersion((v) => v + 1);
  };

  const reset = () => {
    setMapKey('classic');
    setCells(parseRows(MAP_PRESETS[0].rows));
    setAlpha(0.18);
    setGamma(0.95);
    setEpsStart(0.35);
    setDecay(true);
    setStepReward(-0.04);
    setGoalReward(1);
    setTrapReward(-1);
    setSpeed(2);
    setTool('none');
  };
  useLabReset(reset);

  const loadMap = (key: string) => {
    const m = MAP_PRESETS.find((x) => x.key === key);
    if (m) {
      setMapKey(key);
      setCells(parseRows(m.rows));
    } else {
      setMapKey('random');
      setCells(randomMap(Date.now() % 100000));
    }
    setRunning(false);
  };

  const editCell = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tool === 'none') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const geom = geomRef.current;
    if (x < geom.gx || x > geom.gx + geom.size || y < geom.gy || y > geom.gy + geom.size) return;
    const c = Math.floor((x - geom.gx) / geom.cell);
    const r = Math.floor((y - geom.gy) / geom.cell);
    const idx = r * N + c;
    if (cells[idx] === 'S' || cells[idx] === 'G') return;
    const next = [...cells];
    if (tool === 'wall') next[idx] = next[idx] === '#' ? '.' : '#';
    else if (tool === 'trap') next[idx] = next[idx] === 'T' ? '.' : 'T';
    else next[idx] = '.';
    setCells(next);
    setMapKey('custom');
  };

  const geomRef = useRef({ gx: 20, gy: 40, size: 360, cell: 60 });

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff8a5c';
    const blue = '#5b8bff';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const size = Math.min(h - 62, w * 0.55);
    const cell = Math.floor(size / N);
    const gridSize = cell * N;
    const gx = 20;
    const gy = 44;
    geomRef.current = { gx, gy, size: gridSize, cell };

    // header
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10.5px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('网格世界 · 每个格子里是 Q 值热图 + 当前最优动作箭头', 14, 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText(`回合 ${epRef.current.episode} · ε = ${epsilonNow().toFixed(2)}`, w - 14, 12);

    // Q values for heat
    const q = qRef.current;
    let maxAbs = 1e-6;
    for (let s = 0; s < N * N; s++) {
      const v = Math.max(q[s * 4], q[s * 4 + 1], q[s * 4 + 2], q[s * 4 + 3]);
      maxAbs = Math.max(maxAbs, Math.abs(v));
    }

    // grid cells
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const s = r * N + c;
        const x = gx + c * cell;
        const y = gy + r * cell;
        const type = cells[s];
        ctx.fillStyle = '#0c1422';
        ctx.fillRect(x, y, cell, cell);

        if (type === '#') {
          ctx.fillStyle = '#1c2536';
          ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          ctx.strokeStyle = 'rgba(243,240,230,0.08)';
          ctx.lineWidth = 1;
          for (let k = -cell; k < cell; k += 9) {
            ctx.beginPath();
            ctx.moveTo(Math.max(x + 2, x + k), Math.max(y + 2, y + k));
            ctx.lineTo(Math.min(x + cell - 2, x + k + cell), Math.min(y + cell - 2, y + k + cell));
            ctx.stroke();
          }
        } else {
          const bestV = Math.max(q[s * 4], q[s * 4 + 1], q[s * 4 + 2], q[s * 4 + 3]);
          const hasVal = Math.abs(bestV) > 1e-7;
          if (hasVal) {
            const norm = clamp(bestV / maxAbs, -1, 1);
            const col = norm >= 0 ? [255, 122, 77] : [79, 125, 255];
            const a = 0.08 + Math.abs(norm) * 0.55;
            ctx.fillStyle = withAlpha(`rgb(${col[0]},${col[1]},${col[2]})`, a);
            roundRect(ctx, x + 2.5, y + 2.5, cell - 5, cell - 5, 8);
            ctx.fill();
          }
          if (type === 'G') {
            ctx.fillStyle = 'rgba(99,215,199,0.28)';
            roundRect(ctx, x + 2.5, y + 2.5, cell - 5, cell - 5, 8);
            ctx.fill();
            ctx.strokeStyle = '#3fd7c4';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = '#c9fff7';
            ctx.font = '600 11px "Noto Sans SC Variable", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('终点 +1', x + cell / 2, y + cell - 13);
          } else if (type === 'T') {
            ctx.fillStyle = 'rgba(255,90,110,0.26)';
            roundRect(ctx, x + 2.5, y + 2.5, cell - 5, cell - 5, 8);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,120,135,0.85)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            // draw X
            ctx.strokeStyle = '#ff9aa6';
            ctx.lineWidth = 2.2;
            const cx = x + cell / 2;
            const cy = y + cell / 2;
            ctx.beginPath();
            ctx.moveTo(cx - 7, cy - 7);
            ctx.lineTo(cx + 7, cy + 7);
            ctx.moveTo(cx + 7, cy - 7);
            ctx.lineTo(cx - 7, cy + 7);
            ctx.stroke();
          } else if (type === 'S') {
            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x + cell / 2, y + cell / 2, cell * 0.3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = '600 10px "Noto Sans SC Variable", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('起点', x + cell / 2, y + cell / 2 + 0.5);
          }

          // policy arrow
          if (type !== 'G' && type !== 'T' && hasVal) {
            let best = 0;
            let bv = -Infinity;
            for (let k = 0; k < 4; k++) {
              if (q[s * 4 + k] > bv) {
                bv = q[s * 4 + k];
                best = k;
              }
            }
            const strength = clamp(Math.abs(bv) / maxAbs, 0.15, 1);
            if (Math.abs(bv) > 0.002) {
              const [dr, dc] = ACTIONS[best];
              const cx = x + cell / 2;
              const cy = y + cell / 2;
              const len = cell * 0.26;
              const ex = cx + dc * len;
              const ey = cy + dr * len;
              ctx.strokeStyle = withAlpha('#ffffff', 0.25 + strength * 0.65);
              ctx.fillStyle = withAlpha('#ffffff', 0.25 + strength * 0.65);
              ctx.lineWidth = 1.6 + strength * 1.2;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(cx - dc * len, cy - dr * len);
              ctx.lineTo(ex, ey);
              ctx.stroke();
              // arrowhead
              const ang = Math.atan2(dr, dc);
              const hs = 5 + strength * 2;
              ctx.beginPath();
              ctx.moveTo(ex + Math.cos(ang) * 2, ey + Math.sin(ang) * 2);
              ctx.lineTo(ex - Math.cos(ang - 0.55) * hs, ey - Math.sin(ang - 0.55) * hs);
              ctx.lineTo(ex - Math.cos(ang + 0.55) * hs, ey - Math.sin(ang + 0.55) * hs);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
        ctx.strokeStyle = 'rgba(243,240,230,0.1)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      }
    }
    ctx.strokeStyle = 'rgba(243,240,230,0.22)';
    ctx.strokeRect(gx - 0.5, gy - 0.5, gridSize + 1, gridSize + 1);

    // last trail (faint blue)
    const drawTrail = (trail: number[], color: string, width: number, dashed = false) => {
      if (trail.length < 2) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      trail.forEach((s, i) => {
        const r = Math.floor(s / N);
        const c = s % N;
        const x = gx + c * cell + cell / 2;
        const y = gy + r * cell + cell / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };
    drawTrail(lastTrailRef.current, withAlpha(blue, 0.3), 1.8, true);
    drawTrail(epRef.current.trail, withAlpha(accent, 0.85), 2.6);

    // agent
    const ag = agentRef.current;
    const ar = Math.floor(ag / N);
    const ac = ag % N;
    const ax = gx + ac * cell + cell / 2;
    const ay = gy + ar * cell + cell / 2;
    ctx.save();
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(ax, ay, Math.max(5, cell * 0.15), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // ===== right charts =====
    const rx0 = gx + gridSize + 34;
    const rx1 = w - 20;
    const rw = rx1 - rx0;
    const hist = histRef.current;
    const recent = hist.rewards.slice(-260);

    // reward chart
    const rTop = 56;
    const rH = 136;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('每回合总奖励 · 橙 = 20 回合滑动平均', rx0, 32);
    ctx.fillStyle = 'rgba(243,240,230,0.07)';
    ctx.fillRect(rx0, rTop, rw, rH);
    ctx.strokeStyle = 'rgba(243,240,230,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx0 + 0.5, rTop + 0.5, rw - 1, rH - 1);
    if (recent.length > 1) {
      let lo = Math.min(...recent, 0);
      let hi = Math.max(...recent, 0.5);
      if (hi - lo < 0.5) hi = lo + 0.5;
      lo -= 0.08 * (hi - lo);
      hi += 0.08 * (hi - lo);
      const XR = (i: number) => rx0 + 4 + (i / Math.max(1, recent.length - 1)) * (rw - 8);
      const YR = (v: number) => rTop + rH - 6 - ((v - lo) / (hi - lo)) * (rH - 12);
      // zero line
      ctx.strokeStyle = 'rgba(243,240,230,0.16)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(rx0, YR(0));
      ctx.lineTo(rx1, YR(0));
      ctx.stroke();
      ctx.setLineDash([]);
      // raw
      ctx.strokeStyle = withAlpha(blue, 0.32);
      ctx.lineWidth = 1;
      ctx.beginPath();
      recent.forEach((v, i) => {
        if (i === 0) ctx.moveTo(XR(i), YR(v));
        else ctx.lineTo(XR(i), YR(v));
      });
      ctx.stroke();
      // moving average
      const win = 20;
      const ma: number[] = [];
      let sum = 0;
      recent.forEach((v, i) => {
        sum += v;
        if (i >= win) sum -= recent[i - win];
        ma.push(sum / Math.min(i + 1, win));
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ma.forEach((v, i) => {
        if (i === 0) ctx.moveTo(XR(i), YR(v));
        else ctx.lineTo(XR(i), YR(v));
      });
      ctx.stroke();
      ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(hi.toFixed(1), rx0 - 4, YR(hi));
      ctx.fillText('0', rx0 - 4, YR(0));
      ctx.fillText(lo.toFixed(1), rx0 - 4, YR(lo));
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = '#6f7b8e';
      ctx.font = '500 11px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('还没有完成任何回合，按“开始学习”或“快进 100 回合”', rx0 + rw / 2, rTop + rH / 2);
    }

    // steps chart
    const sTop = rTop + rH + 46;
    const sH = 100;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('每回合步数（滑动平均 · 越短越会走近路）', rx0, sTop - 18);
    ctx.fillStyle = 'rgba(243,240,230,0.07)';
    ctx.fillRect(rx0, sTop, rw, sH);
    ctx.strokeStyle = 'rgba(243,240,230,0.18)';
    ctx.strokeRect(rx0 + 0.5, sTop + 0.5, rw - 1, sH - 1);
    const recentSteps = hist.steps.slice(-260);
    if (recentSteps.length > 1) {
      const maxS = Math.max(20, ...recentSteps);
      const win = 20;
      let sum = 0;
      const ma: number[] = [];
      recentSteps.forEach((v, i) => {
        sum += v;
        if (i >= win) sum -= recentSteps[i - win];
        ma.push(sum / Math.min(i + 1, win));
      });
      const XS = (i: number) => rx0 + 4 + (i / Math.max(1, recentSteps.length - 1)) * (rw - 8);
      const YS = (v: number) => sTop + sH - 6 - clamp(v / maxS, 0, 1) * (sH - 12);
      ctx.strokeStyle = withAlpha('#3fd7c4', 0.8);
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ma.forEach((v, i) => {
        if (i === 0) ctx.moveTo(XS(i), YS(v));
        else ctx.lineTo(XS(i), YS(v));
      });
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${maxS}`, rx0 - 4, sTop + 8);
      ctx.fillText('0', rx0 - 4, sTop + sH - 6);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = '#6f7b8e';
      ctx.font = '500 11px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('完成回合后显示', rx0 + rw / 2, sTop + sH / 2);
    }

    // legend at bottom
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('暖色 = 该格未来期望回报高（好）；冷色 = 负回报（坑）；白箭头 = 当前贪心策略。网格可点击编辑。', 20, h - 18);
  };

  const canvasRef = useCanvas(draw, [version, cells, tool], false);

  // stats readouts
  const ep = epRef.current;
  const hist = histRef.current;
  const last20Rewards = hist.rewards.slice(-20);
  const last20Success = hist.success.slice(-20);
  const avgR = last20Rewards.length ? last20Rewards.reduce((a, b) => a + b, 0) / last20Rewards.length : 0;
  const succ = last20Success.length ? (last20Success.reduce((a, b) => a + b, 0) / last20Success.length) * 100 : 0;
  const epsilon = epsStart ? (decay ? Math.max(0.05, epsStart * Math.pow(0.988, ep.episode)) : epsStart) : 0;

  return (
    <LabFrame
      title="网格世界 · 强化学习训练场"
      hint="小黄球就是智能体，它不知道规则，只能靠“撞墙扣分、掉坑大扣、到终点加分”自己摸索。按“开始学习”，看价值热图和策略箭头怎样从一片空白长出来。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box rl-box" style={{ height: 492, cursor: tool === 'none' ? 'default' : 'crosshair' }}>
            <div className="rl-inner">
              <canvas ref={canvasRef} onClick={editCell} aria-label="Q-learning 网格世界实时训练可视化" />
            </div>
          </div>
          <div className="stat-grid cols-4">
            <StatTile label="已训练回合" value={ep.episode} />
            <StatTile label="当前探索率 ε" value={epsilon.toFixed(2)} sub={decay ? '随回合衰减，最低 0.05' : '固定不衰减'} />
            <StatTile label="近 20 回合平均奖励" value={avgR.toFixed(2)} accent />
            <StatTile label="近 20 回合成功率" value={`${succ.toFixed(0)}%`} />
          </div>
          <div className="lab-note">
            <b>Q-learning 更新式：</b>Q(s, a) ← Q(s, a) + α · [ r + γ · maxₐ′ Q(s′, a′) − Q(s, a) ]。它用“这一步的奖励 + 下一状态的最好估计”作为目标，
            一点点修正当前动作的价值。这种“用下一步的估计更新这一步”的思想叫<b>时序差分（TD）</b>。橙色/蓝色深浅表示每个格子的最优 Q 值，箭头是当前策略。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">地图 · 换一张或自己画</div>
            <div className="chip-row">
              {MAP_PRESETS.map((m) => (
                <button
                  type="button"
                  key={m.key}
                  className={`lab-chip ${mapKey === m.key ? 'is-active' : ''}`}
                  onClick={() => loadMap(m.key)}
                >
                  {m.label}
                </button>
              ))}
              <button type="button" className={`lab-chip ${mapKey === 'random' ? 'is-active' : ''}`} onClick={() => loadMap('random')}>
                随机地图
              </button>
            </div>
            <LabSegmented
              label="点击网格编辑 · 当前工具"
              compact
              options={[
                { value: 'none', label: '只看不画' },
                { value: 'wall', label: '墙' },
                { value: 'trap', label: '陷阱' },
                { value: 'erase', label: '橡皮擦' },
              ]}
              value={tool}
              onChange={(v) => setTool(v as EditTool)}
            />
            <div className="lab-note">
              {mapKey === 'custom' || mapKey === 'random'
                ? '自定义地图：点格子加上或擦掉墙、陷阱（起点和终点固定）。每次改动都会清空已学的 Q 值重新开始。'
                : MAP_PRESETS.find((m) => m.key === mapKey)?.note}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">学习旋钮 · 改完自动清空重学</div>
            <LabSlider label="学习率 α（每次更新信多少新信息）" value={alpha} min={0.02} max={1} step={0.02} onChange={setAlpha} format={(v) => v.toFixed(2)} />
            <LabSlider label="折扣因子 γ（未来奖励打几折）" value={gamma} min={0.5} max={0.99} step={0.01} onChange={setGamma} format={(v) => v.toFixed(2)} />
            <LabSlider label="初始探索率 ε（多爱乱试）" value={epsStart} min={0} max={1} step={0.05} onChange={setEpsStart} format={(v) => v.toFixed(2)} />
            <LabToggle label="ε 随回合衰减（越学越少乱走）" checked={decay} onChange={setDecay} />
            <div className="rl-rewards">
              <LabSlider label="每走一步的奖励（步数代价）" value={stepReward} min={-0.2} max={0} step={0.01} onChange={setStepReward} format={(v) => v.toFixed(2)} />
              <LabSlider label="到达终点的奖励" value={goalReward} min={0.2} max={3} step={0.1} onChange={setGoalReward} format={(v) => `+${v.toFixed(1)}`} />
              <LabSlider label="掉进陷阱的奖励" value={trapReward} min={-3} max={-0.2} step={0.1} onChange={setTrapReward} format={(v) => v.toFixed(1)} />
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">训练控制</div>
            <LabBtn variant="primary" onClick={() => setRunning((r) => !r)} style={{ width: '100%' }}>
              {running ? <Pause size={14} /> : <Play size={14} />}
              {running ? '暂停学习' : '开始学习'}
            </LabBtn>
            <div className="btn-row">
              <LabBtn onClick={stepOnce}>
                <StepForward size={13} /> 走 8 步
              </LabBtn>
              <LabBtn onClick={() => fastForward(100)}>
                <FastForward size={13} /> 快进 100 回合
              </LabBtn>
              <LabBtn onClick={() => fastForward(500)}>
                <FastForward size={13} /> 快进 500 回合
              </LabBtn>
              <LabBtn onClick={resetLearning}>
                <Trash2 size={13} /> 清空已学
              </LabBtn>
            </div>
            <LabSlider label="播放速度（每帧走几步）" value={speed} min={1} max={8} step={1} onChange={setSpeed} format={(v) => `${v} 步 / 帧`} />
            <LabNote>
              <b>先快进 500 回合看结果，再把探索率降到 0 重学：</b>如果一开始就不探索（ε = 0），智能体会守着一个坏习惯不动——它永远不知道还有更好的路。探索与利用的平衡，是强化学习的第一课。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
