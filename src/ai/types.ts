export interface SkillSummary {
  id: string;
  name: string;
  en: string;
  icon: string;
  desc: string;
  userInvoked: boolean;
}

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
}

export interface AiConfigPublic {
  provider: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  skillsEnabled: boolean;
  disabledSkills: string[];
  memoryEnabled: boolean;
  hasKey: boolean;
  keyHint: string;
  keyStorage: 'safeStorage' | 'plain';
}

export interface AiConfigPatch {
  provider?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  skillsEnabled?: boolean;
  disabledSkills?: string[];
  memoryEnabled?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  ts: number;
}

export interface Conversation {
  id: string;
  title: string;
  chapterId: string | null;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  memoryIds: string[];
}

export interface MemoryEntry {
  id: string;
  content: string;
  createdAt: number;
}

export interface StoreData {
  conversations: Conversation[];
  activeId: string | null;
  memories: MemoryEntry[];
}

export interface ChatPayload {
  conversationId: string;
  chapterId: string | null;
  chapterTitle: string;
  chapterContext: string;
  message: string;
  skillIds: string[];
  retry?: boolean;
}

export type StreamEvent =
  | { requestId: string; type: 'delta'; delta: string }
  | { requestId: string; type: 'done'; content: string; memories: string[]; aborted: boolean }
  | { requestId: string; type: 'error'; message: string };

export interface AiBridge {
  getConfig(): Promise<AiConfigPublic>;
  setConfig(patch: AiConfigPatch): Promise<AiConfigPublic>;
  getProviders(): Promise<ProviderPreset[]>;
  getSkills(): Promise<SkillSummary[]>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  send(requestId: string, payload: ChatPayload): Promise<void>;
  abort(requestId: string): Promise<void>;
  getStore(): Promise<StoreData>;
  newConversation(chapterId: string | null): Promise<Conversation>;
  setActive(id: string): Promise<void>;
  deleteConversation(id: string): Promise<{ conversations: Conversation[]; activeId: string | null }>;
  renameConversation(id: string, title: string): Promise<void>;
  addMemory(content: string): Promise<MemoryEntry[]>;
  deleteMemory(id: string): Promise<MemoryEntry[]>;
  clearMemories(): Promise<MemoryEntry[]>;
  clearAll(): Promise<StoreData>;
  openExternal(url: string): Promise<void>;
  onStream(cb: (ev: StreamEvent) => void): () => void;
  copyText(text: string): Promise<void>;
}

declare global {
  interface Window {
    aiInside?: {
      ai: AiBridge;
      app: { info(): Promise<{ version: string; platform: string }> };
    };
  }
}
