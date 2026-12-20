import { useMemo, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, mulberry32, roundRect, solveLinear, withAlpha } from '../lib/math';

const DEG_MAX = 12;
const trueFn = (x: number) => Math.sin(1.7 * x) + 0.25 * x;

function gauss(rng: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function legendre(x: number, k: number) {
  if (k === 0) return 1;
  if (k === 1) return x;
  let p0 = 1;
  let p1 = x;
  for (let n = 2; n <= k; n++) {
    const p2 = ((2 * n - 1) * x * p1 - (n - 1) * p0) / n;
    p0 = p1;
    p1 = p2;
  }
  return p1;
}

function fitPoly(points: { x: number; y: number }[], degree: number, lambda: number) {
  const m = degree + 1;
  const Z = points.map((p) => Array.from({ length: m }, (_, k) => legendre(p.x, k)));
  const A: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  const b: number[] = new Array(m).fill(0);
  points.forEach((p, idx) => {
    const z = Z[idx];
    for (let i = 0; i < m; i++) {
      b[i] += z[i] * p.y;
      for (let j = 0; j < m; j++) A[i][j] += z[i] * z[j];
    }
  });
  for (let i = 0; i < m; i++) A[i][i] += lambda + 1e-7;
  const c = solveLinear(A, b);
  return (x: number) => {
    let s = 0;
    for (let k = 0; k < m; k++) s += c[k] * legendre(x, k);
    return s;
  };
}

export default function Lab09Overfit() {
  const [degree, setDegree] = useState(3);
  const [noise, setNoise] = useState(0.16);
  const [nTrain, setNTrain] = useState(14);
  const [lambda, setLambda] = useState(0);
  const [seed, setSeed] = useState(7);
  const [showTest, setShowTest] = useState(true);

  const data = useMemo(() => {
    const rng = mulberry32(seed * 7919 + 13);
    const train = Array.from({ length: nTrain }, (_, i) => {
      const x = -1 + (2 * (i + 0.5)) / nTrain + (rng() - 0.5) * 0.07;
      const y = trueFn(x) + gauss(rng) * noise;
      return { x: clamp(x, -1, 1), y };
    });
    const test = Array.from({ length: 26 }, (_, i) => {
      const x = -1 + (2 * (i + 0.5)) / 26;
      const y = trueFn(x) + gauss(rng) * noise * 0.9;
      return { x, y };
    });
    return { train, test };
  }, [seed, noise, nTrain]);

  const evalFit = (predict: (x: number) => number) => {
    let trainMSE = 0;
    data.train.forEach((p) => {
      const e = predict(p.x) - p.y;
      trainMSE += e * e;
    });
    trainMSE /= data.train.length;
    let testMSE = 0;
    const G = 120;
    for (let i = 0; i < G; i++) {
      const x = -1 + ((i + 0.5) / G) * 2;
      const e = predict(x) - trueFn(x);
      testMSE += e * e;
    }
    testMSE /= G;
    return { trainMSE, testMSE };
  };

  const fit = useMemo(() => {
    const predict = fitPoly(data.train, degree, lambda);
    const { trainMSE, testMSE } = evalFit(predict);
    return { predict, trainMSE, testMSE };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, degree, lambda]);

  const errByDeg = useMemo(() => {
    return Array.from({ length: DEG_MAX }, (_, i) => {
      const predict = fitPoly(data.train, i + 1, lambda);
      const { trainMSE, testMSE } = evalFit(predict);
      return { d: i + 1, trainMSE, testMSE };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, lambda]);

  const reset = () => {
    setDegree(3);
    setNoise(0.16);
    setNTrain(14);
    setLambda(0);
    setSeed(7);
    setShowTest(true);
  };
  useLabReset(reset);

  const presets = [
    { label: '欠拟合', degree: 1, lambda: 0, noise: 0.16, nTrain: 14 },
    { label: '刚刚好', degree: 3, lambda: 0.02, noise: 0.16, nTrain: 14 },
    { label: '过拟合', degree: 12, lambda: 0, noise: 0.2, nTrain: 12 },
    { label: '正则化救场', degree: 12, lambda: 0.35, noise: 0.2, nTrain: 12 },
    { label: '多给点数据', degree: 12, lambda: 0.01, noise: 0.2, nTrain: 46 },
  ];

  const applyPreset = (p: (typeof presets)[number]) => {
    setDegree(p.degree);
    setLambda(p.lambda);
    setNoise(p.noise);
    setNTrain(p.nTrain);
  };

  const ratio = fit.testMSE / Math.max(1e-5, fit.trainMSE);
  const status =
    fit.trainMSE > 0.2
      ? '欠拟合：模型太简单，连训练数据的大趋势都没抓住。'
      : fit.testMSE > 0.14 && ratio > 2.2
        ? '过拟合：训练点几乎全中，但一碰到没见过的 x，曲线就乱跑了。'
        : fit.testMSE < 0.09
          ? '状态不错：训练误差和测试误差都低，模型抓到了真正的规律。'
          : '还行：再调调复杂度或正则化，让测试误差更低一点。';

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const accent = '#ff7a4d';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== main plot =====
    const leftW = w * 0.64;
    const padL = 44;
    const padR = 14;
    const padT = 36;
    const padB = 38;
    const pw = leftW - padL - padR;
    const ph = h - padT - padB;
    const Y_MIN = -2.2;
    const Y_MAX = 2.2;
    const X = (x: number) => padL + ((x + 1.08) / 2.16) * pw;
    const Y = (y: number) => padT + ph - ((clamp(y, Y_MIN, Y_MAX) - Y_MIN) / (Y_MAX - Y_MIN)) * ph;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText(`拟合结果 · 多项式阶数 d = ${degree} · 正则化 λ = ${lambda.toFixed(2)}`, 14, 12);

    // plot area
    ctx.save();
    roundRect(ctx, padL, padT, pw, ph, 11);
    ctx.fillStyle = '#0a1019';
    ctx.fill();
    ctx.clip();

    // grid
    for (let i = 0; i <= 8; i++) {
      const gx = padL + (i / 8) * pw;
      ctx.strokeStyle = i === 4 ? 'rgba(243,240,230,0.16)' : 'rgba(243,240,230,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + ph);
      ctx.stroke();
    }
    for (let i = 0; i <= 4; i++) {
      const gy = padT + (i / 4) * ph;
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + pw, gy);
      ctx.stroke();
    }
    // zero line
    ctx.strokeStyle = 'rgba(243,240,230,0.14)';
    ctx.beginPath();
    ctx.moveTo(padL, Y(0));
    ctx.lineTo(padL + pw, Y(0));
    ctx.stroke();

    // true function
    ctx.strokeStyle = 'rgba(243,240,230,0.7)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const x = -1 + (i / 160) * 2;
      const px = X(x);
      const py = Y(trueFn(x));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // test points (hollow)
    if (showTest) {
      data.test.forEach((p) => {
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.y), 4.3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10,16,25,0.7)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(126,164,255,0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });
    }

    // fitted curve
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 320; i++) {
      const x = -1 + (i / 320) * 2;
      const v = clamp(fit.predict(x), Y_MIN - 1, Y_MAX + 1);
      const px = X(x);
      const py = Y(v);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // train points
    data.train.forEach((p) => {
      ctx.save();
      ctx.shadowColor = accent;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(X(p.x), Y(p.y), 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd2bb';
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#080c13';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    // clipped labels top-right inside plot
    ctx.textBaseline = 'top';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    const legendItems = [
      { c: accent, t: '模型拟合' },
      { c: 'rgba(243,240,230,0.7)', t: '真实规律' },
      { c: '#ffd2bb', t: '训练样本' },
      ...(showTest ? [{ c: '#7ea4ff', t: '测试样本' }] : []),
    ];
    let lx = padL + 10;
    legendItems.forEach((it) => {
      ctx.fillStyle = it.c;
      ctx.beginPath();
      ctx.arc(lx + 4, padT + 15, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c0c5cf';
      ctx.fillText(it.t, lx + 12, padT + 9);
      lx += 16 + ctx.measureText(it.t).width + 10;
    });
    ctx.restore();

    // plot border + axes labels
    ctx.strokeStyle = 'rgba(243,240,230,0.16)';
    ctx.lineWidth = 1;
    roundRect(ctx, padL + 0.5, padT + 0.5, pw - 1, ph - 1, 11);
    ctx.stroke();
    ctx.font = '500 9.5px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#818b9c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [-1, -0.5, 0, 0.5, 1].forEach((v) => ctx.fillText(String(v), X(v), padT + ph + 8));
    ctx.fillText('输入 x →', padL + pw / 2, padT + ph + 24);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [-2, -1, 0, 1, 2].forEach((v) => ctx.fillText(String(v), padL - 8, Y(v)));

    // ===== right: error vs complexity =====
    const rx0 = leftW + 44;
    const rx1 = w - 22;
    const ry0 = 52;
    const ry1 = h - 56;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('复杂度 vs 误差', leftW + 14, 12);
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('阶数越高，训练误差越降，测试误差呢？', leftW + 14, 27);

    const allErrs = errByDeg.flatMap((e) => [e.trainMSE, e.testMSE]).filter((v) => Number.isFinite(v));
    let lo = Math.log10(Math.max(1e-4, Math.min(...allErrs, 0.01))) - 0.15;
    let hi = Math.log10(Math.max(...allErrs, 0.3)) + 0.15;
    if (!Number.isFinite(lo)) lo = -3;
    if (!Number.isFinite(hi) || hi - lo < 1.5) hi = lo + 1.5;
    const EX = (d: number) => rx0 + ((d - 1) / (DEG_MAX - 1)) * (rx1 - rx0);
    const EY = (v: number) => ry1 - ((clamp(Math.log10(Math.max(1e-6, v)), lo, hi) - lo) / (hi - lo)) * (ry1 - ry0);

    ctx.strokeStyle = 'rgba(243,240,230,0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx0 + 0.5, ry0 + 0.5, rx1 - rx0 - 1, ry1 - ry0 - 1);
    // grid lines
    ctx.font = '500 9px "JetBrains Mono Variable", monospace';
    for (let i = 0; i <= 3; i++) {
      const v = lo + ((hi - lo) * i) / 3;
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.beginPath();
      ctx.moveTo(rx0, EY(Math.pow(10, v)));
      ctx.lineTo(rx1, EY(Math.pow(10, v)));
      ctx.stroke();
      ctx.fillStyle = '#818b9c';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`10^${v.toFixed(1)}`, rx0 - 6, EY(Math.pow(10, v)));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [1, 4, 8, 12].forEach((d) => {
      ctx.fillStyle = '#818b9c';
      ctx.fillText(`d=${d}`, EX(d), ry1 + 8);
    });
    ctx.fillStyle = '#818b9c';
    ctx.fillText('模型复杂度（多项式阶数）→', (rx0 + rx1) / 2, ry1 + 25);

    // current degree vertical line
    ctx.strokeStyle = withAlpha(accent, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(EX(degree), ry0);
    ctx.lineTo(EX(degree), ry1);
    ctx.stroke();
    ctx.setLineDash([]);

    // curves
    const drawCurve = (key: 'trainMSE' | 'testMSE', color: string, dashed: boolean) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.1;
      ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath();
      errByDeg.forEach((e, i) => {
        const px = EX(e.d);
        const py = EY(e[key]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      errByDeg.forEach((e) => {
        ctx.beginPath();
        ctx.arc(EX(e.d), EY(e[key]), e.d === degree ? 4.2 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = e.d === degree ? color : '#0a1019';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });
    };
    drawCurve('trainMSE', '#7ea4ff', true);
    drawCurve('testMSE', accent, false);

    // mini legend
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#7ea4ff';
    ctx.fillText('训练误差', rx0 + 4, ry0 - 20);
    ctx.fillStyle = accent;
    ctx.fillText('测试误差', rx0 + 64, ry0 - 20);
    // callout for current
    const curTest = errByDeg[degree - 1]?.testMSE ?? 0;
    const txt = `d=${degree} 时测试误差 ${curTest >= 10 ? curTest.toExponential(1) : curTest.toFixed(3)}`;
    ctx.font = '600 9.5px "JetBrains Mono Variable", monospace';
    const tw = ctx.measureText(txt).width + 12;
    const bx = clamp(EX(degree) - tw / 2, rx0 + 2, rx1 - tw - 2);
    ctx.fillStyle = 'rgba(8,13,21,0.92)';
    roundRect(ctx, bx, ry0 + 5, tw, 19, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,122,77,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffb08f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + tw / 2, ry0 + 14.5);
  };

  const ref = useCanvas(draw, [degree, lambda, data, fit, errByDeg, showTest]);

  return (
    <LabFrame
      title="过拟合实验室"
      hint="同一组带噪声的数据，用不同复杂度的多项式去拟合，再看它在“没见过的数据”上表现如何。拖高复杂度，然后紧盯测试误差。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box fit-box" style={{ height: 470 }}>
            <div className="fit-inner">
              <canvas ref={ref} aria-label="多项式拟合曲线与复杂度误差曲线" />
            </div>
          </div>
          <div className={`gd-status ${status.startsWith('过拟合') ? 'is-bad' : status.startsWith('状态不错') ? 'is-good' : ''}`}>
            <span className="gd-status-dot" />
            {status}
          </div>
          <div className="lab-note">
            <b>怎么读：</b>实心点是训练样本，空心点是测试样本；白色虚线是真实规律。右侧图里，蓝色虚线是训练误差，橙色实线是测试误差——两条线开始“分叉”的地方，就是过拟合开始的地方。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">一键场景</div>
            <div className="chip-row">
              {presets.map((p) => (
                <button
                  type="button"
                  key={p.label}
                  className={`lab-chip ${degree === p.degree && lambda === p.lambda && nTrain === p.nTrain ? 'is-active' : ''}`}
                  onClick={() => applyPreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <LabBtn onClick={() => setSeed((s) => s + 1)}>
              <Shuffle size={13} /> 换一批数据
            </LabBtn>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">模型复杂度 · 让它更“聪明”还是更死记</div>
            <LabSlider label="多项式阶数 d（越高越灵活）" value={degree} min={1} max={DEG_MAX} step={1} onChange={setDegree} format={(v) => `${v} 阶`} />
            <LabSlider label="L2 正则化强度 λ（越大越克制）" value={lambda} min={0} max={1.2} step={0.02} onChange={setLambda} format={(v) => v.toFixed(2)} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">数据条件</div>
            <LabSlider label="训练样本数量" value={nTrain} min={8} max={48} step={1} onChange={setNTrain} format={(v) => `${v} 个`} />
            <LabSlider label="数据噪声（标签抖动幅度）" value={noise} min={0} max={0.35} step={0.01} onChange={setNoise} format={(v) => v.toFixed(2)} />
            <LabToggle label="显示测试样本（空心蓝点）" checked={showTest} onChange={setShowTest} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">误差读数</div>
            <div className="stat-grid cols-3">
              <StatTile label="训练误差" value={fit.trainMSE >= 10 ? fit.trainMSE.toExponential(1) : fit.trainMSE.toFixed(3)} />
              <StatTile label="测试误差" value={fit.testMSE >= 10 ? fit.testMSE.toExponential(1) : fit.testMSE.toFixed(3)} accent />
              <StatTile label="测试 / 训练" value={ratio >= 100 ? '>100×' : `${ratio.toFixed(1)}×`} />
            </div>
            <LabNote>
              <b>先试“过拟合”，再点“正则化救场”：</b>同一个 12 阶模型，只是加了 λ 惩罚大系数，曲线立刻不那么疯了。最后点“多给点数据”，看看数据量本身的威力。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
