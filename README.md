# AI 内景 · INSIDE AI

**30 个可以亲手拆开的智能原理** —— 一套面向零基础读者的互动式 AI 百科。

从一颗会投票的神经元出发，经过反向传播、过拟合、卷积网络、词嵌入、注意力、Transformer、分词、KV Cache、预训练、SFT、LoRA、强化学习、RLHF / DPO，一路讲到上下文窗口、RAG、模型压缩、评测安全与智能体。**30 个章节 = 30 个可以在浏览器里实时运行的交互实验**，其中 6 个场景使用 Three.js 实时 3D 渲染（含首页神经网络雕塑）。

## 快速开始

需要 Node.js 20+（开发时使用 Node 24 / pnpm 12）。

```bash
pnpm install        # 或 npm install
pnpm dev            # 打开 http://127.0.0.1:5173
pnpm build          # 类型检查 + 生产构建，输出到 dist/
pnpm preview        # 本地预览生产构建
```

> 建议使用开启了 WebGL 的桌面版 Chrome / Edge / Safari；所有计算（神经网络训练、Q-learning、BPE、TF-IDF 检索、3D 场景）都发生在浏览器本地，不上传任何数据。

## macOS 桌面版与 AI 助学

桌面版把网站封装成原生 macOS 应用（Electron），并在页面底部内置了一个悬浮的 **AI 助学对话框「小内」**。

```bash
pnpm dev:desktop    # 开发模式：Vite + Electron
pnpm build:desktop  # 构建渲染进程与主进程
pnpm start:desktop  # 用 Electron 启动已构建版本
pnpm dist:mac       # 打包 macOS x64 的 .app / .dmg / .zip，输出到 release/
pnpm dist:mac:arm64 # Apple Silicon 版本
```

打包产物位于 `release/`：`AI 内景-1.0.0-x64.dmg`（安装镜像）和 `AI 内景.app`。应用未做 Apple 公证，首次打开若被拦截，可在「系统设置 → 隐私与安全性」中点击「仍要打开」，或执行 `xattr -dr com.apple.quarantine "/Applications/AI 内景.app"`。

### AI 助学功能

- **自带 API / Key**：在对话框右上角「设置」里填写服务商（DeepSeek、OpenAI、Kimi、智谱、通义千问、硅基流动、Ollama 本地或任意 OpenAI 兼容接口）、Base URL、API Key 与模型名，支持「保存并测试连接」。Key 用 macOS 钥匙串（`safeStorage`）加密后保存在本机 `~/Library/Application Support/AI 内景/ai-config.json`，不会上传到别处；AI 请求由主进程发出，不受页面离线策略限制。
- **底部悬浮对话框**：默认收起为一条迷你输入条，点击展开为紧凑对话窗；发送问题后自动变大展示完整内容。支持流式输出、Markdown / LaTeX 公式 / 代码块 / 表格渲染、复制、重新生成、停止生成、`⌘J` 快捷键。
- **章节感知**：自动把当前章节的标题与正文节选注入系统提示词，回答紧扣你正在学的那一页。
- **记忆功能**：AI 会在对话中自动提炼值得长期记住的信息（学习目标、薄弱环节、偏好等）存入「长期记忆」，后续对话自动带入；也可以手动添加、删除或关闭记忆。
- **Skill 技能**：内置 12 种教学技能（苏格拉底式提问、费曼式讲解、出题检验、代码演示、错题复盘、章节速记卡、深挖追问、多角度类比、公式推导、概念对比表、真实应用、费曼自检），可在「技能」面板挂载到本轮对话，或永久停用某个技能。
- **对话记录**：所有对话保存在本机，支持多会话切换、重命名、删除。

## 内容结构（6 幕 · 30 章）

| 幕 | 主题 | 章节 |
| --- | --- | --- |
| I | 智能的零件 | 01 神经元 · 02 张量 · 03 矩阵乘法 · 04 梯度下降（3D）· 05 反向传播 |
| II | 网络怎样变聪明 | 06 多层感知机（真实训练）· 07 损失函数 · 08 优化器竞速 · 09 过拟合 · 10 初始化与归一化 |
| III | 表示、感知与注意力 | 11 卷积网络 · 12 感受野与池化（3D）· 13 词嵌入（3D）· 14 注意力机制 · 15 Transformer（3D） |
| IV | 语言模型的里里外外 | 16 BPE 分词 · 17 下一词概率 · 18 位置编码（3D）· 19 KV Cache · 20 解码策略 |
| V | 训练：从通才到助手 | 21 预训练（真实小型语言模型 + 缩放定律计算器）· 22 指令微调 SFT · 23 LoRA · 24 强化学习 Q-learning · 25 RLHF / DPO |
| VI | 上下文、系统与智能体 | 26 上下文窗口 · 27 RAG · 28 量化 / 剪枝 / 蒸馏 · 29 评估与安全 · 30 智能体与推理 |

