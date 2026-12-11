import { BattleEffects, BattleOtherAnims, BattleStatusAnims } from '../vendor/ps-anim/battle-effects-data';
import { BattleMoveAnims } from '../vendor/ps-anim/battle-move-anims';
import { ScenePos, SlotRef, SpriteData } from './vfxTypes';

type EasingFn = (t: number) => number;

const EASINGS: Record<string, EasingFn> = {
  linear: t => t,
  swing: t => 0.5 - Math.cos(t * Math.PI) / 2,
  ballisticUp: t => -3 * t * t + 4 * t,
  ballisticDown: t => {
    const u = 1 - t;
    return 1 - (-3 * u * u + 4 * u);
  },
  quadUp: t => {
    const u = 1 - t;
    return 1 - u * u;
  },
  quadDown: t => t * t,
};

interface ComputedPos {
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  display?: string;
}

interface TweenStep {
  type: 'delay' | 'css' | 'tween';
  duration: number;
  props?: Record<string, any>;
  easings?: Record<string, EasingFn>;
}

function getEasing(name?: string): EasingFn {
  if (!name) return EASINGS.linear;
  return EASINGS[name] || EASINGS.linear;
}

/**
 * Exact Pokémon Showdown 640x360 pseudo-3D slot coordinates.
 * BattleStage renders Pokémon slots at the exact matching screen positions!
 */
export function getSlotSceneCoords(isDoubles: boolean, ref: SlotRef): {
  x: number;
  y: number;
  z: number;
  isFrontSprite: boolean;
} {
  const isEnemy = ref.side === 'p2';
  const z = isEnemy ? 200 : 0;
  let x = 0;
  if (isDoubles) {
    // Ally left=-60, right=+60; Enemy left=-60, right=+60 (mapped via pos() onto 640x360)
    x = ref.slot === 0 ? -60 : 60;
  }
  return { x, y: 0, z, isFrontSprite: isEnemy };
}

/**
 * Exact screen coordinates (in 640x360 space) for a slot's center — used by BattleStage CSS layout.
 */
export function getSlotScreenPercent(isDoubles: boolean, ref: SlotRef): { leftPct: number; topPct: number } {
  const c = getSlotSceneCoords(isDoubles, ref);
  const scale = 1.5 - 0.5 * (c.z / 200);
  const left = 210 + (410 - 190) * (c.z / 200) + Math.floor(c.x * scale);
  const top = 245 + (135 - 245) * (c.z / 200) - Math.floor(c.y * scale);
  return {
    leftPct: Number(((left / 640) * 100).toFixed(2)),
    topPct: Number(((top / 360) * 100).toFixed(2)),
  };
}

class EffectHandle {
  el: HTMLElement;
  steps: TweenStep[] = [];
  private current: Record<string, number> = { left: 0, top: 0, width: 0, height: 0, opacity: 1 };
  private isBgTarget: boolean;
  private isSpriteTarget: boolean;

  constructor(el: HTMLElement, isBgTarget = false, isSpriteTarget = false) {
    this.el = el;
    this.isBgTarget = isBgTarget;
    this.isSpriteTarget = isSpriteTarget;
  }

  queue() {
    return this.steps;
  }

  css(props: Record<string, any>) {
    // Sprite targets must NEVER write raw left/top/width/height onto the relative-positioned <img>;
    // always queue as a step so advanceItem routes through applySpriteValues (transform + opacity only).
    if (!this.isSpriteTarget && this.steps.length === 0) {
      this.applyImmediateCss(props);
    } else {
      this.steps.push({ type: 'css', duration: 0, props });
    }
    return this;
  }

  delay(ms: number) {
    if (ms > 0) {
      this.steps.push({ type: 'delay', duration: ms });
    }
    return this;
  }

  animate(props: Record<string, any>, duration = 400) {
    const numericProps: Record<string, number> = {};
    const easings: Record<string, EasingFn> = {};
    for (const [k, v] of Object.entries(props || {})) {
      if (Array.isArray(v)) {
        const num = Number(v[0]);
        if (Number.isFinite(num)) {
          numericProps[k] = num;
          easings[k] = getEasing(String(v[1] || 'linear'));
        }
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        numericProps[k] = v;
        easings[k] = EASINGS.swing;
      } else if (typeof v === 'string') {
        const parsed = parseFloat(v);
        if (Number.isFinite(parsed)) {
          numericProps[k] = parsed;
          easings[k] = EASINGS.swing;
        }
      }
    }
    this.steps.push({
      type: 'tween',
      duration: Math.max(1, duration),
      props: numericProps,
      easings,
    });
    return this;
  }

