import {
  BattleStream,
  ChampionsFormatId,
  FORMAT_OPTIONS,
  STAT_ZH,
  STATUS_ZH,
  Teams,
  generateRandomChampionsTeam,
  getChampionsDex,
  getMoveInfo,
  getPlayerStreams,
  packPasteTeam,
  toID,
} from './psBridge';
import { BattleViewState, SideId, ThoughtBubble, applyProtocolChunk, createInitialBattleState } from './battleState';
import { LLMBrainConfig, chooseLLMAction } from './llmAI';
import { TacticalStyle, chooseTacticalAction } from './tacticalAI';
import { RENTAL_TEAMS } from '../data/rentalTeams';
import { SlotRef, VfxEvent } from './vfxTypes';

export type ArenaMode = 'pve' | 'ai-arena';

export interface StartBattleParams {
  mode: ArenaMode;
  formatId: ChampionsFormatId;
  p1Name: string;
  p2Name: string;
  p1TeamId: string; // rental team id, saved custom team id, 'random', or 'custom'
  p2TeamId: string;
  p1CustomPaste?: string;
  p1PackedTeam?: string;
  p2PackedTeam?: string;
  p1Brain: LLMBrainConfig;
  p2Brain: LLMBrainConfig;
  p1TacticalStyle: TacticalStyle;
  p2TacticalStyle: TacticalStyle;
}

type RequestKind = 'preview' | 'active' | 'forceSwitch';

function getRequestKind(req: any): RequestKind {
  if (req?.teamPreview) return 'preview';
  if (req?.forceSwitch) return 'forceSwitch';
  return 'active';
}

function parseIdentSlot(ident?: string): SlotRef | null {
  if (!ident) return null;
  const m = ident.match(/^(p[12])([ab])?:/);
  if (!m) return null;
  return { side: m[1] as SideId, slot: m[2] === 'b' ? 1 : 0 };
}

interface ProtocolBeat {
  lines: string[];
  instant: boolean;
}

