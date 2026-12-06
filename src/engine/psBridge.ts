import { Dex, toID } from '../vendor/ps/sim/dex';
import { BattleStream, getPlayerStreams } from '../vendor/ps/sim/battle-stream';
import { Teams } from '../vendor/ps/sim/teams';
import { PokedexText as ZhPokedex } from '../vendor/ps/data/text/zh-cn/pokedex';
import { MovesText as ZhMoves } from '../vendor/ps/data/text/zh-cn/moves';
import { AbilitiesText as ZhAbilities } from '../vendor/ps/data/text/zh-cn/abilities';
import { ItemsText as ZhItems } from '../vendor/ps/data/text/zh-cn/items';
import { DefaultText as ZhDefault } from '../vendor/ps/data/text/zh-cn/default';
import spriteManifest from '../data/champions-sprites.json';
import { MOVE_DESC_ZH } from '../data/moveDescZh';

export { Dex, BattleStream, getPlayerStreams, Teams, toID };

export type ChampionsFormatId =
  | 'gen9championsrandombattle'
  | 'gen9championsrandomdoublesbattle'
  | 'gen9championsrosterranchrumble'
  | 'gen9championsbssregmd'
  | 'gen9championsvgc2026regmd';

export interface FormatOption {
  id: ChampionsFormatId;
  name: string;
  shortName: string;
  badge: string;
  isDoubles: boolean;
  isRandom: boolean;
  hasTeamPreview: boolean;
  pickCount?: number;
  description: string;
}

export const FORMAT_OPTIONS: FormatOption[] = [
  {
    id: 'gen9championsrandombattle',
    name: '随机单打',
    shortName: '随机单打',
    badge: '6v6 单打',
    isDoubles: false,
    isRandom: true,
    hasTeamPreview: false,
    description: '使用 Champions 随机配置池与 Mega 规则，开局即打。',
  },
  {
    id: 'gen9championsrandomdoublesbattle',
    name: '随机双打',
    shortName: '随机双打',
    badge: '6v6 双打',
    isDoubles: true,
    isRandom: true,
    hasTeamPreview: false,
    description: '双打随机对战，支持目标点选、守住、顺风与 Mega 进化。',
  },
  {
    id: 'gen9championsrosterranchrumble',
    name: '牧场大乱斗',
    shortName: '牧场大乱斗',
    badge: '10选4 双打',
    isDoubles: true,
    isRandom: true,
    hasTeamPreview: true,
    pickCount: 4,
    description: '随机发 10 只 Champions 租借宝可梦，赛前选 4 只出战。',
  },
  {
    id: 'gen9championsvgc2026regmd',
    name: 'VGC 2026 (Reg M-D)',
    shortName: 'VGC 双打',
    badge: '4v4 双打',
    isDoubles: true,
    isRandom: false,
    hasTeamPreview: true,
    pickCount: 4,
    description: '现行 VGC 双打规则（6 选 4，明牌队伍表），可选租借队或导入配置。',
  },
  {
    id: 'gen9championsbssregmd',
    name: '级别对战单打 (Reg M-D)',
    shortName: '级别单打',
    badge: '3v3 单打',
    isDoubles: false,
    isRandom: false,
    hasTeamPreview: true,
    pickCount: 3,
    description: '现行 3v3 单打排位规则（6 选 3），可选租借队或导入配置。',
  },
];

export const TYPE_ZH: Record<string, string> = {
  Normal: '一般',
  Fire: '火',
  Water: '水',
  Electric: '电',
  Grass: '草',
  Ice: '冰',
  Fighting: '格斗',
  Poison: '毒',
  Ground: '地面',
  Flying: '飞行',
  Psychic: '超能力',
  Bug: '虫',
  Rock: '岩石',
  Ghost: '幽灵',
  Dragon: '龙',
  Dark: '恶',
  Steel: '钢',
  Fairy: '妖精',
  Stellar: '星晶',
};

export const TYPE_COLORS: Record<string, string> = {
  Normal: '#9ca3af',
  Fire: '#ef5330',
  Water: '#3b82f6',
  Electric: '#eab308',
  Grass: '#22c55e',
  Ice: '#38bdf8',
  Fighting: '#c2410c',
  Poison: '#a855f7',
  Ground: '#ca8a04',
  Flying: '#818cf8',
  Psychic: '#ec4899',
  Bug: '#84cc16',
  Rock: '#a16207',
  Ghost: '#6366f1',
  Dragon: '#4f46e5',
  Dark: '#475569',
  Steel: '#64748b',
  Fairy: '#f472b6',
  Stellar: '#06b6d4',
};

