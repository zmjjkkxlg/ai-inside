import { useState } from 'react';
import { Brain, CircleAlert, Plus, Trash2 } from 'lucide-react';
import type { AiConfigPublic, MemoryEntry } from './types';

export function MemoryPanel({
  memories,
  config,
  onChange,
  onConfigSaved,
}: {
  memories: MemoryEntry[];
  config: AiConfigPublic;
  onChange: (next: MemoryEntry[]) => void;
  onConfigSaved: (cfg: AiConfigPublic) => void;
}) {
  const [draft, setDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const add = async () => {
    const bridge = window.aiInside?.ai;
    const t = draft.trim();
    if (!bridge || !t) return;
    const next = await bridge.addMemory(t);
    onChange(next);
    setDraft('');
  };

  const remove = async (id: string) => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    onChange(await bridge.deleteMemory(id));
  };

  const clearAll = async () => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    onChange(await bridge.clearMemories());
    setConfirmClear(false);
  };

  const toggleMemory = async () => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    onConfigSaved(await bridge.setConfig({ memoryEnabled: !config.memoryEnabled }));
  };

  return (
    <div className="ai-panel-body ai-memory-panel">
      <div className="ai-panel-intro">
        <div>
          <b>AI 的长期记忆</b>
          <p>
            对话中 AI 会自动把值得长期记住的信息（学习目标、薄弱环节、偏好等）记在这里，下次对话继续生效。你也可以手动添加或删除。
          </p>
        </div>
        <button type="button" className={`ai-chip ${config.memoryEnabled ? 'is-on' : ''}`} onClick={toggleMemory}>
          {config.memoryEnabled ? '记忆已开启' : '记忆已关闭'}
        </button>
      </div>

      {!config.memoryEnabled && (
        <div className="ai-alert is-warn">
          <CircleAlert size={14} /> <span>长期记忆当前已关闭：AI 不会读写下面的记忆内容。</span>
        </div>
      )}

      <div className="ai-memory-add">
        <input
          className="ai-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void add();
          }}
          placeholder="手动添加一条记忆，例如：我是零基础，数学基础较弱，喜欢用生活例子理解"
        />
        <button type="button" className="ai-btn ai-btn-primary ai-btn-sm" onClick={add} disabled={!draft.trim()}>
          <Plus size={13} /> 添加
        </button>
      </div>

      {memories.length === 0 ? (
        <div className="ai-empty">
          <Brain size={26} />
          <p>还没有记忆。和 AI 多聊几句，它会自动记住关于你的学习信息。</p>
        </div>
      ) : (
        <>
          <ul className="ai-memory-list">
            {memories.map((m) => (
              <li key={m.id}>
                <span className="ai-memory-dot" />
                <span className="ai-memory-text">{m.content}</span>
                <button type="button" className="ai-icon-btn" onClick={() => remove(m.id)} title="删除这条记忆">
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="ai-memory-foot">
            <span>共 {memories.length} 条记忆</span>
            {confirmClear ? (
              <span className="ai-confirm">
                确定清空全部？
                <button type="button" className="ai-link-btn is-danger" onClick={clearAll}>
                  清空
                </button>
                <button type="button" className="ai-link-btn" onClick={() => setConfirmClear(false)}>
                  取消
                </button>
              </span>
            ) : (
              <button type="button" className="ai-link-btn is-danger" onClick={() => setConfirmClear(true)}>
                清空全部
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
