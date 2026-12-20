import type { BrowserWindow } from 'electron';
import { loadConfig } from './config';
import { getSkill, SKILLS } from './skills';
import { loadStore, saveStore, newId, type ChatMessage } from './memory';

export interface ChatPayload {
  conversationId: string;
  chapterId: string | null;
  chapterTitle: string;
  chapterContext: string;
  message: string;
  skillIds: string[];
  retry?: boolean;
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const BASE_SYSTEM = `你是「AI 内景」互动百科内置的 AI 助学老师，名字叫「小内」。你的学生大多是零基础或初学者，正在学习人工智能原理。

教学原则：
1. 准确、耐心、循序渐进；先给直觉，再给定义，必要时给公式（用 LaTeX：行内 $...$，独立成行 $$...$$）或简短代码（用 \`\`\` 代码块并标注语言）。
2. 回答要紧扣学生当前所在的章节与问题，不要跑题；善用类比和生活例子。
3. 回答使用简体中文，结构清晰，适度使用 Markdown（加粗、列表、小标题），但不要冗长堆砌。
4. 如果学生的问题包含错误理解，先温和指出，再解释正确概念。
5. 如果学生让你做作业或直接要答案，优先引导他理解思路，再给必要提示。

【记忆机制】如果你发现学生透露了值得长期记住的信息（例如学习目标、薄弱环节、偏好、常犯错误、背景知识），请在回答的最末尾追加一个独立段落：
<memory>用一句话记录的内容</memory>
可以有多条，每条一个 <memory> 标签。只记录长期有用的事实，不要记录临时闲聊。如果本次没有值得记忆的新信息，就完全不要输出 <memory> 标签。`;

function skillCatalogBlock(disabled: string[]): string {
  const enabled = SKILLS.filter((s) => !disabled.includes(s.id));
  if (!enabled.length) return '';
  const lines = enabled.map((s) => `- ${s.name}${s.userInvoked ? '（用户主动触发）' : ''}：${s.desc}`);
  return `\n\n【可用技能】你拥有以下教学技能。当用户的问题明显适合某个非「用户主动触发」的技能时，请主动采用该技能的方法回答，并在回答开头用「技能：技能名」标注：\n${lines.join('\n')}`;
}

function activeSkillsBlock(skillIds: string[], disabled: string[]): string {
  const active = skillIds
    .filter((id) => !disabled.includes(id))
    .map((id) => getSkill(id))
    .filter((s): s is NonNullable<typeof s> => !!s);
  if (!active.length) return '';
  return '\n\n' + active.map((s) => s.prompt).join('\n\n');
}

function memoryBlock(memoryEnabled: boolean): string {
  if (!memoryEnabled) return '';
  const store = loadStore();
  const mems = store.memories.slice(-40);
  if (!mems.length) return '\n\n【关于这位学生的长期记忆】暂无。';
  return `\n\n【关于这位学生的长期记忆】请自然地运用这些信息因材施教（不要生硬复述）：\n${mems.map((m) => `- ${m.content}`).join('\n')}`;
}

function chapterBlock(title: string, context: string): string {
  if (!title && !context) return '';
  const clipped = context.trim().slice(0, 6500);
  return `\n\n【学生当前正在学习的章节】${title || '（未知章节）'}\n${clipped ? `以下是该章节的正文节选，请据此回答：\n"""\n${clipped}\n"""` : ''}`;
}

export function buildMessages(payload: ChatPayload, history: ChatMessage[]): OpenAiMessage[] {
  const cfg = loadConfig();
  const disabled = cfg.skillsEnabled ? cfg.disabledSkills : SKILLS.map((s) => s.id);
  let system = BASE_SYSTEM;
  system += skillCatalogBlock(disabled);
  system += activeSkillsBlock(payload.skillIds, disabled);
  system += memoryBlock(cfg.memoryEnabled);
  system += chapterBlock(payload.chapterTitle, payload.chapterContext);

  const msgs: OpenAiMessage[] = [{ role: 'system', content: system }];
  for (const m of history.slice(-24)) {
    if (m.content.trim()) msgs.push({ role: m.role, content: m.content });
  }
  msgs.push({ role: 'user', content: payload.message });
  return msgs;
}

/** 从模型输出中剥离 <memory>...</memory> 标签；未闭合的尾部也一并隐藏（流式时避免闪现） */
export function stripMemoryTags(raw: string): string {
  return raw
    .replace(/<memory>[\s\S]*?<\/memory>/g, '')
    .replace(/<memory>[\s\S]*$/, '')
    .replace(/<mem$|<memo$|<memor$|<memory$/, '')
    .replace(/\n{3,}/g, '\n\n');
}

export function extractMemories(raw: string): { clean: string; memories: string[] } {
  const memories: string[] = [];
  const clean = stripMemoryTags(raw).trim();
  for (const m of raw.matchAll(/<memory>([\s\S]*?)<\/memory>/g)) {
    const t = m[1].trim();
    if (t) memories.push(t);
  }
  return { clean, memories };
}

function endpoint(baseUrl: string, suffix: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${suffix}`;
}

function hasKeyOrLocal(baseUrl: string, apiKey: string): boolean {
  return !!apiKey || /127\.0\.0\.1|localhost/.test(baseUrl);
}

function summarizeError(text: string): string {
  try {
    const j = JSON.parse(text);
    const msg = j?.error?.message || j?.message || j?.msg;
    if (typeof msg === 'string') return msg.slice(0, 160);
  } catch {
    /* ignore */
  }
  return text.replace(/\s+/g, ' ').slice(0, 160) || '无详细信息';
}

export async function testConnection(): Promise<{ ok: boolean; message: string }> {
  const cfg = loadConfig();
  if (!cfg.baseUrl) return { ok: false, message: '请先填写 API 地址（Base URL）' };
  if (!hasKeyOrLocal(cfg.baseUrl, cfg.apiKey)) return { ok: false, message: '请先填写 API Key' };
  if (!cfg.model) return { ok: false, message: '请先填写模型名称' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(endpoint(cfg.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'user', content: '请只回复两个字：可用' }],
        max_tokens: 16,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, message: `连接失败（HTTP ${res.status}）：${summarizeError(text)}` };
    }
    const data = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string } }> } | null;
    const reply = data?.choices?.[0]?.message?.content?.trim() || '';
    return { ok: true, message: reply ? `连接成功，模型回复：${reply.slice(0, 30)}` : '连接成功' };
  } catch (err) {
    const e = err as Error;
    if (e.name === 'AbortError') return { ok: false, message: '连接超时，请检查网络或 API 地址' };
    return { ok: false, message: `连接失败：${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

const abortRegistry = new Map<string, () => void>();

export function abortRequest(requestId: string): void {
  abortRegistry.get(requestId)?.();
}

export async function runChat(win: BrowserWindow, requestId: string, payload: ChatPayload): Promise<void> {
  const send = (data: Record<string, unknown>) => {
    if (!win.isDestroyed()) win.webContents.send('ai:stream', { requestId, ...data });
  };

  const cfg = loadConfig();
  const store = loadStore();
  let conv = store.conversations.find((c) => c.id === payload.conversationId);
  if (!conv) {
    conv = {
      id: payload.conversationId,
      title: payload.message.trim().slice(0, 24) || '新对话',
      chapterId: payload.chapterId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      memoryIds: [],
    };
    store.conversations.unshift(conv);
    store.activeId = conv.id;
  }
  let history: ChatMessage[];
  if (payload.retry) {
    // 重新生成：丢弃末尾的助手回复，复用已有的最后一条用户消息
    const msgs = [...conv.messages];
    while (msgs.length && msgs[msgs.length - 1].role === 'assistant') msgs.pop();
    if (msgs.length && msgs[msgs.length - 1].role === 'user') {
      history = msgs.slice(0, -1);
      conv.messages = msgs;
    } else {
      history = msgs;
      conv.messages.push({ id: newId('m'), role: 'user', content: payload.message, ts: Date.now() });
    }
  } else {
    history = [...conv.messages];
    conv.messages.push({ id: newId('m'), role: 'user', content: payload.message, ts: Date.now() });
  }
  conv.updatedAt = Date.now();
  if (conv.title === '新对话' && payload.message.trim()) conv.title = payload.message.trim().slice(0, 24);
  saveStore(store);

  if (!cfg.baseUrl || !hasKeyOrLocal(cfg.baseUrl, cfg.apiKey) || !cfg.model) {
    send({ type: 'error', message: '还没有配置 AI。请点击右上角的设置，填写 API 地址、Key 与模型名称。' });
    return;
  }

  const messages = buildMessages(payload, history);
  const controller = new AbortController();
  let aborted = false;
  abortRegistry.set(requestId, () => {
    aborted = true;
    controller.abort();
  });

  let raw = '';
  let sentVisible = '';

  const finish = (finalContent: string, memories: string[]) => {
    const s = loadStore();
    const c = s.conversations.find((x) => x.id === payload.conversationId);
    if (c && finalContent.trim()) {
      c.messages.push({ id: newId('m'), role: 'assistant', content: finalContent, ts: Date.now() });
      c.updatedAt = Date.now();
    }
    if (memories.length && cfg.memoryEnabled) {
      for (const m of memories) {
        const content = m.slice(0, 300);
        if (content && !s.memories.some((x) => x.content === content)) {
          s.memories.push({ id: newId('mem'), content, createdAt: Date.now() });
        }
      }
    }
    saveStore(s);
    send({ type: 'done', content: finalContent, memories: cfg.memoryEnabled ? memories : [], aborted });
  };

  try {
    const res = await fetch(endpoint(cfg.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: cfg.temperature,
        max_tokens: cfg.maxTokens,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      throw new Error(`请求失败（HTTP ${res.status}）：${summarizeError(text)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const json = JSON.parse(data);
          const delta: string =
            json?.choices?.[0]?.delta?.content ?? json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? '';
          if (delta) {
            raw += delta;
            const visible = stripMemoryTags(raw);
            if (visible.length > sentVisible.length) {
              const chunk = visible.slice(sentVisible.length);
              sentVisible = visible;
              send({ type: 'delta', delta: chunk });
            }
          }
        } catch {
          /* 忽略无法解析的行 */
        }
      }
    }

    const { clean, memories } = extractMemories(raw);
    finish(clean || raw, memories);
  } catch (err) {
    const e = err as Error;
    const wasAborted = aborted || e.name === 'AbortError';
    if (raw.trim()) {
      const { clean, memories } = extractMemories(raw);
      finish(clean || raw, wasAborted ? [] : memories);
    } else {
      send({ type: 'error', message: wasAborted ? '已停止生成' : e.message || '请求失败' });
    }
  } finally {
    abortRegistry.delete(requestId);
  }
}