export const STATUS_ZH: Record<string, { label: string; color: string }> = {
  brn: { label: '灼伤', color: '#ef4444' },
  par: { label: '麻痹', color: '#eab308' },
  psn: { label: '中毒', color: '#a855f7' },
  tox: { label: '剧毒', color: '#9333ea' },
  slp: { label: '睡眠', color: '#64748b' },
  frz: { label: '冰冻', color: '#38bdf8' },
  fnt: { label: '濒死', color: '#334155' },
};

export const WEATHER_ZH: Record<string, string> = {
  SunnyDay: '大晴天',
  DesolateLand: '终结之地',
  RainDance: '下雨',
  PrimordialSea: '始源之海',
  Sandstorm: '沙暴',
  Snow: '下雪',
  Snowscape: '下雪',
  Hail: '冰雹',
};

export const FIELD_ZH: Record<string, string> = {
  'Electric Terrain': '电气场地',
  'Grassy Terrain': '青草场地',
  'Misty Terrain': '薄雾场地',
  'Psychic Terrain': '精神场地',
  'Trick Room': '戏法空间',
  Gravity: '重力',
};

export const SIDE_COND_ZH: Record<string, string> = {
  Tailwind: '顺风',
  Reflect: '反射壁',
  'Light Screen': '光墙',
  'Aurora Veil': '极光幕',
  'Stealth Rock': '隐形岩',
  Spikes: '撒菱',
  'Toxic Spikes': '毒菱',
  'Sticky Web': '黏黏网',
  Safeguard: '神秘守护',
  Mist: '白雾',
};

export const STAT_ZH: Record<string, string> = {
  atk: '物攻',
  def: '物防',
  spa: '特攻',
  spd: '特防',
  spe: '速度',
  accuracy: '命中',
  evasion: '闪避',
};

let cachedDex: ReturnType<typeof Dex.mod> | null = null;

export function getChampionsDex() {
  if (!cachedDex) {
    Dex.includeMods();
    cachedDex = Dex.mod('champions');
    cachedDex.includeData();
  }
  return cachedDex;
}

const EXTRA_ZH_SPECIES: Record<string, string> = {
  vivillon: '彩粉蝶',
  floette: '花叶蒂',
  floetteeternal: '花叶蒂（永恒之花）',
  florges: '花洁夫人',
  meowstic: '超能妙喵',
  meowsticf: '超能妙喵',
  lycanroc: '鬃岩狼人',
  lycanrocmidnight: '鬃岩狼人（黑夜）',
  lycanrocdusk: '鬃岩狼人（黄昏）',
  toxtricity: '颤弦蝾螈',
  toxtricitylowkey: '颤弦蝾螈（低调）',
  alcremie: '霜奶仙',
  indeedee: '爱管侍',
  indeedeef: '爱管侍',
  basculegion: '幽尾玄鱼',
  basculegionf: '幽尾玄鱼',
  maushold: '一家鼠',
  mausholdfour: '一家鼠',
  squawkabilly: '怒鹦哥',
  squawkabillyblue: '怒鹦哥',
  squawkabillyyellow: '怒鹦哥',
  squawkabillywhite: '怒鹦哥',
  tatsugiri: '米立龙',
  tatsugiridroopy: '米立龙（下垂）',
  tatsugiristretchy: '米立龙（平挺）',
};

const FORME_ZH: Record<string, string> = {
  F: '雌性',
  Four: '四只家庭',
  Droopy: '下垂',
  Stretchy: '平挺',
  'Low-Key': '低调',
  Midnight: '黑夜',
  Dusk: '黄昏',
  Blue: '蓝羽毛',
  Yellow: '黄羽毛',
  White: '白羽毛',
  'Droopy-Mega': '超级',
  'Stretchy-Mega': '超级',
};

