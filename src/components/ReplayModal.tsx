import React, { useEffect, useId, useRef, useState } from 'react';
import { getSpriteUrl } from '../engine/psBridge';
import {
  BattleReplay,
  MAX_RECENT_REPLAYS,
  downloadReplayFile,
  formatReplayTimestamp,
  getSpeciesTitle,
  parseImportedReplay,
  serializeReplayFile,
} from '../engine/replayStorage';

interface ReplayModalProps {
  open: boolean;
  replays: BattleReplay[];
  cloudSynced: boolean;
  cloudLoading: boolean;
  cloudMessage?: string;
  onPlayReplay: (replay: BattleReplay) => void;
  onDeleteReplay: (id: string) => void;
  onRefreshCloud: () => void;
  onClose: () => void;
}

export const ReplayModal: React.FC<ReplayModalProps> = ({
  open,
  replays,
  cloudSynced,
  cloudLoading,
  cloudMessage,
  onPlayReplay,
  onDeleteReplay,
  onRefreshCloud,
  onClose,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync React open prop with native <dialog>.showModal() / .close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setFeedback(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Listen for native close (Esc, back gesture, closedby="any", form close) + Safari light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback for browsers without <dialog closedby="any"> (e.g. Safari)
    let cleanupFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedReplay(text, file.name);
      if (parsed.error || !parsed.replay) {
        setFeedback({ type: 'err', text: parsed.error || '回放文件解析失败' });
        return;
      }
      setFeedback(null);
      onPlayReplay(parsed.replay);
    } catch {
      setFeedback({ type: 'err', text: '读取本地文件失败，请重试。' });
    }
  };

  const handleImportPaste = () => {
    const parsed = parseImportedReplay(pasteText);
    if (parsed.error || !parsed.replay) {
      setFeedback({ type: 'err', text: parsed.error || '回放文本解析失败' });
      return;
    }
    setPasteText('');
    setPasteOpen(false);
    setFeedback(null);
    onPlayReplay(parsed.replay);
  };

  const handleDownload = (replay: BattleReplay) => {
    const ok = downloadReplayFile(replay);
    setFeedback(
      ok
        ? { type: 'ok', text: '已触发本地下载（.json），可永久保存并随时导入重播。' }
        : { type: 'err', text: '当前环境不支持直接文件下载，请点击「复制数据」保存文本。' }
    );
  };

  const handleCopy = async (replay: BattleReplay) => {
    const text = serializeReplayFile(replay);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedId(replay.id);
        setFeedback({ type: 'ok', text: '已复制完整回放 JSON 到剪贴板，可粘贴保存为本地文件。' });
        setTimeout(() => setCopiedId(prev => (prev === replay.id ? null : prev)), 2200);
        return;
      }
    } catch {
      // fall through
    }
    setFeedback({ type: 'err', text: '无法访问剪贴板，请使用「下载到本地」保存。' });
  };

  return (
    <dialog
      ref={dialogRef}
      className="replay-dialog"
      {...({ closedby: 'any' } as any)}
      aria-labelledby={titleId}
    >
      <div className="modal-card replay-modal-card">
        <div className="modal-header">
          <div>
            <h1 id={titleId} className="modal-title-heading">
              对战回放中心
            </h1>
            <p className="modal-sub">
              云端默认自动保留近 {MAX_RECENT_REPLAYS} 场完整回放；支持下载本地 .json 永久收藏或导入重播
            </p>
          </div>
          <button
            type="button"
            className="icon-close"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭回放中心"
            autoFocus
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          {/* Import & Cloud Sync Toolbar */}
          <div className="replay-toolbar">
            <div className="replay-toolbar-left">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.log,.txt,.html,application/json,text/plain"
                className="sr-only-input"
                onChange={handleFileChange}
              />
              <button
                type="button"
                className="btn btn-ps-primary btn-mini"
                onClick={() => fileInputRef.current?.click()}
              >
                导入本地回放
              </button>
              <button
                type="button"
                className={`btn btn-mini ${pasteOpen ? 'btn-llm-active' : ''}`}
                onClick={() => setPasteOpen(v => !v)}
              >
                {pasteOpen ? '收起文本导入' : '粘贴回放文本'}
              </button>
            </div>
            <div className="replay-toolbar-right">
              <span className={`replay-cloud-pill ${cloudSynced ? 'synced' : ''}`}>
                {cloudSynced ? 'B站云存档已同步' : '本地缓存（Toy内自动云同步）'}
              </span>
              <button
                type="button"
                className="btn btn-mini"
                disabled={cloudLoading}
                onClick={onRefreshCloud}
              >
                {cloudLoading ? '同步中...' : '刷新云端'}
              </button>
            </div>
          </div>

          {cloudMessage && <p className="replay-note">{cloudMessage}</p>}

          {feedback && (
            <div className={`replay-feedback ${feedback.type === 'ok' ? 'ok' : 'err'}`} role="status">
              {feedback.text}
            </div>
          )}

          {pasteOpen && (
            <div className="replay-paste-panel">
              <textarea
                rows={4}
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                placeholder="粘贴本模拟器导出的回放 JSON、Showdown HTML 回放或原始对局协议文本..."
              />
              <div className="replay-paste-actions">
                <span className="field-hint">支持 .json / .log / Showdown .html</span>
                <button type="button" className="btn btn-ps-primary btn-mini" onClick={handleImportPaste}>
                  解析并播放
                </button>
              </div>
            </div>
          )}

          {/* Recent 3 Battles List */}
          <div className="replay-section-head">
            <strong>
              近 {MAX_RECENT_REPLAYS} 场自动保存 ({replays.length}/{MAX_RECENT_REPLAYS})
            </strong>
            <span className="field-hint">新对局结束自动滚动覆盖最早记录，建议精彩对局下载本地保存</span>
          </div>

          {replays.length === 0 ? (
            <div className="replay-empty">
              <p>暂无已保存的对战回放。</p>
              <p>
                完成任意一场「亲自上场对战」或「AI 斗蛐蛐」后，系统会自动保存近 {MAX_RECENT_REPLAYS}{' '}
                场完整对战记录到云端与本地；你也可以点击上方「导入本地回放」观看历史文件。
              </p>
            </div>
          ) : (
            <div className="replay-list">
              {replays.map((rep, idx) => (
                <article key={rep.id} className="replay-card">
                  <div className="replay-card-top">
                    <div className="replay-badges">
                      <span className="replay-slot-badge">#{idx + 1}</span>
                      <span className="replay-fmt-badge">{rep.formatName}</span>
                      <span className="replay-mode-badge">
                        {rep.mode === 'ai-arena' ? 'AI斗蛐蛐' : '亲自对战'}
                      </span>
                      <span className="replay-turns-badge">{rep.turns} 回合</span>
                    </div>
                    <span className="replay-time">{formatReplayTimestamp(rep.createdAt)}</span>
                  </div>

                  <div className="replay-matchup">
                    <div className="replay-side">
                      <span
                        className={`replay-player-name ${rep.winner === rep.p1Name ? 'is-winner' : ''}`}
                        title={rep.p1Name}
                      >
                        {rep.winner === rep.p1Name && '👑 '}
                        {rep.p1Name}
                      </span>
                      <div className="replay-icons">
                        {rep.p1Species.slice(0, 6).map((sp, i) => (
                          <img
                            key={`p1-${i}-${sp}`}
                            src={getSpriteUrl(sp)}
                            alt={getSpeciesTitle(sp)}
                            title={getSpeciesTitle(sp)}
                            loading="lazy"
                          />
                        ))}
                      </div>
                    </div>

                    <span className="replay-vs">VS</span>

                    <div className="replay-side right">
                      <span
                        className={`replay-player-name ${rep.winner === rep.p2Name ? 'is-winner' : ''}`}
                        title={rep.p2Name}
                      >
                        {rep.winner === rep.p2Name && '👑 '}
                        {rep.p2Name}
                      </span>
                      <div className="replay-icons">
                        {rep.p2Species.slice(0, 6).map((sp, i) => (
                          <img
                            key={`p2-${i}-${sp}`}
                            src={getSpriteUrl(sp)}
                            alt={getSpeciesTitle(sp)}
                            title={getSpeciesTitle(sp)}
                            loading="lazy"
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="replay-card-actions">
                    <button
                      type="button"
                      className="btn btn-ps-primary btn-mini"
                      onClick={() => onPlayReplay(rep)}
                    >
                      播放回放
                    </button>
                    <button
                      type="button"
                      className="btn btn-gold btn-mini"
                      onClick={() => handleDownload(rep)}
                    >
                      下载本地 (.json)
                    </button>
                    <button
                      type="button"
                      className="btn btn-mini"
                      onClick={() => void handleCopy(rep)}
                    >
                      {copiedId === rep.id ? '已复制' : '复制数据'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-mini btn-danger-ghost"
                      onClick={() => onDeleteReplay(rep.id)}
                    >
                      删除
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="field-hint">本地下载的 .json 回放可永久离线保存与分享</span>
          <button type="button" className="btn btn-gold" onClick={() => dialogRef.current?.close()}>
            关闭
          </button>
        </div>
      </div>
    </dialog>
  );
};
