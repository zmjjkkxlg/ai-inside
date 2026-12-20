import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  Copy,
  History,
  MessageSquarePlus,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { getBridge } from './bridge';
import { Markdown } from './Markdown';
import { SettingsPanel } from './SettingsPanel';
import { SkillsPanel } from './SkillsPanel';
import { MemoryPanel } from './MemoryPanel';
import { HistoryPanel } from './HistoryPanel';
import { SkillIcon } from './icons';
import type {
  AiConfigPublic,
  ChatMessage,
  Conversation,
  MemoryEntry,
  ProviderPreset,
  SkillSummary,
  StreamEvent,
} from './types';

type Panel = 'none' | 'settings' | 'skills' | 'memory' | 'history';
type Size = 'peek' | 'compact' | 'expanded';

const SUGGESTIONS: Record<string, string[]> = {
  general: ['今天该从哪里开始学？', '什么是神经网络？', '帮我制定一个学习计划'],
  '01': ['为什么一个神经元解决不了 XOR？', '权重和偏置到底有什么区别？', '激活函数为什么必须是非线性的？'],
  '04': ['梯度下降里的学习率太大会怎样？', '为什么梯度指向最陡的上坡方向？', '局部最小值和鞍点有什么区别？'],
  '05': ['反向传播的链式法则怎么理解？', '梯度消失是怎么发生的？', '为什么要保存中间激活值？'],
  '09': ['过拟合和欠拟合怎么区分？', '正则化为什么能防止过拟合？', 'dropout 是怎么工作的？'],
  '14': ['注意力机制里的 Q、K、V 分别是什么？', '为什么要除以根号 d？', '自注意力和交叉注意力有什么区别？'],
  '15': ['Transformer 为什么能取代 RNN？', '多头注意力有什么好处？', '残差连接解决了什么问题？'],
  '16': ['BPE 分词为什么能处理没见过的词？', '为什么中文通常更费 token？', 'BPE 和 WordPiece 有什么区别？'],
  '19': ['KV Cache 省掉了哪些计算？', 'KV Cache 为什么占那么多显存？', 'GQA 是怎么压缩 KV Cache 的？'],
  '21': ['缩放定律告诉了我们什么？', '预训练的目标函数是什么？', '为什么数据量比模型大小还重要？'],
  '23': ['LoRA 为什么能用很少的参数微调？', '秩 r 选多少合适？', 'LoRA 和全量微调有什么区别？'],
  '25': ['RLHF 和 DPO 有什么区别？', '奖励模型是怎么训练的？', 'KL 散度约束起什么作用？'],
  '27': ['RAG 和微调该怎么选？', '检索器是怎么找相关文档的？', 'RAG 为什么能减少幻觉？'],
  '30': ['ReAct 智能体是怎么思考的？', '工具调用是怎么实现的？', '思维链为什么能提升推理能力？'],
};

function newId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isConfigured(cfg: AiConfigPublic | null): boolean {
  if (!cfg) return false;
  return !!cfg.baseUrl && !!cfg.model && (cfg.hasKey || /127\.0\.0\.1|localhost/.test(cfg.baseUrl));
}