export function getZhSpecies(speciesOrId: string): string {
  if (!speciesOrId) return '';
  const clean = speciesOrId.split(',')[0].trim();
  const id = toID(clean);
  const direct = (ZhPokedex as Record<string, { name?: string | null }>)[id]?.name || EXTRA_ZH_SPECIES[id];
  if (direct) return direct;

  // Handle Mega / Regional forms gracefully if missing in zh-cn table
  const dex = getChampionsDex();
  const sp = dex.species.get(id);
  if (sp && sp.exists && sp.baseSpecies && sp.baseSpecies !== sp.name) {
    const baseId = toID(sp.baseSpecies);
    const baseZh =
      (ZhPokedex as Record<string, { name?: string | null }>)[baseId]?.name ||
      EXTRA_ZH_SPECIES[baseId] ||
      sp.baseSpecies;
    const forme = sp.forme || '';
    if (forme === 'Mega' || forme.endsWith('-Mega')) return `超级${baseZh}`;
    if (forme === 'Mega-X') return `超级${baseZh} X`;
    if (forme === 'Mega-Y') return `超级${baseZh} Y`;
    if (forme === 'Mega-Z') return `超级${baseZh} Z`;
    if (forme === 'Alola') return `阿罗拉${baseZh}`;
    if (forme === 'Galar') return `伽勒尔${baseZh}`;
    if (forme === 'Hisui') return `洗翠${baseZh}`;
    if (forme === 'Paldea') return `帕底亚${baseZh}`;
    if (FORME_ZH[forme]) return `${baseZh}（${FORME_ZH[forme]}）`;
    if (forme) return `${baseZh}（${forme}）`;
    return baseZh;
  }
  return sp?.name || clean;
}

export function getZhMove(moveOrId: string): string {
  if (!moveOrId) return '';
  const id = toID(moveOrId);
  const direct = (ZhMoves as Record<string, { name?: string | null }>)[id]?.name;
  if (direct) return direct;
  const mv = getChampionsDex().moves.get(id);
  return mv?.name || moveOrId;
}

export function getZhAbility(abilityOrId: string): string {
  if (!abilityOrId) return '';
  const id = toID(abilityOrId);
  const direct = (ZhAbilities as Record<string, { name?: string | null }>)[id]?.name;
  if (direct) return direct;
  const ab = getChampionsDex().abilities.get(id);
  return ab?.name || abilityOrId;
}

let zhToAbilityIdMap: Map<string, string> | null = null;
export function resolveAbilityId(abilityNameOrId: string): string {
  if (!abilityNameOrId) return '';
  const ascii = toID(abilityNameOrId);
  if (ascii) return ascii;
  if (!zhToAbilityIdMap) {
    zhToAbilityIdMap = new Map();
    for (const [id, entry] of Object.entries(ZhAbilities as Record<string, { name?: string | null }>)) {
      if (entry?.name) zhToAbilityIdMap.set(entry.name.trim(), id);
    }
  }
  return zhToAbilityIdMap.get(abilityNameOrId.trim()) || '';
}

export function getZhItem(itemOrId: string): string {
  if (!itemOrId) return '';
  const id = toID(itemOrId);
  const direct = (ZhItems as Record<string, { name?: string | null }>)[id]?.name;
  if (direct) return direct;
  const it = getChampionsDex().items.get(id);
  return it?.name || itemOrId;
}

let zhToItemIdMap: Map<string, string> | null = null;
export function resolveItemId(itemNameOrId: string): string {
  if (!itemNameOrId) return '';
  const ascii = toID(itemNameOrId);
  if (ascii) return ascii;
  if (!zhToItemIdMap) {
    zhToItemIdMap = new Map();
    for (const [id, entry] of Object.entries(ZhItems as Record<string, { name?: string | null }>)) {
      if (entry?.name) zhToItemIdMap.set(entry.name.trim(), id);
    }
  }
  return zhToItemIdMap.get(itemNameOrId.trim()) || '';
}

export function getZhType(typeName: string): string {
  return TYPE_ZH[typeName] || typeName;
}

export function getMoveInfo(moveOrId: string) {
  const dex = getChampionsDex();
  const mv = dex.moves.get(moveOrId);
  const id = toID(moveOrId);
  const zhDesc =
    (ZhMoves as Record<string, { shortDesc?: string | null; desc?: string | null }>)[id]?.shortDesc ||
    MOVE_DESC_ZH[id] ||
    MOVE_DESC_ZH[mv.id];
  return {
    id: mv.id || id,
    name: mv.name || moveOrId,
    zhName: id === 'recharge' ? '蓄力硬直' : getZhMove(mv.id || moveOrId),
    type: mv.type || 'Normal',
    zhType: getZhType(mv.type || 'Normal'),
    category: mv.category || 'Status',
    zhCategory: mv.category === 'Physical' ? '物理' : mv.category === 'Special' ? '特殊' : '变化',
    basePower: mv.basePower || 0,
    accuracy: mv.accuracy,
    priority: mv.priority || 0,
    target: mv.target || 'normal',
    shortDesc: zhDesc || (mv as unknown as { shortDesc?: string }).shortDesc || '',
  };
}

