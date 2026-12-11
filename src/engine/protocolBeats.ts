import { STAT_ZH, STATUS_ZH, getMoveInfo, toID } from './psBridge';
import { BattleViewState, SideId, applyProtocolChunk } from './battleState';
import { SlotRef, VfxEvent } from './vfxTypes';

export interface ProtocolBeat {
  lines: string[];
  instant: boolean;
}

export const INSTANT_CMDS = new Set([
  '',
  'player',
  'teamsize',
  'gametype',
  'gen',
  'tier',
  'rule',
  'clearpoke',
  'poke',
  'teampreview',
  'start',
  't:',
  'upkeep',
  'inactive',
  'c',
  'raw',
  'html',
  'split',
  'showteam',
  '-hint',
  '-message',
  '-activate',
  '-item',
  '-enditem',
  '-singleturn',
  '-singlemove',
  '-start',
  '-end',
  '-hitcount',
  '-mustrecharge',
  '-terastallize',
]);

export const MODIFIER_CMDS = new Set(['-supereffective', '-resisted', '-crit', '-immune', '-miss', '-fail']);

export function parseIdentSlot(ident?: string): SlotRef | null {
  if (!ident) return null;
  const m = ident.match(/^(p[12])([ab])?:/);
  if (!m) return null;
  return { side: m[1] as SideId, slot: m[2] === 'b' ? 1 : 0 };
}

/**
 * Split a raw Showdown BattleStream chunk into ordered cinematic beats so each move,
 * hit, switch, mega evolution, boost, status, and faint plays sequentially like Showdown.
 */
export function splitChunkIntoBeats(chunk: string): ProtocolBeat[] {
  const rawLines = chunk.split('\n').filter(l => l.trim().length > 0);
  const beats: ProtocolBeat[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];
    if (!line.startsWith('|')) {
      i++;
      continue;
    }
    const cmd = line.slice(1).split('|')[0];

    // Group consecutive instant / metadata lines together
    if (INSTANT_CMDS.has(cmd)) {
      const group: string[] = [line];
      i++;
      while (i < rawLines.length) {
        const nextLine = rawLines[i];
        if (!nextLine.startsWith('|')) {
          i++;
          continue;
        }
        const nextCmd = nextLine.slice(1).split('|')[0];
        if (INSTANT_CMDS.has(nextCmd)) {
          group.push(nextLine);
          i++;
        } else {
          break;
        }
      }
      beats.push({ lines: group, instant: true });
      continue;
    }

    // Group -mega + immediate detailschange into one beat
    if (cmd === '-mega') {
      const group = [line];
      if (i + 1 < rawLines.length && rawLines[i + 1].startsWith('|detailschange|')) {
        group.push(rawLines[i + 1]);
        i += 2;
      } else {
        i++;
      }
      beats.push({ lines: group, instant: false });
      continue;
    }

    // Group modifier callouts (-supereffective/-crit/-resisted) with the immediately following -damage
    if (MODIFIER_CMDS.has(cmd)) {
      const group = [line];
      i++;
      while (i < rawLines.length) {
        const nc = rawLines[i].startsWith('|') ? rawLines[i].slice(1).split('|')[0] : '';
        if (MODIFIER_CMDS.has(nc) || nc === '-damage') {
          group.push(rawLines[i]);
          i++;
          if (nc === '-damage') break;
        } else {
          break;
        }
      }
      beats.push({ lines: group, instant: false });
      continue;
    }

    // Group -damage with trailing -supereffective / -crit / -resisted if emitted after damage
    if (cmd === '-damage') {
      const group = [line];
      i++;
      while (i < rawLines.length) {
        const nc = rawLines[i].startsWith('|') ? rawLines[i].slice(1).split('|')[0] : '';
        if (MODIFIER_CMDS.has(nc)) {
          group.push(rawLines[i]);
          i++;
        } else {
          break;
        }
      }
      beats.push({ lines: group, instant: false });
      continue;
    }

    // Single beat for move, switch, drag, -heal, -boost, -unboost, -status, faint, -weather, -fieldstart, -sidestart, turn, win, tie
    beats.push({ lines: [line], instant: false });
    i++;
  }

  return beats;
}

export interface BeatPlaybackHooks {
  getState: () => BattleViewState;
  setState: (next: BattleViewState) => void;
  emitVfx: (event: VfxEvent) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
}

/**
 * Plays a single Showdown protocol beat with matching state updates and VFX animations.
 * Shared by both live ChampionsBattleController and ChampionsReplayController.
 */
