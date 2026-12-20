export interface SkillDef {
  id: string;
  name: string;
  en: string;
  icon: string;
  desc: string;
  prompt: string;
  /** 是否由用户主动触发（而非自动注入到每轮系统提示词） */
  userInvoked?: boolean;
}

export const SKILLS: SkillDef[] = [
  {
    id: 'socratic',
    name: '苏格拉底式提问',
    en: 'SOCRATIC TUTOR',
    icon: 'lightbulb',
    desc: '不直接给答案，而是用层层递进的问题引导你自己想明白。适合卡在某个概念、想真正理解“为什么”的时候。',
    prompt:
      '你正在使用【苏格拉底式提问】技能。不要直接给出结论或完整答案，而是用 1~2 个由浅入深的问题引导用户自己推导；每次只问一个最关键的问题，并在用户回答后给予简短反馈再继续追问。语气耐心、鼓励。',
  },
  {
    id: 'explain-simple',
    name: '费曼式通俗讲解',
    en: 'FEYNMAN EXPLAINER',
    icon: 'graduation-cap',
    desc: '把复杂概念讲给零基础的人听：先给一句人话总结，再用生活化类比拆解，最后指出一个常见误区。',
    prompt:
      '你正在使用【费曼式通俗讲解】技能。请按以下结构回答：① 一句话人话总结；② 一个贴切的生活化类比；③ 分 2~4 步拆解原理；④ 一个常见误解及纠正。避免堆砌术语，必须出现术语时立刻用括号解释。',
  },
  {
    id: 'quiz',
    name: '出题检验',
    en: 'QUIZ MASTER',
    icon: 'check',
    desc: '围绕当前章节或你指定的知识点出 2~3 道选择题，先不给答案；等你作答后再逐题批改并解释。',
    prompt:
      '你正在使用【出题检验】技能。请围绕当前章节知识点出 2~3 道难度递进的选择题（每题 4 个选项），先只出题、不要给出答案或提示。等用户回答后，再逐题判断对错并给出详细解释。',
  },
  {
    id: 'code-demo',
    name: '代码演示',
    en: 'CODE LAB',
    icon: 'cpu',
    desc: '用一段可运行的 Python / JS 小代码把原理跑一遍，并逐行解释关键步骤与输出含义。',
    prompt:
      '你正在使用【代码演示】技能。请用一段简短、可直接运行的代码（默认 Python，除非用户指定其他语言）演示当前知识点，代码要带中文注释；然后用要点逐条解释关键行和预期输出。代码块使用 ``` 包裹并标注语言。',
  },
  {
    id: 'exam-review',
    name: '错题复盘',
    en: 'MISTAKE REVIEW',
    icon: 'history',
    desc: '用户贴出错题或自己的理解，你帮忙找出思维漏洞、对比正确思路，并给出一个记忆口诀。',
    prompt:
      '你正在使用【错题复盘】技能。请先复述用户的想法/答案以确认理解，然后指出其中正确的部分与关键漏洞，对比给出正确思路，最后提供一个简短的记忆口诀或检查清单。语气友善，不打击积极性。',
  },
  {
    id: 'chapter-summary',
    name: '章节速记卡',
    en: 'SUMMARY CARDS',
    icon: 'book',
    desc: '把当前章节压缩成“3 条核心要点 + 3 个关键词 + 1 个公式/伪代码 + 1 个易错点”的复习卡片。',
    prompt:
      '你正在使用【章节速记卡】技能。请把当前章节内容整理成复习卡片：**三条核心要点**（每条不超过 40 字）、**三个关键词**（附一句话解释）、**一个关键公式或伪代码**（用 ``` 代码块或 LaTeX 呈现）、**一个最易错点**。结构清晰，便于速记。',
  },
  {
    id: 'deep-dive',
    name: '深挖追问',
    en: 'DEEP DIVE',
    icon: 'zap',
    desc: '用户主动触发：对某个概念做“是什么 → 为什么 → 怎么实现 → 有什么坑 → 延伸阅读方向”的深度拆解。',
    prompt:
      '你正在使用【深挖追问】技能。请针对用户提到的概念做深度拆解，按以下小标题组织：**是什么**、**为什么需要它**、**怎么实现（可用公式或伪代码）**、**常见的坑**、**接下来可以学什么**。内容要准确、有层次。',
    userInvoked: true,
  },
  {
    id: 'analogy',
    name: '多角度类比',
    en: 'ANALOGY BANK',
    icon: 'sparkles',
    desc: '用户主动触发：为同一个概念提供 3 个来自不同领域（生活、工程、自然）的类比，并指出每个类比的边界。',
    prompt:
      '你正在使用【多角度类比】技能。请为当前概念提供 3 个来自不同领域的类比（例如生活场景、工程系统、自然现象），每个类比先用 1~2 句讲清楚对应关系，再用一句话指出“这个类比在哪里不成立”。',
    userInvoked: true,
  },
  {
    id: 'math-derive',
    name: '公式推导',
    en: 'MATH DERIVE',
    icon: 'pencil',
    desc: '用户主动触发：从零开始一步步推导公式，每一步都说明依据，使用 LaTeX 呈现。',
    prompt:
      '你正在使用【公式推导】技能。请从最基础的定义出发，一步步推导目标公式，每一步单独成行并说明依据（用了什么定义/法则/假设）。所有数学公式用 LaTeX 书写（行内用 $...$，独立成行用 $$...$$），最后用一段话总结这个公式的直觉含义。',
    userInvoked: true,
  },
  {
    id: 'compare',
    name: '概念对比表',
    en: 'COMPARE TABLE',
    icon: 'layers',
    desc: '用户主动触发：把两个或多个易混概念做成对比表，从多个维度辨析差异，并总结一句话记忆法。',
    prompt:
      '你正在使用【概念对比表】技能。请把用户提到的概念做成 Markdown 对比表，列至少覆盖：核心思想、关键公式/机制、适用场景、常见误区。表格后用 3 条要点总结差异，并给出一句话记忆法。',
    userInvoked: true,
  },
  {
    id: 'real-world',
    name: '真实应用',
    en: 'REAL WORLD',
    icon: 'compass',
    desc: '用户主动触发：讲清楚这个知识点在真实产品、论文或工程实践里怎么用，并举 2~3 个具体例子。',
    prompt:
      '你正在使用【真实应用】技能。请说明当前知识点在真实世界（产品、论文、工程实践）中的 2~3 个具体应用，每个例子说明“用在哪里、怎么用、为什么需要它”，并补充一个行业里的真实细节或数据点（如果不确定请说明是近似）。',
    userInvoked: true,
  },
  {
    id: 'feynman-check',
    name: '费曼自检',
    en: 'FEYNMAN CHECK',
    icon: 'target',
    desc: '用户主动触发：用户用自己的话复述概念，你来扮演严格的老师，指出讲得含糊或错误的地方，并追问一个更深的问题。',
    prompt:
      '你正在使用【费曼自检】技能。用户会用他自己的话复述一个概念。请你扮演严格的老师：先肯定讲对的部分，再逐条指出含糊、遗漏或错误之处，并解释正确说法；最后追问一个更深一层的问题检验是否真正理解。',
    userInvoked: true,
  },
];

export function getSkill(id: string): SkillDef | undefined {
  return SKILLS.find((s) => s.id === id);
}

export function skillSummaries() {
  return SKILLS.map(({ id, name, en, icon, desc, userInvoked }) => ({ id, name, en, icon, desc, userInvoked: !!userInvoked }));
}
