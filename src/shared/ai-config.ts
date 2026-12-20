export const DEFAULT_CONVERSATION_TITLE = '新对话';
export const CONVERSATION_TITLE_MAX = 24;

export function isLocalBaseUrl(baseUrl: string): boolean {
  return /127\.0\.0\.1|localhost/.test(baseUrl);
}

export function hasKeyOrLocal(baseUrl: string, apiKey: string): boolean {
  return !!apiKey || isLocalBaseUrl(baseUrl);
}

export function isAiConfigured(cfg: { baseUrl: string; model: string; hasKey: boolean } | null): boolean {
  if (!cfg) return false;
  return !!cfg.baseUrl.trim() && !!cfg.model.trim() && (cfg.hasKey || isLocalBaseUrl(cfg.baseUrl));
}

export function conversationTitleFrom(message: string): string {
  return message.trim().slice(0, CONVERSATION_TITLE_MAX) || DEFAULT_CONVERSATION_TITLE;
}
