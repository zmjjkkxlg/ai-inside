import { useMemo, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, softmax, withAlpha } from '../lib/math';

type Role = 'pronoun' | 'noun' | 'verb' | 'adj' | 'func' | 'punct';
type HeadKey = 'coref' | 'local' | 'semantic';
type Tok = { t: string; role: Role; animate: boolean; subject: boolean };

const HEADS: Record<HeadKey, { label: string; color: string; desc: string }> = {
  coref: { label: '指代头', color: '#ff8a5c', desc: '追踪“它 / 他 / 她”到底在指谁，以及形容词在描述谁。' },
  local: { label: '邻近头', color: '#3fd7c4', desc: '偏爱紧挨着的前一个词，擅长捕捉局部搭配与语序。' },
  semantic: { label: '语义头', color: '#f1cf5a', desc: '把词性或主题相近的词连在一起，比如“小猫—老鼠—它”。' },
};

const PRESETS: { key: string; label: string; sentence: string; queryToken: string }[] = [
  { key: 'zh1', label: '它很饿', sentence: '小猫 追 老鼠 因为 它 很 饿', queryToken: '它' },
  { key: 'zh2', label: '他很着急', sentence: '小明 打翻 了 牛奶 因为 他 太 着急', queryToken: '他' },
  { key: 'en1', label: 'she was curious', sentence: 'The scientist read the paper because she was curious', queryToken: 'she' },
];

const PRONOUNS = new Set(['它', '他', '她', '它们', '他们', '她们', 'it', 'he', 'she', 'they', 'we', 'i', 'you', 'this', 'that', 'which', 'who']);
const VERBS = new Set([
  '追', '吃', '跑', '睡', '喜欢', '讨厌', '看', '说', '学习', '改变', '需要', '是', '有', '打翻', '推开', '画', '想', '回家', '表扬', '笑', '哭', '走', '来', '去',
  'chased', 'crossed', 'was', 'were', 'is', 'are', 'read', 'ate', 'ran', 'likes', 'like', 'saw', 'dropped', 'learns', 'learn', 'wanted', 'had', 'did', 'barked', 'sat', 'sleeps',
]);
const ADJS = new Set([
  '饿', '累', '开心', '难过', '大', '小', '红', '快', '慢', '着急', '努力', '好奇', '聪明', '安静', '高兴', '生气', '渴', '困', '美', '好',
  'hungry', 'tired', 'happy', 'big', 'small', 'red', 'nice', 'good', 'bad', 'better', 'curious', 'fast', 'slow', 'protective', 'sad', 'quiet', 'smart', 'thirsty', 'sleepy',
]);
const FUNCS = new Set([
  '因为', '所以', '的', '了', '很', '不', '在', '和', '这', '那', '太', '也', '都', '就', '被', '把', '着', '过', '得', '地',
  'the', 'a', 'an', 'because', 'and', 'so', 'very', 'too', 'to', 'of', 'in', 'on', 'at', 'with', 'not', "didn't", 'as', 'since', 'but',
]);
const ANIMATES = new Set([
  '小猫', '猫', '老鼠', '鼠', '小狗', '狗', '小鸟', '鸟', '鱼', '马', '牛', '羊', '兔子', '老虎', '狮子', '男孩', '女孩', '男人', '女人', '孩子', '学生', '老师', '医生', '画家', '作家', '科学家', '朋友', '妈妈', '爸爸', '哥哥', '姐姐', '弟弟', '妹妹', '小明', '小红', '小刚', '人们', '人', '歌手', '演员', '诗人', '作者', '读者', '顾客', '司机', '男孩', '女孩',
  'scientist', 'cat', 'dog', 'mouse', 'boy', 'girl', 'man', 'woman', 'child', 'student', 'teacher', 'doctor', 'artist', 'writer', 'friend', 'bird', 'fish', 'rabbit', 'tiger', 'lion', 'horse', 'pupil', 'person', 'people',
]);

