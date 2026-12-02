import { TeamValidator } from '../vendor/ps/sim/team-validator';
import {
  ChampionsFormatId,
  Teams,
  getChampionsDex,
  getChampionsMaxPP,
  getChampionsStat,
  getMoveInfo,
  getSpeciesInfo,
  getZhAbility,
  getZhItem,
  getZhSpecies,
  toID,
} from './psBridge';

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';

export interface NatureInfo {
  id: string;
  name: string; // English Showdown name
  zhName: string;
  plus?: Exclude<StatKey, 'hp'>;
  minus?: Exclude<StatKey, 'hp'>;
}

export const NATURES: NatureInfo[] = [
  { id: 'adamant', name: 'Adamant', zhName: '固执', plus: 'atk', minus: 'spa' },
  { id: 'modest', name: 'Modest', zhName: '内敛', plus: 'spa', minus: 'atk' },
  { id: 'jolly', name: 'Jolly', zhName: '爽朗', plus: 'spe', minus: 'spa' },
  { id: 'timid', name: 'Timid', zhName: '胆小', plus: 'spe', minus: 'atk' },
  { id: 'bold', name: 'Bold', zhName: '大胆', plus: 'def', minus: 'atk' },
  { id: 'impish', name: 'Impish', zhName: '淘气', plus: 'def', minus: 'spa' },
  { id: 'calm', name: 'Calm', zhName: '温和', plus: 'spd', minus: 'atk' },
  { id: 'careful', name: 'Careful', zhName: '慎重', plus: 'spd', minus: 'spa' },
  { id: 'brave', name: 'Brave', zhName: '勇敢', plus: 'atk', minus: 'spe' },
  { id: 'quiet', name: 'Quiet', zhName: '冷静', plus: 'spa', minus: 'spe' },
  { id: 'relaxed', name: 'Relaxed', zhName: '悠闲', plus: 'def', minus: 'spe' },
  { id: 'sassy', name: 'Sassy', zhName: '自大', plus: 'spd', minus: 'spe' },
  { id: 'hasty', name: 'Hasty', zhName: '急躁', plus: 'spe', minus: 'def' },
  { id: 'naive', name: 'Naive', zhName: '天真', plus: 'spe', minus: 'spd' },
  { id: 'lonely', name: 'Lonely', zhName: '怕寂寞', plus: 'atk', minus: 'def' },
  { id: 'naughty', name: 'Naughty', zhName: '顽皮', plus: 'atk', minus: 'spd' },
  { id: 'mild', name: 'Mild', zhName: '慢吞吞', plus: 'spa', minus: 'def' },
  { id: 'rash', name: 'Rash', zhName: '马虎', plus: 'spa', minus: 'spd' },
  { id: 'lax', name: 'Lax', zhName: '乐天', plus: 'def', minus: 'spd' },
  { id: 'gentle', name: 'Gentle', zhName: '温顺', plus: 'spd', minus: 'def' },
  { id: 'serious', name: 'Serious', zhName: '认真' },
  { id: 'hardy', name: 'Hardy', zhName: '勤奋' },
  { id: 'docile', name: 'Docile', zhName: '坦率' },
  { id: 'bashful', name: 'Bashful', zhName: '害羞' },
  { id: 'quirky', name: 'Quirky', zhName: '浮躁' },
];

export interface BuilderMon {
  id: string;
  species: string; // English Showdown species name
  item: string; // English Showdown item name
  ability: string; // English Showdown ability name
  nature: string; // English Showdown nature name
  level: number;
  moves: [string, string, string, string]; // English Showdown move names
  evs: Record<StatKey, number>; // Champions Stat Points: 0..32 each, sum <= 66
}

export interface SavedCustomTeam {
  id: string;
  name: string;
  formatId: ChampionsFormatId;
  mons: BuilderMon[];
  updatedAt: number;
}

export interface SpeciesCatalogEntry {
  id: string;
  name: string;
  zhName: string;
  types: string[];
  baseStats: Record<StatKey, number>;
  bst: number;
  abilities: string[];
  megaStones: string[];
}

export interface ItemCatalogEntry {
  id: string;
  name: string;
  zhName: string;
  megaUsers?: string[];
}

export interface MoveCatalogEntry {
  id: string;
  name: string;
  zhName: string;
  type: string;
  zhType: string;
  category: 'Physical' | 'Special' | 'Status';
  zhCategory: string;
  basePower: number;
  accuracy: number | true;
  maxpp: number;
}

let cachedSpeciesCatalog: SpeciesCatalogEntry[] | null = null;
let cachedItemCatalog: ItemCatalogEntry[] | null = null;
const learnsetCache = new Map<string, MoveCatalogEntry[]>();

