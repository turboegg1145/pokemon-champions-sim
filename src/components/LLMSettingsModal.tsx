import React, { useState } from 'react';
import {
  FetchedModelInfo,
  LLMBrainConfig,
  LLMProtocol,
  LLM_PERSONAS,
  LLM_PROTOCOLS,
  fetchAvailableModels,
  testLLMConnection,
} from '../engine/llmAI';
import { TacticalStyle } from '../engine/tacticalAI';
import { isToyHost } from '../sdk/toyBridge';

interface LLMSettingsModalProps {
  open: boolean;
  p1Brain: LLMBrainConfig;
  p2Brain: LLMBrainConfig;
  p1TacticalStyle: TacticalStyle;
  p2TacticalStyle: TacticalStyle;
  shareKey: boolean;
  onChangeShareKey: (share: boolean) => void;
  onChangeP1Brain: (cfg: LLMBrainConfig) => void;
  onChangeP2Brain: (cfg: LLMBrainConfig) => void;
  onChangeP1Style: (style: TacticalStyle) => void;
  onChangeP2Style: (style: TacticalStyle) => void;
  onSyncCloud: () => Promise<string>;
  onClose: () => void;
}

const TACTICAL_STYLES: { id: TacticalStyle; label: string; desc: string }[] = [
  { id: 'balanced', label: '均衡战术', desc: '攻守兼备，会算克制与换人' },
  { id: 'aggressive', label: '狂暴猛攻', desc: '偏向强攻、强化与收割' },
  { id: 'stall', label: '稳健受队', desc: '偏好守住、回复与联防' },
  { id: 'chaotic', label: '大胆整活', desc: '高随机读换，充满节目效果' },
];