const INSTANT_CMDS = new Set([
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
  '-prepare',
  '-anim',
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

const MODIFIER_CMDS = new Set(['-supereffective', '-resisted', '-crit', '-immune', '-miss', '-fail']);

/**
 * Split a raw Showdown BattleStream chunk into ordered cinematic beats so each move,
 * hit, switch, mega evolution, boost, status, and faint plays sequentially like Showdown.
 */
function splitChunkIntoBeats(chunk: string): ProtocolBeat[] {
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

export class ChampionsBattleController {
  private stream: BattleStream | null = null;
  private streams: ReturnType<typeof getPlayerStreams> | null = null;
  private aborted = false;
  private paused = false;
  private aiDelayMs = 950;
  private instantMode = false;
  private skipCurrentTurn = false;
  private state: BattleViewState;
  private params: StartBattleParams;
  private onStateChange: (state: BattleViewState) => void;
  private onThinkingChange: (side: SideId | null, label: string) => void;
  private onVfxEvent?: (event: VfxEvent) => Promise<void> | void;
  private onPlaybackStateChange?: (isPlaying: boolean) => void;

  private p1PendingResolve: ((cmd: string) => void) | null = null;
  private p1PendingKind: RequestKind | null = null;
  private p1SubmittedPreview = false;
  private p1SubmittedActiveCount = 0;
  private p2ActiveReqCount = 0;
  private pendingP2Thought: ThoughtBubble | null = null;
  private p2ThinkingLabel: string | null = null;

  private beatQueue: ProtocolBeat[] = [];
  private isPlayingQueue = false;
  private playbackIdleResolvers: (() => void)[] = [];
  private activeSleepInterrupt: (() => void) | null = null;

  constructor(
    params: StartBattleParams,
    onStateChange: (state: BattleViewState) => void,
    onThinkingChange: (side: SideId | null, label: string) => void,
    onVfxEvent?: (event: VfxEvent) => Promise<void> | void,
    onPlaybackStateChange?: (isPlaying: boolean) => void
  ) {
    this.params = params;
    const fmt = FORMAT_OPTIONS.find(f => f.id === params.formatId) || FORMAT_OPTIONS[0];
    this.state = createInitialBattleState(fmt.isDoubles, params.p1Name, params.p2Name);
    this.onStateChange = onStateChange;
    this.onThinkingChange = onThinkingChange;
    this.onVfxEvent = onVfxEvent;
    this.onPlaybackStateChange = onPlaybackStateChange;
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  setSpeedDelay(ms: number) {
    this.aiDelayMs = ms;
  }

  setInstantMode(instant: boolean) {
    this.instantMode = instant;
    if (instant) {
      this.skipPlayback();
    }
  }

  /**
   * Immediately fast-forward all remaining animations and beats of the current turn
   * (just like official Showdown's "Skip turn" / ">>" control).
   */
  skipPlayback() {
    this.skipCurrentTurn = true;
    try {
      void this.onVfxEvent?.({ kind: 'skip' });
    } catch {
      // ignore
    }
    if (this.activeSleepInterrupt) {
      const fn = this.activeSleepInterrupt;
      this.activeSleepInterrupt = null;
      fn();
    }
  }

  updateBrains(p1Brain: LLMBrainConfig, p2Brain: LLMBrainConfig) {
    this.params.p1Brain = p1Brain;
    this.params.p2Brain = p2Brain;
  }

  private appendThoughtToState(base: BattleViewState, sideId: SideId, bubble: ThoughtBubble): BattleViewState {
    return {
      ...base,
      p1Thought: sideId === 'p1' ? bubble : base.p1Thought,
      p2Thought: sideId === 'p2' ? bubble : base.p2Thought,
      logs: [
        ...base.logs,
        {
          id: Date.now() + Math.floor(Math.random() * 1000),
          turn: base.turn,
          kind: 'thought',
          side: sideId,
          text: `💭 [${bubble.speaker}] ${bubble.text}`,
        },
      ],
    };
  }

  submitPlayerChoice(command: string) {
    if (this.p1PendingResolve) {
      const resolve = this.p1PendingResolve;
      const kind = this.p1PendingKind;
      this.p1PendingResolve = null;
      this.p1PendingKind = null;

      if (kind === 'preview') this.p1SubmittedPreview = true;
      else if (kind === 'active') this.p1SubmittedActiveCount += 1;

      let nextState: BattleViewState = { ...this.state, p1Request: null };
      if (this.pendingP2Thought) {
        nextState = this.appendThoughtToState(nextState, 'p2', this.pendingP2Thought);
        this.pendingP2Thought = null;
      }
      this.state = nextState;
      this.onStateChange(this.state);

      // If opponent AI is still thinking after the player locks in, show the thinking status now
      if (this.p2ThinkingLabel) {
        this.onThinkingChange('p2', this.p2ThinkingLabel);
      }

      resolve(command);
    }
  }

  forfeit() {
    if (!this.streams || this.aborted || this.state.ended) return;
    this.skipPlayback();
    try {
      void this.streams.omniscient.write('>forcelose p1');
    } catch {
      // ignore
    }
  }

  destroy() {
    this.aborted = true;
    this.skipPlayback();
    this.p1PendingResolve = null;
    this.p1PendingKind = null;
    this.pendingP2Thought = null;
    this.p2ThinkingLabel = null;
    this.resolvePlaybackIdle();
    try {
      void this.stream?.destroy();
    } catch {
      // ignore
    }
  }

  private resolveTeam(
    teamId: string,
    formatId: ChampionsFormatId,
    customPaste?: string,
    packedOverride?: string
  ): string | undefined {
    const fmt = FORMAT_OPTIONS.find(f => f.id === formatId);
    if (fmt?.isRandom) return undefined; // Let Showdown generate official Champions random/RRR team

    if (packedOverride) return packedOverride;

    if (teamId === 'custom' && customPaste?.trim()) {
      const packed = packPasteTeam(customPaste);
      if (packed.packed) return packed.packed;
    }
    const rental = RENTAL_TEAMS.find(t => t.id === teamId);
    if (rental) {
      const imported = Teams.import(rental.paste);
      if (imported) return Teams.pack(imported);
    }
    // Fallback random rental team
    const fallbackRental = RENTAL_TEAMS[Math.floor(Math.random() * RENTAL_TEAMS.length)];
    return Teams.pack(Teams.import(fallbackRental.paste) || []);
  }

  async start() {
    getChampionsDex();
    this.stream = new BattleStream();
    this.streams = getPlayerStreams(this.stream);

    const { formatId, p1Name, p2Name, p1TeamId, p2TeamId, p1CustomPaste, p1PackedTeam, p2PackedTeam } = this.params;
    const p1Spec: Record<string, any> = { name: p1Name };
    const p2Spec: Record<string, any> = { name: p2Name };

    const t1 = this.resolveTeam(p1TeamId, formatId, p1CustomPaste, p1PackedTeam);
    const t2 = this.resolveTeam(p2TeamId, formatId, undefined, p2PackedTeam);
    if (t1) p1Spec.team = t1;
    if (t2) p2Spec.team = t2;

    // Kick off concurrent stream listeners
    void this.consumeOmniscient();
    void this.consumeSide('p1');
    void this.consumeSide('p2');

    // Start the official Showdown battle stream
    void this.streams.omniscient.write(
      `>start ${JSON.stringify({ formatid: formatId })}\n` +
        `>player p1 ${JSON.stringify(p1Spec)}\n` +
        `>player p2 ${JSON.stringify(p2Spec)}`
    );
  }

  private async waitIfPaused() {
    while (this.paused && !this.aborted && !this.state.ended) {
      await new Promise(r => setTimeout(r, 150));
    }
  }

  private sleepInterruptible(ms: number): Promise<void> {
    if (ms <= 0 || this.skipCurrentTurn || this.instantMode || this.aborted) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (this.activeSleepInterrupt === done) this.activeSleepInterrupt = null;
        resolve();
      }, ms);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      this.activeSleepInterrupt = done;
    });
  }

  private waitForPlaybackIdle(): Promise<void> {
    if (!this.isPlayingQueue && this.beatQueue.length === 0) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      this.playbackIdleResolvers.push(resolve);
    });
  }

  private resolvePlaybackIdle() {
    const list = this.playbackIdleResolvers.splice(0);
    for (const r of list) r();
  }

  private async consumeOmniscient() {
    if (!this.streams) return;
    try {
      for await (const chunk of this.streams.omniscient) {
        if (this.aborted) break;
        const beats = splitChunkIntoBeats(chunk);
        if (beats.length === 0) continue;
        this.beatQueue.push(...beats);
        if (!this.isPlayingQueue) {
          void this.processPlaybackQueue();
        }
      }
    } catch {
      // Stream closed
    }
  }

  private async processPlaybackQueue() {
    if (this.isPlayingQueue) return;
    this.isPlayingQueue = true;
    this.skipCurrentTurn = false;

    const hasAnimatedBeats = this.beatQueue.some(b => !b.instant);
    if (hasAnimatedBeats && !this.instantMode && this.onVfxEvent) {
      this.onPlaybackStateChange?.(true);
    }

    try {
      while (this.beatQueue.length > 0 && !this.aborted) {
        // Fast-forward entire remaining queue when user hits Skip or Instant Mode is enabled (or headless)
        if (this.skipCurrentTurn || this.instantMode || !this.onVfxEvent) {
          const merged = this.beatQueue.splice(0).flatMap(b => b.lines).join('\n');
          this.state = applyProtocolChunk(this.state, merged);
          this.onStateChange(this.state);
          break;
        }

        const beat = this.beatQueue.shift()!;
        if (beat.instant) {
          this.state = applyProtocolChunk(this.state, beat.lines.join('\n'));
          this.onStateChange(this.state);
          continue;
        }

        await this.waitIfPaused();
        if (this.aborted) break;
        if (this.skipCurrentTurn || this.instantMode) {
          this.beatQueue.unshift(beat);
          continue;
        }

        await this.playSingleBeat(beat);
      }
    } finally {
      this.isPlayingQueue = false;
      this.skipCurrentTurn = false;
      this.onPlaybackStateChange?.(false);
      this.resolvePlaybackIdle();
    }
  }

  private async emitVfx(event: VfxEvent): Promise<void> {
    if (!this.onVfxEvent || this.skipCurrentTurn || this.instantMode || this.aborted) return;
    try {
      await this.onVfxEvent(event);
    } catch {
      // ignore VFX failure so battle never stalls
    }
  }

  private async playSingleBeat(beat: ProtocolBeat) {
    const prevState = this.state;
    const chunkText = beat.lines.join('\n');
    const firstParts = beat.lines[0].slice(1).split('|');
    const cmd = firstParts[0];

    // 1. Move beat: apply log/state first, then run full official Showdown move animation!
    if (cmd === 'move') {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);

      const attacker = parseIdentSlot(firstParts[1]);
      const moveNameRaw = firstParts[2] || '';
      const target = parseIdentSlot(firstParts[3]);
      const info = getMoveInfo(moveNameRaw);
      if (attacker) {
        await this.emitVfx({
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

    // 2. Mega Evolution beat: play official Mega Evolution light burst, then reveal Mega form!
    if (cmd === '-mega') {
      const target = parseIdentSlot(firstParts[1]);
      if (target) {
        void this.emitVfx({
          kind: 'callout',
          callout: { side: target.side, slot: target.slot, text: '超级进化！', tone: 'mega' },
        });
        await this.emitVfx({ kind: 'mega', target });
      }
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      await this.sleepInterruptible(160);
      return;
    }

    // 3. Switch / Drag beat: place sprite and throw Pokéball!
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      const target = parseIdentSlot(firstParts[1]);
      if (target) {
        await this.emitVfx({ kind: 'switch', target });
      }
      return;
    }

    // 4. Faint beat: play faint drop animation first, then mark fainted
    if (cmd === 'faint') {
      const target = parseIdentSlot(firstParts[1]);
      if (target) {
        await this.emitVfx({ kind: 'faint', target });
      }
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      await this.sleepInterruptible(120);
      return;
    }

    // 5. Damage / Modifiers beat (-damage, -supereffective, -resisted, -crit, -immune, -miss)
    if (cmd === '-damage' || MODIFIER_CMDS.has(cmd)) {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);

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
          const curMon = (t.side === 'p1' ? this.state.p1 : this.state.p2).active[t.slot];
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
          void this.emitVfx({
            kind: 'callout',
            callout: { side: hitTarget.side, slot: hitTarget.slot, text: `-${dmgPct}%`, tone: 'damage' },
          });
        }
        if (effTag) {
          void this.emitVfx({
            kind: 'callout',
            callout: { side: hitTarget.side, slot: hitTarget.slot, text: effTag.text, tone: effTag.tone },
          });
        }
        if (dmgPct > 0) {
          await this.emitVfx({ kind: 'hit', target: hitTarget });
        } else {
          await this.sleepInterruptible(260);
        }
      } else {
        await this.sleepInterruptible(220);
      }
      return;
    }

    // 6. Heal beat
    if (cmd === '-heal') {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      const target = parseIdentSlot(firstParts[1]);
      if (target) {
        const prevMon = (target.side === 'p1' ? prevState.p1 : prevState.p2).active[target.slot];
        const curMon = (target.side === 'p1' ? this.state.p1 : this.state.p2).active[target.slot];
        const gain = prevMon && curMon ? Math.max(0, curMon.hpPct - prevMon.hpPct) : 0;
        if (gain > 0) {
          void this.emitVfx({
            kind: 'callout',
            callout: { side: target.side, slot: target.slot, text: `+${gain}%`, tone: 'heal' },
          });
        }
        await this.emitVfx({ kind: 'heal', target });
      }
      return;
    }

    // 7. Stat boost / unboost beat
    if (cmd === '-boost' || cmd === '-unboost') {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      const target = parseIdentSlot(firstParts[1]);
      if (target) {
        const statZh = STAT_ZH[firstParts[2] || ''] || firstParts[2] || '';
        const amt = parseInt(firstParts[3] || '1', 10) || 1;
        const isUp = cmd === '-boost';
        void this.emitVfx({
          kind: 'callout',
          callout: {
            side: target.side,
            slot: target.slot,
            text: `${statZh} ${isUp ? `+${amt}` : `-${amt}`}`,
            tone: isUp ? 'boost' : 'unboost',
          },
        });
        await this.emitVfx({ kind: 'boost', target, isUp });
      }
      return;
    }

    // 8. Status beat
    if (cmd === '-status') {
      this.state = applyProtocolChunk(this.state, chunkText);
      this.onStateChange(this.state);
      const target = parseIdentSlot(firstParts[1]);
      const st = firstParts[2] || '';
      if (target && st) {
        const label = STATUS_ZH[st]?.label || st;
        void this.emitVfx({
          kind: 'callout',
          callout: { side: target.side, slot: target.slot, text: label, tone: 'status' },
        });
        await this.emitVfx({ kind: 'status', target, status: st });
      }
      return;
    }

    // Default beat (weather, fieldstart, sidestart, ability, turn, win, etc.)
    this.state = applyProtocolChunk(this.state, chunkText);
    this.onStateChange(this.state);
    const delay = cmd === 'turn' ? 140 : cmd === '-ability' ? 160 : cmd === 'win' || cmd === 'tie' ? 200 : 180;
    await this.sleepInterruptible(delay);
  }

  private async consumeSide(sideId: SideId) {
    if (!this.streams) return;
    const sideStream = sideId === 'p1' ? this.streams.p1 : this.streams.p2;
    let errorRetries = 0;
    try {
      for await (const chunk of sideStream) {
        if (this.aborted) break;
        for (const line of chunk.split('\n')) {
          if (line.startsWith('|request|')) {
            const rawJson = line.slice('|request|'.length).trim();
            if (!rawJson) continue;
            const req = JSON.parse(rawJson);
            if (req.wait) continue;
            errorRetries = 0;
            await this.handleRequest(sideId, req);
          } else if (line.startsWith('|error|')) {
            // If an invalid choice somehow happens, recover safely via tactical AI fallback (bounded to prevent infinite loops)
            const currentReq = sideId === 'p1' ? this.state.p1Request : this.state.p2Request;
            if (currentReq && !this.state.ended && errorRetries < 2) {
              errorRetries += 1;
              if (errorRetries === 1) {
                const recovery = chooseTacticalAction(currentReq, this.state, sideId, 'balanced');
                if (recovery.command) {
                  void sideStream.write(recovery.command);
                  continue;
                }
              }
              void sideStream.write('default');
            }
          }
        }
      }
    } catch {
      // Stream ended
    }
  }

  private shouldHoldP2Spoiler(kind: RequestKind, p2ActiveIdx: number): boolean {
    if (this.params.mode !== 'pve') return false;
    if (kind === 'preview') return !this.p1SubmittedPreview;
    if (kind === 'active') return this.p1SubmittedActiveCount < p2ActiveIdx;
    // forceSwitch: only hold if P1 is also currently picking a forced switch
    return this.p1PendingResolve !== null || Boolean(this.state.p1Request);
  }

  private async handleRequest(sideId: SideId, req: any) {
    if (this.aborted || this.state.ended) return;

    const kind = getRequestKind(req);

    // Let omniscient protocol chunk arrive and finish animating before showing next turn controls or running AI
    await new Promise(r => setTimeout(r, 25));
    await this.waitForPlaybackIdle();
    if (this.aborted || this.state.ended) return;

    if (sideId === 'p1') {
      this.state = { ...this.state, p1Request: req };
      this.onStateChange(this.state);
    } else {
      this.state = { ...this.state, p2Request: req };
      this.onStateChange(this.state);
    }

    const sideStream = sideId === 'p1' ? this.streams!.p1 : this.streams!.p2;

    // Human controlled P1 in PvE mode
    if (sideId === 'p1' && this.params.mode === 'pve') {
      const choice = await new Promise<string>(resolve => {
        this.p1PendingKind = kind;
        this.p1PendingResolve = resolve;
      });
      if (!this.aborted && choice) {
        void sideStream.write(choice);
      }
      return;
    }

    // Track 1-to-1 active turn index for P2 fog-of-war gating in PvE
    const p2ActiveIdx = sideId === 'p2' && kind === 'active' ? ++this.p2ActiveReqCount : this.p2ActiveReqCount;

    await this.waitIfPaused();
    if (this.aborted || this.state.ended) return;

    const brain = sideId === 'p1' ? this.params.p1Brain : this.params.p2Brain;
    const style = sideId === 'p1' ? this.params.p1TacticalStyle : this.params.p2TacticalStyle;
    const speaker = sideId === 'p1' ? this.params.p1Name : this.params.p2Name;

    const usingLLM = Boolean(brain.enabled && brain.apiKey.trim());
    const thinkText = usingLLM ? `${speaker} 正在推演博弈...` : `${speaker} 思考中...`;

    if (sideId === 'p2' && this.params.mode === 'pve') {
      this.p2ThinkingLabel = thinkText;
      if (!this.shouldHoldP2Spoiler(kind, p2ActiveIdx)) {
        this.onThinkingChange('p2', thinkText);
      }
    } else {
      this.onThinkingChange(sideId, thinkText);
    }

    const startTime = performance.now();
    const decision = usingLLM
      ? await chooseLLMAction(req, this.state, sideId, brain)
      : chooseTacticalAction(req, this.state, sideId, style);

    // Ensure readable pacing in AI vs AI mode so viewers can read thoughts & see animations
    const elapsed = performance.now() - startTime;
    const minWait = this.params.mode === 'ai-arena' ? Math.min(this.aiDelayMs, 550) : 260;
    if (elapsed < minWait) {
      await new Promise(r => setTimeout(r, minWait - elapsed));
    }
    await this.waitIfPaused();
    if (this.aborted || this.state.ended) return;

    if (sideId === 'p2' && this.params.mode === 'pve') {
      this.p2ThinkingLabel = null;
    }
    this.onThinkingChange(null, '');

    if (decision.thought) {
      const bubble: ThoughtBubble = {
        side: sideId,
        speaker,
        text: decision.thought,
        turn: this.state.turn,
        timestamp: Date.now(),
      };

      if (sideId === 'p2' && this.shouldHoldP2Spoiler(kind, p2ActiveIdx)) {
        // Hold opponent's thought privately until the human player locks in their choice
        this.pendingP2Thought = bubble;
      } else {
        this.state = this.appendThoughtToState(this.state, sideId, bubble);
        this.onStateChange(this.state);
      }
    }

    if (decision.command) {
      void sideStream.write(decision.command);
    }
  }
}

export { generateRandomChampionsTeam };
