import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActiveMon, BattleViewState, RosterMon, SideId, parseCondition } from '../engine/battleState';
import { STAT_ZH, STATUS_ZH, TYPE_COLORS, TYPE_ZH, getSpriteUrl, getZhSpecies, toID } from '../engine/psBridge';
import { PsVfxScene, getSlotScreenPercent } from '../engine/vfxEngine';
import { FloatingCallout, VfxEvent } from '../engine/vfxTypes';
import { TooltipTarget } from './PokemonTooltip';

export interface BattleStageHandle {
  handleVfxEvent: (event: VfxEvent) => Promise<void>;
  setAcceleration: (accel: number) => void;
  skipAll: () => void;
}

interface BattleStageProps {
  state: BattleViewState;
  thinkingSide: 'p1' | 'p2' | null;
  thinkingLabel: string;
  p1Label: string;
  p2Label: string;
  isPlayingVfx: boolean;
  instantMode: boolean;
  onSkipTurn: () => void;
  onToggleInstantMode: () => void;
  onInspectPokemon: (target: TooltipTarget | null) => void;
}

const DEFAULT_BGS = [
  './bg/bg-meadow.webp',
  './bg/bg-beachshore.webp',
  './bg/bg-river.webp',
  './bg/bg-city.webp',
  './bg/bg-mountain.webp',
];

function boostMultiplier(stage: number): string {
  if (stage > 0) return `${((2 + stage) / 2).toFixed(stage % 2 ? 1 : 0)}x`;
  return `${(2 / (2 - stage)).toFixed(2)}x`;
}

function getHpClass(pct: number): string {
  if (pct > 50) return 'hp-green';
  if (pct > 20) return 'hp-yellow';
  return 'hp-red';
}

interface SidebarSlotItem {
  key: string;
  species: string | null;
  zhName: string;
  fainted: boolean;
  active: boolean;
  status: string;
  dimmed: boolean;
  rosterMon?: RosterMon | null;
  serverMon?: any | null;
}

function buildSidebarSlots(state: BattleViewState, side: SideId): SidebarSlotItem[] {
  const sideState = side === 'p1' ? state.p1 : state.p2;
  const total = Math.max(sideState.teamSize || 6, sideState.roster.length);
  const items: SidebarSlotItem[] = [];

  // For P1, merge private p1Request.side.pokemon so the player always sees all 6 of their own Pokémon sprites!
  if (side === 'p1' && Array.isArray(state.p1Request?.side?.pokemon) && state.p1Request.side.pokemon.length > 0) {
    const reqTeam: any[] = state.p1Request.side.pokemon;
    for (let i = 0; i < reqTeam.length; i++) {
      const p = reqTeam[i];
      const spName = (p.details || '').split(',')[0].trim();
      const cond = parseCondition(p.condition || '100/100');
      const rosterMatch = sideState.roster.find(r => toID(r.species) === toID(spName)) || null;
      items.push({
        key: `p1-s-${i}-${spName}`,
        species: spName,
        zhName: getZhSpecies(spName),
        fainted: cond.fainted,
        active: Boolean(p.active),
        status: cond.status && cond.status !== 'fnt' ? cond.status : '',
        dimmed: false,
        rosterMon: rosterMatch,
        serverMon: p,
      });
    }
    return items;
  }

  // Public roster (P2 always, or P1 in AI 斗蛐蛐 before request)
  for (let i = 0; i < sideState.roster.length; i++) {
    const r = sideState.roster[i];
    const unpickedInPreview =
      !state.inTeamPreview && state.turn > 0 && r.revealed === false && sideState.roster.length > state.previewMaxSize;
    items.push({
      key: `${side}-r-${i}-${r.species}`,
      species: r.species,
      zhName: r.zhName,
      fainted: r.fainted,
      active: r.active,
      status: r.status && r.status !== 'fnt' ? r.status : '',
      dimmed: unpickedInPreview,
      rosterMon: r,
      serverMon: null,
    });
  }

  // Pad remaining unrevealed slots with Pokéballs (e.g. Random Battle before opponent switches all 6 in)
  while (items.length < total) {
    items.push({
      key: `${side}-unk-${items.length}`,
      species: null,
      zhName: '未登场宝可梦',
      fainted: false,
      active: false,
      status: '',
      dimmed: false,
    });
  }

  return items;
}