  applyImmediateCss(props: Record<string, any>) {
    if (this.isSpriteTarget) return;
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null) continue;
      if (k === 'left' || k === 'top' || k === 'width' || k === 'height') {
        const num = typeof v === 'number' ? v : parseFloat(String(v));
        if (Number.isFinite(num)) {
          this.current[k] = num;
          if (this.isBgTarget) {
            this.el.style.transform = `translate(${this.current.left || 0}px, ${this.current.top || 0}px)`;
          } else {
            this.el.style[k] = `${num}px`;
          }
        }
      } else if (k === 'opacity') {
        const num = Number(v);
        if (Number.isFinite(num)) {
          this.current.opacity = num;
          this.el.style.opacity = String(num);
        }
      } else {
        (this.el.style as any)[k] = String(v);
      }
    }
  }

  getCurrentValues() {
    return this.current;
  }
}

class SpriteProxy {
  x: number;
  y: number;
  z: number;
  isFrontSprite: boolean;
  isMissedPokemon = false;
  sp: SpriteData = { w: 96, h: 96, y: 0 };
  private scene: PsVfxScene;
  private domEl: HTMLElement | null;
  private restPos: ComputedPos;
  private handle: EffectHandle | null = null;
  private lastLoc: ScenePos;

  constructor(
    scene: PsVfxScene,
    coords: { x: number; y: number; z: number; isFrontSprite: boolean },
    domEl: HTMLElement | null
  ) {
    this.scene = scene;
    this.x = coords.x;
    this.y = coords.y;
    this.z = coords.z;
    this.isFrontSprite = coords.isFrontSprite;
    this.domEl = domEl;
    this.lastLoc = { x: this.x, y: this.y, z: this.z, scale: 1, opacity: 1 };
    this.restPos = scene.pos(this.lastLoc, this.sp);
  }

  behindx(offset: number) {
    return this.x + (this.isFrontSprite ? 1 : -1) * offset;
  }
  behindy(offset: number) {
    return this.y + (this.isFrontSprite ? -1 : 1) * offset;
  }
  leftof(offset: number) {
    return this.x + (this.isFrontSprite ? 1 : -1) * offset;
  }
  behind(offset: number) {
    return this.z + (this.isFrontSprite ? 1 : -1) * offset;
  }

  delay(ms: number) {
    if (!this.domEl) return this;
    this.ensureHandle();
    this.handle!.delay(ms);
    return this;
  }

  anim(end: ScenePos, transition?: string) {
    if (!this.domEl) return this;
    this.ensureHandle();
    const target: ScenePos = {
      x: this.x,
      y: this.y,
      z: this.z,
      scale: 1,
      opacity: 1,
      time: 400,
      ...end,
    };
    const posT = this.scene.posT(target, this.sp, transition, this.lastLoc);
    this.lastLoc = target;
    const dur = Math.max(0, target.time ?? 400);
    if (dur === 0) {
      const p = this.scene.pos(target, this.sp);
      this.handle!.css(p);
    } else {
      this.handle!.animate(posT, dur);
    }
    return this;
  }

  private ensureHandle() {
    if (!this.handle && this.domEl) {
      this.handle = new EffectHandle(this.domEl, false, true);
      // Seed handle's starting coordinates with our resting computed position
      const cur = this.handle.getCurrentValues();
      cur.left = this.restPos.left;
      cur.top = this.restPos.top;
      cur.width = this.restPos.width;
      cur.height = this.restPos.height;
      cur.opacity = 1;
      this.scene.registerSpriteHandle(this.handle, this.domEl, this.restPos, !this.isFrontSprite);
    }
  }
}

interface RunningAnim {
  handle: EffectHandle;
  stepIdx: number;
  stepElapsed: number;
  startVals: Record<string, number> | null;
  removeOnDone: boolean;
  spriteMeta?: {
    domEl: HTMLElement;
    rest: ComputedPos;
    flipX: boolean;
  };
  isBg?: boolean;
}

