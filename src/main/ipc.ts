import { BrowserWindow, clipboard, ipcMain, shell } from 'electron';
import { loadConfig, publicConfig, saveConfig, PROVIDERS, type AiConfig } from './config';
import { loadStore, saveStore, newId, type ChatStore, type ConversationSummary } from './memory';
import { skillSummaries } from './skills';
import { abortRequest, runChat, testConnection, type ChatPayload } from './chat';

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
      title: '新对话',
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
    const t = content.trim().slice(0, 300);
    if (t && !s.memories.some((x) => x.content === t)) {
      s.memories.push({ id: newId('mem'), content: t, createdAt: Date.now() });
      saveStore(s);
    }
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

  ipcMain.handle('ai:store:clearAll', () => {
    const s: ChatStore = { conversations: [], activeId: null, memories: [] };
    saveStore(s);
    return s;
  });

  ipcMain.handle('ai:openExternal', (_e, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) void shell.openExternal(url);
  });

  ipcMain.handle('ai:clipboard', (_e, text: string) => {
    if (typeof text === 'string') clipboard.writeText(text);
  });

  ipcMain.handle('app:info', () => ({
    version: process.env.npm_package_version || '1.0.0',
    platform: process.platform,
  }));
}
