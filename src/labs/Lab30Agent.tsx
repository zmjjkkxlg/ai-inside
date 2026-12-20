import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward, Terminal } from 'lucide-react';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabSlider, LabToggle, StatTile } from '../components/lab-kit';
import { clamp } from '../lib/math';

type Strategy = 'direct' | 'cot' | 'react' | 'reflect';
type ToolKey = 'weather' | 'spots' | 'food' | 'calc';
type StepKind = 'thought' | 'action' | 'observation' | 'final' | 'stop';

type LogStep = { kind: StepKind; text: string; tool?: string };
type PlanItem = { name: string; cost: number };
type Flag = { ok: boolean; text: string };
type AgentResult = {
  quality: number;
  verdict: string;
  items: PlanItem[];
  total: number | null;
  verified: boolean;
  within: boolean | null;
  flags: Flag[];
  note: string;
};
type Script = { steps: LogStep[]; result: AgentResult | null; calls: number; stopped: boolean };

const STRATS: { value: Strategy; label: string; desc: string }[] = [
  { value: 'direct', label: '直接回答', desc: '不思考、不查工具，凭“记忆”直接给答案。快，但可能过时、编造。' },
  { value: 'cot', label: '只思考（CoT）', desc: '在脑子里分步推理，但不调用外部工具。结构更清楚，事实仍无法保证。' },
  { value: 'react', label: 'ReAct：边想边查', desc: '循环执行「思考 → 调用工具 → 观察结果」，用真实查询结果支撑回答；但不会主动复核预算。' },
  { value: 'reflect', label: '反思式 ReAct', desc: '在 ReAct 基础上，用计算器复核预算；超支就反思、调整行程、再核算，直到预算合适。' },
];

const TOOLS: { key: ToolKey; label: string; desc: string }[] = [
  { key: 'weather', label: '天气查询', desc: 'check_weather(city, date)' },
  { key: 'spots', label: '景点搜索', desc: 'search_attractions(query)' },
  { key: 'food', label: '美食搜索', desc: 'search_food(query)' },
  { key: 'calc', label: '计算器', desc: 'calculate(expression)' },
];

const OBS = {
  weather: '周六杭州多云转晴，18–25℃，微风 2 级，适合户外步行与游船。',
  spots: '西湖：免费，建议 2–3 小时；灵隐寺（飞来峰景区）：75 元，建议 2 小时；河坊街：免费，建议 1.5 小时；西溪湿地：80 元。',
  food: '知味观（湖滨店）人均约 85 元；楼外楼人均约 180 元；河坊街小吃人均约 60 元。',
};

const PLAN_DRAFT: PlanItem[] = [
  { name: '灵隐寺（飞来峰景区）', cost: 75 },
  { name: '西湖游船', cost: 70 },
  { name: '楼外楼午餐', cost: 180 },
  { name: '龙井茶点', cost: 80 },
  { name: '河坊街晚餐', cost: 140 },
  { name: '市内交通', cost: 60 },
];
const PLAN_REV1: PlanItem[] = [
  { name: '灵隐寺（飞来峰景区）', cost: 75 },
  { name: '西湖游船', cost: 70 },
  { name: '知味观午餐', cost: 85 },
  { name: '河坊街小吃（茶点 + 晚餐）', cost: 60 },
  { name: '市内交通', cost: 60 },
];
const PLAN_REV2: PlanItem[] = [
  { name: '灵隐寺（飞来峰景区）', cost: 75 },
  { name: '知味观午餐', cost: 85 },
  { name: '河坊街小吃（茶点 + 晚餐）', cost: 60 },
  { name: '市内交通', cost: 60 },
];
const PLAN_MEMORY: PlanItem[] = [
  { name: '灵隐寺（记忆价）', cost: 75 },
  { name: '西湖游船（记忆价）', cost: 70 },
  { name: '湖边餐厅（记忆价）', cost: 180 },
  { name: '茶点（记忆价）', cost: 80 },
  { name: '晚餐（记忆价）', cost: 140 },
  { name: '交通（记忆价）', cost: 55 },
];

