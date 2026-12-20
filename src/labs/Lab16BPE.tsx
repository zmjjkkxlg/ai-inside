import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, SkipForward, RotateCcw } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, StatTile } from '../components/lab-kit';

type Rule = { a: string; b: string; m: string; count: number };
type PairInfo = { a: string; b: string; count: number };
type StepState = { rules: Rule[]; units: string[][]; pair: PairInfo | null; top: PairInfo[] };

const PRESET_CORPORA: { key: string; label: string; text: string }[] = [
  {
    key: 'mix',
    label: '中英混合',
    text: '人工智能正在改变世界。人工智能正在学习语言。AI models learn from data. AI models learn patterns from data.',
  },
  {
    key: 'en',
    label: '英文经典',
    text: 'low lower lowest newer newest wider widest low lower newest newest low lower lowest',
  },
  {
    key: 'zh',
    label: '中文段落',
    text: '人工智能改变世界，人工智能学习语言，机器学习让人工智能更聪明。人工智能改变生活，机器学习改变世界。',
  },
];

const SEP_RE = /([\s，。！？、；：,.!?;:"“”()（）]+)/;

function splitUnits(text: string): string[] {
  return text
    .split(SEP_RE)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !SEP_RE.test(s));
}

function countPairs(units: string[][]) {
  const map = new Map<string, PairInfo & { order: number }>();
  let order = 0;
  for (const u of units) {
    for (let i = 0; i < u.length - 1; i++) {
      const a = u[i];
      const b = u[i + 1];
      const key = a + '\u0001' + b;
      const cur = map.get(key);
      if (cur) cur.count += 1;
      else {
        map.set(key, { a, b, count: 1, order: order++ });
      }
    }
  }
  return [...map.values()].sort((x, y) => y.count - x.count || x.order - y.order);
}

function applyPair(units: string[][], a: string, b: string) {
  return units.map((u) => {
    const out: string[] = [];
    let i = 0;
    while (i < u.length) {
      if (i < u.length - 1 && u[i] === a && u[i + 1] === b) {
        out.push(a + b);
        i += 2;
      } else {
        out.push(u[i]);
        i += 1;
      }
    }
    return out;
  });
}

function buildHistory(corpus: string, maxMerges: number): StepState[] {
  const rawUnits = splitUnits(corpus);
  let units = rawUnits.map((u) => Array.from(u));
  const history: StepState[] = [];
  const sorted = countPairs(units);
  history.push({
    rules: [],
    units: units.map((u) => [...u]),
    pair: null,
    top: sorted.slice(0, 3).map(({ a, b, count }) => ({ a, b, count })),
  });
  const rules: Rule[] = [];
  for (let step = 0; step < maxMerges; step++) {
    const pairs = countPairs(units);
    if (!pairs.length) break;
    const best = pairs[0];
    units = applyPair(units, best.a, best.b);
    rules.push({ a: best.a, b: best.b, m: best.a + best.b, count: best.count });
    const nextTop = countPairs(units).slice(0, 3).map(({ a, b, count }) => ({ a, b, count }));
    history.push({
      rules: [...rules],
      units: units.map((u) => [...u]),
      pair: { a: best.a, b: best.b, count: best.count },
      top: nextTop,
    });
  }
  return history;
}

function applyRuleToSymbols(syms: string[], a: string, b: string) {
  const out: string[] = [];
  let i = 0;
  while (i < syms.length) {
    if (i < syms.length - 1 && syms[i] === a && syms[i + 1] === b) {
      out.push(a + b);
      i += 2;
    } else {
      out.push(syms[i]);
      i += 1;
    }
  }
  return out;
}

type EncTok = { t: string; sep: boolean };

function encodeText(text: string, rules: Rule[]): EncTok[] {
  const parts = text.split(SEP_RE).filter((s) => s.length > 0);
  const out: EncTok[] = [];
  for (const part of parts) {
    if (SEP_RE.test(part)) {
      out.push({ t: part.replace(/\s/g, '␣'), sep: true });
      continue;
    }
    let syms = Array.from(part);
    for (const r of rules) syms = applyRuleToSymbols(syms, r.a, r.b);
    syms.forEach((s) => out.push({ t: s, sep: false }));
  }
  return out;
}

export default function Lab16BPE() {
  const [corpus, setCorpus] = useState(PRESET_CORPORA[0].text);
  const [presetKey, setPresetKey] = useState('mix');
  const [maxMerges, setMaxMerges] = useState(16);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [encodeInput, setEncodeInput] = useState('人工智能正在学习语言，AI models learn patterns from data.');

  const history = useMemo(() => buildHistory(corpus, maxMerges), [corpus, maxMerges]);
  const maxStep = history.length - 1;
  const s = Math.min(step, maxStep);
  const state = history[s];
  const rules = state.rules;

  // vocab: initial single chars + merged tokens (in order of creation)
  const initialChars = useMemo(() => {
    const set: string[] = [];
    const seen = new Set<string>();
    for (const u of splitUnits(corpus)) {
      for (const ch of Array.from(u)) {
        if (!seen.has(ch)) {
          seen.add(ch);
          set.push(ch);
        }
      }
    }
    return set;
  }, [corpus]);

  const vocab = useMemo(() => {
    const map = new Map<string, number>();
    initialChars.forEach((ch, i) => map.set(ch, i));
    rules.forEach((r) => {
      if (!map.has(r.m)) map.set(r.m, map.size);
    });
    return map;
  }, [initialChars, rules]);

  const encoded = useMemo(() => encodeText(encodeInput, rules), [encodeInput, rules]);
  const encVocab = useMemo(() => {
    const map = new Map(vocab);
    encoded.forEach((t) => {
      if (!t.sep && !map.has(t.t)) map.set(t.t, map.size);
    });
    return map;
  }, [encoded, vocab]);

  // unique units with frequency, in order of appearance
  const unitFreq = useMemo(() => {
    const raw = splitUnits(corpus);
    const idxMap = new Map<string, number>();
    const counts: number[] = [];
    raw.forEach((u) => {
      if (idxMap.has(u)) counts[idxMap.get(u)!] += 1;
      else {
        idxMap.set(u, counts.length);
        counts.push(1);
      }
    });
    return state.units.map((toks, i) => ({ toks, count: counts[i] ?? 0 })).filter((u) => u.count > 0);
  }, [corpus, state.units]);

  const countedTokens = encoded.filter((e) => !e.sep);
  const charCount = Array.from(encodeInput.replace(/[\s，。！？、；：,.!?;:"“”()（）]+/g, '')).length;
  const compression = countedTokens.length ? charCount / countedTokens.length : 0;

  useEffect(() => {
    if (playing && s >= maxStep) setPlaying(false);
  }, [playing, s, maxStep]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((v) => Math.min(maxStep, v + 1)), 680);
    return () => clearInterval(id);
  }, [playing, maxStep]);

  const reset = () => {
    setCorpus(PRESET_CORPORA[0].text);
    setPresetKey('mix');
    setMaxMerges(16);
    setStep(0);
    setPlaying(false);
    setEncodeInput('人工智能正在学习语言，AI models learn patterns from data.');
  };
  useLabReset(reset);

  const newMerged = s > 0 && state.pair ? state.pair.a + state.pair.b : null;

  return (
    <LabFrame
      title="BPE 分词手术台"
      hint="语料一开始只是一个个字和字母。每点一次“合并”，出现最多的相邻对就被粘成一个新词元，循环往复——这就是 GPT 学分词的方式（迷你版）。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="panel bpe-panel">
            <div className="panel-title">
              <span>① 语料正在被重新切分</span>
              <b>
                已合并 {s} / {maxStep} 次 · 词表 {initialChars.length + s} 个
              </b>
            </div>
            <div className="bpe-units">
              {unitFreq.slice(0, 9).map((u, idx) => (
                <div className="bpe-unit-row" key={idx}>
                  <span className="bpe-count">×{u.count}</span>
                  <div className="bpe-tokens">
                    {u.toks.map((t, i) => (
                      <span key={i} className={`bpe-tok ${newMerged && t === newMerged ? 'is-new' : ''}`}>
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {unitFreq.length > 9 && <div className="bpe-more">… 还有 {unitFreq.length - 9} 个不重复片段</div>}
            </div>
            <div className="bpe-step-info">
              {s === 0 || !state.pair ? (
                <>
                  <span className="bpe-step-tag">初始状态</span>
                  还没有做任何合并，每个汉字或字母都单独算一个词元。按下面的“合并一步”开始。
                </>
              ) : (
                <>
                  <span className="bpe-step-tag">第 {s} 次合并</span>
                  出现最多的相邻对是{' '}
                  <code className="bpe-code">{state.pair.a}</code> + <code className="bpe-code">{state.pair.b}</code>，共{' '}
                  <b>{state.pair.count}</b> 次 → 粘成新词元{' '}
                  <code className="bpe-code is-new">{newMerged}</code>
                </>
              )}
            </div>
            {s < maxStep && state.top.length > 0 && (
              <div className="bpe-top-pairs">
                <span>下一步的高频候选：</span>
                {state.top.map((p, i) => (
                  <span key={i} className="bpe-pair-chip">
                    {p.a}+{p.b} <b>×{p.count}</b>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="panel bpe-panel">
            <div className="panel-title">
              <span>② 用当前词表给句子分词</span>
              <b>改句子会实时重切</b>
            </div>
            <textarea
              className="lab-textarea bpe-input"
              value={encodeInput}
              onChange={(e) => setEncodeInput(e.target.value)}
              rows={2}
              aria-label="要分词的句子"
            />
            <div className="bpe-encoded">
              {encoded.map((e, i) => (
                <span key={i} className={`enc-chip ${e.sep ? 'is-sep' : ''}`}>
                  {e.t}
                  {!e.sep && <small>#{encVocab.get(e.t)}</small>}
                </span>
              ))}
            </div>
            <div className="stat-grid cols-4">
              <StatTile label="字符数（不含空格标点）" value={charCount} />
              <StatTile label="词元数 tokens" value={countedTokens.length} accent />
              <StatTile label="每词元承载字符" value={compression ? compression.toFixed(2) : '—'} />
              <StatTile label="分隔符（不计入）" value={encoded.filter((e) => e.sep).length} />
            </div>
            <div className="lab-note">
              真实 GPT 分词器用的也是同样的“反复合并高频相邻对”思路，只是语料是上万亿字符、词表通常有 10 万左右，并且以字节为单位兜底。
            </div>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">语料 · 选一份或自己改</div>
            <div className="chip-row">
              {PRESET_CORPORA.map((p) => (
                <button
                  type="button"
                  key={p.key}
                  className={`lab-chip ${presetKey === p.key ? 'is-active' : ''}`}
                  onClick={() => {
                    setPresetKey(p.key);
                    setCorpus(p.text);
                    setStep(0);
                    setPlaying(false);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <textarea
              className="lab-textarea"
              value={corpus}
              onChange={(e) => {
                setCorpus(e.target.value);
                setPresetKey('custom');
                setStep(0);
                setPlaying(false);
              }}
              rows={4}
              aria-label="训练语料"
            />
            <div className="lab-note">重复出现的片段越多，BPE 越容易把它们合并成一个完整词元。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">合并过程控制</div>
            <LabSlider
              label="最多合并次数"
              value={maxMerges}
              min={4}
              max={24}
              step={1}
              onChange={(v) => { setMaxMerges(v); setStep(0); setPlaying(false); }}
              format={(v) => `${v} 次`}
            />
            <LabSlider
              label="当前进度（拖动回看每一步）"
              value={s}
              min={0}
              max={Math.max(1, maxStep)}
              step={1}
              onChange={(v) => { setPlaying(false); setStep(v); }}
              format={(v) => `${v} 次`}
            />
            <div className="btn-row">
              <LabBtn
                variant="primary"
                onClick={() => { if (s >= maxStep) setStep(0); setPlaying((p) => !p); }}
                disabled={maxStep === 0}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停自动合并' : '自动合并'}
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setStep((v) => Math.min(maxStep, v + 1)); }} disabled={s >= maxStep}>
                <SkipForward size={14} /> 合并一步
              </LabBtn>
              <LabBtn onClick={() => { setPlaying(false); setStep(0); }}>
                <RotateCcw size={13} /> 回到初始
              </LabBtn>
            </div>
            <LabNote>
              <b>为什么要分词？</b>模型只认识整数编号；词表太小则常见词被切碎（“人工智能”变成 4 个 token），太大则嵌入表吃不消。BPE 用“高频片段合并”在中间找平衡，还能拼出没见过的新词。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
