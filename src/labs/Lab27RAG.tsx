import { useMemo, useState } from 'react';
import { Search, ShieldQuestion } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabNote, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { useCanvas } from '../lib/canvas';
import { clamp, roundRect, withAlpha } from '../lib/math';

type KB = { key: string; label: string; docs: { title: string; text: string }[]; queries: string[] };

const KBS: KB[] = [
  {
    key: 'coffee',
    label: '星尘咖啡手册',
    docs: [
      { title: '营业时间', text: '星尘咖啡工作日营业时间为早上八点到晚上九点，周末和节假日延长至晚上十点半。最后点单时间为关店前半小时，节假日期间可能提前打烊，请留意门口公告。' },
      { title: '会员积分', text: '会员每消费一元累计一分，积分可以在结账时抵扣现金，一百积分抵一元。会员生日当月消费可享双倍积分，积分有效期为两年，过期未使用的积分会自动清零。' },
      { title: '配送范围', text: '门店三公里内支持外卖配送，配送费六元，订单满五十元免配送费。超出三公里的订单可以选择到店自取，或者联系店员预约闪送服务，闪送费用按距离计算。' },
      { title: '退换与过敏', text: '现制饮品售出后不支持退换，如遇制作错误或洒漏可当场免费重做。对牛奶或坚果过敏的顾客请提前告知店员，可将牛奶更换为燕麦奶或豆奶，部分饮品也可做成无坚果版本。' },
      { title: '宠物政策', text: '星尘咖啡的户外座位区可以带小狗、小猫等宠物进店，室内区域除导盲犬外暂不开放。携带宠物到店请使用牵引绳并照看好自己的宠物，请勿让宠物使用店内餐具。' },
      { title: '会员日与自带杯', text: '每周三为会员日，会员到店购买第二杯饮品可享半价优惠。自带杯到店消费每杯可减四元，同时门店不再主动提供一次性塑料吸管。' },
      { title: '咖啡豆', text: '本店咖啡豆来自云南和埃塞俄比亚产区，采用中度烘焙。咖啡豆开封后建议在两周内饮用完毕，也可购买整袋咖啡豆，每袋二百克，支持现场研磨。' },
      { title: '无线网络', text: '店内提供免费无线网络，密码每日更换，请向吧台店员询问。座位旁的插座仅限笔记本电脑和手机充电使用，请勿用于大功率电器。' },
    ],
    queries: ['会员积分怎么算？', '周末营业到几点？', '咖啡豆开封后能放多久？', '可以带小狗进店吗？', '对牛奶过敏能换什么奶？', '外卖配送费多少？'],
  },
  {
    key: 'space',
    label: '太空科普卡',
    docs: [
      { title: '月球距离', text: '月球是地球唯一的天然卫星，它绕地球公转的平均距离约为三十八万四千公里。光从月球到地球大约需要一点三秒，而月球正在以每年约三点八厘米的速度悄悄远去。' },
      { title: '恒星发光', text: '太阳这样的恒星之所以发光，是因为核心温度极高，氢原子核在那里发生核聚变变成氦，并释放出巨大的能量。这些能量经过漫长的时间传到恒星表面，再以光的形式辐射到宇宙中。' },
      { title: '黑洞', text: '黑洞的引力强到连光都无法逃脱。它的边界叫做事件视界，一旦越过事件视界，任何物质和信息都无法返回。天文学家通过观测周围物质的运动来间接发现黑洞。' },
      { title: '火星', text: '火星是太阳系由内向外的第四颗行星，表面呈红色是因为土壤中富含氧化铁。火星上的一天大约二十四小时三十九分钟，火星有两颗很小的天然卫星。' },
      { title: '空间站', text: '国际空间站大约每九十分钟绕地球一圈，飞行速度约为每秒七点七公里。航天员在其中每二十四小时可以看到约十六次日出。' },
      { title: '光年', text: '光年不是时间单位，而是长度单位，表示光在真空中一年走过的距离，约为九点四六万亿公里。天文学中用光年来描述恒星之间的距离。' },
    ],
    queries: ['月球离地球有多远？', '恒星为什么会发光？', '光年是时间单位吗？', '火星为什么是红色的？', '黑洞的事件视界是什么？', '空间站多久绕地球一圈？'],
  },
];

type Chunk = { docTitle: string; docIdx: number; idx: number; text: string };
type Ranked = {
  chunk: Chunk;
  ci: number;
  cos: number;
  cov: number;
  score: number;
  selected: boolean;
  rank: number;
};

