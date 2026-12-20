import { useMemo, useState } from 'react';
import { Scissors, Info } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type BlockKey = 'system' | 'tools' | 'docs' | 'history' | 'question' | 'reserve';

const BLOCKS: Record<BlockKey, { label: string; short: string; color: string; desc: string }> = {
  system: { label: '系统提示', short: '系统', color: '#9aa6bb', desc: '角色、规则与安全边界' },
  tools: { label: '工具定义', short: '工具', color: '#7ea4ff', desc: '可用函数与参数格式' },
  docs: { label: '检索资料 / 长文档', short: '资料', color: '#3fd7c4', desc: 'RAG 片段、文件、网页' },
  history: { label: '对话历史', short: '历史', color: '#f1cf5a', desc: '之前的聊天记录' },
  question: { label: '当前问题', short: '问题', color: '#ff8a5c', desc: '用户在这一轮说的话' },
  reserve: { label: '预留输出空间', short: '输出', color: '#c4f26b', desc: '留给模型写回答的余量' },
};

const WINDOWS = [4096, 8192, 32000, 128000];
const WIN_LABEL = ['4K', '8K', '32K', '128K'];
const KEEP_ORDER: BlockKey[] = ['system', 'question', 'reserve', 'tools', 'docs', 'history'];
const DROP_HINT: Record<BlockKey, string> = {
  system: '系统提示被截断，规则会丢——很危险',
  tools: '靠后的工具定义丢失，模型可能不会调某些工具',
  docs: '相关性最低的资料片段被丢弃',
  history: '最早的对话被截掉，模型会“忘记”前面聊过什么',
  question: '当前问题被截断，答非所问',
  reserve: '输出空间不够，回答可能写一半被强制截断',
};

const MAX_FOR: Record<BlockKey, (W: number) => number> = {
  system: (W) => Math.min(W, 4000),
  tools: (W) => Math.min(W, 16000),
  docs: (W) => W,
  history: (W) => W,
  question: (W) => Math.min(W, 2000),
  reserve: (W) => Math.min(W, 16000),
};
const STEP_FOR: Record<BlockKey, number> = { system: 100, tools: 250, docs: 1000, history: 500, question: 50, reserve: 250 };

const SCENARIOS: { label: string; wIdx: number; blocks: Record<BlockKey, number>; needle: number; note: string }[] = [
  {
    label: '客服机器人',
    wIdx: 1,
    blocks: { system: 500, tools: 1500, docs: 2000, history: 2500, question: 200, reserve: 800 },
    needle: 42,
    note: '8K 窗口的客服：规则 + 工具说明 + 少量知识库 + 几轮历史，刚刚好放得下。',
  },
  {
    label: '代码助手',
    wIdx: 2,
    blocks: { system: 800, tools: 4000, docs: 12000, history: 9000, question: 300, reserve: 3000 },
    needle: 55,
    note: '32K 窗口：工具定义和代码上下文都很占地方；把资料再拖大一点就会挤掉历史。',
  },
  {
    label: '长文档问答',
    wIdx: 2,
    blocks: { system: 400, tools: 250, docs: 28000, history: 500, question: 200, reserve: 1500 },
    needle: 50,
    note: '32K 几乎全给了文档：关键信息如果藏在文档中间，模型反而容易漏掉——试试“Lost in the Middle”。',
  },
  {
    label: '128K 大海捞针',
    wIdx: 3,
    blocks: { system: 600, tools: 500, docs: 100000, history: 20000, question: 100, reserve: 4000 },
    needle: 50,
    note: '窗口大了 4 倍，但“能塞进去”不等于“都能用好”：中间位置的信息仍然最容易被忽略。',
  },
];

