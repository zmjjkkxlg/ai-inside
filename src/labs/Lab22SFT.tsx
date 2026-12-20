import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, Zap } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type Task = { key: string; label: string; instruction: string; input: string; response: string; base: string };

const TASKS: Task[] = [
  {
    key: 'polite',
    label: '改写更礼貌',
    instruction: '把这句话改得更礼貌',
    input: '把报告发我。',
    response: '麻烦你有空时把报告发给我，谢谢！',
    base: '把报告发我。把报告发我。请尽快。把报告发我！',
  },
  {
    key: 'photo',
    label: '解释光合作用',
    instruction: '用三句话给小学生解释光合作用',
    input: '（不需要额外输入）',
    response: '植物像小厨师，用阳光、水和空气做出自己的食物。这个过程叫光合作用。它还会放出我们呼吸需要的氧气。',
    base: '光合作用练习题：一、选择题（每题 2 分）1. 下列属于光合作用原料的是……',
  },
  {
    key: 'summary',
    label: '总结通知',
    instruction: '总结下面这段话',
    input: '周末市图书馆延长开放到晚上九点，新增自习座位和儿童绘本区。',
    response: '市图书馆周末开放至晚九点，新增自习座位与儿童绘本区。',
    base: '这段话共有 37 个字，包含逗号和句号，主要介绍了图书馆的相关信息。',
  },
  {
    key: 'birthday',
    label: '生日祝福',
    instruction: '写一句给朋友的生日祝福',
    input: '朋友叫小林，喜欢爬山',
    response: '小林，生日快乐！愿新的一岁里，你想爬的山都有人陪，想看的风景都能如愿。',
    base: '生日祝福语大全：1. 祝你生日快乐，万事如意；2. 岁岁平安，年年有今日……',
  },
];

function chunk(text: string): string[] {
  return text.match(/[A-Za-z0-9]+|[\u4e00-\u9fa5]{1,2}|[^\sA-Za-z0-9\u4e00-\u9fa5]/g) ?? [];
}

const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 2.2);