export async function executeProtocolBeat(beat: ProtocolBeat, hooks: BeatPlaybackHooks): Promise<void> {
  const prevState = hooks.getState();
  const chunkText = beat.lines.join('\n');
  const firstParts = beat.lines[0].slice(1).split('|');
  const cmd = firstParts[0];

  // 1. Move beat: apply log/state first, then run full official Showdown move animation
  // (skip firing animation when `[still]` is present, e.g. 2-turn charge or failed move; `-prepare` / `-anim` handle those)
  if (cmd === 'move') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));

    if (firstParts.includes('[still]')) {
      return;
    }

    const attacker = parseIdentSlot(firstParts[1]);
    const moveNameRaw = firstParts[2] || '';
    const target = parseIdentSlot(firstParts[3]);
    const info = getMoveInfo(moveNameRaw);
    if (attacker) {
      await hooks.emitVfx({
        kind: 'move',
        moveId: toID(moveNameRaw),
        moveName: info.zhName,
        category: info.category as 'Physical' | 'Special' | 'Status',
        attacker,
        target,
      });
    }
    return;
  }

  // 1b. Two-turn prepare beat (e.g. Electro Shot / Solar Beam / Meteor Beam charging)
  if (cmd === '-prepare') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));

    const attacker = parseIdentSlot(firstParts[1]);
    const moveNameRaw = firstParts[2] || '';
    const target = parseIdentSlot(firstParts[3]);
    const info = getMoveInfo(moveNameRaw);
    if (attacker && moveNameRaw) {
      await hooks.emitVfx({
        kind: 'prepare',
        moveId: toID(moveNameRaw),
        moveName: info.zhName,
        attacker,
        target,
      });
    }
    return;
  }

  // 1c. Explicit move animation beat (e.g. Electro Shot firing in rain after -prepare + -boost)
  if (cmd === '-anim') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));

    const attacker = parseIdentSlot(firstParts[1]);
    const moveNameRaw = firstParts[2] || '';
    const target = parseIdentSlot(firstParts[3]);
    const info = getMoveInfo(moveNameRaw);
    if (attacker && moveNameRaw) {
      await hooks.emitVfx({
        kind: 'move',
        moveId: toID(moveNameRaw),
        moveName: info.zhName,
        category: info.category as 'Physical' | 'Special' | 'Status',
        attacker,
        target,
      });
    }
    return;
  }

  // 2. Mega Evolution beat: play official Mega Evolution light burst, then reveal Mega form
  if (cmd === '-mega') {
    const target = parseIdentSlot(firstParts[1]);
    if (target) {
      void hooks.emitVfx({
        kind: 'callout',
        callout: { side: target.side, slot: target.slot, text: '超级进化！', tone: 'mega' },
      });
      await hooks.emitVfx({ kind: 'mega', target });
    }
    hooks.setState(applyProtocolChunk(hooks.getState(), chunkText));
    await hooks.sleep(160);
    return;
  }

  // 3. Switch / Drag beat: place sprite and throw Pokéball
  if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));
    const target = parseIdentSlot(firstParts[1]);
    if (target) {
      await hooks.emitVfx({ kind: 'switch', target });
    }
    return;
  }

  // 4. Faint beat: play faint drop animation first, then mark fainted
  if (cmd === 'faint') {
    const target = parseIdentSlot(firstParts[1]);
    if (target) {
      await hooks.emitVfx({ kind: 'faint', target });
    }
    hooks.setState(applyProtocolChunk(hooks.getState(), chunkText));
    await hooks.sleep(120);
    return;
  }

  // 5. Damage / Modifiers beat (-damage, -supereffective, -resisted, -crit, -immune, -miss)
  if (cmd === '-damage' || MODIFIER_CMDS.has(cmd)) {
    const nextState = applyProtocolChunk(prevState, chunkText);
    hooks.setState(nextState);

    let hitTarget: SlotRef | null = null;
    let dmgPct = 0;
    let effTag: { text: string; tone: 'super' | 'resist' | 'crit' | 'miss' } | null = null;

    for (const l of beat.lines) {
      const p = l.slice(1).split('|');
      const c = p[0];
      const t = parseIdentSlot(p[1]);
      if (c === '-damage' && t) {
        hitTarget = t;
        const prevMon = (t.side === 'p1' ? prevState.p1 : prevState.p2).active[t.slot];
        const curMon = (t.side === 'p1' ? nextState.p1 : nextState.p2).active[t.slot];
        if (prevMon && curMon) {
          dmgPct = Math.max(0, prevMon.hpPct - curMon.hpPct);
        }
      } else if (c === '-supereffective') {
        effTag = { text: '效果绝佳！', tone: 'super' };
        if (!hitTarget && t) hitTarget = t;
      } else if (c === '-crit') {
        effTag = { text: '击中要害！', tone: 'crit' };
        if (!hitTarget && t) hitTarget = t;
      } else if (c === '-resisted') {
        effTag = { text: '效果不好', tone: 'resist' };
        if (!hitTarget && t) hitTarget = t;
      } else if (c === '-immune') {
        effTag = { text: '没有效果', tone: 'miss' };
        if (!hitTarget && t) hitTarget = t;
      } else if (c === '-miss') {
        effTag = { text: '未命中！', tone: 'miss' };
        const missTarget = parseIdentSlot(p[2]) || t;
        if (!hitTarget && missTarget) hitTarget = missTarget;
      }
    }

    if (hitTarget) {
      if (dmgPct > 0) {
        void hooks.emitVfx({
          kind: 'callout',
          callout: { side: hitTarget.side, slot: hitTarget.slot, text: `-${dmgPct}%`, tone: 'damage' },
        });
      }
      if (effTag) {
        void hooks.emitVfx({
          kind: 'callout',
          callout: { side: hitTarget.side, slot: hitTarget.slot, text: effTag.text, tone: effTag.tone },
        });
      }
      if (dmgPct > 0) {
        await hooks.emitVfx({ kind: 'hit', target: hitTarget });
      } else {
        await hooks.sleep(260);
      }
    } else {
      await hooks.sleep(220);
    }
    return;
  }

  // 6. Heal beat
  if (cmd === '-heal') {
    const nextState = applyProtocolChunk(prevState, chunkText);
    hooks.setState(nextState);
    const hasActiveSlot = /^p[12][ab]:/.test(firstParts[1] || '');
    const fromPart = firstParts.find(p => p.startsWith('[from] '));
    const isRevival = Boolean(fromPart && toID(fromPart.replace(/^\[from\]\s*(move:\s*)?/i, '')) === 'revivalblessing');
    if (!hasActiveSlot || isRevival) {
      await hooks.sleep(320);
      return;
    }
    const target = parseIdentSlot(firstParts[1]);
    if (target) {
      const prevMon = (target.side === 'p1' ? prevState.p1 : prevState.p2).active[target.slot];
      const curMon = (target.side === 'p1' ? nextState.p1 : nextState.p2).active[target.slot];
      const gain = prevMon && curMon ? Math.max(0, curMon.hpPct - prevMon.hpPct) : 0;
      if (gain > 0) {
        void hooks.emitVfx({
          kind: 'callout',
          callout: { side: target.side, slot: target.slot, text: `+${gain}%`, tone: 'heal' },
        });
      }
      await hooks.emitVfx({ kind: 'heal', target });
    }
    return;
  }

  // 7. Stat boost / unboost beat
  if (cmd === '-boost' || cmd === '-unboost') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));
    const target = parseIdentSlot(firstParts[1]);
    if (target) {
      const statZh = STAT_ZH[firstParts[2] || ''] || firstParts[2] || '';
      const amt = parseInt(firstParts[3] || '1', 10) || 1;
      const isUp = cmd === '-boost';
      void hooks.emitVfx({
        kind: 'callout',
        callout: {
          side: target.side,
          slot: target.slot,
          text: `${statZh} ${isUp ? `+${amt}` : `-${amt}`}`,
          tone: isUp ? 'boost' : 'unboost',
        },
      });
      await hooks.emitVfx({ kind: 'boost', target, isUp });
    }
    return;
  }

  // 8. Status beat
  if (cmd === '-status') {
    hooks.setState(applyProtocolChunk(prevState, chunkText));
    const target = parseIdentSlot(firstParts[1]);
    const st = firstParts[2] || '';
    if (target && st) {
      const label = STATUS_ZH[st]?.label || st;
      void hooks.emitVfx({
        kind: 'callout',
        callout: { side: target.side, slot: target.slot, text: label, tone: 'status' },
      });
      await hooks.emitVfx({ kind: 'status', target, status: st });
    }
    return;
  }

  // Default beat (weather, fieldstart, sidestart, ability, turn, win, etc.)
  hooks.setState(applyProtocolChunk(prevState, chunkText));
  const delay = cmd === 'turn' ? 140 : cmd === '-ability' ? 160 : cmd === 'win' || cmd === 'tie' ? 200 : 180;
  await hooks.sleep(delay);
}