function fmtTok(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K`;
  return String(Math.round(n));
}

function recallAt(p: number, optimized: boolean) {
  if (optimized) return 0.9 - 0.15 * Math.exp(-Math.pow((p - 50) / 26, 2));
  return 0.5 + 0.48 * Math.pow(Math.abs(p - 50) / 50, 1.35);
}

export default function Lab26Context() {
  const [wIdx, setWIdx] = useState(2);
  const [blocks, setBlocks] = useState<Record<BlockKey, number>>({ ...SCENARIOS[1].blocks });
  const [needle, setNeedle] = useState(50);
  const [optimized, setOptimized] = useState(false);
  const [scenarioNote, setScenarioNote] = useState(SCENARIOS[1].note);

  const W = WINDOWS[wIdx];

  const applyScenario = (sc: (typeof SCENARIOS)[number]) => {
    setWIdx(sc.wIdx);
    setBlocks({ ...sc.blocks });
    setNeedle(sc.needle);
    setOptimized(false);
    setScenarioNote(sc.note);
  };

  const changeWindow = (idx: number) => {
    setWIdx(idx);
    const w = WINDOWS[idx];
    setBlocks((prev) => {
      const next = { ...prev };
      (Object.keys(BLOCKS) as BlockKey[]).forEach((k) => {
        next[k] = Math.min(next[k], MAX_FOR[k](w));
      });
      return next;
    });
    setScenarioNote('手动调整窗口大小后，各块内容会自动裁剪到新上限；继续拖动滑块可以制造“爆窗”。');
  };

  const reset = () => {
    setWIdx(2);
    setBlocks({ ...SCENARIOS[1].blocks });
    setNeedle(50);
    setOptimized(false);
    setScenarioNote(SCENARIOS[1].note);
  };
  useLabReset(reset);

  const { kept, dropped, free, used, requested, truncated } = useMemo(() => {
    let rem = W;
    const k = {} as Record<BlockKey, number>;
    const d = {} as Record<BlockKey, number>;
    KEEP_ORDER.forEach((key) => {
      const req = blocks[key];
      const take = Math.min(req, rem);
      k[key] = take;
      d[key] = req - take;
      rem -= take;
    });
    const usedSum = (Object.keys(k) as BlockKey[]).reduce((a, x) => a + k[x], 0);
    const reqSum = (Object.keys(blocks) as BlockKey[]).reduce((a, x) => a + blocks[x], 0);
    return { kept: k, dropped: d, free: rem, used: usedSum, requested: reqSum, truncated: reqSum - usedSum };
  }, [blocks, W]);

  const recall = recallAt(needle, optimized);
  const recallBase = recallAt(needle, false);
  const recallOpt = recallAt(needle, true);

  const chartRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);
      const padL = 42;
      const padR = 16;
      const padT = 28;
      const plotH = h - padT - 62;
      const pw = w - padL - padR;
      const yMin = 0.4;
      const yMax = 1.02;
      const X = (p: number) => padL + (p / 100) * pw;
      const Y = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

      // grid
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.lineWidth = 1;
      [0.5, 0.6, 0.7, 0.8, 0.9, 1.0].forEach((v) => {
        ctx.beginPath();
        ctx.moveTo(padL, Y(v));
        ctx.lineTo(w - padR, Y(v));
        ctx.stroke();
        ctx.fillStyle = '#818b9c';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.round(v * 100)}%`, padL - 6, Y(v));
      });
      [0, 25, 50, 75, 100].forEach((p) => {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#818b9c';
        ctx.fillText(`${p}%`, X(p), padT + plotH + 7);
      });
      ctx.fillStyle = '#818b9c';
      ctx.fillText('关键信息在上下文中的位置（0% 开头 → 100% 结尾）', padL + pw / 2, padT + plotH + 20);

      // U-shaped shaded heat strip at bottom
      const stripY = h - 19;
      const cells = 100;
      const cw = pw / cells;
      for (let i = 0; i < cells; i++) {
        const p = i + 0.5;
        const r = recallAt(p, optimized);
        const t = clamp((r - 0.5) / 0.5, 0, 1);
        ctx.fillStyle = withAlpha(t < 0.45 ? '#5b8bff' : t < 0.75 ? '#f1cf5a' : '#3fd7c4', 0.25 + t * 0.7);
        ctx.fillRect(padL + i * cw, stripY, cw + 0.4, 9);
      }
      // needle in strip
      const nx = X(needle);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(nx - 1.5, stripY - 4, 3, 17);

      // inactive curve
      const drawCurve = (opt: boolean, color: string, width: number, dashed: boolean) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dashed ? [5, 4] : []);
        ctx.beginPath();
        for (let i = 0; i <= 100; i++) {
          const x = X(i);
          const y = Y(recallAt(i, opt));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };
      drawCurve(!optimized, withAlpha('#9aa6bb', 0.35), 1.6, true);
      drawCurve(optimized, '#ff8a5c', 2.6, false);

      // legend
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = optimized ? '#9aa6bb' : '#ff8a5c';
      ctx.fillText('— 标准模型（U 形）', padL, 8);
      ctx.fillStyle = optimized ? '#ff8a5c' : '#9aa6bb';
      ctx.fillText('--- 长上下文优化后', padL + 138, 8);

      // current marker
      const my = Y(recall);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(nx, padT);
      ctx.lineTo(nx, stripY - 4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.save();
      ctx.shadowColor = '#ff8a5c';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(nx, my, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#ff8a5c';
      ctx.lineWidth = 3;
      ctx.stroke();

      // label
      const txt = `放在 ${Math.round(needle)}% 处 → 召回约 ${(recall * 100).toFixed(0)}%`;
      ctx.font = '600 10px "Noto Sans SC Variable", sans-serif';
      const tw = ctx.measureText(txt).width + 14;
      const lx = clamp(nx - tw / 2, padL, w - padR - tw);
      const ly = clamp(my - 28, padT + 2, padT + plotH - 22);
      ctx.fillStyle = 'rgba(8,13,21,0.94)';
      roundRect(ctx, lx, ly, tw, 21, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,138,92,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#ffd2bb';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, lx + tw / 2, ly + 11);
    },
    [needle, optimized],
  );

  return (
    <LabFrame
      title="上下文窗口预算规划台"
      hint="上下文窗口是模型一次能看的“工作台”。往里面放系统提示、工具、资料、历史和问题，超出窗口就会截断；再拖一拖“关键信息的位置”，体验著名的 Lost in the Middle。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="panel ctx-panel">
            <div className="panel-title">
              <span>① 上下文窗口装箱 · 共 {fmtTok(W)} tokens</span>
              <b>
                已用 {fmtTok(used)} / {fmtTok(W)} · 剩 {fmtTok(free)}
              </b>
            </div>
            <div className="ctx-bar" role="img" aria-label="上下文窗口预算堆叠条">
              {(Object.keys(BLOCKS) as BlockKey[]).map((key) => {
                const pct = (kept[key] / W) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={key}
                    className="ctx-seg"
                    style={{ width: `${pct}%`, background: BLOCKS[key].color }}
                    title={`${BLOCKS[key].label}：${fmtTok(kept[key])} tokens（${pct.toFixed(1)}%）`}
                  >
                    {pct > 5 && (
                      <span>
                        {BLOCKS[key].short} {fmtTok(kept[key])}
                      </span>
                    )}
                  </div>
                );
              })}
              {free > 0 && (
                <div className="ctx-seg is-free" style={{ width: `${(free / W) * 100}%` }} title={`空闲：${fmtTok(free)} tokens`}>
                  {(free / W) * 100 > 8 && <span>空闲 {fmtTok(free)}</span>}
                </div>
              )}
            </div>
            <div className="ctx-legend">
              {(Object.keys(BLOCKS) as BlockKey[]).map((k) => (
                <span key={k}>
                  <i style={{ background: BLOCKS[k].color }} />
                  {BLOCKS[k].label}
                  <em>{BLOCKS[k].desc}</em>
                </span>
              ))}
            </div>
            {truncated > 0 ? (
              <div className="ctx-alert">
                <Scissors size={15} />
                <div>
                  <b>超出窗口 {fmtTok(truncated)} tokens，以下内容被截断：</b>
                  <div className="ctx-drop-list">
                    {(Object.keys(BLOCKS) as BlockKey[])
                      .filter((k) => dropped[k] > 0)
                      .map((k) => (
                        <span key={k}>
                          {BLOCKS[k].label} −{fmtTok(dropped[k])}（{DROP_HINT[k]}）
                        </span>
                      ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="ctx-ok">
                <Info size={14} /> 所有内容都放得下。还可以剩余 {fmtTok(free)} tokens 给额外的资料或更长的回答。
              </div>
            )}
            <div className="stat-grid cols-4">
              <StatTile label="窗口大小" value={`${WIN_LABEL[wIdx]} · ${fmtTok(W)}`} />
              <StatTile label="申请放入总量" value={requested.toLocaleString()} />
              <StatTile label="实际保留" value={used.toLocaleString()} accent />
              <StatTile label="被截断" value={truncated.toLocaleString()} sub={truncated > 0 ? '提升窗口或精简内容' : '没有溢出'} />
            </div>
            <div className="lab-note">
              <b>截断顺序（越靠后越先被牺牲）：</b>系统提示 → 当前问题 → 预留输出 → 工具定义 → 检索资料 → 对话历史（最早的历史最先丢）。
              这是常见的工程启发式：规则和问题必须保住，旧历史最可牺牲；但真正该丢什么，取决于你的应用。
            </div>
          </div>

          <div className="panel ctx-panel">
            <div className="panel-title">
              <span>② Lost in the Middle · 关键信息放哪儿最容易被找到？</span>
              <b>示意曲线 · 基于长上下文“大海捞针”研究结论</b>
            </div>
            <div className="ctx-chart">
              <canvas ref={chartRef} aria-label="Lost in the Middle 召回率随位置变化曲线" />
            </div>
            <div className="ctx-needle-ctrl">
              <LabSlider
                label="把“钥匙句”放在上下文的哪个位置"
                value={needle}
                min={2}
                max={98}
                step={1}
                onChange={setNeedle}
                format={(v) => `${v}%`}
              />
              <div className="chip-row">
                <button type="button" className={`lab-chip ${needle < 15 ? 'is-active' : ''}`} onClick={() => setNeedle(6)}>放开头</button>
                <button type="button" className={`lab-chip ${needle > 40 && needle < 60 ? 'is-active' : ''}`} onClick={() => setNeedle(50)}>正中间</button>
                <button type="button" className={`lab-chip ${needle > 85 ? 'is-active' : ''}`} onClick={() => setNeedle(94)}>放结尾</button>
              </div>
              <LabToggle label="改用长上下文优化模型（位置插值 / 更好训练数据）" checked={optimized} onChange={setOptimized} />
            </div>
            <div className="stat-grid cols-3">
              <StatTile label="此位置预估召回率" value={`${(recall * 100).toFixed(0)}%`} accent sub={`标准模型 ${(recallBase * 100).toFixed(0)}%`} />
              <StatTile label="优化后" value={`${(recallOpt * 100).toFixed(0)}%`} sub="U 形变浅，但没完全消失" />
              <StatTile label="最高与最低差" value={`${Math.round((Math.max(recallBase, recallOpt) - Math.min(...[recallAt(needle, false), recallAt(needle, true)])) * 100)} 个百分点`} sub="同样内容、不同位置" />
            </div>
            <div className="lab-note">
              <b>怎么用：</b>把关键信息放开头和结尾各看一次召回率，再拖到正中间——同样一句话，藏在中间时模型最容易“视而不见”。
              实用技巧：重要指令放开头或结尾、在结尾重复问题、把长资料先摘要再放进上下文。
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">上下文窗口大小</div>
            <LabSegmented
              options={WIN_LABEL.map((l, i) => ({ value: String(i), label: l }))}
              value={String(wIdx)}
              onChange={(v) => changeWindow(Number(v))}
            />
            <div className="lab-note">窗口越大能装越多，但注意力计算按长度平方增长、KV Cache 线性膨胀，价格也更贵（第 19 章）。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">常见场景 · 一键装箱</div>
            <div className="chip-row">
              {SCENARIOS.map((sc) => (
                <button
                  type="button"
                  key={sc.label}
                  className={`lab-chip ${wIdx === sc.wIdx && blocks.docs === sc.blocks.docs && blocks.history === sc.blocks.history ? 'is-active' : ''}`}
                  onClick={() => applyScenario(sc)}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            <div className="lab-note">{scenarioNote}</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">往窗口里塞东西 · 拖动制造“爆窗”</div>
            {(Object.keys(BLOCKS) as BlockKey[]).map((key) => (
              <div className="ctx-ctrl-row" key={key}>
                <LabSlider
                  label={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <i style={{ width: 7, height: 7, borderRadius: 2, background: BLOCKS[key].color, display: 'inline-block' }} />
                      {BLOCKS[key].label}
                    </span>
                  }
                  value={Math.min(blocks[key], MAX_FOR[key](W))}
                  min={key === 'question' ? 50 : key === 'system' ? 100 : 0}
                  max={MAX_FOR[key](W)}
                  step={STEP_FOR[key]}
                  onChange={(v) => {
                    setBlocks((prev) => ({ ...prev, [key]: v }));
                    setScenarioNote('正在手动调整预算：超出窗口的部分会被截断，看上方哪些内容先被牺牲。');
                  }}
                  format={(v) => `${fmtTok(v)}`}
                />
                {dropped[key] > 0 && (
                  <span className="ctx-ctrl-drop">被截断 {fmtTok(dropped[key])}</span>
                )}
              </div>
            ))}
            <LabNote>
              <b>上下文不是免费的：</b>每一轮对话，整段上下文都要重新送进模型（Prefill）。把 10 万字文档塞进去之前，先问自己：真的需要全部原文吗？
              能不能先检索（第 27 章）、摘要，或把关键结论放在结尾再问一遍？
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