/**
 * Zero-jQuery Pokémon Showdown 640x360 VFX Runtime.
 * Runs all 1,800 official BattleMoveAnims + BattleOtherAnims + BattleStatusAnims at 60fps.
 */
export class PsVfxScene {
  private fxLayer: HTMLElement;
  private bgEffectLayer: HTMLElement;
  private backdropEl: HTMLElement | null;
  private slotElements: Map<string, HTMLElement>;
  private isDoubles = false;

  timeOffset = 0;
  acceleration = 1;
  private minWaitMs = 0;

  battle = {
    mySide: { x: 0, y: 0, z: 0 },
    farSide: { x: 0, y: 0, z: 200 },
  };

  $bg: EffectHandle;

  private activeHandles: RunningAnim[] = [];
  private rafId: number | null = null;
  private lastTick = 0;
  private finishResolvers: (() => void)[] = [];
  private activeBgHandles: EffectHandle[] = [];

  constructor(
    fxLayer: HTMLElement,
    bgEffectLayer: HTMLElement,
    backdropEl: HTMLElement | null,
    slotElements: Map<string, HTMLElement>
  ) {
    this.fxLayer = fxLayer;
    this.bgEffectLayer = bgEffectLayer;
    this.backdropEl = backdropEl;
    this.slotElements = slotElements;
    this.$bg = new EffectHandle(backdropEl || fxLayer, true);
  }

  setDoubles(isDoubles: boolean) {
    this.isDoubles = isDoubles;
  }

  setAcceleration(accel: number) {
    this.acceleration = Math.max(0.5, Math.min(4, accel));
  }

  wait(time: number) {
    this.timeOffset += time;
    this.minWaitMs = Math.max(this.minWaitMs, this.timeOffset);
  }

  pos(loc: ScenePos, obj: SpriteData): ComputedPos {
    const merged = {
      x: 0,
      y: 0,
      z: 0,
      scale: 1,
      opacity: 1,
      ...loc,
    };
    const xscale = merged.xscale ?? merged.scale ?? 1;
    const yscale = merged.yscale ?? merged.scale ?? 1;

    let left = 210;
    let top = 245;
    let scale = obj.gen === 5 ? 2.0 - merged.z / 200 : 1.5 - 0.5 * (merged.z / 200);
    if (scale < 0.1) scale = 0.1;

    left += (410 - 190) * (merged.z / 200);
    top += (135 - 245) * (merged.z / 200);
    left += Math.floor(merged.x * scale);
    top -= Math.floor(merged.y * scale);
    const width = Math.floor((obj.w || 64) * scale * xscale);
    const height = Math.floor((obj.h || 64) * scale * yscale);
    const hoffset = Math.floor(((obj.h || 64) - (obj.y || 0) * 2) * scale * yscale);
    left -= Math.floor(width / 2);
    top -= Math.floor(hoffset / 2);

    const out: ComputedPos = {
      left,
      top,
      width,
      height,
      opacity: merged.opacity ?? 1,
    };
    if (merged.display) out.display = merged.display;
    return out;
  }

  posT(loc: ScenePos, obj: SpriteData, transition?: string, oldLoc?: ScenePos): Record<string, any> {
    const pos = this.pos(loc, obj);
    const oldPos = oldLoc ? this.pos(oldLoc, obj) : null;
    const map = {
      left: 'linear',
      top: 'linear',
      width: 'linear',
      height: 'linear',
      opacity: 'linear',
    };

    if (transition === 'ballistic' && oldPos) {
      map.top = pos.top < oldPos.top ? 'ballisticUp' : 'ballisticDown';
    } else if (transition === 'ballisticUnder' && oldPos) {
      map.top = pos.top < oldPos.top ? 'ballisticDown' : 'ballisticUp';
    } else if (transition === 'ballistic2' && oldPos) {
      map.top = pos.top < oldPos.top ? 'quadUp' : 'quadDown';
    } else if (transition === 'ballistic2Back') {
      map.top = (loc.z || 0) > 0 ? 'quadUp' : 'quadDown';
    } else if (transition === 'ballistic2Under' && oldPos) {
      map.top = pos.top < oldPos.top ? 'quadDown' : 'quadUp';
    } else if (transition === 'ballisticUp') {
      map.top = 'ballisticUp';
    } else if (transition === 'ballisticDown') {
      map.top = 'ballisticDown';
    } else if (transition === 'swing') {
      map.left = map.top = map.width = map.height = 'swing';
    } else if (transition === 'accel') {
      map.left = map.top = map.width = map.height = 'quadDown';
    } else if (transition === 'decel') {
      map.left = map.top = map.width = map.height = 'quadUp';
    }

    return {
      left: [pos.left, map.left],
      top: [pos.top, map.top],
      width: [pos.width, map.width],
      height: [pos.height, map.height],
      opacity: [pos.opacity, map.opacity],
    };
  }

