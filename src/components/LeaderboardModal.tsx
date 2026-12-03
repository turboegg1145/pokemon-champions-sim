import React from 'react';
import { MyRankInfo, RankRow } from '../sdk/toyBridge';

interface LeaderboardModalProps {
  open: boolean;
  loading: boolean;
  rows: RankRow[];
  myRank: MyRankInfo | null;
  localBestStreak: number;
  localWins: number;
  localGames: number;
  fromCloud: boolean;
  error?: string;
  onRefresh: () => void;
  onClose: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  open,
  loading,
  rows,
  myRank,
  localBestStreak,
  localWins,
  localGames,
  fromCloud,
  error,
  onRefresh,
  onClose,
}) => {
  if (!open) return null;

  const winRate = localGames > 0 ? Math.round((localWins / localGames) * 100) : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="冠军连胜排行榜"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-compact">
        <div className="modal-header">
          <div>
            <h2>🏆 冠军连胜榜</h2>
            <p className="modal-sub">亲自上场击败 AI 累积最高连胜纪录</p>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="stat-bar">
            <div className="stat-box">
              <span className="stat-num">{localBestStreak}</span>
              <span className="stat-lbl">最高连胜</span>
            </div>
            <div className="stat-box">
              <span className="stat-num">{localWins}</span>
              <span className="stat-lbl">总胜场</span>
            </div>
            <div className="stat-box">
              <span className="stat-num">{winRate}%</span>
              <span className="stat-lbl">胜率</span>
            </div>
          </div>

          <div className="rank-header-row">
            <strong>{fromCloud ? 'B站全站连胜榜' : '站内榜单'}</strong>
            <button type="button" className="btn btn-ghost btn-mini" disabled={loading} onClick={onRefresh}>
              {loading ? '加载中...' : '刷新榜单'}
            </button>
          </div>

          {error && <p className="rank-note">{error}</p>}

          {myRank?.ranked && (
            <div className="my-rank-banner">
              你的全站排名：<strong>第 {myRank.rank} 名</strong>（最高 {myRank.score} 连胜）
            </div>
          )}

          {rows.length > 0 ? (
            <div className="rank-list">
              {rows.map(row => (
                <div
                  key={`${row.rank}-${row.nickname}`}
                  className={`rank-row ${myRank?.ranked && myRank.rank === row.rank ? 'is-me' : ''}`}
                >
                  <span className="rank-pos">#{row.rank}</span>
                  {row.avatar ? (
                    <img src={row.avatar} alt={row.nickname} className="rank-avatar" />
                  ) : (
                    <span className="rank-avatar-ph" />
                  )}
                  <span className="rank-name">{row.nickname}</span>
                  <span className="rank-score">{row.score} 连胜</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rank-empty">
              {fromCloud
                ? '暂无上榜记录，赢下首场对战抢占榜一！'
                : '在 B 站正式 Toy 页面登录后可同步全站排行榜，当前已自动记录本地连胜战绩。'}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span />
          <button type="button" className="btn btn-gold" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
