import {
  BattleStream,
  ChampionsFormatId,
  FORMAT_OPTIONS,
  Teams,
  generateRandomChampionsTeam,
  getChampionsDex,
  getPlayerStreams,
  packPasteTeam,
} from './psBridge';
import { BattleViewState, SideId, ThoughtBubble, applyProtocolChunk, createInitialBattleState } from './battleState';
import { LLMBrainConfig, chooseLLMAction } from './llmAI';
import { TacticalStyle, chooseTacticalAction } from './tacticalAI';
import { RENTAL_TEAMS } from '../data/rentalTeams';
import { VfxEvent } from './vfxTypes';
import { ProtocolBeat, executeProtocolBeat, splitChunkIntoBeats } from './protocolBeats';
import { BattleReplay, REPLAY_FILE_FORMAT, ReplayThought, compactProtocol } from './replayStorage';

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
  private p1LastSubmittedReq: any | null = null;
  private p1LastSubmittedKind: RequestKind | null = null;
  private p1SubmittedPreview = false;
  private p1SubmittedActiveCount = 0;
  private p2ActiveReqCount = 0;
  private pendingP2Thought: ThoughtBubble | null = null;
  private p2ThinkingLabel: string | null = null;

  private beatQueue: ProtocolBeat[] = [];
  private isPlayingQueue = false;
  private playbackIdleResolvers: (() => void)[] = [];
  private activeSleepInterrupt: (() => void) | null = null;

  // Replay recording state
  private replayId: string;
  private recordedChunks: string[] = [];
  private recordedThoughts: ReplayThought[] = [];
  private p1TeamSpecies: string[] = [];
  private p2TeamSpecies: string[] = [];

  constructor(
    params: StartBattleParams,
    onStateChange: (state: BattleViewState) => void,
    onThinkingChange: (side: SideId | null, label: string) => void,
    onVfxEvent?: (event: VfxEvent) => Promise<void> | void,
    onPlaybackStateChange?: (isPlaying: boolean) => void
  ) {
    this.params = params;
    this.replayId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
    this.recordedThoughts.push({
      turn: base.turn,
      side: sideId,
      speaker: bubble.speaker,
      text: bubble.text,
    });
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
      this.p1LastSubmittedReq = this.state.p1Request;
      this.p1LastSubmittedKind = kind;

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

  exportReplay(): BattleReplay | null {
    const protocol = compactProtocol(this.recordedChunks.join('\n'));
    if (!protocol) return null;
    const fmt = FORMAT_OPTIONS.find(f => f.id === this.params.formatId) || FORMAT_OPTIONS[0];
    const p1Species = (this.p1TeamSpecies.length > 0
      ? this.p1TeamSpecies
      : this.state.p1.roster.map(r => r.species)
    ).slice(0, 6);
    const p2Species = (this.p2TeamSpecies.length > 0
      ? this.p2TeamSpecies
      : this.state.p2.roster.map(r => r.species)
    ).slice(0, 6);

    return {
      version: 1,
      format: REPLAY_FILE_FORMAT,
      id: this.replayId,
      createdAt: Date.now(),
      formatId: this.params.formatId,
      formatName: fmt.shortName,
      mode: this.params.mode,
      isDoubles: this.state.isDoubles,
      p1Name: this.state.p1.name,
      p2Name: this.state.p2.name,
      p1Species,
      p2Species,
      winner: this.state.winner || '未分胜负',
      turns: this.state.turn,
      protocol,
      thoughts: [...this.recordedThoughts],
    };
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
    this.p1LastSubmittedReq = null;
    this.p1LastSubmittedKind = null;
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
        if (chunk.trim()) {
          this.recordedChunks.push(chunk);
        }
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
    await executeProtocolBeat(beat, {
      getState: () => this.state,
      setState: next => {
        this.state = next;
        this.onStateChange(next);
      },
      emitVfx: event => this.emitVfx(event),
      sleep: ms => this.sleepInterruptible(ms),
    });
  }

  private async consumeSide(sideId: SideId) {
    if (!this.streams) return;
    const sideStream = sideId === 'p1' ? this.streams.p1 : this.streams.p2;
    let errorRetries = 0;
    try {
      for await (const chunk of sideStream) {
        if (this.aborted) break;
        for (const line of chunk.split('\n')) {
          try {
            if (line.startsWith('|request|')) {
              const rawJson = line.slice('|request|'.length).trim();
              if (!rawJson) continue;
              const req = JSON.parse(rawJson);
              if (Array.isArray(req?.side?.pokemon) && req.side.pokemon.length > 0) {
                const speciesList = req.side.pokemon
                  .map((p: any) => String(p.details || '').split(',')[0].trim())
                  .filter(Boolean);
                if (sideId === 'p1' && this.p1TeamSpecies.length === 0) {
                  this.p1TeamSpecies = speciesList;
                } else if (sideId === 'p2' && this.p2TeamSpecies.length === 0) {
                  this.p2TeamSpecies = speciesList;
                }
              }
              if (req.wait) continue;
              if (sideId === 'p1') {
                this.p1LastSubmittedReq = null;
                this.p1LastSubmittedKind = null;
              }
              errorRetries = 0;
              await this.handleRequest(sideId, req);
            } else if (line.startsWith('|error|')) {
              if (this.state.ended) continue;
              const errMsg = line.slice('|error|'.length).trim();

              // For [Unavailable choice] (e.g. maybeTrapped / maybeDisabled), Showdown immediately emits an updated |request|.
              // Let the upcoming updated |request| drive the re-selection instead of double-writing.
              if (errMsg.startsWith('[Unavailable choice]')) {
                if (sideId === 'p1' && this.params.mode === 'pve') {
                  if (this.p1LastSubmittedKind === 'preview') this.p1SubmittedPreview = false;
                  else if (this.p1LastSubmittedKind === 'active') {
                    this.p1SubmittedActiveCount = Math.max(0, this.p1SubmittedActiveCount - 1);
                  }
                  this.state = {
                    ...this.state,
                    logs: [
                      ...this.state.logs,
                      {
                        id: Date.now() + Math.floor(Math.random() * 1000),
                        turn: this.state.turn,
                        kind: 'system',
                        text: `⚠️ 当前指令不可用，请重新选择（${errMsg.replace(/^\[Unavailable choice\]\s*/, '')}）`,
                      },
                    ],
                  };
                  this.onStateChange(this.state);
                }
                continue;
              }

              // Human P1 received [Invalid choice]: restore the previous request so the player can re-pick instead of deadlocking!
              if (sideId === 'p1' && this.params.mode === 'pve') {
                const restoreReq = this.state.p1Request || this.p1LastSubmittedReq;
                const restoreKind = this.p1LastSubmittedKind;
                this.p1LastSubmittedReq = null;
                this.p1LastSubmittedKind = null;
                if (restoreKind === 'preview') this.p1SubmittedPreview = false;
                else if (restoreKind === 'active') {
                  this.p1SubmittedActiveCount = Math.max(0, this.p1SubmittedActiveCount - 1);
                }
                if (restoreReq) {
                  this.state = {
                    ...this.state,
                    logs: [
                      ...this.state.logs,
                      {
                        id: Date.now() + Math.floor(Math.random() * 1000),
                        turn: this.state.turn,
                        kind: 'system',
                        text: `⚠️ 指令无效，请重新选择（${errMsg.replace(/^\[Invalid choice\]\s*/, '')}）`,
                      },
                    ],
                  };
                  this.onStateChange(this.state);
                  await this.handleRequest('p1', { ...restoreReq });
                }
                continue;
              }

              // AI side error recovery: try tactical fallback once, then guaranteed legal 'default'
              const currentReq = sideId === 'p1' ? this.state.p1Request : this.state.p2Request;
              if (errorRetries < 2) {
                errorRetries += 1;
                if (errorRetries === 1 && currentReq) {
                  const recovery = chooseTacticalAction(currentReq, this.state, sideId, 'balanced');
                  if (recovery.command) {
                    void sideStream.write(recovery.command);
                    continue;
                  }
                }
                void sideStream.write('default');
              } else {
                void sideStream.write('default');
              }
            }
          } catch (innerErr) {
            // Never allow an unexpected error inside a single line handler to kill the side stream loop
            console.error(`[BattleController] consumeSide(${sideId}) error:`, innerErr);
            if (!this.state.ended && !(sideId === 'p1' && this.params.mode === 'pve')) {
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
