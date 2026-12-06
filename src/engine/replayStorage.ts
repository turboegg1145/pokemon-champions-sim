import { ChampionsFormatId, FORMAT_OPTIONS, getZhSpecies } from './psBridge';
import { SideId } from './battleState';
import { ArenaMode } from './battleController';

export const REPLAY_FILE_FORMAT = 'pokemon-champions-replay-v1' as const;
export const MAX_RECENT_REPLAYS = 3;
export const CLOUD_REPLAY_META_KEY = 'replay_meta';
export const CLOUD_REPLAY_SLOT_KEYS = ['replay_0', 'replay_1', 'replay_2'] as const;
export const CLOUD_REPLAY_KEYS: string[] = [CLOUD_REPLAY_META_KEY, ...CLOUD_REPLAY_SLOT_KEYS];

const MAX_CLOUD_PROTOCOL_CHARS = 92000;

export interface ReplayThought {
  turn: number;
  side: SideId;
  speaker: string;
  text: string;
}

export interface BattleReplayMeta {
  version: 1;
  format: typeof REPLAY_FILE_FORMAT;
  id: string;
  createdAt: number;
  formatId: ChampionsFormatId | string;
  formatName: string;
  mode: ArenaMode;
  isDoubles: boolean;
  p1Name: string;
  p2Name: string;
  p1Species: string[];
  p2Species: string[];
  winner: string;
  turns: number;
}

export interface BattleReplay extends BattleReplayMeta {
  protocol: string;
  thoughts: ReplayThought[];
}

interface CloudReplaySlotPayload {
  id: string;
  protocol: string;
  thoughts?: ReplayThought[];
}

export function compactProtocol(raw: string): string {
  const out: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === '|') continue;
    if (trimmed.startsWith('|t:|')) continue;
    out.push(trimmed);
  }
  return out.join('\n');
}

export function extractReplayMeta(replay: BattleReplay): BattleReplayMeta {
  return {
    version: 1,
    format: REPLAY_FILE_FORMAT,
    id: replay.id,
    createdAt: replay.createdAt,
    formatId: replay.formatId,
    formatName: replay.formatName,
    mode: replay.mode,
    isDoubles: replay.isDoubles,
    p1Name: replay.p1Name,
    p2Name: replay.p2Name,
    p1Species: replay.p1Species.slice(0, 6),
    p2Species: replay.p2Species.slice(0, 6),
    winner: replay.winner,
    turns: replay.turns,
  };
}