function planTotal(items: PlanItem[]) {
  return items.reduce((a, b) => a + b.cost, 0);
}

function planSentence(items: PlanItem[], total: number) {
  return `上午游灵隐寺，中午${items.some((i) => i.name.includes('楼外楼')) ? '楼外楼' : '知味观'}，下午${items.some((i) => i.name.includes('游船')) ? '坐西湖游船、' : ''}逛河坊街。合计约 ${total} 元。`;
}

function buildScript(strategy: Strategy, budget: number, maxSteps: number, tools: Record<ToolKey, boolean>): Script {
  const steps: LogStep[] = [];
  let calls = 0;
  let stopped = false;
  const used = new Set<string>();
  const add = (kind: StepKind, text: string, tool?: string) => steps.push({ kind, text, tool });
  const tool = (name: string, args: string, obs: string, key: ToolKey) => {
    if (calls >= maxSteps) {
      stopped = true;
      add('stop', `已达到最大工具步数 ${maxSteps}：无法继续调用 ${name}，任务被硬性中止。`);
      return false;
    }
    if (name === 'check_weather') add('action', `check_weather(${args})`, '天气查询');
    else if (name === 'search_attractions') add('action', `search_attractions(${args})`, '景点搜索');
    else if (name === 'search_food') add('action', `search_food(${args})`, '美食搜索');
    else add('action', `calculate(${args})`, '计算器');
    add('observation', obs);
    used.add(key);
    calls += 1;
    return true;
  };

  // ================= direct =================
  if (strategy === 'direct') {
    add('thought', '不查资料了，凭印象直接回答最快。');
    const total = planTotal(PLAN_MEMORY);
    add('final', `推荐去西湖、灵隐寺和河坊街，天气应该不错，一天大约 ${total} 元就够了。`);
    return {
      steps,
      calls: 0,
      stopped: false,
      result: {
        quality: 26,
        verdict: '能聊，但不可靠',
        items: PLAN_MEMORY,
        total,
        verified: false,
        within: budget >= total ? true : null,
        flags: [
          { ok: false, text: '天气凭记忆，未核实' },
          { ok: false, text: '价格未查询' },
          { ok: false, text: '没有核算预算' },
        ],
        note: `没有调用任何工具。报价是“记忆价”，天气也没有查；${budget < total ? `预算 ${budget} 元，实际可能超支。` : '这次恰好没超预算，但过程完全不可靠。'}`,
      },
    };
  }

  // ================= chain of thought =================
  if (strategy === 'cot') {
    add('thought', `拆解需求：预算 ${budget} 元，杭州周六一日游，需要包含景点、餐饮与市内交通。`);
    add('thought', '安排顺序：上午灵隐寺 → 中午楼外楼 → 下午西湖游船 + 龙井茶点 → 傍晚河坊街晚餐，路线顺，不绕路。');
    add('thought', '估算花费：75 + 70 + 180 + 80 + 140 + 60 = 605 元。');
    const total = planTotal(PLAN_DRAFT);
    const over = total > budget;
    if (over) add('thought', `发现比预算多 ${total - budget} 元，但没想到更便宜的替代方案，就按原计划给出吧。`);
    add('final', `${planSentence(PLAN_DRAFT, total)}${over ? '可能会稍微超一点预算。' : '在预算之内。'}天气应该是多云，适合出行。`);
    return {
      steps,
      calls: 0,
      stopped: false,
      result: {
        quality: over ? 45 : 62,
        verdict: over ? '思路清楚，但超预算且未调整' : '有条理，但事实未核实',
        items: PLAN_DRAFT,
        total,
        verified: false,
        within: over ? false : true,
        flags: [
          { ok: false, text: '天气是猜的' },
          { ok: false, text: '价格未查实时信息' },
          { ok: over, text: over ? `超预算 ${total - budget} 元` : '预算恰好够用' },
        ],
        note: '思维链让步骤更清晰，但没有外部工具，天气和价格都只是“看起来合理”的猜测；超预算时也没能反思调整。',
      },
    };
  }

  // ================= react & reflect =================
  add('thought', `任务：预算 ${budget} 元，安排杭州周六一日游。先确认天气，再收集景点与餐饮价格，最后算总账。`);

  // weather
  if (tools.weather) {
    if (!tool('check_weather', '杭州, 周六', OBS.weather, 'weather')) return finishStopped(strategy, budget, calls, steps, used, true);
  } else {
    add('thought', '天气工具不可用，只能假设周六天气不错（未经核实）。');
  }
  // spots
  if (tools.spots) {
    if (!tool('search_attractions', '杭州 西湖 灵隐寺 一日游', OBS.spots, 'spots')) return finishStopped(strategy, budget, calls, steps, used, true);
  } else {
    add('thought', '景点搜索不可用，只能凭记忆推荐西湖、灵隐寺（门票价格不确定）。');
  }
  // food
  if (tools.food) {
    if (!tool('search_food', '西湖附近 杭帮菜 人均', OBS.food, 'food')) return finishStopped(strategy, budget, calls, steps, used, true);
  } else {
    add('thought', '美食搜索不可用，只能按旧印象估算人均（不确定）。');
  }

  let plan = PLAN_DRAFT;
  let total: number | null = null;
  let verified = false;
  let within: boolean | null = null;
  let revised = false;
  let checkedBudget = false;
  let conservative = false;

  if (tools.calc) {
    if (!tool('calculate', '75 + 70 + 180 + 80 + 140 + 60', '75 + 70 + 180 + 80 + 140 + 60 = 605（元）', 'calc'))
      return finishStopped(strategy, budget, calls, steps, used, true);
    total = 605;
    verified = true;
    within = total <= budget;
    checkedBudget = true;
  } else {
    add('thought', '没有计算器，只能心算：几个项目加起来大约 600 元出头（未精确核算）。');
  }

  if (strategy === 'react') {
    if (verified && !within) {
      add('thought', `注意到总花费 ${total} 元超过预算 ${budget} 元，但 ReAct 模式只负责“查清楚并如实汇报”，没有安排返工调整。`);
    }
    const finalTotal = total ?? 605;
    add('final', `${planSentence(plan, finalTotal)}${verified && within === false ? `已超出预算 ${budget} 元，需要你自行取舍。` : ''}`);
    const flags: Flag[] = [];
    if (tools.weather && used.has('weather')) flags.push({ ok: true, text: '天气已核实' });
    else flags.push({ ok: false, text: '天气未核实' });
    if (tools.spots && used.has('spots')) flags.push({ ok: true, text: '景点与门票已查' });
    else flags.push({ ok: false, text: '景点信息靠记忆' });
    if (tools.food && used.has('food')) flags.push({ ok: true, text: '餐厅价格已查' });
    else flags.push({ ok: false, text: '餐饮价格靠估算' });
    if (verified) flags.push({ ok: within !== false, text: within ? '已核算：在预算内' : `已核算：超预算 ${(total ?? 0) - budget} 元` });
    else flags.push({ ok: false, text: '预算未用工具核算' });
    let q = 52;
    if (used.has('weather')) q += 10;
    if (used.has('spots')) q += 8;
    if (used.has('food')) q += 7;
    if (used.has('calc')) q += 10;
    if (within === false) q -= 22;
    else if (checkedBudget) q += 3;
    if (!verified && budget < 605) q -= 8;
    return {
      steps,
      calls,
      stopped: false,
      result: {
        quality: clamp(q, 0, 96),
        verdict: within === false ? '事实扎实，但超预算未处理' : verified ? '查证充分，安排合理' : '有查证，但信息不完整',
        items: plan,
        total: verified ? total : 605,
        verified,
        within,
        flags,
        note: within === false ? 'ReAct 把事实查清楚了，也如实告诉你超预算，但没有进入“反思—修改—再核算”的循环。切到「反思式 ReAct」看看差别。' : '每个判断都有工具结果支撑：天气、门票、餐厅价格都来自查询，预算也用计算器核过。',
      },
    };
  }

  // reflect
  if (verified && within === false) {
    revised = true;
    add('thought', `复核发现：总花费 ${total} 元 > 预算 ${budget} 元，超了 ${(total ?? 0) - budget} 元。必须调整：午餐从楼外楼换成知味观（省 95 元），茶点和晚餐合并为河坊街小吃（省 160 元）。`);
    if (tools.calc) {
      if (!tool('calculate', '75 + 70 + 85 + 60 + 60', '75 + 70 + 85 + 60 + 60 = 350（元）', 'calc'))
        return finishStopped(strategy, budget, calls, steps, used, true);
      plan = PLAN_REV1;
      total = 350;
      within = total <= budget;
      if (!within) {
        add('thought', `方案 B 仍超预算 ${budget} 元。再砍：取消西湖游船（省 70 元），西湖边步行同样能看风景。`);
        if (!tool('calculate', '75 + 85 + 60 + 60', '75 + 85 + 60 + 60 = 280（元）', 'calc'))
          return finishStopped(strategy, budget, calls, steps, used, true);
        plan = PLAN_REV2;
        total = 280;
        within = total <= budget;
      }
    } else {
      add('thought', '没有计算器，无法精确核算；采取最保守方案：取消游船并选平价餐饮，确保不超过预算。');
      plan = PLAN_REV2;
      total = 280;
      within = budget >= 280;
      conservative = true;
    }
    add('thought', within ? `新方案合计 ${total} 元 ≤ 预算 ${budget} 元，通过复核。` : '预算实在太紧，建议减少一顿正餐或缩短行程。');
  } else if (verified) {
    add('thought', `复核：${total} 元 ≤ 预算 ${budget} 元，无需修改。`);
    checkedBudget = true;
  } else {
    add('thought', '无法用工具核算预算，只能选择保守方案并注明“未经精确核算”。');
    plan = PLAN_REV2;
    total = 280;
    within = budget >= 280;
    checkedBudget = true;
    conservative = true;
  }

  const finalTotal = total ?? 0;
  add('final', `${planSentence(plan, finalTotal)}${verified ? '天气、价格与预算均已用工具核实。' : '（预算与价格未经工具精确核算，建议出行前再确认。）'}`);

  const flags: Flag[] = [];
  if (tools.weather && used.has('weather')) flags.push({ ok: true, text: '天气已核实' });
  else flags.push({ ok: false, text: '天气未核实' });
  if (tools.spots && used.has('spots')) flags.push({ ok: true, text: '景点与门票已查' });
  else flags.push({ ok: false, text: '景点信息靠记忆' });
  if (tools.food && used.has('food')) flags.push({ ok: true, text: '餐厅价格已查' });
  else flags.push({ ok: false, text: '餐饮价格靠估算' });
  if (verified) flags.push({ ok: within !== false, text: within ? `复核通过：${finalTotal} ≤ ${budget} 元` : '预算仍然超支' });
  else flags.push({ ok: false, text: '预算靠估算，未用计算器' });

  let q = 52;
  if (used.has('weather')) q += 10;
  if (used.has('spots')) q += 8;
  if (used.has('food')) q += 7;
  if (used.has('calc')) q += 10;
  if (revised) q += 6;
  else if (checkedBudget) q += 4;
  if (within === false) q -= 18;
  if (conservative) q -= 4;
  if (used.has('calc') === false) q -= 2;

  return {
    steps,
    calls,
    stopped: false,
    result: {
      quality: clamp(q, 0, 96),
      verdict: within === false ? '已反思，但预算仍不够' : revised ? '发现超支 → 调整 → 复核通过' : '一站式查证 + 主动复核',
      items: plan,
      total: finalTotal,
      verified,
      within,
      flags,
      note: revised
        ? '反思循环起效了：先完整规划并核算，发现超预算后主动用更便宜的同类型选项替换，再次核算直到满足约束。这就是“测试时多算几步”的价值。'
        : '即使没有超支，它也主动用计算器复核了一遍；真实智能体里，反思还能检查事实矛盾、工具报错与遗漏条件。',
    },
  };
}

