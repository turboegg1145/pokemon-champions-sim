import { ActiveMon, BattleViewState, parseCondition } from './battleState';
import {
  STAT_ZH,
  STATUS_ZH,
  calcSpeedRange,
  getChampionsDex,
  getMoveInfo,
  getSpeciesInfo,
  getStatStageMultiplier,
  getZhAbility,
  getZhItem,
  getZhMove,
  getZhType,
  resolveAbilityId,
  resolveItemId,
  toID,
} from './psBridge';

export interface MoveTooltipTag {
  checked: boolean;
  label: string;
  hint: string;
}

export interface MoveTooltipEffectivenessRow {
  foeName: string;
  multiplier: number;
  icon: string;
  label: string;
  ratioText?: string;
  tier: 'immune' | 'res2' | 'res1' | 'super1' | 'super2';
}

export interface MoveTooltipBasePowerRow {
  label: string;
  text: string;
  modified: boolean;
}

export interface MoveTooltipData {
  id: string;
  zhName: string;
  moveType: string;
  zhType: string;
  category: string;
  zhCategory: string;
  typeChanged: boolean;
  categoryChanged: boolean;
  ppText?: string;
  disabled?: boolean;
  basePowerRows: MoveTooltipBasePowerRow[];
  accuracyText: string;
  accuracyModified: boolean;
  naturePowerCall?: { type: string; zhType: string; zhName: string };
  priorityNote?: string;
  description: string;
  mechanicsSummary: string[];
  targetText?: string;
  tags: MoveTooltipTag[];
  effectivenessRows: MoveTooltipEffectivenessRow[];
}

const TYPE_BOOST_ITEMS: Record<string, string> = {
  blackbelt: 'Fighting',
  blackglasses: 'Dark',
  charcoal: 'Fire',
  dragonfang: 'Dragon',
  fairyfeather: 'Fairy',
  hardstone: 'Rock',
  magnet: 'Electric',
  metalcoat: 'Steel',
  miracleseed: 'Grass',
  mysticwater: 'Water',
  nevermeltice: 'Ice',
  poisonbarb: 'Poison',
  sharpbeak: 'Flying',
  silkscarf: 'Normal',
  silverpowder: 'Bug',
  softsand: 'Ground',
  spelltag: 'Ghost',
  twistedspoon: 'Psychic',
  oddincense: 'Psychic',
  rockincense: 'Rock',
  roseincense: 'Grass',
  seaincense: 'Water',
  waveincense: 'Water',
};

const ORB_USERS: Record<string, string[]> = {
  Latias: ['souldew'],
  Latios: ['souldew'],
  Dialga: ['adamantcrystal', 'adamantorb'],
  Palkia: ['lustrousglobe', 'lustrousorb'],
  Giratina: ['griseouscore', 'griseousorb'],
};

const ORB_TYPES: Record<string, string[]> = {
  souldew: ['Psychic', 'Dragon'],
  adamantcrystal: ['Steel', 'Dragon'],
  adamantorb: ['Steel', 'Dragon'],
  lustrousglobe: ['Water', 'Dragon'],
  lustrousorb: ['Water', 'Dragon'],
  griseouscore: ['Ghost', 'Dragon'],
  griseousorb: ['Ghost', 'Dragon'],
};

const NO_TYPE_OVERRIDE = new Set([
  'judgment',
  'multiattack',
  'naturalgift',
  'revelationdance',
  'struggle',
  'technoblast',
  'terrainpulse',
  'weatherball',
]);

function normalizeWeatherId(weatherZh: string | null): string {
  if (!weatherZh) return '';
  if (weatherZh === '大晴天') return 'sunnyday';
  if (weatherZh === '终结之地') return 'desolateland';
  if (weatherZh === '下雨') return 'raindance';
  if (weatherZh === '始源之海') return 'primordialsea';
  if (weatherZh === '沙暴') return 'sandstorm';
  if (weatherZh === '下雪') return 'snowscape';
  if (weatherZh === '冰雹') return 'hail';
  return toID(weatherZh);
}

function normalizeTerrainId(terrainZh: string | null): string {
  if (!terrainZh) return '';
  if (terrainZh === '电气场地') return 'electricterrain';
  if (terrainZh === '青草场地') return 'grassyterrain';
  if (terrainZh === '薄雾场地') return 'mistyterrain';
  if (terrainZh === '精神场地') return 'psychicterrain';
  return toID(terrainZh);
}

function isGroundedMon(types: string[], abilityId: string, itemId: string): boolean {
  if (itemId === 'ironball') return true;
  if (types.includes('Flying')) return false;
  if (abilityId === 'levitate') return false;
  if (itemId === 'airballoon') return false;
  return true;
}

function getModifiedAtkSpaSpe(
  serverMon: any,
  activeMon: ActiveMon | null | undefined,
  state: BattleViewState
): { atk: number; spa: number; spe: number } {
  const atkRaw = Number(serverMon?.stats?.atk) || 100;
  const spaRaw = Number(serverMon?.stats?.spa) || 100;
  const speRaw = Number(serverMon?.stats?.spe) || 100;
  const boosts = activeMon?.boosts || {};
  let atk = Math.floor(atkRaw * getStatStageMultiplier(boosts.atk || 0));
  let spa = Math.floor(spaRaw * getStatStageMultiplier(boosts.spa || 0));
  let spe = Math.floor(speRaw * getStatStageMultiplier(boosts.spe || 0));

  const itemId = resolveItemId(serverMon?.item || activeMon?.item || '');
  const abId = resolveAbilityId(serverMon?.ability || serverMon?.baseAbility || activeMon?.ability || '');
  const status = activeMon?.status || parseCondition(serverMon?.condition || '').status;
  const weather = normalizeWeatherId(state.weather);

  if (itemId === 'choiceband') atk = Math.floor(atk * 1.5);
  if (itemId === 'choicespecs') spa = Math.floor(spa * 1.5);
  if (itemId === 'choicescarf') spe = Math.floor(spe * 1.5);
  if (abId === 'hugepower' || abId === 'purepower') atk *= 2;
  if (abId === 'guts' && status) atk = Math.floor(atk * 1.5);
  if ((weather === 'raindance' || weather === 'primordialsea') && abId === 'swiftswim' && itemId !== 'utilityumbrella') {
    spe *= 2;
  }
  if ((weather === 'sunnyday' || weather === 'desolateland') && abId === 'chlorophyll' && itemId !== 'utilityumbrella') {
    spe *= 2;
  }
  if (weather === 'sandstorm' && abId === 'sandrush') spe *= 2;
  if ((weather === 'snowscape' || weather === 'hail') && abId === 'slushrush') spe *= 2;
  if (normalizeTerrainId(state.terrain) === 'electricterrain' && abId === 'surgesurfer') spe *= 2;
  if (state.p1.sideConditions.includes('顺风')) spe *= 2;
  if (status === 'par') spe = Math.floor(spe * 0.5);

  return { atk: Math.max(1, atk), spa: Math.max(1, spa), spe: Math.max(1, spe) };
}