export function getChampionsItemCatalog(): ItemCatalogEntry[] {
  if (cachedItemCatalog) return cachedItemCatalog;
  const dex = getChampionsDex();
  cachedItemCatalog = dex.items
    .all()
    .filter(it => it.exists && !it.isNonstandard)
    .map(it => {
      const ms = (it as any).megaStone;
      const megaUsers =
        ms && typeof ms === 'object' ? Object.keys(ms) : Array.isArray((it as any).itemUser) && ms ? (it as any).itemUser : undefined;
      return {
        id: it.id,
        name: it.name,
        zhName: getZhItem(it.name),
        megaUsers,
      };
    })
    .sort((a, b) => a.zhName.localeCompare(b.zhName, 'zh-CN'));
  return cachedItemCatalog;
}

export function getChampionsSpeciesCatalog(): SpeciesCatalogEntry[] {
  if (cachedSpeciesCatalog) return cachedSpeciesCatalog;
  const dex = getChampionsDex();
  const items = getChampionsItemCatalog();
  const megaStoneBySpecies = new Map<string, string[]>();
  for (const it of items) {
    if (it.megaUsers?.length) {
      for (const user of it.megaUsers) {
        const k = toID(user);
        const list = megaStoneBySpecies.get(k) || [];
        list.push(it.name);
        megaStoneBySpecies.set(k, list);
      }
    }
  }

  const tv = new TeamValidator('gen9championsvgc2026regmd');
  const list: SpeciesCatalogEntry[] = [];
  for (const s of dex.species.all()) {
    if (!s.exists || s.isNonstandard || s.battleOnly) continue;
    // Quick check that species itself is legal in Champions
    const probs = tv.validateSet(
      {
        name: s.name,
        species: s.name,
        item: '',
        ability: s.abilities[0] || '',
        moves: ['protect'],
        nature: 'Serious',
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        level: 50,
      } as any,
      {}
    );
    const banned = probs?.some(e =>
      /is not available|is banned|does not exist|not obtainable|cannot be used|illegal/i.test(e) &&
      !e.toLowerCase().includes('protect')
    );
    if (banned) continue;

    const bs = s.baseStats;
    const bst = bs.hp + bs.atk + bs.def + bs.spa + bs.spd + bs.spe;
    const abilities = Array.from(
      new Set(Object.values(s.abilities || {}).filter((v): v is string => typeof v === 'string' && v.length > 0))
    );
    list.push({
      id: s.id,
      name: s.name,
      zhName: getZhSpecies(s.name),
      types: s.types?.length ? [...s.types] : ['Normal'],
      baseStats: { hp: bs.hp, atk: bs.atk, def: bs.def, spa: bs.spa, spd: bs.spd, spe: bs.spe },
      bst,
      abilities,
      megaStones: megaStoneBySpecies.get(toID(s.name)) || megaStoneBySpecies.get(toID(s.baseSpecies)) || [],
    });
  }

  // Sort by BST descending so strong meta mons surface first, while search finds all 319 instantly
  list.sort((a, b) => b.bst - a.bst || a.zhName.localeCompare(b.zhName, 'zh-CN'));
  cachedSpeciesCatalog = list;
  return list;
}

/**
 * Return all legal Champions learnset moves for a given species (including prevo learnsets).
 */
export function getLegalChampionsMoves(speciesName: string): MoveCatalogEntry[] {
  const dex = getChampionsDex();
  const sp = dex.species.get(speciesName);
  if (!sp || !sp.exists) return [];
  if (learnsetCache.has(sp.id)) return learnsetCache.get(sp.id)!;

  const moveIds = new Set<string>();
  let cur: any = sp;
  const visited = new Set<string>();
  while (cur && cur.exists && !visited.has(cur.id)) {
    visited.add(cur.id);
    const lsData = dex.species.getLearnsetData(cur.id);
    if (lsData?.learnset) {
      for (const mid of Object.keys(lsData.learnset)) {
        moveIds.add(mid);
      }
    }
    if (cur.changesFrom && !visited.has(toID(cur.changesFrom))) {
      cur = dex.species.get(cur.changesFrom);
    } else if (cur.prevo) {
      cur = dex.species.get(cur.prevo);
    } else if (cur.baseSpecies && cur.baseSpecies !== cur.name && !visited.has(toID(cur.baseSpecies))) {
      cur = dex.species.get(cur.baseSpecies);
    } else {
      break;
    }
  }

  const moves: MoveCatalogEntry[] = [];
  for (const mid of moveIds) {
    const mv = dex.moves.get(mid);
    if (!mv || !mv.exists || mv.isNonstandard || mv.isZ || mv.isMax) continue;
    const info = getMoveInfo(mv.id);
    moves.push({
      id: mv.id,
      name: mv.name,
      zhName: info.zhName,
      type: info.type,
      zhType: info.zhType,
      category: info.category as 'Physical' | 'Special' | 'Status',
      zhCategory: info.zhCategory,
      basePower: info.basePower,
      accuracy: info.accuracy,
      maxpp: getChampionsMaxPP(mv.id),
    });
  }

  moves.sort((a, b) => b.basePower - a.basePower || a.zhName.localeCompare(b.zhName, 'zh-CN'));
  learnsetCache.set(sp.id, moves);
  return moves;
}