  showEffect(
    effect: string | SpriteData,
    start: ScenePos,
    end: ScenePos,
    transition?: string,
    after?: string,
    additionalCss?: Record<string, any>
  ) {
    const sp: SpriteData =
      typeof effect === 'string'
        ? BattleEffects[effect] || BattleEffects.hitmark || { url: './fx/hitmark.png', w: 64, h: 64 }
        : effect;

    const img = document.createElement('img');
    img.src = sp.url || './fx/hitmark.png';
    img.alt = '';
    img.draggable = false;
    img.style.position = 'absolute';
    img.style.display = 'block';
    img.style.pointerEvents = 'none';
    img.style.willChange = 'left, top, width, height, opacity';
    if (additionalCss) {
      for (const [k, v] of Object.entries(additionalCss)) {
        (img.style as any)[k] = String(v);
      }
    }
    this.fxLayer.appendChild(img);

    const handle = new EffectHandle(img, false);
    this.activeHandles.push({
      handle,
      stepIdx: 0,
      stepElapsed: 0,
      startVals: null,
      removeOnDone: true,
    });

    return this.animateEffect(handle, sp, start, end, transition, after);
  }

  animateEffect(
    handle: EffectHandle,
    effect: string | SpriteData,
    start: ScenePos,
    end: ScenePos,
    transition?: string,
    after?: string
  ) {
    const sp: SpriteData =
      typeof effect === 'string'
        ? BattleEffects[effect] || BattleEffects.hitmark || { url: './fx/hitmark.png', w: 64, h: 64 }
        : effect;

    const s: ScenePos = { ...start };
    const e: ScenePos = { ...end };
    if (!s.time) s.time = 0;
    if (!e.time) e.time = s.time + 500;
    s.time += this.timeOffset;
    e.time += this.timeOffset;
    if (e.scale === undefined && s.scale !== undefined) e.scale = s.scale;
    if (e.xscale === undefined && s.xscale !== undefined) e.xscale = s.xscale;
    if (e.yscale === undefined && s.yscale !== undefined) e.yscale = s.yscale;
    const mergedEnd: ScenePos = { ...s, ...e };

    const startpos = this.pos(s, sp);
    const endpos = this.posT(mergedEnd, sp, transition, s);

    if (s.time > 0 && handle.steps.length === 0) {
      handle.css({ ...startpos, opacity: 0 });
      handle.delay(s.time);
      handle.css({ opacity: startpos.opacity });
    } else if (handle.steps.length > 0) {
      handle.css(startpos);
    } else {
      handle.css(startpos);
    }

    handle.animate(endpos, Math.max(16, (mergedEnd.time || 500) - s.time));

    if (after === 'fade') {
      handle.animate({ opacity: 0 }, 110);
    } else if (after === 'explode') {
      const exp: ScenePos = { ...mergedEnd, opacity: 0 };
      if (exp.scale) exp.scale *= 3;
      if (exp.xscale) exp.xscale *= 3;
      if (exp.yscale) exp.yscale *= 3;
      handle.animate(this.pos(exp, sp), 200);
    }

    return handle;
  }

