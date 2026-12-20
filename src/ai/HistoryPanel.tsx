import { useState } from 'react';
import { MessageSquarePlus, Pencil, Trash2 } from 'lucide-react';
import type { Conversation } from './types';

function timeLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function HistoryPanel({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
}: {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const commit = (id: string) => {
    const t = draft.trim();
    if (t) onRename(id, t);
    setEditing(null);
  };

  return (
    <div className="ai-panel-body ai-history-panel">
      <div className="ai-panel-intro">
        <div>
          <b>对话记录</b>
          <p>每段对话都会保存在本机，随时可以切回来继续。</p>
        </div>
        <button type="button" className="ai-btn ai-btn-primary ai-btn-sm" onClick={onNew}>
          <MessageSquarePlus size={13} /> 新对话
        </button>
      </div>

      {conversations.length === 0 ? (
        <div className="ai-empty">
          <p>还没有对话记录。</p>
        </div>
      ) : (
        <ul className="ai-history-list">
          {conversations.map((c) => (
            <li key={c.id} className={c.id === activeId ? 'is-active' : ''}>
              {editing === c.id ? (
                <input
                  className="ai-input ai-input-sm"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commit(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commit(c.id);
                    if (e.key === 'Escape') setEditing(null);
                  }}
                />
              ) : (
                <button type="button" className="ai-history-main" onClick={() => onSelect(c.id)}>
                  <span className="ai-history-title">{c.title}</span>
                  <span className="ai-history-meta">
                    {c.messages.length} 条消息 · {timeLabel(c.updatedAt)}
                  </span>
                </button>
              )}
              <div className="ai-history-ops">
                <button
                  type="button"
                  className="ai-icon-btn"
                  title="重命名"
                  onClick={() => {
                    setEditing(c.id);
                    setDraft(c.title);
                  }}
                >
                  <Pencil size={12} />
                </button>
                <button type="button" className="ai-icon-btn" title="删除对话" onClick={() => onDelete(c.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