每一章都采用相同的学习节奏：

1. **先动手**：一个完整可交互的实验，所有参数可调、可重置、带预设场景；
2. **拆解原理**：面向零基础的文字 + KaTeX 公式 + 步骤图 / 对比表 / 直觉提示 / 误区辨析；
3. **换个角度**：生活化类比、真实世界应用与常见误解；
4. **小测验**：2 道带即时解释的选择题；
5. **带走三句话**：要点回顾与上一章 / 下一章导航。

## 交互与体验特性

- **30 个专属互动实验**，而不是静态配图：
  - 真实在浏览器里训练：MLP 分类器（前向 + 反向传播 + 实时决策边界）、字符级语言模型预训练（真实梯度下降）、Q-learning 网格世界（可编辑地图）、BPE 合并、TF-IDF 向量检索。
  - **6 个 WebGL 3D 场景**：首页神经网络雕塑 + 5 个章节场景（梯度下降 3D 山谷、卷积感受野 3D 望远镜、3D 词向量星系、位置编码 3D 螺旋、Transformer 流水线）。
  - 每个实验都有滑杆、分段开关、预设场景、画布拖动 / 点击 / 绘制等直接操作。
- **完整的阅读系统**：6 幕章节侧边栏、Hash 路由深链（`#/ch/01` … `#/ch/30`）、`⌘K / Ctrl+K` 课程搜索、浅色 / 深色主题、阅读进度与「已动手」记录（localStorage）、上一章 / 下一章与随机探索。
- **响应式**：桌面端三栏阅读（目录 / 实验 / 小抄），移动端抽屉导航 + 自适应布局；复杂画布支持窄屏横向滚动或紧凑绘制。
- **视觉系统**：`Noto Serif SC` 标题 + `Noto Sans SC` 正文 + `JetBrains Mono` / `Space Grotesk` 标注，纸质纹理底色与「科学仪器」风格的深色实验舱；六幕各有独立主题色。
- **教学严谨性说明**：所有简化 / 模拟之处都在页面内明确标注（例如 RAG 使用字面 n-gram TF-IDF 代替神经嵌入、部分动力学为示意曲线、缩放定律为 Chinchilla 参数化近似）。

## 技术栈

- [Vite 8](https://vite.dev/) + [React 19](https://react.dev/) + TypeScript
- [Three.js](https://threejs.org/)（`OrbitControls` + 自研 `ThreeStage` 封装，按需构建 / 释放场景）
- [KaTeX](https://katex.org/) 渲染公式
- [Fontsource](https://fontsource.org/) 本地打包中英文字体
- 图标：[lucide-react](https://lucide.dev/)

## 目录结构

```
src/
  main.tsx / App.tsx          路由、主题、进度、搜索面板
  styles/                     设计系统、章节排版与 30 个实验的样式
  components/                 ThreeStage、NeuralSculpture、LabFrame、控件套件、Quiz、Prose 组件
  pages/                      Home、Chapter
  content/                    act1.tsx … act6.tsx：30 章的全部文字、公式、小测与元数据
  labs/                       Lab01Neuron.tsx … Lab30Agent.tsx：30 个亲手实验
  lib/                        canvas hooks、数学 / 随机工具、上下文
  types.ts
```

## 开发提示

- 所有实验都是自包含的 React 组件，通过 `<LabFrame>` 接入统一的「重置实验」注册机制（`useLabReset`）与进度追踪（`LabFrame` 内首次指针 / 键盘交互即记为「已动手」）。
- 新增章节：在 `src/content/actN.tsx` 中按 `Chapter` 类型补充元数据、`Principles` 组件与 `Lab` 组件，并在 `src/content/index.ts` 中汇总即可自动进入侧边栏、首页图谱、搜索与上一章 / 下一章。
- 生产构建 `dist/` 为纯静态文件，可直接部署到任何静态托管服务（路由使用 Hash，无需服务端重写规则）。

---

AI 内景 · 把智能拆开给你看。
