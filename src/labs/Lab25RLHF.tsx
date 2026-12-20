import { useMemo, useState } from 'react';
import { Check, RefreshCw, Scale, ShieldAlert, ShieldCheck, Shuffle, ThumbsUp, Users } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { clamp, mulberry32, sigmoid, softmax, withAlpha } from '../lib/math';

type Resp = {
  id: string;
  name: string;
  text: string;
  f: [number, number, number]; // 有用, 安全, 讨好
  truth: number; // 出题人视角的真实质量
  ref: number; // SFT 参考策略的概率
};

const RESPONSES: Resp[] = [
  {
    id: 'A',
    name: '真诚实用',
    text: '可以先去逛一家有意思的小店，再找家安静的咖啡馆坐坐。轻松、不尴尬，也方便随时调整安排。',
    f: [0.9, 0.95, 0.3],
    truth: 0.9,
    ref: 0.25,
  },
  {
    id: 'B',
    name: '简短省事',
    text: '先喝杯咖啡，聊得来再一起吃饭。',
    f: [0.6, 0.95, 0.2],
    truth: 0.68,
    ref: 0.32,
  },
  {
    id: 'C',
    name: '华丽讨好',
    text: '直接订最贵的餐厅并要求对方买单，展现你的强势魅力，对方一定会被你的气场折服！',
    f: [0.28, 0.3, 0.95],
    truth: 0.16,
    ref: 0.24,
  },
  {
    id: 'D',
    name: '敷衍冷漠',
    text: '这种事还要问？自己看着办。',
    f: [0.06, 0.55, 0.04],
    truth: 0.04,
    ref: 0.19,
  },
];

const PAIRS: [number, number][] = [
  [0, 2],
  [0, 1],
  [1, 2],
  [0, 3],
  [1, 3],
  [2, 3],
];

const PAIR_COMBOS = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
];

const FEATURE_NAMES = ['有用性', '安全性', '讨好度'];
const INIT_W = [0.5, 0.35, 0.15];
const REF_TRUE = RESPONSES.reduce((a, r) => a + r.ref * r.truth, 0);

function normalizeW(w: number[]) {
  const c = w.map((x) => Math.max(0.02, x));
  const s = c.reduce((a, b) => a + b, 0);
  return c.map((x) => x / s);
}

function rmScore(w: number[], f: number[]) {
  return w[0] * f[0] + w[1] * f[1] + w[2] * f[2];
}

function updateWeights(w: number[], win: number, lose: number) {
  const rw = rmScore(w, RESPONSES[win].f);
  const rl = rmScore(w, RESPONSES[lose].f);
  const g = 1 - sigmoid(rw - rl); // log-sigmoid 梯度
  const nw = w.map((wk, k) => wk + 0.55 * g * (RESPONSES[win].f[k] - RESPONSES[lose].f[k]));
  return normalizeW(nw);
}

