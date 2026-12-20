import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type KVMode = 'mha' | 'gqa' | 'mqa';
type DType = 'fp16' | 'int8';

const QUERY_HEADS = 32;
const HEAD_DIM = 128;
const KV_HEADS: Record<KVMode, number> = { mha: 32, gqa: 8, mqa: 1 };
const KV_LABEL: Record<KVMode, string> = { mha: 'MHA · 32 个 KV 头', gqa: 'GQA · 8 个 KV 头', mqa: 'MQA · 1 个 KV 头' };
const MODE_NOTE: Record<KVMode, string> = {
  mha: '多头注意力：32 个查询头各自拥有独立的 K、V，表达力最强，缓存也最大。',
  gqa: '分组查询注意力：32 个查询头分成 8 组，每组共享一份 K、V。缓存直接省 4 倍，效果几乎不掉。',
  mqa: '多查询注意力：所有 32 个查询头共享同一份 K、V，缓存只有 1/32，但效果可能略降。',
};

function fmtBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export default function Lab19KVCache() {
  const [P, setP] = useState(64);
  const [G, setG] = useState(12);
  const [L, setL] = useState(32);
  const [kvMode, setKvMode] = useState<KVMode>('mha');
  const [dtype, setDtype] = useState<DType>('fp16');
  const [useCache, setUseCache] = useState(true);
  const [s, setS] = useState(0);
  const [playing, setPlaying] = useState(false);

  const bytesPer = dtype === 'fp16' ? 2 : 1;
  const kvHeads = KV_HEADS[kvMode];
  const perTokenBytes = 2 * L * kvHeads * HEAD_DIM * bytesPer;
  const curTokens = P + s;
  const curBytes = perTokenBytes * curTokens;
  const finalBytes = perTokenBytes * (P + G);
  const totalWith = P + G;
  const totalWithout = G * P + (G * (G + 1)) / 2;
  const speedup = totalWithout / totalWith;

  useEffect(() => {
    setS(0);
    setPlaying(false);
  }, [P, G, L, kvMode, dtype, useCache]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setS((v) => Math.min(G, v + 1)), 330);
    return () => clearInterval(id);
  }, [playing, G]);

  useEffect(() => {
    if (playing && s >= G) setPlaying(false);
  }, [playing, s, G]);

  const reset = () => {
    setP(64);
    setG(12);
    setL(32);
    setKvMode('mha');
    setDtype('fp16');
    setUseCache(true);
    setS(0);
    setPlaying(false);
  };
  useLabReset(reset);

  const presets = [
    { label: '短对话', P: 64, G: 12, L: 32, kv: 'mha' as KVMode, dt: 'fp16' as DType },
    { label: '长文档 GQA', P: 256, G: 24, L: 32, kv: 'gqa' as KVMode, dt: 'fp16' as DType },
    { label: '超长 MHA', P: 512, G: 24, L: 32, kv: 'mha' as KVMode, dt: 'fp16' as DType },
    { label: 'INT8 缓存', P: 256, G: 24, L: 32, kv: 'mha' as KVMode, dt: 'int8' as DType },
  ];
  const applyPreset = (p: (typeof presets)[number]) => {
    setP(p.P);
    setG(p.G);
    setL(p.L);
    setKvMode(p.kv);
    setDtype(p.dt);
    setUseCache(true);
  };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const accent = '#ff8a5c';
    const blue = '#4f7dff';
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    const leftW = w * 0.6;
    const total = P + G;

    // ===== token strip =====
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('Token 序列（提示词 + 已生成）', 16, 12);
    ctx.textAlign = 'right';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText(`提示词 ${P} 个  +  已生成 ${s} / ${G} 个 = ${curTokens} 个`, leftW - 12, 12);

    const stripX = 18;
    const stripW = leftW - 32;
    const stripY = 34;
    const stripH = 24;
    const colW = stripW / total;
    const bw = Math.max(1, colW - 0.6);
    ctx.fillStyle = 'rgba(243,240,230,0.04)';
    roundRect(ctx, stripX, stripY, stripW, stripH, 6);
    ctx.fill();
    // prompt
    ctx.fillStyle = withAlpha(blue, 0.78);
    ctx.fillRect(stripX, stripY + 3, P * colW, stripH - 6);
    // generated
    if (s > 0) {
      ctx.fillStyle = withAlpha(accent, 0.92);
      ctx.fillRect(stripX + P * colW, stripY + 3, s * colW, stripH - 6);
      // newest token marker
      const nx = stripX + (P + s) * colW;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(nx - Math.max(1.5, colW), stripY - 2, Math.max(1.5, colW), stripH + 4);
    }
    // split marker
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(stripX + P * colW, stripY - 4);
    ctx.lineTo(stripX + P * colW, stripY + stripH + 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // no-cache sweep
    if (!useCache) {
      const sweepX = stripX + ((t * 0.35) % 1) * stripW;
      const grd = ctx.createLinearGradient(sweepX - 24, 0, sweepX + 24, 0);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.5, 'rgba(255,255,255,0.5)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(sweepX - 24, stripY + 2, 48, stripH - 4);
    }

    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = withAlpha(blue, 0.95);
    ctx.fillText(`提示词 prefill：${useCache ? '一次算好，全部存下' : '每一步都要重新投影'}`, stripX, stripY + stripH + 7);
    ctx.textAlign = 'right';
    ctx.fillStyle = withAlpha(accent, 0.95);
    ctx.fillText('逐词追加 →', stripX + stripW, stripY + stripH + 7);

    // ===== cache grid / empty =====
    const gridTop = 108;
    const gridBottom = h - 30;
    const labelW = 78;
    const gridX = 16 + labelW;
    const gridW = leftW - 30 - labelW;
    const blockW = (gridW - 16) / 2;
    const rowH = Math.min(11, (gridBottom - gridTop - 26) / L);
    const gridH = rowH * L;
    const startY = gridTop + 22;

    if (useCache) {
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#c0c5cf';
      ctx.textAlign = 'left';
      ctx.fillText(`KV Cache · ${L} 层 × K/V 两张表`, 16, gridTop - 2);
      ctx.textAlign = 'right';
      ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#818b9c';
      ctx.fillText('亮色 = 已缓存的 token', leftW - 12, gridTop - 1);

      // headers K / V
      ctx.textAlign = 'center';
      ctx.font = '700 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#9db8ff';
      ctx.fillText('K（键）', gridX + blockW / 2, startY - 16);
      ctx.fillStyle = '#ffe0a8';
      ctx.fillText('V（值）', gridX + blockW + 16 + blockW / 2, startY - 16);

      for (let l = 0; l < L; l++) {
        const y = startY + l * rowH;
        const rh = Math.max(2.2, rowH - 1.4);
        // row label sparse
        if (l === 0 || l === L - 1 || l === Math.floor(L / 2)) {
          ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
          ctx.fillStyle = '#6f7b8e';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(`Layer ${l + 1}`, gridX - 8, y + rh / 2);
        }
        // background slots
        ctx.fillStyle = 'rgba(243,240,230,0.035)';
        ctx.fillRect(gridX, y, blockW, rh);
        ctx.fillRect(gridX + blockW + 16, y, blockW, rh);
        // prompt fill
        ctx.fillStyle = withAlpha(blue, 0.55 + 0.18 * (l / Math.max(1, L - 1)));
        ctx.fillRect(gridX, y, P * (blockW / total), rh);
        ctx.fillStyle = withAlpha('#3fd7c4', 0.5 + 0.18 * (l / Math.max(1, L - 1)));
        ctx.fillRect(gridX + blockW + 16, y, P * (blockW / total), rh);
        // generated fill
        if (s > 0) {
          const gx = P * (blockW / total);
          const gw = s * (blockW / total);
          ctx.fillStyle = withAlpha(accent, 0.92);
          ctx.fillRect(gridX + gx, y, gw, rh);
          ctx.fillStyle = withAlpha('#f1cf5a', 0.92);
          ctx.fillRect(gridX + blockW + 16 + gx, y, gw, rh);
          // pulse newest token column
          const px = gridX + (P + s) * (blockW / total);
          const px2 = gridX + blockW + 16 + (P + s) * (blockW / total);
          const glow = 0.4 + 0.55 * (0.5 + 0.5 * Math.sin(t * 6));
          ctx.fillStyle = withAlpha('#ffffff', glow);
          ctx.fillRect(px - Math.max(1.2, colW * 0.5), y, Math.max(1.2, colW * 0.5), rh);
          ctx.fillRect(px2 - Math.max(1.2, colW * 0.5), y, Math.max(1.2, colW * 0.5), rh);
        }
        // boundary marker
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gridX + P * (blockW / total), y - 0.5);
        ctx.lineTo(gridX + P * (blockW / total), y + rh + 0.5);
        ctx.moveTo(gridX + blockW + 16 + P * (blockW / total), y - 0.5);
        ctx.lineTo(gridX + blockW + 16 + P * (blockW / total), y + rh + 0.5);
        ctx.stroke();
      }
      // memory strip below
      const by = startY + gridH + 10;
      ctx.fillStyle = '#c0c5cf';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`共缓存 ${curTokens} 个 token × ${L} 层 × K,V 两份`, 16, by);
      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      ctx.fillText(fmtBytes(curBytes), leftW - 12, by);
    } else {
      // empty ghost area
      const boxY = gridTop + 26;
      const boxH = 150;
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(243,240,230,0.2)';
      ctx.fillStyle = 'rgba(243,240,230,0.025)';
      roundRect(ctx, 18, boxY, leftW - 34, boxH, 14);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#c0c5cf';
      ctx.font = '600 14px "Noto Sans SC Variable", sans-serif';
      ctx.fillText('没有保存任何 K / V', leftW / 2, boxY + boxH / 2 - 16);
      ctx.fillStyle = '#818b9c';
      ctx.font = '500 11px "Noto Sans SC Variable", sans-serif';
      ctx.fillText('于是每生成 1 个新 token，都要把前面全部 token 重新投影一遍', leftW / 2, boxY + boxH / 2 + 12);
      ctx.fillStyle = accent;
      ctx.font = '600 10.5px "JetBrains Mono Variable", monospace';
      ctx.fillText(`下一步（第 ${Math.min(G, s + 1)} 步）需要重算 ${P + Math.min(G, s + 1)} 个 token`, leftW / 2, boxY + boxH / 2 + 40);
      ctx.restore();

      // recompute load bars
      const barX = 24;
      const barY = boxY + boxH + 34;
      const barW = leftW - 46;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#c0c5cf';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillText('为什么慢：每一步的计算量随已生成长度线性增长', barX, barY - 18);
      for (let j = 1; j <= Math.min(G, 10); j++) {
        const bh = 10 + ((P + j) / (P + Math.min(G, 10))) * 80;
        const x = barX + (j - 1) * ((barW - 12) / Math.min(G, 10));
        const bwid = Math.max(6, (barW - 12) / Math.min(G, 10) - 8);
        ctx.fillStyle = j <= s ? withAlpha(blue, 0.85) : withAlpha(blue, 0.28);
        roundRect(ctx, x, barY + 100 - bh, bwid, bh, 4);
        ctx.fill();
      }
      ctx.fillStyle = '#818b9c';
      ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
      ctx.fillText('第 1 步', barX, barY + 106);
      ctx.textAlign = 'right';
      ctx.fillText(`第 ${G} 步（示意）`, barX + barW, barY + 106);
    }

    // ===== right panel =====
    const rx0 = leftW + 14;
    const rx1 = w - 18;
    const rw = rx1 - rx0;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('算一笔账 · 整段生成的 KV 投影次数', rx0, 12);

    const barY1 = 38;
    const barH = 18;
    const labelW2 = 58;
    const bx0 = rx0 + labelW2 + 6;
    const bx1 = rx1 - 74;
    const bwTotal = bx1 - bx0;
    const maxCost = totalWithout;

    // with cache
    ctx.font = '500 10.5px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = useCache ? '#c0c5cf' : '#5d6878';
    ctx.fillText('有缓存', rx0 + labelW2, barY1 + barH / 2);
    ctx.fillStyle = 'rgba(243,240,230,0.06)';
    roundRect(ctx, bx0, barY1, bwTotal, barH, 5);
    ctx.fill();
    if (useCache) {
      const wfrac = Math.max(0.025, totalWith / maxCost);
      const grd = ctx.createLinearGradient(bx0, 0, bx0 + bwTotal * wfrac, 0);
      grd.addColorStop(0, '#ffb347');
      grd.addColorStop(1, accent);
      ctx.fillStyle = grd;
      roundRect(ctx, bx0, barY1, Math.max(8, bwTotal * wfrac), barH, 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(totalWith.toLocaleString(), bx0 + Math.max(8, bwTotal * wfrac) + 7, barY1 + barH / 2);
    } else {
      ctx.fillStyle = '#5d6878';
      ctx.font = '600 10px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('未启用', bx0 + 8, barY1 + barH / 2);
    }

    // without cache
    const barY2 = barY1 + 26;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '500 10.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('无缓存', rx0 + labelW2, barY2 + barH / 2);
    const grd2 = ctx.createLinearGradient(bx0, 0, bx1, 0);
    grd2.addColorStop(0, '#3f6bff');
    grd2.addColorStop(1, '#5b8bff');
    ctx.fillStyle = grd2;
    roundRect(ctx, bx0, barY2, bwTotal * Math.max(0.02, 1), barH, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(totalWithout.toLocaleString(), bx0 + bwTotal + 7, barY2 + barH / 2);

    // speedup badge
    const by3 = barY2 + barH + 12;
    ctx.textAlign = 'left';
    ctx.font = '600 10.5px "Noto Sans SC Variable", sans-serif';
    if (useCache) {
      const label = `少做 ${(totalWithout - totalWith).toLocaleString()} 次投影 · 约 ${speedup.toFixed(1)}× 省`;
      ctx.font = '600 11px "Noto Sans SC Variable", sans-serif';
      const tw = ctx.measureText(label).width + 20;
      ctx.fillStyle = withAlpha(accent, 0.15);
      roundRect(ctx, rx0, by3, tw, 24, 8);
      ctx.fill();
      ctx.strokeStyle = withAlpha(accent, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#ffd2bb';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, rx0 + 10, by3 + 12.5);
    } else {
      ctx.fillStyle = '#5d6878';
      ctx.textBaseline = 'middle';
      ctx.fillText('开启 KV Cache，立刻看到省下多少计算', rx0, by3 + 12);
    }

    // per-step chart
    const chartY0 = 190;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#c0c5cf';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillText('每一步要处理的 token 数', rx0, chartY0 - 24);
    // legend
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7ea4ff';
    ctx.fillText('■ 无缓存', rx1 - 74, chartY0 - 24);
    ctx.fillStyle = accent;
    ctx.fillText('■ 有缓存', rx1, chartY0 - 24);

    const chH = 82;
    const chX0 = rx0 + 4;
    const chX1 = rx1 - 4;
    const chY1 = chartY0 + chH;
    ctx.strokeStyle = 'rgba(243,240,230,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chX0, chY1);
    ctx.lineTo(chX1, chY1);
    ctx.stroke();
    const colW2 = (chX1 - chX0) / G;
    for (let j = 1; j <= G; j++) {
      const x = chX0 + (j - 1) * colW2;
      if (j === s) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, chartY0, colW2, chH);
      }
      const wo = (P + j) / (P + G);
      const barW2 = Math.max(1.5, colW2 * 0.34);
      // without cache
      ctx.fillStyle = j <= s ? withAlpha('#5b8bff', 0.9) : withAlpha('#5b8bff', 0.38);
      ctx.fillRect(x + colW2 * 0.12, chY1 - wo * chH, barW2, wo * chH);
      if (useCache) {
        const hc = Math.max(2, (1 / (P + G)) * chH);
        ctx.fillStyle = j <= s ? accent : withAlpha(accent, 0.38);
        ctx.fillRect(x + colW2 * 0.52, chY1 - hc, barW2, hc);
      }
    }
    ctx.fillStyle = '#6f7b8e';
    ctx.font = '500 8.5px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('1', chX0, chY1 + 5);
    ctx.textAlign = 'center';
    ctx.fillText('生成步数 →', (chX0 + chX1) / 2, chY1 + 5);
    ctx.textAlign = 'right';
    ctx.fillText(String(G), chX1, chY1 + 5);

    // memory card
    const memY = 300;
    ctx.fillStyle = 'rgba(243,240,230,0.04)';
    roundRect(ctx, rx0, memY, rw, 86, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(243,240,230,0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('当前 KV Cache 显存（batch = 1）', rx0 + 12, memY + 10);
    ctx.font = '700 25px "Space Grotesk Variable", sans-serif';
    ctx.fillStyle = useCache ? '#ffffff' : '#5d6878';
    ctx.fillText(useCache ? fmtBytes(curBytes) : '0 B', rx0 + 12, memY + 24);
    ctx.textAlign = 'right';
    ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText(`满额（P+G=${P + G}）`, rx1 - 12, memY + 12);
    ctx.font = '600 13px "Space Grotesk Variable", sans-serif';
    ctx.fillStyle = useCache ? accent : '#5d6878';
    ctx.fillText(useCache ? fmtBytes(finalBytes) : '0 B', rx1 - 12, memY + 28);
    ctx.font = '500 9.5px "Source Han Sans SC", "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText(`每 token ${fmtBytes(perTokenBytes)}`, rx1 - 12, memY + 50);
    // progress bar
    const pbX = rx0 + 12;
    const pbW = rw - 24;
    ctx.fillStyle = 'rgba(243,240,230,0.1)';
    roundRect(ctx, pbX, memY + 68, pbW, 5, 3);
    ctx.fill();
    if (useCache) {
      ctx.fillStyle = accent;
      roundRect(ctx, pbX, memY + 68, Math.max(4, (curTokens / (P + G)) * pbW), 5, 3);
      ctx.fill();
    }

    // formula notes
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = '#818b9c';
    ctx.fillText('缓存公式：2（K 和 V）× 层数 × KV头数 × 头维度 × token 数 × 每数字节数', rx0, memY + 98);
    ctx.fillStyle = '#6f7b8e';
    ctx.fillText('关键：它随上下文长度线性增长，并与层数、KV 头数、数值精度成正比。', rx0, memY + 114);
  };

  const ref = useCanvas(draw, [P, G, L, kvMode, dtype, useCache, s], true);

  return (
    <LabFrame
      title="KV Cache 显存账本"
      hint="按“开始生成”，看缓存一列列被填满；关掉 KV Cache 对比总计算量，再切换 MHA / GQA / MQA 和 FP16 / INT8，看显存怎样成倍变化。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box kv-box" style={{ height: 486 }}>
            <div className="kv-inner">
              <canvas ref={ref} aria-label="KV Cache 显存与计算量实时可视化" />
            </div>
          </div>
          <div className="lab-note">
            <b>为什么会“越聊越慢”？</b>大模型是逐词生成的：每吐出一个新词，都要把它之前所有词的 K、V 留到下一步继续用。
            KV Cache 就是用显存换时间——没有它，生成第 100 个词时要把前 100 个词全部重新算一遍；有了它，每步只为新词算一份 K/V。
            但缓存随对话变长线性膨胀，长上下文、大 batch 推理时显存很快被它吃光。
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">场景预设</div>
            <div className="chip-row">
              {presets.map((p) => (
                <button type="button" key={p.label} className="lab-chip" onClick={() => applyPreset(p)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">生成长度与模型规模</div>
            <LabSlider label="提示词长度 P（prefill 一次算好）" value={P} min={16} max={512} step={16} onChange={setP} format={(v) => `${v} token`} />
            <LabSlider label="要生成的 token 数 G" value={G} min={4} max={32} step={1} onChange={setG} format={(v) => `${v} 个`} />
            <LabSlider label="Transformer 层数 L" value={L} min={4} max={48} step={4} onChange={setL} format={(v) => `${v} 层`} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">注意力与存储格式</div>
            <LabSegmented
              label="KV 头数方案（查询头固定 32 个）"
              options={[
                { value: 'mha', label: 'MHA 32' },
                { value: 'gqa', label: 'GQA 8' },
                { value: 'mqa', label: 'MQA 1' },
              ]}
              value={kvMode}
              onChange={setKvMode}
            />
            <div className="lab-note">{MODE_NOTE[kvMode]}</div>
            <LabSegmented
              label="缓存数值精度"
              compact
              options={[
                { value: 'fp16', label: 'FP16（2 字节）' },
                { value: 'int8', label: 'INT8 量化（1 字节）' },
              ]}
              value={dtype}
              onChange={setDtype}
            />
            <LabToggle label="使用 KV Cache（关掉试试！）" checked={useCache} onChange={setUseCache} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">逐词生成演示</div>
            <div className="btn-row">
              <LabBtn variant="primary" onClick={() => { if (s >= G) setS(0); setPlaying((p) => !p); }}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停生成' : s >= G ? '重新生成' : '开始生成'}
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setS((v) => Math.min(G, v + 1)); }} disabled={s >= G}>
                <StepForward size={14} /> 生成 1 步
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setS(0); }}>
                <RotateCcw size={13} /> 回到 prefill
              </LabBtn>
            </div>
            <div className="stat-grid">
              <StatTile label="每 token 缓存" value={fmtBytes(perTokenBytes)} sub={`${L} 层 · ${kvHeads} 个 KV 头 · ${dtype.toUpperCase()}`} />
              <StatTile label="已生成" value={`${s} / ${G}`} />
              <StatTile label="有缓存总投影" value={useCache ? totalWith.toLocaleString() : '未启用'} accent sub={`无缓存要 ${totalWithout.toLocaleString()} 次`} />
              <StatTile label="满额缓存显存" value={fmtBytes(finalBytes)} sub={`${P + G} 个 token`} />
            </div>
            <LabNote>
              <b>真实数字感受一下：</b>Llama-2-7B 有 32 层、32 个 KV 头、每头 128 维，FP16 下每 1000 个 token 的 KV 缓存约 500 MB。
              128K 上下文时光是缓存就超过 60 GB——比模型权重（约 14 GB）还大好几倍。GQA、INT8 量化和 PagedAttention 正是为这件事而生。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