/**
 * Port of Pokémon Showdown `BattleTooltips.getDisplayedTarget`, localized to Chinese.
 */
function getDisplayedTargetZh(target: string, isDoubles: boolean): string | undefined {
  if (['self', 'foeSide', 'allySide', 'allyTeam', 'all', 'allies'].includes(target)) {
    return undefined;
  }
  if (isDoubles) {
    switch (target) {
      case 'normal':
      case 'any':
        return '目标：任意相邻的一只宝可梦';
      case 'adjacentFoe':
        return '目标：任意一名对手';
      case 'adjacentAlly':
        return '目标：我方队友';
      case 'adjacentAllyOrSelf':
        return '目标：自身或我方队友';
      case 'allAdjacentFoes':
        return '目标：敌方全体';
      case 'allAdjacent':
        return '目标：除自身外全场所有宝可梦';
      case 'randomNormal':
        return '目标：随机一名对手';
      case 'scripted':
        return '目标：最后攻击自身的对手';
      default:
        return undefined;
    }
  }
  // Singles
  switch (target) {
    case 'adjacentAllyOrSelf':
      return '目标：自身';
    case 'adjacentAlly':
      return '目标：我方队友（单打中无队友会失败）';
    default:
      return undefined;
  }
}

/**
 * Port of Pokémon Showdown `BattleTooltips.getTypeAbilityWeakness`.
 */
function getTypeAbilityWeakness(attackType: string, abilityId: string): number {
  if (!abilityId) return 1;
  if (attackType === 'Ground' && abilityId === 'levitate') return 0;
  if (attackType === 'Water' && abilityId === 'dryskin') return 0;
  if (attackType === 'Fire' && abilityId === 'flashfire') return 0;
  if (attackType === 'Electric' && abilityId === 'lightningrod') return 0;
  if (attackType === 'Grass' && abilityId === 'sapsipper') return 0;
  if (attackType === 'Electric' && abilityId === 'motordrive') return 0;
  if (attackType === 'Water' && abilityId === 'stormdrain') return 0;
  if (attackType === 'Electric' && abilityId === 'voltabsorb') return 0;
  if (attackType === 'Water' && abilityId === 'waterabsorb') return 0;
  if (attackType === 'Ground' && abilityId === 'eartheater') return 0;
  if (attackType === 'Fire' && abilityId === 'wellbakedbody') return 0;

  let factor = 1;
  if ((attackType === 'Fire' || attackType === 'Ice') && abilityId === 'thickfat') factor *= 0.5;
  if (attackType === 'Fire' && abilityId === 'waterbubble') factor *= 0.5;
  if (attackType === 'Fire' && abilityId === 'heatproof') factor *= 0.5;
  if (attackType === 'Ghost' && abilityId === 'purifyingsalt') factor *= 0.5;
  if (attackType === 'Fire' && abilityId === 'fluffy') factor *= 2;
  return factor;
}

/**
 * Port of Pokémon Showdown `BattleTooltips.getMoveEffectiveness`.
 */