export function getSpeciesInfo(speciesOrId: string) {
  const clean = speciesOrId.split(',')[0].trim();
  const dex = getChampionsDex();
  const sp = dex.species.get(clean);
  return {
    id: sp.id || toID(clean),
    name: sp.name || clean,
    zhName: getZhSpecies(clean),
    types: sp.types?.length ? sp.types : ['Normal'],
    baseStats: sp.baseStats || { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
    abilities: sp.abilities || {},
  };
}

export function getStatStageMultiplier(stage: number): number {
  const s = Math.max(-6, Math.min(6, Math.round(stage || 0)));
  return s >= 0 ? (2 + s) / 2 : 2 / (2 - s);
}

/**
 * Official Pokémon Showdown Champions stat calculation (SP = 0..32).
 */
export function getChampionsStat(
  stat: 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe',
  baseStat: number,
  points: number,
  level = 50
): number {
  if (stat === 'hp' && baseStat === 1) return 1;
  if (level !== 50) {
    const value = Math.floor(((2 * baseStat + 31 + Math.max(2 * points - 1, 0)) * level) / 100);
    return value + (stat === 'hp' ? level + 10 : 5);
  }
  return baseStat + points + (stat === 'hp' ? 75 : 20);
}

/**
 * Official Pokémon Showdown Champions max PP calculation.
 */
export function getChampionsMaxPP(moveOrId: string): number {
  const dex = getChampionsDex();
  const mv = dex.moves.get(moveOrId);
  if (!mv || !mv.exists || !mv.pp) return 10;
  const pp = mv.pp > 20 ? 20 : mv.pp;
  return pp === 1 || mv.noPPBoosts ? pp : Math.floor((pp / 5 + 1) * 4);
}

/**
 * Calculate Showdown-style possible Champions Speed range [min, max] at a given level,
 * accounting for stat stages, Tailwind, Paralysis, Weather abilities, and Choice Scarf.
 */
export function calcSpeedRange(
  baseSpe: number,
  level = 50,
  opts?: {
    boostStage?: number;
    hasTailwind?: boolean;
    isParalyzed?: boolean;
    speedMult?: number;
    isRandom?: boolean;
  }
): { min: number; max: number; rawMin: number; rawMax: number } {
  const ev0 = getChampionsStat('spe', baseSpe, 0, level);
  const ev32 = getChampionsStat('spe', baseSpe, 32, level);
  const minNature = opts?.isRandom ? 1 : 0.9;
  const maxNature = opts?.isRandom ? 1 : 1.1;
  const rawMin = Math.floor(ev0 * minNature);
  const rawMax = Math.floor(ev32 * maxNature);

  const applyMods = (v: number) => {
    let cur = Math.floor(v * getStatStageMultiplier(opts?.boostStage || 0));
    if (opts?.hasTailwind) cur = Math.floor(cur * 2);
    if (opts?.speedMult && opts.speedMult !== 1) cur = Math.floor(cur * opts.speedMult);
    if (opts?.isParalyzed) cur = Math.floor(cur * 0.5);
    return Math.max(1, cur);
  };
  return {
    min: applyMods(rawMin),
    max: applyMods(rawMax),
    rawMin,
    rawMax,
  };
}

/**
 * Exact type effectiveness multiplier against a defender's types (0, 0.25, 0.5, 1, 2, 4).
 */
export function getEffectiveness(moveType: string, defenderTypes: string[]): number {
  const dex = getChampionsDex();
  if (!dex.types.isName(moveType)) return 1;
  let mult = 1;
  for (const defType of defenderTypes) {
    const typeData = dex.types.get(defType);
    if (!typeData || !typeData.exists) continue;
    const dmg = typeData.damageTaken[moveType];
    if (dmg === 1) mult *= 2;
    else if (dmg === 2) mult *= 0.5;
    else if (dmg === 3) mult *= 0;
  }
  return mult;
}

const KNOWN_SPRITES = new Set(Object.keys(spriteManifest as Record<string, unknown>));

/**
 * Resolve local bundled WebP sprite path (always relative `./sprites/...` for Bilibili Toy subpath).
 */
export function getSpriteUrl(speciesOrId: string): string {
  const clean = (speciesOrId || '').split(',')[0].trim();
  const id = toID(clean);
  if (KNOWN_SPRITES.has(id)) {
    return `./sprites/${id}.webp`;
  }
  // Fallback to base species sprite if cosmetic forme is not individually bundled
  const dex = getChampionsDex();
  const sp = dex.species.get(id);
  if (sp?.baseSpecies) {
    const baseId = toID(sp.baseSpecies);
    if (KNOWN_SPRITES.has(baseId)) {
      return `./sprites/${baseId}.webp`;
    }
  }
  return `./sprites/pikachu.webp`;
}

function resolveZhTemplateEntry(
  table: Record<string, any>,
  id: string,
  field: 'damage' | 'heal'
): string | null {
  let curId = id;
  for (let depth = 0; depth < 3; depth++) {
    const val = table[curId]?.[field];
    if (typeof val !== 'string' || !val) return null;
    if (val.startsWith('#')) {
      curId = toID(val.slice(1));
      continue;
    }
    return val.trim();
  }
  return null;
}

/**
 * Format Showdown `[from] ...` damage/heal messages directly from upstream `src/vendor/ps/data/text/zh-cn/`.
 */
export function formatZhProtocolEffect(
  kind: 'damage' | 'heal',
  fromSrc: string,
  pokemonName: string,
  ofName?: string
): { sentence: string; sourceLabel: string } {
  const clean = fromSrc.trim();
  if (!clean) return { sentence: '', sourceLabel: '' };

  let template: string | null = null;
  let sourceLabel = '';
  let itemZh = '';
  let moveZh = '';
  let abilityZh = '';

  if (/^item:\s*/i.test(clean)) {
    const raw = clean.replace(/^item:\s*/i, '').trim();
    const id = toID(raw);
    itemZh = getZhItem(raw);
    sourceLabel = itemZh ? `道具：${itemZh}` : clean;
    template = resolveZhTemplateEntry(ZhItems as Record<string, any>, id, kind);
  } else if (/^ability:\s*/i.test(clean)) {
    const raw = clean.replace(/^ability:\s*/i, '').trim();
    const id = toID(raw);
    abilityZh = getZhAbility(raw);
    sourceLabel = abilityZh ? `特性：${abilityZh}` : clean;
    template = resolveZhTemplateEntry(ZhAbilities as Record<string, any>, id, kind);
  } else if (/^move:\s*/i.test(clean)) {
    const raw = clean.replace(/^move:\s*/i, '').trim();
    const id = toID(raw);
    moveZh = getZhMove(raw);
    sourceLabel = moveZh ? `招式：${moveZh}` : clean;
    template = resolveZhTemplateEntry(ZhMoves as Record<string, any>, id, kind);
  } else {
    const id = toID(clean);
    template =
      resolveZhTemplateEntry(ZhDefault as Record<string, any>, id, kind) ||
      resolveZhTemplateEntry(ZhMoves as Record<string, any>, id, kind) ||
      resolveZhTemplateEntry(ZhItems as Record<string, any>, id, kind) ||
      resolveZhTemplateEntry(ZhAbilities as Record<string, any>, id, kind);
    const maybeMove = (ZhMoves as Record<string, any>)[id]?.name;
    const maybeItem = (ZhItems as Record<string, any>)[id]?.name;
    const maybeAbility = (ZhAbilities as Record<string, any>)[id]?.name;
    const maybeWeather = (ZhDefault as Record<string, any>)[id]?.weatherName;
    sourceLabel =
      maybeWeather ||
      FIELD_ZH[clean] ||
      SIDE_COND_ZH[clean] ||
      WEATHER_ZH[clean] ||
      maybeMove ||
      (maybeItem ? `道具：${maybeItem}` : '') ||
      (maybeAbility ? `特性：${maybeAbility}` : '') ||
      (id === 'recoil' ? '反作用力' : id === 'brn' ? '灼伤' : id === 'psn' ? '中毒' : id === 'tox' ? '剧毒' : id === 'drain' ? '吸取体力' : clean);
  }

  let sentence = '';
  if (template) {
    sentence = template
      .replace(/\{POKEMON\}/g, pokemonName)
      .replace(/\{SOURCE\}/g, ofName || '对手')
      .replace(/\{ITEM\}/g, itemZh || sourceLabel)
      .replace(/\{MOVE\}/g, moveZh || sourceLabel)
      .replace(/\{ABILITY\}/g, abilityZh || sourceLabel)
      .replace(/\{EFFECT\}/g, sourceLabel)
      .trim();
  }

  return { sentence, sourceLabel };
}

export function generateRandomChampionsTeam(formatId: ChampionsFormatId): string {
  getChampionsDex();
  const team = Teams.generate(formatId);
  return Teams.pack(team);
}

export function packPasteTeam(paste: string): { packed: string; count: number; error?: string } {
  try {
    const imported = Teams.import(paste);
    if (!imported || imported.length === 0) {
      return { packed: '', count: 0, error: '无法解析队伍文本，请检查是否为标准 Showdown 导出格式。' };
    }
    return { packed: Teams.pack(imported), count: imported.length };
  } catch (e: any) {
    return { packed: '', count: 0, error: e?.message || '队伍解析失败' };
  }
}