export const LLMSettingsModal: React.FC<LLMSettingsModalProps> = ({
  open,
  p1Brain,
  p2Brain,
  p1TacticalStyle,
  p2TacticalStyle,
  shareKey,
  onChangeShareKey,
  onChangeP1Brain,
  onChangeP2Brain,
  onChangeP1Style,
  onChangeP2Style,
  onSyncCloud,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'p2' | 'p1'>('p2');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<FetchedModelInfo[]>([]);
  const [fetchMsg, setFetchMsg] = useState('');
  const [syncMsg, setSyncMsg] = useState('');

  if (!open) return null;

  const currentBrain = activeTab === 'p1' ? p1Brain : p2Brain;
  const currentStyle = activeTab === 'p1' ? p1TacticalStyle : p2TacticalStyle;
  const currentProtocol: LLMProtocol = currentBrain.protocol || 'openai';
  const protoMeta = LLM_PROTOCOLS.find(p => p.id === currentProtocol) || LLM_PROTOCOLS[0];
  const selectedModelMeta = fetchedModels.find(m => m.id === currentBrain.model.trim());

  const updateCurrent = (patch: Partial<LLMBrainConfig>) => {
    const next = { ...currentBrain, ...patch };
    if (activeTab === 'p1') {
      onChangeP1Brain(next);
      if (shareKey && (patch.apiKey !== undefined || patch.baseUrl !== undefined || patch.protocol !== undefined)) {
        onChangeP2Brain({
          ...p2Brain,
          protocol: next.protocol,
          baseUrl: next.baseUrl,
          apiKey: next.apiKey,
        });
      }
    } else {
      onChangeP2Brain(next);
      if (shareKey && (patch.apiKey !== undefined || patch.baseUrl !== undefined || patch.protocol !== undefined)) {
        onChangeP1Brain({
          ...p1Brain,
          protocol: next.protocol,
          baseUrl: next.baseUrl,
          apiKey: next.apiKey,
        });
      }
    }
  };

  const selectProtocol = (protoId: LLMProtocol) => {
    const meta = LLM_PROTOCOLS.find(p => p.id === protoId);
    if (!meta) return;
    updateCurrent({
      protocol: protoId,
      baseUrl: meta.defaultBaseUrl,
      model: '',
      reasoningEffort: '',
      maxTokens: null,
    });
    setFetchedModels([]);
    setFetchMsg('');
    setTestResult(null);
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setFetchMsg('');
    const res = await fetchAvailableModels(currentProtocol, currentBrain.baseUrl, currentBrain.apiKey);
    setFetchingModels(false);
    setFetchMsg(res.message);
    if (res.ok) {
      setFetchedModels(res.models);
      if (!currentBrain.model.trim() && res.models[0]) {
        updateCurrent({ model: res.models[0].id });
      }
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testLLMConnection(currentBrain);
    setTestResult({ ok: res.ok, msg: res.message });
    setTesting(false);
  };

  const handleSync = async () => {
    setSyncMsg('正在保存...');
    const msg = await onSyncCloud();
    setSyncMsg(msg);
  };

  const currentEffort = currentBrain.reasoningEffort && currentBrain.reasoningEffort !== 'auto'
    ? currentBrain.reasoningEffort
    : '';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI 大脑配置"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>AI 大脑配置</h2>
            <p className="modal-sub">默认自带本地战术 AI，也可自填 API Key 接入大模型</p>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="privacy-callout">
          <strong>隐私说明：</strong>API Key 仅保存在本机浏览器或您的 B 站个人云存档中，由前端直连模型接口，不经过任何开发者服务器。
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'p2' ? 'active red-tab' : ''}`}
            onClick={() => {
              setActiveTab('p2');
              setTestResult(null);
              setFetchMsg('');
            }}
          >
            红方大脑（对手与斗蛐蛐红方）
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'p1' ? 'active blue-tab' : ''}`}
            onClick={() => {
              setActiveTab('p1');
              setTestResult(null);
              setFetchMsg('');
            }}
          >
            蓝方大脑（军师与斗蛐蛐蓝方）
          </button>
        </div>

        <div className="modal-body">
          <label className="toggle-row">
            <div>
              <strong>启用大模型接管{activeTab === 'p1' ? '蓝方' : '红方'}决策</strong>
              <small>关闭时使用本地启发式战术 AI</small>
            </div>
            <input
              type="checkbox"
              checked={currentBrain.enabled}
              onChange={e => updateCurrent({ enabled: e.target.checked })}
            />
          </label>

          <div className="form-group">
            <span className="form-label">
              {currentBrain.enabled ? '兜底战术风格（超时或未配 Key 时回退）' : '本地战术 AI 风格'}
            </span>
            <div className="chip-grid">
              {TACTICAL_STYLES.map(st => (
                <button
                  key={st.id}
                  type="button"
                  className={`select-chip ${currentStyle === st.id ? 'selected' : ''}`}
                  onClick={() => (activeTab === 'p1' ? onChangeP1Style(st.id) : onChangeP2Style(st.id))}
                >
                  <strong>{st.label}</strong>
                  <span>{st.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {currentBrain.enabled && (
            <>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={shareKey}
                  onChange={e => {
                    const checked = e.target.checked;
                    onChangeShareKey(checked);
                    if (checked) {
                      onChangeP1Brain({
                        ...p1Brain,
                        protocol: currentBrain.protocol,
                        baseUrl: currentBrain.baseUrl,
                        apiKey: currentBrain.apiKey,
                      });
                      onChangeP2Brain({
                        ...p2Brain,
                        protocol: currentBrain.protocol,
                        baseUrl: currentBrain.baseUrl,
                        apiKey: currentBrain.apiKey,
                      });
                    }
                  }}
                />
                <span>蓝红双方共享同一接口与 API Key（仍可分别设置模型、思考程度、max_tokens 与性格）</span>
              </label>

              <div className="form-group">
                <span className="form-label">接口协议</span>
                <div className="provider-row">
                  {LLM_PROTOCOLS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className={`btn btn-chip ${currentProtocol === p.id ? 'active' : ''}`}
                      onClick={() => selectProtocol(p.id)}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
                <small className="field-hint">{protoMeta.note}</small>
              </div>

              <label className="form-group">
                <span className="form-label">接口地址 (Base URL)</span>
                <input
                  type="url"
                  className="text-input"
                  value={currentBrain.baseUrl}
                  placeholder={protoMeta.defaultBaseUrl}
                  onChange={e => updateCurrent({ baseUrl: e.target.value })}
                />
              </label>

              <label className="form-group">
                <span className="form-label">API Key</span>
                <input
                  type="password"
                  className="text-input"
                  value={currentBrain.apiKey}
                  placeholder="输入你的 API Key"
                  autoComplete="off"
                  onChange={e => updateCurrent({ apiKey: e.target.value })}
                />
              </label>

              <div className="form-group">
                <div className="label-action-row">
                  <span className="form-label">模型 ID</span>
                  <button
                    type="button"
                    className="btn btn-mini"
                    disabled={fetchingModels}
                    onClick={handleFetchModels}
                  >
                    {fetchingModels ? '拉取中...' : '拉取可用模型'}
                  </button>
                </div>
                <input
                  type="text"
                  className="text-input"
                  value={currentBrain.model}
                  placeholder={protoMeta.modelPlaceholder}
                  onChange={e => updateCurrent({ model: e.target.value })}
                />
                {fetchMsg && <small className="field-hint">{fetchMsg}</small>}
                {fetchedModels.length > 0 && (
                  <div className="model-chip-list">
                    {fetchedModels.map(m => (
                      <button
                        key={m.id}
                        type="button"
                        className={`btn btn-chip ${currentBrain.model === m.id ? 'active' : ''}`}
                        onClick={() => updateCurrent({ model: m.id })}
                        title={
                          [
                            m.displayName,
                            m.effortLevels?.length ? `支持思考档位: ${m.effortLevels.join(', ')}` : '',
                            m.maxOutputTokens ? `最大输出: ${m.maxOutputTokens}` : '',
                          ]
                            .filter(Boolean)
                            .join(' | ') || m.id
                        }
                      >
                        {m.id}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="form-group">
                <div className="label-action-row">
                  <span className="form-label">思考程度 (reasoning_effort)</span>
                  {currentEffort && (
                    <button
                      type="button"
                      className="btn btn-mini"
                      onClick={() => updateCurrent({ reasoningEffort: '' })}
                    >
                      恢复默认
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  className="text-input"
                  value={currentEffort}
                  placeholder="留空则跟随模型默认，也可填入接口支持的任意档位"
                  onChange={e => updateCurrent({ reasoningEffort: e.target.value })}
                />
                {selectedModelMeta?.effortLevels && selectedModelMeta.effortLevels.length > 0 ? (
                  <div className="provider-row">
                    <button
                      type="button"
                      className={`btn btn-chip ${!currentEffort ? 'active' : ''}`}
                      onClick={() => updateCurrent({ reasoningEffort: '' })}
                    >
                      {selectedModelMeta.defaultEffort ? `模型默认 (${selectedModelMeta.defaultEffort})` : '模型默认'}
                    </button>
                    {selectedModelMeta.effortLevels.map(lvl => (
                      <button
                        key={lvl}
                        type="button"
                        className={`btn btn-chip ${currentEffort === lvl ? 'active' : ''}`}
                        onClick={() => updateCurrent({ reasoningEffort: lvl })}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                ) : (
                  <small className="field-hint">
                    点击上方「拉取可用模型」可自动读取云端接口声明的思考档位；若接口未返回，可直接手填或留空
                  </small>
                )}
              </div>

              <div className="form-group">
                <div className="label-action-row">
                  <span className="form-label">最大输出上限 (max_tokens)</span>
                  {currentBrain.maxTokens ? (
                    <button
                      type="button"
                      className="btn btn-mini"
                      onClick={() => updateCurrent({ maxTokens: null })}
                    >
                      恢复默认
                    </button>
                  ) : null}
                </div>
                <div className="token-input-row">
                  <input
                    type="number"
                    className="text-input"
                    min={1}
                    step={256}
                    value={currentBrain.maxTokens ?? ''}
                    placeholder="留空则跟随模型默认（不额外截断），也可手动填写数值"
                    onChange={e => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        updateCurrent({ maxTokens: null });
                        return;
                      }
                      const val = parseInt(raw, 10);
                      if (Number.isFinite(val) && val > 0) {
                        updateCurrent({ maxTokens: val });
                      }
                    }}
                  />
                </div>
                {selectedModelMeta?.maxOutputTokens ? (
                  <div className="provider-row">
                    <small className="field-hint">
                      云端接口声明最大输出：{selectedModelMeta.maxOutputTokens}
                    </small>
                    <button
                      type="button"
                      className="btn btn-chip"
                      onClick={() => updateCurrent({ maxTokens: selectedModelMeta.maxOutputTokens })}
                    >
                      填入上限 ({selectedModelMeta.maxOutputTokens})
                    </button>
                  </div>
                ) : (
                  <small className="field-hint">
                    留空时不向 OpenAI/Gemini 强行传 max_tokens，直接按模型原生上限输出（Anthropic 接口因协议必填默认 8192）
                  </small>
                )}
              </div>

              <div className="form-group">
                <span className="form-label">AI 对战性格</span>
                <div className="chip-grid">
                  {LLM_PERSONAS.map(ps => (
                    <button
                      key={ps.id}
                      type="button"
                      className={`select-chip ${currentBrain.persona === ps.id ? 'selected' : ''}`}
                      onClick={() => updateCurrent({ persona: ps.id })}
                    >
                      <strong>{ps.name}</strong>
                      <span>{ps.tag}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="test-bar">
                <button type="button" className="btn btn-secondary" disabled={testing} onClick={handleTest}>
                  {testing ? '测试连通中...' : '测试接口连通性'}
                </button>
                {testResult && (
                  <span className={`test-status ${testResult.ok ? 'ok' : 'err'}`}>{testResult.msg}</span>
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <div className="footer-left">
            <button type="button" className="btn btn-mini" onClick={handleSync}>
              {isToyHost() ? '同步配置到 B 站云存档' : '保存配置到本地'}
            </button>
            {syncMsg && <span className="sync-msg">{syncMsg}</span>}
          </div>
          <button type="button" className="btn btn-ps-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
