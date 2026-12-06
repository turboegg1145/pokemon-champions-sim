import React, { useEffect, useState } from 'react';
import { BattleViewState, parseCondition } from '../engine/battleState';
import {
  getEffectiveness,
  getMoveInfo,
  getSpeciesInfo,
  getSpriteUrl,
  getZhItem,
  getZhSpecies,
} from '../engine/psBridge';
import { ArenaMode } from '../engine/battleController';
import { TooltipTarget } from './PokemonTooltip';

interface CommandDeckProps {
  mode: ArenaMode;
  state: BattleViewState;
  paused: boolean;
  speedDelay: number;
  coachLoading: boolean;
  coachHint: string;
  coachEnabled: boolean;
  onSubmitChoice: (cmd: string) => void;
  onTogglePause: () => void;
  onChangeSpeed: (ms: number) => void;
  onAskCoach: () => void;
  onRestart: () => void;
  onBackToLobby: () => void;
  onOpenLLMSettings: () => void;
  onForfeit: () => void;
  onInspectPokemon: (target: TooltipTarget | null) => void;
  replaySaveNote?: string;
  onWatchReplay?: () => void;
  onDownloadReplay?: () => void;
}

function getMiniHpColor(pct: number): string {
  if (pct > 50) return '#11C022';
  if (pct > 20) return '#E5B80B';
  return '#EE4928';
}

