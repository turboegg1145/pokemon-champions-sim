import { BattleViewState, SideId } from './battleState';
import { AIDecision, EnumeratedOption, TacticalStyle, buildSlotOptions, chooseTacticalAction } from './tacticalAI';
import { getSpeciesInfo, getZhSpecies } from './psBridge';

export type LLMPersonaId = 'master' | 'aggro' | 'stall' | 'commentator';
export type LLMProtocol = 'openai' | 'anthropic' | 'gemini';

export interface FetchedModelInfo {
  id: string;
  displayName?: string;
  effortLevels?: string[];
  defaultEffort?: string;
  maxOutputTokens?: number;
  contextWindow?: number;
}

export interface LLMProtocolOption {
  id: LLMProtocol;
  name: string;
  defaultBaseUrl: string;
  modelPlaceholder: string;
  note: string;
}

export const LLM_PROTOCOLS: LLMProtocolOption[] = [
  {
    id: 'openai',
    name: 'OpenAI 兼容',
    defaultBaseUrl: 'https://api.openai.com/v1',
    modelPlaceholder: '输入模型 ID，或点右上角拉取可用模型',
    note: '支持所有 OpenAI 兼容接口（填入对应 Base URL 与 Key 后可直接拉取模型列表与能力参数）',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    modelPlaceholder: '输入模型 ID，或点右上角拉取可用模型',
    note: '原生 Anthropic Messages 接口，自动携带浏览器直连头，支持自定义 Base URL',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    modelPlaceholder: '输入模型 ID，或点右上角拉取可用模型',
    note: '原生 Gemini generateContent 接口，支持浏览器直连及自定义 Base URL',
  },
];

export interface LLMPersonaOption {
  id: LLMPersonaId;
  name: string;
  tag: string;
  fallbackStyle: TacticalStyle;
  systemPrompt: string;
}

export const LLM_PERSONAS: LLMPersonaOption[] = [
  {
    id: 'master',
    name: '冷静世界冠军',
    tag: '精算博弈',
    fallbackStyle: 'balanced',
    systemPrompt:
      '你是宝可梦 Champions 世界冠军级选手。你会精算属性克制、速度线、斩杀线、Mega 进化时机与双打集火/守住博弈。用简洁硬核的中文输出你的内心战术思考（20-45字）。',
  },
  {
    id: 'aggro',
    name: '狂暴猛攻手',
    tag: '高压压制',
    fallbackStyle: 'aggressive',
    systemPrompt:
      '你是极具侵略性的宝可梦 Champions 进攻型选手，偏爱高压读换、爆发强杀、先制收割与大胆 Mega 进化推队。用热血果断的中文说出你的进攻算盘（20-45字）。',
  },
  {
    id: 'stall',
    name: '铁桶联防大师',
    tag: '消耗联防',
    fallbackStyle: 'stall',
    systemPrompt:
      '你是老谋深算的联防消耗大师，擅长利用属性免疫换人、守住探招、异常状态和回复稳扎稳打。用老练沉稳、略带调侃的中文说出你的联防思路（20-45字）。',
  },
  {
    id: 'commentator',
    name: 'B站整活解说',
    tag: '幽默玩梗',
    fallbackStyle: 'chaotic',
    systemPrompt:
      '你是 B 站高人气宝可梦对战 UP 主兼硬核选手，既懂 Champions 赛制博弈又擅长幽默吐槽和心理读换。用风趣生动、像弹幕解说一样的中文说出你的决策想法（20-48字，保持文明友善）。',
  },
];

export interface LLMBrainConfig {
  enabled: boolean;
  protocol: LLMProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  persona: LLMPersonaId;
  reasoningEffort?: string;
  maxTokens?: number | null;
}

export function createDefaultLLMConfig(persona: LLMPersonaId = 'master'): LLMBrainConfig {
  return {
    enabled: false,
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    persona,
    reasoningEffort: '',
    maxTokens: null,
  };
}

function normalizeOpenAIChatUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

function normalizeOpenAIModelsUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) {
    return clean.replace(/\/chat\/completions$/i, '/models');
  }
  return `${clean}/models`;
}

function normalizeAnthropicMessagesUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (/\/v1\/messages$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/messages`;
  return `${clean}/v1/messages`;
}

function normalizeAnthropicModelsUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (/\/v1\/messages$/i.test(clean)) return clean.replace(/\/v1\/messages$/i, '/v1/models');
  if (/\/v1$/i.test(clean)) return `${clean}/models`;
  return `${clean}/v1/models`;
}

function normalizeGeminiBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/v1beta$/i, '');
}

function parsePositiveInt(val: unknown): number | undefined {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function parseEffortLevels(raw: any): { levels?: string[]; defaultLevel?: string } {
  const candidateArrays = [
    raw?.effort?.supported_levels,
    raw?.effort?.levels,
    raw?.supported_reasoning_efforts,
    raw?.reasoning_effort_levels,
    raw?.reasoning_efforts,
    raw?.capabilities?.effort?.supported_levels,
    raw?.capabilities?.effort?.levels,
    raw?.thinking?.supported_levels,
    raw?.supported_efforts,
  ];
  let levels: string[] | undefined;
  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      const cleaned = arr.map((x: unknown) => String(x || '').trim()).filter(Boolean);
      if (cleaned.length > 0) {
        levels = cleaned;
        break;
      }
    }
  }
  const defRaw =
    raw?.effort?.default_level ??
    raw?.effort?.default ??
    raw?.default_reasoning_effort ??
    raw?.capabilities?.effort?.default_level ??
    raw?.capabilities?.effort?.default;
  const defaultLevel = typeof defRaw === 'string' && defRaw.trim() ? defRaw.trim() : undefined;
  return { levels, defaultLevel };
}

function parseGenericModelEntry(raw: any, stripModelsPrefix = false): FetchedModelInfo | null {
  const rawId = stripModelsPrefix ? String(raw?.name || '').replace(/^models\//, '') : String(raw?.id || '');
  const id = rawId.trim();
  if (!id) return null;
  const { levels, defaultLevel } = parseEffortLevels(raw);
  const maxOutputTokens =
    parsePositiveInt(raw?.max_output_tokens) ??
    parsePositiveInt(raw?.outputTokenLimit) ??
    parsePositiveInt(raw?.max_completion_tokens) ??
    parsePositiveInt(raw?.top_provider?.max_completion_tokens) ??
    parsePositiveInt(raw?.max_tokens);
  const contextWindow =
    parsePositiveInt(raw?.context_window) ??
    parsePositiveInt(raw?.inputTokenLimit) ??
    parsePositiveInt(raw?.context_length);
  const displayName =
    typeof raw?.displayName === 'string' && raw.displayName.trim()
      ? raw.displayName.trim()
      : typeof raw?.name === 'string' && !stripModelsPrefix && raw.name.trim()
        ? raw.name.trim()
        : undefined;

  return {
    id,
    displayName,
    effortLevels: levels,
    defaultEffort: defaultLevel,
    maxOutputTokens,
    contextWindow,
  };
}

export async function fetchAvailableModels(
  protocol: LLMProtocol,
  baseUrl: string,
  apiKey: string
): Promise<{ ok: boolean; models: FetchedModelInfo[]; message: string }> {
  if (!baseUrl.trim() || !apiKey.trim()) {
    return { ok: false, models: [], message: '请先填写接口地址和 API Key' };
  }
  try {
    if (protocol === 'openai') {
      const res = await fetch(normalizeOpenAIModelsUrl(baseUrl), {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
      });
      if (!res.ok) return { ok: false, models: [], message: `拉取失败 (HTTP ${res.status})` };
      const json = await res.json();
      const rawList = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
      const list: FetchedModelInfo[] = rawList
        .map((x: any) => parseGenericModelEntry(x, false))
        .filter((x: FetchedModelInfo | null): x is FetchedModelInfo => Boolean(x))
        .slice(0, 50);
      return list.length
        ? { ok: true, models: list, message: `已拉取 ${list.length} 个模型` }
        : { ok: false, models: [], message: '未返回模型列表，请手动输入模型 ID' };
    }

    if (protocol === 'anthropic') {
      const res = await fetch(normalizeAnthropicModelsUrl(baseUrl), {
        method: 'GET',
        headers: {
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
      });
      if (!res.ok) return { ok: false, models: [], message: `拉取失败 (HTTP ${res.status})` };
      const json = await res.json();
      const rawList = Array.isArray(json?.data) ? json.data : [];
      const list: FetchedModelInfo[] = rawList
        .map((x: any) => parseGenericModelEntry(x, false))
        .filter((x: FetchedModelInfo | null): x is FetchedModelInfo => Boolean(x))
        .slice(0, 50);
      return list.length
        ? { ok: true, models: list, message: `已拉取 ${list.length} 个模型` }
        : { ok: false, models: [], message: '未返回模型列表，请手动输入模型 ID' };
    }

    // Google Gemini
    const base = normalizeGeminiBase(baseUrl);
    const res = await fetch(`${base}/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`);
    if (!res.ok) return { ok: false, models: [], message: `拉取失败 (HTTP ${res.status})` };
    const json = await res.json();
    const rawList = Array.isArray(json?.models) ? json.models : [];
    const list: FetchedModelInfo[] = rawList
      .filter((m: any) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => parseGenericModelEntry(m, true))
      .filter((x: FetchedModelInfo | null): x is FetchedModelInfo => x !== null && x.id.includes('gemini'))
      .slice(0, 50);
    return list.length
      ? { ok: true, models: list, message: `已拉取 ${list.length} 个模型` }
      : { ok: false, models: [], message: '未返回模型列表，请手动输入模型 ID' };
  } catch (e: any) {
    return { ok: false, models: [], message: e?.message || '拉取失败（网络不可达或跨域限制）' };
  }
}

function summarizeBattleForLLM(state: BattleViewState, sideId: SideId): string {
  const mySide = sideId === 'p1' ? state.p1 : state.p2;
  const foeSide = sideId === 'p1' ? state.p2 : state.p1;

  const fmtActive = (list: typeof mySide.active) =>
    list
      .map((m, i) => {
        if (!m || m.fainted) return `位${i + 1}: 空`;
        const boosts = Object.entries(m.boosts)
          .filter(([, v]) => v !== 0)
          .map(([k, v]) => `${k}${v > 0 ? `+${v}` : v}`)
          .join(',');
        return `位${i + 1}: ${m.zhName} [${m.types.join('/')}] HP:${m.hpPct}%${m.status ? ` 状态:${m.status}` : ''}${boosts ? ` 能力:${boosts}` : ''}${m.isMega ? ' [Mega]' : ''}`;
      })
      .join(' | ');

  const fieldNotes: string[] = [];
  if (state.weather) fieldNotes.push(`天气:${state.weather}`);
  if (state.terrain) fieldNotes.push(`场地:${state.terrain}`);
  if (state.trickRoom) fieldNotes.push('戏法空间生效中');
  if (mySide.sideConditions.length) fieldNotes.push(`我方场地:${mySide.sideConditions.join(',')}`);
  if (foeSide.sideConditions.length) fieldNotes.push(`敌方场地:${foeSide.sideConditions.join(',')}`);

  const recentLogs = state.logs
    .slice(-6)
    .map(l => l.text)
    .join('；');

  return [
    `赛制: Pokémon Champions (${state.isDoubles ? '双打' : '单打'}) | 第 ${state.turn} 回合`,
    fieldNotes.length ? `环境: ${fieldNotes.join('；')}` : '',
    `我方场上: ${fmtActive(mySide.active)}`,
    `敌方场上: ${fmtActive(foeSide.active)}`,
    recentLogs ? `近期战况: ${recentLogs}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractJsonObject(raw: string): any | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

function classifyLLMError(err: any): string {
  if (err?.name === 'AbortError') return '模型超时';
  const msg = String(err?.message || '');
  if (/HTTP 401|HTTP 403/i.test(msg)) return 'Key无效或无权限';
  if (/HTTP 429/i.test(msg)) return '接口限流';
  if (/HTTP 404/i.test(msg)) return '模型ID或接口路径无效';
  const httpMatch = msg.match(/HTTP \d{3}/i);
  if (httpMatch) return `接口异常 ${httpMatch[0]}`;
  if (/Failed to fetch|NetworkError|CORS/i.test(msg)) return '网络或跨域受阻';
  return msg ? msg.slice(0, 24) : '模型调用失败';
}

function resolveMaxTokens(config: LLMBrainConfig): number | null {
  if (config.maxTokens === null || config.maxTokens === undefined || (config.maxTokens as unknown) === '') {
    return null;
  }
  const raw = Number(config.maxTokens);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.max(1, Math.round(raw));
}

function resolveReasoningEffort(config: LLMBrainConfig): string {
  const val = String(config.reasoningEffort || '').trim();
  if (!val || val.toLowerCase() === 'auto') return '';
  return val;
}

function resolveTimeoutMs(effort: string, overrideMs?: number): number {
  if (overrideMs) return overrideMs;
  const lower = effort.toLowerCase();
  if (!lower) return 90000;
  if (lower === 'none' || lower === 'minimal' || lower === 'low') return 35000;
  if (lower === 'medium') return 60000;
  return 120000;
}

async function callOpenAICompatible(
  config: LLMBrainConfig,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal
): Promise<string> {
  const url = normalizeOpenAIChatUrl(config.baseUrl);
  const model = config.model.trim();
  const maxTokens = resolveMaxTokens(config);
  const effort = resolveReasoningEffort(config);
  const skipTemp = /(?:^|[/-])(o1|o3|o4|reasoner|r1)(?:$|[/-])/i.test(model);

  const body: Record<string, any> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };
  if (maxTokens !== null) body.max_tokens = maxTokens;
  if (effort) body.reasoning_effort = effort;
  if (!skipTemp) body.temperature = 0.5;

  const post = (payload: Record<string, any>) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify(payload),
      signal,
    });

  let res = await post(body);

  // Some OpenAI-compatible gateways reject reasoning_effort, temperature, or max_tokens with HTTP 400.
  // Automatically adapt and retry once instead of failing.
  if (res.status === 400) {
    const errText = await res.text().catch(() => '');
    const retryBody: Record<string, any> = { ...body };
    let modified = false;

    if (/reasoning_effort|effort|unknown field|extra_forbidden|unrecognized|not supported|invalid/i.test(errText) && 'reasoning_effort' in retryBody) {
      delete retryBody.reasoning_effort;
      modified = true;
    }
    if (/max_completion_tokens/i.test(errText) && 'max_tokens' in retryBody) {
      retryBody.max_completion_tokens = retryBody.max_tokens;
      delete retryBody.max_tokens;
      modified = true;
    }
    if (/temperature/i.test(errText) && 'temperature' in retryBody) {
      delete retryBody.temperature;
      modified = true;
    }
    if (!modified && 'reasoning_effort' in retryBody) {
      delete retryBody.reasoning_effort;
      modified = true;
    }

    if (modified) {
      res = await post(retryBody);
    } else {
      throw new Error(`HTTP 400: ${errText.slice(0, 140)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string' || !content.trim()) {
    throw new Error('模型返回空内容（可留空或调大 max_tokens）');
  }
  return content;
}

async function callLLM(
  config: LLMBrainConfig,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs?: number
): Promise<string> {
  const effort = resolveReasoningEffort(config);
  const maxTokens = resolveMaxTokens(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), resolveTimeoutMs(effort, timeoutMs));
  const proto: LLMProtocol = config.protocol || 'openai';

  try {
    if (proto === 'anthropic') {
      const url = normalizeAnthropicMessagesUrl(config.baseUrl);
      const headers = {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      };
      // Anthropic Messages API requires max_tokens in the request schema
      const effectiveMaxTokens = maxTokens ?? 8192;
      const payload: Record<string, any> = {
        model: config.model.trim(),
        max_tokens: effectiveMaxTokens,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      };
      if (effort) {
        if (/^\d+$/.test(effort)) {
          const budget = Math.max(1024, parseInt(effort, 10));
          payload.max_tokens = Math.max(effectiveMaxTokens, budget + 512);
          payload.thinking = { type: 'enabled', budget_tokens: budget };
        } else {
          payload.output_config = { effort };
          payload.thinking = { type: 'adaptive' };
        }
      }

      let res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (res.status === 400 && (payload.output_config || payload.thinking)) {
        const retryPayload = { ...payload };
        delete retryPayload.output_config;
        delete retryPayload.thinking;
        retryPayload.max_tokens = effectiveMaxTokens;
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(retryPayload),
          signal: controller.signal,
        });
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
      }
      const data = await res.json();
      const textBlock = Array.isArray(data?.content)
        ? data.content.find((b: any) => b.type === 'text')?.text
        : '';
      if (!textBlock) throw new Error('Anthropic 返回空内容');
      return textBlock;
    }

    if (proto === 'gemini') {
      const base = normalizeGeminiBase(config.baseUrl);
      const modelId = config.model.trim().replace(/^models\//, '');
      const url = `${base}/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
      const generationConfig: Record<string, any> = {
        temperature: 0.5,
      };
      if (maxTokens !== null) generationConfig.maxOutputTokens = maxTokens;
      if (effort) {
        if (/^\d+$/.test(effort)) {
          generationConfig.thinkingConfig = { thinkingBudget: parseInt(effort, 10) };
        } else {
          generationConfig.thinkingConfig = { thinkingLevel: effort.toUpperCase() };
        }
      }
      const makeBody = (gc: Record<string, any>) =>
        JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: gc,
        });

      let res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: makeBody(generationConfig),
        signal: controller.signal,
      });
      if (res.status === 400 && generationConfig.thinkingConfig) {
        const retryGc = { ...generationConfig };
        delete retryGc.thinkingConfig;
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: makeBody(retryGc),
          signal: controller.signal,
        });
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
      if (!text) throw new Error('Gemini 返回空内容');
      return text;
    }

    return await callOpenAICompatible(config, systemPrompt, userPrompt, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function testLLMConnection(
  config: LLMBrainConfig
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    return { ok: false, message: '请填写完整的接口地址、API Key 和模型 ID。', latencyMs: 0 };
  }
  const t0 = performance.now();
  try {
    const reply = await callLLM(
      config,
      'You are a concise verifier. Reply with JSON {"ok":true,"msg":"连接成功"} only.',
      'Ping test.'
    );
    const ms = Math.round(performance.now() - t0);
    return { ok: true, message: `连接成功（${ms}ms）：${reply.trim().slice(0, 60)}`, latencyMs: ms };
  } catch (e: any) {
    const ms = Math.round(performance.now() - t0);
    const msg =
      e?.name === 'AbortError'
        ? '请求超时，请检查网络或接口地址'
        : e?.message || '连接失败（可能是跨域 CORS 或 Key 无效）';
    return { ok: false, message: msg, latencyMs: ms };
  }
}

