import React from 'react';
import { ActiveMon, BattleViewState, RosterMon, SideId, parseCondition } from '../engine/battleState';
import {
  STATUS_ZH,
  TYPE_COLORS,
  TYPE_ZH,
  calcSpeedRange,
  getChampionsMaxPP,
  getMoveInfo,
  getSpeciesInfo,
  getStatStageMultiplier,
  getZhAbility,
  getZhItem,
  toID,
} from '../engine/psBridge';

export interface TooltipTarget {
  side: SideId;
  species: string;
  activeMon?: ActiveMon | null;
  rosterMon?: RosterMon | null;
  serverMon?: any | null;
  anchorX: number;
  anchorY: number;
}

interface PokemonTooltipProps {
  target: TooltipTarget | null;
  state: BattleViewState;
  onClose?: () => void;
}

const STAT_KEYS: Array<{ key: 'atk' | 'def' | 'spa' | 'spd' | 'spe'; label: string }> = [
  { key: 'atk', label: '物攻' },
  { key: 'def', label: '物防' },
  { key: 'spa', label: '特攻' },
  { key: 'spd', label: '特防' },
  { key: 'spe', label: '速度' },
];

function computeModifiedServerStats(
  serverMon: any,
  activeMon: ActiveMon | null | undefined,
  state: BattleViewState,
  side: SideId
): Record<'atk' | 'def' | 'spa' | 'spd' | 'spe', number> {
  const base: Record<'atk' | 'def' | 'spa' | 'spd' | 'spe', number> = {
    atk: Number(serverMon?.stats?.atk) || 0,
    def: Number(serverMon?.stats?.def) || 0,
    spa: Number(serverMon?.stats?.spa) || 0,
    spd: Number(serverMon?.stats?.spd) || 0,
    spe: Number(serverMon?.stats?.spe) || 0,
  };
  const out = { ...base };
  const boosts = activeMon?.boosts || {};
  for (const { key } of STAT_KEYS) {
    if (boosts[key]) {
      out[key] = Math.floor(out[key] * getStatStageMultiplier(boosts[key]));
    }
  }

  const sideState = side === 'p1' ? state.p1 : state.p2;
  const itemId = toID(serverMon?.item || '');
  const abId = toID(serverMon?.ability || serverMon?.baseAbility || '');
  const status = activeMon?.status || parseCondition(serverMon?.condition || '').status;

  if (itemId === 'choiceband') out.atk = Math.floor(out.atk * 1.5);
  if (itemId === 'choicespecs') out.spa = Math.floor(out.spa * 1.5);
  if (itemId === 'assaultvest') out.spd = Math.floor(out.spd * 1.5);
  if (itemId === 'choicescarf') out.spe = Math.floor(out.spe * 1.5);
  if (abId === 'hugepower' || abId === 'purepower') out.atk *= 2;
  if (abId === 'furcoat') out.def *= 2;
  if (abId === 'guts' && status) out.atk = Math.floor(out.atk * 1.5);
  if (abId === 'marvelscale' && status) out.def = Math.floor(out.def * 1.5);

  // Weather & Terrain speed/defense modifiers (matching battle-tooltips.ts)
  const isRain = state.weather === '下雨' || state.weather === '始源之海';
  const isSun = state.weather === '大晴天' || state.weather === '终结之地';
  const isSand = state.weather === '沙暴';
  const isSnow = state.weather === '下雪' || state.weather === '冰雹';
  const types = activeMon?.types || getSpeciesInfo(serverMon?.details || '').types;

  if (isSand && types.includes('Rock')) out.spd = Math.floor(out.spd * 1.5);
  if (isSnow && types.includes('Ice')) out.def = Math.floor(out.def * 1.5);
  if (isRain && abId === 'swiftswim' && itemId !== 'utilityumbrella') out.spe = Math.floor(out.spe * 2);
  if (isSun && abId === 'chlorophyll' && itemId !== 'utilityumbrella') out.spe = Math.floor(out.spe * 2);
  if (isSand && abId === 'sandrush') out.spe = Math.floor(out.spe * 2);
  if (isSnow && abId === 'slushrush') out.spe = Math.floor(out.spe * 2);
  if (state.terrain === '电气场地' && abId === 'surgesurfer') out.spe = Math.floor(out.spe * 2);
  if (sideState.sideConditions.includes('顺风')) out.spe = Math.floor(out.spe * 2);
  if (status === 'par') out.spe = Math.floor(out.spe * 0.5);

  return out;
}

