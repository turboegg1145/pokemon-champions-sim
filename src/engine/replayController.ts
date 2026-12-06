import { BattleViewState, ThoughtBubble, applyProtocolChunk, createInitialBattleState } from './battleState';
import { VfxEvent } from './vfxTypes';
import { ProtocolBeat, executeProtocolBeat, splitChunkIntoBeats } from './protocolBeats';
import { BattleReplay, ReplayThought } from './replayStorage';

export interface ReplayProgress {
  currentTurn: number;
  totalTurns: number;
  playing: boolean;
  ended: boolean;
  speed: number;
}

interface TurnSegment {
  turn: number; // 0 = opening/lead, 1..N = numbered turns
  beats: ProtocolBeat[];
}

function buildTurnSegments(protocol: string): TurnSegment[] {
  const allBeats = splitChunkIntoBeats(protocol);
  const segments: TurnSegment[] = [{ turn: 0, beats: [] }];

  for (const beat of allBeats) {
    const first = beat.lines[0] || '';
    if (first.startsWith('|turn|')) {
      const t = parseInt(first.slice(1).split('|')[1] || '0', 10) || segments.length;
      segments.push({ turn: t, beats: [beat] });
    } else {
      segments[segments.length - 1].beats.push(beat);
    }
  }

  return segments;
}

let replayThoughtLogSeq = 1;

function appendReplayThought(state: BattleViewState, t: ReplayThought): BattleViewState {
  const bubble: ThoughtBubble = {
    side: t.side,
    speaker: t.speaker,
    text: t.text,
    turn: t.turn,
    timestamp: Date.now() + replayThoughtLogSeq++,
  };
  return {
    ...state,
    p1Thought: t.side === 'p1' ? bubble : state.p1Thought,
    p2Thought: t.side === 'p2' ? bubble : state.p2Thought,
    logs: [
      ...state.logs,
      {
        id: 900000 + replayThoughtLogSeq++,
        turn: t.turn,
        kind: 'thought',
        side: t.side,
        text: `💭 [${t.speaker}] ${t.text}`,
      },
    ],
  };
}

export class ChampionsReplayController {
  private replay: BattleReplay;
  private segments: TurnSegment[];
  private thoughtsByTurn: Map<number, ReplayThought[]>;
  private state: BattleViewState;
  private onStateChange: (state: BattleViewState) => void;
  private onProgressChange: (progress: ReplayProgress) => void;
  private onVfxEvent?: (event: VfxEvent) => Promise<void> | void;
  private onPlaybackStateChange?: (isPlaying: boolean) => void;

  private segIndex = 0;
  private beatIndex = 0;
  private playing = false;
  private destroyed = false;
  private speed = 1;
  private instantMode = false;
  private skipTurnFlag = false;
  private runToken = 0;
  private activeSleepInterrupt: (() => void) | null = null;

  constructor(
    replay: BattleReplay,
    onStateChange: (state: BattleViewState) => void,
    onProgressChange: (progress: ReplayProgress) => void,
    onVfxEvent?: (event: VfxEvent) => Promise<void> | void,
    onPlaybackStateChange?: (isPlaying: boolean) => void
  ) {
    this.replay = replay;
    this.segments = buildTurnSegments(replay.protocol);
    this.thoughtsByTurn = new Map();
    for (const th of replay.thoughts || []) {
      const list = this.thoughtsByTurn.get(th.turn) || [];
      list.push(th);
      this.thoughtsByTurn.set(th.turn, list);
    }
    this.state = createInitialBattleState(replay.isDoubles, replay.p1Name, replay.p2Name);
    this.onStateChange = onStateChange;
    this.onProgressChange = onProgressChange;
    this.onVfxEvent = onVfxEvent;
    this.onPlaybackStateChange = onPlaybackStateChange;
  }

  getTotalTurns(): number {
    const lastSeg = this.segments[this.segments.length - 1];
    return Math.max(this.replay.turns || 0, lastSeg?.turn || 0);
  }

  private emitProgress() {
    this.onProgressChange({
      currentTurn: this.state.turn,
      totalTurns: this.getTotalTurns(),
      playing: this.playing,
      ended: this.isAtEnd(),
      speed: this.speed,
    });
  }