function extractFeatures(text: string) {
  const clean = text.toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
  const m = new Map<string, number>();
  const chars = Array.from(clean);
  for (let i = 0; i < chars.length; i++) {
    const u = chars[i];
    m.set(u, (m.get(u) || 0) + 0.3);
    if (i < chars.length - 1) {
      const b = chars[i] + chars[i + 1];
      m.set(b, (m.get(b) || 0) + 1);
    }
  }
  return m;
}

function hashAngle(f: string) {
  let h = 2166136261;
  for (let i = 0; i < f.length; i++) {
    h ^= f.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 6283) / 1000; // 0..2π
}

function makeChunks(kb: KB, size: number, overlap: number): Chunk[] {
  const out: Chunk[] = [];
  kb.docs.forEach((doc, di) => {
    const chars = Array.from(doc.text);
    const punct = '。！？；\n';
    // 句子起点列表，用于让切块尽量落在句子边界上
    const starts: number[] = [0];
    for (let i = 0; i < chars.length; i++) if (punct.includes(chars[i]) && i + 1 < chars.length) starts.push(i + 1);
    let pos = 0;
    let idx = 0;
    while (pos < chars.length) {
      let end = Math.min(chars.length, pos + size);
      if (end < chars.length) {
        const minEnd = pos + Math.floor(size * 0.55);
        for (let k = end - 1; k >= minEnd; k--) {
          if (punct.includes(chars[k])) {
            end = k + 1;
            break;
          }
        }
      }
      const piece = chars.slice(pos, end).join('').trim();
      if (piece) out.push({ docTitle: doc.title, docIdx: di, idx, text: piece });
      idx += 1;
      if (end >= chars.length) break;
      const target = Math.max(pos + 10, end - overlap);
      // 让下一块的起点落在句子开头（若存在），避免片段从半句、标点开始
      const nextBoundary = starts.find((st) => st >= target && st < end);
      pos = nextBoundary !== undefined ? nextBoundary : target;
    }
  });
  return out;
}

function splitSentences(text: string) {
  const parts: string[] = [];
  let cur = '';
  for (const ch of Array.from(text)) {
    cur += ch;
    if ('。！？；\n'.includes(ch)) {
      const t = cur.replace(/^[，。！？；、,.;!?：:\s]+/, '').trim();
      if (t) parts.push(t);
      cur = '';
    }
  }
  const t = cur.replace(/^[，。！？；、,.;!?：:\s]+/, '').trim();
  if (t) parts.push(t);
  return parts;
}

function fmtTok(n: number) {
  if (n >= 10000) return `${(n / 1000).toFixed(1)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(2)}K`;
  return String(Math.round(n));
}

