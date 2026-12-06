import React, { useEffect, useRef, useState } from 'react';
import {
  ChampionsFormatId,
  FORMAT_OPTIONS,
  Teams,
  getSpriteUrl,
  packPasteTeam,
} from './engine/psBridge';
import { BattleViewState, SideId, createInitialBattleState } from './engine/battleState';
import { ArenaMode, ChampionsBattleController } from './engine/battleController';
import { ChampionsReplayController, ReplayProgress } from './engine/replayController';
import {
  BattleReplay,
  CLOUD_REPLAY_KEYS,
  MAX_RECENT_REPLAYS,
  buildCloudReplayPayload,
  downloadReplayFile,
  mergeRecentReplays,
  parseCloudReplayPayload,
} from './engine/replayStorage';
import {
  LLMBrainConfig,
  LLM_PERSONAS,
  chooseLLMAction,
  createDefaultLLMConfig,
} from './engine/llmAI';
import { TacticalStyle, chooseTacticalAction } from './engine/tacticalAI';
import { SavedCustomTeam, builderMonsToSets } from './engine/teamBuilderData';
import { RENTAL_TEAMS } from './data/rentalTeams';
import { BattleStage, BattleStageHandle } from './components/BattleStage';
import { CommandDeck } from './components/CommandDeck';
import { ReplayControls } from './components/ReplayControls';
import { ReplayModal } from './components/ReplayModal';
import { PokemonTooltip, TooltipTarget } from './components/PokemonTooltip';
import { TeamBuilder } from './components/TeamBuilder';
import { LLMSettingsModal } from './components/LLMSettingsModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import {
  MyRankInfo,
  RankRow,
  ToyUserProfile,
  fetchLeaderboard,
  fetchUserProfile,
  loadCloudKeys,
  readLocalJSON,
  saveCloudKeys,
  submitWinStreak,
  subscribeToySafeArea,
  writeLocalJSON,
} from './sdk/toyBridge';

interface SavedStats {
  streak: number;
  bestStreak: number;
  wins: number;
  games: number;
}

const DEFAULT_STATS: SavedStats = { streak: 0, bestStreak: 0, wins: 0, games: 0 };

function formatBrainLabel(brain: LLMBrainConfig, style: TacticalStyle, fallbackPrefix: string): string {
  if (brain.enabled && brain.apiKey.trim()) {
    const persona = LLM_PERSONAS.find(p => p.id === brain.persona);
    return `${brain.model || 'LLM'}（${persona?.tag || '大模型'}）`;
  }
  const map: Record<TacticalStyle, string> = {
    balanced: '均衡战术AI',
    aggressive: '狂暴猛攻AI',
    stall: '稳健受队AI',
    chaotic: '整活读换AI',
  };
  return `${fallbackPrefix}（${map[style]}）`;
}

