import React, { useState } from 'react';
import { BattleReplay, downloadReplayFile, serializeReplayFile } from '../engine/replayStorage';
import { ReplayProgress } from '../engine/replayController';

interface ReplayControlsProps {
  replay: BattleReplay;
  progress: ReplayProgress;
  onTogglePlay: () => void;
  onRestart: () => void;
  onPrevTurn: () => void;
  onNextTurn: () => void;
  onSeekTurn: (turn: number) => void;
  onSeekEnd: () => void;
  onChangeSpeed: (speed: number) => void;
  onOpenLibrary: () => void;
  onBackToLobby: () => void;
}

const SPEED_OPTIONS = [
  { label: '0.75x', value: 0.75 },
  { label: '1x', value: 1 },
  { label: '1.75x', value: 1.75 },
  { label: '2.5x', value: 2.5 },
];

export const ReplayControls: React.FC<ReplayControlsProps> = ({
  replay,
  progress,
  onTogglePlay,
  onRestart,
  onPrevTurn,
  onNextTurn,
  onSeekTurn,
  onSeekEnd,
  onChangeSpeed,
  onOpenLibrary,
  onBackToLobby,
}) => {
  const [notice, setNotice] = useState<string>('');
  const maxTurn = Math.max(1, progress.totalTurns);
  const sliderVal = progress.ended ? maxTurn : Math.min(maxTurn, progress.currentTurn);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(prev => (prev === msg ? '' : prev)), 2500);
  };

  const handleDownload = () => {
    const ok = downloadReplayFile(replay);
    flashNotice(ok ? '已开始下载本地 .json 回放文件' : '当前环境不支持直接下载，请使用「复制回放」');
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(serializeReplayFile(replay));
        flashNotice('已复制完整回放 JSON 到剪贴板');
        return;
      }
    } catch {
      // fall through
    }
    flashNotice('无法写入剪贴板，请尝试下载 .json 文件');
  };

  return (
    <div className="ps-controls replay-deck">
      <div className="whatdo-bar replay-meta-bar">
        <div className="replay-meta-left">
          <span className="replay-live-pill">回放模式</span>
          <strong>{replay.formatName}</strong>
          <span className="replay-turn-counter">
            {progress.ended
              ? `已播完 · 共 ${progress.totalTurns} 回合`
              : `第 ${progress.currentTurn} / ${progress.totalTurns} 回合`}
          </span>
        </div>
        <span className="replay-winner-tag">胜者：{replay.winner}</span>
      </div>

      {/* Turn Scrubber Bar */}
      <div className="replay-scrubber-row">
        <button type="button" className="btn btn-mini" onClick={() => onSeekTurn(0)}>
          开局
        </button>
        <input
          type="range"
          className="replay-range"
          min={0}
          max={maxTurn}
          step={1}
          value={sliderVal}
          aria-label="拖动跳转回合"
          onChange={e => onSeekTurn(parseInt(e.target.value, 10) || 0)}
        />
        <button type="button" className="btn btn-mini" onClick={onSeekEnd}>
          结局
        </button>
      </div>

      {/* Transport & Speed */}
      <div className="replay-transport-row">
        <div className="replay-transport-buttons">
          <button type="button" className="btn btn-mini" onClick={onRestart} title="从头播放">
            重头
          </button>
          <button
            type="button"
            className="btn btn-mini"
            onClick={onPrevTurn}
            disabled={progress.currentTurn <= 0 && !progress.ended}
            title="上一回合 (←)"
          >
            上一回合
          </button>
          <button
            type="button"
            className="btn btn-ps-primary"
            onClick={onTogglePlay}
            title="播放/暂停 (Space)"
          >
            {progress.playing ? '暂停播放' : progress.ended ? '重新播放' : '继续播放'}
          </button>
          <button
            type="button"
            className="btn btn-mini"
            onClick={onNextTurn}
            disabled={progress.ended}
            title="下一回合 (→)"
          >
            下一回合
          </button>
        </div>

        <div className="speed-group" role="group" aria-label="回放倍速">
          {SPEED_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              className={`btn btn-chip ${progress.speed === opt.value ? 'active' : ''}`}
              onClick={() => onChangeSpeed(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Save & Navigation */}
      <div className="replay-footer-bar">
        <div className="replay-footer-actions">
          <button type="button" className="btn btn-gold btn-mini" onClick={handleDownload}>
            下载到本地 (.json)
          </button>
          <button type="button" className="btn btn-mini" onClick={() => void handleCopy()}>
            复制回放
          </button>
          <button type="button" className="btn btn-mini" onClick={onOpenLibrary}>
            切换回放
          </button>
          <button type="button" className="btn btn-mini" onClick={onBackToLobby}>
            返回大厅
          </button>
        </div>
        {notice && <span className="replay-inline-notice">{notice}</span>}
      </div>
    </div>
  );
};
