import { useState } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import type { AiConfigPublic, SkillSummary } from './types';
import { SkillIcon } from './icons';

export function SkillsPanel({
  skills,
  config,
  activeIds,
  onToggleActive,
  onConfigSaved,
}: {
  skills: SkillSummary[];
  config: AiConfigPublic;
  activeIds: string[];
  onToggleActive: (id: string) => void;
  onConfigSaved: (cfg: AiConfigPublic) => void;
}) {
  const [status, setStatus] = useState<string | null>(null);

  const isDisabled = (id: string) => config.disabledSkills.includes(id);

  const toggleEnabled = async (id: string) => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    const next = isDisabled(id)
      ? config.disabledSkills.filter((x) => x !== id)
      : [...config.disabledSkills, id];
    const cfg = await bridge.setConfig({ disabledSkills: next });
    onConfigSaved(cfg);
  };

  const toggleAll = async (enable: boolean) => {
    const bridge = window.aiInside?.ai;
    if (!bridge) return;
    const cfg = await bridge.setConfig({
      skillsEnabled: enable,
      disabledSkills: enable ? [] : config.disabledSkills,
    });
    onConfigSaved(cfg);
    setStatus(enable ? '已开启全部教学技能' : '已关闭教学技能');
    window.setTimeout(() => setStatus(null), 2000);
  };

  return (
    <div className="ai-panel-body ai-skills-panel">
      <div className="ai-panel-intro">
        <div>
          <b>教学技能（Skill）</b>
          <p>
            技能是一套预设的教学方法提示词。点击卡片上的「+」把它挂到下一轮对话上，AI 会按这套方法回答；也可以在设置里永久停用某个技能。
          </p>
        </div>
        <button
          type="button"
          className={`ai-chip ${config.skillsEnabled ? 'is-on' : ''}`}
          onClick={() => toggleAll(!config.skillsEnabled)}
        >
          {config.skillsEnabled ? '技能总开关：开' : '技能总开关：关'}
        </button>
      </div>

      {status && (
        <div className="ai-alert is-ok">
          <Check size={14} /> <span>{status}</span>
        </div>
      )}

      <div className={`ai-skill-grid ${config.skillsEnabled ? '' : 'is-muted'}`}>
        {skills.map((s) => {
          const active = activeIds.includes(s.id);
          const disabled = isDisabled(s.id) || !config.skillsEnabled;
          return (
            <div key={s.id} className={`ai-skill-card ${active ? 'is-active' : ''} ${disabled ? 'is-off' : ''}`}>
              <div className="ai-skill-top">
                <span className="ai-skill-icon">
                  <SkillIcon name={s.icon} size={15} />
                </span>
                <div className="ai-skill-name">
                  <b>{s.name}</b>
                  <span className="mono">{s.en}</span>
                </div>
                {s.userInvoked && <span className="ai-skill-badge">主动触发</span>}
              </div>
              <p className="ai-skill-desc">{s.desc}</p>
              <div className="ai-skill-actions">
                <button
                  type="button"
                  className={`ai-btn ai-btn-sm ${active ? 'ai-btn-primary' : 'ai-btn-ghost'}`}
                  disabled={disabled}
                  onClick={() => onToggleActive(s.id)}
                >
                  {active ? <X size={12} /> : <Plus size={12} />}
                  {active ? '已挂载 · 点击移除' : '挂到本轮对话'}
                </button>
                <button
                  type="button"
                  className="ai-link-btn"
                  onClick={() => toggleEnabled(s.id)}
                  title="从可用技能列表中启用 / 停用"
                >
                  {isDisabled(s.id) ? '启用' : '停用'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="ai-panel-foot">
        <Sparkles size={13} />
        <span>当前已挂载：{activeIds.length ? activeIds.map((id) => skills.find((s) => s.id === id)?.name ?? id).join('、') : '无（AI 将按需自动选用合适的技能）'}</span>
      </div>
    </div>
  );
}
