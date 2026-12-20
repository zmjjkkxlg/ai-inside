import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
}

export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  skillsEnabled: boolean;
  disabledSkills: string[];
  memoryEnabled: boolean;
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

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot)',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-latest'],
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-flash', 'glm-4-plus', 'glm-4-air'],
  },
  {
    id: 'dashscope',
    label: '通义千问 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
  },
  {
    id: 'siliconflow',
    label: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b'],
  },
  {
    id: 'custom',
    label: '自定义 (OpenAI 兼容)',
    baseUrl: '',
    models: [],
  },
];

const DEFAULT_CONFIG: AiConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  temperature: 0.6,
  maxTokens: 2048,
  skillsEnabled: true,
  disabledSkills: [],
  memoryEnabled: true,
};

let cached: AiConfig | null = null;

function dataDir(): string {
  return app.getPath('userData');
}

export function configPath(): string {
  return path.join(dataDir(), 'ai-config.json');
}

function readStored(): Partial<AiConfig> & { encryptedKey?: string; plainKey?: string } {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function decryptKey(stored: { encryptedKey?: string; plainKey?: string }): string {
  if (stored.encryptedKey) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(stored.encryptedKey, 'base64'));
      }
    } catch {
      /* fall through to plain */
    }
  }
  return stored.plainKey || '';
}

export function loadConfig(): AiConfig {
  if (cached) return cached;
  const stored = readStored();
  cached = {
    ...DEFAULT_CONFIG,
    provider: typeof stored.provider === 'string' ? stored.provider : DEFAULT_CONFIG.provider,
    baseUrl: typeof stored.baseUrl === 'string' ? stored.baseUrl : DEFAULT_CONFIG.baseUrl,
    model: typeof stored.model === 'string' ? stored.model : DEFAULT_CONFIG.model,
    temperature: typeof stored.temperature === 'number' ? stored.temperature : DEFAULT_CONFIG.temperature,
    maxTokens: typeof stored.maxTokens === 'number' ? stored.maxTokens : DEFAULT_CONFIG.maxTokens,
    skillsEnabled: typeof stored.skillsEnabled === 'boolean' ? stored.skillsEnabled : true,
    memoryEnabled: typeof stored.memoryEnabled === 'boolean' ? stored.memoryEnabled : true,
    disabledSkills: Array.isArray(stored.disabledSkills) ? stored.disabledSkills.filter((x): x is string => typeof x === 'string') : [],
    apiKey: decryptKey(stored),
  };
  return cached;
}

function writeConfig(cfg: AiConfig): void {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const out: Record<string, unknown> = {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    skillsEnabled: cfg.skillsEnabled,
    memoryEnabled: cfg.memoryEnabled,
    disabledSkills: cfg.disabledSkills,
  };
  if (cfg.apiKey) {
    if (safeStorage.isEncryptionAvailable()) {
      out.encryptedKey = safeStorage.encryptString(cfg.apiKey).toString('base64');
    } else {
      out.plainKey = cfg.apiKey;
    }
  }
  fs.writeFileSync(configPath(), JSON.stringify(out, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(configPath(), 0o600);
  } catch {
    /* ignore */
  }
}

export function saveConfig(patch: Partial<AiConfig>): AiConfig {
  const cur = loadConfig();
  const next: AiConfig = {
    ...cur,
    ...patch,
    temperature: clampNum(patch.temperature ?? cur.temperature, 0, 2),
    maxTokens: Math.round(clampNum(patch.maxTokens ?? cur.maxTokens, 256, 8192)),
    disabledSkills: patch.disabledSkills ?? cur.disabledSkills,
  };
  cached = next;
  writeConfig(next);
  return next;
}

export function publicConfig(cfg: AiConfig = loadConfig()): AiConfigPublic {
  const key = cfg.apiKey;
  const hint = key.length > 8 ? `${key.slice(0, 3)}••••${key.slice(-4)}` : key ? '••••' : '';
  return {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    skillsEnabled: cfg.skillsEnabled,
    disabledSkills: cfg.disabledSkills,
    memoryEnabled: cfg.memoryEnabled,
    hasKey: key.length > 0,
    keyHint: hint,
    keyStorage: safeStorage.isEncryptionAvailable() ? 'safeStorage' : 'plain',
  };
}

function clampNum(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
