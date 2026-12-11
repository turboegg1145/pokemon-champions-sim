import { BattleViewState, SideId } from './battleState';
import { getEffectiveness, getMoveInfo, getSpeciesInfo, getZhSpecies } from './psBridge';

export type TacticalStyle = 'balanced' | 'aggressive' | 'stall' | 'chaotic';

export interface AIDecision {
  command: string;
  thought: string;
  source: 'tactical' | 'llm';
}

export interface EnumeratedOption {
  index: number;
  command: string;
  label: string;
}

const PROTECT_IDS = new Set(['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'wideguard', 'quickguard']);
const SETUP_IDS = new Set(['swordsdance', 'nastyplot', 'calmmind', 'dragondance', 'bulkup', 'quiverdance', 'shellsmash', 'tailwind', 'trickroom', 'agility', 'irondefense', 'coil']);
const RECOVERY_IDS = new Set(['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'morningsun', 'synthesis', 'shoreup', 'milkdrink', 'strengthsap']);

/**
 * Enumerate all legal single-slot actions for a given active slot (used by both tactical AI & LLM AI).
 */
export function buildSlotOptions(
  req: any,
  slotIdx: number,
  state: BattleViewState,
  sideId: SideId,
  alreadySwitched: Set<number>,
  allowMega = true
): EnumeratedOption[] {
  const options: EnumeratedOption[] = [];
  const foeSide = sideId === 'p1' ? state.p2 : state.p1;
  const activeReq = req.active?.[slotIdx];
  const isDoubles = state.isDoubles;

  if (activeReq && activeReq.moves) {
    const canMega = allowMega && Boolean(activeReq.canMegaEvo);
    const activeFoeSlots = foeSide.active
      .map((m, i) => (m && !m.fainted ? { mon: m, loc: i + 1 } : null))
      .filter(Boolean) as { mon: NonNullable<typeof foeSide.active[number]>; loc: number }[];

    const mySide = sideId === 'p1' ? state.p1 : state.p2;
    activeReq.moves.forEach((m: any, mIdx: number) => {
      if (m.disabled) return;
      const moveNum = mIdx + 1;
      const info = getMoveInfo(m.id || m.move);
      // Showdown's Side.chooseMove() ONLY allows targetLoc when request-level `m.target`
      // is present and in CHOOSABLE_TARGETS. Locked moves (turn 2 of Electro Shot / Solar Beam /
      // Dig / Fly / Outrage / Recharge, etc.) omit `m.target` and reject any targetLoc.
      const effectiveTarget = typeof m.target === 'string' ? m.target : '';
      const needsTarget =
        isDoubles &&
        ['normal', 'any', 'adjacentFoe', 'adjacentAllyOrSelf', 'adjacentAlly'].includes(effectiveTarget);

      const megaSuffix = canMega ? ' mega' : '';
      const megaTag = canMega ? '[+超级进化]' : '';

      if (needsTarget && (effectiveTarget === 'adjacentAlly' || effectiveTarget === 'adjacentAllyOrSelf')) {
        const partnerIdx = slotIdx === 0 ? 1 : 0;
        const partnerMon = mySide.active[partnerIdx];
        if (partnerMon && !partnerMon.fainted) {
          options.push({
            index: options.length,
            command: `move ${moveNum} -${partnerIdx + 1}${megaSuffix}`,
            label: `使用【${info.zhName}】${megaTag} 指向队友 ${partnerMon.zhName}`,
          });
        }
        if (effectiveTarget === 'adjacentAllyOrSelf') {
          const selfMon = mySide.active[slotIdx];
          options.push({
            index: options.length,
            command: `move ${moveNum} -${slotIdx + 1}${megaSuffix}`,
            label: `使用【${info.zhName}】${megaTag} 指向自身 ${selfMon?.zhName || ''}`,
          });
        } else if (!partnerMon || partnerMon.fainted) {
          options.push({
            index: options.length,
            command: `move ${moveNum} -${partnerIdx + 1}${megaSuffix}`,
            label: `使用【${info.zhName}】${megaTag} 指向队友位 ${partnerIdx + 1}`,
          });
        }
      } else if (needsTarget) {
        if (activeFoeSlots.length > 0) {
          for (const foe of activeFoeSlots) {
            const eff = info.category === 'Status' ? 1 : getEffectiveness(info.type, foe.mon.types);
            const effStr = info.category === 'Status' ? '' : eff >= 2 ? `(${eff}x绝佳)` : eff === 0 ? '(无效)' : eff < 1 ? `(${eff}x抵抗)` : '';
            options.push({
              index: options.length,
              command: `move ${moveNum} +${foe.loc}${megaSuffix}`,
              label: `使用【${info.zhName}】${megaTag} 瞄准对手 ${foe.mon.zhName}${effStr}`,
            });
          }
        } else {
          options.push({
            index: options.length,
            command: `move ${moveNum} +1${megaSuffix}`,
            label: `使用【${info.zhName}】${megaTag} 瞄准敌方左位`,
          });
        }
      } else {
        const mainFoe = activeFoeSlots[0]?.mon;
        const eff =
          mainFoe && info.category !== 'Status' ? getEffectiveness(info.type, mainFoe.types) : 1;
        const effStr =
          info.category === 'Status' || !mainFoe
            ? ''
            : eff >= 2
              ? `(${eff}x绝佳)`
              : eff === 0
                ? '(无效)'
                : eff < 1
                  ? `(${eff}x抵抗)`
                  : '';
        options.push({
          index: options.length,
          command: `move ${moveNum}${megaSuffix}`,
          label: `使用【${info.zhName}】${megaTag} (${info.zhType}/${info.zhCategory}${info.basePower ? ` 威力${info.basePower}` : ''})${effStr}`,
        });
      }
    });
  }

  // Switch options
  const trapped = Boolean(activeReq?.trapped || activeReq?.maybeTrapped);
  if (!trapped && req.side?.pokemon) {
    req.side.pokemon.forEach((p: any, pIdx: number) => {
      const slotNum = pIdx + 1;
      if (p.active || p.condition === '0 fnt' || alreadySwitched.has(slotNum)) return;
      const zh = getZhSpecies(p.details);
      const hpStr = (p.condition || '').split(' ')[0];
      options.push({
        index: options.length,
        command: `switch ${slotNum}`,
        label: `换上后排【${zh}】(HP ${hpStr})`,
      });
    });
  }

  if (options.length === 0) {
    options.push({ index: 0, command: 'default', label: '默认行动' });
  }
  return options;
}

/**
 * Score a single move or switch option using real Pokémon Champions damage/matchup heuristics.
 */
function scoreOption(
  opt: EnumeratedOption,
  req: any,
  slotIdx: number,
  state: BattleViewState,
  sideId: SideId,
  style: TacticalStyle
): number {
  const mySide = sideId === 'p1' ? state.p1 : state.p2;
  const foeSide = sideId === 'p1' ? state.p2 : state.p1;
  const myMon = mySide.active[slotIdx];
  const myReqMon = req.side?.pokemon?.[slotIdx];
  const myTypes = myMon?.types || (myReqMon ? getSpeciesInfo(myReqMon.details).types : ['Normal']);
  const foes = foeSide.active.filter(Boolean).filter(m => !m!.fainted) as NonNullable<typeof foeSide.active[number]>[];

  const jitter = style === 'chaotic' ? (Math.random() - 0.5) * 45 : (Math.random() - 0.5) * 6;

  if (opt.command.startsWith('move ')) {
    const tokens = opt.command.split(' ');
    const moveIdx = parseInt(tokens[1], 10) - 1;
    const targetToken = tokens.find(t => t.startsWith('+'));
    const targetIdx = targetToken ? parseInt(targetToken.slice(1), 10) - 1 : 0;
    const rawMove = req.active?.[slotIdx]?.moves?.[moveIdx];
    const info = getMoveInfo(rawMove?.id || rawMove?.move || '');
    const targetFoe = foes[targetIdx] || foes[0];

    if (!targetFoe) return 10 + jitter;

    if (info.category === 'Status') {
      if (info.id === 'revivalblessing') {
        const hasFaintedAlly = (req.side?.pokemon || []).some((p: any) => p.condition === '0 fnt');
        if (!hasFaintedAlly) return -120;
        return (myMon && myMon.hpPct < 55 ? 120 : 102) + jitter;
      }
      if (PROTECT_IDS.has(info.id)) {
        const base = style === 'stall' ? 58 : state.isDoubles ? 42 : 25;
        return (myMon && myMon.hpPct < 45 ? base + 20 : base) + jitter;
      }
      if (RECOVERY_IDS.has(info.id)) {
        if (!myMon) return 10;
        if (myMon.hpPct < 55) return (style === 'stall' ? 115 : 95) + jitter;
        return 5 + jitter;
      }
      if (SETUP_IDS.has(info.id)) {
        if (myMon && myMon.hpPct > 65) {
          return (style === 'aggressive' ? 92 : 74) + jitter;
        }
        return jitter + 18;
      }
      return (style === 'stall' ? 68 : 48) + jitter;
    }

    // Damaging move estimation
    const eff = getEffectiveness(info.type, targetFoe.types);
    if (eff === 0) return -100;

    const stab = myTypes.includes(info.type) ? 1.5 : 1.0;
    const power = Math.max(40, info.basePower || 65);
    const accFactor = typeof info.accuracy === 'number' ? info.accuracy / 100 : 1.0;

    let score = power * stab * eff * accFactor;

    // Bonus for Mega Evolution
    if (opt.command.includes('mega')) score += 28;

    // Priority KO sniping bonus
    if (info.priority > 0 && targetFoe.hpPct <= 35) score += 65;

    // KO finish bonus
    if (eff >= 2 && targetFoe.hpPct <= 55) score += 35;

    // Spread move safety in doubles
    if (state.isDoubles && info.target === 'allAdjacent') {
      const ally = mySide.active[slotIdx === 0 ? 1 : 0];
      if (ally && !ally.fainted) {
        const allyEff = getEffectiveness(info.type, ally.types);
        if (allyEff >= 2) score -= 90;
        else if (allyEff >= 1) score -= 35;
      }
    }

    if (style === 'aggressive') score *= 1.15;
    if (style === 'stall') score *= 0.88;

    return score + jitter;
  }

  if (opt.command.startsWith('switch ')) {
    const swIdx = parseInt(opt.command.split(' ')[1], 10) - 1;
    const candidate = req.side?.pokemon?.[swIdx];
    if (!candidate) return -50;
    const candInfo = getSpeciesInfo(candidate.details);

    // Evaluate how safe the current active mon is vs foes
    let curDanger = 0;
    let candDanger = 0;
    let candOffense = 0;
    for (const foe of foes) {
      for (const ft of foe.types) {
        curDanger = Math.max(curDanger, getEffectiveness(ft, myTypes));
        candDanger = Math.max(candDanger, getEffectiveness(ft, candInfo.types));
      }
      for (const ct of candInfo.types) {
        candOffense = Math.max(candOffense, getEffectiveness(ct, foe.types));
      }
    }

    let score = 20 + (curDanger - candDanger) * 38 + candOffense * 18;
    if (style === 'stall') score += 18;
    if (style === 'aggressive') score -= 18;
    return score + jitter;
  }

  return 0;
}

export function chooseTacticalAction(
  req: any,
  state: BattleViewState,
  sideId: SideId,
  style: TacticalStyle = 'balanced'
): AIDecision {
  if (!req || req.wait) {
    return { command: '', thought: '', source: 'tactical' };
  }

  // 1. Team Preview
  if (req.teamPreview) {
    const team: any[] = req.side?.pokemon || [];
    const maxPick = req.maxTeamSize || (state.isDoubles ? 4 : 3);
    const foeRoster = (sideId === 'p1' ? state.p2 : state.p1).roster;
    const scored = team.map((p, idx) => {
      const info = getSpeciesInfo(p.details);
      let matchup = 0;
      for (const foe of foeRoster) {
        const fInfo = getSpeciesInfo(foe.species);
        for (const t of info.types) matchup += getEffectiveness(t, fInfo.types);
      }
      const bst =
        info.baseStats.hp +
        info.baseStats.atk +
        info.baseStats.def +
        info.baseStats.spa +
        info.baseStats.spd +
        info.baseStats.spe;
      return { slot: idx + 1, score: bst / 100 + matchup + Math.random() * 2, zh: getZhSpecies(p.details) };
    });
    scored.sort((a, b) => b.score - a.score);
    const picked = scored.slice(0, maxPick);
    const order = picked.map(x => x.slot).join(', ');
    return {
      command: `team ${order}`,
      thought: `赛前选出：首发 ${picked
        .slice(0, state.isDoubles ? 2 : 1)
        .map(x => x.zh)
        .join(' + ')}，抢占属性先手！`,
      source: 'tactical',
    };
  }

  // 2. Force Switch (normal replacement OR Revival Blessing fainted ally selection)
  if (req.forceSwitch) {
    const used = new Set<number>();
    const foeSide = sideId === 'p1' ? state.p2 : state.p1;
    const foes = foeSide.active.filter(Boolean).filter(m => !m!.fainted) as NonNullable<typeof foeSide.active[number]>[];
    const parts: string[] = [];
    const switchedNames: string[] = [];
    const revivedNames: string[] = [];

    req.forceSwitch.forEach((need: boolean, slotIdx: number) => {
      if (!need) {
        parts.push('pass');
        return;
      }
      const isReviving = Boolean(req.side?.pokemon?.[slotIdx]?.reviving);
      const candidates: { slot: number; score: number; zh: string }[] = [];
      (req.side?.pokemon || []).forEach((p: any, idx: number) => {
        const slotNum = idx + 1;
        if (used.has(slotNum)) return;
        const isFainted = p.condition === '0 fnt';
        if (isReviving) {
          // Revival Blessing: must target a fainted ally (including a same-turn fainted active ally in doubles)
          if (!isFainted) return;
        } else {
          if (p.active || isFainted) return;
        }
        const info = getSpeciesInfo(p.details);
        let offense = 0;
        let defense = 0;
        for (const foe of foes) {
          for (const t of info.types) offense = Math.max(offense, getEffectiveness(t, foe.types));
          for (const ft of foe.types) defense = Math.max(defense, getEffectiveness(ft, info.types));
        }
        const bst =
          info.baseStats.hp +
          info.baseStats.atk +
          info.baseStats.def +
          info.baseStats.spa +
          info.baseStats.spd +
          info.baseStats.spe;
        candidates.push({
          slot: slotNum,
          score: isReviving ? bst / 10 + offense * 25 - defense * 12 + Math.random() * 8 : offense * 40 - defense * 30 + Math.random() * 8,
          zh: getZhSpecies(p.details),
        });
      });
      candidates.sort((a, b) => b.score - a.score);
      if (candidates[0]) {
        used.add(candidates[0].slot);
        parts.push(`switch ${candidates[0].slot}`);
        if (isReviving) revivedNames.push(candidates[0].zh);
        else switchedNames.push(candidates[0].zh);
      } else {
        parts.push('pass');
      }
    });

    const thoughtParts: string[] = [];
    if (revivedNames.length) thoughtParts.push(`发动复生祈祷，复活 ${revivedNames.join('、')} 重返战局！`);
    if (switchedNames.length) thoughtParts.push(`果断派上 ${switchedNames.join('、')} 接管战场！`);

    return {
      command: parts.join(', '),
      thought: thoughtParts.length ? thoughtParts.join(' ') : '继续迎战！',
      source: 'tactical',
    };
  }

  // 3. Normal Active Turn (Singles or Doubles)
  const activeCount = req.active?.length || 1;
  const switchedSet = new Set<number>();
  let usedMega = false;
  const cmds: string[] = [];
  const chosenLabels: string[] = [];

  for (let slotIdx = 0; slotIdx < activeCount; slotIdx++) {
    const mon = req.side?.pokemon?.[slotIdx];
    if (!req.active[slotIdx] || mon?.condition === '0 fnt' || Boolean(mon?.commanding)) {
      cmds.push('pass');
      continue;
    }
    const opts = buildSlotOptions(req, slotIdx, state, sideId, switchedSet, !usedMega);
    let best = opts[0];
    let bestScore = -Infinity;
    for (const opt of opts) {
      const sc = scoreOption(opt, req, slotIdx, state, sideId, style);
      if (sc > bestScore) {
        bestScore = sc;
        best = opt;
      }
    }
    if (best.command.startsWith('switch ')) {
      switchedSet.add(parseInt(best.command.split(' ')[1], 10));
    }
    if (/\bmega\b/.test(best.command)) {
      usedMega = true;
    }
    cmds.push(best.command);
    chosenLabels.push(best.label);
  }

  const stylePrefix =
    style === 'aggressive'
      ? '全力压制：'
      : style === 'stall'
        ? '稳健周旋：'
        : style === 'chaotic'
          ? '大胆读换：'
          : '战术决策：';

  return {
    command: cmds.join(', '),
    thought: `${stylePrefix}${chosenLabels.join('；')}`,
    source: 'tactical',
  };
}