export default function Lab27RAG() {
  const [kbKey, setKbKey] = useState('coffee');
  const [query, setQuery] = useState(KBS[0].queries[0]);
  const [chunkSize, setChunkSize] = useState(70);
  const [overlap, setOverlap] = useState(20);
  const [topK, setTopK] = useState(3);
  const [rerank, setRerank] = useState(false);
  const [threshold, setThreshold] = useState(0.06);

  const kb = KBS.find((k) => k.key === kbKey)!;
  const safeOverlap = Math.min(overlap, chunkSize - 20);

  const chunks = useMemo(() => makeChunks(kb, chunkSize, safeOverlap), [kb, chunkSize, safeOverlap]);

  // build tf-idf
  const index = useMemo(() => {
    const N = chunks.length;
    const rawMaps = chunks.map((c) => extractFeatures(c.text));
    const df = new Map<string, number>();
    rawMaps.forEach((m) => m.forEach((_, f) => df.set(f, (df.get(f) || 0) + 1)));
    const idf = (f: string) => Math.log(1 + (N + 1) / ((df.get(f) || 0) + 1)) + 1;
    const vecs = rawMaps.map((m) => {
      const v = new Map<string, number>();
      let norm = 0;
      m.forEach((tf, f) => {
        const w = tf * idf(f);
        v.set(f, w);
        norm += w * w;
      });
      norm = Math.sqrt(norm) || 1;
      v.forEach((w, f) => v.set(f, w / norm));
      return v;
    });
    return { vecs, idf, N };
  }, [chunks]);

  const queryInfo = useMemo(() => {
    const qm = extractFeatures(query);
    const qv = new Map<string, number>();
    let norm = 0;
    qm.forEach((tf, f) => {
      const w = tf * index.idf(f);
      qv.set(f, w);
      norm += w * w;
    });
    norm = Math.sqrt(norm) || 1;
    qv.forEach((w, f) => qv.set(f, w / norm));
    const qBigrams = [...qm.keys()].filter((f) => f.length === 2);
    return { qm, qv, qBigrams };
  }, [query, index]);

  const ranked: Ranked[] = useMemo(() => {
    const items = chunks.map((chunk, ci) => {
      const cv = index.vecs[ci];
      let cos = 0;
      queryInfo.qv.forEach((qw, f) => {
        const cw = cv.get(f);
        if (cw) cos += qw * cw;
      });
      // bigram coverage
      const bg = queryInfo.qBigrams;
      const cov = bg.length ? bg.filter((f) => cv.has(f)).length / bg.length : 0;
      const score = rerank ? 0.62 * cos + 0.38 * cov : cos;
      return { chunk, ci, cos, cov, score };
    });
    items.sort((a, b) => b.score - a.score);
    let taken = 0;
    const withRank = items.map((it, idx) => {
      const eligible = it.cos >= threshold;
      const selected = eligible && taken < topK;
      if (selected) taken += 1;
      return { ...it, selected, rank: idx + 1 };
    });
    return withRank;
  }, [chunks, index, queryInfo, rerank, topK, threshold]);

  const selected = ranked.filter((r) => r.selected);
  const topScore = ranked[0]?.cos ?? 0;
  const abstain = selected.length === 0;

  // extractive answer (simulated grounding)
  const answer = useMemo(() => {
    if (!selected.length) return null;
    let best: { sent: string; score: number; docTitle: string; docIdx: number; idx: number } | null = null;
    selected.forEach((r) => {
      const bg = queryInfo.qBigrams;
      splitSentences(r.chunk.text).forEach((sent, si) => {
        const sm = extractFeatures(sent);
        const cov = bg.length ? bg.filter((f) => sm.has(f)).length / bg.length : 0;
        let overlap = 0;
        queryInfo.qm.forEach((qw, f) => {
          const sw = sm.get(f);
          if (sw) overlap += Math.min(qw, 1.5) * Math.min(sw, 2) * index.idf(f) * (f.length === 2 ? 2.2 : 0.45);
        });
        // 关键词覆盖率 + 精细重叠 + 位置偏好（资料首句往往是直接答案）+ 片段相关性
        const s = cov * 3.6 + overlap * 0.05 + 1.3 / (1 + si * 1.2) + r.cos * 0.85;
        if (!best || s > best.score) {
          best = { sent, score: s, docTitle: r.chunk.docTitle, docIdx: r.chunk.docIdx, idx: r.chunk.idx };
        }
      });
    });
    return best as null | { sent: string; score: number; docTitle: string; docIdx: number; idx: number };
  }, [selected, queryInfo, index]);

  // project 2D coords with random projection (deterministic)
  const project = (vec: Map<string, number>) => {
    let x = 0;
    let y = 0;
    vec.forEach((w, f) => {
      const a = hashAngle(f);
      x += w * Math.cos(a);
      y += w * Math.sin(a);
    });
    return { x, y };
  };
  const chunkPts = useMemo(() => index.vecs.map((v) => project(v)), [index]);
  const queryPt = useMemo(() => project(queryInfo.qv), [queryInfo]);

  const reset = () => {
    setKbKey('coffee');
    setQuery(KBS[0].queries[0]);
    setChunkSize(70);
    setOverlap(20);
    setTopK(3);
    setRerank(false);
    setThreshold(0.06);
  };
  useLabReset(reset);

  const switchKb = (key: string) => {
    const k = KBS.find((x) => x.key === key)!;
    setKbKey(key);
    setQuery(k.queries[0]);
  };

  const mapRef = useCanvas(
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, w, h);

      const pad = 26;
      const all = [...chunkPts, queryPt];
      let minX = Math.min(...all.map((p) => p.x));
      let maxX = Math.max(...all.map((p) => p.x));
      let minY = Math.min(...all.map((p) => p.y));
      let maxY = Math.max(...all.map((p) => p.y));
      const spanX = Math.max(0.25, maxX - minX);
      const spanY = Math.max(0.25, maxY - minY);
      const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2 - 14) / spanY);
      const ox = (w - spanX * scale) / 2 - minX * scale;
      const oy = (h - 14 - spanY * scale) / 2 - minY * scale + 7;
      const PX = (p: { x: number; y: number }) => ({ x: p.x * scale + ox, y: h - (p.y * scale + oy) });
      const qp = PX(queryPt);

      // background grid
      ctx.strokeStyle = 'rgba(243,240,230,0.05)';
      ctx.lineWidth = 1;
      for (let x = 20; x < w; x += 34) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 14; y < h; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 10px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#c0c5cf';
      ctx.fillText('向量空间二维投影（示意）· 白 = 查询，橙 = 入选片段', 14, 12);

      // lines query -> selected
      selected.forEach((s) => {
        const pt = PX(chunkPts[s.ci]);
        const strong = s.rank === 1;
        ctx.strokeStyle = withAlpha('#ff8a5c', strong ? 0.85 : 0.45);
        ctx.lineWidth = strong ? 2.2 : 1.4;
        ctx.setLineDash(strong ? [] : [4, 4]);
        ctx.beginPath();
        ctx.moveTo(qp.x, qp.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      // chunks
      ranked.forEach((r) => {
        const pt = PX(chunkPts[r.ci]);
        const sel = r.selected;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, sel ? 5.5 : 3.6, 0, Math.PI * 2);
        ctx.fillStyle = sel ? '#ff8a5c' : 'rgba(126,164,255,0.45)';
        ctx.fill();
        if (sel) {
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          // label top 2 only
          if (r.rank <= 2) {
            const label = `${r.chunk.docTitle}#${r.chunk.idx + 1}`;
            ctx.font = '600 9px "Noto Sans SC Variable", sans-serif';
            const tw = ctx.measureText(label).width + 10;
            const lx = clamp(pt.x + 9, 4, w - tw - 4);
            const ly = clamp(pt.y - 22, 24, h - 22);
            ctx.fillStyle = 'rgba(8,13,21,0.9)';
            roundRect(ctx, lx, ly, tw, 18, 5);
            ctx.fill();
            ctx.fillStyle = '#ffd2bb';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, lx + 5, ly + 9.5);
          }
        }
      });

      // query marker (diamond/star)
      ctx.save();
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(qp.x, qp.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ff5b35';
      ctx.beginPath();
      ctx.arc(qp.x, qp.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 9.5px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('查询向量 Q', qp.x + 10, qp.y - 6);
    },
    [ranked, chunkPts, queryPt, selected.length],
  );

  const top = ranked[0];
  const promptChunks = selected.map((s, i) => `【资料${i + 1}｜${s.chunk.docTitle} #${s.chunk.idx + 1}】${s.chunk.text}`);

  return (
    <LabFrame
      title="RAG 开卷考试工作台"
      hint="RAG 就是让模型开卷答题：先把资料切块、向量化，再按问题检索最相关的几块，拼进上下文让模型据此作答。改问题、切块大小、Top-k，看检索结果怎样变化。"
    >
      <div className="rag-top">
        <div className="lab-stage" style={{ padding: 0, gap: 10 }}>
          <div className="panel">
            <div className="panel-title">
              <span>① 切块 + 向量检索地图</span>
              <b>{kb.label} · {kb.docs.length} 篇文档 → {chunks.length} 个片段</b>
            </div>
            <div className="canvas-box rag-box" style={{ height: 252 }}>
              <div className="rag-inner">
                <canvas ref={mapRef} aria-label="RAG 向量空间二维投影与检索连线" />
              </div>
            </div>
          </div>

          <div className="panel rag-answer-panel">
            <div className="panel-title">
              <span>③ 拼进上下文 → 生成回答</span>
              <b>{abstain ? '拒答模式' : `引用 ${selected.length} 个片段`}</b>
            </div>
            <div className="rag-query-line">
              <Search size={14} />
              <span>用户问题：</span>
              <b>{query || '（空）'}</b>
            </div>
            {abstain ? (
              <div className="rag-abstain">
                <ShieldQuestion size={17} />
                <div>
                  <b>没有找到足够相关的资料（最高相似度 {(topScore * 100).toFixed(0)}% &lt; 阈值 {(threshold * 100).toFixed(0)}%）</b>
                  <p>一个健康的 RAG 系统此时应该说：“资料库中没有足够信息来回答这个问题”，而不是硬编一个答案。可以降低阈值、换关键词，或补充知识库。</p>
                </div>
              </div>
            ) : (
              <>
                <div className="rag-answer">
                  {answer?.sent}
                  <span className="rag-cite">[{answer ? `${answer.docTitle}#${answer.idx + 1}` : ''}]</span>
                </div>
                <div className="rag-answer-meta">
                  抽取式示意：真实 RAG 会把下面选中的片段拼进提示词，由大模型（第 15–22 章）据此生成更连贯的回答，并标注引用来源。
                </div>
                <div className="rag-prompt">
                  <div className="rag-prompt-label">实际送进模型的上下文（节选）</div>
                  <div className="rag-prompt-body">
                    <p className="rp-sys">系统：只能根据以下资料回答，并在结尾标注来源；资料不足时请直接说明。</p>
                    {promptChunks.map((c, i) => (
                      <p key={i} className="rp-doc">
                        {c.length > 86 ? c.slice(0, 86) + '…' : c}
                      </p>
                    ))}
                    <p className="rp-q">用户：{query}</p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="panel rag-list-panel">
          <div className="panel-title">
            <span>② 检索排序 · 按{rerank ? '重排分数' : '向量相似度'}降序</span>
            <b>Top-k = {topK} · 阈值 {Math.round(threshold * 100)}%</b>
          </div>
          <div className="rag-list">
            {ranked.slice(0, 8).map((r) => (
              <div key={r.ci} className={`rag-item ${r.selected ? 'is-selected' : ''}`}>
                <div className="ri-head">
                  <span className="ri-rank">{r.rank}</span>
                  <span className="ri-title">
                    {r.chunk.docTitle}
                    <em>片段 #{r.chunk.idx + 1}</em>
                  </span>
                  <span className="ri-badge">{r.selected ? '已入选' : r.cos < threshold ? '低于阈值' : '未进 Top-k'}</span>
                </div>
                <p className="ri-text">{r.chunk.text}</p>
                <div className="ri-scores">
                  <div className="ri-bar">
                    <i style={{ width: `${clamp(r.score, 0, 1) * 100}%` }} />
                  </div>
                  <span>相似度 {(r.cos * 100).toFixed(1)}%</span>
                  {rerank && <span className="ri-cov">覆盖 {(r.cov * 100).toFixed(0)}%</span>}
                  <b>{(r.score * 100).toFixed(1)}</b>
                </div>
              </div>
            ))}
          </div>
          <div className="lab-note">
            顶部片段会拼进提示词。切块太小 → 语义被切碎、需要更多片段；太大 → 单个片段噪声多、很快撑爆上下文窗口（第 26 章）。
          </div>
        </div>
      </div>

      <div className="rag-controls">
          <div className="ctl-group">
            <div className="ctl-group-title">知识库与问题</div>
            <div className="chip-row">
              {KBS.map((k) => (
                <button type="button" key={k.key} className={`lab-chip ${kbKey === k.key ? 'is-active' : ''}`} onClick={() => switchKb(k.key)}>
                  {k.label}
                </button>
              ))}
            </div>
            <input
              className="lab-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入你的问题，例如：会员积分怎么算？"
              aria-label="用户问题"
            />
            <div className="chip-row">
              {kb.queries.map((q) => (
                <button type="button" key={q} className={`lab-chip ${query === q ? 'is-active' : ''}`} onClick={() => setQuery(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div className="lab-note">试试输入一个知识库完全没提到的问题（如“今天股票涨了吗？”），看 RAG 如何选择拒答。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">切块与检索参数</div>
            <LabSlider label="切块大小（每个片段多少字符）" value={chunkSize} min={40} max={160} step={10} onChange={(v) => { setChunkSize(v); if (overlap > v - 20) setOverlap(v - 20); }} format={(v) => `${v} 字`} />
            <LabSlider label="重叠长度（相邻片段共享多少字）" value={safeOverlap} min={0} max={Math.min(80, chunkSize - 20)} step={10} onChange={setOverlap} format={(v) => `${v} 字`} />
            <LabSlider label="Top-k：取相似度最高的几个片段" value={topK} min={1} max={6} step={1} onChange={setTopK} format={(v) => `${v} 个`} />
            <LabSlider label="相似度阈值（低于它就不放进上下文）" value={threshold} min={0.02} max={0.5} step={0.01} onChange={setThreshold} format={(v) => `${(v * 100).toFixed(0)}%`} />
            <LabToggle label="启用重排（向量相似度 + 关键词覆盖率）" checked={rerank} onChange={setRerank} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">本次检索读数</div>
            <div className="stat-grid">
              <StatTile label="知识库文档数" value={kb.docs.length} />
              <StatTile label="切出的片段数" value={chunks.length} />
              <StatTile label="最高相似度" value={`${(topScore * 100).toFixed(1)}%`} accent sub={top ? top.chunk.docTitle : ''} />
              <StatTile label="入选片段" value={selected.length} sub={`上下文约 ${fmtTok(selected.reduce((a, s) => a + Array.from(s.chunk.text).length, 0))} 字`} />
            </div>
            <LabNote>
              <b>简化说明：</b>这里的“向量”用字符 1-gram / 2-gram 的 TF-IDF 代替神经网络嵌入，所以能真实运行、可解释但不懂同义词；真实 RAG 用第 13 章的嵌入模型 + 向量数据库检索，流程完全一样：<b>切块 → 向量化 → 相似度检索 → 重排 → 拼上下文 → 生成并引用</b>。
            </LabNote>
          </div>
      </div>
    </LabFrame>
  );
}