function calcMoveEffectiveness(
  mv: any,
  attackType: string,
  category: string,
  sourceAbilityId: string,
  foe: ActiveMon,
  state: BattleViewState
): number | null {
  const dex = getChampionsDex();
  if (['adjacentAlly', 'adjacentAllyOrSelf', 'self', 'allySide', 'foeSide', 'all', 'allies'].includes(mv.target)) {
    return null;
  }
  if (mv.id === 'struggle') return 1;

  const targetTypes = foe.types?.length ? foe.types : getSpeciesInfo(foe.species).types;
  const ignoresAbility = ['moldbreaker', 'teravolt', 'turboblaze'].includes(sourceAbilityId);
  const foeAbilityId = ignoresAbility ? '' : resolveAbilityId(foe.ability || '');
  const foeItemId = resolveItemId(foe.item || '');
  const foeGrounded = isGroundedMon(targetTypes, foeAbilityId, foeItemId);
  const weather = normalizeWeatherId(state.weather);
  const terrain = normalizeTerrainId(state.terrain);
  const priority =
    (mv.id === 'grassyglide' && terrain === 'grassyterrain' ? 1 : mv.priority || 0) +
    (category === 'Status' && sourceAbilityId === 'prankster' ? 1 : 0);

  let inflictsStatus: string | null = null;
  let inflictsEffect: string | null = null;
  if (category === 'Status') {
    if (['glare', 'stunspore', 'thunderwave'].includes(mv.id)) inflictsStatus = 'par';
    if (['toxic', 'poisongas', 'poisonpowder'].includes(mv.id)) inflictsStatus = 'psn';
    if (['darkvoid', 'grasswhistle', 'hypnosis', 'lovelykiss', 'sing', 'sleeppowder', 'spore', 'yawn'].includes(mv.id)) {
      inflictsStatus = 'slp';
    }
    if (mv.id === 'willowisp') inflictsStatus = 'brn';
    if (['block', 'meanlook', 'spiderweb'].includes(mv.id)) inflictsEffect = 'trapped';
    if (['confuseray', 'supersonic', 'sweetkiss', 'teeterdance'].includes(mv.id)) inflictsEffect = 'confusion';
  }

  let otherFactor = getTypeAbilityWeakness(attackType, foeAbilityId);
  let factor = 1;
  if (!otherFactor && foeAbilityId === 'levitate') {
    otherFactor = 1;
    if (!foeGrounded && mv.id !== 'thousandarrows') {
      factor = 0;
    }
  }

  for (const targetType of targetTypes) {
    const tType = dex.types.get(targetType);
    if (!tType || !tType.exists) continue;

    if (inflictsStatus && tType.damageTaken?.[inflictsStatus] === 3) {
      if (!(inflictsStatus === 'psn' && sourceAbilityId === 'corrosion')) {
        return 0;
      }
    }
    if (category === 'Status' && sourceAbilityId === 'prankster' && tType.damageTaken?.['prankster'] === 3) {
      return 0;
    }
    if (mv.flags?.powder && tType.damageTaken?.['powder'] === 3) otherFactor = 0;
    if (mv.flags?.powder && foeAbilityId === 'overcoat') otherFactor = 0;
    if (mv.flags?.sound && foeAbilityId === 'soundproof') otherFactor = 0;
    if (mv.flags?.bullet && foeAbilityId === 'bulletproof') otherFactor = 0;

    if (tType.damageTaken?.[attackType] === 3) {
      if (foeItemId === 'ringtarget') continue;
      if (targetType === 'Ghost' && (sourceAbilityId === 'scrappy' || sourceAbilityId === 'mindseye')) continue;
      if (targetType === 'Flying' && foeGrounded) continue;
      if (targetType === 'Flying' && mv.id === 'thousandarrows' && !foeGrounded) {
        factor = 1;
        break;
      }
      factor = 0;
    } else if (mv.id === 'freezedry' && targetType === 'Water') {
      factor *= 2;
    } else {
      const dmg = tType.damageTaken?.[attackType] || 0;
      if (dmg === 1) factor *= 2;
      else if (dmg === 2) factor *= 0.5;
      else if (dmg === 3) factor = 0;
    }
    if (mv.id === 'sheercold' && targetType === 'Ice') otherFactor = 0;
  }

  if (category !== 'Status' && attackType === 'Ground' && factor && !foeGrounded) {
    otherFactor = 0;
  }
  if (terrain === 'mistyterrain' && foeGrounded && inflictsStatus) return 0;
  if (terrain === 'psychicterrain' && foeGrounded && priority > 0) otherFactor = 0;
  if (weather === 'primordialsea' && attackType === 'Fire' && category !== 'Status') otherFactor = 0;
  if (weather === 'desolateland' && attackType === 'Water' && category !== 'Status') otherFactor = 0;

  if (foe.status && inflictsStatus) return 0;
  if (foeAbilityId === 'comatose' && inflictsStatus) return 0;
  if (foeAbilityId === 'purifyingsalt' && inflictsStatus) return 0;
  if (foeAbilityId === 'leafguard' && (weather === 'sunnyday' || weather === 'desolateland') && inflictsStatus) return 0;
  if (foeAbilityId === 'sweetveil' && inflictsStatus === 'slp') return 0;
  if (foeAbilityId === 'pastelveil' && inflictsStatus === 'psn') return 0;
  if (['waterveil', 'waterbubble', 'thermalexchange'].includes(foeAbilityId) && inflictsStatus === 'brn') return 0;

  if (foeAbilityId === 'wonderguard' && factor < 2 && category !== 'Status') otherFactor = 0;
  if (foeAbilityId === 'goodasgold' && category === 'Status') return 0;
  if (foeAbilityId === 'owntempo' && inflictsEffect === 'confusion') return 0;
  if (sourceAbilityId === 'tintedlens' && factor < 1) otherFactor *= 2;
  if (foeAbilityId === 'sturdy' && mv.ohko) otherFactor = 0;
  if (foeAbilityId === 'damp' && ['explosion', 'mindblown', 'mistyexplosion', 'selfdestruct'].includes(mv.id)) {
    otherFactor = 0;
  }
  if (foeAbilityId === 'aromaveil' && ['disable', 'encore', 'healblock', 'taunt', 'torment', 'attract'].includes(mv.id)) {
    return 0;
  }

  if (category === 'Status') {
    if (mv.id === 'thunderwave') return factor * otherFactor === 0 ? 0 : null;
    return otherFactor === 0 ? 0 : null;
  }

  if (
    mv.damage ||
    mv.ohko ||
    ['comeuppance', 'counter', 'mirrorcoat', 'metalburst', 'endeavor', 'bide', 'ruination', 'superfang', 'finalgambit', 'naturesmadness', 'psywave'].includes(mv.id)
  ) {
    return factor * otherFactor === 0 ? 0 : 1;
  }

  return factor * otherFactor;
}

