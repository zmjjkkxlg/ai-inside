import { useEffect, useState } from 'react';
import { CircleAlert, Eye, EyeOff, KeyRound, LoaderCircle, Save, Trash2, Zap } from 'lucide-react';
import type { AiConfigPatch, AiConfigPublic, ProviderPreset } from './types';
import { isAiConfigured } from '../shared/ai-config';

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="ai-toggle-row">
      <span className="ai-toggle-text">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`ai-switch ${checked ? 'is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </label>
  );
}

export function SettingsPanel({
  config,
  providers,
  onSaved,
  onClearKey,
}: {
  config: AiConfigPublic;
  providers: ProviderPreset[];
  onSaved: (cfg: AiConfigPublic) => void;
  onClearKey: () => Promise<void>;
}) {
  const [provider, setProvider] = useState(config.provider);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [model, setModel] = useState(config.model);
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [temperature, setTemperature] = useState(config.temperature);
  const [maxTokens, setMaxTokens] = useState(config.maxTokens);
  const [memoryEnabled, setMemoryEnabled] = useState(config.memoryEnabled);
  const [skillsEnabled, setSkillsEnabled] = useState(config.skillsEnabled);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [hasKey, setHasKey] = useState(config.hasKey);
  const [keyHint, setKeyHint] = useState(config.keyHint);

  useEffect(() => {
    setHasKey(config.hasKey);
    setKeyHint(config.keyHint);
  }, [config.hasKey, config.keyHint]);

  const preset = providers.find((p) => p.id === provider);

  const chooseProvider = (id: string) => {
    setProvider(id);
    const p = providers.find((x) => x.id === id);
    if (p && id !== 'custom') {
      setBaseUrl(p.baseUrl);
      if (p.models.length && !p.models.includes(model)) setModel(p.models[0]);
    }
    setStatus(null);
  };

  const buildPatch = (): AiConfigPatch => {
    const patch: AiConfigPatch = {
      provider,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      temperature,
      maxTokens,
      memoryEnabled,
      skillsEnabled,
    };
    if (keyInput.trim()) patch.apiKey = keyInput.trim();
    return patch;
  };

  const save = async (): Promise<boolean> => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return false;
    const cfg = await bridge.setConfig(buildPatch());
    onSaved(cfg);
    setKeyInput('');
    setStatus({ kind: 'ok', text: '设置已保存' });
    return true;
  };

  const onSave = async () => {
    setBusy('save');
    setStatus(null);
    try {
      await save();
    } catch (e) {
      setStatus({ kind: 'err', text: (e as Error).message || '保存失败' });
    } finally {
      setBusy(null);
    }
  };

  const onTest = async () => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    setBusy('test');
    setStatus({ kind: 'info', text: '正在测试连接…' });
    try {
      await save();
      const res = await bridge.testConnection();
      setStatus({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } catch (e) {
      setStatus({ kind: 'err', text: (e as Error).message || '测试失败' });
    } finally {
      setBusy(null);
    }
  };

  const onClear = async () => {
    setBusy('save');
    try {
      await onClearKey();
      setHasKey(false);
      setKeyHint('');
      setStatus({ kind: 'info', text: '已清除保存的 API Key' });
    } finally {
      setBusy(null);
    }
  };

  const configured = isAiConfigured({ baseUrl, model, hasKey: hasKey || keyInput.trim() !== '' });

  return (
    <div className="ai-panel-body ai-settings">
      <div className="ai-form-grid">
        <label className="ai-field">
          <span className="ai-label">服务商</span>
          <select className="ai-input" value={provider} onChange={(e) => chooseProvider(e.target.value)}>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="ai-field">
          <span className="ai-label">模型名称</span>
          <input
            className="ai-input"
            list="ai-model-options"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="例如 deepseek-chat"
            spellCheck={false}
          />
          <datalist id="ai-model-options">
            {(preset?.models ?? []).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>

        <label className="ai-field ai-span-2">
          <span className="ai-label">API 地址（Base URL，OpenAI 兼容）</span>
          <input
            className="ai-input mono"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
          />
        </label>

        <div className="ai-field ai-span-2">
          <span className="ai-label">API Key</span>
          <div className="ai-key-row">
            <div className="ai-key-input">
              <KeyRound size={14} />
              <input
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={hasKey ? `已保存 ${keyHint} · 留空则保持不变` : '粘贴你的 API Key'}
                spellCheck={false}
                autoComplete="off"
              />
              <button type="button" onClick={() => setShowKey((v) => !v)} title={showKey ? '隐藏' : '显示'}>
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            {hasKey && (
              <button type="button" className="ai-btn ai-btn-ghost ai-btn-sm" onClick={onClear} disabled={busy !== null}>
                <Trash2 size={13} /> 清除
              </button>
            )}
          </div>
          <small className="ai-hint">
            Key 只保存在这台电脑上（{config.keyStorage === 'safeStorage' ? '已用 macOS 钥匙串加密' : '本地配置文件'}），不会上传到除你填写的服务商以外的任何地方。
          </small>
        </div>

        <label className="ai-field">
          <span className="ai-label">
            温度 <b className="ai-num">{temperature.toFixed(1)}</b>
          </span>
          <input
            type="range"
            className="ai-range"
            min={0}
            max={1.5}
            step={0.1}
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
          />
          <small className="ai-hint">越低越严谨，越高越发散；讲解概念建议 0.3 ~ 0.7。</small>
        </label>

        <label className="ai-field">
          <span className="ai-label">
            最大回复长度 <b className="ai-num">{maxTokens}</b>
          </span>
          <input
            type="range"
            className="ai-range"
            min={512}
            max={8192}
            step={256}
            value={maxTokens}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
          />
          <small className="ai-hint">单次回答最多生成的 token 数。</small>
        </label>
      </div>

      <div className="ai-toggle-group">
        <Toggle
          checked={memoryEnabled}
          onChange={setMemoryEnabled}
          label="长期记忆"
          hint="自动记住你的学习目标、薄弱点与偏好，并在之后的对话中因材施教"
        />
        <Toggle
          checked={skillsEnabled}
          onChange={setSkillsEnabled}
          label="教学技能（Skill）"
          hint="让 AI 按苏格拉底提问、费曼讲解、出题检验等技能来回答"
        />
      </div>

      {!configured && (
        <div className="ai-alert is-warn">
          <CircleAlert size={14} />
          <span>填写 API 地址、Key 与模型后即可开始对话。没有 Key？可在服务商官网申请，或使用本机 Ollama。</span>
        </div>
      )}

      {status && (
        <div className={`ai-alert ${status.kind === 'ok' ? 'is-ok' : status.kind === 'err' ? 'is-err' : 'is-info'}`}>
          {busy === 'test' ? <LoaderCircle size={14} className="ai-spin" /> : status.kind === 'err' ? <CircleAlert size={14} /> : null}
          <span>{status.text}</span>
        </div>
      )}

      <div className="ai-form-actions">
        <button type="button" className="ai-btn ai-btn-ghost" onClick={onTest} disabled={busy !== null}>
          {busy === 'test' ? <LoaderCircle size={14} className="ai-spin" /> : <Zap size={14} />}
          保存并测试连接
        </button>
        <button type="button" className="ai-btn ai-btn-primary" onClick={onSave} disabled={busy !== null}>
          {busy === 'save' ? <LoaderCircle size={14} className="ai-spin" /> : <Save size={14} />}
          保存设置
        </button>
      </div>
    </div>
  );
}