function ShowdownTeamSidebar({
  state,
  side,
  label,
  onInspect,
}: {
  state: BattleViewState;
  side: SideId;
  label: string;
  onInspect: (target: TooltipTarget | null) => void;
}) {
  const slots = buildSidebarSlots(state, side);
  const isLeft = side === 'p1';

  return (
    <div className={isLeft ? 'ps-leftbar' : 'ps-rightbar'}>
      <div className={`ps-sidebar-trainer ${isLeft ? 'near' : 'far'}`}>
        <strong className="ps-sidebar-name" title={label}>
          {label}
        </strong>
        <div className={`ps-teamicons ${slots.length > 6 ? 'compact-grid' : ''}`}>
          {slots.map(item => {
            if (!item.species) {
              return (
                <span key={item.key} className="ps-teamicon unknown" title="未登场宝可梦">
                  <img src="./fx/pokeball.png" alt="未登场" className="ps-pokeball-icon" />
                </span>
              );
            }
            const statusColor = item.status ? STATUS_ZH[item.status]?.color : undefined;
            const triggerInspect = (el: HTMLElement) => {
              const rect = el.getBoundingClientRect();
              onInspect({
                side,
                species: item.species!,
                rosterMon: item.rosterMon,
                serverMon: item.serverMon,
                anchorX: rect.left + rect.width / 2,
                anchorY: isLeft ? rect.top : rect.bottom,
              });
            };
            return (
              <span
                key={item.key}
                className={`ps-teamicon ${item.fainted ? 'fainted' : ''} ${item.active ? 'active' : ''} ${item.dimmed ? 'dimmed' : ''}`}
                onMouseEnter={e => triggerInspect(e.currentTarget)}
                onMouseLeave={() => onInspect(null)}
                onClick={e => {
                  e.stopPropagation();
                  triggerInspect(e.currentTarget);
                }}
              >
                <img
                  src={getSpriteUrl(item.species)}
                  alt={item.zhName}
                  className={`ps-teamicon-img ${isLeft ? 'flip-right' : ''}`}
                />
                {statusColor && <i className="ps-teamicon-status" style={{ backgroundColor: statusColor }} />}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ShowdownStatbar({ mon, isEnemy }: { mon: ActiveMon; isEnemy: boolean }) {
  const boosts = Object.entries(mon.boosts).filter(([, v]) => v !== 0);
  const statusInfo = mon.status ? STATUS_ZH[mon.status] : null;

  return (
    <div className={`ps-statbar ${isEnemy ? 'rstatbar' : 'lstatbar'} ${mon.fainted ? 'fainted' : ''}`}>
      <strong className="ps-mon-title">
        {mon.isMega && <span className="ps-mega-badge">Mega</span>}
        {mon.zhName} <small>L{mon.level}</small>
      </strong>

      <div className="ps-hpbar-row">
        <div className="ps-hpbar">
          <div className={`ps-hp-fill ${getHpClass(mon.hpPct)}`} style={{ width: `${mon.hpPct}%` }} />
        </div>
        <span className="ps-hptext">{mon.hpPct}%</span>
      </div>

      <div className="ps-status-row">
        {mon.types.map(t => (
          <span
            key={t}
            className="ps-type-chip"
            style={{ backgroundColor: TYPE_COLORS[t] || '#777' }}
          >
            {TYPE_ZH[t] || t}
          </span>
        ))}
        {statusInfo && (
          <span className="ps-status-chip" style={{ backgroundColor: statusInfo.color }}>
            {statusInfo.label}
          </span>
        )}
        {boosts.map(([stat, val]) => (
          <span key={stat} className={`ps-boost-chip ${val > 0 ? 'good' : 'bad'}`}>
            {STAT_ZH[stat] || stat} {boostMultiplier(val)}
          </span>
        ))}
      </div>
    </div>
  );
}

interface PositionedSlotProps {
  mon: ActiveMon | null;
  side: 'p1' | 'p2';
  slotIdx: number;
  isDoubles: boolean;
  registerImg: (key: string, el: HTMLImageElement | null) => void;
  onInspect: (target: TooltipTarget | null) => void;
}

function PositionedSlot({ mon, side, slotIdx, isDoubles, registerImg, onInspect }: PositionedSlotProps) {
  const isEnemy = side === 'p2';
  const pos = getSlotScreenPercent(isDoubles, { side, slot: slotIdx });
  const key = `${side}-${slotIdx}`;

  if (!mon) return null;

  const triggerInspect = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    onInspect({
      side,
      species: mon.species,
      activeMon: mon,
      anchorX: rect.left + rect.width / 2,
      anchorY: rect.top,
    });
  };

  return (
    <div
      className={`ps-stage-slot ${isEnemy ? 'enemy' : 'ally'} ${mon.fainted ? 'is-fainted' : ''}`}
      style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
      onMouseEnter={e => triggerInspect(e.currentTarget)}
      onMouseLeave={() => onInspect(null)}
      onClick={e => {
        e.stopPropagation();
        triggerInspect(e.currentTarget);
      }}
    >
      <div className="ps-slot-statbar-anchor">
        <ShowdownStatbar mon={mon} isEnemy={isEnemy} />
      </div>
      <div className="ps-sprite-anchor">
        <div className="ps-shadow" />
        <img
          key={mon.species}
          ref={el => registerImg(key, el)}
          src={getSpriteUrl(mon.species)}
          alt={mon.zhName}
          className={`ps-sprite ${!isEnemy ? 'face-right' : ''} ${mon.fainted ? 'anim-faint' : ''}`}
          loading="eager"
          decoding="async"
        />
      </div>
    </div>
  );
}

let calloutSeq = 1;

export const BattleStage = forwardRef<BattleStageHandle, BattleStageProps>(
  (
    {
      state,
      thinkingSide,
      thinkingLabel,
      p1Label,
      p2Label,
      isPlayingVfx,
      instantMode,
      onSkipTurn,
      onToggleInstantMode,
      onInspectPokemon,
    },
    ref
  ) => {
    const baseBg = useMemo(() => DEFAULT_BGS[Math.floor(Math.random() * DEFAULT_BGS.length)], []);
    const isRain = state.weather === '下雨' || state.weather === '始源之海';
    const isSun = state.weather === '大晴天' || state.weather === '终结之地';
    const isSand = state.weather === '沙暴';
    const isSnow = state.weather === '下雪' || state.weather === '冰雹';
    const bgUrl = isRain ? './bg/bg-river.webp' : baseBg;

    const viewportRef = useRef<HTMLDivElement | null>(null);
    const backdropRef = useRef<HTMLDivElement | null>(null);
    const bgFxRef = useRef<HTMLDivElement | null>(null);
    const fxLayerRef = useRef<HTMLDivElement | null>(null);
    const slotImgsRef = useRef<Map<string, HTMLElement>>(new Map());
    const vfxSceneRef = useRef<PsVfxScene | null>(null);

    const [stageScale, setStageScale] = useState(1);
    const [callouts, setCallouts] = useState<FloatingCallout[]>([]);
    const [moveCaption, setMoveCaption] = useState<string>('');

    const registerImg = (key: string, el: HTMLImageElement | null) => {
      if (el) slotImgsRef.current.set(key, el);
      else slotImgsRef.current.delete(key);
    };

    // Keep inner 640x360 official Showdown VFX stage pixel-aligned across any screen width
    useEffect(() => {
      const vp = viewportRef.current;
      if (!vp) return;
      const updateScale = () => {
        const w = vp.getBoundingClientRect().width || vp.clientWidth || 640;
        if (w > 0) setStageScale(w / 640);
      };
      updateScale();
      const ro = new ResizeObserver(updateScale);
      ro.observe(vp);
      window.addEventListener('resize', updateScale);
      window.addEventListener('orientationchange', updateScale);
      return () => {
        ro.disconnect();
        window.removeEventListener('resize', updateScale);
        window.removeEventListener('orientationchange', updateScale);
      };
    }, []);

    // Initialize PsVfxScene once DOM layers mount
    useEffect(() => {
      if (!fxLayerRef.current || !bgFxRef.current) return;
      const scene = new PsVfxScene(
        fxLayerRef.current,
        bgFxRef.current,
        backdropRef.current,
        slotImgsRef.current
      );
      scene.setDoubles(state.isDoubles);
      scene.setAcceleration(1.15);
      vfxSceneRef.current = scene;
      return () => {
        scene.destroy();
        vfxSceneRef.current = null;
      };
    }, []);

    useEffect(() => {
      vfxSceneRef.current?.setDoubles(state.isDoubles);
    }, [state.isDoubles]);

    // Clear move caption when turn stops playing
    useEffect(() => {
      if (!isPlayingVfx) setMoveCaption('');
    }, [isPlayingVfx]);

    useImperativeHandle(ref, () => ({
      setAcceleration(accel: number) {
        vfxSceneRef.current?.setAcceleration(accel);
      },
      skipAll() {
        vfxSceneRef.current?.skipAll();
        setCallouts([]);
        setMoveCaption('');
      },
      async handleVfxEvent(event: VfxEvent) {
        const scene = vfxSceneRef.current;
        if (event.kind === 'skip') {
          scene?.skipAll();
          setCallouts([]);
          setMoveCaption('');
          return;
        }
        if (event.kind === 'callout') {
          const item: FloatingCallout = { ...event.callout, id: calloutSeq++ };
          setCallouts(prev => [...prev.slice(-6), item]);
          setTimeout(() => {
            setCallouts(prev => prev.filter(c => c.id !== item.id));
          }, 950);
          return;
        }
        if (!scene) return;

        if (event.kind === 'move') {
          setMoveCaption(`使出【${event.moveName}】`);
          await scene.playMove(event.moveId, event.category, event.attacker, event.target);
          return;
        }
        if (event.kind === 'prepare') {
          setMoveCaption(`蓄力【${event.moveName}】`);
          await scene.playPrepare(event.moveId, event.attacker, event.target);
          return;
        }
        if (event.kind === 'mega') {
          setMoveCaption('超级进化！');
          await scene.playMega(event.target);
          return;
        }
        if (event.kind === 'switch') {
          await scene.playSwitchIn(event.target);
          return;
        }
        if (event.kind === 'hit') {
          await scene.playHit(event.target);
          return;
        }
        if (event.kind === 'heal') {
          await scene.playHeal(event.target);
          return;
        }
        if (event.kind === 'boost') {
          await scene.playBoost(event.target, event.isUp);
          return;
        }
        if (event.kind === 'status') {
          await scene.playStatus(event.status, event.target);
          return;
        }
        if (event.kind === 'faint') {
          await scene.playFaint(event.target);
          return;
        }
      },
    }));

    const weatherBadges: string[] = [];
    if (state.weather) weatherBadges.push(state.weather);
    if (state.terrain) weatherBadges.push(state.terrain);
    if (state.trickRoom) weatherBadges.push('戏法空间');

    return (
      <section className="ps-battle-frame" aria-label="对战舞台">
        {/* Classic Showdown Top Bar + Skip Controls */}
        <div className="ps-stage-bar">
          <div className="ps-trainer left">
            <span className="ps-trainer-name">{p1Label}</span>
          </div>

          <div className="ps-stage-center-tools">
            <div className="ps-turn-tag">
              {state.ended ? '结束' : state.inTeamPreview ? '选人' : `Turn ${state.turn || 1}`}
            </div>
            {!state.ended && !state.inTeamPreview && (
              <>
                <button
                  type="button"
                  className={`ps-skip-btn ${isPlayingVfx ? 'is-live' : ''}`}
                  disabled={!isPlayingVfx}
                  onClick={onSkipTurn}
                  title="跳过当前回合动画演出（快捷键 Space）"
                >
                  跳过演出
                </button>
                <button
                  type="button"
                  className={`ps-instant-btn ${instantMode ? 'active' : ''}`}
                  onClick={onToggleInstantMode}
                  title="开启后直接跳过所有招式动画"
                >
                  {instantMode ? '已关动画' : '关动画'}
                </button>
              </>
            )}
          </div>

          <div className="ps-trainer right">
            <span className="ps-trainer-name">{p2Label}</span>
          </div>
        </div>

        {/* Official Showdown 640x360 Aspect-Locked Viewport */}
        <div ref={viewportRef} className="ps-viewport" onClick={() => onInspectPokemon(null)}>
          <div className="ps-stage-scaler" style={{ transform: `scale(${stageScale})` }}>
            <div
              ref={backdropRef}
              className={`ps-backdrop-canvas ${
                isRain ? 'weather-rain' : isSun ? 'weather-sun' : isSand ? 'weather-sand' : isSnow ? 'weather-snow' : ''
              }`}
              style={{
                backgroundImage: `url(${bgUrl})`,
              }}
            >
            {/* Showdown backgroundEffect layer (flashes, Trick Room, space, sunnyday, etc.) */}
            <div ref={bgFxRef} className="ps-bg-fx-layer" aria-hidden="true" />
            {isRain && <div className="ps-rain-overlay" aria-hidden="true" />}

            {/* Official Showdown Left & Right Team Icon Sidebars */}
            <ShowdownTeamSidebar state={state} side="p1" label={p1Label} onInspect={onInspectPokemon} />
            <ShowdownTeamSidebar state={state} side="p2" label={p2Label} onInspect={onInspectPokemon} />

            {/* Weather / Field / Side Condition Tags */}
            {(weatherBadges.length > 0 || state.p1.sideConditions.length > 0 || state.p2.sideConditions.length > 0) && (
              <div className="ps-weather-bar">
                {state.p1.sideConditions.map(c => (
                  <span key={`p1-${c}`} className="ps-cond p1">蓝方 {c}</span>
                ))}
                {weatherBadges.map(w => (
                  <span key={w} className="ps-cond field">{w}</span>
                ))}
                {state.p2.sideConditions.map(c => (
                  <span key={`p2-${c}`} className="ps-cond p2">红方 {c}</span>
                ))}
              </div>
            )}

            {/* Opponent Pokémon (Far Side, exact Showdown coords) */}
            {state.p2.active.map((mon, idx) => (
              <PositionedSlot
                key={`p2-${idx}`}
                mon={mon}
                side="p2"
                slotIdx={idx}
                isDoubles={state.isDoubles}
                registerImg={registerImg}
                onInspect={onInspectPokemon}
              />
            ))}

            {/* Ally Pokémon (Near Side, exact Showdown coords) */}
            {state.p1.active.map((mon, idx) => (
              <PositionedSlot
                key={`p1-${idx}`}
                mon={mon}
                side="p1"
                slotIdx={idx}
                isDoubles={state.isDoubles}
                registerImg={registerImg}
                onInspect={onInspectPokemon}
              />
            ))}

            {/* Official Showdown 640x360 FX Sprite Layer (fireballs, lightning, hydro pump, megas...) */}
            <div ref={fxLayerRef} className="ps-fx-layer" aria-hidden="true" />

            {/* Floating Damage / Effectiveness / Stat Callouts */}
            <div className="ps-callout-layer" aria-hidden="true">
              {callouts.map(c => {
                const pos = getSlotScreenPercent(state.isDoubles, { side: c.side, slot: c.slot });
                return (
                  <span
                    key={c.id}
                    className={`ps-callout tone-${c.tone}`}
                    style={{ left: `${pos.leftPct}%`, top: `${Math.max(12, pos.topPct - 14)}%` }}
                  >
                    {c.text}
                  </span>
                );
              })}
            </div>

            {/* Active Move Caption (Showdown messagebar style) */}
            {moveCaption && (
              <div className="ps-move-caption" aria-live="polite">
                {moveCaption}
              </div>
            )}

            {thinkingSide && (
              <div className={`ps-thinking ${thinkingSide}`}>
                <span className="spinner-dot" />
                <span>{thinkingLabel}</span>
              </div>
            )}
            </div>
          </div>
        </div>

        {/* AI Thought Bubbles Strip */}
        {(state.p1Thought || state.p2Thought) && (
          <div className="ps-thought-bar">
            {state.p1Thought && (
              <div className="ps-thought p1" key={state.p1Thought.timestamp}>
                <strong>{state.p1Thought.speaker}：</strong>
                <span>{state.p1Thought.text}</span>
              </div>
            )}
            {state.p2Thought && (
              <div className="ps-thought p2" key={state.p2Thought.timestamp}>
                <strong>{state.p2Thought.speaker}：</strong>
                <span>{state.p2Thought.text}</span>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

BattleStage.displayName = 'BattleStage';