function buildMechanicsSummary(mv: any): string[] {
  const parts: string[] = [];
  if (!mv || !mv.exists) return parts;

  if (mv.multihit) {
    if (Array.isArray(mv.multihit)) {
      parts.push(`连续攻击 ${mv.multihit[0]}～${mv.multihit[1]} 次`);
    } else if (typeof mv.multihit === 'number') {
      parts.push(`连续攻击 ${mv.multihit} 次`);
    }
  }

  if (mv.willCrit) {
    parts.push('必定击中要害');
  } else if ((mv.critRatio || 1) >= 2) {
    parts.push('容易击中要害');
  }

  if (mv.drain && Array.isArray(mv.drain) && mv.drain.length === 2) {
    const pct = Math.round((mv.drain[0] / mv.drain[1]) * 100);
    parts.push(`吸取造成伤害的 ${pct}% HP`);
  }

  if (mv.recoil && Array.isArray(mv.recoil) && mv.recoil.length === 2) {
    const pct = Math.round((mv.recoil[0] / mv.recoil[1]) * 100);
    parts.push(`反作用力 ${pct}%`);
  }

  if (mv.hasCrashDamage) {
    parts.push('未命中时损失 50% 最大HP');
  }

  if (mv.ohko) {
    parts.push('一击必杀');
  }

  const formatBoosts = (boosts: Record<string, number>, who: string) => {
    const items = Object.entries(boosts)
      .filter(([, v]) => typeof v === 'number' && v !== 0)
      .map(([k, v]) => `${STAT_ZH[k] || k}${v > 0 ? `+${v}` : v}`);
    if (items.length) return `${who}${items.join('、')}`;
    return '';
  };

  if (mv.boosts && mv.category === 'Status') {
    const who = mv.target === 'self' || mv.target === 'allySide' || mv.target === 'allies' ? '自身' : '目标';
    const txt = formatBoosts(mv.boosts, who);
    if (txt) parts.push(txt);
  }

  if (mv.self?.boosts) {
    const txt = formatBoosts(mv.self.boosts, '自身');
    if (txt) parts.push(txt);
  }

  const secondaries: any[] = Array.isArray(mv.secondaries)
    ? mv.secondaries
    : mv.secondary
      ? [mv.secondary]
      : [];

  for (const sec of secondaries) {
    if (!sec) continue;
    const chancePrefix = typeof sec.chance === 'number' && sec.chance < 100 ? `${sec.chance}% 几率` : '100% ';
    if (sec.status && STATUS_ZH[sec.status]) {
      parts.push(`${chancePrefix}使目标${STATUS_ZH[sec.status].label}`);
    } else if (sec.volatileStatus === 'flinch') {
      parts.push(`${chancePrefix}使目标畏缩`);
    } else if (sec.volatileStatus === 'confusion') {
      parts.push(`${chancePrefix}使目标混乱`);
    } else if (sec.boosts) {
      const txt = formatBoosts(sec.boosts, '使目标');
      if (txt) parts.push(`${chancePrefix}${txt}`);
    } else if (sec.self?.boosts) {
      const txt = formatBoosts(sec.self.boosts, '使自身');
      if (txt) parts.push(`${chancePrefix}${txt}`);
    }
  }

  if (mv.selfSwitch) {
    parts.push('使用后自动替换下场');
  }
  if (mv.forceSwitch) {
    parts.push('强制对手替换下场');
  }

  // Deduplicate while preserving order
  return Array.from(new Set(parts)).slice(0, 4);
}

/**
 * Native port of Pokémon Showdown's `BattleTooltips.showMoveTooltip` for Champions.
 */