export const App: React.FC = () => {
  const [screen, setScreen] = useState<'lobby' | 'battle' | 'replay' | 'teambuilder'>('lobby');
  const [mode, setMode] = useState<ArenaMode>('pve');
  const [formatId, setFormatId] = useState<ChampionsFormatId>('gen9championsrandombattle');
  const [p1TeamId, setP1TeamId] = useState<string>(RENTAL_TEAMS[0].id);
  const [p2TeamId, setP2TeamId] = useState<string>(RENTAL_TEAMS[1].id);
  const [customPaste, setCustomPaste] = useState<string>('');
  const [pasteError, setPasteError] = useState<string>('');
  const [customTeams, setCustomTeams] = useState<SavedCustomTeam[]>(() => readLocalJSON('customTeams', []));

  // User profile & stats
  const [profile, setProfile] = useState<ToyUserProfile>({ nickname: '训练家', avatar: '', isBilibili: false });
  const [stats, setStats] = useState<SavedStats>(() => readLocalJSON('stats', DEFAULT_STATS));

  // AI Brains (persisted locally; never sent to any developer server)
  const [shareKey, setShareKey] = useState<boolean>(() => readLocalJSON('shareKey', true));
  const [p1Brain, setP1Brain] = useState<LLMBrainConfig>(() =>
    readLocalJSON('p1Brain', createDefaultLLMConfig('master'))
  );
  const [p2Brain, setP2Brain] = useState<LLMBrainConfig>(() =>
    readLocalJSON('p2Brain', createDefaultLLMConfig('commentator'))
  );
  const [p1Style, setP1Style] = useState<TacticalStyle>(() => readLocalJSON('p1Style', 'balanced'));
  const [p2Style, setP2Style] = useState<TacticalStyle>(() => readLocalJSON('p2Style', 'aggressive'));

  // Modals
  const [llmModalOpen, setLlmModalOpen] = useState(false);
  const [rankModalOpen, setRankModalOpen] = useState(false);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankRows, setRankRows] = useState<RankRow[]>([]);
  const [myRank, setMyRank] = useState<MyRankInfo | null>(null);
  const [rankFromCloud, setRankFromCloud] = useState(false);
  const [rankError, setRankError] = useState<string | undefined>();

  // Replay archive (recent 3 synced with cloud + local permanent download/import)
  const [recentReplays, setRecentReplays] = useState<BattleReplay[]>(() =>
    mergeRecentReplays(readLocalJSON<BattleReplay[]>('recentReplays', []), [])
  );
  const recentReplaysRef = useRef<BattleReplay[]>(recentReplays);
  recentReplaysRef.current = recentReplays;
  const [replayModalOpen, setReplayModalOpen] = useState(false);
  const [replayCloudSynced, setReplayCloudSynced] = useState(false);
  const [replayCloudLoading, setReplayCloudLoading] = useState(false);
  const [replayCloudMessage, setReplayCloudMessage] = useState<string | undefined>();
  const [activeReplay, setActiveReplay] = useState<BattleReplay | null>(null);
  const [lastFinishedReplay, setLastFinishedReplay] = useState<BattleReplay | null>(null);
  const [replaySaveNote, setReplaySaveNote] = useState<string>('');
  const [replayProgress, setReplayProgress] = useState<ReplayProgress>({
    currentTurn: 0,
    totalTurns: 0,
    playing: false,
    ended: false,
    speed: 1,
  });

  // Battle runtime state
  const controllerRef = useRef<ChampionsBattleController | null>(null);
  const replayControllerRef = useRef<ChampionsReplayController | null>(null);
  const battleStageRef = useRef<BattleStageHandle | null>(null);
  const settledBattleRef = useRef<boolean>(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const [battleState, setBattleState] = useState<BattleViewState>(() =>
    createInitialBattleState(false, '训练家', '冠军AI')
  );
  const [thinkingSide, setThinkingSide] = useState<SideId | null>(null);
  const [thinkingLabel, setThinkingLabel] = useState('');
  const [paused, setPaused] = useState(false);
  const [speedDelay, setSpeedDelay] = useState(950);
  const [isPlayingVfx, setIsPlayingVfx] = useState(false);
  const [instantMode, setInstantMode] = useState<boolean>(() => readLocalJSON('instantMode', false));
  const [tooltipTarget, setTooltipTarget] = useState<TooltipTarget | null>(null);
  const [showLogMobile, setShowLogMobile] = useState(false);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachHint, setCoachHint] = useState('');

  // Bootstrap Bilibili Toy safe area, profile & cloud storage once on mount
  useEffect(() => {
    const stopSafeArea = subscribeToySafeArea();

    void (async () => {
      const prof = await fetchUserProfile();
      setProfile(prof);

      const cloud = await loadCloudKeys(['stats', 'llm_cfg', ...CLOUD_REPLAY_KEYS]);
      if (cloud.fromCloud) {
        setReplayCloudSynced(true);
        if (cloud.data.stats) {
          try {
            const cStats = JSON.parse(cloud.data.stats) as SavedStats;
            setStats(prev => ({
              streak: Math.max(prev.streak, cStats.streak || 0),
              bestStreak: Math.max(prev.bestStreak, cStats.bestStreak || 0),
              wins: Math.max(prev.wins, cStats.wins || 0),
              games: Math.max(prev.games, cStats.games || 0),
            }));
          } catch {
            // ignore malformed cloud data
          }
        }
        if (cloud.data.llm_cfg) {
          try {
            const c = JSON.parse(cloud.data.llm_cfg);
            if (c.p1Brain) setP1Brain(c.p1Brain);
            if (c.p2Brain) setP2Brain(c.p2Brain);
            if (typeof c.shareKey === 'boolean') setShareKey(c.shareKey);
          } catch {
            // ignore
          }
        }
        const cloudReplays = parseCloudReplayPayload(cloud.data);
        if (cloudReplays.length > 0) {
          setRecentReplays(prev => {
            const merged = mergeRecentReplays(prev, cloudReplays);
            writeLocalJSON('recentReplays', merged);
            return merged;
          });
        }
      }
    })();

    return () => {
      stopSafeArea();
      controllerRef.current?.destroy();
      replayControllerRef.current?.destroy();
    };
  }, []);

  // Persist local preferences when edited
  useEffect(() => {
    writeLocalJSON('p1Brain', p1Brain);
    writeLocalJSON('p2Brain', p2Brain);
    writeLocalJSON('shareKey', shareKey);
    writeLocalJSON('p1Style', p1Style);
    writeLocalJSON('p2Style', p2Style);
    controllerRef.current?.updateBrains(p1Brain, p2Brain);
  }, [p1Brain, p2Brain, shareKey, p1Style, p2Style]);

  useEffect(() => {
    writeLocalJSON('instantMode', instantMode);
    controllerRef.current?.setInstantMode(instantMode);
    replayControllerRef.current?.setInstantMode(instantMode);
  }, [instantMode]);

  // Keyboard shortcuts: Space skips turn in battle; Space/ArrowLeft/ArrowRight control replay
  useEffect(() => {
    if (screen !== 'battle' && screen !== 'replay') return;
    if (replayModalOpen || llmModalOpen || rankModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (screen === 'battle') {
        if ((e.code === 'Space' || e.key === ' ') && isPlayingVfx) {
          e.preventDefault();
          controllerRef.current?.skipPlayback();
        }
        return;
      }

      if (screen === 'replay') {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          replayControllerRef.current?.togglePlay();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          replayControllerRef.current?.prevTurn();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          replayControllerRef.current?.nextTurn();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, isPlayingVfx, replayModalOpen, llmModalOpen, rankModalOpen]);

  // Auto-scroll battle log
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [battleState.logs.length]);

  // Clear coach hint when turn changes
  useEffect(() => {
    setCoachHint('');
  }, [battleState.turn, battleState.p1Request]);

  // Settle PvE win streak & auto-save recent 3 replays to local + Toy cloud once per battle end
  useEffect(() => {
    if (screen !== 'battle' || !battleState.ended || settledBattleRef.current) return;
    settledBattleRef.current = true;

    const capturedReplay = controllerRef.current?.exportReplay() || null;
    const cloudPatch: Record<string, string> = {};

    if (capturedReplay) {
      const nextReplays = mergeRecentReplays([capturedReplay], recentReplaysRef.current);
      recentReplaysRef.current = nextReplays;
      setRecentReplays(nextReplays);
      setLastFinishedReplay(capturedReplay);
      writeLocalJSON('recentReplays', nextReplays);
      Object.assign(cloudPatch, buildCloudReplayPayload(nextReplays));
    }

    if (mode === 'pve') {
      const won = battleState.winner === battleState.p1.name;
      const nextStreak = won ? stats.streak + 1 : 0;
      const nextStats: SavedStats = {
        streak: nextStreak,
        bestStreak: Math.max(stats.bestStreak, nextStreak),
        wins: stats.wins + (won ? 1 : 0),
        games: stats.games + 1,
      };
      setStats(nextStats);
      writeLocalJSON('stats', nextStats);
      cloudPatch.stats = JSON.stringify(nextStats);
      if (won && nextStats.bestStreak > 0) {
        void submitWinStreak(nextStats.bestStreak, 1);
      }
    }

    if (Object.keys(cloudPatch).length > 0) {
      // Single batched event-driven cloud save on battle settlement (Toy Checklist §7)
      void saveCloudKeys(cloudPatch).then(res => {
        if (capturedReplay) {
          if (res.ok) {
            setReplayCloudSynced(true);
            setReplaySaveNote(`已自动保存至近 ${MAX_RECENT_REPLAYS} 场云端回放`);
          } else {
            setReplaySaveNote(`已自动保存至近 ${MAX_RECENT_REPLAYS} 场本地回放`);
          }
        }
      });
    }
  }, [screen, battleState.ended, battleState.winner, battleState.p1.name, mode]);

  const currentFormat = FORMAT_OPTIONS.find(f => f.id === formatId) || FORMAT_OPTIONS[0];

  const speedDelayToAccel = (ms: number) => (ms <= 300 ? 2.2 : ms >= 1600 ? 0.85 : 1.15);

  const handleSaveCustomTeams = (next: SavedCustomTeam[]) => {
    setCustomTeams(next);
    writeLocalJSON('customTeams', next);
  };

  const handleOpenTeamBuilder = () => {
    controllerRef.current?.destroy();
    controllerRef.current = null;
    replayControllerRef.current?.destroy();
    replayControllerRef.current = null;
    battleStageRef.current?.skipAll();
    setActiveReplay(null);
    setTooltipTarget(null);
    setIsPlayingVfx(false);
    setThinkingSide(null);
    setScreen('teambuilder');
  };

  const startReplay = (replay: BattleReplay) => {
    controllerRef.current?.destroy();
    controllerRef.current = null;
    replayControllerRef.current?.destroy();
    replayControllerRef.current = null;
    battleStageRef.current?.skipAll();
    setTooltipTarget(null);
    setPaused(false);
    setIsPlayingVfx(false);
    setThinkingSide(null);
    setThinkingLabel('');
    setCoachHint('');
    setReplayModalOpen(false);
    setActiveReplay(replay);

    const replayCtrl = new ChampionsReplayController(
      replay,
      nextState => setBattleState(nextState),
      prog => setReplayProgress(prog),
      async ev => {
        await battleStageRef.current?.handleVfxEvent(ev);
      },
      playing => setIsPlayingVfx(playing)
    );
    replayCtrl.setInstantMode(instantMode);
    replayControllerRef.current = replayCtrl;
    setBattleState(createInitialBattleState(replay.isDoubles, replay.p1Name, replay.p2Name));
    setReplayProgress({
      currentTurn: 0,
      totalTurns: replayCtrl.getTotalTurns(),
      playing: true,
      ended: false,
      speed: 1,
    });
    setScreen('replay');

    // Start after BattleStage mounts so opening switch-in VFX renders cleanly
    requestAnimationFrame(() => {
      if (replayControllerRef.current !== replayCtrl) return;
      battleStageRef.current?.setAcceleration(1.15);
      replayCtrl.start(true);
    });
  };

  const handleDeleteReplay = (id: string) => {
    const next = recentReplaysRef.current.filter(r => r.id !== id);
    recentReplaysRef.current = next;
    setRecentReplays(next);
    writeLocalJSON('recentReplays', next);
    if (lastFinishedReplay?.id === id) setLastFinishedReplay(null);
    void saveCloudKeys(buildCloudReplayPayload(next)).then(res => {
      if (res.ok) setReplayCloudSynced(true);
    });
  };

  const handleRefreshCloudReplays = async () => {
    setReplayCloudLoading(true);
    setReplayCloudMessage(undefined);
    const cloud = await loadCloudKeys(CLOUD_REPLAY_KEYS);
    if (cloud.fromCloud) {
      setReplayCloudSynced(true);
      const cloudList = parseCloudReplayPayload(cloud.data);
      const merged = mergeRecentReplays(recentReplaysRef.current, cloudList);
      recentReplaysRef.current = merged;
      setRecentReplays(merged);
      writeLocalJSON('recentReplays', merged);
      setReplayCloudMessage(
        cloudList.length > 0 ? `已从 B 站云存档同步 ${cloudList.length} 场回放` : '云端暂无历史回放记录'
      );
    } else {
      setReplayCloudMessage(cloud.error || '当前处于本地/预览环境，已显示本地缓存回放');
    }
    setReplayCloudLoading(false);
  };

  const handleChangeReplaySpeed = (speed: number) => {
    replayControllerRef.current?.setSpeed(speed);
    battleStageRef.current?.setAcceleration(Math.max(0.75, Math.min(2.6, speed * 1.1)));
  };

  const startBattle = (overrideMode?: ArenaMode) => {
    const activeMode = overrideMode || mode;
    if (!currentFormat.isRandom && p1TeamId === 'custom') {
      const check = packPasteTeam(customPaste);
      if (check.error) {
        setPasteError(check.error);
        return;
      }
    }
    setPasteError('');

    const customP1 = customTeams.find(t => t.id === p1TeamId);
    const customP2 = customTeams.find(t => t.id === p2TeamId);
    const p1PackedTeam = customP1 ? Teams.pack(builderMonsToSets(customP1.mons) as any) : undefined;
    const p2PackedTeam = customP2 ? Teams.pack(builderMonsToSets(customP2.mons) as any) : undefined;

    controllerRef.current?.destroy();
    replayControllerRef.current?.destroy();
    replayControllerRef.current = null;
    battleStageRef.current?.skipAll();
    settledBattleRef.current = false;
    setActiveReplay(null);
    setLastFinishedReplay(null);
    setReplaySaveNote('');
    setPaused(false);
    setIsPlayingVfx(false);
    setCoachHint('');
    setThinkingSide(null);
    setThinkingLabel('');

    const p1Display =
      activeMode === 'pve'
        ? profile.nickname || '训练家'
        : formatBrainLabel(p1Brain, p1Style, '蓝方');
    const p2Display = formatBrainLabel(p2Brain, p2Style, activeMode === 'pve' ? '冠军对手' : '红方');

    const ctrl = new ChampionsBattleController(
      {
        mode: activeMode,
        formatId,
        p1Name: p1Display,
        p2Name: p2Display,
        p1TeamId,
        p2TeamId,
        p1CustomPaste: customPaste,
        p1PackedTeam,
        p2PackedTeam,
        p1Brain,
        p2Brain,
        p1TacticalStyle: p1Style,
        p2TacticalStyle: p2Style,
      },
      nextState => setBattleState(nextState),
      (side, lbl) => {
        setThinkingSide(side);
        setThinkingLabel(lbl);
      },
      async ev => {
        await battleStageRef.current?.handleVfxEvent(ev);
      },
      playing => setIsPlayingVfx(playing)
    );
    ctrl.setSpeedDelay(speedDelay);
    ctrl.setInstantMode(instantMode);
    battleStageRef.current?.setAcceleration(activeMode === 'ai-arena' ? speedDelayToAccel(speedDelay) : 1.15);
    controllerRef.current = ctrl;
    setMode(activeMode);
    setBattleState(createInitialBattleState(currentFormat.isDoubles, p1Display, p2Display));
    setScreen('battle');
    void ctrl.start();
  };

  const handleBackToLobby = () => {
    controllerRef.current?.destroy();
    controllerRef.current = null;
    replayControllerRef.current?.destroy();
    replayControllerRef.current = null;
    battleStageRef.current?.skipAll();
    setActiveReplay(null);
    setIsPlayingVfx(false);
    setThinkingSide(null);
    setScreen('lobby');
  };

  const handleTogglePause = () => {
    const next = !paused;
    setPaused(next);
    controllerRef.current?.setPaused(next);
  };

  const handleChangeSpeed = (ms: number) => {
    setSpeedDelay(ms);
    controllerRef.current?.setSpeedDelay(ms);
    battleStageRef.current?.setAcceleration(speedDelayToAccel(ms));
  };

  const handleSkipTurn = () => {
    controllerRef.current?.skipPlayback();
  };

  const handleToggleInstantMode = () => {
    setInstantMode(prev => !prev);
  };

  const handleAskCoach = async () => {
    if (!battleState.p1Request || coachLoading) return;
    setCoachLoading(true);
    try {
      const coachCfg = p1Brain.enabled && p1Brain.apiKey.trim() ? p1Brain : p2Brain;
      const decision =
        coachCfg.enabled && coachCfg.apiKey.trim()
          ? await chooseLLMAction(battleState.p1Request, battleState, 'p1', coachCfg)
          : chooseTacticalAction(battleState.p1Request, battleState, 'p1', 'balanced');
      setCoachHint(`${decision.thought}（推荐指令：${decision.command}）`);
    } finally {
      setCoachLoading(false);
    }
  };

  const handleOpenRank = async () => {
    setRankModalOpen(true);
    if (rankRows.length === 0) {
      await handleRefreshRank();
    }
  };

  const handleRefreshRank = async () => {
    setRankLoading(true);
    const res = await fetchLeaderboard(1);
    setRankRows(res.rows);
    setMyRank(res.myRank);
    setRankFromCloud(res.fromCloud);
    setRankError(res.error);
    setRankLoading(false);
  };

  const handleSyncCloud = async (): Promise<string> => {
    writeLocalJSON('p1Brain', p1Brain);
    writeLocalJSON('p2Brain', p2Brain);
    writeLocalJSON('shareKey', shareKey);
    const res = await saveCloudKeys({
      llm_cfg: JSON.stringify({ p1Brain, p2Brain, shareKey }),
      stats: JSON.stringify(stats),
    });
    return res.ok ? '已同步至 B 站云存档' : res.error || '已保存在本机';
  };

  const anyLLMEnabled =
    (p1Brain.enabled && Boolean(p1Brain.apiKey.trim())) ||
    (p2Brain.enabled && Boolean(p2Brain.apiKey.trim()));

  return (
    <div className="app-shell">
      {/* Persistent Top Navigation Header */}
      <header className="top-nav">
        <div className="brand-group" onClick={screen !== 'lobby' ? handleBackToLobby : undefined} role="banner">
          <span className="brand-mark">C</span>
          <div className="brand-copy">
            <h1>宝可梦 Champions 对战模拟器</h1>
          </div>
        </div>

        <div className="nav-actions">
          <button
            type="button"
            className={`btn btn-nav ${screen === 'teambuilder' ? 'btn-llm-active' : ''}`}
            onClick={screen === 'teambuilder' ? handleBackToLobby : handleOpenTeamBuilder}
          >
            {screen === 'teambuilder' ? '返回大厅' : `队伍构建器${customTeams.length ? ` (${customTeams.length})` : ''}`}
          </button>
          <button
            type="button"
            className={`btn btn-nav ${screen === 'replay' ? 'btn-llm-active' : ''}`}
            onClick={() => setReplayModalOpen(true)}
          >
            回放 ({recentReplays.length}/{MAX_RECENT_REPLAYS})
          </button>
          <button
            type="button"
            className={`btn btn-nav ${anyLLMEnabled ? 'btn-llm-active' : ''}`}
            onClick={() => setLlmModalOpen(true)}
          >
            {anyLLMEnabled ? 'LLM已就绪' : 'AI大脑设置'}
          </button>
          <button type="button" className="btn btn-nav" onClick={handleOpenRank}>
            连胜榜 ({stats.bestStreak})
          </button>
          {(screen === 'battle' || screen === 'replay') && (
            <button type="button" className="btn btn-nav" onClick={handleBackToLobby}>
              返回大厅
            </button>
          )}
        </div>
      </header>

      {/* Main View */}
      {screen === 'teambuilder' ? (
        <TeamBuilder
          teams={customTeams}
          activeTeamId={customTeams.some(t => t.id === p1TeamId) ? p1TeamId : null}
          onSaveTeams={handleSaveCustomTeams}
          onUseTeamInLobby={(teamId, fmtId) => {
            setP1TeamId(teamId);
            setFormatId(fmtId);
            setScreen('lobby');
          }}
          onBack={handleBackToLobby}
        />
      ) : screen === 'lobby' ? (
        <main className="lobby-main">
          {/* Mode Selector */}
          <section className="mode-grid" aria-label="玩法模式选择">
            <button
              type="button"
              className={`mode-card ${mode === 'pve' ? 'selected' : ''}`}
              onClick={() => setMode('pve')}
            >
              <h2>亲自上场对战</h2>
              <p>内置本地战术 AI 开局即打，也可以填自己的 API Key 挑战大模型对手。</p>
            </button>

            <button
              type="button"
              className={`mode-card ${mode === 'ai-arena' ? 'selected mode-arena' : ''}`}
              onClick={() => setMode('ai-arena')}
            >
              <h2>AI 斗蛐蛐观战</h2>
              <p>蓝方与红方全自动对战，支持免费战术 AI 互殴或接入双大模型实时心理博弈。</p>
            </button>
          </section>

          {/* Format Selection */}
          <section className="lobby-section">
            <div className="section-head">
              <h3>选择对战规则</h3>
            </div>
            <div className="format-grid">
              {FORMAT_OPTIONS.map(f => (
                <button
                  key={f.id}
                  type="button"
                  className={`format-card ${formatId === f.id ? 'selected' : ''}`}
                  onClick={() => setFormatId(f.id)}
                >
                  <div className="format-top">
                    <strong>{f.name}</strong>
                    <span className="format-badge">{f.badge}</span>
                  </div>
                  <p>{f.description}</p>
                </button>
              ))}
            </div>
          </section>

          {/* Team Selection */}
          {!currentFormat.isRandom && (
            <section className="lobby-section">
              <div className="section-head">
                <h3>选择出战队伍</h3>
                <button type="button" className="btn btn-mini btn-ps-primary" onClick={handleOpenTeamBuilder}>
                  打开队伍构建器
                </button>
              </div>

              <div className="rental-grid">
                {customTeams.map(ct => (
                  <button
                    key={ct.id}
                    type="button"
                    className={`rental-card ${p1TeamId === ct.id ? 'selected' : ''}`}
                    onClick={() => setP1TeamId(ct.id)}
                  >
                    <div className="rental-head">
                      <strong>{ct.name}</strong>
                      <span>自建队 ({ct.mons.length}只)</span>
                    </div>
                    <p>通过 Champions 队伍构建器保存的自定义配置，可随时返回微调。</p>
                    <div className="rental-icons">
                      {ct.mons.slice(0, 6).map(m => (
                        <img key={m.id} src={getSpriteUrl(m.species)} alt={m.species} loading="lazy" />
                      ))}
                    </div>
                  </button>
                ))}
                {RENTAL_TEAMS.map(rt => (
                  <button
                    key={rt.id}
                    type="button"
                    className={`rental-card ${p1TeamId === rt.id ? 'selected' : ''}`}
                    onClick={() => {
                      setP1TeamId(rt.id);
                      if (p2TeamId === rt.id) {
                        const other = RENTAL_TEAMS.find(x => x.id !== rt.id);
                        if (other) setP2TeamId(other.id);
                      }
                    }}
                  >
                    <div className="rental-head">
                      <strong>{rt.name}</strong>
                      <span>{rt.archetype}</span>
                    </div>
                    <p>{rt.summary}</p>
                    <div className="rental-icons">
                      {rt.leadIcons.map(id => (
                        <img key={id} src={getSpriteUrl(id)} alt={id} loading="lazy" />
                      ))}
                    </div>
                  </button>
                ))}
              </div>

              <div className="custom-team-bar">
                <div className="opponent-picker">
                  <label>
                    <span>红方队伍：</span>
                    <select value={p2TeamId} onChange={e => setP2TeamId(e.target.value)}>
                      {customTeams.map(ct => (
                        <option key={ct.id} value={ct.id}>
                          自建：{ct.name} ({ct.mons.length}只)
                        </option>
                      ))}
                      {RENTAL_TEAMS.map(rt => (
                        <option key={rt.id} value={rt.id}>
                          {rt.name}（{rt.archetype}）
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={`btn btn-chip ${p1TeamId === 'custom' ? 'active' : ''}`}
                    onClick={() => setP1TeamId(p1TeamId === 'custom' ? RENTAL_TEAMS[0].id : 'custom')}
                  >
                    {p1TeamId === 'custom' ? '收起文本导入' : '快速粘贴 Showdown 文本'}
                  </button>
                </div>

                {p1TeamId === 'custom' && (
                  <div className="paste-box">
                    <textarea
                      rows={5}
                      value={customPaste}
                      onChange={e => setCustomPaste(e.target.value)}
                      placeholder="粘贴标准 Pokémon Showdown 导出格式队伍（本地解析校验，不上传服务器）"
                    />
                    {pasteError && <p className="paste-err">{pasteError}</p>}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Brain Matchup Summary + Launch CTA */}
          <section className="launch-panel">
            <div className="matchup-summary">
              <div className="matchup-side blue-side">
                <span className="matchup-role">{mode === 'pve' ? '蓝方（你）' : '蓝方大脑'}</span>
                <strong>
                  {mode === 'pve'
                    ? `${profile.nickname || '训练家'}`
                    : formatBrainLabel(p1Brain, p1Style, '蓝方')}
                </strong>
              </div>
              <span className="vs-badge">VS</span>
              <div className="matchup-side red-side">
                <span className="matchup-role">{mode === 'pve' ? '红方对手' : '红方大脑'}</span>
                <strong>{formatBrainLabel(p2Brain, p2Style, mode === 'pve' ? '对手' : '红方')}</strong>
              </div>
            </div>

            <div className="launch-buttons">
              <button type="button" className="btn btn-secondary" onClick={() => setLlmModalOpen(true)}>
                配置 AI 大脑
              </button>
              <button type="button" className="btn btn-gold btn-launch" onClick={() => startBattle()}>
                {mode === 'pve' ? '开始对战' : '开始斗蛐蛐'}
              </button>
            </div>
          </section>

          <footer className="lobby-footer">
            民间同人对战模拟器，战斗逻辑基于开源 Pokémon Showdown Champions 内核本地运行。Pokémon 及相关角色版权归 Nintendo、Creatures 与 GAME FREAK 所有。
          </footer>
        </main>
      ) : (
        <main className="battle-layout">
          <div className="battle-primary">
            <BattleStage
              ref={battleStageRef}
              state={battleState}
              thinkingSide={thinkingSide}
              thinkingLabel={thinkingLabel}
              p1Label={battleState.p1.name}
              p2Label={battleState.p2.name}
              isPlayingVfx={isPlayingVfx}
              instantMode={instantMode}
              onSkipTurn={
                screen === 'replay'
                  ? () => replayControllerRef.current?.skipCurrentTurn()
                  : handleSkipTurn
              }
              onToggleInstantMode={handleToggleInstantMode}
              onInspectPokemon={setTooltipTarget}
            />

            {screen === 'replay' && activeReplay ? (
              <ReplayControls
                replay={activeReplay}
                progress={replayProgress}
                onTogglePlay={() => replayControllerRef.current?.togglePlay()}
                onRestart={() => replayControllerRef.current?.restart()}
                onPrevTurn={() => replayControllerRef.current?.prevTurn()}
                onNextTurn={() => replayControllerRef.current?.nextTurn()}
                onSeekTurn={turn => replayControllerRef.current?.seekToTurn(turn)}
                onSeekEnd={() => replayControllerRef.current?.seekToEnd()}
                onChangeSpeed={handleChangeReplaySpeed}
                onOpenLibrary={() => setReplayModalOpen(true)}
                onBackToLobby={() => {
                  setTooltipTarget(null);
                  handleBackToLobby();
                }}
              />
            ) : (
              <CommandDeck
                mode={mode}
                state={battleState}
                paused={paused}
                speedDelay={speedDelay}
                coachLoading={coachLoading}
                coachHint={coachHint}
                coachEnabled={true}
                onSubmitChoice={cmd => {
                  setTooltipTarget(null);
                  controllerRef.current?.submitPlayerChoice(cmd);
                }}
                onTogglePause={handleTogglePause}
                onChangeSpeed={handleChangeSpeed}
                onAskCoach={handleAskCoach}
                onRestart={() => {
                  setTooltipTarget(null);
                  startBattle(mode);
                }}
                onBackToLobby={() => {
                  setTooltipTarget(null);
                  handleBackToLobby();
                }}
                onOpenLLMSettings={() => setLlmModalOpen(true)}
                onForfeit={() => controllerRef.current?.forfeit()}
                onInspectPokemon={setTooltipTarget}
                replaySaveNote={replaySaveNote}
                onWatchReplay={lastFinishedReplay ? () => startReplay(lastFinishedReplay) : undefined}
                onDownloadReplay={
                  lastFinishedReplay
                    ? () => {
                        const ok = downloadReplayFile(lastFinishedReplay);
                        if (!ok) {
                          setReplaySaveNote('当前环境限制直接下载，请在「回放」中复制数据');
                        }
                      }
                    : undefined
                }
              />
            )}

            <PokemonTooltip
              target={tooltipTarget}
              state={battleState}
              onClose={() => setTooltipTarget(null)}
            />

            {/* Mobile Log Drawer Toggle */}
            <button
              type="button"
              className="mobile-log-toggle"
              onClick={() => setShowLogMobile(v => !v)}
            >
              {showLogMobile ? '收起实时战报 ▲' : `查看实时中文战报 (${battleState.logs.length}) ▼`}
            </button>
          </div>

          <aside className={`battle-log-panel ${showLogMobile ? 'mobile-open' : ''}`} aria-label="实时战报">
            <div className="log-header">
              <strong>{screen === 'replay' ? '回放战报' : '实时战报'}</strong>
              <span>{screen === 'replay' && activeReplay ? activeReplay.formatName : currentFormat.shortName}</span>
            </div>
            <div className="log-scroll">
              {battleState.logs.map(entry => (
                <div key={entry.id} className={`log-item log-${entry.kind}`}>
                  {entry.text}
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </aside>
        </main>
      )}

      {/* Modals */}
      <LLMSettingsModal
        open={llmModalOpen}
        p1Brain={p1Brain}
        p2Brain={p2Brain}
        p1TacticalStyle={p1Style}
        p2TacticalStyle={p2Style}
        shareKey={shareKey}
        onChangeShareKey={setShareKey}
        onChangeP1Brain={setP1Brain}
        onChangeP2Brain={setP2Brain}
        onChangeP1Style={setP1Style}
        onChangeP2Style={setP2Style}
        onSyncCloud={handleSyncCloud}
        onClose={() => setLlmModalOpen(false)}
      />

      <LeaderboardModal
        open={rankModalOpen}
        loading={rankLoading}
        rows={rankRows}
        myRank={myRank}
        localBestStreak={stats.bestStreak}
        localWins={stats.wins}
        localGames={stats.games}
        fromCloud={rankFromCloud}
        error={rankError}
        onRefresh={handleRefreshRank}
        onClose={() => setRankModalOpen(false)}
      />

      <ReplayModal
        open={replayModalOpen}
        replays={recentReplays}
        cloudSynced={replayCloudSynced}
        cloudLoading={replayCloudLoading}
        cloudMessage={replayCloudMessage}
        onPlayReplay={startReplay}
        onDeleteReplay={handleDeleteReplay}
        onRefreshCloud={() => void handleRefreshCloudReplays()}
        onClose={() => setReplayModalOpen(false)}
      />
    </div>
  );
};

export default App;
