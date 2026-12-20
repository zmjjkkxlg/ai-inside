import { contextBridge, ipcRenderer } from 'electron';

const api = {
  ai: {
    getConfig: () => ipcRenderer.invoke('ai:config:get'),
    setConfig: (patch: unknown) => ipcRenderer.invoke('ai:config:set', patch),
    getProviders: () => ipcRenderer.invoke('ai:providers'),
    getSkills: () => ipcRenderer.invoke('ai:skills'),
    testConnection: () => ipcRenderer.invoke('ai:test'),
    send: (requestId: string, payload: unknown) => ipcRenderer.invoke('ai:chat:send', requestId, payload),
    abort: (requestId: string) => ipcRenderer.invoke('ai:chat:abort', requestId),
    getStore: () => ipcRenderer.invoke('ai:store:get'),
    newConversation: (chapterId: string | null) => ipcRenderer.invoke('ai:store:newConversation', chapterId),
    setActive: (id: string) => ipcRenderer.invoke('ai:store:setActive', id),
    deleteConversation: (id: string) => ipcRenderer.invoke('ai:store:deleteConversation', id),
    renameConversation: (id: string, title: string) => ipcRenderer.invoke('ai:store:renameConversation', id, title),
    addMemory: (content: string) => ipcRenderer.invoke('ai:memory:add', content),
    deleteMemory: (id: string) => ipcRenderer.invoke('ai:memory:delete', id),
    clearMemories: () => ipcRenderer.invoke('ai:memory:clear'),
    clearAll: () => ipcRenderer.invoke('ai:store:clearAll'),
    openExternal: (url: string) => ipcRenderer.invoke('ai:openExternal', url),
    copyText: (text: string) => ipcRenderer.invoke('ai:clipboard', text),
    onStream: (cb: (data: unknown) => void) => {
      const handler = (_e: unknown, data: unknown) => cb(data);
      ipcRenderer.on('ai:stream', handler);
      return () => ipcRenderer.removeListener('ai:stream', handler);
    },
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
  },
};

contextBridge.exposeInMainWorld('aiInside', api);