export const CommandDeck: React.FC<CommandDeckProps> = ({
  mode,
  state,
  paused,
  speedDelay,
  coachLoading,
  coachHint,
  coachEnabled,
  onSubmitChoice,
  onTogglePause,
  onChangeSpeed,
  onAskCoach,
  onRestart,
  onBackToLobby,
  onOpenLLMSettings,
  onForfeit,
  onInspectPokemon,
  replaySaveNote,
  onWatchReplay,
  onDownloadReplay,
}) => {
  const req = state.p1Request;

  const [pickedSlots, setPickedSlots] = useState<number[]>([]);
  const [slotIndex, setSlotIndex] = useState(0);
  const [queuedCmds, setQueuedCmds] = useState<string[]>([]);
  const [usedSwitches, setUsedSwitches] = useState<number[]>([]);
  const [usedMegaThisTurn, setUsedMegaThisTurn] = useState(false);
  const [megaToggle, setMegaToggle] = useState(false);
  const [pendingTargetMove, setPendingTargetMove] = useState<{
    moveNum: number;
    moveName: string;
    mega: boolean;
    targetType: string;
  } | null>(null);

  useEffect(() => {
    setPickedSlots([]);
    setSlotIndex(0);
    setQueuedCmds([]);
    setUsedSwitches([]);
    setUsedMegaThisTurn(false);
    setMegaToggle(false);
    setPendingTargetMove(null);

    if (req && req.active && !req.forceSwitch && !req.teamPreview) {
      let firstNeed = 0;
      const autoCmds: string[] = [];
      while (firstNeed < req.active.length) {
        const mon = req.side?.pokemon?.[firstNeed];
        if (!req.active[firstNeed] || mon?.condition === '0 fnt') {
          autoCmds.push('pass');
          firstNeed++;
        } else {
          break;
        }
      }
      if (firstNeed > 0) {
        setSlotIndex(firstNeed);
        setQueuedCmds(autoCmds);
      }
    }
    if (req && req.forceSwitch) {
      let firstNeed = 0;
      const autoCmds: string[] = [];
      while (firstNeed < req.forceSwitch.length && !req.forceSwitch[firstNeed]) {
        autoCmds.push('pass');
        firstNeed++;
      }
      if (firstNeed > 0) {
        setSlotIndex(firstNeed);
        setQueuedCmds(autoCmds);
      }
    }
  }, [req]);

  // 1. Battle Ended
  if (state.ended) {
    const p1Won = state.winner === state.p1.name;
    return (
      <div className="ps-controls ended-deck">
        <div className="ended-banner">
          <div className="ended-title">
            {mode === 'pve'
              ? p1Won
                ? '胜利！你赢得了本场对战'
                : state.winner === '平局'
                  ? '双方平局'
                  : '遗憾落败'
              : `对局结束：${state.winner} 获胜`}
          </div>
          <p className="ended-sub">
            总回合数：{state.turn} 回合{replaySaveNote ? ` · ${replaySaveNote}` : ''}
          </p>
        </div>
        <div className="ended-actions">
          <button type="button" className="btn btn-ps-primary" onClick={onRestart}>
            再来一局
          </button>
          {onWatchReplay && (
            <button type="button" className="btn" onClick={onWatchReplay}>
              观看回放
            </button>
          )}
          {onDownloadReplay && (
            <button type="button" className="btn btn-gold" onClick={onDownloadReplay}>
              下载回放 (.json)
            </button>
          )}
          <button type="button" className="btn" onClick={onBackToLobby}>
            返回大厅
          </button>
        </div>
      </div>
    );
  }

  // 2. AI 斗蛐蛐 Spectator Controls
  if (mode === 'ai-arena') {
    return (
      <div className="ps-controls spectator-deck">
        <div className="whatdo-bar">
          <strong>AI 斗蛐蛐观战中</strong>
          <span>双方自动推演回合，可随时暂停或切换速度</span>
        </div>
        <div className="spectator-controls">
          <button type="button" className="btn btn-ps-primary" onClick={onTogglePause}>
            {paused ? '继续观战' : '暂停观战'}
          </button>
          <div className="speed-group" role="group" aria-label="推演速度">
            {[
              { label: '慢速', ms: 1900 },
              { label: '标准', ms: 950 },
              { label: '极速', ms: 250 },
            ].map(sp => (
              <button
                key={sp.ms}
                type="button"
                className={`btn btn-chip ${speedDelay === sp.ms ? 'active' : ''}`}
                onClick={() => onChangeSpeed(sp.ms)}
              >
                {sp.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={onOpenLLMSettings}>
            配置双方大脑
          </button>
          <button type="button" className="btn" onClick={onRestart}>
            重开
          </button>
        </div>
      </div>
    );
  }

  // 3. Waiting
  if (!req || req.wait) {
    return (
      <div className="ps-controls waiting-deck">
        <div className="waiting-text">
          <span className="spinner-dot" />
          <span>等待对手行动...</span>
        </div>
      </div>
    );
  }

  // 4. Team Preview
  if (req.teamPreview) {
    const team: any[] = req.side?.pokemon || [];
    const maxPick = req.maxTeamSize || state.previewMaxSize || (state.isDoubles ? 4 : 3);
    const toggleSlot = (slotNum: number) => {
      if (pickedSlots.includes(slotNum)) {
        setPickedSlots(pickedSlots.filter(s => s !== slotNum));
      } else if (pickedSlots.length < maxPick) {
        setPickedSlots([...pickedSlots, slotNum]);
      }
    };

    const quickRandomPick = () => {
      const all = team.map((_, i) => i + 1);
      for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [all[i], all[j]] = [all[j], all[i]];
      }
      setPickedSlots(all.slice(0, maxPick));
    };

    return (
      <div className="ps-controls preview-deck">
        <div className="whatdo-bar">
          <div>
            <strong>赛前选出（已选 {pickedSlots.length}/{maxPick}）</strong>
            <span className="preview-tip">
              前 {state.isDoubles ? 2 : 1} 只为首发，按点击顺序出场
            </span>
          </div>
          <div className="preview-actions">
            <button type="button" className="btn btn-mini" onClick={quickRandomPick}>
              随机选出
            </button>
            <button
              type="button"
              className="btn btn-ps-primary btn-mini"
              disabled={pickedSlots.length !== maxPick}
              onClick={() => onSubmitChoice(`team ${pickedSlots.join(', ')}`)}
            >
              确认出战
            </button>
          </div>
        </div>

        {state.p2.roster.length > 0 && (
          <div className="foe-preview-bar">
            <span className="foe-preview-label">对手阵容：</span>
            {state.p2.roster.map((m, i) => {
              const inspectFoe = (el: HTMLElement) => {
                const rect = el.getBoundingClientRect();
                onInspectPokemon({
                  side: 'p2',
                  species: m.species,
                  rosterMon: m,
                  anchorX: rect.left + rect.width / 2,
                  anchorY: rect.top,
                });
              };
              return (
                <span
                  key={`foe-${i}`}
                  className="foe-preview-chip"
                  onMouseEnter={e => inspectFoe(e.currentTarget)}
                  onMouseLeave={() => onInspectPokemon(null)}
                  onClick={e => {
                    e.stopPropagation();
                    inspectFoe(e.currentTarget);
                  }}
                >
                  <img src={getSpriteUrl(m.species)} alt={m.zhName} />
                  {m.zhName}
                </span>
              );
            })}
          </div>
        )}

        <div className="preview-grid">
          {team.map((p, idx) => {
            const slotNum = idx + 1;
            const orderIdx = pickedSlots.indexOf(slotNum);
            const zh = getZhSpecies(p.details);
            const itemZh = p.item ? getZhItem(p.item) : '';
            return (
              <button
                key={`tp-${slotNum}`}
                type="button"
                className={`preview-card ${orderIdx >= 0 ? 'selected' : ''}`}
                onClick={() => toggleSlot(slotNum)}
                onMouseEnter={e => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  onInspectPokemon({
                    side: 'p1',
                    species: (p.details || '').split(',')[0],
                    serverMon: p,
                    anchorX: rect.left + rect.width / 2,
                    anchorY: rect.top,
                  });
                }}
                onMouseLeave={() => onInspectPokemon(null)}
              >
                {orderIdx >= 0 && (
                  <span className="order-badge">
                    {orderIdx < (state.isDoubles ? 2 : 1) ? `首发${orderIdx + 1}` : `后排${orderIdx + 1}`}
                  </span>
                )}
                <img src={getSpriteUrl(p.details)} alt={zh} className="preview-sprite" />
                <span className="preview-name">{zh}</span>
                {itemZh && <span className="preview-item">@{itemZh}</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const pushSlotCommand = (cmd: string, switchedSlot?: number, didMega?: boolean) => {
    const nextCmds = [...queuedCmds, cmd];
    const nextSwitches = switchedSlot ? [...usedSwitches, switchedSlot] : usedSwitches;
    const nextMega = usedMegaThisTurn || Boolean(didMega);
    setPendingTargetMove(null);
    setMegaToggle(false);

    if (req.forceSwitch) {
      let nextIdx = slotIndex + 1;
      while (nextIdx < req.forceSwitch.length && !req.forceSwitch[nextIdx]) {
        nextCmds.push('pass');
        nextIdx++;
      }
      if (nextIdx >= req.forceSwitch.length) {
        onSubmitChoice(nextCmds.join(', '));
      } else {
        setQueuedCmds(nextCmds);
        setUsedSwitches(nextSwitches);
        setSlotIndex(nextIdx);
      }
      return;
    }

    const totalSlots = req.active?.length || 1;
    let nextIdx = slotIndex + 1;
    while (nextIdx < totalSlots) {
      const mon = req.side?.pokemon?.[nextIdx];
      if (!req.active[nextIdx] || mon?.condition === '0 fnt') {
        nextCmds.push('pass');
        nextIdx++;
      } else {
        break;
      }
    }

    if (nextIdx >= totalSlots) {
      onSubmitChoice(nextCmds.join(', '));
    } else {
      setQueuedCmds(nextCmds);
      setUsedSwitches(nextSwitches);
      setUsedMegaThisTurn(nextMega);
      setSlotIndex(nextIdx);
    }
  };

  // 5. Force Switch
  if (req.forceSwitch) {
    const bench: any[] = req.side?.pokemon || [];
    const aliveBench = bench
      .map((p, idx) => ({ p, slotNum: idx + 1, cond: parseCondition(p.condition) }))
      .filter(x => !x.p.active && !x.cond.fainted && !usedSwitches.includes(x.slotNum));

    return (
      <div className="ps-controls switch-only-deck">
        <div className="whatdo-bar">
          <strong>请选择补位上场的宝可梦{state.isDoubles ? `（位置 ${slotIndex + 1}）` : ''}</strong>
        </div>
        <div className="switchmenu">
          {aliveBench.map(({ p, slotNum, cond }) => {
            const zh = getZhSpecies(p.details);
            return (
              <button
                key={`fs-${slotNum}`}
                type="button"
                className="ps-switch-btn"
                onClick={() => {
                  onInspectPokemon(null);
                  pushSlotCommand(`switch ${slotNum}`, slotNum);
                }}
                onMouseEnter={e => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  onInspectPokemon({
                    side: 'p1',
                    species: (p.details || '').split(',')[0],
                    serverMon: p,
                    anchorX: rect.left + rect.width / 2,
                    anchorY: rect.top,
                  });
                }}
                onMouseLeave={() => onInspectPokemon(null)}
              >
                <img src={getSpriteUrl(p.details)} alt={zh} className="ps-picon" />
                <span className="ps-sw-name">{zh}</span>
                <span className="ps-sw-hp">
                  <span style={{ width: `${cond.hpPct}%`, background: getMiniHpColor(cond.hpPct) }} />
                </span>
              </button>
            );
          })}
          {aliveBench.length === 0 && (
            <button type="button" className="btn btn-ps-primary" onClick={() => pushSlotCommand('pass')}>
              跳过补位
            </button>
          )}
        </div>
      </div>
    );
  }

  // 6. Official Showdown Battle Controls (Move Menu + Switch Menu)
  const activeReq = req.active?.[slotIndex];
  const currentMon = req.side?.pokemon?.[slotIndex];
  const currentMonZh = currentMon ? getZhSpecies(currentMon.details) : '当前宝可梦';
  const canMega = Boolean(activeReq?.canMegaEvo) && !usedMegaThisTurn;
  const trapped = Boolean(activeReq?.trapped || activeReq?.maybeTrapped);
  const foeActives = state.p2.active.filter(Boolean).filter(m => !m!.fainted) as NonNullable<typeof state.p2.active[number]>[];
  const primaryFoe = foeActives[0];

  const handleMoveClick = (m: any, mIdx: number) => {
    const moveNum = mIdx + 1;
    const info = getMoveInfo(m.id || m.move);
    const needsTarget =
      state.isDoubles &&
      ['normal', 'any', 'adjacentFoe', 'adjacentAllyOrSelf', 'adjacentAlly'].includes(info.target);

    if (needsTarget) {
      setPendingTargetMove({
        moveNum,
        moveName: info.zhName,
        mega: megaToggle && canMega,
        targetType: info.target,
      });
      return;
    }

    const suffix = megaToggle && canMega ? ' mega' : '';
    pushSlotCommand(`move ${moveNum}${suffix}`, undefined, megaToggle && canMega);
  };

  const benchList: Array<{
    p: any;
    slotNum: number;
    cond: ReturnType<typeof parseCondition>;
    zh: string;
    info: ReturnType<typeof getSpeciesInfo>;
  }> = (req.side?.pokemon || []).map((p: any, idx: number) => ({
    p,
    slotNum: idx + 1,
    cond: parseCondition(p.condition),
    zh: getZhSpecies(p.details),
    info: getSpeciesInfo(p.details),
  }));

  return (
    <div className="ps-controls battle-deck">
      <div className="whatdo-bar">
        <div className="whatdo-left">
          <span>
            <strong>{currentMonZh}</strong> 要做什么？
            {state.isDoubles && <em className="slot-tag">位置 {slotIndex + 1}</em>}
          </span>
          {queuedCmds.length > 0 && (
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setSlotIndex(0);
                setQueuedCmds([]);
                setUsedSwitches([]);
                setUsedMegaThisTurn(false);
                setPendingTargetMove(null);
              }}
            >
              取消重选
            </button>
          )}
        </div>

        <div className="deck-tools">
          <button
            type="button"
            className="btn btn-mini"
            disabled={coachLoading}
            onClick={coachEnabled ? onAskCoach : onOpenLLMSettings}
          >
            {coachLoading ? '推演中...' : 'AI军师'}
          </button>
          <button type="button" className="btn btn-mini danger-text" onClick={onForfeit}>
            认输
          </button>
        </div>
      </div>

      {coachHint && (
        <div className="coach-banner">
          <strong>军师建议：</strong>
          <span>{coachHint}</span>
        </div>
      )}

      {pendingTargetMove ? (
        <div className="target-picker">
          <div className="target-picker-head">
            <span>
              选择【{pendingTargetMove.moveName}】的目标
              {pendingTargetMove.mega ? '（超级进化）' : ''}
            </span>
            <button type="button" className="btn btn-mini" onClick={() => setPendingTargetMove(null)}>
              返回
            </button>
          </div>
          <div className="target-grid">
            {state.p2.active.map((foe, fIdx) => {
              if (!foe || foe.fainted) return null;
              return (
                <button
                  key={`tgt-foe-${fIdx}`}
                  type="button"
                  className="target-btn target-foe"
                  onClick={() =>
                    pushSlotCommand(
                      `move ${pendingTargetMove.moveNum} +${fIdx + 1}${pendingTargetMove.mega ? ' mega' : ''}`,
                      undefined,
                      pendingTargetMove.mega
                    )
                  }
                >
                  <img src={getSpriteUrl(foe.species)} alt={foe.zhName} />
                  <div>
                    <strong>敌方{fIdx === 0 ? '左位' : '右位'} {foe.zhName}</strong>
                    <span>HP {foe.hpPct}%</span>
                  </div>
                </button>
              );
            })}
            {['adjacentAlly', 'adjacentAllyOrSelf', 'any', 'normal'].includes(pendingTargetMove.targetType) &&
              state.p1.active.map((ally, aIdx) => {
                if (!ally || ally.fainted || aIdx === slotIndex) return null;
                return (
                  <button
                    key={`tgt-ally-${aIdx}`}
                    type="button"
                    className="target-btn target-ally"
                    onClick={() =>
                      pushSlotCommand(
                        `move ${pendingTargetMove.moveNum} -${aIdx + 1}${pendingTargetMove.mega ? ' mega' : ''}`,
                        undefined,
                        pendingTargetMove.mega
                      )
                    }
                  >
                    <img src={getSpriteUrl(ally.species)} alt={ally.zhName} />
                    <div>
                      <strong>队友 {ally.zhName}</strong>
                      <span>HP {ally.hpPct}%</span>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      ) : (
        <div className="ps-section-row">
          <div className="ps-section-label moveselect-lbl">攻击</div>
          <div className="movemenu">
            {(activeReq?.moves || []).map((m: any, mIdx: number) => {
              const info = getMoveInfo(m.id || m.move);
              const eff =
                primaryFoe && info.category !== 'Status'
                  ? getEffectiveness(info.type, primaryFoe.types)
                  : null;
              const effLabel =
                eff === null || state.isDoubles
                  ? null
                  : eff >= 2
                    ? `${eff}x`
                    : eff === 0
                      ? '无效'
                      : eff < 1
                        ? `${eff}x`
                        : null;

              return (
                <button
                  key={`${m.id}-${mIdx}`}
                  type="button"
                  className={`type-${info.type}`}
                  disabled={Boolean(m.disabled)}
                  onClick={() => handleMoveClick(m, mIdx)}
                  title={`${info.zhName} (${info.zhType} ${info.zhCategory} 威力${info.basePower || '-'}) ${info.shortDesc}`}
                >
                  <span className="ps-move-title">
                    {info.zhName}
                    {effLabel && (
                      <em className={`ps-eff ${eff! >= 2 ? 'super' : eff === 0 ? 'zero' : 'res'}`}>
                        {effLabel}
                      </em>
                    )}
                  </span>
                  <div className="ps-move-meta">
                    <small className="type">
                      {info.zhType} {info.zhCategory}
                      {info.basePower ? ` ${info.basePower}` : ''}
                    </small>
                    <small className="pp">
                      {m.pp ?? '-'}/{m.maxpp ?? '-'}
                    </small>
                  </div>
                </button>
              );
            })}
          </div>

          {canMega && (
            <label className={`ps-mega-box ${megaToggle ? 'checked' : ''}`}>
              <input
                type="checkbox"
                checked={megaToggle}
                onChange={e => setMegaToggle(e.target.checked)}
              />
              <span>超级进化 (Mega Evolution)</span>
            </label>
          )}
        </div>
      )}

      {/* Official Showdown Switch Menu */}
      <div className="ps-section-row switch-row">
        <div className="ps-section-label switchselect-lbl">{trapped ? '无法替换' : '替换'}</div>
        <div className="switchmenu">
          {benchList.map(({ p, slotNum, cond, zh }) => {
            const disabled = trapped || p.active || cond.fainted || usedSwitches.includes(slotNum);
            return (
              <button
                key={`sw-${slotNum}`}
                type="button"
                className={`ps-switch-btn ${p.active ? 'is-active' : ''} ${cond.fainted ? 'is-fainted' : ''}`}
                disabled={disabled}
                onClick={() => {
                  onInspectPokemon(null);
                  pushSlotCommand(`switch ${slotNum}`, slotNum);
                }}
                onMouseEnter={e => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  onInspectPokemon({
                    side: 'p1',
                    species: (p.details || '').split(',')[0],
                    serverMon: p,
                    anchorX: rect.left + rect.width / 2,
                    anchorY: rect.top,
                  });
                }}
                onMouseLeave={() => onInspectPokemon(null)}
              >
                <img src={getSpriteUrl(p.details)} alt={zh} className="ps-picon" />
                <span className="ps-sw-name">{zh}</span>
                <span className="ps-sw-hp">
                  <span style={{ width: `${cond.hpPct}%`, background: getMiniHpColor(cond.hpPct) }} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