export function mergeRecentReplays(localList: BattleReplay[], cloudList: BattleReplay[]): BattleReplay[] {
  const byId = new Map<string, BattleReplay>();
  for (const item of [...cloudList, ...localList]) {
    if (!item || typeof item.id !== 'string' || typeof item.protocol !== 'string' || !item.protocol.trim()) {
      continue;
    }
    const existing = byId.get(item.id);
    if (!existing || item.protocol.length >= existing.protocol.length) {
      byId.set(item.id, {
        ...item,
        version: 1,
        format: REPLAY_FILE_FORMAT,
        p1Species: Array.isArray(item.p1Species) ? item.p1Species.slice(0, 6) : [],
        p2Species: Array.isArray(item.p2Species) ? item.p2Species.slice(0, 6) : [],
        thoughts: Array.isArray(item.thoughts) ? item.thoughts : [],
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, MAX_RECENT_REPLAYS);
}

/**
 * Splits up to 3 recent replays into 1 metadata key + 3 slot keys
 * so they can be persisted in a single batched Toy SDK setCloudStorage call.
 */
export function buildCloudReplayPayload(replays: BattleReplay[]): Record<string, string> {
  const capped = replays.slice(0, MAX_RECENT_REPLAYS);
  const metas: BattleReplayMeta[] = [];
  const kv: Record<string, string> = {};

  for (let i = 0; i < MAX_RECENT_REPLAYS; i++) {
    const slotKey = CLOUD_REPLAY_SLOT_KEYS[i];
    const r = capped[i];
    if (!r) {
      kv[slotKey] = '';
      continue;
    }

    const compacted = compactProtocol(r.protocol);
    if (compacted.length > MAX_CLOUD_PROTOCOL_CHARS) {
      // Skip oversized match from cloud while still keeping it in localStorage
      kv[slotKey] = '';
      continue;
    }

    metas.push(extractReplayMeta(r));
    const slotPayload: CloudReplaySlotPayload = {
      id: r.id,
      protocol: compacted,
      thoughts: r.thoughts.slice(0, 120),
    };
    let serialized = JSON.stringify(slotPayload);
    if (serialized.length > MAX_CLOUD_PROTOCOL_CHARS + 8000) {
      serialized = JSON.stringify({ id: r.id, protocol: compacted });
    }
    kv[slotKey] = serialized;
  }

  kv[CLOUD_REPLAY_META_KEY] = JSON.stringify(metas);
  return kv;
}

export function parseCloudReplayPayload(data: Record<string, string>): BattleReplay[] {
  const metaRaw = data[CLOUD_REPLAY_META_KEY];
  if (!metaRaw) return [];

  let metas: BattleReplayMeta[] = [];
  try {
    const parsed = JSON.parse(metaRaw);
    if (Array.isArray(parsed)) metas = parsed;
  } catch {
    return [];
  }

  const slotMap = new Map<string, CloudReplaySlotPayload>();
  for (const key of CLOUD_REPLAY_SLOT_KEYS) {
    const rawSlot = data[key];
    if (!rawSlot) continue;
    try {
      const parsed = JSON.parse(rawSlot) as CloudReplaySlotPayload;
      if (parsed && typeof parsed.id === 'string' && typeof parsed.protocol === 'string' && parsed.protocol.trim()) {
        slotMap.set(parsed.id, parsed);
      }
    } catch {
      // ignore corrupted slot
    }
  }

  const results: BattleReplay[] = [];
  for (const meta of metas) {
    if (!meta || typeof meta.id !== 'string') continue;
    const body = slotMap.get(meta.id);
    if (!body) continue;
    results.push({
      ...meta,
      version: 1,
      format: REPLAY_FILE_FORMAT,
      p1Species: Array.isArray(meta.p1Species) ? meta.p1Species.slice(0, 6) : [],
      p2Species: Array.isArray(meta.p2Species) ? meta.p2Species.slice(0, 6) : [],
      protocol: body.protocol,
      thoughts: Array.isArray(body.thoughts) ? body.thoughts : [],
    });
  }

  return results
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, MAX_RECENT_REPLAYS);
}

export function serializeReplayFile(replay: BattleReplay): string {
  const normalized: BattleReplay = {
    ...extractReplayMeta(replay),
    protocol: compactProtocol(replay.protocol),
    thoughts: Array.isArray(replay.thoughts) ? replay.thoughts : [],
  };
  return JSON.stringify(normalized, null, 2);
}

function sanitizeFileSegment(text: string): string {
  return text
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
}

export function buildReplayFilename(replay: BattleReplay): string {
  const d = new Date(replay.createdAt || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const fmtSeg = sanitizeFileSegment(replay.formatName || 'champions');
  const p1Seg = sanitizeFileSegment(replay.p1Name || 'P1');
  const p2Seg = sanitizeFileSegment(replay.p2Name || 'P2');
  return `champions-replay-${stamp}-${fmtSeg}-${p1Seg}-vs-${p2Seg}.json`;
}

export function downloadReplayFile(replay: BattleReplay): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const content = serializeReplayFile(replay);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildReplayFilename(replay);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}

export function inferReplayFromProtocol(protocolRaw: string, fallbackTitle?: string): BattleReplay | null {
  const protocol = compactProtocol(protocolRaw);
  const lines = protocol.split('\n');
  const hasBattleLine = lines.some(
    l =>
      l.startsWith('|turn|') ||
      l.startsWith('|switch|') ||
      l.startsWith('|move|') ||
      l.startsWith('|start') ||
      l.startsWith('|win|') ||
      l.startsWith('|tie')
  );
  if (!hasBattleLine) return null;

  let isDoubles = false;
  let p1Name = '蓝方';
  let p2Name = '红方';
  let tierName = '';
  let winner = '未分胜负';
  let turns = 0;
  const p1SpeciesSet = new Set<string>();
  const p2SpeciesSet = new Set<string>();

  for (const line of lines) {
    if (!line.startsWith('|')) continue;
    const parts = line.slice(1).split('|');
    const cmd = parts[0];
    if (cmd === 'gametype' && parts[1] === 'doubles') {
      isDoubles = true;
    } else if (cmd === 'player') {
      if (parts[1] === 'p1' && parts[2]?.trim()) p1Name = parts[2].trim();
      if (parts[1] === 'p2' && parts[2]?.trim()) p2Name = parts[2].trim();
    } else if (cmd === 'tier' && parts[1]?.trim()) {
      tierName = parts[1].trim();
    } else if (cmd === 'poke') {
      const sp = (parts[2] || '').split(',')[0].trim();
      if (sp) {
        if (parts[1] === 'p1') p1SpeciesSet.add(sp);
        if (parts[1] === 'p2') p2SpeciesSet.add(sp);
      }
    } else if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      const side = (parts[1] || '').slice(0, 2);
      const sp = (parts[2] || '').split(',')[0].trim();
      if (sp) {
        if (side === 'p1') p1SpeciesSet.add(sp);
        if (side === 'p2') p2SpeciesSet.add(sp);
      }
    } else if (cmd === 'turn') {
      const t = parseInt(parts[1] || '0', 10);
      if (t > turns) turns = t;
    } else if (cmd === 'win') {
      winner = parts[1]?.trim() || '胜负已分';
    } else if (cmd === 'tie') {
      winner = '平局';
    }
  }

  const matchedFormat = FORMAT_OPTIONS.find(
    f => tierName.toLowerCase().includes(f.id) || (f.isDoubles === isDoubles && tierName.toLowerCase().includes('random') && f.isRandom)
  );

  return {
    version: 1,
    format: REPLAY_FILE_FORMAT,
    id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    formatId: matchedFormat?.id || (isDoubles ? 'gen9championsrandomdoublesbattle' : 'gen9championsrandombattle'),
    formatName: matchedFormat?.shortName || tierName || fallbackTitle || (isDoubles ? '双打回放' : '单打回放'),
    mode: 'pve',
    isDoubles,
    p1Name,
    p2Name,
    p1Species: Array.from(p1SpeciesSet).slice(0, 6),
    p2Species: Array.from(p2SpeciesSet).slice(0, 6),
    winner,
    turns,
    protocol,
    thoughts: [],
  };
}

export function parseImportedReplay(
  rawText: string,
  fileName?: string
): { replay?: BattleReplay; error?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { error: '回放内容为空，请选择文件或粘贴有效的回放数据。' };
  }

  // 1. Try JSON replay file (Champions native replay format)
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj.protocol === 'string' && obj.protocol.trim()) {
        const inferred = inferReplayFromProtocol(obj.protocol, fileName);
        if (!inferred) {
          return { error: 'JSON 中的对战协议缺少有效回合记录。' };
        }
        const replay: BattleReplay = {
          version: 1,
          format: REPLAY_FILE_FORMAT,
          id: typeof obj.id === 'string' && obj.id ? obj.id : inferred.id,
          createdAt: typeof obj.createdAt === 'number' && obj.createdAt > 0 ? obj.createdAt : Date.now(),
          formatId: typeof obj.formatId === 'string' && obj.formatId ? obj.formatId : inferred.formatId,
          formatName: typeof obj.formatName === 'string' && obj.formatName ? obj.formatName : inferred.formatName,
          mode: obj.mode === 'ai-arena' ? 'ai-arena' : 'pve',
          isDoubles: typeof obj.isDoubles === 'boolean' ? obj.isDoubles : inferred.isDoubles,
          p1Name: typeof obj.p1Name === 'string' && obj.p1Name ? obj.p1Name : inferred.p1Name,
          p2Name: typeof obj.p2Name === 'string' && obj.p2Name ? obj.p2Name : inferred.p2Name,
          p1Species: Array.isArray(obj.p1Species) && obj.p1Species.length ? obj.p1Species.slice(0, 6) : inferred.p1Species,
          p2Species: Array.isArray(obj.p2Species) && obj.p2Species.length ? obj.p2Species.slice(0, 6) : inferred.p2Species,
          winner: typeof obj.winner === 'string' && obj.winner ? obj.winner : inferred.winner,
          turns: typeof obj.turns === 'number' && obj.turns >= 0 ? obj.turns : inferred.turns,
          protocol: compactProtocol(obj.protocol),
          thoughts: Array.isArray(obj.thoughts)
            ? obj.thoughts.filter(
                (t: any) =>
                  t &&
                  typeof t.turn === 'number' &&
                  (t.side === 'p1' || t.side === 'p2') &&
                  typeof t.text === 'string'
              )
            : [],
        };
        return { replay };
      }
      return { error: '该 JSON 文件不包含有效的 Champions 对战回放字段。' };
    } catch {
      return { error: 'JSON 格式解析失败，请确认文件完整未被截断。' };
    }
  }

  // 2. Official Pokémon Showdown HTML replay file
  const htmlMatch = trimmed.match(/<script[^>]*class=["']battle-log-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (htmlMatch && htmlMatch[1]) {
    const inferred = inferReplayFromProtocol(htmlMatch[1], fileName);
    if (inferred) return { replay: inferred };
    return { error: '未能从该 Showdown HTML 回放中解析出有效对局协议。' };
  }

  // 3. Raw Pokémon Showdown protocol log (.log / .txt)
  const inferred = inferReplayFromProtocol(trimmed, fileName);
  if (inferred) {
    return { replay: inferred };
  }

  return { error: '无法识别该回放格式。支持本模拟器导出的 .json 回放、Showdown .html 回放或原始协议文本。' };
}

export function formatReplayTimestamp(ts: number): string {
  const d = new Date(ts || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getSpeciesTitle(species: string): string {
  return getZhSpecies(species) || species;
}
