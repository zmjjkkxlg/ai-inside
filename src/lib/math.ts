export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function sigmoid(x: number) {
  if (x > 40) return 1;
  if (x < -40) return 0;
  return 1 / (1 + Math.exp(-x));
}

export function softmax(logits: number[], temperature = 1) {
  const t = Math.max(1e-4, temperature);
  const scaled = logits.map((l) => l / t);
  const m = Math.max(...scaled);
  const exps = scaled.map((l) => Math.exp(l - m));
  const sum = exps.reduce((a, b) => a + b, 0) || 1e-12;
  return exps.map((e) => e / sum);
}

/** Sample index from probability distribution with rng in [0,1). */
export function sampleFrom(probs: number[], r: number) {
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i];
    if (r < acc) return i;
  }
  return probs.length - 1;
}

/** Top-k + top-p filtering on a probability distribution. Returns filtered & renormalized probs. */
export function filterProbs(probs: number[], topK: number, topP: number) {
  const n = probs.length;
  const order = probs
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p - a.p);
  const kept = new Set<number>();
  const k = Math.max(1, Math.min(n, topK));
  for (let j = 0; j < k; j++) kept.add(order[j].i);
  let cum = 0;
  const passedP: number[] = [];
  for (let j = 0; j < order.length; j++) {
    const item = order[j];
    if (!kept.has(item.i)) continue;
    passedP.push(item.i);
    cum += item.p;
    if (cum >= topP - 1e-9) break;
  }
  const allowed = new Set(passedP.slice(0, k));
  const out = probs.map((p, i) => (allowed.has(i) ? p : 0));
  const sum = out.reduce((a, b) => a + b, 0) || 1;
  return out.map((p) => p / sum);
}

export function formatNum(v: number, digits = 2) {
  if (!Number.isFinite(v)) return '∞';
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(digits) + 'B';
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(digits) + 'M';
  if (Math.abs(v) >= 1e4) return (v / 1e3).toFixed(digits) + 'K';
  return Number(v.toFixed(digits)).toString();
}

export function fmtSci(v: number, digits = 2) {
  if (v === 0) return '0';
  if (Math.abs(v) >= 1e4 || Math.abs(v) < 1e-2) return v.toExponential(digits);
  return v.toFixed(digits);
}

/** Solve Ax=b via Gaussian elimination with partial pivoting. */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col] || 1e-12;
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** Hex color with alpha */
export function withAlpha(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
