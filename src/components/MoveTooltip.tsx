import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BattleViewState } from '../engine/battleState';
import { buildMoveTooltipData } from '../engine/moveTooltipCalc';
import { TYPE_COLORS } from '../engine/psBridge';

export interface MoveTooltipTarget {
  moveEntry: any;
  slotIndex: number;
  moveIdx: number;
  anchorX: number;
  anchorTop: number;
  anchorBottom: number;
}

interface MoveTooltipProps {
  id: string;
  target: MoveTooltipTarget | null;
  state: BattleViewState;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onDismiss: () => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  Physical: '#c9382a',
  Special: '#3b66b0',
  Status: '#6b7280',
};

export const MoveTooltip: React.FC<MoveTooltipProps> = ({
  id,
  target,
  state,
  onMouseEnter,
  onMouseLeave,
  onDismiss,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 8,
    top: 8,
    ready: false,
  });

  // WCAG 1.4.13 Dismissible: Escape closes tooltip without moving focus (also handles Safari/Chrome <151 fallback)
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onDismiss]);

  // Promote to native top-layer via popover="hint" when supported, and clamp coordinates inside viewport
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!target || !el) {
      setPos(prev => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const supportsPopover = typeof (el as any).showPopover === 'function';
    if (supportsPopover) {
      try {
        if (!el.matches(':popover-open')) {
          (el as any).showPopover();
        }
      } catch {
        // Ignore if element is detached or browser rejects hint popover
      }
    }

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rect = el.getBoundingClientRect();
    const tipW = rect.width || 312;
    const tipH = rect.height || 180;

    const left = Math.max(8, Math.min(vw - tipW - 8, target.anchorX - tipW / 2));
    let top: number;
    if (target.anchorTop - tipH - 8 >= 8) {
      // Preferred: directly above the hovered move button (matching official Showdown)
      top = target.anchorTop - tipH - 8;
    } else if (vh - target.anchorBottom - 8 >= tipH) {
      top = target.anchorBottom + 8;
    } else {
      top = Math.max(8, Math.min(vh - tipH - 8, target.anchorTop - tipH - 8));
    }

    setPos({ left, top, ready: true });

    return () => {
      if (supportsPopover) {
        try {
          if (el.matches(':popover-open')) {
            (el as any).hidePopover();
          }
        } catch {
          // Ignore
        }
      }
    };
  }, [target]);

  if (!target) return null;

  const data = buildMoveTooltipData({
    moveEntry: target.moveEntry,
    state,
    slotIndex: target.slotIndex,
  });

  return (
    <div
      ref={cardRef}
      id={id}
      role="tooltip"
      {...({ popover: 'hint' } as Record<string, string>)}
      className={`ps-tooltip-card ps-move-tooltip ${pos.ready ? 'is-ready' : ''}`}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="ps-tt-head ps-mtt-head">
        <div className="ps-tt-title">
          <strong>{data.zhName}</strong>
          {data.ppText && <span className="ps-tt-lv">PP {data.ppText}</span>}
          {data.disabled && <span className="ps-mtt-disabled-tag">无法选择</span>}
        </div>
        <div className="ps-tt-head-right">
          <div className="ps-tt-types">
            <span
              className={`ps-type-chip ${data.typeChanged ? 'is-modified' : ''}`}
              style={{ backgroundColor: TYPE_COLORS[data.moveType] || '#777' }}
            >
              {data.zhType}
            </span>
            <span
              className={`ps-cat-chip ${data.categoryChanged ? 'is-modified' : ''}`}
              style={{ backgroundColor: CATEGORY_COLORS[data.category] || '#6b7280' }}
            >
              {data.zhCategory}
            </span>
          </div>
          <button
            type="button"
            className="ps-tt-close"
            onClick={onDismiss}
            aria-label="关闭招式介绍"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Showdown-style dynamic Base Power & Accuracy lines */}
      <div className="ps-mtt-stats">
        {data.basePowerRows.map((row, idx) => (
          <div key={idx} className="ps-tt-row">
            <span className="ps-tt-lbl">{row.label}：</span>
            <span className={`ps-tt-val ${row.modified ? 'ps-mtt-mod' : ''}`}>{row.text}</span>
          </div>
        ))}
        {data.naturePowerCall && (
          <div className="ps-tt-row">
            <span className="ps-tt-lbl">当前呼出：</span>
            <span
              className="ps-type-chip"
              style={{ backgroundColor: TYPE_COLORS[data.naturePowerCall.type] || '#777' }}
            >
              {data.naturePowerCall.zhType}
            </span>
            <span className="ps-tt-val">{data.naturePowerCall.zhName}</span>
          </div>
        )}
        <div className="ps-tt-row">
          <span className="ps-tt-lbl">命中：</span>
          <span className={`ps-tt-val ${data.accuracyModified ? 'ps-mtt-mod' : ''}`}>
            {data.accuracyText}
          </span>
        </div>
      </div>

      {/* Priority + Official Chinese Description + Exact Mechanics */}
      <div className="ps-tt-section ps-mtt-desc-block">
        {data.priorityNote && <p className="ps-mtt-priority">{data.priorityNote}</p>}
        <p className="ps-mtt-desc">{data.description}</p>
        {data.mechanicsSummary.length > 0 && (
          <div className="ps-mtt-mech-list">
            {data.mechanicsSummary.map((item, i) => (
              <span key={i} className="ps-mtt-mech-pill">
                {item}
              </span>
            ))}
          </div>
        )}
        {data.targetText && <p className="ps-mtt-target">◎ {data.targetText}</p>}
      </div>

      {/* Showdown-style Move Flags (movetag) */}
      {data.tags.length > 0 && (
        <div className="ps-tt-section ps-mtt-tags">
          {data.tags.map((tag, i) => (
            <p key={i} className="ps-mtt-tag">
              <span className="ps-mtt-tag-name">
                {tag.checked ? '✓ ' : ''}
                {tag.label}
              </span>{' '}
              <small>（{tag.hint}）</small>
            </p>
          ))}
        </div>
      )}

      {/* Showdown-style Effectiveness vs each active opponent */}
      {data.effectivenessRows.length > 0 && (
        <div className="ps-tt-section ps-mtt-effs">
          {data.effectivenessRows.map((row, i) => (
            <p key={i} className={`ps-mtt-eff-row tier-${row.tier}`}>
              <span className="ps-mtt-eff-icon" aria-hidden="true">
                {row.icon}
              </span>
              <strong>{row.label}</strong>
              <span> 对 {row.foeName}</span>
              {row.ratioText && <small>（{row.ratioText}）</small>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