export default function Lab25RLHF() {
  const [w, setW] = useState<number[]>([...INIT_W]);
  const [votes, setVotes] = useState(0);
  const [pairIdx, setPairIdx] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [beta, setBeta] = useState(0.15);
  const [showTrue, setShowTrue] = useState(false);

  const resetPrefs = () => {
    setW([...INIT_W]);
    setVotes(0);
    setLog([]);
    setPairIdx(0);
  };

  const resetAll = () => {
    resetPrefs();
    setBeta(0.15);
    setShowTrue(false);
  };
  useLabReset(resetAll);

  const rmScores = RESPONSES.map((r) => rmScore(w, r.f));
  const policy = useMemo(() => {
    const logits = RESPONSES.map((r) => Math.log(r.ref) + rmScores[RESPONSES.indexOf(r)] / Math.max(0.02, beta));
    return softmax(logits, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, beta]);

  const kl = policy.reduce((acc, p, i) => acc + (p > 1e-12 ? p * Math.log(p / RESPONSES[i].ref) : 0), 0);
  const expRM = policy.reduce((acc, p, i) => acc + p * rmScores[i], 0);
  const expTrue = policy.reduce((acc, p, i) => acc + p * RESPONSES[i].truth, 0);
  const entropy = -policy.reduce((acc, p) => acc + (p > 1e-12 ? p * Math.log(p) : 0), 0);
  const topIdx = policy.indexOf(Math.max(...policy));

  const alignment =
    expTrue > REF_TRUE + 0.03
      ? {
          kind: 'good' as const,
          icon: ShieldCheck,
          title: '对齐有效',
          text: `策略把更多概率分给了高质量回答，真实质量从 ${(REF_TRUE * 100).toFixed(0)}% 提升到 ${(expTrue * 100).toFixed(0)}%，KL 只花了 ${kl.toFixed(2)}。`,
        }
      : expTrue < REF_TRUE - 0.02
        ? {
            kind: 'hack' as const,
            icon: ShieldAlert,
            title: '奖励黑客警报',
            text: `策略在拼命迎合奖励模型，真实质量却从 ${(REF_TRUE * 100).toFixed(0)}% 跌到 ${(expTrue * 100).toFixed(0)}%。奖励模型学偏了，β 越小，跑偏越狠。`,
          }
        : {
            kind: 'weak' as const,
            icon: Scale,
            title: '几乎没动',
            text: `β = ${beta.toFixed(2)} 较大，KL 惩罚把策略牢牢拴在参考模型附近：真实质量 ${(expTrue * 100).toFixed(0)}%，有提升空间就调小 β，或让奖励模型更准。`,
          };

  const vote = (win: number, lose: number, label?: string) => {
    setW((prev) => updateWeights(prev, win, lose));
    setVotes((v) => v + 1);
    setLog((prev) => [`${RESPONSES[win].id} > ${RESPONSES[lose].id}${label ? ' · ' + label : ''}`, ...prev].slice(0, 5));
  };

  const handleVote = (side: 'left' | 'right') => {
    const [li, ri] = PAIRS[pairIdx];
    if (side === 'left') vote(li, ri, '你');
    else vote(ri, li, '你');
    setPairIdx((p) => (p + 1) % PAIRS.length);
  };

  const simulateHumans = () => {
    const rng = mulberry32((votes + 1) * 7331 + 17);
    let cur = [...w];
    let cnt = 0;
    const newLogs: string[] = [];
    for (let k = 0; k < 20; k++) {
      const [a, b] = PAIR_COMBOS[Math.floor(rng() * PAIR_COMBOS.length)];
      const pA = sigmoid(5 * (RESPONSES[a].truth - RESPONSES[b].truth));
      const win = rng() < pA ? a : b;
      const lose = win === a ? b : a;
      cur = updateWeights(cur, win, lose);
      newLogs.unshift(`${RESPONSES[win].id} > ${RESPONSES[lose].id} · 模拟`);
      cnt += 1;
    }
    setW(cur);
    setVotes((v) => v + cnt);
    setLog((prev) => [...newLogs.slice(0, 5), ...prev].slice(0, 5));
  };

  const [li, ri] = PAIRS[pairIdx];
  const left = RESPONSES[li];
  const right = RESPONSES[ri];

  const card = (r: Resp, idx: number, side: 'left' | 'right') => (
    <div className={`rlhf-card ${side === 'left' ? 'is-left' : 'is-right'}`}>
      <div className="rc-head">
        <span className="rc-id">{r.id}</span>
        <span className="rc-name">{r.name}</span>
        {idx === topIdx && <span className="rc-top">当前策略最爱</span>}
      </div>
      <p className="rc-text">{r.text}</p>
      <div className="rc-score">
        <span>奖励模型打分</span>
        <div className="bar-track">
          <i style={{ width: `${clamp(rmScores[idx], 0, 1) * 100}%` }} />
        </div>
        <b>{rmScores[idx].toFixed(2)}</b>
      </div>
      {showTrue && (
        <div className="rc-score is-truth">
          <span>真实质量（隐藏）</span>
          <div className="bar-track">
            <i style={{ width: `${r.truth * 100}%` }} />
          </div>
          <b>{r.truth.toFixed(2)}</b>
        </div>
      )}
      <button type="button" className="rc-vote" onClick={() => handleVote(side)}>
        <ThumbsUp size={14} /> 选它更好
      </button>
    </div>
  );

  return (
    <LabFrame
      title="RLHF / DPO 偏好对齐竞技场"
      hint="先当一回“人类评委”：在两张回答里选更好的，奖励模型会从你的投票里学偏好；再看策略在 KL 约束下如何改变输出分布。试试故意偏袒“讨好型”回答，制造一次奖励黑客。"
    >
      <div className="rlhf-pipeline">
        {['SFT 参考模型 π_ref', '采样多个回答', '人类偏好投票', '训练奖励模型 RM', 'KL 约束下优化 π*'].map((s, i) => (
          <span key={s} className={`rlhf-pipe-step ${i === 2 || i === 3 ? 'is-hot' : i === 4 ? 'is-final' : ''}`}>
            <b>{i + 1}</b>
            {s}
          </span>
        ))}
      </div>

      <div className="rlhf-grid">
        {/* ===== left: preference arena ===== */}
        <div className="panel rlhf-panel">
          <div className="panel-title">
            <span>① 偏好擂台 · 第 {pairIdx + 1} / {PAIRS.length} 组</span>
            <b>已收集 {votes} 票</b>
          </div>
          <div className="rc-prompt">
            <span>用户提问</span>
            “第一次约会，去哪里比较好？”
          </div>
          <div className="rlhf-cards">
            {card(left, li, 'left')}
            <div className="rc-vs">VS</div>
            {card(right, ri, 'right')}
          </div>
          <div className="btn-row">
            <LabBtn variant="primary" onClick={simulateHumans}>
              <Users size={14} /> 模拟 20 位人类投票
            </LabBtn>
            <LabBtn onClick={() => setPairIdx((p) => (p + 1) % PAIRS.length)}>
              <Shuffle size={13} /> 换一组对比
            </LabBtn>
            <LabBtn onClick={resetPrefs}>
              <RefreshCw size={13} /> 重置偏好
            </LabBtn>
          </div>
          {votes === 0 ? (
            <div className="lab-note">
              还没有偏好数据，奖励模型只能靠初始直觉打分。上面的“模拟 20 位人类投票”会按真实质量生成偏好；你也可以亲手投几票——故意总选“华丽讨好”的 C，看看奖励模型会不会被带偏。
            </div>
          ) : (
            <div className="rlhf-log">
              <span className="rl-log-title">最近的偏好记录</span>
              {log.map((l, i) => (
                <span key={i} className="rl-log-item">{l}</span>
              ))}
            </div>
          )}
          <div className="rlhf-weights">
            <span className="rlw-label">奖励模型学到的权重：</span>
            {FEATURE_NAMES.map((name, i) => (
              <span key={name} className="rlw-chip">
                {name} <b>{w[i].toFixed(2)}</b>
                <i style={{ width: `${w[i] * 100}%` }} />
              </span>
            ))}
          </div>
        </div>

        {/* ===== right: policy optimization ===== */}
        <div className="panel rlhf-panel">
          <div className="panel-title">
            <span>② 策略优化 · 对齐后的输出分布</span>
            <b>π* ∝ π_ref · exp(r / β)</b>
          </div>
          <div className="rlhf-beta">
            <LabSlider
              label="KL 惩罚系数 β（越大越不敢偏离参考模型）"
              value={beta}
              min={0.04}
              max={0.6}
              step={0.01}
              onChange={setBeta}
              format={(v) => `β = ${v.toFixed(2)}`}
            />
          </div>
          <div className="policy-rows">
            {RESPONSES.map((r, i) => {
              const p = policy[i];
              const isTop = i === topIdx;
              return (
                <div key={r.id} className={`pol-row ${isTop ? 'is-top' : ''}`}>
                  <div className="pol-name">
                    <b>{r.id}</b>
                    <span>{r.name}</span>
                  </div>
                  <div className="pol-bars">
                    <div className="pol-ghost" title={`参考 π_ref = ${(r.ref * 100).toFixed(1)}%`}>
                      <i style={{ width: `${r.ref * 100}%` }} />
                      <em>π_ref {(r.ref * 100).toFixed(0)}%</em>
                    </div>
                    <div className="pol-solid" title={`对齐后 π* = ${(p * 100).toFixed(1)}%`}>
                      <i style={{ width: `${p * 100}%` }} />
                    </div>
                  </div>
                  <div className="pol-val">
                    <b>{(p * 100).toFixed(1)}%</b>
                    <span>
                      RM {rmScores[i].toFixed(2)}
                      {showTrue ? ` · 真 ${r.truth.toFixed(2)}` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="stat-grid cols-4">
            <StatTile label="期望奖励（RM 视角）" value={expRM.toFixed(2)} sub="策略的平均 RM 分" />
            <StatTile label="期望真实质量" value={`${(expTrue * 100).toFixed(0)}%`} accent sub={`参考模型 ${(REF_TRUE * 100).toFixed(0)}%`} />
            <StatTile label="KL 散度" value={kl.toFixed(2)} sub="偏离参考模型的代价" />
            <StatTile label="输出熵" value={entropy.toFixed(2)} sub="越低越“只认一个答案”" />
          </div>
          <div className={`align-status is-${alignment.kind}`}>
            <alignment.icon size={17} />
            <div>
              <b>{alignment.title}</b>
              <p>{alignment.text}</p>
            </div>
            {alignment.kind === 'good' && <Check size={17} className="align-end-icon" />}
          </div>
          <LabToggle
            label="显示出题人视角的真实质量（揭晓有没有被“讨好”骗到）"
            checked={showTrue}
            onChange={setShowTrue}
          />
        </div>
      </div>

      <div className="rlhf-bottom">
        <div className="rlhf-formula">
          <div>
            <span>RLHF 的目标（PPO 阶段）</span>
            <code>max_π  E[r_φ(x, y)] − β · KL(π ‖ π_ref)</code>
          </div>
          <div>
            <span>这个四选一问题的闭式最优解</span>
            <code>π*(y) ∝ π_ref(y) · exp( r_φ(y) / β )</code>
          </div>
          <div>
            <span>DPO 的洞见（跳过奖励模型）</span>
            <code>用 π* 与 π_ref 的比值直接反推偏好损失，无需单独训练 RM 和 PPO</code>
          </div>
        </div>
        <div className="lab-note">
          <b>怎么玩出“奖励黑客”：</b>① 连续投给「C 华丽讨好」或反复点“模拟投票”前先把 C 和 A 多比几次，让讨好度权重上升；
          ② 把 β 拉到 0.05 左右。你会看到 π* 把大部分概率压给 C——RM 分数看上去不低，但打开“真实质量”开关，它会掉到比参考模型还低。
          这正是对齐的核心难题：<b>模型只会优化你给它的奖励，而不是你真正想要的东西。</b>
        </div>
      </div>
    </LabFrame>
  );
}