export default function Lab22SFT() {
  const [taskIdx, setTaskIdx] = useState(0);
  const [instruction, setInstruction] = useState(TASKS[0].instruction);
  const [input, setInput] = useState(TASKS[0].input);
  const [response, setResponse] = useState(TASKS[0].response);
  const [epochs, setEpochs] = useState(3);
  const [lrMul, setLrMul] = useState(1);
  const [noise, setNoise] = useState(0.08);
  const [lossMask, setLossMask] = useState(true);
  const [p, setP] = useState(0);
  const [playing, setPlaying] = useState(false);

  const base = TASKS[taskIdx].base;

  // simulated dynamics (all numbers are pedagogical approximations, not real training)
  const maskFactor = lossMask ? 1 : 0.78;
  const followAt = (e: number) => {
    const eff = e * lrMul * (1 - 0.5 * noise);
    return clamp((1 - Math.exp(-0.55 * eff)) * maskFactor * (1 - 0.28 * noise), 0, 1);
  };
  const followFinal = followAt(epochs);
  const followNow = followAt(epochs * p);
  const forgetting = clamp(Math.max(0, epochs - 5) * 0.06 + Math.max(0, lrMul - 1.8) * 0.12, 0, 0.45);
  const generalFinal = clamp(0.86 - forgetting - 0.07 * noise, 0, 1);
  const generalNow = 0.86 - (0.86 - generalFinal) * p;
  const lossMin = 0.32 + noise * 1.2 + (lossMask ? 0 : 0.22);
  const lossAt = (e: number) => lossMin + (3.6 - lossMin) * Math.exp(-0.5 * e * lrMul * (1 - 0.4 * noise));
  const lossNow = lossAt(epochs * p);
  const learned = followNow >= 0.5;

  const promptChunks = useMemo(() => {
    const sys = chunk('你是一个乐于助人的助手。');
    const user = chunk(`指令：${instruction}${input && !input.startsWith('（') ? ' 输入：' + input : ''}`);
    return { sys, user };
  }, [instruction, input]);
  const respChunks = useMemo(() => chunk(response), [response]);
  const promptTokenCount = promptChunks.sys.length + promptChunks.user.length;
  const respTokenCount = respChunks.length;
  const lossTokenShare = lossMask ? respTokenCount / Math.max(1, promptTokenCount + respTokenCount) : 1;

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setP((v) => Math.min(1, v + 0.028)), 55);
    return () => clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (playing && p >= 1) setPlaying(false);
  }, [playing, p]);

  const loadTask = (i: number) => {
    setTaskIdx(i);
    setInstruction(TASKS[i].instruction);
    setInput(TASKS[i].input);
    setResponse(TASKS[i].response);
    setP(0);
    setPlaying(false);
  };

  const reset = () => {
    setTaskIdx(0);
    setInstruction(TASKS[0].instruction);
    setInput(TASKS[0].input);
    setResponse(TASKS[0].response);
    setEpochs(3);
    setLrMul(1);
    setNoise(0.08);
    setLossMask(true);
    setP(0);
    setPlaying(false);
  };
  useLabReset(reset);

  const finishFast = () => {
    setP(1);
    setPlaying(false);
  };

  const chartRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);
      const padL = 40;
      const padR = 16;
      const padT = 28;
      const padB = 28;
      const pw = w - padL - padR;
      const ph = h - padT - padB;
      const ex = (e: number) => padL + (e / Math.max(1, epochs)) * pw;
      const yNorm = (v: number) => padT + ph - v * ph;

      // grid
      ctx.font = '500 9px "JetBrains Mono Variable", monospace';
      ctx.strokeStyle = 'rgba(243,240,230,0.07)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = padT + (ph * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + pw, y);
        ctx.stroke();
        ctx.fillStyle = '#818b9c';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${100 - i * 25}%`, padL - 6, y);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let e = 0; e <= epochs; e++) {
        if (epochs > 4 && e % 2 === 1 && e !== epochs) continue;
        ctx.fillStyle = '#818b9c';
        ctx.fillText(`ep${e}`, ex(e), padT + ph + 8);
      }
      // axes
      ctx.strokeStyle = 'rgba(243,240,230,0.14)';
      ctx.beginPath();
      ctx.moveTo(padL, padT + ph);
      ctx.lineTo(padL + pw, padT + ph);
      ctx.stroke();

      // legend
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '500 10px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#ff8a5c';
      ctx.fillText('— 指令遵循率（越高越好）', padL, 8);
      ctx.fillStyle = '#7ea4ff';
      ctx.fillText('--- 训练损失（归一化，越低越好）', padL + 150, 8);

      // curves
      const N = 80;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ff8a5c';
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const e = (i / N) * epochs;
        const x = ex(e);
        const y = yNorm(followAt(e));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#7ea4ff';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const e = (i / N) * epochs;
        const x = ex(e);
        const y = yNorm(lossAt(e) / 3.6);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // cursor at current progress
      const ce = epochs * p;
      const cx = ex(ce);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      const cyF = yNorm(followNow);
      const cyL = yNorm(lossNow / 3.6);
      [
        [cyF, '#ff8a5c'],
        [cyL, '#7ea4ff'],
      ].forEach(([cy, col]) => {
        ctx.fillStyle = '#0a1019';
        ctx.beginPath();
        ctx.arc(cx, cy as number, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col as string;
        ctx.beginPath();
        ctx.arc(cx, cy as number, 3.8, 0, Math.PI * 2);
        ctx.fill();
      });
      // label current follow %
      const lbl = `遵循率 ${(followNow * 100).toFixed(0)}%`;
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      const tw = ctx.measureText(lbl).width + 12;
      const lx = clamp(cx - tw / 2, padL, padL + pw - tw);
      const ly = clamp(cyF - 26, padT + 2, padT + ph - 22);
      ctx.fillStyle = 'rgba(8,13,21,0.92)';
      roundRect(ctx, lx, ly, tw, 19, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,138,92,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#ffd2bb';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, lx + tw / 2, ly + 10);
    },
    [epochs, lrMul, noise, lossMask, p],
  );

  return (
    <LabFrame
      title="指令微调 SFT 工坊"
      hint="基座模型只会续写，不会听指令。选一条样本、改改内容，调好轮数、学习率和数据干净度，按“开始微调”——看它怎样从“续写模式”切到“回答模式”，同时留意通用能力有没有被遗忘。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="sft-pipeline">
            {['① 指令数据', '② 拼成对话模板', '③ 只在回答上算损失', '④ 小步微调参数', '⑤ 对齐后的助手'].map((s, i) => (
              <span key={s} className={`sft-pipe-step ${i === (lossMask ? 2 : 1) ? 'is-focus' : ''}`}>
                {s}
              </span>
            ))}
          </div>

          <div className="panel sft-sample">
            <div className="panel-title">
              <span>① 一条指令样本 · 可以直接改，变成你自己的数据</span>
              <b>{TASKS[taskIdx].label}</b>
            </div>
            <div className="sft-fields">
              <label>
                <span>指令 Instruction</span>
                <input className="lab-input" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
              </label>
              <label>
                <span>输入 Input（可选）</span>
                <input className="lab-input" value={input} onChange={(e) => setInput(e.target.value)} />
              </label>
              <label className="is-wide">
                <span>期望回答 Response · 这才是我们希望模型学会输出的</span>
                <textarea className="lab-textarea" rows={2} value={response} onChange={(e) => setResponse(e.target.value)} />
              </label>
            </div>
            <div className="sft-token-groups">
              <div className="sft-tok-group">
                <div className="sft-tg-head">
                  <span>系统 + 用户（提示词）</span>
                  <b>{lossMask ? '损失权重 = 0' : '损失权重 = 1'}</b>
                </div>
                <div className="sft-tokens">
                  <span className="sft-special">&lt;系统&gt;</span>
                  {promptChunks.sys.map((t, i) => (
                    <span key={`s${i}`} className={`sft-tok ${lossMask ? 'is-muted' : ''}`}>
                      {t}
                    </span>
                  ))}
                  <span className="sft-special">&lt;用户&gt;</span>
                  {promptChunks.user.map((t, i) => (
                    <span key={`u${i}`} className={`sft-tok is-user ${lossMask ? 'is-muted' : ''}`}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div className="sft-tok-group">
                <div className="sft-tg-head">
                  <span>助手回答（目标）</span>
                  <b style={{ color: 'var(--lab-accent)' }}>损失权重 = 1</b>
                </div>
                <div className="sft-tokens">
                  <span className="sft-special">&lt;助手&gt;</span>
                  {respChunks.map((t, i) => (
                    <span key={`r${i}`} className="sft-tok is-resp">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="lab-note">
              <b>什么是损失掩码？</b>训练时只让“助手回答”的 token 贡献交叉熵损失；提示词部分的 loss 权重设为 0。
              {lossMask
                ? ` 当前只有回答的 ${respTokenCount} 个 token 在学习，占总序列的 ${Math.round(lossTokenShare * 100)}%。`
                : ' 当前把提示词也算进损失（不推荐）：模型会花力气去背“指令模板”，对学会回答帮助更小，还容易过拟合格式。'}
            </div>
          </div>

          <div className="sft-compare">
            <div className="panel sft-card is-base">
              <div className="panel-title">
                <span>② 微调前 · 基座模型</span>
                <b>只会续写</b>
              </div>
              <div className="sft-card-text">{base}</div>
              <div className="sft-card-tag">它把“回答：”当成又一段要接着编的文本</div>
            </div>
            <div className={`panel sft-card is-sft ${learned ? 'is-learned' : ''}`}>
              <div className="panel-title">
                <span>微调后 · SFT 模型</span>
                <b style={{ color: learned ? 'var(--lab-accent)' : 'var(--lab-muted)' }}>
                  {learned ? '已学会遵循指令' : p > 0 ? '训练中…' : '等待微调'}
                </b>
              </div>
              <div className={`sft-card-text ${learned ? '' : 'is-dim'}`}>
                {learned ? response : base}
                {p > 0 && p < 1 && learned && <span className="sft-caret" />}
              </div>
              <div className="sft-card-tag">
                {learned
                  ? '按指令直接给出回答，不再自顾自续写'
                  : '先按“开始微调”，当前表现仍是基座模型的续写行为'}
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">
              <span>③ 训练曲线 · 随轮次变化</span>
              <b>
                进度 {Math.round(p * 100)}% · 当前损失 {lossNow.toFixed(2)}
              </b>
            </div>
            <div className="sft-chart">
              <canvas ref={chartRef} aria-label="SFT 指令遵循率与损失随训练轮次变化曲线" />
            </div>
            <div className="stat-grid cols-4">
              <StatTile label="指令遵循率" value={`${(followNow * 100).toFixed(0)}%`} accent sub="越高越会听指令" />
              <StatTile label="通用能力保持" value={`${(generalNow * 100).toFixed(0)}%`} sub={forgetting > 0.1 ? '下降：灾难性遗忘' : '基本稳定'} />
              <StatTile label="计入损失的 token" value={`${lossMask ? respTokenCount : promptTokenCount + respTokenCount} 个`} sub={lossMask ? '只算回答' : '提示词也算'} />
              <StatTile label="训练进度" value={`${Math.round(p * 100)}%`} sub={`计划 ${epochs} 轮`} />
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">选一条指令数据</div>
            <div className="chip-row">
              {TASKS.map((t, i) => (
                <button
                  type="button"
                  key={t.key}
                  className={`lab-chip ${taskIdx === i ? 'is-active' : ''}`}
                  onClick={() => loadTask(i)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="lab-note">
              SFT 的数据格式通常是「指令 + 可选输入 + 理想回答」三元组。质量比数量更关键：一条清晰、正确、风格好的示范，胜过十条含糊的答案。
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">微调超参数</div>
            <LabSlider label="训练轮数 epochs（每条数据看几遍）" value={epochs} min={1} max={8} step={1} onChange={setEpochs} format={(v) => `${v} 轮`} />
            <LabSlider label="学习率（× 2×10⁻⁴）" value={lrMul} min={0.25} max={3} step={0.05} onChange={setLrMul} format={(v) => `${(v * 2).toFixed(1)}×10⁻⁴`} />
            <LabSlider label="数据干净度（标签噪声越低越好）" value={noise} min={0} max={0.6} step={0.02} onChange={setNoise} format={(v) => `${Math.round((1 - v) * 100)}% 干净`} />
            <LabToggle
              label="只在助手回答上计算损失（损失掩码）"
              checked={lossMask}
              onChange={setLossMask}
            />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">开始微调</div>
            <div className="btn-row">
              <LabBtn variant="primary" onClick={() => { if (p >= 1) setP(0); setPlaying((v) => !v); }}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停微调' : p >= 1 ? '重新微调' : '开始微调'}
              </LabBtn>
              <LabBtn onClick={finishFast}>
                <Zap size={14} /> 直接看结果
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setP(0); }}>
                <RotateCcw size={13} /> 重置进度
              </LabBtn>
            </div>
            <LabNote>
              <b>试三组对比：</b>① 默认（3 轮）看它学会回答；② 把轮数调到 8、学习率调到 3×，看“通用能力保持”掉到多少——这就是<b>灾难性遗忘</b>；③ 关掉损失掩码或把数据调脏，看指令遵循率怎样被拖累。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
