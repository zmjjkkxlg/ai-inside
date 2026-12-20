import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface MemoryEntry {
  id: string;
  content: string;
  createdAt: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  chapterId: string | null;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  memoryIds: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  ts: number;
}

export interface ChatStore {
  conversations: ConversationSummary[];
  activeId: string | null;
  memories: MemoryEntry[];
}

const EMPTY: ChatStore = { conversations: [], activeId: null, memories: [] };

let cache: ChatStore | null = null;

function storePath(): string {
  return path.join(app.getPath('userData'), 'ai-chat-store.json');
}

export function loadStore(): ChatStore {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    const parsed = JSON.parse(raw);
    cache = {
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
    };
  } catch {
    cache = { ...EMPTY, conversations: [], memories: [] };
  }
  return cache;
}

export function saveStore(store: ChatStore): void {
  cache = store;
  const dir = path.dirname(storePath());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(storePath(), JSON.stringify(store), { encoding: 'utf8', mode: 0o600 });
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addMemory(store: ChatStore, raw: string): boolean {
  const content = raw.trim().slice(0, 300);
  if (!content || store.memories.some((x) => x.content === content)) return false;
  store.memories.push({ id: newId('mem'), content, createdAt: Date.now() });
  return true;
}