export async function chooseLLMAction(
  req: any,
  state: BattleViewState,
  sideId: SideId,
  config: LLMBrainConfig
): Promise<AIDecision> {
  const personaObj = LLM_PERSONAS.find(p => p.id === config.persona) || LLM_PERSONAS[0];
  const fallback = (reason?: string): AIDecision => {
    const fb = chooseTacticalAction(req, state, sideId, personaObj.fallbackStyle);
    return reason ? { ...fb, thought: `[${reason}，回退战术AI] ${fb.thought}` } : fb;
  };

  if (!config.enabled || !config.apiKey.trim() || !config.baseUrl.trim() || !config.model.trim()) {
    return fallback();
  }

  try {
    const summary = summarizeBattleForLLM(state, sideId);

    // Case 1: Team Preview
    if (req.teamPreview) {
      const team: any[] = req.side?.pokemon || [];
      const pickN = req.maxTeamSize || (state.isDoubles ? 4 : 3);
      const foeRoster = (sideId === 'p1' ? state.p2 : state.p1).roster;
      const myList = team
        .map((p, i) => `[${i + 1}] ${getZhSpecies(p.details)} (${getSpeciesInfo(p.details).types.join('/')})`)
        .join('\n');
      const foeList = foeRoster.map(r => `${r.zhName}`).join('、');

      const prompt = `${summary}
对手阵容: ${foeList || '未知'}
我方备选阵容（请选出 ${pickN} 只，前 ${state.isDoubles ? 2 : 1} 只为首发）:
${myList}

严格返回 JSON（不要 Markdown 代码块）：
{"pick": [1, 2, ...共${pickN}个不重复编号], "thought": "35字以内中文选人思路"}`;

      const raw = await callLLM(config, personaObj.systemPrompt, prompt);
      const parsed = extractJsonObject(raw);
      if (parsed && Array.isArray(parsed.pick)) {
        const cleanPick: number[] = [];
        for (const n of parsed.pick) {
          const num = parseInt(String(n), 10);
          if (num >= 1 && num <= team.length && !cleanPick.includes(num)) cleanPick.push(num);
        }
        if (cleanPick.length === pickN) {
          return {
            command: `team ${cleanPick.join(', ')}`,
            thought: String(parsed.thought || '选出最佳首发阵型！').trim().slice(0, 72),
            source: 'llm',
          };
        }
      }
      return fallback('模型输出格式异常');
    }

    // Case 2: Force Switch (normal replacement OR Revival Blessing fainted ally selection)
    if (req.forceSwitch) {
      const team: any[] = req.side?.pokemon || [];
      const neededSlots: Array<{
        slotIdx: number;
        isReviving: boolean;
        candidates: { slot: number; label: string }[];
      }> = [];

      req.forceSwitch.forEach((need: boolean, sIdx: number) => {
        if (!need) return;
        const isReviving = Boolean(team[sIdx]?.reviving);
        const cands: { slot: number; label: string }[] = [];
        team.forEach((p: any, idx: number) => {
          const isFainted = p.condition === '0 fnt';
          if (isReviving) {
            if (isFainted) {
              cands.push({ slot: idx + 1, label: `[${idx + 1}] ${getZhSpecies(p.details)} (濒死 -> 复活50%HP)` });
            }
          } else {
            if (!p.active && !isFainted) {
              cands.push({ slot: idx + 1, label: `[${idx + 1}] ${getZhSpecies(p.details)} (HP ${p.condition})` });
            }
          }
        });
        neededSlots.push({ slotIdx: sIdx, isReviving, candidates: cands });
      });

      if (neededSlots.length === 0 || neededSlots.some(s => s.candidates.length === 0)) {
        return fallback();
      }

      const slotPromptLines = neededSlots
        .map(s => {
          const modeText = s.isReviving ? '复生祈祷（必须选濒死队友复活）' : '补位上场（选存活后排）';
          return `槽位 ${s.slotIdx + 1} [${modeText}] 可选:\n${s.candidates.map(c => `  ${c.label}`).join('\n')}`;
        })
        .join('\n\n');

      const prompt = `${summary}
需要依次为以下 ${neededSlots.length} 个位置选择目标（编号不可重复）：
${slotPromptLines}

严格返回 JSON（不要 Markdown 代码块）：
{"slots": [按上述槽位顺序填写${neededSlots.length}个不重复编号], "thought": "35字以内中文战术理由"}`;

      const raw = await callLLM(config, personaObj.systemPrompt, prompt);
      const parsed = extractJsonObject(raw);
      if (parsed && Array.isArray(parsed.slots) && parsed.slots.length >= neededSlots.length) {
        const chosenBySlot = new Map<number, number>();
        const usedNums = new Set<number>();
        let valid = true;
        for (let i = 0; i < neededSlots.length; i++) {
          const num = parseInt(String(parsed.slots[i]), 10);
          const slotValidSet = new Set(neededSlots[i].candidates.map(c => c.slot));
          if (!slotValidSet.has(num) || usedNums.has(num)) {
            valid = false;
            break;
          }
          usedNums.add(num);
          chosenBySlot.set(neededSlots[i].slotIdx, num);
        }
        if (valid) {
          const parts = req.forceSwitch.map((need: boolean, sIdx: number) =>
            need ? `switch ${chosenBySlot.get(sIdx)}` : 'pass'
          );
          const anyReviving = neededSlots.some(s => s.isReviving);
          return {
            command: parts.join(', '),
            thought: String(parsed.thought || (anyReviving ? '发动复生祈祷逆转局势！' : '稳健补位接管局势！'))
              .trim()
              .slice(0, 72),
            source: 'llm',
          };
        }
      }
      return fallback('模型输出格式异常');
    }

    // Case 3: Active Turn
    const activeCount = req.active?.length || 1;
    const perSlotOptions: (EnumeratedOption[] | null)[] = [];
    for (let s = 0; s < activeCount; s++) {
      const mon = req.side?.pokemon?.[s];
      if (!req.active[s] || mon?.condition === '0 fnt' || Boolean(mon?.commanding)) {
        perSlotOptions.push(null);
      } else {
        perSlotOptions.push(buildSlotOptions(req, s, state, sideId, new Set()));
      }
    }

    const optionBlocks = perSlotOptions
      .map((opts, s) => {
        if (!opts) return `位置${s + 1}: 无需操作 (pass)`;
        const mon = (sideId === 'p1' ? state.p1 : state.p2).active[s];
        return `位置${s + 1} (${mon?.zhName || '我方精灵'}) 可选行动:\n${opts.map(o => `  [${o.index}] ${o.label}`).join('\n')}`;
      })
      .join('\n\n');

    const prompt = `${summary}

${optionBlocks}

请为每个需要操作的位置选择一个合法编号（双打若两个位置都选换人，不能换同一只宝可梦）。
严格返回 JSON（不要 Markdown 代码块）：
${
  activeCount === 1
    ? `{"choices": [编号], "thought": "35字以内中文战术思考"}`
    : `{"choices": [位置1编号或null, 位置2编号或null], "thought": "40字以内中文双打战术思考"}`
}`;

    const raw = await callLLM(config, personaObj.systemPrompt, prompt);
    const parsed = extractJsonObject(raw);
    const rawChoices = Array.isArray(parsed?.choices)
      ? parsed.choices
      : typeof parsed?.choice === 'number'
        ? [parsed.choice]
        : null;

    if (parsed && rawChoices) {
      const usedSwitches = new Set<number>();
      let usedMega = false;
      const cmds: string[] = [];

      for (let s = 0; s < activeCount; s++) {
        const opts = perSlotOptions[s];
        if (!opts) {
          cmds.push('pass');
          continue;
        }
        const pickIdx = parseInt(String(rawChoices[s]), 10);
        const chosen = opts.find(o => o.index === pickIdx) || opts[0];
        let cmd = chosen.command;

        if (cmd.startsWith('switch ')) {
          const swSlot = parseInt(cmd.split(' ')[1], 10);
          if (usedSwitches.has(swSlot)) {
            const alt = opts.find(
              o => !o.command.startsWith('switch ') || !usedSwitches.has(parseInt(o.command.split(' ')[1], 10))
            );
            cmd = alt ? alt.command : 'default';
          }
          if (cmd.startsWith('switch ')) usedSwitches.add(parseInt(cmd.split(' ')[1], 10));
        }
        if (cmd.includes(' mega')) {
          if (usedMega) cmd = cmd.replace(' mega', '');
          else usedMega = true;
        }
        cmds.push(cmd);
      }

      return {
        command: cmds.join(', '),
        thought: String(parsed.thought || '看穿你的意图了！').trim().slice(0, 76),
        source: 'llm',
      };
    }

    return fallback('模型输出格式异常');
  } catch (err: any) {
    return fallback(classifyLLMError(err));
  }
}