  backgroundEffect(bg: string, duration: number, opacity = 1, delay = 0) {
    const div = document.createElement('div');
    div.className = 'ps-bg-fx-overlay';
    div.style.background = bg;
    div.style.backgroundSize = 'cover';
    div.style.backgroundPosition = 'center';
    div.style.opacity = '0';
    this.bgEffectLayer.appendChild(div);

    const handle = new EffectHandle(div, false);
    if (delay > 0) handle.delay(delay);
    handle.animate({ opacity }, 220);
    if (duration > 240) handle.delay(duration - 240);
    handle.animate({ opacity: 0 }, 220);

    this.activeHandles.push({
      handle,
      stepIdx: 0,
      stepElapsed: 0,
      startVals: null,
      removeOnDone: true,
    });
  }

  registerSpriteHandle(handle: EffectHandle, domEl: HTMLElement, rest: ComputedPos, flipX: boolean) {
    this.activeHandles.push({
      handle,
      stepIdx: 0,
      stepElapsed: 0,
      startVals: null,
      removeOnDone: false,
      spriteMeta: { domEl, rest, flipX },
    });
  }

  private makeSprite(ref: SlotRef): SpriteProxy {
    const key = `${ref.side}-${ref.slot}`;
    const domEl = this.slotElements.get(key) || null;
    const coords = getSlotSceneCoords(this.isDoubles, ref);
    return new SpriteProxy(this, coords, domEl);
  }

  private getDefaultDefender(attacker: SlotRef): SlotRef {
    return { side: attacker.side === 'p1' ? 'p2' : 'p1', slot: 0 };
  }

  private prepareRun() {
    this.timeOffset = 0;
    this.minWaitMs = 0;
    this.$bg = new EffectHandle(this.backdropEl || this.fxLayer, true);
    this.activeBgHandles = [this.$bg];
  }

