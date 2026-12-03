import React, { useMemo, useState } from 'react';
import {
  ChampionsFormatId,
  TYPE_COLORS,
  TYPE_ZH,
  getMoveInfo,
  getSpeciesInfo,
  getSpriteUrl,
  getZhAbility,
  getZhItem,
  getZhSpecies,
  toID,
} from '../engine/psBridge';
import {
  BuilderMon,
  NATURES,
  SavedCustomTeam,
  StatKey,
  calcBuilderFinalStat,
  createDefaultBuilderMon,
  exportBuilderTeamToPaste,
  getChampionsItemCatalog,
  getChampionsSpeciesCatalog,
  getLegalChampionsMoves,
  importPasteToBuilderMons,
  validateChampionsBuilderTeam,
} from '../engine/teamBuilderData';
import { RENTAL_TEAMS } from '../data/rentalTeams';

interface TeamBuilderProps {
  teams: SavedCustomTeam[];
  activeTeamId: string | null;
  onSaveTeams: (teams: SavedCustomTeam[]) => void;
  onUseTeamInLobby: (teamId: string, formatId: ChampionsFormatId) => void;
  onBack: () => void;
}

const STAT_ROWS: { key: StatKey; label: string }[] = [
  { key: 'hp', label: 'HP' },
  { key: 'atk', label: '物攻' },
  { key: 'def', label: '物防' },
  { key: 'spa', label: '特攻' },
  { key: 'spd', label: '特防' },
  { key: 'spe', label: '速度' },
];

type PickerMode = 'species' | 'item' | 'move-0' | 'move-1' | 'move-2' | 'move-3';

function getStatBarColor(val: number): string {
  if (val >= 150) return '#0ea5e9';
  if (val >= 120) return '#16a34a';
  if (val >= 90) return '#84cc16';
  if (val >= 65) return '#eab308';
  return '#ef4444';
}