export function AiTutor({
  chapterId,
  chapterTitle,
  chapterContext,
}: {
  chapterId: string | null;
  chapterTitle: string;
  chapterContext: string;
}) {
  const bridge = useMemo(() => getBridge(), []);
  const [config, setConfig] = useState<AiConfigPublic | null>(null);
  const [providers, setProviders] = useState<ProviderPreset[]>([]);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [panel, setPanel] = useState<Panel>('none');
  const [size, setSize] = useState<Size>('peek');
  const [draft, setDraft] = useState('');
  const [activeSkills, setActiveSkills] = useState<string[]>([]);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [streamText, setStreamText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<string | null>(null);
  const stickRef = useRef(true);
  const streamingRef = useRef(false);
  streamingRef.current = streamingId !== null;
  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;
  const toastTimer = useRef<number | null>(null);

  const activeConv = useMemo(() => conversations.find((c) => c.id === activeId) ?? null, [conversations, activeId]);
  const messages = activeConv?.messages ?? [];
  const suggestions = SUGGESTIONS[chapterId ?? 'general'] ?? SUGGESTIONS.general;

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    (async () => {
      try {
        const [cfg, provs, sks, store] = await Promise.all([
          bridge.getConfig(),
          bridge.getProviders(),
          bridge.getSkills(),
          bridge.getStore(),
        ]);
        if (!alive) return;
        setConfig(cfg);
        setProviders(provs);
        setSkills(sks);
        setConversations(store.conversations);
        setActiveId(store.activeId ?? store.conversations[0]?.id ?? null);
        setMemories(store.memories);
      } catch {
        if (alive) setErrorText('初始化 AI 助学模块失败，请重启应用。');
      }
    })();
    return () => {
      alive = false;
    };
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return;
    const off = bridge.onStream((ev: StreamEvent) => {
      if (ev.requestId !== requestRef.current) return;
      if (ev.type === 'delta') {
        setStreamText((t) => t + ev.delta);
      } else if (ev.type === 'done') {
        requestRef.current = null;
        setStreamingId(null);
        setStreamText('');
        if (ev.content.trim()) {
          const convId = activeIdRef.current;
          setConversations((list) =>
            list.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    updatedAt: Date.now(),
                    messages: [...c.messages, { id: newId(), role: 'assistant', content: ev.content, ts: Date.now() }],
                  }
                : c,
            ),
          );
        }
        if (ev.memories.length) {
          void bridge.getStore().then((s) => {
            setMemories(s.memories);
            showToast(`小内记住了 ${ev.memories.length} 条新信息`);
          });
        }
      } else if (ev.type === 'error') {
        requestRef.current = null;
        setStreamingId(null);
        setStreamText('');
        setErrorText(ev.message);
        void bridge.getStore().then((s) => {
          setConversations(s.conversations);
          setActiveId(s.activeId ?? s.conversations[0]?.id ?? null);
        });
      }
    });
    return off;
  }, [bridge, showToast]);

  // 自动滚动到底部（用户向上翻看时不打扰）
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, streamText, panel, size]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setPanel('none');
        setSize((s) => (s === 'peek' ? 'compact' : 'peek'));
        window.setTimeout(() => inputRef.current?.focus(), 80);
      }
      if (e.key === 'Escape' && panel !== 'none') setPanel('none');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel]);

  const persistActive = useCallback(
    (id: string) => {
      setActiveId(id);
      activeIdRef.current = id;
      void bridge?.setActive(id);
    },
    [bridge],
  );

  const startNewConversation = useCallback(
    async (opts?: { keepExpanded?: boolean }): Promise<Conversation | null> => {
      if (!bridge) return null;
      const conv = await bridge.newConversation(chapterId);
      setConversations((list) => [conv, ...list.filter((c) => c.id !== conv.id)]);
      persistActive(conv.id);
      setPanel('none');
      if (!opts?.keepExpanded) setSize('compact');
      setErrorText(null);
      return conv;
    },
    [bridge, chapterId, persistActive],
  );

  const sendMessage = useCallback(
    async (raw?: string) => {
      if (!bridge || !config) return;
      const text = (raw ?? draft).trim();
      if (!text || streamingRef.current) return;

      if (!isConfigured(config)) {
        setPanel('settings');
        setSize('expanded');
        if (raw === undefined) setDraft(text);
        showToast('请先填写 API 地址、Key 和模型');
        return;
      }

      setErrorText(null);
      setDraft('');
      stickRef.current = true;
      const reqId = newId();
      requestRef.current = reqId;
      setStreamingId(reqId);
      setStreamText('');
      setSize('expanded');

      let convId = activeIdRef.current;
      let conv = convId ? conversations.find((c) => c.id === convId) ?? null : null;
      if (!conv) {
        const created = await startNewConversation({ keepExpanded: true });
        if (!created) return;
        convId = created.id;
      }
      const cid = convId as string;

      const userMsg: ChatMessage = { id: newId(), role: 'user', content: text, ts: Date.now() };
      setConversations((list) =>
        list.map((c) =>
          c.id === cid
            ? {
                ...c,
                title: c.messages.length === 0 && c.title === '新对话' ? text.slice(0, 24) : c.title,
                updatedAt: Date.now(),
                messages: [...c.messages, userMsg],
              }
            : c,
        ),
      );

      await bridge.send(reqId, {
        conversationId: cid,
        chapterId,
        chapterTitle,
        chapterContext,
        message: text,
        skillIds: activeSkills,
        retry: false,
      });
    },
    [bridge, config, draft, conversations, startNewConversation, chapterId, chapterTitle, chapterContext, activeSkills, showToast],
  );

  const stop = useCallback(() => {
    const id = requestRef.current;
    if (id && bridge) void bridge.abort(id);
  }, [bridge]);

  const retryLast = useCallback(async () => {
    if (!bridge || !config || streamingRef.current) return;
    const conv = conversations.find((c) => c.id === activeIdRef.current);
    if (!conv) return;
    const lastUser = [...conv.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;

    if (!isConfigured(config)) {
      openSettings();
      return;
    }

    setErrorText(null);
    stickRef.current = true;
    const reqId = newId();
    requestRef.current = reqId;
    setStreamingId(reqId);
    setStreamText('');

    // 本地回滚：去掉末尾的助手回复（保留用户消息），主进程会按 retry 标记做同样处理
    setConversations((list) =>
      list.map((c) => {
        if (c.id !== conv.id) return c;
        const msgs = [...c.messages];
        while (msgs.length && msgs[msgs.length - 1].role === 'assistant') msgs.pop();
        return { ...c, messages: msgs };
      }),
    );

    await bridge.send(reqId, {
      conversationId: conv.id,
      chapterId,
      chapterTitle,
      chapterContext,
      message: lastUser.content,
      skillIds: activeSkills,
      retry: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, config, conversations, chapterId, chapterTitle, chapterContext, activeSkills]);

  const selectConversation = useCallback(
    async (id: string) => {
      if (streamingRef.current) stop();
      persistActive(id);
      setPanel('none');
      setErrorText(null);
      setSize('compact');
      stickRef.current = true;
    },
    [persistActive, stop],
  );

  const deleteConversation = useCallback(
    async (id: string) => {
      if (!bridge) return;
      const res = await bridge.deleteConversation(id);
      setConversations(res.conversations);
      setActiveId(res.activeId);
      activeIdRef.current = res.activeId;
    },
    [bridge],
  );

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      if (!bridge) return;
      await bridge.renameConversation(id, title);
      setConversations((list) => list.map((c) => (c.id === id ? { ...c, title } : c)));
    },
    [bridge],
  );

  const copyMessage = useCallback(
    async (m: ChatMessage) => {
      try {
        if (bridge) await bridge.copyText(m.content);
        else await navigator.clipboard.writeText(m.content);
        setCopiedId(m.id);
        window.setTimeout(() => setCopiedId((x) => (x === m.id ? null : x)), 1500);
      } catch {
        /* ignore */
      }
    },
    [bridge],
  );

  function openSettings() {
    setPanel('settings');
    setSize('expanded');
  }

  function openPanel(p: Panel) {
    setPanel(p);
    setSize('expanded');
  }

  function closePanel() {
    setPanel('none');
    setSize('compact');
  }

  function togglePanel(p: Panel) {
    if (panel === p) closePanel();
    else openPanel(p);
  }

  if (!bridge) return null;

  const configured = isConfigured(config);
  const sizeClass = size === 'expanded' ? 'is-expanded' : size === 'compact' ? 'is-compact' : 'is-peek';
  const panelOpen = panel !== 'none';
  const lastMsg = messages[messages.length - 1];
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const showError = errorText !== null && (lastMsg?.role === 'user' || messages.length === 0);

  return (
    <div className={`ai-dock ${sizeClass} ${panelOpen ? 'has-panel' : ''}`} role="region" aria-label="AI 助学">
      <div className="ai-card">
        <div className="ai-head">
          <div className="ai-head-left">
            <span className="ai-avatar">
              <Sparkles size={15} />
            </span>
            <div className="ai-head-title">
              {editingTitle && activeConv ? (
                <input
                  className="ai-title-input"
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim()) void renameConversation(activeConv.id, titleDraft.trim());
                    setEditingTitle(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setEditingTitle(false);
                  }}
                />
              ) : (
                <b
                  title={activeConv && activeConv.messages.length > 0 ? '双击重命名' : undefined}
                  onDoubleClick={() => {
                    if (activeConv && activeConv.messages.length > 0) {
                      setTitleDraft(activeConv.title);
                      setEditingTitle(true);
                    }
                  }}
                >
                  {activeConv && activeConv.messages.length > 0 ? activeConv.title : '小内 · AI 助学'}
                </b>
              )}
              <span className="ai-status">
                <i className={`ai-dot ${streamingId ? 'is-live' : configured ? 'is-ok' : 'is-off'}`} />
                {streamingId ? '正在思考…' : configured ? config?.model : '未配置 API'}
              </span>
            </div>
          </div>
          <div className="ai-head-right">
            {size !== 'peek' && (panel === 'none' || panel === 'history') && (
              <>
                <button
                  type="button"
                  className={`ai-tool-pill ${panel === 'history' ? 'is-active' : ''}`}
                  title="对话记录"
                  onClick={() => togglePanel('history')}
                >
                  <History size={14} />
                </button>
                <button
                  type="button"
                  className="ai-tool-pill"
                  title="新对话"
                  onClick={() => void startNewConversation()}
                >
                  <MessageSquarePlus size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              className={`ai-dock-icon ${panel === 'skills' ? 'is-active' : ''}`}
              title="教学技能（Skill）"
              aria-label="教学技能"
              onClick={() => togglePanel('skills')}
              data-panel="skills"
            >
              <Sparkles size={15} />
            </button>
            <button
              type="button"
              className={`ai-dock-icon ${panel === 'memory' ? 'is-active' : ''}`}
              title="长期记忆"
              aria-label="长期记忆"
              onClick={() => togglePanel('memory')}
            >
              <Brain size={15} />
            </button>
            <button
              type="button"
              className={`ai-dock-icon ${panel === 'settings' ? 'is-active' : ''}`}
              title="AI 设置（API / Key）"
              aria-label="AI 设置"
              onClick={() => togglePanel('settings')}
            >
              <Settings size={15} />
            </button>
            {size !== 'peek' && (
              <button
                type="button"
                className="ai-dock-icon"
                title="收起对话"
                aria-label="收起对话"
                onClick={() => {
                  if (!streamingRef.current) {
                    setPanel('none');
                    setSize('peek');
                  }
                }}
              >
                <ChevronDown size={16} />
              </button>
            )}
          </div>
        </div>

        {panelOpen && panel === 'settings' && config && (
          <SettingsPanel
            config={config}
            providers={providers}
            onSaved={(cfg) => {
              setConfig(cfg);
              showToast('设置已保存');
            }}
            onClearKey={async () => {
              const cfg = await bridge.setConfig({ apiKey: '' });
              setConfig(cfg);
            }}
          />
        )}
        {panelOpen && panel === 'skills' && config && (
          <SkillsPanel
            skills={skills}
            config={config}
            activeIds={activeSkills}
            onToggleActive={(id) => setActiveSkills((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))}
            onConfigSaved={(cfg) => {
              setConfig(cfg);
              if (!cfg.skillsEnabled) setActiveSkills([]);
            }}
          />
        )}
        {panelOpen && panel === 'memory' && config && (
          <MemoryPanel memories={memories} config={config} onChange={setMemories} onConfigSaved={setConfig} />
        )}
        {panelOpen && panel === 'history' && (
          <HistoryPanel
            conversations={conversations}
            activeId={activeId}
            onSelect={(id) => void selectConversation(id)}
            onNew={() => void startNewConversation()}
            onDelete={(id) => void deleteConversation(id)}
            onRename={(id, title) => void renameConversation(id, title)}
          />
        )}

        {size === 'peek' && !panelOpen && (
          <button type="button" className="ai-peek" onClick={() => setSize('compact')}>
            <span className="ai-peek-avatar">
              <Sparkles size={13} />
            </span>
            <span className="ai-peek-text">
              {streamingId ? (
                <>
                  <b>小内</b> 正在思考…
                </>
              ) : lastMsg && messages.length > 0 ? (
                <>
                  <b>{lastMsg.role === 'user' ? '你' : '小内'}：</b>
                  {lastMsg.content.replace(/[*#`$>|\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 46)}
                </>
              ) : configured ? (
                '问问小内：这一章哪里没懂？'
              ) : (
                '点击这里，填写 API 和 Key，开启 AI 助学'
              )}
            </span>
            <span className="ai-peek-cta">
              展开 <ChevronDown size={13} />
            </span>
          </button>
        )}

        {size !== 'peek' && !panelOpen && (
          <div
            className="ai-body"
            ref={bodyRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            }}
          >
            {messages.length === 0 && !streamingId ? (
              <div className="ai-welcome">
                <div className="ai-welcome-head">
                  <span className="ai-avatar is-lg">
                    <Sparkles size={18} />
                  </span>
                  <div>
                    <b>你好，我是小内，你的 AI 助学老师</b>
                    <p>
                      {chapterTitle ? (
                        <>
                          当前章节：<em>{chapterTitle}</em>
                        </>
                      ) : (
                        '我会结合你正在看的章节，用大白话把原理讲明白。'
                      )}
                    </p>
                  </div>
                </div>
                {!configured && (
                  <button type="button" className="ai-setup-banner" onClick={openSettings}>
                    <Settings size={15} />
                    <span>
                      <b>还没有配置 AI</b>
                      <small>填写你自己的 API 地址、Key 和模型，即可开始对话</small>
                    </span>
                    <span className="ai-setup-go">去配置 →</span>
                  </button>
                )}
                <div className="ai-suggest">
                  <span className="ai-suggest-label">试试这样问</span>
                  {suggestions.map((q) => (
                    <button key={q} type="button" onClick={() => void sendMessage(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.length <= 1 && !streamingId && (
                  <div className="ai-suggest is-inline">
                    {suggestions.slice(0, 3).map((q) => (
                      <button key={q} type="button" onClick={() => void sendMessage(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                {messages.map((m, idx) => {
                  const isLast = idx === messages.length - 1;
                  if (m.role === 'user') {
                    return (
                      <div key={m.id} className="ai-msg is-user">
                        <div className="ai-bubble is-user">
                          <Markdown text={m.content} />
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={m.id} className="ai-msg is-assistant">
                      <span className="ai-msg-avatar">
                        <Sparkles size={12} />
                      </span>
                      <div className="ai-bubble is-assistant">
                        <Markdown text={m.content} />
                        <div className="ai-msg-ops">
                          <button type="button" onClick={() => void copyMessage(m)} title="复制回答">
                            {copiedId === m.id ? <Check size={12} /> : <Copy size={12} />}
                            {copiedId === m.id ? '已复制' : '复制'}
                          </button>
                          {isLast && !streamingId && m.id === lastAssistantId && (
                            <button type="button" onClick={() => void retryLast()} title="重新生成">
                              <RotateCcw size={12} /> 重新生成
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {streamingId && (
                  <div className="ai-msg is-assistant">
                    <span className="ai-msg-avatar">
                      <Sparkles size={12} />
                    </span>
                    <div className="ai-bubble is-assistant is-streaming">
                      {streamText ? (
                        <Markdown text={streamText} />
                      ) : (
                        <span className="ai-typing">
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                      {streamText && <span className="ai-caret" />}
                    </div>
                  </div>
                )}
                {showError && errorText && (
                  <div className="ai-msg is-assistant">
                    <span className="ai-msg-avatar is-err">
                      <X size={12} />
                    </span>
                    <div className="ai-bubble is-error">
                      <p>{errorText}</p>
                      <div className="ai-error-ops">
                        {/API|Key|配置|401|403/i.test(errorText) && (
                          <button type="button" className="ai-btn ai-btn-sm ai-btn-ghost" onClick={openSettings}>
                            <Settings size={12} /> 打开设置
                          </button>
                        )}
                        {messages.some((m) => m.role === 'user') && (
                          <button type="button" className="ai-btn ai-btn-sm ai-btn-ghost" onClick={() => void retryLast()}>
                            <RotateCcw size={12} /> 重试
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {size !== 'peek' && !panelOpen && (
          <div className="ai-compose">
            <div className="ai-compose-tools">
              {activeSkills.length > 0 && (
                <div className="ai-mounted">
                  {activeSkills.map((id) => {
                    const s = skills.find((x) => x.id === id);
                    if (!s) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        className="ai-mounted-chip"
                        title="点击移除"
                        onClick={() => setActiveSkills((list) => list.filter((x) => x !== id))}
                      >
                        <SkillIcon name={s.icon} size={11} />
                        {s.name}
                        <X size={10} />
                      </button>
                    );
                  })}
                </div>
              )}
              <button type="button" className="ai-skill-trigger" onClick={() => openPanel('skills')} title="选择教学技能">
                <Sparkles size={12} /> 技能
              </button>
            </div>
            <div className="ai-input-wrap">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                placeholder={
                  streamingId
                    ? '小内正在回答…'
                    : chapterTitle
                      ? `就「${chapterTitle.slice(0, 14)}${chapterTitle.length > 14 ? '…' : ''}」提问，Enter 发送`
                      : '问小内任何关于 AI 的问题，Enter 发送'
                }
                onChange={(e) => {
                  setDraft(e.target.value);
                  const el = e.target;
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(140, el.scrollHeight)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
              />
              {streamingId ? (
                <button type="button" className="ai-send is-stop" onClick={stop} title="停止生成" aria-label="停止生成">
                  <Square size={13} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="ai-send"
                  onClick={() => void sendMessage()}
                  disabled={!draft.trim()}
                  title="发送"
                  aria-label="发送"
                >
                  <ArrowUp size={16} />
                </button>
              )}
            </div>
            <div className="ai-compose-foot">
              <span>
                <kbd>Enter</kbd> 发送 · <kbd>Shift</kbd>+<kbd>Enter</kbd> 换行
              </span>
              <span className="ai-compose-meta">
                {config?.memoryEnabled && memories.length > 0 && (
                  <button type="button" onClick={() => openPanel('memory')} title="查看 AI 记住的内容">
                    <Brain size={11} /> 记忆 {memories.length}
                  </button>
                )}
                <span className="ai-privacy">内容仅发送给你配置的 API</span>
              </span>
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="ai-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