function finishStopped(
  strategy: Strategy,
  budget: number,
  calls: number,
  steps: LogStep[],
  used: Set<string>,
  hasAny: boolean,
): Script {
  steps.push({ kind: 'final', text: '（回答不完整）根据已查到的部分信息：西湖与灵隐寺值得一去，但预算和餐饮安排还没来得及确认。' });
  const flags: Flag[] = [];
  if (used.has('weather')) flags.push({ ok: true, text: '天气已核实' });
  else flags.push({ ok: false, text: '天气未核实' });
  if (used.has('spots')) flags.push({ ok: true, text: '景点已查' });
  else flags.push({ ok: false, text: '景点未查全' });
  flags.push({ ok: false, text: '达到最大步数，任务中止' });
  return {
    steps,
    calls,
    stopped: true,
    result: {
      quality: clamp(36 + used.size * 4, 0, 56),
      verdict: '步数耗尽，任务半途而止',
      items: used.has('spots')
        ? [
            { name: '灵隐寺（飞来峰景区）', cost: 75 },
            { name: '西湖漫步', cost: 0 },
          ]
        : [{ name: '西湖漫步（未核实）', cost: 0 }],
      total: null,
      verified: false,
      within: null,
      flags,
      note: `最大工具步数上限被打满（共 ${calls} 步）。智能体需要足够的“行动预算”才能完成多步任务：把 maxSteps 调大，或者减少不必要的工具调用。`,
    },
  };
}