export const PokemonTooltip: React.FC<PokemonTooltipProps> = ({ target, state, onClose }) => {
  if (!target) return null;

  const sideState = target.side === 'p1' ? state.p1 : state.p2;
  const activeMon = target.activeMon || null;
  const rosterMon =
    target.rosterMon ||
    sideState.roster.find(r => toID(r.species) === toID(target.species)) ||
    null;

  // Match exact private serverPokemon ONLY for P1 (human's own team from p1Request) — never leak P2 private data!
  const serverMon =
    target.serverMon ||
    (target.side === 'p1' && state.p1Request?.side?.pokemon
      ? state.p1Request.side.pokemon.find(
          (p: any) => toID((p.details || '').split(',')[0]) === toID(target.species)
        )
      : null);

  const spInfo = getSpeciesInfo(activeMon?.species || target.species);
  const level = activeMon?.level || rosterMon?.level || 50;
  const gender = activeMon?.gender || '';
  const types = activeMon?.types?.length ? activeMon.types : spInfo.types;
  const status = activeMon?.status || rosterMon?.status || '';
  const statusInfo = status ? STATUS_ZH[status] : null;
  const fainted = activeMon?.fainted ?? rosterMon?.fainted ?? false;

  // HP display
  let hpText = '';
  if (fainted) {
    hpText = '0%（濒死）';
  } else if (serverMon?.condition) {
    const cond = parseCondition(serverMon.condition);
    hpText = `${cond.hpPct}% (${cond.hp}/${cond.maxHp})`;
  } else if (activeMon) {
    hpText = `${activeMon.hpPct}%`;
  } else if (rosterMon) {
    hpText = `${rosterMon.hpPct}%`;
  }

  // Ability display (known vs possible abilities)
  const confirmedAbility = serverMon
    ? getZhAbility(serverMon.ability || serverMon.baseAbility || '')
    : activeMon?.ability || rosterMon?.ability || '';
  const possibleAbilities = Object.values(spInfo.abilities || {})
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .map(ab => getZhAbility(ab));
  const uniquePossibleAbilities = Array.from(new Set(possibleAbilities));

  // Item display
  let itemText = '';
  if (serverMon) {
    if (serverMon.item) itemText = getZhItem(serverMon.item);
    else if (activeMon?.itemRemoved || rosterMon?.itemRemoved) {
      itemText = `无（原为 ${activeMon?.item || rosterMon?.item || '已消耗'}）`;
    } else {
      itemText = '无';
    }
  } else {
    const revItem = activeMon?.item || rosterMon?.item;
    const removed = activeMon?.itemRemoved || rosterMon?.itemRemoved;
    if (revItem && removed) itemText = `无（原为 ${revItem}）`;
    else if (revItem) itemText = revItem;
  }

  // Speed & Stats
  const hasTailwind = sideState.sideConditions.includes('顺风');
  const isParalyzed = status === 'par';
  const speBoost = activeMon?.boosts?.spe || 0;
  let extraSpeMult = 1;
  const itemIdCheck = toID(activeMon?.item || rosterMon?.item || '');
  const abIdCheck = toID(activeMon?.ability || rosterMon?.ability || '');
  if (itemIdCheck === 'choicescarf') extraSpeMult *= 1.5;
  if ((state.weather === '下雨' || state.weather === '始源之海') && abIdCheck === 'swiftswim') extraSpeMult *= 2;
  if ((state.weather === '大晴天' || state.weather === '终结之地') && abIdCheck === 'chlorophyll') extraSpeMult *= 2;
  if (state.weather === '沙暴' && abIdCheck === 'sandrush') extraSpeMult *= 2;
  if ((state.weather === '下雪' || state.weather === '冰雹') && abIdCheck === 'slushrush') extraSpeMult *= 2;

  const speedRange = calcSpeedRange(spInfo.baseStats.spe, level, {
    boostStage: speBoost,
    hasTailwind,
    isParalyzed,
    speedMult: extraSpeMult,
  });
  const speedModified = speedRange.min !== speedRange.rawMin || speedRange.max !== speedRange.rawMax;

  const serverStats = serverMon?.stats
    ? {
        atk: Number(serverMon.stats.atk) || 0,
        def: Number(serverMon.stats.def) || 0,
        spa: Number(serverMon.stats.spa) || 0,
        spd: Number(serverMon.stats.spd) || 0,
        spe: Number(serverMon.stats.spe) || 0,
      }
    : null;
  const modifiedServerStats = serverStats
    ? computeModifiedServerStats(serverMon, activeMon, state, target.side)
    : null;
  const hasAnyStatMod =
    serverStats &&
    modifiedServerStats &&
    STAT_KEYS.some(({ key }) => modifiedServerStats[key] !== serverStats[key]);

  // Moves + Remaining PP (Champions PP rules)
  const revealedMap = rosterMon?.revealedMoves || {};
  const moveRows: { id: string; zhName: string; type: string; ppText: string }[] = [];

  if (serverMon && Array.isArray(serverMon.moves)) {
    for (const rawMv of serverMon.moves) {
      const id = toID(rawMv);
      const info = getMoveInfo(id);
      const maxpp = getChampionsMaxPP(id);
      const used = revealedMap[id] || 0;
      moveRows.push({
        id,
        zhName: info.zhName,
        type: info.type,
        ppText: `${Math.max(0, maxpp - used)}/${maxpp}`,
      });
    }
  } else {
    const knownIds = new Set<string>([...(rosterMon?.moves || []), ...Object.keys(revealedMap)]);
    for (const id of knownIds) {
      const info = getMoveInfo(id);
      const maxpp = getChampionsMaxPP(id);
      const used = revealedMap[id] || 0;
      moveRows.push({
        id,
        zhName: info.zhName,
        type: info.type,
        ppText: used > 0 ? `${Math.max(0, maxpp - used)}/${maxpp}` : `${maxpp}/${maxpp}`,
      });
    }
  }

  // Clamp tooltip position inside viewport so it never clips off-screen
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const tipW = 296;
  const left = Math.max(8, Math.min(vw - tipW - 8, target.anchorX - tipW / 2));
  const placeBelow = target.anchorY < 260;
  const top = placeBelow
    ? Math.min(vh - 20, target.anchorY + 14)
    : Math.max(8, target.anchorY - 12);

  return (
    <>
      <div className="ps-tooltip-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        className={`ps-tooltip-card ${placeBelow ? 'below' : 'above'}`}
        style={{ left: `${left}px`, top: `${top}px` }}
        role="tooltip"
        onClick={e => e.stopPropagation()}
      >
        <div className="ps-tt-head">
          <div className="ps-tt-title">
            <strong>{spInfo.zhName}</strong>
            <span className="ps-tt-lv">
              L{level}
              {gender ? ` ${gender === 'M' ? '♂' : '♀'}` : ''}
            </span>
          </div>
          <div className="ps-tt-head-right">
            <div className="ps-tt-types">
              {types.map(t => (
                <span key={t} className="ps-type-chip" style={{ backgroundColor: TYPE_COLORS[t] || '#777' }}>
                  {TYPE_ZH[t] || t}
                </span>
              ))}
            </div>
            {onClose && (
              <button
                type="button"
                className="ps-tt-close"
                onClick={onClose}
                aria-label="关闭信息面板"
              >
                ✕
              </button>
            )}
          </div>
        </div>

      {hpText && (
        <div className="ps-tt-row">
          <span className="ps-tt-lbl">HP：</span>
          <span className="ps-tt-val">{hpText}</span>
          {statusInfo && (
            <span className="ps-status-chip" style={{ backgroundColor: statusInfo.color }}>
              {statusInfo.label}
            </span>
          )}
        </div>
      )}

      <div className="ps-tt-row">
        <span className="ps-tt-lbl">{confirmedAbility ? '特性：' : '可能特性：'}</span>
        <span className="ps-tt-val">
          {confirmedAbility || (uniquePossibleAbilities.length ? uniquePossibleAbilities.join(' / ') : '未知')}
        </span>
      </div>

      {itemText && (
        <div className="ps-tt-row">
          <span className="ps-tt-lbl">道具：</span>
          <span className="ps-tt-val">{itemText}</span>
        </div>
      )}

      {/* Exact Stats (Ally) OR Champions Speed Range + Base Stats (Opponent) */}
      {serverStats && modifiedServerStats ? (
        <div className="ps-tt-section">
          <div className="ps-tt-stats-line">
            {STAT_KEYS.map(({ key, label }, i) => (
              <span key={key}>
                {i > 0 && ' / '}
                <small>{label} </small>
                {serverStats[key]}
              </span>
            ))}
          </div>
          {hasAnyStatMod && (
            <div className="ps-tt-stats-line mod">
              <small className="ps-tt-sublbl">能力修正后：</small>
              {STAT_KEYS.map(({ key, label }, i) => {
                const mod = modifiedServerStats[key];
                const raw = serverStats[key];
                const cls = mod > raw ? 'stat-boosted' : mod < raw ? 'stat-lowered' : '';
                return (
                  <span key={key}>
                    {i > 0 && ' / '}
                    <small>{label} </small>
                    <strong className={cls}>{mod}</strong>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="ps-tt-section">
          <div className="ps-tt-row">
            <span className="ps-tt-lbl">速度区间：</span>
            <span className="ps-tt-val">
              <strong className={speedModified ? (speedRange.max > speedRange.rawMax ? 'stat-boosted' : 'stat-lowered') : ''}>
                {speedRange.min} ~ {speedRange.max}
              </strong>
              {speedModified && (
                <small className="ps-tt-muted">（原 {speedRange.rawMin}~{speedRange.rawMax}）</small>
              )}
            </span>
          </div>
          <div className="ps-tt-stats-line base">
            <small className="ps-tt-sublbl">种族值：</small>
            <span><small>HP </small>{spInfo.baseStats.hp}</span>
            <span> / <small>攻 </small>{spInfo.baseStats.atk}</span>
            <span> / <small>防 </small>{spInfo.baseStats.def}</span>
            <span> / <small>特攻 </small>{spInfo.baseStats.spa}</span>
            <span> / <small>特防 </small>{spInfo.baseStats.spd}</span>
            <span> / <small>速 </small>{spInfo.baseStats.spe}</span>
          </div>
        </div>
      )}

      {/* Moves & Remaining PP */}
      {moveRows.length > 0 && (
        <div className="ps-tt-section ps-tt-moves">
          {moveRows.map(mv => (
            <div key={mv.id} className="ps-tt-move-row">
              <span className="ps-tt-dot" style={{ backgroundColor: TYPE_COLORS[mv.type] || '#666' }} />
              <span className="ps-tt-mvname">{mv.zhName}</span>
              <span className="ps-tt-mvpp">({mv.ppText})</span>
            </div>
          ))}
        </div>
      )}
      </div>
    </>
  );
};