function analyzeTokens(words: string[]): Tok[] {
  const clean = (raw: string) => raw.replace(/[，。！？,.!?;:；："'“”()（）]/g, '');
  const list: Tok[] = words.slice(0, 10).map((raw) => {
    const c = clean(raw);
    const lower = c.toLowerCase();
    if (!c) return { t: raw, role: 'punct', animate: false, subject: false };
    let role: Role = 'noun';
    if (PRONOUNS.has(lower)) role = 'pronoun';
    else if (VERBS.has(lower)) role = 'verb';
    else if (ADJS.has(lower)) role = 'adj';
    else if (FUNCS.has(lower)) role = 'func';
    const animate = role === 'noun' && ANIMATES.has(c) || role === 'noun' && ANIMATES.has(lower);
    return { t: raw, role, animate, subject: false };
  });
  const firstAnim = list.findIndex((x) => x.role === 'noun' && x.animate);
  const subjIdx = firstAnim >= 0 ? firstAnim : list.findIndex((x) => x.role === 'noun');
  if (subjIdx >= 0) list[subjIdx].subject = true;
  return list;
}

function corefQ(role: Role): number[] {
  if (role === 'pronoun') return [1.6, 1.2, 0.2, 0];
  if (role === 'adj') return [0.5, 1.0, 0.6, 0.2];
  if (role === 'verb') return [0.4, 0.8, 0.8, 0];
  if (role === 'noun') return [0.2, 0.3, 0.5, 0.6];
  return [0.1, 0.1, 0.1, 0.1];
}

function corefK(role: Role, animate: boolean, subject: boolean): number[] {
  if (role === 'noun') {
    if (animate && subject) return [1.4, 1.2, 0.6, 0.2];
    if (animate) return [1.05, 1.0, 0.5, 0.2];
    return [0.55, 0.3, 1.2, 0.4];
  }
  if (role === 'pronoun') return [0.9, 0.8, 0.2, 0.1];
  if (role === 'verb') return [0.2, 0.6, 0.9, 0.2];
  if (role === 'adj') return [0.3, 0.8, 0.7, 0.1];
  return [0.05, 0.08, 0.05, 0.05];
}

function topicVec(role: Role): number[] {
  if (role === 'noun' || role === 'pronoun') return [1.3, 0.9, 0.2, 0.1];
  if (role === 'verb') return [0.9, 1.1, 0.5, 0.2];
  if (role === 'adj') return [0.6, 0.5, 1.1, 0.3];
  return [0.15, 0.12, 0.1, 0.1];
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

function rawLogit(toks: Tok[], i: number, j: number, head: HeadKey) {
  const ti = toks[i];
  const tj = toks[j];
  if (head === 'local') {
    return -Math.abs(i - j) * 1.5 + (j === i - 1 ? 1.8 : 0) + (j === i ? 0.5 : 0);
  }
  const recency = (j === i - 1 ? 0.35 : 0) - 0.06 * Math.min(4, Math.abs(i - j));
  if (head === 'coref') {
    const q = corefQ(ti.role);
    const k = corefK(tj.role, tj.animate, tj.subject);
    return (dot(q, k) / 2) * 1.8 + recency;
  }
  return dot(topicVec(ti.role), topicVec(tj.role)) * 0.85 - 0.08 * Math.min(4, Math.abs(i - j));
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

export default function Lab14Attention() {
  const init = analyzeTokens(PRESETS[0].sentence.split(' '));
  const [tokens, setTokens] = useState<Tok[]>(init);
  const [presetKey, setPresetKey] = useState('zh1');
  const [query, setQuery] = useState(4);
  const [head, setHead] = useState<HeadKey>('coref');
  const [temp, setTemp] = useState(1);
  const [causal, setCausal] = useState(false);
  const [customText, setCustomText] = useState('');
  const hitRef = useRef<{ tokenRects: { x: number; w: number; i: number }[]; matX: number; matY: number; cell: number; n: number }>({
    tokenRects: [],
    matX: 0,
    matY: 0,
    cell: 0,
    n: 0,
  });

  const n = tokens.length;
  const q = clamp(query, 0, n - 1);
  const headInfo = HEADS[head];

  const { rawScores, weights } = useMemo(() => {
    const raw: number[][] = [];
    const w: number[][] = [];
    for (let i = 0; i < n; i++) {
      const scores: number[] = [];
      for (let j = 0; j < n; j++) {
        const s = rawLogit(tokens, i, j, head);
        scores.push(causal && j > i ? -Infinity : s);
      }
      raw.push(scores);
      const finite = scores.map((s) => (Number.isFinite(s) ? s / temp : -1e9));
      const probs = softmax(finite, 1);
      w.push(probs.map((p, j) => (Number.isFinite(scores[j]) ? p : 0)));
    }
    return { rawScores: raw, weights: w };
  }, [tokens, head, temp, causal, n]);

  const usePreset = (key: string) => {
    const p = PRESETS.find((x) => x.key === key)!;
    const toks = analyzeTokens(p.sentence.split(' '));
    setTokens(toks);
    setPresetKey(key);
    const qi = toks.findIndex((t) => t.t === p.queryToken);
    setQuery(qi >= 0 ? qi : toks.length - 1);
  };

  const reset = () => {
    setTokens(analyzeTokens(PRESETS[0].sentence.split(' ')));
    setPresetKey('zh1');
    setQuery(4);
    setHead('coref');
    setTemp(1);
    setCausal(false);
    setCustomText('');
  };
  useLabReset(reset);

  const applyCustom = () => {
    const words = customText.trim().split(/\s+/).filter(Boolean).slice(0, 10);
    if (!words.length) return;
    const toks = analyzeTokens(words);
    setTokens(toks);
    setPresetKey('custom');
    const pron = toks.findIndex((t) => t.role === 'pronoun');
    setQuery(pron >= 0 ? pron : toks.length - 1);
  };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const headColor = headInfo.color;
    ctx.fillStyle = '#080c13';
    ctx.fillRect(0, 0, w, h);

    // ===== tokens =====
    const chipH = 36;
    const chipY = 30;
    const gap = Math.min(8, Math.max(4, (w - 40) / n * 0.08));
    const chipW = Math.min(112, (w - 32 - gap * (n - 1)) / n);
    const totalW = chipW * n + gap * (n - 1);
    const startX = (w - totalW) / 2;
    const rects: { x: number; w: number; i: number }[] = [];

    for (let i = 0; i < n; i++) {
      const x = startX + i * (chipW + gap);
      rects.push({ x, w: chipW, i });
      const isQ = i === q;
      ctx.fillStyle = isQ ? '#2a1c18' : '#121b2b';
      roundRect(ctx, x, chipY, chipW, chipH, 10);
      ctx.fill();
      ctx.strokeStyle = isQ ? '#ffffff' : 'rgba(243,240,230,0.2)';
      ctx.lineWidth = isQ ? 1.8 : 1;
      roundRect(ctx, x, chipY, chipW, chipH, 10);
      ctx.stroke();
      // text with dynamic font
      let fs = 13.5;
      ctx.font = `600 ${fs}px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif`;
      while (ctx.measureText(tokens[i].t).width > chipW - 12 && fs > 8) {
        fs -= 0.5;
        ctx.font = `600 ${fs}px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif`;
      }
      ctx.fillStyle = isQ ? '#ffffff' : '#e6e2d7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tokens[i].t, x + chipW / 2, chipY + chipH / 2 + 0.5);
      if (isQ) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '500 8px "JetBrains Mono Variable", monospace';
        ctx.fillText('QUERY', x + chipW / 2, chipY - 10);
      }
    }
    hitRef.current.tokenRects = rects;

    // ===== arcs =====
    const baseY = chipY + chipH;
    const row = weights[q];
    const maxW = Math.max(...row);
    const arcTop = chipY + chipH + 8;
    const arcBottomLimit = 240;

    // draw weaker arcs first
    const order = row.map((v, j) => ({ v, j })).sort((a, b) => a.v - b.v);
    for (const { v, j } of order) {
      if (v < 0.004) continue;
      const xi = startX + q * (chipW + gap) + chipW / 2;
      const xj = startX + j * (chipW + gap) + chipW / 2;
      const dx = xj - xi;
      let cx: number;
      let cy: number;
      let sx = xi;
      let ex = xj;
      if (j === q) {
        sx = xi - 7;
        ex = xi + 7;
        cx = xi + 26;
        cy = baseY + 118;
      } else {
        cx = (xi + xj) / 2;
        cy = Math.min(arcBottomLimit - 8, baseY + 74 + Math.abs(dx) * 0.3);
      }
      const strong = v === maxW && v > 0.05;
      ctx.strokeStyle = withAlpha(headColor, 0.16 + v * 0.82);
      ctx.lineWidth = 1.2 + v * 8.5;
      ctx.lineCap = 'round';
      if (strong) {
        ctx.save();
        ctx.shadowColor = headColor;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.moveTo(sx, baseY);
      ctx.quadraticCurveTo(cx, cy, ex, baseY);
      ctx.stroke();
      if (strong) ctx.restore();

      // pulse dot (direction: query → key)
      if (v > 0.05) {
        const u = (t * 0.42 + j * 0.13) % 1;
        const px = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * ex;
        const py = (1 - u) * (1 - u) * baseY + 2 * (1 - u) * u * cy + u * u * baseY;
        ctx.fillStyle = '#fff6ea';
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // endpoint dot
      ctx.fillStyle = withAlpha(headColor, 0.5 + v * 0.5);
      ctx.beginPath();
      ctx.arc(ex, baseY + 1, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // pill label for notable weights
      if (v >= 0.1) {
        const midX = (1 - 0.5) * (1 - 0.5) * sx + 2 * 0.25 * cx + 0.25 * ex;
        const midY = 0.25 * baseY + 0.5 * cy + 0.25 * baseY;
        const label = `${tokens[j].t} ${(v * 100).toFixed(0)}%`;
        ctx.font = '600 9.5px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(8,13,21,0.93)';
        roundRect(ctx, midX - tw / 2, midY - 9, tw, 18, 6);
        ctx.fill();
        ctx.strokeStyle = withAlpha(headColor, strong ? 0.8 : 0.35);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = strong ? '#ffffff' : '#cfd4dd';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, midX, midY + 0.5);
      }
    }

    // hint under tokens (left)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillStyle = 'rgba(192,197,207,0.68)';
    ctx.fillText('点击任意词切换“查询”；弧线越粗 = 注意力权重越大', 14, 12);

    // ===== attention matrix =====
    const headingY = 250;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = '#c0c5cf';
    ctx.fillText('注意力矩阵 · 每一行是一个词在“看”谁（每行加总 100%）', 16, headingY);
    ctx.textAlign = 'right';
    ctx.fillStyle = withAlpha(headColor, 0.95);
    ctx.fillText(`HEAD：${headInfo.label}`, w - 16, headingY);

    const matY = 286;
    const cell = Math.min(38, (w - 152) / n, (h - matY - 28) / n);
    const matW = cell * n;
    const matX = Math.max(94, (w - matW) / 2 + 8);
    hitRef.current = { tokenRects: rects, matX, matY, cell, n };

    // column labels
    ctx.font = '500 9px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (let j = 0; j < n; j++) {
      const cx = matX + j * cell + cell / 2;
      ctx.fillStyle = j === q ? '#ffffff' : '#9aa2b1';
      ctx.fillText(truncateText(ctx, tokens[j].t, cell - 3), cx, matY - 5);
    }
    // row labels + cells
    for (let i = 0; i < n; i++) {
      const cy = matY + i * cell + cell / 2;
      ctx.font = '500 9.5px "Noto Sans SC Variable", "JetBrains Mono Variable", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = i === q ? '#ffffff' : '#b4bac6';
      ctx.fillText(truncateText(ctx, tokens[i].t, matX - 14), matX - 8, cy + 0.5);
      for (let j = 0; j < n; j++) {
        const x = matX + j * cell;
        const y = matY + i * cell;
        const masked = causal && j > i;
        const v = weights[i][j];
        if (masked) {
          ctx.fillStyle = 'rgba(243,240,230,0.03)';
          ctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
          ctx.fillStyle = 'rgba(243,240,230,0.18)';
          ctx.font = '9px "JetBrains Mono Variable", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('×', x + cell / 2, y + cell / 2 + 0.5);
        } else {
          ctx.fillStyle = withAlpha(headColor, 0.06 + v * 0.9);
          roundRect(ctx, x + 1.5, y + 1.5, cell - 3, cell - 3, Math.min(5, cell * 0.16));
          ctx.fill();
          if (cell >= 24) {
            ctx.fillStyle = v > 0.34 ? '#18120e' : 'rgba(232,236,242,0.86)';
            ctx.font = `600 ${cell >= 32 ? 9.5 : 8.5}px "JetBrains Mono Variable", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(Math.round(v * 100)), x + cell / 2, y + cell / 2 + 0.5);
          }
        }
      }
    }
    // selected query row outline
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, matX + 0.5, matY + q * cell + 0.5, matW - 1, cell - 1, 6);
    ctx.stroke();
    // frame
    ctx.strokeStyle = 'rgba(243,240,230,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(matX + 0.5, matY + 0.5, matW - 1, cell * n - 1);
    // caption
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(129,139,156,0.8)';
    ctx.font = '500 9.5px "Noto Sans SC Variable", sans-serif';
    ctx.fillText('点击矩阵中任意一行，也能把它设为查询词；× 表示被因果遮罩挡住（不能偷看后面的词）', 16, h - 16);
  };

  const ref = useCanvas(draw, [tokens, q, head, temp, causal, weights], true);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const info = hitRef.current;
    for (const r of info.tokenRects) {
      if (px >= r.x && px <= r.x + r.w && py >= 24 && py <= 72) {
        setQuery(r.i);
        return;
      }
    }
    if (px >= info.matX && px <= info.matX + info.cell * info.n && py >= info.matY && py <= info.matY + info.cell * info.n) {
      const rowI = Math.floor((py - info.matY) / info.cell);
      if (rowI >= 0 && rowI < info.n) setQuery(rowI);
    }
  };

  return (
    <LabFrame
      title="注意力接线台"
      hint="一句话里，每个词都会回头“看”其他词，再按看得多重要把信息混合起来。点任意词当查询，换不同的注意力头、温度和遮罩，看权重怎样重新分配。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="canvas-box attn-box" style={{ height: 600 }}>
            <div className="attn-inner">
              <canvas ref={ref} onClick={onClick} style={{ cursor: 'pointer' }} aria-label="自注意力权重弧线图与注意力矩阵热力图" />
            </div>
          </div>
          <div className="attn-readout">
            <div className="attn-readout-head">
              <span className="panel-title" style={{ margin: 0 }}>
                当前查询：<b style={{ color: '#fff' }}>{tokens[q]?.t}</b>
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--lab-muted)' }}>
                每个词的权重 = softmax( score / 温度 )，加总 100%
              </span>
            </div>
            <div className="attn-w-grid">
              {tokens.map((tok, j) => {
                const v = weights[q][j];
                const top = v === Math.max(...weights[q]) && v > 0.001;
                const masked = causal && j > q;
                return (
                  <div key={j} className={`attn-w-item ${top ? 'is-top' : ''} ${masked ? 'is-masked' : ''}`}>
                    <div className="attn-w-top">
                      <span>{tok.t}</span>
                      <b>{masked ? '遮罩' : `${(v * 100).toFixed(1)}%`}</b>
                    </div>
                    <div className="bar-track">
                      <i style={{ width: `${v * 100}%`, background: headInfo.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">例句 · 点一下换一句</div>
            <div className="chip-row">
              {PRESETS.map((p) => (
                <button
                  type="button"
                  key={p.key}
                  className={`lab-chip ${presetKey === p.key ? 'is-active' : ''}`}
                  onClick={() => usePreset(p.key)}
                >
                  {p.label}
                </button>
              ))}
              {presetKey === 'custom' && <span className="lab-chip is-active">自定义</span>}
            </div>
            <div className="lab-note">点击句子里任意词可以把它设为“查询词”（相当于把它的 Q 拿出来去配对）。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">换成自己的句子 · 用空格分词（最多 10 词）</div>
            <div className="attn-custom">
              <input
                className="lab-input"
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyCustom();
                }}
                placeholder="例：小狗 追 小猫 因为 它 很 开心"
                aria-label="自定义句子"
              />
              <LabBtn onClick={applyCustom} title="应用自定义句子">
                <Send size={13} /> 应用
              </LabBtn>
            </div>
            <div className="lab-note">自定义句子用简单规则判断词性，只为演示“谁在看谁”的机制。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">注意力头 · 不同的“看问题的角度”</div>
            <LabSegmented
              options={[
                { value: 'coref', label: '指代头' },
                { value: 'local', label: '邻近头' },
                { value: 'semantic', label: '语义头' },
              ]}
              value={head}
              onChange={setHead}
            />
            <div className="lab-note">
              <b style={{ color: headInfo.color }}>{headInfo.label}：</b>
              {headInfo.desc}
            </div>
            <LabSlider
              label="温度（越低越“偏科”，越高越平均）"
              value={temp}
              min={0.3}
              max={2.5}
              step={0.05}
              onChange={setTemp}
              format={(v) => v.toFixed(2)}
            />
            <LabToggle
              label="因果遮罩：只许看自己和前面的词（GPT 模式）"
              checked={causal}
              onChange={setCausal}
            />
            <div className="lab-note">
              真实 Transformer 有几十个头同时工作：有的盯语法，有的盯指代，有的盯位置。把所有头的输出拼起来，就是多头注意力。
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