export const TeamBuilder: React.FC<TeamBuilderProps> = ({
  teams,
  activeTeamId,
  onSaveTeams,
  onUseTeamInLobby,
  onBack,
}) => {
  const [selectedTeamId, setSelectedTeamId] = useState<string>(() => {
    if (activeTeamId && teams.some(t => t.id === activeTeamId)) return activeTeamId;
    return teams[0]?.id || '';
  });
  const [selectedMonIdx, setSelectedMonIdx] = useState<number>(0);
  const [pickerMode, setPickerMode] = useState<PickerMode>('move-0');
  const [searchText, setSearchText] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [pasteStatus, setPasteStatus] = useState('');
  const [validationResult, setValidationResult] = useState<{ ok: boolean; errors: string[] } | null>(null);

  const speciesCatalog = useMemo(() => getChampionsSpeciesCatalog(), []);
  const itemCatalog = useMemo(() => getChampionsItemCatalog(), []);

  const currentTeam = teams.find(t => t.id === selectedTeamId) || teams[0] || null;
  const safeMonIdx = currentTeam ? Math.min(selectedMonIdx, Math.max(0, currentTeam.mons.length - 1)) : 0;
  const currentMon: BuilderMon | null = currentTeam?.mons[safeMonIdx] || null;

  const updateTeam = (updater: (team: SavedCustomTeam) => SavedCustomTeam) => {
    if (!currentTeam) return;
    setValidationResult(null);
    const next = teams.map(t => (t.id === currentTeam.id ? { ...updater(t), updatedAt: Date.now() } : t));
    onSaveTeams(next);
  };

  const updateCurrentMon = (updater: (mon: BuilderMon) => BuilderMon) => {
    if (!currentTeam || !currentMon) return;
    updateTeam(team => ({
      ...team,
      mons: team.mons.map((m, i) => (i === safeMonIdx ? updater(m) : m)),
    }));
  };

  const handleCreateEmptyTeam = () => {
    const id = `custom-${Date.now()}`;
    const newTeam: SavedCustomTeam = {
      id,
      name: `我的 Champions 队伍 ${teams.length + 1}`,
      formatId: 'gen9championsvgc2026regmd',
      mons: [createDefaultBuilderMon('Pelipper')],
      updatedAt: Date.now(),
    };
    onSaveTeams([newTeam, ...teams]);
    setSelectedTeamId(id);
    setSelectedMonIdx(0);
    setPickerMode('species');
    setSearchText('');
    setValidationResult(null);
  };

  const handleCloneRental = (rentalId: string) => {
    const rental = RENTAL_TEAMS.find(r => r.id === rentalId);
    if (!rental) return;
    const parsed = importPasteToBuilderMons(rental.paste);
    if (parsed.error || parsed.mons.length === 0) return;
    const id = `custom-${Date.now()}`;
    const newTeam: SavedCustomTeam = {
      id,
      name: `${rental.name}（自改）`,
      formatId: 'gen9championsvgc2026regmd',
      mons: parsed.mons,
      updatedAt: Date.now(),
    };
    onSaveTeams([newTeam, ...teams]);
    setSelectedTeamId(id);
    setSelectedMonIdx(0);
    setPickerMode('move-0');
    setSearchText('');
    setValidationResult(null);
  };

  const handleDeleteTeam = () => {
    if (!currentTeam) return;
    const rest = teams.filter(t => t.id !== currentTeam.id);
    onSaveTeams(rest);
    setSelectedTeamId(rest[0]?.id || '');
    setSelectedMonIdx(0);
    setValidationResult(null);
  };

  const handleAddMon = () => {
    if (!currentTeam || currentTeam.mons.length >= 6) return;
    const existingIds = new Set<string>(currentTeam.mons.map(m => String(toID(m.species))));
    const nextCandidate = speciesCatalog.find(s => !existingIds.has(s.id))?.name || 'Archaludon';
    const newMon = createDefaultBuilderMon(nextCandidate);
    const nextIdx = currentTeam.mons.length;
    updateTeam(team => ({ ...team, mons: [...team.mons, newMon] }));
    setSelectedMonIdx(nextIdx);
    setPickerMode('species');
    setSearchText('');
  };

  const handleRemoveMon = (idx: number) => {
    if (!currentTeam) return;
    updateTeam(team => ({ ...team, mons: team.mons.filter((_, i) => i !== idx) }));
    setSelectedMonIdx(Math.max(0, idx - 1));
  };

  const handleValidate = () => {
    if (!currentTeam) return;
    const res = validateChampionsBuilderTeam(currentTeam.mons, currentTeam.formatId);
    setValidationResult(res);
  };

  const handleOpenImportExport = () => {
    setPasteDraft(currentTeam ? exportBuilderTeamToPaste(currentTeam.mons) : '');
    setPasteStatus('');
    setImportOpen(true);
  };

  const handleApplyPaste = () => {
    const res = importPasteToBuilderMons(pasteDraft);
    if (res.error || res.mons.length === 0) {
      setPasteStatus(res.error || '导入失败');
      return;
    }
    if (!currentTeam) {
      const id = `custom-${Date.now()}`;
      onSaveTeams([
        {
          id,
          name: '导入的 Champions 队伍',
          formatId: 'gen9championsvgc2026regmd',
          mons: res.mons,
          updatedAt: Date.now(),
        },
        ...teams,
      ]);
      setSelectedTeamId(id);
    } else {
      updateTeam(team => ({ ...team, mons: res.mons }));
    }
    setSelectedMonIdx(0);
    setImportOpen(false);
    setPasteStatus('');
  };

  const handleCopyPaste = async () => {
    try {
      await navigator.clipboard.writeText(pasteDraft);
      setPasteStatus('已复制 Showdown 队伍文本到剪贴板');
    } catch {
      setPasteStatus('请手动全选文本框复制');
    }
  };

  // Current Pokémon derived data
  const spInfo = currentMon ? getSpeciesInfo(currentMon.species) : null;
  const spCatalogEntry = currentMon
    ? speciesCatalog.find(s => s.id === toID(currentMon.species)) || null
    : null;
  const legalAbilities = useMemo(() => {
    if (!spInfo) return [];
    return Array.from(
      new Set(Object.values(spInfo.abilities || {}).filter((v): v is string => typeof v === 'string' && v.length > 0))
    );
  }, [spInfo]);
  const legalMoves = useMemo(
    () => (currentMon ? getLegalChampionsMoves(currentMon.species) : []),
    [currentMon?.species]
  );

  // Filtered search results for the active Showdown picker panel
  const q = searchText.trim().toLowerCase();

  const filteredSpecies = useMemo(() => {
    if (pickerMode !== 'species') return [];
    if (!q) return speciesCatalog.slice(0, 80);
    return speciesCatalog
      .filter(
        s =>
          s.zhName.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.types.some(t => (TYPE_ZH[t] || t).includes(q) || t.toLowerCase().includes(q))
      )
      .slice(0, 80);
  }, [pickerMode, q, speciesCatalog]);

  const filteredItems = useMemo(() => {
    if (pickerMode !== 'item') return [];
    const matchedMegas = new Set<string>((spCatalogEntry?.megaStones || []).map(x => String(toID(x))));
    const base = !q
      ? itemCatalog
      : itemCatalog.filter(it => it.zhName.toLowerCase().includes(q) || it.name.toLowerCase().includes(q));
    return [...base]
      .sort((a, b) => {
        const am = matchedMegas.has(a.id) ? 1 : 0;
        const bm = matchedMegas.has(b.id) ? 1 : 0;
        if (am !== bm) return bm - am;
        return a.zhName.localeCompare(b.zhName, 'zh-CN');
      })
      .slice(0, 80);
  }, [pickerMode, q, itemCatalog, spCatalogEntry]);

  const filteredMoves = useMemo(() => {
    if (!pickerMode.startsWith('move-')) return [];
    if (!q) return legalMoves;
    return legalMoves.filter(
      m =>
        m.zhName.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.zhType.includes(q) ||
        m.type.toLowerCase().includes(q)
    );
  }, [pickerMode, q, legalMoves]);

  const totalSP = currentMon
    ? STAT_ROWS.reduce((acc, r) => acc + (Number(currentMon.evs[r.key]) || 0), 0)
    : 0;
  const remainingSP = 66 - totalSP;
  const activeNatureObj = NATURES.find(n => n.name === (currentMon?.nature || 'Serious')) || NATURES[20];

  const handleChangeSP = (stat: StatKey, rawVal: number) => {
    if (!currentMon) return;
    const clamped = Math.max(0, Math.min(32, Math.round(Number.isFinite(rawVal) ? rawVal : 0)));
    updateCurrentMon(m => ({
      ...m,
      evs: { ...m.evs, [stat]: clamped },
    }));
  };

  const applyQuickSpread = (evs: Record<StatKey, number>, nature?: string) => {
    updateCurrentMon(m => ({
      ...m,
      evs,
      nature: nature || m.nature,
    }));
  };

  const toggleNatureStat = (stat: Exclude<StatKey, 'hp'>, dir: 'plus' | 'minus') => {
    if (!currentMon) return;
    const curPlus = activeNatureObj.plus;
    const curMinus = activeNatureObj.minus;
    let nextPlus = curPlus;
    let nextMinus = curMinus;
    if (dir === 'plus') {
      nextPlus = stat;
      if (!nextMinus || nextMinus === stat) nextMinus = stat === 'spa' ? 'atk' : 'spa';
    } else {
      nextMinus = stat;
      if (!nextPlus || nextPlus === stat) nextPlus = stat === 'atk' ? 'spa' : 'atk';
    }
    const found = NATURES.find(n => n.plus === nextPlus && n.minus === nextMinus);
    if (found) updateCurrentMon(m => ({ ...m, nature: found.name }));
  };

  return (
    <main className="tb-page">
      {/* Top Toolbar */}
      <div className="tb-topbar">
        <div className="tb-topbar-left">
          <button type="button" className="btn btn-mini" onClick={onBack}>
            返回大厅
          </button>
          <h2>Champions 队伍构建器</h2>
        </div>
        <div className="tb-topbar-actions">
          <button type="button" className="btn btn-mini" onClick={handleCreateEmptyTeam}>
            新建空白队
          </button>
          <select
            className="tb-select"
            value=""
            onChange={e => {
              if (e.target.value) handleCloneRental(e.target.value);
            }}
            aria-label="从租借队复制微调"
          >
            <option value="">从租借队复制微调...</option>
            {RENTAL_TEAMS.map(rt => (
              <option key={rt.id} value={rt.id}>
                复制：{rt.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-mini" onClick={handleOpenImportExport}>
            导入 / 导出文本
          </button>
          {currentTeam && (
            <>
              <button type="button" className="btn btn-mini" onClick={handleValidate}>
                校验合法性
              </button>
              <button
                type="button"
                className="btn btn-ps-primary btn-mini"
                onClick={() => onUseTeamInLobby(currentTeam.id, currentTeam.formatId)}
              >
                保存并去对战
              </button>
            </>
          )}
        </div>
      </div>

      {/* Saved Teams Selector Strip */}
      <div className="tb-team-bar">
        {teams.length === 0 ? (
          <div className="tb-empty-hint">
            <span>还没有自定义队伍，点击上方「新建空白队」或直接「从租借队复制微调」开始构筑！</span>
          </div>
        ) : (
          teams.map(t => (
            <button
              key={t.id}
              type="button"
              className={`tb-saved-tab ${t.id === currentTeam?.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedTeamId(t.id);
                setSelectedMonIdx(0);
                setValidationResult(null);
              }}
            >
              <span className="tb-saved-name">{t.name}</span>
              <span className="tb-saved-icons">
                {t.mons.slice(0, 6).map(m => (
                  <img key={m.id} src={getSpriteUrl(m.species)} alt={getZhSpecies(m.species)} />
                ))}
              </span>
            </button>
          ))
        )}
      </div>

      {currentTeam && (
        <>
          {/* Team Meta Bar */}
          <div className="tb-meta-bar">
            <label className="tb-inline-field">
              <span>队名</span>
              <input
                type="text"
                className="text-input tb-name-input"
                value={currentTeam.name}
                maxLength={28}
                onChange={e => updateTeam(t => ({ ...t, name: e.target.value }))}
              />
            </label>
            <label className="tb-inline-field">
              <span>校验赛制</span>
              <select
                className="tb-select"
                value={currentTeam.formatId}
                onChange={e =>
                  updateTeam(t => ({ ...t, formatId: e.target.value as ChampionsFormatId }))
                }
              >
                <option value="gen9championsvgc2026regmd">VGC 2026 双打 (Reg M-D)</option>
                <option value="gen9championsbssregmd">级别单打 (Reg M-D)</option>
              </select>
            </label>
            <button type="button" className="btn btn-mini danger-text" onClick={handleDeleteTeam}>
              删除此队
            </button>
          </div>

          {validationResult && (
            <div className={`tb-validate-banner ${validationResult.ok ? 'ok' : 'err'}`}>
              {validationResult.ok ? (
                <strong>通过 Pokémon Champions 官方 TeamValidator 合法性校验！可以直接上场对战。</strong>
              ) : (
                <div>
                  <strong>校验未通过（{validationResult.errors.length} 项问题）：</strong>
                  <ul>
                    {validationResult.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Showdown 6-Slot Team Roster Tabs */}
          <div className="tb-slot-bar">
            {currentTeam.mons.map((m, idx) => (
              <div
                key={m.id}
                className={`tb-slot-tab ${idx === safeMonIdx ? 'active' : ''}`}
                onClick={() => setSelectedMonIdx(idx)}
              >
                <img src={getSpriteUrl(m.species)} alt={getZhSpecies(m.species)} />
                <div className="tb-slot-info">
                  <strong>{getZhSpecies(m.species)}</strong>
                  <span>{m.item ? getZhItem(m.item) : '无道具'}</span>
                </div>
                {currentTeam.mons.length > 1 && (
                  <button
                    type="button"
                    className="tb-slot-del"
                    aria-label="移除"
                    onClick={e => {
                      e.stopPropagation();
                      handleRemoveMon(idx);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {currentTeam.mons.length < 6 && (
              <button type="button" className="tb-add-slot-btn" onClick={handleAddMon}>
                + 添加宝可梦 ({currentTeam.mons.length}/6)
              </button>
            )}
          </div>

          {/* Main Official Showdown Set Editor */}
          {currentMon && spInfo && (
            <div className="tb-editor-grid">
              {/* Left Column: Species, Item, Ability, 4 Moves */}
              <div className="tb-card tb-set-card">
                <div className="tb-mon-hero">
                  <div className="tb-sprite-box">
                    <img src={getSpriteUrl(currentMon.species)} alt={spInfo.zhName} />
                  </div>
                  <div className="tb-mon-fields">
                    <div className="tb-field-row">
                      <label>宝可梦</label>
                      <button
                        type="button"
                        className={`tb-picker-trigger ${pickerMode === 'species' ? 'active' : ''}`}
                        onClick={() => {
                          setPickerMode('species');
                          setSearchText('');
                        }}
                      >
                        <strong>{spInfo.zhName}</strong>
                        <span className="tb-en-sub">{spInfo.name}</span>
                      </button>
                    </div>

                    <div className="tb-types-row">
                      {spInfo.types.map(t => (
                        <span
                          key={t}
                          className="ps-type-chip"
                          style={{ backgroundColor: TYPE_COLORS[t] || '#777' }}
                        >
                          {TYPE_ZH[t] || t}
                        </span>
                      ))}
                      <span className="tb-lv-pill">Lv.50 (Champions 固定)</span>
                    </div>

                    <div className="tb-field-row">
                      <label>道具</label>
                      <button
                        type="button"
                        className={`tb-picker-trigger ${pickerMode === 'item' ? 'active' : ''}`}
                        onClick={() => {
                          setPickerMode('item');
                          setSearchText('');
                        }}
                      >
                        <strong>{currentMon.item ? getZhItem(currentMon.item) : '点击选择道具 / 超级石'}</strong>
                      </button>
                    </div>

                    <div className="tb-field-row">
                      <label>特性</label>
                      <select
                        className="tb-select full"
                        value={currentMon.ability}
                        onChange={e => updateCurrentMon(m => ({ ...m, ability: e.target.value }))}
                      >
                        {legalAbilities.map(ab => (
                          <option key={ab} value={ab}>
                            {getZhAbility(ab)} ({ab})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* 4 Move Slots */}
                <div className="tb-moves-block">
                  <div className="tb-block-title">招式配置（点击槽位从下方 Champions 合法招式池选取）</div>
                  <div className="tb-move-slots">
                    {([0, 1, 2, 3] as const).map(mIdx => {
                      const mvName = currentMon.moves[mIdx];
                      const mvInfo = mvName ? getMoveInfo(mvName) : null;
                      const modeKey = `move-${mIdx}` as PickerMode;
                      return (
                        <button
                          key={mIdx}
                          type="button"
                          className={`tb-move-slot ${pickerMode === modeKey ? 'active' : ''}`}
                          onClick={() => {
                            setPickerMode(modeKey);
                            setSearchText('');
                          }}
                        >
                          <span className="tb-slot-num">{mIdx + 1}</span>
                          {mvInfo ? (
                            <>
                              <span
                                className="ps-type-chip"
                                style={{ backgroundColor: TYPE_COLORS[mvInfo.type] || '#777' }}
                              >
                                {mvInfo.zhType}
                              </span>
                              <strong className="tb-mv-name">{mvInfo.zhName}</strong>
                              <small className="tb-mv-meta">
                                {mvInfo.zhCategory}
                                {mvInfo.basePower ? ` ${mvInfo.basePower}` : ''}
                              </small>
                            </>
                          ) : (
                            <span className="tb-mv-empty">点击选择招式...</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Column: Official Showdown Champions Stat Points (SP 0..32, max 66, NO IVs) */}
              <div className="tb-card tb-stats-card">
                <div className="tb-stats-header">
                  <strong>能力点数与性格 (Champions SP)</strong>
                  <span className={`tb-sp-remain ${remainingSP < 0 ? 'over' : ''}`}>
                    剩余点数：{remainingSP} / 66
                  </span>
                </div>

                <div className="tb-spread-presets">
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, 'Jolly')}
                  >
                    物攻速 32/32
                  </button>
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 }, 'Timid')}
                  >
                    特攻速 32/32
                  </button>
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 }, 'Adamant')}
                  >
                    血攻 32/32
                  </button>
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 }, 'Modest')}
                  >
                    血特攻 32/32
                  </button>
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 }, 'Bold')}
                  >
                    血防 32/32
                  </button>
                  <button
                    type="button"
                    className="btn btn-mini"
                    onClick={() => applyQuickSpread({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })}
                  >
                    清零
                  </button>
                </div>

                <div className="tb-table-scroll" role="region" aria-label="能力点数分配表" tabIndex={0}>
                  <table className="tb-stats-table">
                    <thead>
                      <tr>
                        <th>能力</th>
                        <th>种族</th>
                        <th className="tb-col-bar">能力条</th>
                        <th>点数 (0~32)</th>
                        <th>滑块</th>
                        <th>实数</th>
                      </tr>
                    </thead>
                  <tbody>
                    {STAT_ROWS.map(({ key, label }) => {
                      const base = spInfo.baseStats[key];
                      const sp = currentMon.evs[key] || 0;
                      const finalVal = calcBuilderFinalStat(key, base, sp, currentMon.nature, 50);
                      const isPlus = activeNatureObj.plus === key;
                      const isMinus = activeNatureObj.minus === key;
                      return (
                        <tr key={key}>
                          <td className="tb-stat-lbl">
                            {label}
                            {isPlus && <em className="nat-plus">+</em>}
                            {isMinus && <em className="nat-minus">-</em>}
                          </td>
                          <td className="tb-stat-base">{base}</td>
                          <td className="tb-stat-bar-cell">
                            <div className="tb-stat-bar-bg">
                              <div
                                className="tb-stat-bar-fill"
                                style={{
                                  width: `${Math.min(100, Math.round((finalVal / 230) * 100))}%`,
                                  backgroundColor: getStatBarColor(base),
                                }}
                              />
                            </div>
                          </td>
                          <td className="tb-sp-input-cell">
                            <input
                              type="number"
                              min={0}
                              max={32}
                              step={1}
                              value={sp}
                              className="tb-sp-num"
                              onChange={e => handleChangeSP(key, parseInt(e.target.value, 10))}
                            />
                            {key !== 'hp' && (
                              <span className="tb-nat-mini">
                                <button
                                  type="button"
                                  className={isPlus ? 'on-plus' : ''}
                                  title={`性格 +${label}`}
                                  onClick={() => toggleNatureStat(key, 'plus')}
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  className={isMinus ? 'on-minus' : ''}
                                  title={`性格 -${label}`}
                                  onClick={() => toggleNatureStat(key, 'minus')}
                                >
                                  -
                                </button>
                              </span>
                            )}
                          </td>
                          <td className="tb-slider-cell">
                            <input
                              type="range"
                              min={0}
                              max={32}
                              step={1}
                              value={sp}
                              onChange={e => handleChangeSP(key, parseInt(e.target.value, 10))}
                            />
                          </td>
                          <td className={`tb-stat-final ${isPlus ? 'stat-boosted' : isMinus ? 'stat-lowered' : ''}`}>
                            {finalVal}
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>

                <div className="tb-nature-row">
                  <label>性格</label>
                  <select
                    className="tb-select full"
                    value={currentMon.nature}
                    onChange={e => updateCurrentMon(m => ({ ...m, nature: e.target.value }))}
                  >
                    {NATURES.map(n => {
                      const statMap: Record<string, string> = {
                        atk: '物攻',
                        def: '物防',
                        spa: '特攻',
                        spd: '特防',
                        spe: '速度',
                      };
                      const mod = n.plus && n.minus ? `（+${statMap[n.plus]}，-${statMap[n.minus]}）` : '（无修正）';
                      return (
                        <option key={n.id} value={n.name}>
                          {n.zhName} {n.name} {mod}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Official Showdown Bottom Search Picker (Species / Item / Legal Learnset Moves) */}
          {currentMon && (
            <section className="tb-picker-panel">
              <div className="tb-picker-bar">
                <div className="tb-picker-tabs">
                  <button
                    type="button"
                    className={`btn btn-chip ${pickerMode === 'species' ? 'active' : ''}`}
                    onClick={() => {
                      setPickerMode('species');
                      setSearchText('');
                    }}
                  >
                    宝可梦 ({speciesCatalog.length})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-chip ${pickerMode === 'item' ? 'active' : ''}`}
                    onClick={() => {
                      setPickerMode('item');
                      setSearchText('');
                    }}
                  >
                    道具与超级石 ({itemCatalog.length})
                  </button>
                  {([0, 1, 2, 3] as const).map(idx => (
                    <button
                      key={idx}
                      type="button"
                      className={`btn btn-chip ${pickerMode === `move-${idx}` ? 'active' : ''}`}
                      onClick={() => {
                        setPickerMode(`move-${idx}` as PickerMode);
                        setSearchText('');
                      }}
                    >
                      招式 {idx + 1}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="text-input tb-search-input"
                  value={searchText}
                  placeholder={
                    pickerMode === 'species'
                      ? '搜索宝可梦中文名、英文名或属性...'
                      : pickerMode === 'item'
                        ? '搜索道具或超级石...'
                        : '搜索当前宝可梦的 Champions 合法招式...'
                  }
                  onChange={e => setSearchText(e.target.value)}
                />
              </div>

              <div className="tb-picker-list">
                {pickerMode === 'species' &&
                  filteredSpecies.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      className={`tb-list-row ${toID(currentMon.species) === s.id ? 'selected' : ''}`}
                      onClick={() => {
                        const fresh = createDefaultBuilderMon(s.name);
                        updateCurrentMon(old => ({
                          ...fresh,
                          id: old.id,
                          evs: old.evs,
                          nature: old.nature,
                        }));
                        setPickerMode('item');
                        setSearchText('');
                      }}
                    >
                      <img src={getSpriteUrl(s.name)} alt={s.zhName} className="tb-row-sprite" />
                      <span className="tb-row-main">
                        <strong>{s.zhName}</strong>
                        <small>{s.name}</small>
                      </span>
                      <span className="tb-row-types">
                        {s.types.map(t => (
                          <span key={t} className="ps-type-chip" style={{ backgroundColor: TYPE_COLORS[t] || '#777' }}>
                            {TYPE_ZH[t] || t}
                          </span>
                        ))}
                        {s.megaStones.length > 0 && <span className="ps-mega-badge">Mega</span>}
                      </span>
                      <span className="tb-row-stats">
                        HP {s.baseStats.hp} / 攻 {s.baseStats.atk} / 防 {s.baseStats.def} / 特攻 {s.baseStats.spa} / 特防 {s.baseStats.spd} / 速 {s.baseStats.spe}
                      </span>
                    </button>
                  ))}

                {pickerMode === 'item' && (
                  <>
                    <button
                      type="button"
                      className={`tb-list-row ${!currentMon.item ? 'selected' : ''}`}
                      onClick={() => updateCurrentMon(m => ({ ...m, item: '' }))}
                    >
                      <span className="tb-row-main">
                        <strong>无道具</strong>
                        <small>清空当前道具</small>
                      </span>
                    </button>
                    {filteredItems.map(it => {
                      const isMatchingMega = (spCatalogEntry?.megaStones || []).some(
                        ms => toID(ms) === it.id
                      );
                      return (
                        <button
                          key={it.id}
                          type="button"
                          className={`tb-list-row ${toID(currentMon.item) === it.id ? 'selected' : ''} ${isMatchingMega ? 'mega-match' : ''}`}
                          onClick={() => {
                            updateCurrentMon(m => ({ ...m, item: it.name }));
                            setPickerMode('move-0');
                            setSearchText('');
                          }}
                        >
                          <span className="tb-row-main">
                            <strong>
                              {isMatchingMega && <span className="ps-mega-badge">专属Mega</span>}
                              {it.zhName}
                            </strong>
                            <small>{it.name}</small>
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}

                {pickerMode.startsWith('move-') &&
                  filteredMoves.map(mv => {
                    const slotNum = parseInt(pickerMode.split('-')[1], 10) as 0 | 1 | 2 | 3;
                    const alreadyPicked = currentMon.moves.some((x, idx) => idx !== slotNum && toID(x) === mv.id);
                    const isCurrent = toID(currentMon.moves[slotNum]) === mv.id;
                    return (
                      <button
                        key={mv.id}
                        type="button"
                        disabled={alreadyPicked}
                        className={`tb-list-row is-move-row ${isCurrent ? 'selected' : ''}`}
                        onClick={() => {
                          updateCurrentMon(m => {
                            const nextMoves: [string, string, string, string] = [...m.moves];
                            nextMoves[slotNum] = mv.name;
                            return { ...m, moves: nextMoves };
                          });
                          if (slotNum < 3) setPickerMode(`move-${slotNum + 1}` as PickerMode);
                          setSearchText('');
                        }}
                      >
                        <span className="ps-type-chip" style={{ backgroundColor: TYPE_COLORS[mv.type] || '#777' }}>
                          {mv.zhType}
                        </span>
                        <span className="tb-row-main">
                          <strong>{mv.zhName}</strong>
                          <small>{mv.name}</small>
                        </span>
                        <span className="tb-row-stats">
                          {mv.zhCategory} | 威力 {mv.basePower || '-'} | 命中{' '}
                          {mv.accuracy === true ? '必中' : `${mv.accuracy}%`} | PP {mv.maxpp}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Import / Export Modal */}
      {importOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="导入或导出队伍文本"
          onClick={e => {
            if (e.target === e.currentTarget) setImportOpen(false);
          }}
        >
          <div className="modal-card modal-compact">
            <div className="modal-header">
              <div>
                <h2>导入 / 导出 Showdown 队伍文本</h2>
                <p className="modal-sub">支持标准 Showdown 导出格式，老版 EV 数值会自动换算为 Champions SP</p>
              </div>
              <button type="button" className="icon-close" onClick={() => setImportOpen(false)} aria-label="关闭">
                ✕
              </button>
            </div>
            <div className="modal-body">
              <textarea
                className="paste-textarea tb-paste-box"
                rows={12}
                value={pasteDraft}
                onChange={e => setPasteDraft(e.target.value)}
                placeholder="在此粘贴 Showdown 队伍文本，或点下方复制当前队伍..."
              />
              {pasteStatus && <small className="field-hint">{pasteStatus}</small>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-mini" onClick={handleCopyPaste}>
                复制文本
              </button>
              <div className="tb-modal-right-btns">
                <button type="button" className="btn btn-mini" onClick={() => setImportOpen(false)}>
                  取消
                </button>
                <button type="button" className="btn btn-ps-primary btn-mini" onClick={handleApplyPaste}>
                  导入到当前队
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