export default function Lab30Agent() {
  const [strategy, setStrategy] = useState<Strategy>('reflect');
  const [budget, setBudget] = useState(480);
  const [maxSteps, setMaxSteps] = useState(8);
  const [tools, setTools] = useState<Record<ToolKey, boolean>>({ weather: true, spots: true, food: true, calc: true });
  const [visible, setVisible] = useState(0);
  const [running, setRunning] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);

  const script = useMemo(
    () => buildScript(strategy, budget, maxSteps, tools),
    [strategy, budget, maxSteps, tools.weather, tools.spots, tools.food, tools.calc],
  );

  const configKey = `${strategy}|${budget}|${maxSteps}|${tools.weather}|${tools.spots}|${tools.food}|${tools.calc}`;
  useEffect(() => {
    setVisible(0);
    setRunning(false);
  }, [configKey]);

  useEffect(() => {
    if (!running) return;
    if (visible >= script.steps.length) {
      setRunning(false);
      return;
    }
    const id = setInterval(() => {
      setVisible((v) => {
        if (v >= script.steps.length) {
          setRunning(false);
          return v;
        }
        return Math.min(script.steps.length, v + 1);
      });
    }, 720);
    return () => clearInterval(id);
  }, [running, visible, script.steps.length]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [visible]);

  const resetAll = () => {
    setStrategy('reflect');
    setBudget(480);
    setMaxSteps(8);
    setTools({ weather: true, spots: true, food: true, calc: true });
    setVisible(0);
    setRunning(false);
  };
  useLabReset(resetAll);

  const toggleTool = (k: ToolKey) => setTools((prev) => ({ ...prev, [k]: !prev[k] }));
  const done = visible >= script.steps.length && script.steps.length > 0;
  const shown = script.steps.slice(0, visible);
  const lastKind = shown.length ? shown[shown.length - 1].kind : 'goal';
  const activeNode = lastKind === 'thought' ? 'think' : lastKind === 'action' || lastKind === 'stop' ? 'act' : lastKind === 'observation' ? 'obs' : lastKind === 'final' ? 'final' : lastKind === 'goal' ? 'goal' : 'goal';
  const callsShown = shown.filter((s) => s.kind === 'action').length;
  const stratInfo = STRATS.find((s) => s.value === strategy)!;

  const kindMeta: Record<StepKind, { label: string; cls: string }> = {
    thought: { label: '思考', cls: 'is-thought' },
    action: { label: '行动', cls: 'is-action' },
    observation: { label: '观察', cls: 'is-obs' },
    final: { label: '回答', cls: 'is-final' },
    stop: { label: '中止', cls: 'is-stop' },
  };

  return (
    <LabFrame
      title="智能体任务控制台"
      hint="同一个任务（杭州周六一日游，预算可调），四种工作方式。点“运行”看日志一步步展开：直接回答、只在心里想、边想边查（ReAct），还是查完再回头反思调整。试着关掉某个工具、调小最大步数或预算，看智能体如何应对。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="agent-loop" aria-label="智能体循环">
            {[
              { k: 'goal', n: '目标', sub: 'GOAL' },
              { k: 'think', n: '思考', sub: 'THOUGHT' },
              { k: 'act', n: '行动', sub: 'ACTION / TOOL' },
              { k: 'obs', n: '观察', sub: 'OBSERVATION' },
              { k: 'final', n: '回答', sub: 'FINAL' },
            ].map((node, i) => (
              <div className="agent-loop-item" key={node.k}>
                <div className={`agent-node ${activeNode === node.k ? 'is-active' : ''} ${['final'].includes(node.k) && done ? 'is-done' : ''}`}>
                  <span>{node.sub}</span>
                  <b>{node.n}</b>
                </div>
                {i < 4 && <span className="agent-arrow">→</span>}
              </div>
            ))}
            <span className="agent-loop-back">↺ 观察后带着新信息回到思考，直到得到回答</span>
          </div>

          <div className="agent-console">
            <div className="agent-console-head">
              <span>
                <Terminal size={13} /> 运行日志 · {strategy === 'direct' ? '无工具调用' : strategy === 'cot' ? '纯内部推理' : 'Thought → Action → Observation'}
              </span>
              <b>
                {visible} / {script.steps.length} 条 · 工具调用 {callsShown} / {maxSteps}
              </b>
            </div>
            <div className="agent-log" ref={logRef}>
              {visible === 0 && (
                <div className="agent-empty">
                  <p>等待运行……</p>
                  <span>按下方「运行」按钮，或点「单步」一条条看智能体怎样思考、调用工具、修正计划。</span>
                </div>
              )}
              {shown.map((s, i) => {
                const km = kindMeta[s.kind];
                return (
                  <div className={`agent-entry ${km.cls}`} key={i}>
                    <span className="ae-badge">{km.label}</span>
                    <div className="ae-body">
                      {s.tool && <div className="ae-tool">{s.tool}</div>}
                      <p>{s.text}</p>
                    </div>
                  </div>
                );
              })}
              {running && <div className="agent-typing">正在思考下一步…</div>}
            </div>
          </div>

          {done && script.result && (
            <div className={`agent-result ${script.stopped ? 'is-stopped' : ''}`}>
              <div className="ar-head">
                <div>
                  <div className="ar-kicker">FINAL DELIVERABLE · 任务交付</div>
                  <div className="ar-verdict">{script.result.verdict}</div>
                </div>
                <div className="ar-score">
                  <b>{script.result.quality}</b>
                  <span>综合质量（示意）</span>
                </div>
              </div>
              <div className="ar-grid">
                <div className="ar-plan">
                  <div className="ar-plan-title">
                    行程与花费
                    <span>
                      预算 {budget} 元 ·{' '}
                      {script.result.total === null ? (
                        '合计未知'
                      ) : (
                        <>
                          合计 {script.result.verified ? '' : '约 '}
                          {script.result.total} 元
                        </>
                      )}
                    </span>
                  </div>
                  {script.result.items.map((it, i) => (
                    <div className="ar-item" key={i}>
                      <span>{it.name}</span>
                      <i />
                      <b>{it.cost === 0 ? '免费' : `${it.cost} 元`}</b>
                    </div>
                  ))}
                  {script.result.total !== null && (
                    <div className="ar-total">
                      <span>总计</span>
                      <b>{script.result.total} 元</b>
                      <em className={script.result.within === true ? 'is-ok' : script.result.within === false ? 'is-bad' : 'is-unk'}>
                        {script.result.within === true
                          ? `在预算内（剩 ${Math.max(0, budget - script.result.total)} 元）`
                          : script.result.within === false
                            ? `超出预算 ${script.result.total - budget} 元`
                            : '预算未核算'}
                      </em>
                    </div>
                  )}
                </div>
                <div className="ar-flags">
                  <div className="ar-plan-title">可靠性检查</div>
                  {script.result.flags.map((f, i) => (
                    <div key={i} className={`ar-flag ${f.ok ? 'is-ok' : 'is-bad'}`}>
                      <span>{f.ok ? '✓' : '✕'}</span>
                      {f.text}
                    </div>
                  ))}
                </div>
              </div>
              <div className="ar-note">{script.result.note}</div>
            </div>
          )}

          <div className="btn-row">
            <LabBtn
              variant="primary"
              onClick={() => {
                if (done) {
                  setVisible(0);
                  setRunning(true);
                } else setRunning((r) => !r);
              }}
            >
              {running ? <Pause size={14} /> : done ? <RotateCcw size={14} /> : <Play size={14} />}
              {running ? '暂停运行' : done ? '重新运行' : '运行智能体'}
            </LabBtn>
            <LabBtn onClick={() => { setRunning(false); setVisible((v) => Math.min(script.steps.length, v + 1)); }} disabled={done}>
              <StepForward size={14} /> 单步
            </LabBtn>
            <LabBtn
              onClick={() => {
                setRunning(false);
                setVisible(script.steps.length);
              }}
              disabled={done}
            >
              快进到结束
            </LabBtn>
            <LabBtn onClick={() => { setRunning(false); setVisible(0); }}>
              <RotateCcw size={13} /> 清空日志
            </LabBtn>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">智能体工作方式</div>
            <LabSegmented
              compact
              options={STRATS.map((s) => ({ value: s.value, label: s.label.replace('（CoT）', '').replace('ReAct：边想边查', 'ReAct').replace('反思式 ReAct', 'ReAct + 反思') }))}
              value={strategy}
              onChange={setStrategy}
            />
            <div className="lab-note">{stratInfo.desc}</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">任务与资源约束</div>
            <LabSlider label="总预算（元）" value={budget} min={300} max={1200} step={25} onChange={setBudget} format={(v) => `¥ ${v}`} />
            <LabSlider label="最大工具步数 maxSteps" value={maxSteps} min={3} max={10} step={1} onChange={setMaxSteps} format={(v) => `${v} 步`} />
            <div className="lab-note">
              默认草稿方案合计 605 元。把预算降到 600 以下再切到“ReAct”和“ReAct + 反思”对比；把步数降到 3，看它连工具都没查完就被迫中止。
            </div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">允许使用的工具 · 可以逐个关掉</div>
            <div className="agent-tools">
              {TOOLS.map((t) => (
                <button
                  type="button"
                  key={t.key}
                  className={`agent-tool ${tools[t.key] ? 'is-on' : ''}`}
                  onClick={() => toggleTool(t.key)}
                  aria-pressed={tools[t.key]}
                >
                  <span className="at-switch">{tools[t.key] ? 'ON' : 'OFF'}</span>
                  <span className="at-text">
                    <b>{t.label}</b>
                    <em>{t.desc}</em>
                  </span>
                </button>
              ))}
            </div>
            <div className="lab-note">关闭“计算器”：ReAct 无法核算预算，反思智能体只能保守地选更省的方案；关闭“天气查询”：回答里就会多一条“未核实”的风险提示。</div>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">实时读数</div>
            <div className="stat-grid">
              <StatTile label="配置的工作方式" value={stratInfo.label} />
              <StatTile label="已调用工具" value={`${callsShown} / ${maxSteps}`} accent />
              <StatTile label="日志进度" value={`${visible} / ${script.steps.length}`} />
              <StatTile label="最终质量" value={done && script.result ? `${script.result.quality} 分` : '运行后揭晓'} sub={done && script.result ? script.result.verdict : '示意评分'} />
            </div>
            <LabNote>
              <b>智能体的核心循环：</b>观察环境或任务 → 思考下一步 → 调用工具改变/获取信息 → 观察结果 → 再思考……直到任务完成。
              真实智能体（编程助手、浏览器代理、Deep Research）都是这个循环；区别只在于工具更多、上下文更长（第 26 章）、权限与安全边界更复杂。
            </LabNote>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
