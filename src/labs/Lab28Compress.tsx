import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, softmax, withAlpha } from '../lib/math';

type Tab = 'quant' | 'distill' | 'prune';

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ================= shared visuals =================
function cellColor(v: number, norm: number) {
  const c = clamp(v / norm, -1, 1);
  const a = Math.abs(c);
  const dark = [13, 21, 36];
  const pos = [255, 125, 80];
  const neg = [79, 125, 255];
  const tgt = c >= 0 ? pos : neg;
  return `rgb(${Math.round(dark[0] + (tgt[0] - dark[0]) * a)},${Math.round(dark[1] + (tgt[1] - dark[1]) * a)},${Math.round(dark[2] + (tgt[2] - dark[2]) * a)})`;
}

function fmtParamsShort(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)}B`;
  return `${(n / 1e9).toFixed(2)}B`;
}

const PARAM_OPTIONS = [7e9, 70e9, 405e9];
const PARAM_LABEL = ['7B', '70B', '405B'];

// ================= quantization =================
const QBITS = [2, 3, 4, 5, 6, 8];
const QW = (() => {
  const rng = mulberry32(7771);
  const arr: number[] = [];
  for (let i = 0; i < 64; i++) arr.push(gauss(rng) * 0.55);
  // 两个离群大权重
  arr[9] = 2.6;
  arr[46] = -2.2;
  return arr;
})();

function quantizeWeights(w: number[], bits: number, clip: number) {
  const levels = Math.pow(2, bits - 1) - 1;
  const scale = clip / levels;
  return w.map((x) => {
    const xc = clamp(x, -clip, clip);
    const q = Math.round(xc / scale);
    return q * scale;
  });
}

function relErr(orig: number[], rec: number[]) {
  let e = 0;
  let o = 0;
  orig.forEach((v, i) => {
    e += (v - rec[i]) ** 2;
    o += v * v;
  });
  return Math.sqrt(e / Math.max(1e-9, o));
}

// ================= distillation =================
const CLASSES = [
  { name: '猫', color: '#ff8a5c' },
  { name: '狗', color: '#ffb347' },
  { name: '狐狸', color: '#f1cf5a' },
  { name: '汽车', color: '#5b8bff' },
  { name: '飞机', color: '#7ea4ff' },
];
const TEACHER_LOGITS = [4.2, 2.9, 1.4, -0.8, -1.6];
const STUDENT_INIT = [1.5, 0.9, 0.4, -0.3, -0.7];

// ================= pruning =================
const PRUNE_W = (() => {
  const rng = mulberry32(5511);
  const arr: number[] = [];
  for (let i = 0; i < 100; i++) arr.push(gauss(rng) * 0.8);
  return arr;
})();

export default function Lab28Compress() {
  const [tab, setTab] = useState<Tab>('quant');

  // quant
  const [bits, setBits] = useState(4);
  const [clip, setClip] = useState(3);
  const [pIdx, setPIdx] = useState(0);
  // distill
  const [temp, setTemp] = useState(4);
  const [alpha, setAlpha] = useState(0.7);
  const [student, setStudent] = useState<number[]>([...STUDENT_INIT]);
  const [autoDistill, setAutoDistill] = useState(false);
  // prune
  const [sparsity, setSparsity] = useState(60);
  const [structured, setStructured] = useState(false);
  const [pruneSeed, setPruneSeed] = useState(0);

  const pruneWeights = useMemo(() => {
    if (pruneSeed === 0) return PRUNE_W;
    const rng = mulberry32(5511 + pruneSeed * 97);
    return Array.from({ length: 100 }, () => gauss(rng) * 0.8);
  }, [pruneSeed]);

  const resetAll = () => {
    setTab('quant');
    setBits(4);
    setClip(3);
    setPIdx(0);
    setTemp(4);
    setAlpha(0.7);
    setStudent([...STUDENT_INIT]);
    setAutoDistill(false);
    setSparsity(60);
    setStructured(false);
    setPruneSeed(0);
  };
  useLabReset(resetAll);

  // ---------- quant derived ----------
  const rec = useMemo(() => quantizeWeights(QW, bits, clip), [bits, clip]);
  const qErr = relErr(QW, rec);
  const qQuality = clamp((1 - qErr * 1.15) * 100, 0, 100);
  const levels = Math.pow(2, bits - 1) - 1;
  const scale = clip / Math.max(1, levels);
  const modelParams = PARAM_OPTIONS[pIdx];
  const memGB = (modelParams * bits) / 8 / 1024 ** 3;
  const fp16GB = (modelParams * 2) / 1024 ** 3;
  const fp32GB = (modelParams * 4) / 1024 ** 3;

  // ---------- distill derived ----------
  const teachSoftT = softmax(TEACHER_LOGITS, temp);
  const studSoftT = softmax(student, temp);
  const studSoft1 = softmax(student, 1);
  const klT = teachSoftT.reduce((acc, p, i) => acc + (p > 1e-12 ? p * Math.log(p / Math.max(1e-12, studSoftT[i])) : 0), 0);
  const teacherEntropy = -teachSoftT.reduce((acc, p) => acc + (p > 1e-12 ? p * Math.log2(p) : 0), 0);
  const studentTop = studSoft1.indexOf(Math.max(...studSoft1));

  useEffect(() => {
    if (!autoDistill) return;
    const id = setInterval(() => {
      setStudent((prev) => {
        const pS1 = softmax(prev, 1);
        const pST = softmax(prev, temp);
        const tSoft = softmax(TEACHER_LOGITS, temp);
        return prev.map((z, i) => {
          const g = (1 - alpha) * ((i === 0 ? 1 : 0) - pS1[i]) + alpha * temp * (tSoft[i] - pST[i]);
          return clamp(z + 0.35 * g, -3.5, 6);
        });
      });
    }, 140);
    return () => clearInterval(id);
  }, [autoDistill, alpha, temp]);

  // ---------- prune derived ----------
  const n = 10;
  const pruneInfo = useMemo(() => {
    const w = pruneWeights;
    let prunedMask = new Array(100).fill(false);
    if (structured) {
      const cols = Math.round((sparsity / 100) * n);
      const norms = Array.from({ length: n }, (_, c) => {
        let s = 0;
        for (let r = 0; r < n; r++) s += w[r * n + c] ** 2;
        return { c, v: Math.sqrt(s) };
      }).sort((a, b) => a.v - b.v);
      const kill = new Set(norms.slice(0, cols).map((x) => x.c));
      prunedMask = prunedMask.map((_, i) => kill.has(i % n));
      return { mask: prunedMask, actualSparsity: cols / n };
    }
    const sorted = [...w].map((v) => Math.abs(v)).sort((a, b) => a - b);
    const cnt = Math.round((sparsity / 100) * 100);
    const thr = cnt > 0 ? sorted[Math.min(99, cnt - 1)] + 1e-9 : 0;
    prunedMask = w.map((v) => Math.abs(v) <= thr && cnt > 0);
    const actual = prunedMask.filter(Boolean).length / 100;
    return { mask: prunedMask, actualSparsity: actual };
  }, [pruneWeights, sparsity, structured, n]);
  const pruneKeep = 1 - pruneInfo.actualSparsity;
  const pruneQuality = Math.round(clamp(Math.pow(pruneKeep, 0.22) * 100, 0, 100));

  // ================= quant canvas =================
  const quantRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);
      const cell = 21;
      const size = 8 * cell;
      const tx = 26;
      const qx = w - 26 - size;
      const ty = 50;
      const maxAbs = 2.7;
      const drawMat = (arr: number[], ox: number, oy: number, label: string, sub: string, color: string) => {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.font = '600 10px "JetBrains Mono Variable", monospace';
        ctx.fillStyle = color;
        ctx.fillText(label, ox, oy - 30);
        ctx.font = '500 9px "Noto Sans SC Variable", sans-serif';
        ctx.fillStyle = '#818b9c';
        ctx.fillText(sub, ox, oy - 16);
        for (let i = 0; i < 8; i++) {
          for (let j = 0; j < 8; j++) {
            ctx.fillStyle = cellColor(arr[i * 8 + j], maxAbs);
            ctx.fillRect(ox + j * cell, oy + i * cell, cell - 1, cell - 1);
          }
        }
        ctx.strokeStyle = 'rgba(243,240,230,0.18)';
        ctx.lineWidth = 1;
        ctx.strokeRect(ox - 0.5, oy - 0.5, size + 1, size + 1);
      };
      drawMat(QW, tx, ty, '原始权重 W · FP32（8×8 示意）', '包含两个离群大权重（+2.6 和 −2.2）', '#c0c5cf');
      drawMat(rec, qx, ty, `${bits}-bit 量化后再还原`, `${Math.pow(2, bits)} 个台阶 · 相对误差 ${(qErr * 100).toFixed(1)}%`, '#ffd2bb');

      // middle arrow
      const midX = (tx + size + qx) / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 15px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#f3f0e6';
      ctx.fillText('→', midX, ty + 60);
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#ff8a5c';
      ctx.fillText(`scale = ${scale.toFixed(3)}`, midX, ty + 86);
      ctx.font = '500 9px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#818b9c';
      ctx.fillText('每格 = 离散步长', midX, ty + 104);
      ctx.fillText('截断离群点后量化', midX, ty + 120);
      ctx.fillText('再乘回 scale 还原', midX, ty + 136);

      // histogram + levels
      const hx0 = 44;
      const hx1 = w - 22;
      const hy0 = 264;
      const hy1 = h - 56;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#c0c5cf';
      ctx.fillText('权重分布直方图 · 橙色竖线 = 量化台阶（台阶越少，误差越大）', hx0, hy0 - 22);
      ctx.strokeStyle = 'rgba(243,240,230,0.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(hx0 + 0.5, hy0 + 0.5, hx1 - hx0 - 1, hy1 - hy0 - 1);
      const bins = 25;
      const wMin = -3.2;
      const wMax = 3.2;
      const counts = new Array(bins).fill(0);
      QW.forEach((v) => {
        const b = clamp(Math.floor(((v - wMin) / (wMax - wMin)) * bins), 0, bins - 1);
        counts[b] += 1;
      });
      const maxC = Math.max(...counts);
      const bw = (hx1 - hx0 - 8) / bins;
      counts.forEach((c, i) => {
        const bh = (c / maxC) * (hy1 - hy0 - 12);
        ctx.fillStyle = 'rgba(126,164,255,0.5)';
        roundRect(ctx, hx0 + 4 + i * bw, hy1 - bh, Math.max(2, bw - 2), bh, 3);
        ctx.fill();
      });
      // level lines within [-clip, clip]
      const kMax = Math.min(levels, 40);
      for (let k = -kMax; k <= kMax; k++) {
        const lv = k * scale;
        if (lv < wMin || lv > wMax) continue;
        const x = hx0 + 4 + ((lv - wMin) / (wMax - wMin)) * (hx1 - hx0 - 8);
        ctx.strokeStyle = withAlpha('#ff8a5c', k === 0 ? 0.9 : 0.4);
        ctx.lineWidth = k === 0 ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(x, hy0 + 4);
        ctx.lineTo(x, hy1 - 4);
        ctx.stroke();
      }
      // clip bounds
      [-clip, clip].forEach((v) => {
        const x = hx0 + 4 + ((v - wMin) / (wMax - wMin)) * (hx1 - hx0 - 8);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, hy0 + 4);
        ctx.lineTo(x, hy1 - 4);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      [-3, -2, -1, 0, 1, 2, 3].forEach((v) => {
        const x = hx0 + 4 + ((v - wMin) / (wMax - wMin)) * (hx1 - hx0 - 8);
        ctx.fillText(String(v), x, hy1 + 7);
      });
      ctx.textAlign = 'left';
      ctx.fillText('权重值', hx0, hy1 + 22);
      ctx.fillStyle = 'rgba(192,197,207,0.75)';
      ctx.fillText('虚线 = 截断边界 ±clip', hx1 - 150, hy1 + 22);
    },
    [bits, clip],
  );

  // ================= prune canvas =================
  const pruneRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);
      const size = Math.min(w - 80, h - 96, 380);
      const cell = size / 10;
      const ox = (w - size) / 2;
      const oy = 44;
      const keepVals = pruneWeights.filter((_, i) => !pruneInfo.mask[i]);
      const maxAbs = Math.max(0.3, ...keepVals.map((v) => Math.abs(v)));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#c0c5cf';
      ctx.fillText(
        structured
          ? '结构化剪枝：按列范数整列删除较弱的列（10×10 权重示意）'
          : '非结构化剪枝：把绝对值最小的权重置零（10×10 权重示意）',
        14,
        12,
      );
      const prunedCols = new Set<number>();
      if (structured) {
        for (let c = 0; c < 10; c++) if (pruneInfo.mask[c]) prunedCols.add(c);
      }
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 10; c++) {
          const i = r * 10 + c;
          const dead = pruneInfo.mask[i];
          const x = ox + c * cell;
          const y = oy + r * cell;
          if (dead) {
            ctx.fillStyle = prunedCols.has(c) ? 'rgba(255,90,110,0.06)' : 'rgba(243,240,230,0.025)';
            ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
            // tiny × for unstructured pruned cells
            if (!structured) {
              ctx.strokeStyle = 'rgba(243,240,230,0.16)';
              ctx.lineWidth = 1;
              const cx = x + cell / 2;
              const cy = y + cell / 2;
              const k = cell * 0.1;
              ctx.beginPath();
              ctx.moveTo(cx - k, cy - k);
              ctx.lineTo(cx + k, cy + k);
              ctx.moveTo(cx + k, cy - k);
              ctx.lineTo(cx - k, cy + k);
              ctx.stroke();
            }
          } else {
            ctx.fillStyle = cellColor(pruneWeights[i], maxAbs);
            roundRect(ctx, x + 2, y + 2, cell - 4, cell - 4, Math.min(6, cell * 0.16));
            ctx.fill();
          }
        }
      }
      ctx.strokeStyle = 'rgba(243,240,230,0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox - 0.5, oy - 0.5, size + 1, size + 1);
      if (structured) {
        prunedCols.forEach((c) => {
          const x = ox + c * cell;
          ctx.strokeStyle = withAlpha('#ff6c7c', 0.85);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x + 3, oy + 3);
          ctx.lineTo(x + cell - 3, oy + size - 3);
          ctx.moveTo(x + cell - 3, oy + 3);
          ctx.lineTo(x + 3, oy + size - 3);
          ctx.stroke();
        });
      }
      ctx.textAlign = 'center';
      ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#818b9c';
      ctx.fillText('蓝色 = 负权重 · 橙色 = 正权重 · 暗格 = 被剪掉（置零）', w / 2, oy + size + 14);
      ctx.fillText(
        structured ? `整列删除 ${Math.round(pruneInfo.actualSparsity * 10)} 列：得到更窄的稠密矩阵，直接加速` : '分散置零：稀疏存储可省显存，但普通硬件不一定提速',
        w / 2,
        oy + size + 32,
      );
    },
    [pruneWeights, pruneInfo, structured],
  );

  return (
    <LabFrame
      title="模型压缩车间"
      hint="同一个大模型，有三条变小的路：量化（每个数少用几位）、剪枝（砍掉不重要的连接）、蒸馏（让小模型模仿大模型的“软输出”）。三台机器都在上面的标签里。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="cmp-tabs" role="tablist" aria-label="压缩方法">
            {(
              [
                ['quant', '① 量化 Quantization'],
                ['prune', '② 剪枝 Pruning'],
                ['distill', '③ 蒸馏 Distillation'],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button
                type="button"
                key={k}
                role="tab"
                aria-selected={tab === k}
                className={`cmp-tab ${tab === k ? 'is-active' : ''}`}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'quant' && (
            <>
              <div className="canvas-box cmp-box" style={{ height: 410 }}>
                <div className="cmp-inner" style={{ minWidth: 600 }}>
                  <canvas ref={quantRef} aria-label="权重量化前后矩阵对比与分布直方图" />
                </div>
              </div>
              <div className="stat-grid cols-4">
                <StatTile label="量化位宽" value={`${bits} bit`} sub={`${Math.pow(2, bits)} 个可取值`} />
                <StatTile label="相对误差" value={`${(qErr * 100).toFixed(1)}%`} />
                <StatTile label="示意质量保留" value={`${qQuality.toFixed(0)}%`} accent sub="按误差粗略估算" />
                <StatTile label={`${PARAM_LABEL[pIdx]} 模型显存`} value={`${memGB.toFixed(1)} GB`} sub={`FP16 ${fp16GB.toFixed(0)} GB · FP32 ${fp32GB.toFixed(0)} GB`} />
              </div>
              <div className="lab-note">
                <b>要点：</b>FP32 每个数 4 字节，FP16 2 字节，INT8 1 字节，INT4 只有半个字节。量化到 4-bit 让 7B 模型从 14 GB 缩到约 3.5 GB；
                真正的难点是两个离群大权重会把其他数挤到很少的台阶上——所以有 GPTQ / AWQ 等更聪明的“保护离群值”或分组量化算法。
              </div>
            </>
          )}

          {tab === 'distill' && (
            <>
              <div className="distill-cols">
                <div className="panel distill-card is-teacher">
                  <div className="panel-title">
                    <span>教师模型（大 · 冻结）</span>
                    <b>输出 5 类概率</b>
                  </div>
                  {CLASSES.map((c, i) => (
                    <div className="distill-bar-row" key={c.name}>
                      <span className="db-name">{c.name}</span>
                      <div className="bar-track">
                        <i style={{ width: `${teachSoftT[i] * 100}%`, background: c.color }} />
                      </div>
                      <b>{(teachSoftT[i] * 100).toFixed(1)}%</b>
                    </div>
                  ))}
                  <div className="distill-tip">温度 T = {temp} · 分布熵 {teacherEntropy.toFixed(2)} bit</div>
                </div>
                <div className="panel distill-card is-student">
                  <div className="panel-title">
                    <span>学生模型（小 · 正在学）</span>
                    <b>{autoDistill ? '蒸馏中…' : '可更新'}</b>
                  </div>
                  {CLASSES.map((c, i) => (
                    <div className="distill-bar-row" key={c.name}>
                      <span className="db-name">{c.name}</span>
                      <div className="bar-track">
                        <i style={{ width: `${studSoftT[i] * 100}%`, background: c.color }} />
                      </div>
                      <b>{(studSoftT[i] * 100).toFixed(1)}%</b>
                    </div>
                  ))}
                  <div className="distill-tip">同样按温度 T = {temp} 显示；KL(教师‖学生) = {klT.toFixed(3)}</div>
                </div>
              </div>
              <div className="distill-formula">
                <code>软目标：p_teacher(T) = softmax(z_teacher / T)</code>
                <code>损失：(1−α)·CE(硬标签, 学生) + α·T²·KL(教师软目标 ‖ 学生软目标)</code>
              </div>
              <div className="stat-grid cols-4">
                <StatTile label="学生预测（T=1）" value={CLASSES[studentTop].name} sub={`置信度 ${(studSoft1[studentTop] * 100).toFixed(1)}%`} />
                <StatTile label="KL 散度（越小越像）" value={klT.toFixed(3)} accent />
                <StatTile label="教师熵（T 越高越平）" value={`${teacherEntropy.toFixed(2)} bit`} />
                <StatTile label="硬 / 软比例 α" value={`${Math.round((1 - alpha) * 100)}% / ${Math.round(alpha * 100)}%`} />
              </div>
              <div className="lab-note">
                <b>什么是“暗知识”：</b>教师给“猫” 88% 的同时，还给“狗” 6%、“狐狸” 1%——它知道狗和狐狸比汽车更像猫。这种类别之间的相似结构就是软标签里的暗知识。
                把温度 T 调高，软标签更平、暗知识更明显；学生不仅学会“这是猫”，还学会“什么和猫更像”。真实蒸馏里学生模型的参数量可能只有教师的十分之一。
              </div>
            </>
          )}

          {tab === 'prune' && (
            <>
              <div className="canvas-box cmp-box" style={{ height: 400 }}>
                <div className="cmp-inner" style={{ minWidth: 440 }}>
                  <canvas ref={pruneRef} aria-label="剪枝后的权重矩阵可视化" />
                </div>
              </div>
              <div className="stat-grid cols-4">
                <StatTile label="目标稀疏度" value={`${sparsity}%`} />
                <StatTile label="实际剪掉" value={`${Math.round(pruneInfo.actualSparsity * 100)}%`} accent />
                <StatTile label="保留参数比例" value={`${Math.round(pruneKeep * 100)}%`} sub={structured ? '整列删除，矩阵真的变小' : '非结构化稀疏'} />
                <StatTile label="示意质量保留" value={`${pruneQuality}%`} sub="剪后重训通常可恢复部分" />
              </div>
              <div className="lab-note">
                <b>两种剪枝：</b>非结构化剪枝像“每行随机少几个字”，压缩率高但矩阵形状没变，要有专用稀疏硬件才提速；
                结构化剪枝直接删掉整列 / 整个通道 / 整个注意力头，得到真正更窄的稠密矩阵，普通 GPU 立刻变快。实践中通常“剪掉一小部分 → 再微调恢复 → 再剪”，循环往复。
              </div>
            </>
          )}
        </div>

        <div className="lab-side">
          {tab === 'quant' && (
            <>
              <div className="ctl-group">
                <div className="ctl-group-title">量化设置</div>
                <LabSegmented
                  label="位宽 bits（每个数用几位二进制）"
                  compact
                  options={QBITS.map((b) => ({ value: String(b), label: `${b}-bit` }))}
                  value={String(bits)}
                  onChange={(v) => setBits(Number(v))}
                />
                <LabSlider label="截断上限 clip（压住离群大权重）" value={clip} min={1.2} max={3} step={0.1} onChange={setClip} format={(v) => `±${v.toFixed(1)}`} />
                <LabSlider
                  label="步长 scale = clip ÷ (2^(bits−1)−1)"
                  value={scale}
                  min={0}
                  max={1.5}
                  step={0.001}
                  onChange={() => {}}
                  format={(v) => v.toFixed(3)}
                  disabled
                />
                <div className="lab-note">位宽每少 1 位，可表示的台阶数量减半，显存也线性减少。2-bit 只剩 4 个取值，误差会肉眼可见地上升。</div>
              </div>
              <div className="ctl-group">
                <div className="ctl-group-title">模型规模 · 算显存</div>
                <LabSegmented
                  options={PARAM_LABEL.map((l, i) => ({ value: String(i), label: l }))}
                  value={String(pIdx)}
                  onChange={(v) => setPIdx(Number(v))}
                />
                <div className="cmp-membars">
                  {[
                    { label: 'FP32', val: fp32GB, color: '#5b8bff' },
                    { label: 'FP16', val: fp16GB, color: '#3fd7c4' },
                    { label: `${bits}-bit 量化`, val: memGB, color: '#ff8a5c' },
                  ].map((b) => (
                    <div className="cmp-memrow" key={b.label}>
                      <span>{b.label}</span>
                      <div className="bar-track">
                        <i style={{ width: `${(b.val / fp32GB) * 100}%`, background: b.color }} />
                      </div>
                      <b>{b.val.toFixed(b.val >= 100 ? 0 : 1)} GB</b>
                    </div>
                  ))}
                </div>
                <LabNote>
                  <b>为什么实际常用 4-bit 而不是 2-bit？</b>量化误差随位宽下降呈台阶式变化：8→4 bit 通常几乎无损，3-bit 需要分组量化保护，2-bit 往往要配合大量校准与重训。
                </LabNote>
              </div>
            </>
          )}

          {tab === 'distill' && (
            <>
              <div className="ctl-group">
                <div className="ctl-group-title">蒸馏旋钮</div>
                <LabSlider label="温度 T（把教师的概率分布“加热变软”）" value={temp} min={1} max={10} step={0.5} onChange={setTemp} format={(v) => `T = ${v}`} />
                <LabSlider label="软标签权重 α（1−α 留给真实硬标签）" value={alpha} min={0} max={1} step={0.05} onChange={setAlpha} format={(v) => v.toFixed(2)} />
                <div className="btn-row">
                  <LabBtn variant="primary" onClick={() => setAutoDistill((v) => !v)}>
                    {autoDistill ? <Pause size={14} /> : <Play size={14} />}
                    {autoDistill ? '暂停蒸馏' : '开始蒸馏学生'}
                  </LabBtn>
                  <LabBtn onClick={() => { setAutoDistill(false); setStudent([...STUDENT_INIT]); }}>
                    <RefreshCw size={13} /> 重置学生
                  </LabBtn>
                </div>
                <LabNote>
                  <b>试试看：</b>把学生重置后开始蒸馏。学生最初只稍微偏向“猫”；训练后它不仅更确信“猫”，对“狗”“狐狸”的概率也会变得更像教师（因为它们的 z 也跟着调整）——
                  而不是变成冷冰冰的 one-hot。把 α 调到 0，就只剩硬标签训练，暗知识消失了。
                </LabNote>
              </div>
              <div className="ctl-group">
                <div className="ctl-group-title">学生 logits · 可手动微调</div>
                {CLASSES.map((c, i) => (
                  <LabSlider
                    key={c.name}
                    label={`${c.name} 的 logit`}
                    value={student[i]}
                    min={-3.5}
                    max={6}
                    step={0.1}
                    onChange={(v) => {
                      setAutoDistill(false);
                      setStudent((prev) => prev.map((z, k) => (k === i ? v : z)));
                    }}
                    format={(v) => v.toFixed(1)}
                  />
                ))}
              </div>
            </>
          )}

          {tab === 'prune' && (
            <>
              <div className="ctl-group">
                <div className="ctl-group-title">剪枝设置</div>
                <LabSlider label="目标稀疏度（剪掉多少比例的权重）" value={sparsity} min={0} max={95} step={1} onChange={setSparsity} format={(v) => `${v}%`} />
                <div className="chip-row">
                  {[20, 50, 70, 90].map((v) => (
                    <button type="button" key={v} className={`lab-chip ${sparsity === v ? 'is-active' : ''}`} onClick={() => setSparsity(v)}>
                      剪 {v}%
                    </button>
                  ))}
                </div>
                <LabToggle label="结构化剪枝：整列删除（对硬件更友好）" checked={structured} onChange={setStructured} />
                <LabBtn onClick={() => setPruneSeed((s) => s + 1)}>
                  <RefreshCw size={13} /> 重新随机初始化权重
                </LabBtn>
              </div>
              <div className="ctl-group">
                <div className="ctl-group-title">该剪谁？</div>
                <div className="lab-note">
                  非结构化剪枝：每次把<b>绝对值最小</b>的权重当作“不重要”置零。结构化剪枝：比较每一列的 L2 范数，整列删掉最弱的那几列。
                  真实模型训练中通常不是一刀切，而是迭代式剪枝 + 微调恢复。
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </LabFrame>
  );
}