  private isAtEnd(): boolean {
    return this.segIndex >= this.segments.length;
  }

  private interruptCurrentPlayback() {
    this.runToken += 1;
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

  private sleepInterruptible(ms: number, token: number): Promise<void> {
    const scaled = Math.max(0, Math.round(ms / this.speed));
    if (scaled <= 0 || this.instantMode || this.skipTurnFlag || this.destroyed || token !== this.runToken) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (this.activeSleepInterrupt === done) this.activeSleepInterrupt = null;
        resolve();
      }, scaled);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      this.activeSleepInterrupt = done;
    });
  }

  private async emitVfx(event: VfxEvent, token: number): Promise<void> {
    if (!this.onVfxEvent || this.instantMode || this.skipTurnFlag || this.destroyed || token !== this.runToken) {
      return;
    }
    try {
      await this.onVfxEvent(event);
    } catch {
      // ignore VFX failure
    }
  }

  start(autoPlay = true) {
    this.seekToSegment(0, false);
    if (autoPlay) {
      this.play();
    }
  }

  play() {
    if (this.destroyed) return;
    if (this.isAtEnd()) {
      this.seekToSegment(0, false);
    }
    if (this.playing) return;
    this.playing = true;
    this.emitProgress();
    void this.runLoop(++this.runToken);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.interruptCurrentPlayback();
    this.onPlaybackStateChange?.(false);
    this.emitProgress();
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  restart() {
    this.seekToSegment(0, true);
  }

  setSpeed(speed: number) {
    this.speed = Math.max(0.5, Math.min(3, speed));
    this.emitProgress();
  }

  setInstantMode(instant: boolean) {
    this.instantMode = instant;
    if (instant && this.playing) {
      this.skipCurrentTurn();
    }
  }

  skipCurrentTurn() {
    if (this.destroyed || this.isAtEnd()) return;
    this.skipTurnFlag = true;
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

  /**
   * Synchronously rebuild state up to the start of a target turn segment (0 = opening,
   * 1..N = turn 1..N, segments.length = final ended state).
   */
  seekToTurn(turnNumber: number, resumePlay?: boolean) {
    if (this.destroyed) return;
    if (turnNumber <= 0) {
      this.seekToSegment(0, resumePlay);
      return;
    }
    const maxTurn = this.getTotalTurns();
    if (turnNumber > maxTurn) {
      this.seekToSegment(this.segments.length, false);
      return;
    }
    const idx = this.segments.findIndex(s => s.turn === turnNumber);
    if (idx >= 0) {
      this.seekToSegment(idx, resumePlay);
    } else {
      // Fallback: find closest segment whose turn >= turnNumber
      const near = this.segments.findIndex(s => s.turn >= turnNumber);
      this.seekToSegment(near >= 0 ? near : this.segments.length, resumePlay);
    }
  }

  seekToEnd() {
    this.seekToSegment(this.segments.length, false);
  }

  prevTurn() {
    if (this.destroyed) return;
    const targetSeg = Math.max(0, this.beatIndex > 1 ? this.segIndex : this.segIndex - 1);
    this.seekToSegment(targetSeg, false);
  }

  nextTurn() {
    if (this.destroyed) return;
    if (this.isAtEnd()) return;
    const targetSeg = Math.min(this.segments.length, this.segIndex + 1);
    this.seekToSegment(targetSeg, false);
  }

  private seekToSegment(targetSegIndex: number, resumePlay?: boolean) {
    const wasPlaying = this.playing;
    this.playing = false;
    this.skipTurnFlag = false;
    this.interruptCurrentPlayback();
    this.onPlaybackStateChange?.(false);

    const clamped = Math.max(0, Math.min(this.segments.length, targetSegIndex));
    let nextState = createInitialBattleState(this.replay.isDoubles, this.replay.p1Name, this.replay.p2Name);

    for (let s = 0; s < clamped; s++) {
      const seg = this.segments[s];
      const mergedLines = seg.beats.flatMap(b => b.lines).join('\n');
      if (mergedLines) {
        nextState = applyProtocolChunk(nextState, mergedLines);
      }
      const turnThoughts = this.thoughtsByTurn.get(seg.turn);
      if (turnThoughts) {
        for (const th of turnThoughts) {
          nextState = appendReplayThought(nextState, th);
        }
      }
    }

    // When seeking to a numbered turn (>0) before end, apply its |turn|X header so HUD displays Turn X immediately
    let startBeatIdx = 0;
    if (clamped > 0 && clamped < this.segments.length) {
      const firstBeat = this.segments[clamped].beats[0];
      if (firstBeat && firstBeat.lines[0]?.startsWith('|turn|')) {
        nextState = applyProtocolChunk(nextState, firstBeat.lines.join('\n'));
        startBeatIdx = 1;
      }
      const turnThoughts = this.thoughtsByTurn.get(this.segments[clamped].turn);
      if (turnThoughts) {
        for (const th of turnThoughts) {
          nextState = appendReplayThought(nextState, th);
        }
      }
    }

    this.segIndex = clamped;
    this.beatIndex = startBeatIdx;
    this.state = nextState;
    this.onStateChange(this.state);
    this.emitProgress();

    const shouldPlay = resumePlay ?? wasPlaying;
    if (shouldPlay && !this.isAtEnd()) {
      this.play();
    }
  }

  private async runLoop(token: number) {
    this.onPlaybackStateChange?.(!this.instantMode && Boolean(this.onVfxEvent));
    try {
      while (!this.destroyed && this.playing && token === this.runToken && this.segIndex < this.segments.length) {
        const seg = this.segments[this.segIndex];

        // Emit recorded thoughts when entering a turn from beat 0
        if (this.beatIndex === 0) {
          const turnThoughts = this.thoughtsByTurn.get(seg.turn);
          if (turnThoughts && turnThoughts.length > 0) {
            let updated = this.state;
            for (const th of turnThoughts) {
              updated = appendReplayThought(updated, th);
            }
            this.state = updated;
            this.onStateChange(this.state);
          }
        }

        while (
          !this.destroyed &&
          this.playing &&
          token === this.runToken &&
          this.beatIndex < seg.beats.length
        ) {
          // Fast-forward remaining beats of current turn when Skip or Instant mode is active
          if (this.skipTurnFlag || this.instantMode || !this.onVfxEvent) {
            const restLines = seg.beats
              .slice(this.beatIndex)
              .flatMap(b => b.lines)
              .join('\n');
            if (restLines) {
              this.state = applyProtocolChunk(this.state, restLines);
              this.onStateChange(this.state);
            }
            this.beatIndex = seg.beats.length;
            this.skipTurnFlag = false;
            this.emitProgress();
            if (this.instantMode) {
              await this.sleepInterruptible(320, token);
            }
            break;
          }

          const beat = seg.beats[this.beatIndex];
          this.beatIndex += 1;

          if (beat.instant) {
            this.state = applyProtocolChunk(this.state, beat.lines.join('\n'));
            this.onStateChange(this.state);
            continue;
          }

          await executeProtocolBeat(beat, {
            getState: () => this.state,
            setState: next => {
              this.state = next;
              this.onStateChange(next);
            },
            emitVfx: ev => this.emitVfx(ev, token),
            sleep: ms => this.sleepInterruptible(ms, token),
          });

          if (this.destroyed || !this.playing || token !== this.runToken) return;
          this.emitProgress();
        }

        if (this.destroyed || !this.playing || token !== this.runToken) return;

        this.segIndex += 1;
        this.beatIndex = 0;
        this.skipTurnFlag = false;
        this.emitProgress();

        // Brief breathing pause between turns
        if (this.segIndex < this.segments.length && !this.instantMode) {
          await this.sleepInterruptible(260, token);
        }
      }
    } finally {
      if (token === this.runToken) {
        if (this.isAtEnd()) {
          this.playing = false;
        }
        this.onPlaybackStateChange?.(false);
        this.emitProgress();
      }
    }
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    this.interruptCurrentPlayback();
    this.onPlaybackStateChange?.(false);
  }
}
