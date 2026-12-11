import {
  FIELD_ZH,
  SIDE_COND_ZH,
  STAT_ZH,
  Teams,
  WEATHER_ZH,
  formatZhProtocolEffect,
  getSpeciesInfo,
  getZhAbility,
  getZhItem,
  getZhMove,
  getZhSpecies,
  toID,
} from './psBridge';

export type SideId = 'p1' | 'p2';

export interface ActiveMon {
  slotIndex: number; // 0 for singles / left doubles, 1 for right doubles
  ident: string;
  species: string;
  zhName: string;
  level: number;
  gender: string;
  hp: number;
  maxHp: number;
  hpPct: number;
  status: string;
  fainted: boolean;
  types: string[];
  boosts: Record<string, number>;
  ability?: string;
  item?: string;
  itemRemoved?: boolean;
  isMega?: boolean;
  anim?: 'attack' | 'hit' | 'mega' | 'switch' | null;
}

export interface RosterMon {
  ident: string;
  species: string;
  zhName: string;
  level: number;
  hpPct: number;
  status: string;
  fainted: boolean;
  active: boolean;
  revealed?: boolean;
  item?: string;
  itemRemoved?: boolean;
  ability?: string;
  moves?: string[];
  revealedMoves?: Record<string, number>;
  stats?: Record<string, number>;
}

export interface SideState {
  id: SideId;
  name: string;
  teamSize: number;
  active: (ActiveMon | null)[];
  roster: RosterMon[];
  sideConditions: string[];
  megaUsed: boolean;
}

export interface LogEntry {
  id: number;
  turn: number;
  kind: 'turn' | 'move' | 'damage' | 'effective' | 'switch' | 'status' | 'mega' | 'field' | 'win' | 'thought' | 'system';
  text: string;
  side?: SideId;
}

export interface ThoughtBubble {
  side: SideId;
  speaker: string;
  text: string;
  turn: number;
  timestamp: number;
}

export interface BattleViewState {
  isDoubles: boolean;
  turn: number;
  weather: string | null;
  terrain: string | null;
  trickRoom: boolean;
  p1: SideState;
  p2: SideState;
  logs: LogEntry[];
  winner: string | null;
  ended: boolean;
  inTeamPreview: boolean;
  previewMaxSize: number;
  p1Request: any | null;
  p2Request: any | null;
  p1Thought: ThoughtBubble | null;
  p2Thought: ThoughtBubble | null;
}

let logSeq = 1;

export function createInitialBattleState(
  isDoubles: boolean,
  p1Name: string,
  p2Name: string
): BattleViewState {
  const slots = isDoubles ? [null, null] : [null];
  return {
    isDoubles,
    turn: 0,
    weather: null,
    terrain: null,
    trickRoom: false,
    p1: { id: 'p1', name: p1Name, teamSize: 6, active: [...slots], roster: [], sideConditions: [], megaUsed: false },
    p2: { id: 'p2', name: p2Name, teamSize: 6, active: [...slots], roster: [], sideConditions: [], megaUsed: false },
    logs: [],
    winner: null,
    ended: false,
    inTeamPreview: false,
    previewMaxSize: isDoubles ? 4 : 3,
    p1Request: null,
    p2Request: null,
    p1Thought: null,
    p2Thought: null,
  };
}

function parseSlot(ident: string): { side: SideId; slot: number; nick: string; hasSlot: boolean } | null {
  const m = ident.match(/^(p[12])([ab])?:\s*(.*)$/);
  if (!m) return null;
  const side = m[1] as SideId;
  const hasSlot = Boolean(m[2]);
  const slot = m[2] === 'b' ? 1 : 0;
  return { side, slot, nick: m[3] || '', hasSlot };
}

function findRosterByIdentNick(sideState: SideState, nick: string): RosterMon | undefined {
  const cleanNick = nick.trim();
  if (!cleanNick) return undefined;
  const targetId = toID(cleanNick);
  const direct = sideState.roster.find(
    r => toID(r.species) === targetId || toID(r.ident.split(':').slice(1).join(':')) === targetId
  );
  if (direct) return direct;
  const info = getSpeciesInfo(cleanNick);
  const speciesId = toID(info.name);
  return sideState.roster.find(r => toID(r.species) === speciesId);
}