  private runAndAwait(maxCapMs = 1750): Promise<void> {
    // Attach $bg shake handle if any move queued steps on scene.$bg
    for (const bgH of this.activeBgHandles) {
      if (bgH.steps.length > 0 && this.backdropEl) {
        this.activeHandles.push({
          handle: bgH,
          stepIdx: 0,
          stepElapsed: 0,
          startVals: null,
          removeOnDone: false,
          isBg: true,
        });
      }
    }

    if (this.activeHandles.length === 0 && this.minWaitMs <= 0) {
      return Promise.resolve();
    }

    return new Promise<void>(resolve => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        clearTimeout(capTimer);
        resolve();
      };

      // Safety cap so ultra-long multi-second cinematic scripts never block turn pacing
      const capped = Math.max(180, Math.round(maxCapMs / this.acceleration));
      const capTimer = setTimeout(() => {
        this.finishRunningSilently();
        done();
      }, capped);

      this.finishResolvers.push(done);
      this.startLoop();
    });
  }

  async playMove(
    moveId: string,
    category: 'Physical' | 'Special' | 'Status',
    attackerRef: SlotRef,
    targetRef?: SlotRef | null
  ): Promise<void> {
    this.prepareRun();
    const attacker = this.makeSprite(attackerRef);
    const defender = this.makeSprite(targetRef || this.getDefaultDefender(attackerRef));

    let entry = (BattleMoveAnims as Record<string, any>)[moveId];
    if (!entry || typeof entry.anim !== 'function') {
      if (category === 'Status') {
        entry = (BattleOtherAnims as Record<string, any>).selfstatus;
      } else if (category === 'Special') {
        entry = (BattleOtherAnims as Record<string, any>).fastanimspecial;
      } else {
        entry = (BattleMoveAnims as Record<string, any>).tackle || (BattleOtherAnims as Record<string, any>).contactattack;
      }
    }

    try {
      entry?.anim(this, [attacker, defender]);
    } catch {
      // Never let a single exotic move script interrupt the battle
      try {
        (BattleOtherAnims as Record<string, any>).contactattack?.anim(this, [attacker, defender]);
      } catch {
        // ignore
      }
    }

    await this.runAndAwait(1700);
  }

  async playPrepare(
    moveId: string,
    attackerRef: SlotRef,
    targetRef?: SlotRef | null
  ): Promise<void> {
    this.prepareRun();
    const attacker = this.makeSprite(attackerRef);
    const defender = this.makeSprite(targetRef || this.getDefaultDefender(attackerRef));

    const entry = (BattleMoveAnims as Record<string, any>)[moveId];
    const prepareFn =
      typeof entry?.prepareAnim === 'function'
        ? entry.prepareAnim
        : (BattleOtherAnims as Record<string, any>).chargestatus?.anim;

    try {
      prepareFn?.(this, [attacker, defender]);
    } catch {
      // Never let an exotic prepare script interrupt the battle
    }

    await this.runAndAwait(850);
  }

  async playMega(targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    try {
      (BattleOtherAnims as Record<string, any>).megaevo?.anim(this, [mon]);
    } catch {
      // ignore
    }
    await this.runAndAwait(1350);
  }

  async playStatus(status: string, targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    const key = status === 'tox' ? 'psn' : status;
    const entry = (BattleStatusAnims as Record<string, any>)[key];
    if (!entry) return;
    try {
      entry.anim(this, [mon]);
    } catch {
      // ignore
    }
    await this.runAndAwait(850);
  }

  async playHeal(targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    try {
      (BattleOtherAnims as Record<string, any>).heal?.anim(this, [mon]);
    } catch {
      // ignore
    }
    await this.runAndAwait(750);
  }

  async playSwitchIn(targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    const startX = mon.isFrontSprite ? mon.x + 150 : mon.x - 150;
    this.showEffect(
      'pokeball',
      { x: startX, y: mon.y + 70, z: mon.z, scale: 0.7, opacity: 1 },
      { x: mon.x, y: mon.y + 10, z: mon.z, scale: 0.8, opacity: 1, time: 260 },
      'ballistic2',
      'explode'
    );
    mon.anim({ scale: 0.25, opacity: 0.2, time: 0 }).delay(170).anim({ scale: 1, opacity: 1, time: 220 }, 'decel');
    await this.runAndAwait(520);
  }

  async playBoost(targetRef: SlotRef, isUp: boolean): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    const fxKey = isUp ? 'shine' : 'purplewisp';
    for (let i = 0; i < 3; i++) {
      const dx = (i - 1) * 26;
      const startY = isUp ? mon.y - 25 : mon.y + 45;
      const endY = isUp ? mon.y + 55 : mon.y - 25;
      this.showEffect(
        fxKey,
        { x: mon.x + dx, y: startY, z: mon.z, scale: 0.45, opacity: 0.85, time: i * 70 },
        { x: mon.x + dx, y: endY, z: mon.z, scale: 0.65, opacity: 0, time: i * 70 + 340 },
        'decel'
      );
    }
    await this.runAndAwait(520);
  }

  async playHit(targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    this.showEffect(
      'hitmark',
      { x: mon.x, y: mon.y + 10, z: mon.z, scale: 0.5, opacity: 1 },
      { x: mon.x, y: mon.y + 10, z: mon.z, scale: 1.15, opacity: 0, time: 220 },
      'decel'
    );
    mon
      .anim({ x: mon.x + 12, opacity: 0.4, time: 65 })
      .anim({ x: mon.x - 12, opacity: 1, time: 65 })
      .anim({ x: mon.x + 8, opacity: 0.5, time: 60 })
      .anim({ x: mon.x, opacity: 1, time: 70 });
    await this.runAndAwait(340);
  }

  async playFaint(targetRef: SlotRef): Promise<void> {
    this.prepareRun();
    const mon = this.makeSprite(targetRef);
    mon.anim({ y: mon.y - 75, opacity: 0, time: 340 }, 'accel');
    await this.runAndAwait(420);
  }

  skipAll() {
    this.finishRunningSilently();
    const resolvers = this.finishResolvers.splice(0);
    for (const r of resolvers) r();
  }

  destroy() {
    this.skipAll();
  }

  private resetSpriteDom(el: HTMLElement) {
    el.style.transform = '';
    el.style.opacity = '';
    el.style.left = '';
    el.style.top = '';
    el.style.width = '';
    el.style.height = '';
  }

  private finishRunningSilently() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const item of this.activeHandles) {
      if (item.removeOnDone) {
        item.handle.el.remove();
      } else if (item.spriteMeta) {
        this.resetSpriteDom(item.spriteMeta.domEl);
      } else if (item.isBg && this.backdropEl) {
        this.backdropEl.style.transform = '';
      }
    }
    this.activeHandles = [];
    this.fxLayer.innerHTML = '';
    this.bgEffectLayer.innerHTML = '';
    if (this.backdropEl) this.backdropEl.style.transform = '';
  }

  private startLoop() {
    if (this.rafId !== null) return;
    this.lastTick = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - this.lastTick)) * this.acceleration;
      this.lastTick = now;

      let remaining = 0;
      for (let i = this.activeHandles.length - 1; i >= 0; i--) {
        const item = this.activeHandles[i];
        const done = this.advanceItem(item, dt);
        if (done) {
          if (item.removeOnDone) {
            item.handle.el.remove();
          } else if (item.spriteMeta) {
            this.resetSpriteDom(item.spriteMeta.domEl);
          } else if (item.isBg && this.backdropEl) {
            this.backdropEl.style.transform = '';
          }
          this.activeHandles.splice(i, 1);
        } else {
          remaining++;
        }
      }

      if (remaining > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
        const resolvers = this.finishResolvers.splice(0);
        for (const r of resolvers) r();
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private advanceItem(item: RunningAnim, dt: number): boolean {
    let budget = dt;
    while (item.stepIdx < item.handle.steps.length) {
      const step = item.handle.steps[item.stepIdx];
      if (step.type === 'css') {
        if (item.spriteMeta) {
          this.applySpriteValues(item.spriteMeta, item.handle.getCurrentValues(), step.props || {});
        } else {
          item.handle.applyImmediateCss(step.props || {});
        }
        item.stepIdx++;
        item.stepElapsed = 0;
        item.startVals = null;
        continue;
      }

      if (step.type === 'delay') {
        const left = step.duration - item.stepElapsed;
        if (budget >= left) {
          budget -= left;
          item.stepIdx++;
          item.stepElapsed = 0;
          continue;
        } else {
          item.stepElapsed += budget;
          return false;
        }
      }

      // Tween step
      if (!item.startVals) {
        item.startVals = { ...item.handle.getCurrentValues() };
      }
      item.stepElapsed += budget;
      const rawT = Math.min(1, item.stepElapsed / step.duration);
      const interpolated: Record<string, number> = {};
      for (const [k, targetVal] of Object.entries(step.props || {})) {
        const startVal = item.startVals[k] ?? (k === 'opacity' ? 1 : 0);
        const ease = step.easings?.[k] || EASINGS.linear;
        interpolated[k] = startVal + (targetVal - startVal) * ease(rawT);
      }

      if (item.spriteMeta) {
        this.applySpriteValues(item.spriteMeta, item.handle.getCurrentValues(), interpolated);
      } else {
        item.handle.applyImmediateCss(interpolated);
      }

      if (rawT >= 1) {
        budget = Math.max(0, item.stepElapsed - step.duration);
        item.stepIdx++;
        item.stepElapsed = 0;
        item.startVals = null;
      } else {
        return false;
      }
    }
    return true;
  }

  private applySpriteValues(
    meta: { domEl: HTMLElement; rest: ComputedPos; flipX: boolean },
    cur: Record<string, number>,
    vals: Record<string, any>
  ) {
    for (const [k, v] of Object.entries(vals)) {
      if (typeof v === 'number' && Number.isFinite(v)) cur[k] = v;
    }
    const restCx = meta.rest.left + meta.rest.width / 2;
    const restCy = meta.rest.top + meta.rest.height / 2;
    const curW = cur.width || meta.rest.width || 96;
    const curH = cur.height || meta.rest.height || 96;
    const curCx = (cur.left ?? meta.rest.left) + curW / 2;
    const curCy = (cur.top ?? meta.rest.top) + curH / 2;
    const dx = curCx - restCx;
    const dy = curCy - restCy;
    const sx = Math.max(0.1, Math.min(2.5, curW / (meta.rest.width || 96)));
    const sy = Math.max(0.1, Math.min(2.5, curH / (meta.rest.height || 96)));
    const flip = meta.flipX ? -1 : 1;

    meta.domEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scaleX(${(sx * flip).toFixed(3)}) scaleY(${sy.toFixed(3)})`;
    if (cur.opacity !== undefined) {
      meta.domEl.style.opacity = String(Math.max(0, Math.min(1, cur.opacity)));
    }
  }
}
