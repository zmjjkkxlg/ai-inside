# AGENTS.md

AI 内景（INSIDE AI）：面向零基础读者的交互式 AI 百科。30 个章节 = 30 个可在浏览器里实时运行的实验（6 个 Three.js 3D 场景）。同时封装为 Electron 桌面应用，内置 AI 助学「小内」。

## 命令

```bash
pnpm dev            # 浏览器开发（http://127.0.0.1:5173）
pnpm build          # tsc --noEmit + vite build，输出 dist/
pnpm dev:desktop    # Vite + Electron 开发
pnpm build:desktop  # 构建渲染进程与主进程
pnpm dist:mac       # 打包 macOS 到 release/
```

## 目录

```
src/
  main.tsx / App.tsx    路由（Hash）、主题、进度、搜索面板
  content/act1-6.tsx    30 章的文字、公式、小测与元数据（按幕分文件）
  labs/Lab01-30.tsx     30 个亲手实验，自包含 React 组件
  components/           ThreeStage、LabFrame、控件套件、Quiz、Prose
  pages/                Home、Chapter
  lib/                  math（数学/随机工具）、canvas（useCanvas）、context、nav
  ai/                   渲染层 AI 助学 UI（AiTutor 及设置/记忆/技能/历史面板）
  main/                 Electron 主进程：config、chat、ipc、memory、skills、preload
  shared/ai-config.ts   main 与 ai 共用的配置判定规则
  styles/               设计系统、章节排版、实验样式、AI 样式
scripts/                主进程构建与提交前大小检查
```

## 项目特有的坑

- 主进程与渲染层分离：AI 请求只由主进程 Node `fetch` 发出；渲染层受 `webRequest` 白名单限制，只允许 `file://`、devtools、data/blob 与开发服务器。
- API Key 用 `safeStorage` 加密存入 `ai-config.json`，对外只暴露 `publicConfig()`（含 `hasKey` / `keyHint`），不要把完整 Key 传给渲染层。
- 「是否已配置 AI」「对话默认标题」「写入记忆」等规则统一在 `src/shared/ai-config.ts` 与 `src/main/memory.ts`，不要在各处重写。
- 新增章节：在 `src/content/actN.tsx` 补元数据、`Principles`、`Lab`，并在 `src/content/index.ts` 汇总。
- 新增实验：用 `<LabFrame>` 包裹，`useLabReset` 注册重置；首次交互即记为「已动手」。
- 共享工具在 `src/lib/math.ts`（`gauss`、`clamp`、`softmax`、`withAlpha`、`roundRect` 等），不要在各 lab 里复制一份。
- 提交前钩子会拒绝超过 20 KB（约 5,000 token）的暂存文件，按报错拆文件再提交。
- 写新函数、新规则前，先搜项目里有没有现成的。

## 文档路标

- 功能与内容结构、技术栈、开发提示：`README.md`