export function calcBuilderFinalStat(
  stat: StatKey,
  baseStat: number,
  sp: number,
  natureName: string,
  level = 50
): number {
  const clamped = Math.max(0, Math.min(32, Math.round(sp || 0)));
  const raw = getChampionsStat(stat, baseStat, clamped, level);
  if (stat === 'hp') return raw;
  const nat = NATURES.find(n => n.name.toLowerCase() === (natureName || '').toLowerCase());
  if (nat?.plus === stat) return Math.floor(raw * 1.1);
  if (nat?.minus === stat) return Math.floor(raw * 0.9);
  return raw;
}

export function createDefaultBuilderMon(speciesName = 'Pelipper'): BuilderMon {
  const info = getSpeciesInfo(speciesName);
  const abilities = Object.values(info.abilities || {}).filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  );
  const legalMoves = getLegalChampionsMoves(info.name);
  const defaultMoves: [string, string, string, string] = [
    legalMoves[0]?.name || 'Protect',
    legalMoves[1]?.name || '',
    legalMoves[2]?.name || '',
    legalMoves[3]?.name || '',
  ];
  return {
    id: `mon-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    species: info.name,
    item: '',
    ability: abilities[0] || '',
    nature: 'Serious',
    level: 50,
    moves: defaultMoves,
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  };
}

export function builderMonsToSets(mons: BuilderMon[]) {
  return mons.map(m => ({
    name: m.species,
    species: m.species,
    item: m.item || '',
    ability: m.ability || '',
    moves: m.moves.filter(Boolean),
    nature: m.nature || 'Serious',
    evs: {
      hp: Math.max(0, Math.min(32, Math.round(m.evs.hp || 0))),
      atk: Math.max(0, Math.min(32, Math.round(m.evs.atk || 0))),
      def: Math.max(0, Math.min(32, Math.round(m.evs.def || 0))),
      spa: Math.max(0, Math.min(32, Math.round(m.evs.spa || 0))),
      spd: Math.max(0, Math.min(32, Math.round(m.evs.spd || 0))),
      spe: Math.max(0, Math.min(32, Math.round(m.evs.spe || 0))),
    },
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    level: 50,
  }));
}

export function exportBuilderTeamToPaste(mons: BuilderMon[]): string {
  try {
    return Teams.export(builderMonsToSets(mons) as any).trim();
  } catch {
    return '';
  }
}

export function importPasteToBuilderMons(paste: string): { mons: BuilderMon[]; error?: string } {
  try {
    const imported = Teams.import(paste);
    if (!imported || imported.length === 0) {
      return { mons: [], error: '无法解析 Showdown 队伍文本，请检查格式。' };
    }
    const mons: BuilderMon[] = imported.slice(0, 6).map((set, idx) => {
      const info = getSpeciesInfo(set.species || set.name || 'Pelipper');
      const abilities = Object.values(info.abilities || {}).filter(
        (v): v is string => typeof v === 'string' && v.length > 0
      );
      // If user imported classic EVs (e.g. 252), gracefully convert >32 EVs to Champions SP (0..32)
      const toSP = (val?: number) => {
        const n = Number(val) || 0;
        if (n <= 0) return 0;
        if (n <= 32) return Math.round(n);
        return Math.min(32, Math.max(1, Math.round((n + 4) / 8)));
      };
      const mv = Array.isArray(set.moves) ? set.moves : [];
      return {
        id: `mon-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        species: info.name,
        item: set.item || '',
        ability: set.ability || abilities[0] || '',
        nature: set.nature || 'Serious',
        level: 50,
        moves: [mv[0] || '', mv[1] || '', mv[2] || '', mv[3] || ''],
        evs: {
          hp: toSP(set.evs?.hp),
          atk: toSP(set.evs?.atk),
          def: toSP(set.evs?.def),
          spa: toSP(set.evs?.spa),
          spd: toSP(set.evs?.spd),
          spe: toSP(set.evs?.spe),
        },
      };
    });
    return { mons };
  } catch (e: any) {
    return { mons: [], error: e?.message || '队伍导入失败' };
  }
}

export function validateChampionsBuilderTeam(
  mons: BuilderMon[],
  formatId: ChampionsFormatId = 'gen9championsvgc2026regmd'
): { ok: boolean; errors: string[] } {
  if (mons.length === 0) {
    return { ok: false, errors: ['队伍为空，请至少添加 1 只宝可梦。'] };
  }
  const targetFormat =
    formatId === 'gen9championsbssregmd' ? 'gen9championsbssregmd' : 'gen9championsvgc2026regmd';
  const tv = new TeamValidator(targetFormat);
  const probs = tv.validateTeam(builderMonsToSets(mons) as any);
  if (!probs || probs.length === 0) {
    return { ok: true, errors: [] };
  }
  return { ok: false, errors: probs };
}

export function getZhAbilitySafe(ab: string): string {
  return ab ? getZhAbility(ab) : '未选择';
}

export function getZhItemSafe(it: string): string {
  return it ? getZhItem(it) : '无道具';
}
