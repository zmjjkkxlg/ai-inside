import { BrowserWindow, clipboard, ipcMain } from 'electron';
import { publicConfig, saveConfig, PROVIDERS, type AiConfig } from './config';
import { addMemory, loadStore, saveStore, newId, type ConversationSummary } from './memory';
import { skillSummaries } from './skills';
import { abortRequest, runChat, testConnection, type ChatPayload } from './chat';
import { DEFAULT_CONVERSATION_TITLE } from '../shared/ai-config';

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('ai:config:get', () => publicConfig());
  ipcMain.handle('ai:config:set', (_e, patch: Partial<AiConfig>) => publicConfig(saveConfig(patch)));
  ipcMain.handle('ai:providers', () => PROVIDERS);
  ipcMain.handle('ai:skills', () => skillSummaries());
  ipcMain.handle('ai:test', () => testConnection());

  ipcMain.handle('ai:chat:send', (e, requestId: string, payload: ChatPayload) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? getWindow();
    if (!win) return;
    void runChat(win, requestId, payload);
  });
  ipcMain.handle('ai:chat:abort', (_e, requestId: string) => abortRequest(requestId));

  ipcMain.handle('ai:store:get', () => {
    const s = loadStore();
    return { conversations: s.conversations, activeId: s.activeId, memories: s.memories };
  });
  ipcMain.handle('ai:store:newConversation', (_e, chapterId: string | null) => {
    const s = loadStore();
    const conv: ConversationSummary = {
      id: newId('c'),
      title: DEFAULT_CONVERSATION_TITLE,
      chapterId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      memoryIds: [],
    };
    s.conversations.unshift(conv);
    s.activeId = conv.id;
    saveStore(s);
    return conv;
  });
  ipcMain.handle('ai:store:setActive', (_e, id: string) => {
    const s = loadStore();
    if (s.conversations.some((c) => c.id === id)) {
      s.activeId = id;
      saveStore(s);
    }
  });
  ipcMain.handle('ai:store:deleteConversation', (_e, id: string) => {
    const s = loadStore();
    s.conversations = s.conversations.filter((c) => c.id !== id);
    if (s.activeId === id) s.activeId = s.conversations[0]?.id ?? null;
    saveStore(s);
    return { conversations: s.conversations, activeId: s.activeId };
  });
  ipcMain.handle('ai:store:renameConversation', (_e, id: string, title: string) => {
    const s = loadStore();
    const c = s.conversations.find((x) => x.id === id);
    if (c) {
      c.title = title.trim().slice(0, 40) || '未命名对话';
      saveStore(s);
    }
  });

  ipcMain.handle('ai:memory:add', (_e, content: string) => {
    const s = loadStore();
    if (addMemory(s, content)) saveStore(s);
    return s.memories;
  });
  ipcMain.handle('ai:memory:delete', (_e, id: string) => {
    const s = loadStore();
    s.memories = s.memories.filter((m) => m.id !== id);
    saveStore(s);
    return s.memories;
  });
  ipcMain.handle('ai:memory:clear', () => {
    const s = loadStore();
    s.memories = [];
    saveStore(s);
    return s.memories;
  });

  ipcMain.handle('ai:clipboard', (_e, text: string) => {
    if (typeof text === 'string') clipboard.writeText(text);
  });
}