function parseDetails(details: string): { species: string; level: number; gender: string } {
  const parts = details.split(',').map(s => s.trim());
  const species = parts[0] || '';
  let level = 50;
  let gender = '';
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].startsWith('L')) level = parseInt(parts[i].slice(1), 10) || 50;
    else if (parts[i] === 'M' || parts[i] === 'F') gender = parts[i];
  }
  return { species, level, gender };
}

export function parseCondition(cond: string): { hp: number; maxHp: number; hpPct: number; status: string; fainted: boolean } {
  if (!cond || cond === '0 fnt' || cond.startsWith('0 ')) {
    return { hp: 0, maxHp: 100, hpPct: 0, status: 'fnt', fainted: true };
  }
  const [hpPart, status = ''] = cond.trim().split(' ');
  const [curStr, maxStr] = hpPart.split('/');
  const hp = parseInt(curStr, 10) || 0;
  const maxHp = parseInt(maxStr, 10) || 100;
  const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100))) : 0;
  return { hp, maxHp, hpPct, status, fainted: hp <= 0 || status === 'fnt' };
}

function upsertRoster(sideState: SideState, species: string, level: number, cond?: string, active = false) {
  const zhName = getZhSpecies(species);
  const existing = sideState.roster.find(r => toID(r.species) === toID(species));
  const parsed = cond ? parseCondition(cond) : null;
  if (existing) {
    if (parsed) {
      existing.hpPct = parsed.hpPct;
      existing.status = parsed.status;
      existing.fainted = parsed.fainted;
    }
    existing.active = active;
  } else {
    sideState.roster.push({
      ident: `${sideState.id}: ${species}`,
      species,
      zhName,
      level,
      hpPct: parsed ? parsed.hpPct : 100,
      status: parsed ? parsed.status : '',
      fainted: parsed ? parsed.fainted : false,
      active,
    });
  }
}