export function buildMoveTooltipData(params: {
  moveEntry: any;
  state: BattleViewState;
  slotIndex: number;
}): MoveTooltipData {
  const { moveEntry, state, slotIndex } = params;
  const dex = getChampionsDex();
  const rawId = toID(moveEntry?.id || moveEntry?.move || '');
  const info = getMoveInfo(rawId);
  const mv: any = dex.moves.get(rawId);

  const serverMon = state.p1Request?.side?.pokemon?.[slotIndex] || null;
  const activeMon = state.p1.active[slotIndex] || null;
  const spName = (serverMon?.details || activeMon?.species || '').split(',')[0].trim();
  const sp = dex.species.get(spName);
  const userTypes = activeMon?.types?.length ? activeMon.types : sp.types || ['Normal'];
  const abilityId = resolveAbilityId(serverMon?.ability || activeMon?.ability || serverMon?.baseAbility || '');
  const itemId = resolveItemId(serverMon?.item || activeMon?.item || '');
  const itemObj = dex.items.get(itemId);
  const userCond = parseCondition(serverMon?.condition || '');
  const userHp = userCond.maxHp > 0 ? userCond.hp : activeMon?.hp || 100;
  const userMaxHp = userCond.maxHp > 0 ? userCond.maxHp : activeMon?.maxHp || 100;
  const userStatus = activeMon?.status || userCond.status || '';
  const userGrounded = isGroundedMon(userTypes, abilityId, itemId);
  const weather = normalizeWeatherId(state.weather);
  const terrain = normalizeTerrainId(state.terrain);

  const foeActives = state.p2.active.filter((m): m is ActiveMon => Boolean(m && !m.fainted));

  // 1. Dynamic Move Type & Category (BattleTooltips.getMoveType)
  let moveType = mv.type || info.type || 'Normal';
  let category = mv.category || info.category || 'Status';

  if (mv.id === 'revelationdance' && userTypes[0]) {
    moveType = userTypes[0];
  }
  if (mv.id === 'multiattack' && (itemObj as any)?.onMemory) {
    moveType = (itemObj as any).onMemory;
  }
  if (mv.id === 'judgment' && (itemObj as any)?.onPlate && !(itemObj as any)?.zMoveType) {
    moveType = (itemObj as any).onPlate;
  }
  if (mv.id === 'technoblast' && (itemObj as any)?.onDrive) {
    moveType = (itemObj as any).onDrive;
  }
  if (mv.id === 'weatherball') {
    if (abilityId === 'megasol') {
      moveType = 'Fire';
    } else if (weather === 'sunnyday' || weather === 'desolateland') {
      if (itemId !== 'utilityumbrella') moveType = 'Fire';
    } else if (weather === 'raindance' || weather === 'primordialsea') {
      if (itemId !== 'utilityumbrella') moveType = 'Water';
    } else if (weather === 'sandstorm') {
      moveType = 'Rock';
    } else if (weather === 'snowscape' || weather === 'hail') {
      moveType = 'Ice';
    }
  }
  if (mv.id === 'terrainpulse' && userGrounded) {
    if (terrain === 'electricterrain') moveType = 'Electric';
    else if (terrain === 'grassyterrain') moveType = 'Grass';
    else if (terrain === 'mistyterrain') moveType = 'Fairy';
    else if (terrain === 'psychicterrain') moveType = 'Psychic';
  }
  if (mv.id === 'aurawheel' && sp.name === 'Morpeko-Hangry') {
    moveType = 'Dark';
  }
  if (mv.id === 'ragingbull') {
    if (sp.name === 'Tauros-Paldea-Combat') moveType = 'Fighting';
    else if (sp.name === 'Tauros-Paldea-Blaze') moveType = 'Fire';
    else if (sp.name === 'Tauros-Paldea-Aqua') moveType = 'Water';
  }
  if (mv.id === 'ivycudgel') {
    if (sp.name.startsWith('Ogerpon-Wellspring')) moveType = 'Water';
    else if (sp.name.startsWith('Ogerpon-Hearthflame')) moveType = 'Fire';
    else if (sp.name.startsWith('Ogerpon-Cornerstone')) moveType = 'Rock';
  }

  if (!NO_TYPE_OVERRIDE.has(mv.id)) {
    if (moveType === 'Normal' && category !== 'Status') {
      if (abilityId === 'aerilate') moveType = 'Flying';
      else if (abilityId === 'dragonize') moveType = 'Dragon';
      else if (abilityId === 'galvanize') moveType = 'Electric';
      else if (abilityId === 'pixilate') moveType = 'Fairy';
      else if (abilityId === 'refrigerate') moveType = 'Ice';
    }
    if (abilityId === 'normalize' && category !== 'Status') moveType = 'Normal';
    if (mv.flags?.sound && abilityId === 'liquidvoice') moveType = 'Water';
  }

  const modStats = getModifiedAtkSpaSpe(serverMon, activeMon, state);
  if (mv.id === 'photongeyser' && modStats.atk > modStats.spa) {
    category = 'Physical';
  }

  const typeChanged = moveType !== (mv.type || info.type);
  const categoryChanged = category !== (mv.category || info.category);

  // 2. Dynamic Base Power (BattleTooltips.getMoveBasePower + getItemBoost)
  const calcSingleBP = (target: ActiveMon | null): { text: string; modified: boolean } => {
    let bp = mv.basePower || 0;
    let range: [number, number] | null = null;
    const reasons: string[] = [];
    const addReason = (r: string) => {
      if (r && !reasons.includes(r)) reasons.push(r);
    };
    const mult = (factor: number, reason: string) => {
      bp = Math.round(bp * factor);
      addReason(reason);
    };

    if (mv.id === 'acrobatics' && !itemId) {
      mult(2, '无道具');
    }
    if (['crushgrip', 'wringout', 'hardpress'].includes(mv.id) && target) {
      const cap = mv.id === 'hardpress' ? 100 : 120;
      bp = Math.max(1, Math.floor((cap * target.hpPct) / 100));
      addReason('约');
    }
    if (mv.id === 'brine' && target && target.hpPct <= 50) {
      mult(2, '目标HP≤50%');
    }
    if (['eruption', 'waterspout', 'dragonenergy'].includes(mv.id)) {
      bp = Math.max(1, Math.floor((150 * userHp) / Math.max(1, userMaxHp)));
    }
    if (mv.id === 'facade' && userStatus && !['slp', 'frz'].includes(userStatus)) {
      mult(2, '异常状态');
    }
    if (mv.id === 'flail' || mv.id === 'reversal') {
      const ratio = (userHp * 48) / Math.max(1, userMaxHp);
      bp = ratio < 2 ? 200 : ratio < 5 ? 150 : ratio < 10 ? 100 : ratio < 17 ? 80 : ratio < 33 ? 40 : 20;
    }
    if (['hex', 'infernalparade'].includes(mv.id) && target?.status) {
      mult(2, '目标异常状态');
    }
    if (mv.id === 'lastrespects') {
      const faintedCount = state.p1.roster.filter(r => r.fainted).length;
      bp = 50 + 50 * faintedCount;
      if (faintedCount > 0) addReason(`濒死${faintedCount}只`);
    }
    if (['storedpower', 'powertrip'].includes(mv.id)) {
      let boostCount = 0;
      for (const v of Object.values(activeMon?.boosts || {})) {
        if (v > 0) boostCount += v;
      }
      bp = 20 + 20 * boostCount;
      if (boostCount > 0) addReason(`能力+${boostCount}`);
    }
    if (['venoshock', 'barbbarrage'].includes(mv.id) && target && ['psn', 'tox'].includes(target.status)) {
      mult(2, '目标中毒');
    }
    if (mv.id === 'weatherball') {
      if (abilityId === 'megasol') {
        mult(2, getZhAbility('megasol'));
      } else if (weather) {
        const blockedByUmbrella =
          itemId === 'utilityumbrella' && ['sunnyday', 'desolateland', 'raindance', 'primordialsea'].includes(weather);
        if (!blockedByUmbrella) mult(2, state.weather || '天气');
      }
    }
    if (mv.id === 'hydrosteam' && (weather === 'sunnyday' || weather === 'desolateland')) {
      mult(1.5, state.weather || '大晴天');
    }
    if (mv.id === 'psyblade' && terrain === 'electricterrain') {
      mult(1.5, '电气场地');
    }
    if (mv.id === 'terrainpulse' && userGrounded && terrain) {
      mult(2, state.terrain || '场地');
    }
    if (mv.id === 'electroball' && target) {
      const foeSp = getSpeciesInfo(target.species);
      const { min: minSpe, max: maxSpe } = calcSpeedRange(foeSp.baseStats.spe, target.level || 50, {
        boostStage: target.boosts?.spe || 0,
        hasTailwind: state.p2.sideConditions.includes('顺风'),
        isParalyzed: target.status === 'par',
      });
      const ratioToBP = (r: number) => (r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40);
      const lo = ratioToBP(modStats.spe / Math.max(1, maxSpe));
      const hi = ratioToBP(modStats.spe / Math.max(1, minSpe));
      if (lo === hi) bp = lo;
      else range = [lo, hi];
    }
    if (mv.id === 'gyroball' && target) {
      const foeSp = getSpeciesInfo(target.species);
      const { min: minSpe, max: maxSpe } = calcSpeedRange(foeSp.baseStats.spe, target.level || 50, {
        boostStage: target.boosts?.spe || 0,
        hasTailwind: state.p2.sideConditions.includes('顺风'),
        isParalyzed: target.status === 'par',
      });
      const lo = Math.min(150, Math.max(1, Math.floor((25 * minSpe) / Math.max(1, modStats.spe))));
      const hi = Math.min(150, Math.max(1, Math.floor((25 * maxSpe) / Math.max(1, modStats.spe))));
      if (lo === hi) bp = lo;
      else range = [lo, hi];
    }
    if (mv.id === 'fling' && (itemObj as any)?.fling?.basePower) {
      bp = (itemObj as any).fling.basePower;
      addReason(getZhItem(itemId));
    }
    if (['lowkick', 'grassknot', 'heavyslam', 'heatcrash'].includes(mv.id)) {
      const isGKLK = mv.id === 'lowkick' || mv.id === 'grassknot';
      if (target) {
        const foeSp = dex.species.get(target.species);
        const tw = foeSp.weightkg || 50;
        const uw = sp.weightkg || 50;
        if (isGKLK) {
          bp = tw >= 200 ? 120 : tw >= 100 ? 100 : tw >= 50 ? 80 : tw >= 25 ? 60 : tw >= 10 ? 40 : 20;
        } else {
          bp = uw >= tw * 5 ? 120 : uw >= tw * 4 ? 100 : uw >= tw * 3 ? 80 : uw >= tw * 2 ? 60 : 40;
        }
      } else {
        range = [isGKLK ? 20 : 40, 120];
      }
    }

    if (range) {
      return { text: `${range[0]}–${range[1]}`, modified: true };
    }
    if (!bp) {
      return { text: '—', modified: false };
    }

    // Ability boosts
    if (userStatus === 'brn' && category === 'Special' && abilityId === 'flareboost') {
      mult(1.5, getZhAbility('flareboost'));
    }
    if (mv.flags?.punch && abilityId === 'ironfist') mult(1.2, getZhAbility('ironfist'));
    if (mv.flags?.pulse && abilityId === 'megalauncher') mult(1.5, getZhAbility('megalauncher'));
    if (mv.flags?.bite && abilityId === 'strongjaw') mult(1.5, getZhAbility('strongjaw'));
    if (bp <= 60 && abilityId === 'technician') mult(1.5, getZhAbility('technician'));
    if (['psn', 'tox'].includes(userStatus) && category === 'Physical' && abilityId === 'toxicboost') {
      mult(2, getZhAbility('toxicboost')); // Champions Toxic Boost is 2x!
    }
    if (['Rock', 'Ground', 'Steel'].includes(moveType) && weather === 'sandstorm' && abilityId === 'sandforce') {
      mult(1.3, getZhAbility('sandforce'));
    }
    if ((mv.secondaries || mv.secondary) && abilityId === 'sheerforce') {
      mult(1.3, getZhAbility('sheerforce'));
    }
    if (mv.flags?.contact && abilityId === 'toughclaws') mult(1.3, getZhAbility('toughclaws'));
    if (mv.flags?.sound && abilityId === 'punkrock') mult(1.3, getZhAbility('punkrock'));
    if (mv.flags?.slicing && abilityId === 'sharpness') mult(1.5, getZhAbility('sharpness'));
    if (abilityId === 'supremeoverlord') {
      const fainted = Math.min(5, state.p1.roster.filter(r => r.fainted).length);
      if (fainted > 0) mult(1 + 0.1 * fainted, getZhAbility('supremeoverlord'));
    }
    if (!NO_TYPE_OVERRIDE.has(mv.id) && mv.type === 'Normal' && category !== 'Status') {
      if (['aerilate', 'dragonize', 'galvanize', 'pixilate', 'refrigerate', 'normalize'].includes(abilityId)) {
        mult(1.2, getZhAbility(abilityId));
      }
    }
    if ((mv.recoil || mv.hasCrashDamage) && abilityId === 'reckless') {
      mult(1.2, getZhAbility('reckless'));
    }

    // Terrain boosts
    if (
      ((terrain === 'electricterrain' && moveType === 'Electric') ||
        (terrain === 'grassyterrain' && moveType === 'Grass') ||
        (terrain === 'psychicterrain' && moveType === 'Psychic')) &&
      userGrounded
    ) {
      mult(1.3, state.terrain || '场地');
    } else if (terrain === 'mistyterrain' && moveType === 'Dragon') {
      const targetGrounded = target
        ? isGroundedMon(target.types, resolveAbilityId(target.ability || ''), resolveItemId(target.item || ''))
        : true;
      if (targetGrounded) mult(0.5, '薄雾场地');
    } else if (terrain === 'grassyterrain' && ['earthquake', 'bulldoze', 'magnitude'].includes(mv.id)) {
      const targetGrounded = target
        ? isGroundedMon(target.types, resolveAbilityId(target.ability || ''), resolveItemId(target.item || ''))
        : true;
      if (targetGrounded) mult(0.5, '青草场地');
    }
    if (mv.id === 'expandingforce' && terrain === 'psychicterrain' && userGrounded) {
      mult(1.5, '精神场地');
    }
    if (mv.id === 'mistyexplosion' && terrain === 'mistyterrain') {
      mult(1.5, '薄雾场地');
    }
    if (mv.id === 'risingvoltage' && terrain === 'electricterrain') {
      const targetGrounded = target
        ? isGroundedMon(target.types, resolveAbilityId(target.ability || ''), resolveItemId(target.item || ''))
        : false;
      if (targetGrounded) mult(2, '电气场地');
    }

    // Item boosts (BattleTooltips.getItemBoost)
    if (itemId) {
      if ((itemObj as any)?.onPlate === moveType) {
        mult(1.2, getZhItem(itemId));
      } else if (TYPE_BOOST_ITEMS[itemId] === moveType) {
        mult(1.2, getZhItem(itemId));
      } else if (ORB_USERS[sp.baseSpecies]?.includes(itemId) && ORB_TYPES[itemId]?.includes(moveType)) {
        mult(1.2, getZhItem(itemId));
      } else if (
        sp.baseSpecies === 'Ogerpon' &&
        ((sp.name.startsWith('Ogerpon-Wellspring') && itemId === 'wellspringmask') ||
          (sp.name.startsWith('Ogerpon-Hearthflame') && itemId === 'hearthflamemask') ||
          (sp.name.startsWith('Ogerpon-Cornerstone') && itemId === 'cornerstonemask'))
      ) {
        mult(1.2, getZhItem(itemId));
      } else if (
        (itemId === 'muscleband' && category === 'Physical') ||
        (itemId === 'wiseglasses' && category === 'Special') ||
        (itemId === 'punchingglove' && mv.flags?.punch)
      ) {
        mult(1.1, getZhItem(itemId));
      }
    }

    // Burn penalty on Physical attacks (except Facade / Guts)
    if (userStatus === 'brn' && mv.id !== 'facade' && category === 'Physical' && abilityId !== 'guts') {
      mult(0.5, '灼伤');
    }

    const modified = bp !== (mv.basePower || 0) || reasons.length > 0;
    const text = reasons.length > 0 ? `${bp}（${reasons.join('、')}）` : `${bp}`;
    return { text, modified };
  };

  const basePowerRows: MoveTooltipBasePowerRow[] = [];
  if (category !== 'Status') {
    if (foeActives.length > 1) {
      const perFoe = foeActives.map(f => ({ foe: f, res: calcSingleBP(f) }));
      const allSame = perFoe.every(x => x.res.text === perFoe[0].res.text);
      if (!allSame) {
        for (const { foe, res } of perFoe) {
          basePowerRows.push({
            label: `威力（对 ${foe.zhName}）`,
            text: res.text,
            modified: res.modified,
          });
        }
      } else {
        basePowerRows.push({
          label: '威力',
          text: perFoe[0].res.text,
          modified: perFoe[0].res.modified,
        });
      }
    } else {
      const res = calcSingleBP(foeActives[0] || null);
      basePowerRows.push({
        label: '威力',
        text: res.text,
        modified: res.modified,
      });
    }
  }

  // 3. Dynamic Accuracy (BattleTooltips.getMoveAccuracy)
  let accuracyText = '—';
  let accuracyModified = false;
  if (mv.accuracy === true || mv.accuracy === undefined) {
    accuracyText = '—（必定命中）';
  } else if (mv.id === 'toxic' && userTypes.includes('Poison')) {
    accuracyText = '—（毒属性必中）';
    accuracyModified = true;
  } else if (mv.id === 'blizzard' && (weather === 'snowscape' || weather === 'hail')) {
    accuracyText = `—（${state.weather}必中）`;
    accuracyModified = true;
  } else if (
    ['hurricane', 'thunder', 'bleakwindstorm', 'wildboltstorm', 'sandsearstorm'].includes(mv.id) &&
    (weather === 'raindance' || weather === 'primordialsea')
  ) {
    accuracyText = `—（${state.weather}必中）`;
    accuracyModified = true;
  } else if (abilityId === 'noguard') {
    accuracyText = `—（${getZhAbility('noguard')}）`;
    accuracyModified = true;
  } else if (mv.ohko) {
    let acc = mv.id === 'sheercold' && !userTypes.includes('Ice') ? 20 : Number(mv.accuracy) || 30;
    const notes: string[] = [];
    if (mv.id === 'sheercold' && !userTypes.includes('Ice')) notes.push('非冰属性');
    const singleFoe = foeActives[0];
    const userLv = activeMon?.level || 50;
    if (singleFoe) {
      if (userLv < singleFoe.level) {
        accuracyText = '0%（目标等级更高，必定失败）';
        accuracyModified = true;
      } else {
        if (userLv > singleFoe.level) {
          acc += userLv - singleFoe.level;
          notes.push(`等级差+${userLv - singleFoe.level}%`);
        }
        accuracyText = notes.length ? `${acc}%（${notes.join('、')}）` : `${acc}%`;
        accuracyModified = notes.length > 0;
      }
    } else {
      accuracyText = `${acc}%（目标等级更高时失败）`;
    }
  } else {
    let baseAcc = Number(mv.accuracy) || 100;
    const accReasons: string[] = [];
    const mods: number[] = [];

    if ((mv.id === 'hurricane' || mv.id === 'thunder') && (weather === 'sunnyday' || weather === 'desolateland')) {
      baseAcc = 50;
      accReasons.push(state.weather || '大晴天');
    } else if ((mv.id === 'hurricane' || mv.id === 'thunder') && abilityId === 'megasol') {
      baseAcc = 50;
      accReasons.push(getZhAbility('megasol'));
    }

    if (abilityId === 'hustle' && category === 'Physical') {
      mods.push(3277);
      accReasons.push(getZhAbility('hustle'));
    } else if (abilityId === 'compoundeyes') {
      mods.push(5325);
      accReasons.push(getZhAbility('compoundeyes'));
    }
    if (itemId === 'widelens') {
      mods.push(4505);
      accReasons.push(getZhItem('widelens'));
    }

    let chain = 4096;
    for (const m of mods) {
      chain = (chain * m + 2048) >> 12;
    }
    let finalAcc = (baseAcc * chain) / 4096;
    finalAcc = finalAcc % 1 > 0.5 ? Math.ceil(finalAcc) : Math.floor(finalAcc);

    const accStage = activeMon?.boosts?.accuracy || 0;
    if (accStage > 0) {
      finalAcc = Math.floor((finalAcc * (accStage + 3)) / 3);
      accReasons.push(`命中+${accStage}`);
    } else if (accStage < 0) {
      finalAcc = Math.floor((finalAcc * 3) / (3 - accStage));
      accReasons.push(`命中${accStage}`);
    }

    finalAcc = Math.min(100, Math.max(1, finalAcc));
    accuracyModified = finalAcc !== Number(mv.accuracy) || accReasons.length > 0;
    accuracyText = accReasons.length ? `${finalAcc}%（${accReasons.join('、')}）` : `${finalAcc}%`;
  }

  // 4. Nature Power special case
  let naturePowerCall: MoveTooltipData['naturePowerCall'];
  if (mv.id === 'naturepower') {
    const calledId =
      terrain === 'electricterrain'
        ? 'thunderbolt'
        : terrain === 'grassyterrain'
          ? 'energyball'
          : terrain === 'mistyterrain'
            ? 'moonblast'
            : terrain === 'psychicterrain'
              ? 'psychic'
              : 'triattack';
    const calledMv = dex.moves.get(calledId);
    naturePowerCall = {
      type: calledMv.type,
      zhType: getZhType(calledMv.type),
      zhName: getZhMove(calledId),
    };
  }

  // 5. Priority Note (BattleTooltips.showMoveTooltip lines 784-792)
  const effectivePriority =
    (mv.id === 'grassyglide' && terrain === 'grassyterrain' && userGrounded ? 1 : mv.priority || 0) +
    (category === 'Status' && abilityId === 'prankster' ? 1 : 0);
  let priorityNote: string | undefined;
  if (effectivePriority > 1) {
    priorityNote = `几乎总是先制（优先度 +${effectivePriority}）`;
  } else if (effectivePriority === 1) {
    priorityNote = `通常先制（优先度 +1）`;
  } else if (effectivePriority <= -1) {
    priorityNote = `通常后制（优先度 -${Math.abs(effectivePriority)}）`;
  }

  // 6. Move Tags (BattleTooltips.showMoveTooltip lines 801-843)
  const tags: MoveTooltipTag[] = [];
  const flags = mv.flags || {};
  if (flags.defrost) {
    tags.push({ checked: true, label: '解除冰冻', hint: '使用时可解除自身冰冻状态' });
  }
  if (mv.exists && !flags.protect && !['self', 'allySide', 'allyTeam', 'allies'].includes(mv.target)) {
    tags.push({ checked: false, label: '无视守住', hint: '可突破守住、看穿等防护招式' });
  }
  if (flags.bypasssub) {
    tags.push({ checked: false, label: '穿透替身', hint: '无视目标的替身直接生效' });
  }
  if (mv.exists && !flags.reflectable && !['self', 'allySide', 'allyTeam', 'allies'].includes(mv.target) && category === 'Status') {
    tags.push({ checked: false, label: '不可反射', hint: '不受魔法镜或魔法反射影响' });
  }
  if (flags.contact) {
    tags.push({ checked: true, label: '接触类', hint: '会触发凸凸头盔、粗糙皮肤、静电等效果' });
  }
  if (flags.sound) {
    tags.push({ checked: true, label: '声音类', hint: '穿透替身；对隔音特性无效' });
  }
  if (flags.powder) {
    tags.push({ checked: true, label: '粉末类', hint: '对草属性、防尘特性与防尘护目镜无效' });
  }
  if (flags.punch && abilityId === 'ironfist') {
    tags.push({ checked: true, label: '拳类', hint: '受铁拳特性 ×1.2 威力加成' });
  }
  if (flags.pulse && abilityId === 'megalauncher') {
    tags.push({ checked: true, label: '波动类', hint: '受超级发射器 ×1.5 威力加成' });
  }
  if (flags.bite && abilityId === 'strongjaw') {
    tags.push({ checked: true, label: '啃咬类', hint: '受强壮之颚 ×1.5 威力加成' });
  }
  if ((mv.recoil || mv.hasCrashDamage) && abilityId === 'reckless') {
    tags.push({ checked: true, label: '反作用力', hint: '受舍身特性 ×1.2 威力加成' });
  }
  if (flags.bullet) {
    tags.push({ checked: true, label: '球和弹类', hint: '对防弹特性无效' });
  }
  if (flags.slicing) {
    tags.push({ checked: true, label: '切割类', hint: '受锋锐特性 ×1.5 威力加成' });
  }
  if (flags.wind) {
    tags.push({ checked: true, label: '风类', hint: '会触发风力发电或乘风特性' });
  }

  // 7. Effectiveness vs each active foe (BattleTooltips.showMoveTooltip lines 870-894)
  const effectivenessRows: MoveTooltipEffectivenessRow[] = [];
  for (const foe of foeActives) {
    const eff = calcMoveEffectiveness(mv, moveType, category, abilityId, foe, state);
    if (eff === null || eff === 1) continue;
    if (eff === 0) {
      effectivenessRows.push({
        foeName: foe.zhName,
        multiplier: 0,
        icon: '×',
        label: '没有效果',
        tier: 'immune',
      });
    } else if (eff < 0.5) {
      effectivenessRows.push({
        foeName: foe.zhName,
        multiplier: eff,
        icon: '▼',
        label: '效果极差',
        ratioText: eff === 0.25 ? '¼×' : `${eff}×`,
        tier: 'res2',
      });
    } else if (eff < 1) {
      effectivenessRows.push({
        foeName: foe.zhName,
        multiplier: eff,
        icon: '△',
        label: '效果不好',
        ratioText: eff === 0.5 ? '½×' : `${eff}×`,
        tier: 'res1',
      });
    } else if (eff > 2) {
      effectivenessRows.push({
        foeName: foe.zhName,
        multiplier: eff,
        icon: '★',
        label: '效果极佳',
        ratioText: `${eff}×`,
        tier: 'super2',
      });
    } else if (eff > 1) {
      effectivenessRows.push({
        foeName: foe.zhName,
        multiplier: eff,
        icon: '◉',
        label: '效果绝佳',
        ratioText: `${eff}×`,
        tier: 'super1',
      });
    }
  }

  const ppText =
    moveEntry?.pp !== undefined && moveEntry?.maxpp !== undefined
      ? `${moveEntry.pp}/${moveEntry.maxpp}`
      : undefined;

  const isLockedMove = Boolean(moveEntry && typeof moveEntry.target !== 'string' && moveEntry.pp === undefined);

  return {
    id: info.id,
    zhName: info.zhName,
    moveType,
    zhType: getZhType(moveType),
    category,
    zhCategory: category === 'Physical' ? '物理' : category === 'Special' ? '特殊' : '变化',
    typeChanged,
    categoryChanged,
    ppText,
    disabled: Boolean(moveEntry?.disabled),
    basePowerRows,
    accuracyText,
    accuracyModified,
    naturePowerCall,
    priorityNote,
    description: info.shortDesc || '无额外效果。',
    mechanicsSummary: buildMechanicsSummary(mv),
    targetText: isLockedMove
      ? '目标：已锁定（本回合自动执行）'
      : getDisplayedTargetZh(moveEntry?.target || mv.target || 'normal', state.isDoubles),
    tags,
    effectivenessRows,
  };
}