export function applyProtocolChunk(prev: BattleViewState, chunk: string): BattleViewState {
  const next: BattleViewState = {
    ...prev,
    p1: {
      ...prev.p1,
      active: prev.p1.active.map(a => (a ? { ...a, boosts: { ...a.boosts }, anim: null } : null)),
      roster: prev.p1.roster.map(r => ({
        ...r,
        moves: r.moves ? [...r.moves] : undefined,
        revealedMoves: r.revealedMoves ? { ...r.revealedMoves } : undefined,
      })),
      sideConditions: [...prev.p1.sideConditions],
    },
    p2: {
      ...prev.p2,
      active: prev.p2.active.map(a => (a ? { ...a, boosts: { ...a.boosts }, anim: null } : null)),
      roster: prev.p2.roster.map(r => ({
        ...r,
        moves: r.moves ? [...r.moves] : undefined,
        revealedMoves: r.revealedMoves ? { ...r.revealedMoves } : undefined,
      })),
      sideConditions: [...prev.p2.sideConditions],
    },
    logs: [...prev.logs],
  };

  const pushLog = (kind: LogEntry['kind'], text: string, side?: SideId) => {
    next.logs.push({ id: logSeq++, turn: next.turn, kind, text, side });
    if (next.logs.length > 160) next.logs.splice(0, next.logs.length - 160);
  };

  const lines = chunk.split('\n');
  for (const rawLine of lines) {
    if (!rawLine.startsWith('|')) continue;
    const parts = rawLine.slice(1).split('|');
    const cmd = parts[0];

    switch (cmd) {
      case 'player': {
        const side = parts[1] as SideId;
        const name = (parts[2] || '').trim();
        if (side === 'p1' && name) next.p1.name = name;
        if (side === 'p2' && name) next.p2.name = name;
        break;
      }
      case 'gametype': {
        next.isDoubles = parts[1] === 'doubles';
        if (next.isDoubles && next.p1.active.length < 2) {
          next.p1.active = [next.p1.active[0] ?? null, null];
          next.p2.active = [next.p2.active[0] ?? null, null];
        }
        break;
      }
      case 'teamsize': {
        const side = parts[1] as SideId;
        const size = parseInt(parts[2] || '6', 10);
        if (side === 'p1' && size > 0) next.p1.teamSize = size;
        if (side === 'p2' && size > 0) next.p2.teamSize = size;
        break;
      }
      case 'poke': {
        const side = parts[1] as SideId;
        const { species, level } = parseDetails(parts[2] || '');
        const sideState = side === 'p1' ? next.p1 : next.p2;
        upsertRoster(sideState, species, level, '100/100', false);
        break;
      }
      case 'showteam': {
        // Official VGC Open Team Sheet protocol: |showteam|p2|<packed team>
        const side = parts[1] as SideId;
        const packed = parts.slice(2).join('|');
        const sideState = side === 'p1' ? next.p1 : next.p2;
        try {
          const unpacked = Teams.unpack(packed) || [];
          for (const set of unpacked) {
            const spName = set.species || set.name || '';
            if (!spName) continue;
            upsertRoster(sideState, spName, set.level || 50, undefined, false);
            const r = sideState.roster.find(x => toID(x.species) === toID(spName));
            if (r) {
              if (set.item) r.item = getZhItem(set.item);
              if (set.ability) r.ability = getZhAbility(set.ability);
              if (Array.isArray(set.moves) && set.moves.length) {
                r.moves = set.moves.map((mv: string) => toID(mv)).filter(Boolean);
              }
            }
          }
        } catch {
          // ignore malformed showteam
        }
        break;
      }
      case 'teampreview': {
        next.inTeamPreview = true;
        if (parts[1]) next.previewMaxSize = parseInt(parts[1], 10) || next.previewMaxSize;
        pushLog('system', `进入赛前预览（请选择 ${next.previewMaxSize} 只宝可梦出战）`);
        break;
      }
      case 'start': {
        next.inTeamPreview = false;
        pushLog('system', '对战正式开始！');
        break;
      }
      case 'turn': {
        next.turn = parseInt(parts[1], 10) || next.turn + 1;
        next.inTeamPreview = false;
        pushLog('turn', `第 ${next.turn} 回合`);
        break;
      }
      case 'switch':
      case 'drag':
      case 'replace': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const { species, level, gender } = parseDetails(parts[2] || '');
        const cond = parseCondition(parts[3] || '100/100');
        const info = getSpeciesInfo(species);
        const prevActive = sideState.active[slotInfo.slot];
        if (prevActive) {
          const prevR = sideState.roster.find(r => toID(r.species) === toID(prevActive.species));
          if (prevR) prevR.active = false;
        }
        upsertRoster(sideState, info.name, level, parts[3] || '100/100', true);
        const existingR = sideState.roster.find(r => toID(r.species) === toID(info.name));
        if (existingR) existingR.revealed = true;
        sideState.active[slotInfo.slot] = {
          slotIndex: slotInfo.slot,
          ident: parts[1],
          species: info.name,
          zhName: info.zhName,
          level,
          gender,
          hp: cond.hp,
          maxHp: cond.maxHp,
          hpPct: cond.hpPct,
          status: cond.status,
          fainted: cond.fainted,
          types: info.types,
          boosts: {},
          ability: existingR?.ability,
          item: existingR?.item,
          itemRemoved: existingR?.itemRemoved,
          isMega: info.name.includes('-Mega'),
          anim: 'switch',
        };
        const sideLabel = slotInfo.side === 'p1' ? next.p1.name : next.p2.name;
        pushLog('switch', `${sideLabel} 派出了 ${info.zhName}！`, slotInfo.side);
        break;
      }
      case 'move': {
        const slotInfo = parseSlot(parts[1] || '');
        const rawMove = parts[2] || '';
        const moveName = getZhMove(rawMove);
        if (slotInfo) {
          const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
          const mon = sideState.active[slotInfo.slot];
          if (mon) {
            mon.anim = 'attack';
            const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
            const mvId = toID(rawMove);
            if (r && mvId) {
              if (!r.revealedMoves) r.revealedMoves = {};
              r.revealedMoves[mvId] = (r.revealedMoves[mvId] || 0) + 1;
            }
          }
          const sideTag = slotInfo.side === 'p1' ? '我方' : '对方';
          pushLog('move', `${sideTag} ${mon?.zhName || getZhSpecies(slotInfo.nick)} 使出了【${moveName}】！`, slotInfo.side);
        }
        break;
      }
      case '-prepare': {
        const slotInfo = parseSlot(parts[1] || '');
        const rawMove = parts[2] || '';
        if (slotInfo && rawMove) {
          const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
          const mon = sideState.active[slotInfo.slot];
          const moveName = getZhMove(rawMove);
          pushLog('status', `${mon?.zhName || getZhSpecies(slotInfo.nick)} 正在蓄力准备【${moveName}】！`, slotInfo.side);
        }
        break;
      }
      case '-damage':
      case '-heal': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const cond = parseCondition(parts[2] || '');
        const fromPart = parts.find(p => p.startsWith('[from] '));
        const fromSrc = fromPart ? fromPart.replace('[from] ', '').trim() : '';
        const isRevivalBlessing = cmd === '-heal' && toID(fromSrc.replace(/^move:\s*/i, '')) === 'revivalblessing';

        // Non-active party heal/revive (e.g. |-heal|p1: Pikachu|55/110|[from] move: Revival Blessing)
        // Must update the target party member in roster instead of overwriting active[0].
        if (!slotInfo.hasSlot || isRevivalBlessing) {
          const matchedRoster = findRosterByIdentNick(sideState, slotInfo.nick);
          const targetSpecies = matchedRoster?.species || getSpeciesInfo(slotInfo.nick).name || slotInfo.nick;
          const targetZh = matchedRoster?.zhName || getZhSpecies(targetSpecies);
          if (matchedRoster) {
            matchedRoster.hpPct = cond.hpPct;
            matchedRoster.status = cond.status;
            matchedRoster.fainted = cond.fainted;
          } else if (targetSpecies) {
            upsertRoster(sideState, targetSpecies, 50, parts[2] || '', false);
          }
          // In doubles, if a same-turn fainted active ally is revived in place, update its slot too
          const activeMatch = sideState.active.find(
            a => a && (toID(a.species) === toID(targetSpecies) || toID(a.ident.split(':').slice(1).join(':')) === toID(slotInfo.nick))
          );
          if (activeMatch && (isRevivalBlessing || activeMatch.fainted)) {
            activeMatch.hp = cond.hp;
            activeMatch.maxHp = cond.maxHp;
            activeMatch.hpPct = cond.hpPct;
            activeMatch.status = cond.status;
            activeMatch.fainted = cond.fainted;
          }
          if (isRevivalBlessing) {
            pushLog('status', `✨ ${targetZh} 借由【复生祈祷】复活了（HP ${cond.hpPct}%）！`, slotInfo.side);
          } else if (cmd === '-heal') {
            pushLog('status', `${targetZh} 回复了体力（当前 ${cond.hpPct}%）`, slotInfo.side);
          }
          break;
        }

        const mon = sideState.active[slotInfo.slot];
        if (mon) {
          const prevPct = mon.hpPct;
          mon.hp = cond.hp;
          mon.maxHp = cond.maxHp;
          mon.hpPct = cond.hpPct;
          mon.status = cond.status;
          mon.fainted = cond.fainted;
          if (cmd === '-damage') mon.anim = 'hit';
          upsertRoster(sideState, mon.species, mon.level, parts[2] || '', true);

          // Extract legally revealed item or ability from [from] tags (e.g. [from] item: Life Orb)
          if (fromSrc) {
            const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
            if (fromSrc.startsWith('item:')) {
              const itemZh = getZhItem(fromSrc.slice(5).trim());
              if (itemZh) {
                mon.item = itemZh;
                if (r) r.item = itemZh;
              }
            } else if (fromSrc.startsWith('ability:')) {
              const abZh = getZhAbility(fromSrc.slice(8).trim());
              if (abZh) {
                mon.ability = abZh;
                if (r) r.ability = abZh;
              }
            }
          }

          const diff = Math.abs(prevPct - cond.hpPct);
          if (diff > 0) {
            const ofPart = parts.find(p => p.startsWith('[of] '));
            const ofSlot = ofPart ? parseSlot(ofPart.replace('[of] ', '').trim()) : null;
            const ofMon = ofSlot
              ? (ofSlot.side === 'p1' ? next.p1 : next.p2).active[ofSlot.slot]?.zhName || getZhSpecies(ofSlot.nick)
              : undefined;
            const effectZh = fromSrc
              ? formatZhProtocolEffect(cmd === '-damage' ? 'damage' : 'heal', fromSrc, mon.zhName, ofMon)
              : { sentence: '', sourceLabel: '' };
            const fromTag = effectZh.sourceLabel ? `（${effectZh.sourceLabel}）` : '';
            if (cmd === '-damage') {
              if (effectZh.sentence) {
                const detailTag = effectZh.sourceLabel && !effectZh.sentence.includes(effectZh.sourceLabel.replace(/^道具：|^特性：|^招式：/, ''))
                  ? `${effectZh.sourceLabel} `
                  : '';
                pushLog('damage', `${effectZh.sentence}（${detailTag}-${diff}%，剩余 ${cond.hpPct}%）`, slotInfo.side);
              } else {
                pushLog('damage', `${mon.zhName} 受到 ${diff}% 伤害（剩余 ${cond.hpPct}%）${fromTag}`, slotInfo.side);
              }
            } else {
              if (effectZh.sentence) {
                const detailTag = effectZh.sourceLabel && !effectZh.sentence.includes(effectZh.sourceLabel.replace(/^道具：|^特性：|^招式：/, ''))
                  ? `${effectZh.sourceLabel} `
                  : '';
                pushLog('status', `${effectZh.sentence}（${detailTag}+${diff}%，当前 ${cond.hpPct}%）`, slotInfo.side);
              } else {
                pushLog('status', `${mon.zhName} 回复了 ${diff}% HP（当前 ${cond.hpPct}%）${fromTag}`, slotInfo.side);
              }
            }
          }
        }
        break;
      }
      case '-supereffective': {
        pushLog('effective', '效果绝佳！');
        break;
      }
      case '-resisted': {
        pushLog('system', '效果不好...');
        break;
      }
      case '-immune': {
        pushLog('system', '似乎没有效果！');
        break;
      }
      case '-crit': {
        pushLog('effective', '击中要害！');
        break;
      }
      case '-miss': {
        pushLog('system', '攻击没有命中！');
        break;
      }
      case '-status': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        if (mon) {
          mon.status = parts[2] || '';
          const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
          if (r) r.status = mon.status;
          pushLog('status', `${mon.zhName} 陷入了异常状态！`, slotInfo.side);
        }
        break;
      }
      case '-curestatus': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        if (!slotInfo.hasSlot) {
          const r = findRosterByIdentNick(sideState, slotInfo.nick);
          if (r) {
            r.status = '';
            pushLog('status', `${r.zhName} 的异常状态解除了！`, slotInfo.side);
          }
          break;
        }
        const mon = sideState.active[slotInfo.slot];
        if (mon) {
          mon.status = '';
          const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
          if (r) r.status = '';
          pushLog('status', `${mon.zhName} 的异常状态解除了！`, slotInfo.side);
        }
        break;
      }
      case '-boost':
      case '-unboost': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        const stat = parts[2] || '';
        const amt = parseInt(parts[3] || '1', 10) * (cmd === '-boost' ? 1 : -1);
        if (mon && stat) {
          mon.boosts[stat] = Math.max(-6, Math.min(6, (mon.boosts[stat] || 0) + amt));
          const statZh = STAT_ZH[stat] || stat;
          pushLog(
            'status',
            `${mon.zhName} 的${statZh}${amt > 0 ? `提升了 ${amt} 级` : `降低了 ${Math.abs(amt)} 级`}！`,
            slotInfo.side
          );
        }
        break;
      }
      case '-clearboost':
      case '-clearallboost': {
        if (cmd === '-clearallboost') {
          for (const a of [...next.p1.active, ...next.p2.active]) {
            if (a) a.boosts = {};
          }
          pushLog('field', '全场的属性变化被清除了！');
        } else {
          const slotInfo = parseSlot(parts[1] || '');
          if (slotInfo) {
            const mon = (slotInfo.side === 'p1' ? next.p1 : next.p2).active[slotInfo.slot];
            if (mon) mon.boosts = {};
          }
        }
        break;
      }
      case '-mega':
      case 'detailschange':
      case '-formechange': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        if (cmd === '-mega') {
          sideState.megaUsed = true;
          const megaStone = getZhItem(parts[3] || '');
          if (mon) {
            mon.isMega = true;
            mon.anim = 'mega';
            if (megaStone) {
              mon.item = megaStone;
              const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
              if (r) r.item = megaStone;
            }
            pushLog('mega', `⚡ ${mon.zhName} 借助 ${megaStone || '超级石'} 发动了超级进化！`, slotInfo.side);
          }
        } else {
          const { species } = parseDetails(parts[2] || '');
          const info = getSpeciesInfo(species);
          if (mon) {
            const oldRoster = sideState.roster.find(r => toID(r.species) === toID(mon.species));
            mon.species = info.name;
            mon.zhName = info.zhName;
            mon.types = info.types;
            if (info.name.includes('-Mega')) {
              mon.isMega = true;
              mon.anim = 'mega';
            }
            if (oldRoster) {
              oldRoster.species = info.name;
              oldRoster.zhName = info.zhName;
            }
          }
        }
        break;
      }
      case '-item':
      case '-enditem': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        const itemZh = getZhItem(parts[2] || '');
        if (mon && itemZh) {
          mon.item = itemZh;
          mon.itemRemoved = cmd === '-enditem';
          const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
          if (r) {
            r.item = itemZh;
            r.itemRemoved = cmd === '-enditem';
          }
        }
        break;
      }
      case '-ability': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        const abZh = getZhAbility(parts[2] || '');
        if (mon) {
          mon.ability = abZh;
          const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
          if (r) r.ability = abZh;
          pushLog('status', `[特性] ${mon.zhName} 触发了【${abZh}】`, slotInfo.side);
        }
        break;
      }
      case '-activate': {
        const slotInfo = parseSlot(parts[1] || '');
        const effectRaw = (parts[2] || '').trim();
        if (!slotInfo || !effectRaw.startsWith('ability:')) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        const abZh = getZhAbility(effectRaw.slice('ability:'.length).trim());
        if (mon && abZh) {
          mon.ability = abZh;
          const r = sideState.roster.find(x => toID(x.species) === toID(mon.species));
          if (r) r.ability = abZh;
          pushLog('status', `[特性] ${mon.zhName} 触发了【${abZh}】`, slotInfo.side);
        }
        break;
      }
      case '-weather': {
        const w = parts[1] || '';
        next.weather = w === 'none' ? null : WEATHER_ZH[w] || w;
        if (w !== 'none' && !parts[2]?.includes('[upkeep]')) {
          pushLog('field', `天气变为：${next.weather}`);
        }
        break;
      }
      case '-fieldstart': {
        const cond = (parts[1] || '').replace(/^move:\s*/i, '');
        if (cond.includes('Terrain')) next.terrain = FIELD_ZH[cond] || cond;
        if (cond === 'Trick Room') next.trickRoom = true;
        pushLog('field', `场地变化：${FIELD_ZH[cond] || cond} 展开！`);
        break;
      }
      case '-fieldend': {
        const cond = (parts[1] || '').replace(/^move:\s*/i, '');
        if (cond.includes('Terrain')) next.terrain = null;
        if (cond === 'Trick Room') next.trickRoom = false;
        pushLog('field', `${FIELD_ZH[cond] || cond} 结束了`);
        break;
      }
      case '-sidestart': {
        const side = (parts[1] || '').slice(0, 2) as SideId;
        const condRaw = (parts[2] || '').replace(/^move:\s*/i, '');
        const condZh = SIDE_COND_ZH[condRaw] || condRaw;
        const sideState = side === 'p1' ? next.p1 : next.p2;
        if (!sideState.sideConditions.includes(condZh)) sideState.sideConditions.push(condZh);
        pushLog('field', `${sideState.name} 场地展开了【${condZh}】`, side);
        break;
      }
      case '-sideend': {
        const side = (parts[1] || '').slice(0, 2) as SideId;
        const condRaw = (parts[2] || '').replace(/^move:\s*/i, '');
        const condZh = SIDE_COND_ZH[condRaw] || condRaw;
        const sideState = side === 'p1' ? next.p1 : next.p2;
        sideState.sideConditions = sideState.sideConditions.filter(c => c !== condZh);
        pushLog('field', `${sideState.name} 的【${condZh}】消失了`, side);
        break;
      }
      case 'faint': {
        const slotInfo = parseSlot(parts[1] || '');
        if (!slotInfo) break;
        const sideState = slotInfo.side === 'p1' ? next.p1 : next.p2;
        const mon = sideState.active[slotInfo.slot];
        if (mon) {
          mon.hp = 0;
          mon.hpPct = 0;
          mon.status = 'fnt';
          mon.fainted = true;
          upsertRoster(sideState, mon.species, mon.level, '0 fnt', false);
          pushLog('damage', `💥 ${mon.zhName} 倒下了！`, slotInfo.side);
        }
        break;
      }
      case 'win': {
        next.winner = parts[1] || '平局';
        next.ended = true;
        pushLog('win', `🏆 ${next.winner} 赢得了本场 Champions 对战的胜利！`);
        break;
      }
      case 'tie': {
        next.winner = '平局';
        next.ended = true;
        pushLog('win', '⚖️ 双方势均力敌，本场对局以平局收场！');
        break;
      }
    }
  }

  return next;
}
