/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calibrateSavedGamesAsync,
  computeAIMoveWithCadence,
  computeDeepCoachAnalysis,
  computeFullGameReviewAsync,
  evaluatePositionForDrawAsync,
  scoreRatedPlyAsync,
  scoreRemainingRatedPliesAsync,
} from './chess/aiClient';
import {
  ActiveDrawOffer,
  canHumanOfferDraw,
  DrawDecisionNotice,
  DrawOfferHistoryState,
  evaluateAIDrawOffer,
  evaluateHumanDrawOffer,
  INITIAL_DRAW_HISTORY,
} from './chess/drawOffer';
import {
  applyDrawByAgreement,
  canUndoState,
  createInitialGameState,
  generateLegalMoves,
  getPieceAt,
  isValidSquare,
  makeMove,
  rewindStateStack,
  togglePlannedArrow,
} from './chess/engine';
import {
  createEngineProfileFromElo,
  createEngineProfileFromPreset,
  createRatedOpponentProfileFromElo,
  evaluateBoardWhitePerspective,
  formatEvalScore,
  mapEloToLegacyDifficulty,
  resolveEngineConfig,
} from './chess/evaluation';
import {
  analyzeOpeningAndStrategy,
  OpeningAnalysisResult,
} from './chess/openingBook';
import {
  buildCoachEngineConfig,
  createCoachPlaystyleFromPreset,
  loadCoachPlaystyle,
  saveCoachPlaystyle,
  serializeCoachPlaystyleKey,
  updateCoachPlaystyleKnob,
} from './chess/coachPlaystyle';
import {
  analyzeTactics,
  RecommendedMove,
  TacticsAnalysis,
} from './chess/tacticsHelper';
import {
  clearActiveSession,
  createStoredSession,
  deleteSessionSlot,
  exportSessionToPgn,
  gameStateToFen,
  getSavedSessions,
  loadActiveSession,
  renameSessionSlot,
  saveActiveSession,
  saveSessionSlot,
} from './chess/sessionStorage';
import {
  analyzeOpeningPrinciples,
  OpeningPrinciplesReport,
} from './chess/openingAssistant';
import {
  GameReviewReport,
  TurningPoint,
} from './chess/gameReview';
import {
  evaluateRatedDangerRadar,
  generateRatedConceptHint,
  getRatedDangerRadarMode,
  RatedConceptHint,
  RatedDebriefMoment,
} from './chess/ratedCoach';
import {
  applyRatedMatchResult,
  clearJourneyProfile,
  createInitialJourneyProfile,
  getRankTierForRating,
  getUndoAllowanceForRating,
  isBlunderAlertEnabledForRating,
  isSevereBlunderPly,
  loadJourneyProfile,
  RatedJourneyProfile,
  RatedMatchOutcome,
  RatedMatchResultSummary,
  RatedMatchTermination,
  resolveReplayBranchState,
  SavedGamesCalibrationProgress,
  SavedGamesCalibrationResult,
  saveJourneyProfile,
  ScoredPlayerPly,
  shouldResumeSessionAsRated,
  StartingTierId,
  stripRatedEngineProfileMetadata,
} from './chess/ratedJourney';
import { loadPlayerPuzzleStats } from './chess/puzzles/ratingEngine';
import {
  AIDifficulty,
  AIPresetId,
  AISearchResult,
  BoardRotation,
  ChessEngineConfig,
  CoachPlaystyleKnobs,
  CoachPlaystylePresetId,
  CoachPlaystyleProfile,
  Color,
  EngineProfileState,
  GameMode,
  GameState,
  Move,
  PlannedArrow,
  PromotionPieceType,
  SavedEngineProfile,
  ShellState,
  Square,
  StoredGameSession,
} from './chess/types';
import {
  buildStateStackUpToPly,
  convertSessionToParsedPgnGame,
  convertStateStackToParsedPgnGame,
  formatPgnGameSummary,
} from './chess/pgnParser';
import {
  BranchPlayChoice,
  ParsedPgnGame,
  ReplayBranchOrigin,
} from './chess/pgnTypes';
import { BoardCustomizerModal } from './components/BoardCustomizerModal';
import { ChessBoard } from './components/ChessBoard';
import { DrawOfferBanner } from './components/DrawOfferBanner';
import { EngineCustomizerModal } from './components/EngineCustomizerModal';
import { EvalBar } from './components/EvalBar';
import { GameReviewModal } from './components/GameReviewModal';
import {
  TacticalCoachPanel,
  TopHeaderBar,
  UnderBoardPlayerStrip,
} from './components/GameHud';
import { MasterGamesModal } from './components/MasterGamesModal';
import { PuzzleCoachFocus, PuzzleModeView } from './components/PuzzleModeView';
import { RatedCoachPanel } from './components/RatedCoachPanel';
import { RatedJourneyView } from './components/RatedJourneyView';
import { ReplayModeView } from './components/ReplayModeView';
import { SavedGamesModal } from './components/SavedGamesModal';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import {
  clampCoachPanelWidth,
  computeBoardGridSize,
  DEFAULT_UI_LAYOUT_PREFERENCES,
  EVAL_BAR_RESERVE_PX,
  loadUILayoutPreferences,
  MAX_COACH_WIDTH,
  MIN_COACH_WIDTH,
  saveUILayoutPreferences,
  SPLITTER_WIDTH_PX,
  UILayoutPreferences,
} from './utils/layoutMath';
import {
  flipBoardRotation,
  resolveBoardRotation,
  rotateBoardCCW,
  rotateBoardCW,
} from './utils/boardOrientation';
import { soundFX } from './utils/sound';

const HELPER_STORAGE_KEY = 'caissa_helper_mode';
const BOARD_SUGGESTIONS_STORAGE_KEY = 'caissa_board_suggestions';
const DIFFICULTY_STORAGE_KEY = 'caissa_ai_difficulty';
const ENGINE_PROFILE_STORAGE_KEY = 'caissa_engine_profile_state';
const SAVED_PROFILES_STORAGE_KEY = 'caissa_saved_engine_profiles';
const ENGINE_STATS_STORAGE_KEY = 'caissa_engine_stats';
const GAME_OVER_MODAL_DELAY_MS = 420;

export default function App() {
  const initialPuzzle = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'puzzle' || params.get('puzzle') === '1';
  }, []);
  const initialJourney = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'journey' || params.get('journey') === '1';
  }, []);
  const initialAutostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  }, []);

  // Stored Game Sessions state (persisted in localStorage across app restarts)
  const [activeSession, setActiveSession] = useState<StoredGameSession | null>(() => {
    return loadActiveSession();
  });
  const [savedSessions, setSavedSessions] = useState<StoredGameSession[]>(() => {
    return getSavedSessions();
  });
  const [isSavedGamesOpen, setIsSavedGamesOpen] = useState<boolean>(false);

  // Rated Journey Career Profile & Active Rated Match State
  const [journeyProfile, setJourneyProfile] = useState<RatedJourneyProfile>(() =>
    loadJourneyProfile()
  );
  const [isRatedJourneyGame, setIsRatedJourneyGame] = useState<boolean>(() =>
    Boolean(initialAutostart && shouldResumeSessionAsRated(activeSession))
  );
  const [ratedMatchOpponentElo, setRatedMatchOpponentElo] = useState<number>(() =>
    initialAutostart && shouldResumeSessionAsRated(activeSession) && activeSession?.ratedJourney
      ? activeSession.ratedJourney.opponentElo
      : 600
  );
  const [ratedUndosAllowed, setRatedUndosAllowed] = useState<number>(() =>
    initialAutostart && shouldResumeSessionAsRated(activeSession) && activeSession?.ratedJourney
      ? activeSession.ratedJourney.undosAllowed
      : 3
  );
  const [ratedUndosRemaining, setRatedUndosRemaining] = useState<number>(() =>
    initialAutostart && shouldResumeSessionAsRated(activeSession) && activeSession?.ratedJourney
      ? activeSession.ratedJourney.undosRemaining
      : 3
  );
  const [ratedUndosUsed, setRatedUndosUsed] = useState<number>(() =>
    initialAutostart && shouldResumeSessionAsRated(activeSession) && activeSession?.ratedJourney
      ? activeSession.ratedJourney.undosUsed
      : 0
  );
  const [ratedCoachHintsUsed, setRatedCoachHintsUsed] = useState<number>(0);
  const [ratedScoredPlies, setRatedScoredPlies] = useState<ScoredPlayerPly[]>(
    []
  );
  const [activeRatedConceptHint, setActiveRatedConceptHint] =
    useState<RatedConceptHint | null>(null);
  const [ratedUndoNudge, setRatedUndoNudge] = useState<string | null>(null);
  const [ratedDangerRadarEnabled, setRatedDangerRadarEnabled] =
    useState<boolean>(() => {
      try {
        const stored = localStorage.getItem('caissa_rated_danger_radar_enabled');
        return stored === null ? true : stored !== 'false';
      } catch {
        return true;
      }
    });
  const handleToggleRatedDangerRadar = useCallback(() => {
    setRatedDangerRadarEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('caissa_rated_danger_radar_enabled', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const [puzzleCoachFocus, setPuzzleCoachFocus] =
    useState<PuzzleCoachFocus | null>(null);
  const [puzzleReturnShell, setPuzzleReturnShell] = useState<
    'title' | 'journey'
  >('title');
  const [ratedBlunderAlert, setRatedBlunderAlert] = useState<{
    plyIndex: number;
    turnNumber: number;
    playedSan: string;
    conceptNote?: string;
    undoNudge?: string;
  } | null>(null);
  const [ratedMatchSummary, setRatedMatchSummary] =
    useState<RatedMatchResultSummary | null>(null);
  const [isScoringRatedMatch, setIsScoringRatedMatch] = useState<boolean>(false);
  const [ratedScoringProgress, setRatedScoringProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [isCalibratingSavedGames, setIsCalibratingSavedGames] =
    useState<boolean>(false);
  const [calibrationProgress, setCalibrationProgress] =
    useState<SavedGamesCalibrationProgress | null>(null);
  const [calibrationResult, setCalibrationResult] =
    useState<SavedGamesCalibrationResult | null>(null);

  const liveRatedScoresRef = useRef<Record<number, ScoredPlayerPly>>({});
  const ratedMatchFinalizedRef = useRef<boolean>(false);
  const ratedPlyAbortRef = useRef<AbortController | null>(null);
  const ratedFinalizeAbortRef = useRef<AbortController | null>(null);
  const calibrationAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      calibrationAbortRef.current?.abort();
    };
  }, []);

  const [shellState, setShellState] = useState<ShellState>(() => {
    if (initialPuzzle) return 'puzzles';
    if (initialJourney) return 'journey';
    return initialAutostart ? 'playing' : 'title';
  });
  const [gameMode, setGameMode] = useState<GameMode>(() => {
    if (initialAutostart && activeSession) return activeSession.gameMode;
    return 'ai';
  });
  const [playerColor, setPlayerColor] = useState<Color>(() => {
    if (initialAutostart && activeSession) return activeSession.playerColor;
    return 'w';
  });

  // Granular Engine Profile State (persisted in localStorage, defaults to Casual 1000 or legacy saved difficulty)
  const [engineProfile, setEngineProfile] = useState<EngineProfileState>(() => {
    if (
      initialAutostart &&
      shouldResumeSessionAsRated(activeSession) &&
      activeSession?.ratedJourney
    ) {
      return createRatedOpponentProfileFromElo(
        activeSession.ratedJourney.opponentElo
      );
    }
    if (typeof window === 'undefined') {
      return createEngineProfileFromPreset('casual');
    }
    try {
      const rawProfile = window.localStorage.getItem(ENGINE_PROFILE_STORAGE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile) as Partial<EngineProfileState>;
        if (parsed && typeof parsed.elo === 'number' && parsed.config) {
          return {
            elo: Math.max(400, Math.min(3000, Math.round(parsed.elo))),
            presetId: parsed.presetId ?? 'custom',
            isCustom: Boolean(parsed.isCustom),
            activeSavedProfileId: parsed.activeSavedProfileId ?? null,
            config: resolveEngineConfig(parsed.config),
          };
        }
      }
      const legacySaved = window.localStorage.getItem(DIFFICULTY_STORAGE_KEY);
      if (
        legacySaved === 'novice' ||
        legacySaved === 'casual' ||
        legacySaved === 'intermediate' ||
        legacySaved === 'club'
      ) {
        return createEngineProfileFromPreset(legacySaved);
      }
    } catch {}
    return createEngineProfileFromPreset('casual');
  });

  // Saved Custom Profiles (persisted in localStorage)
  const [savedProfiles, setSavedProfiles] = useState<SavedEngineProfile[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(SAVED_PROFILES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {}
    return [];
  });

  const [isCustomizerOpen, setIsCustomizerOpen] = useState<boolean>(false);
  const [isBoardCustomizerOpen, setIsBoardCustomizerOpen] =
    useState<boolean>(false);

  // Master Games Library & PGN Replay State
  const [isMasterGamesOpen, setIsMasterGamesOpen] = useState<boolean>(false);
  const [activeReplayGame, setActiveReplayGame] =
    useState<ParsedPgnGame | null>(null);
  const [replayInitialPly, setReplayInitialPly] = useState<number>(0);
  const [importedPgnBatch, setImportedPgnBatch] = useState<ParsedPgnGame[]>([]);
  const [replayBranchOrigin, setReplayBranchOrigin] =
    useState<ReplayBranchOrigin | null>(null);
  const [replayReturnShell, setReplayReturnShell] = useState<
    'title' | 'playing' | 'journey'
  >('title');

  // Persisted UI & Board Layout Preferences (theme, coordinates, scale, Tactical Coach split width)
  const [uiPrefs, setUiPrefs] = useState<UILayoutPreferences>(() =>
    loadUILayoutPreferences()
  );
  const uiPrefsRef = useRef<UILayoutPreferences>(uiPrefs);
  useEffect(() => {
    uiPrefsRef.current = uiPrefs;
  }, [uiPrefs]);

  const updateUiPrefs = useCallback(
    (patch: Partial<UILayoutPreferences>, persist = true) => {
      setUiPrefs((prev) => {
        const next: UILayoutPreferences = { ...prev, ...patch };
        uiPrefsRef.current = next;
        if (persist) {
          saveUILayoutPreferences(next);
        }
        return next;
      });
    },
    []
  );

  const resetUiPrefs = useCallback(() => {
    const defaults = { ...DEFAULT_UI_LAYOUT_PREFERENCES };
    uiPrefsRef.current = defaults;
    setUiPrefs(defaults);
    saveUILayoutPreferences(defaults);
  }, []);

  // Persisted Tactical Coach Playstyle Profile (independent from Opponent AI difficulty; Coach always runs at 3000+ GM)
  const [coachPlaystyle, setCoachPlaystyle] = useState<CoachPlaystyleProfile>(
    () => loadCoachPlaystyle()
  );

  const coachPlaystyleKey = useMemo(
    () => serializeCoachPlaystyleKey(coachPlaystyle),
    [coachPlaystyle]
  );

  const handleSelectCoachPlaystylePreset = useCallback(
    (presetId: Exclude<CoachPlaystylePresetId, 'custom'>) => {
      const next = createCoachPlaystyleFromPreset(presetId);
      setCoachPlaystyle(next);
      saveCoachPlaystyle(next);
    },
    []
  );

  const handleChangeCoachPlaystyleKnob = useCallback(
    (key: keyof CoachPlaystyleKnobs, value: number) => {
      setCoachPlaystyle((prev) => {
        const next = updateCoachPlaystyleKnob(prev, key, value);
        saveCoachPlaystyle(next);
        return next;
      });
    },
    []
  );

  const handleResetCoachPlaystyle = useCallback(() => {
    const balanced = createCoachPlaystyleFromPreset('balanced');
    setCoachPlaystyle(balanced);
    saveCoachPlaystyle(balanced);
  }, []);

  // Responsive Viewport & Arena Measurement (adapts seamlessly to window resize and browser zoom)
  const arenaRef = useRef<HTMLElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [arenaSize, setArenaSize] = useState<{ width: number; height: number }>(
    () => ({
      width: typeof window !== 'undefined' ? window.innerWidth : 1440,
      height:
        typeof window !== 'undefined'
          ? Math.max(420, window.innerHeight - 56)
          : 844,
    })
  );

  useEffect(() => {
    const syncViewport = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  useEffect(() => {
    if (
      shellState === 'title' ||
      shellState === 'puzzles' ||
      shellState === 'replay' ||
      shellState === 'journey'
    ) {
      return;
    }
    const node = arenaRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      const style = window.getComputedStyle(node);
      const padX =
        (parseFloat(style.paddingLeft) || 0) +
        (parseFloat(style.paddingRight) || 0);
      const padY =
        (parseFloat(style.paddingTop) || 0) +
        (parseFloat(style.paddingBottom) || 0);
      const nextWidth = Math.max(300, Math.floor(rect.width - padX));
      // Use the smaller of actual arena box height or remaining visible viewport height
      // so zoomed/short screens stay cleanly bounded without clipping.
      const remainingViewportH = Math.max(
        340,
        Math.floor(window.innerHeight - rect.top - padY)
      );
      const boxInnerH = Math.max(340, Math.floor(rect.height - padY));
      const nextHeight =
        window.innerWidth >= 940 && window.innerHeight >= 540
          ? Math.min(boxInnerH, remainingViewportH)
          : remainingViewportH;

      setArenaSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };

    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(node);
    window.addEventListener('resize', measure);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [shellState]);

  // Effective coach & eval bar visibility:
  // Non-spoiler RatedCoachPanel stays available during Rated Journey while Eval Bar & best-move arrows remain strictly off.
  const effectiveCoachPanelOpen = uiPrefs.isCoachPanelOpen;
  const effectiveShowEvalBar = !isRatedJourneyGame && uiPrefs.showEvalBar;

  // Split-pane geometry: side-by-side on desktop & zoomed desktop (>= 940px), stacked on narrow/mobile
  const canUseDesktopSplit = viewportSize.width >= 940;
  const isDesktopSplit = canUseDesktopSplit && effectiveCoachPanelOpen;
  const lockViewportHeight = canUseDesktopSplit && viewportSize.height >= 540;

  const effectiveCoachWidth = useMemo(() => {
    if (!isDesktopSplit) return uiPrefs.coachPanelWidth;
    return clampCoachPanelWidth(uiPrefs.coachPanelWidth, arenaSize.width);
  }, [isDesktopSplit, uiPrefs.coachPanelWidth, arenaSize.width]);

  // Bidirectional Draw Offer state (Human <-> AI and 2-Player Pass & Play)
  const [pendingDrawOffer, setPendingDrawOffer] =
    useState<ActiveDrawOffer | null>(null);
  const [isEvaluatingDrawOffer, setIsEvaluatingDrawOffer] =
    useState<boolean>(false);
  const [drawDecisionNotice, setDrawDecisionNotice] =
    useState<DrawDecisionNotice | null>(null);
  const [drawHistory, setDrawHistory] =
    useState<DrawOfferHistoryState>(INITIAL_DRAW_HISTORY);
  const [drawAgreementNote, setDrawAgreementNote] = useState<string | null>(
    null
  );
  const drawHistoryRef = useRef<DrawOfferHistoryState>(INITIAL_DRAW_HISTORY);
  useEffect(() => {
    drawHistoryRef.current = drawHistory;
  }, [drawHistory]);
  const recentWhiteEvalsRef = useRef<number[]>([]);
  const drawEvalAbortRef = useRef<AbortController | null>(null);

  const boardGeometry = useMemo(() => {
    const boardColWidth = isDesktopSplit
      ? Math.max(320, arenaSize.width - effectiveCoachWidth - SPLITTER_WIDTH_PX)
      : arenaSize.width;
    const underBoardStripHeight = boardColWidth < 360 ? 128 : 108;
    return computeBoardGridSize({
      availableWidth: boardColWidth,
      availableHeight: arenaSize.height,
      boardScale: uiPrefs.boardScale,
      coordinateStyle: uiPrefs.coordinateStyle,
      showHelperBox: !isRatedJourneyGame && uiPrefs.showBoardTooltip,
      showEvalBar: effectiveShowEvalBar,
      underBoardStripHeight,
      isStackedLayout: !canUseDesktopSplit || !lockViewportHeight,
    });
  }, [
    isDesktopSplit,
    arenaSize.width,
    arenaSize.height,
    effectiveCoachWidth,
    uiPrefs.boardScale,
    uiPrefs.coordinateStyle,
    uiPrefs.showBoardTooltip,
    isRatedJourneyGame,
    effectiveShowEvalBar,
    canUseDesktopSplit,
    lockViewportHeight,
  ]);

  // Draggable Tactical Coach vertical splitter state (high-frequency drag data kept in refs)
  const [isDraggingCoach, setIsDraggingCoach] = useState<boolean>(false);
  const coachDragRef = useRef<{
    startX: number;
    startWidth: number;
    containerWidth: number;
    rafId: number | null;
    latestWidth: number;
  } | null>(null);

  useEffect(() => {
    if (!isDraggingCoach) return;

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (e: PointerEvent) => {
      const drag = coachDragRef.current;
      if (!drag) return;
      // Coach panel is on the right: dragging left (negative dx) widens Coach, dragging right narrows it.
      const deltaX = drag.startX - e.clientX;
      const nextWidth = clampCoachPanelWidth(
        drag.startWidth + deltaX,
        drag.containerWidth
      );
      drag.latestWidth = nextWidth;

      if (drag.rafId === null) {
        drag.rafId = window.requestAnimationFrame(() => {
          const current = coachDragRef.current;
          if (!current) return;
          current.rafId = null;
          updateUiPrefs({ coachPanelWidth: current.latestWidth }, false);
        });
      }
    };

    const finishDrag = () => {
      const drag = coachDragRef.current;
      if (drag) {
        if (drag.rafId !== null) {
          window.cancelAnimationFrame(drag.rafId);
        }
        updateUiPrefs({ coachPanelWidth: drag.latestWidth }, true);
        coachDragRef.current = null;
      }
      setIsDraggingCoach(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      const drag = coachDragRef.current;
      if (drag && drag.rafId !== null) {
        window.cancelAnimationFrame(drag.rafId);
      }
    };
  }, [isDraggingCoach, updateUiPrefs]);

  const handleStartCoachResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !isDesktopSplit) return;
      e.preventDefault();
      coachDragRef.current = {
        startX: e.clientX,
        startWidth: effectiveCoachWidth,
        containerWidth: arenaSize.width,
        rafId: null,
        latestWidth: effectiveCoachWidth,
      };
      setIsDraggingCoach(true);
    },
    [isDesktopSplit, effectiveCoachWidth, arenaSize.width]
  );

  const handleCoachDividerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!isDesktopSplit) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateUiPrefs({
          coachPanelWidth: clampCoachPanelWidth(
            effectiveCoachWidth + 24,
            arenaSize.width
          ),
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateUiPrefs({
          coachPanelWidth: clampCoachPanelWidth(
            effectiveCoachWidth - 24,
            arenaSize.width
          ),
        });
      } else if (e.key === 'Home') {
        e.preventDefault();
        updateUiPrefs({
          coachPanelWidth: clampCoachPanelWidth(
            MIN_COACH_WIDTH,
            arenaSize.width
          ),
        });
      } else if (e.key === 'End') {
        e.preventDefault();
        updateUiPrefs({
          coachPanelWidth: clampCoachPanelWidth(
            MAX_COACH_WIDTH,
            arenaSize.width
          ),
        });
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        updateUiPrefs({
          coachPanelWidth: clampCoachPanelWidth(
            DEFAULT_UI_LAYOUT_PREFERENCES.coachPanelWidth,
            arenaSize.width
          ),
        });
      }
    },
    [isDesktopSplit, effectiveCoachWidth, arenaSize.width, updateUiPrefs]
  );

  // Derived legacy AIDifficulty for backward-compatible badges/components
  const aiDifficulty: AIDifficulty = useMemo(() => {
    if (
      engineProfile.presetId === 'novice' ||
      engineProfile.presetId === 'casual' ||
      engineProfile.presetId === 'intermediate' ||
      engineProfile.presetId === 'club'
    ) {
      return engineProfile.presetId;
    }
    return mapEloToLegacyDifficulty(engineProfile.elo);
  }, [engineProfile.presetId, engineProfile.elo]);

  const persistEngineProfile = useCallback((nextProfile: EngineProfileState) => {
    setEngineProfile(nextProfile);
    try {
      window.localStorage.setItem(
        ENGINE_PROFILE_STORAGE_KEY,
        JSON.stringify(nextProfile)
      );
      const legacyTier = mapEloToLegacyDifficulty(nextProfile.elo);
      window.localStorage.setItem(DIFFICULTY_STORAGE_KEY, legacyTier);
    } catch {}
  }, []);

  const handleSelectDifficulty = useCallback(
    (nextDiff: AIDifficulty) => {
      persistEngineProfile(createEngineProfileFromPreset(nextDiff));
    },
    [persistEngineProfile]
  );

  const handleSelectPreset = useCallback(
    (presetId: Exclude<AIPresetId, 'custom'>) => {
      persistEngineProfile(createEngineProfileFromPreset(presetId));
    },
    [persistEngineProfile]
  );

  const handleChangeElo = useCallback(
    (nextElo: number) => {
      persistEngineProfile(createEngineProfileFromElo(nextElo));
    },
    [persistEngineProfile]
  );

  const handleUpdateCustomConfig = useCallback(
    (patch: Partial<ChessEngineConfig>) => {
      const mergedConfig = resolveEngineConfig(engineProfile.config, patch);
      persistEngineProfile({
        ...engineProfile,
        presetId: 'custom',
        isCustom: true,
        activeSavedProfileId: null,
        config: mergedConfig,
      });
    },
    [engineProfile, persistEngineProfile]
  );

  const handleResetToEloDefault = useCallback(() => {
    persistEngineProfile(createEngineProfileFromElo(engineProfile.elo));
  }, [engineProfile.elo, persistEngineProfile]);

  const handleSaveCustomProfile = useCallback(
    (name: string) => {
      const id = `custom_${Date.now()}`;
      const newSaved: SavedEngineProfile = {
        id,
        name,
        elo: engineProfile.elo,
        config: {
          ...engineProfile.config,
          evalWeights: { ...engineProfile.config.evalWeights },
        },
        createdAt: Date.now(),
      };
      setSavedProfiles((prev) => {
        const nextList = [newSaved, ...prev];
        try {
          window.localStorage.setItem(
            SAVED_PROFILES_STORAGE_KEY,
            JSON.stringify(nextList)
          );
        } catch {}
        return nextList;
      });
      persistEngineProfile({
        ...engineProfile,
        presetId: 'custom',
        isCustom: true,
        activeSavedProfileId: id,
      });
    },
    [engineProfile, persistEngineProfile]
  );

  const handleLoadCustomProfile = useCallback(
    (profileId: string) => {
      const found = savedProfiles.find((p) => p.id === profileId);
      if (!found) return;
      persistEngineProfile({
        elo: found.elo,
        presetId: 'custom',
        isCustom: true,
        activeSavedProfileId: found.id,
        config: resolveEngineConfig(found.config),
      });
    },
    [savedProfiles, persistEngineProfile]
  );

  const handleDeleteCustomProfile = useCallback(
    (id: string) => {
      setSavedProfiles((prev) => {
        const nextList = prev.filter((p) => p.id !== id);
        try {
          window.localStorage.setItem(
            SAVED_PROFILES_STORAGE_KEY,
            JSON.stringify(nextList)
          );
        } catch {}
        return nextList;
      });
      if (engineProfile.activeSavedProfileId === id) {
        persistEngineProfile({
          ...engineProfile,
          activeSavedProfileId: null,
        });
      }
    },
    [engineProfile, persistEngineProfile]
  );

  const [showEngineStats, setShowEngineStats] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(ENGINE_STATS_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  });
  const [lastSearchStats, setLastSearchStats] = useState<AISearchResult | null>(
    null
  );
  const [boardRotation, setBoardRotation] = useState<BoardRotation>(() => {
    if (initialAutostart && activeSession) {
      return resolveBoardRotation(
        activeSession.boardRotation,
        activeSession.isFlipped
      );
    }
    return 0;
  });
  const isFlipped = boardRotation === 180;
  const handleFlipBoard = useCallback(() => {
    setBoardRotation((prev) => flipBoardRotation(prev));
  }, []);
  const handleRotateBoardCW = useCallback(() => {
    setBoardRotation((prev) => rotateBoardCW(prev));
  }, []);
  const handleRotateBoardCCW = useCallback(() => {
    setBoardRotation((prev) => rotateBoardCCW(prev));
  }, []);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // Visual Helper Mode (persisted in localStorage, defaults to ON)
  const [helperMode, setHelperMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(HELPER_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  });
  // On-board suggestions toggle (persisted in localStorage, defaults to ON)
  const [showBoardSuggestions, setShowBoardSuggestions] = useState<boolean>(
    () => {
      if (typeof window === 'undefined') return true;
      const saved = window.localStorage.getItem(BOARD_SUGGESTIONS_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    }
  );
  const [highlightedHelperRank, setHighlightedHelperRank] = useState<
    1 | 2 | 3 | null
  >(null);

  // User-planned right-click arrows (only legal moves allowed; cleared on left-clicking a piece or making a move)
  const [plannedArrows, setPlannedArrows] = useState<PlannedArrow[]>([]);

  // History of GameStates for clean Undo support
  const [stateStack, setStateStack] = useState<GameState[]>(() => {
    if (initialAutostart && activeSession && activeSession.stateStack.length > 0) {
      return activeSession.stateStack;
    }
    return [createInitialGameState()];
  });
  const gameState = stateStack[stateStack.length - 1];

  // Temporary history preview state (active when Move History dropdown is open and a move cell is clicked)
  const [previewPly, setPreviewPly] = useState<number | null>(null);

  const [isGameReviewOpen, setIsGameReviewOpen] = useState<boolean>(false);
  const [gameReviewReport, setGameReviewReport] =
    useState<GameReviewReport | null>(null);
  const [retryBlunderSession, setRetryBlunderSession] = useState<{
    turningPoint: TurningPoint;
    originalPly: number;
    stateBefore: GameState;
    solved: boolean;
    hintRevealed: boolean;
    queue?: TurningPoint[];
    queueIndex?: number;
    fromRatedDebrief?: boolean;
  } | null>(null);

  const isPreviewingHistory =
    retryBlunderSession === null &&
    previewPly !== null &&
    previewPly >= 0 &&
    previewPly < stateStack.length - 1;

  const displayedGameState =
    retryBlunderSession !== null
      ? retryBlunderSession.stateBefore
      : previewPly !== null && stateStack[previewPly] !== undefined
      ? stateStack[previewPly]
      : gameState;

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
  } | null>(null);
  const [isAIThinking, setIsAIThinking] = useState<boolean>(false);
  const [inspectingGameOverBoard, setInspectingGameOverBoard] =
    useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const handleCopyCurrentFen = useCallback(async () => {
    try {
      const fen = gameStateToFen(displayedGameState);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fen);
        showToast('FEN copied to clipboard');
      } else {
        showToast('Clipboard unavailable');
      }
    } catch {
      showToast('Failed to copy FEN');
    }
  }, [displayedGameState, showToast]);

  const handleCopyCurrentPgn = useCallback(async () => {
    try {
      const session = createStoredSession({
        stateStack,
        gameMode,
        playerColor,
        isFlipped,
        boardRotation,
        engineProfile,
      });
      const pgn = exportSessionToPgn(session);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pgn);
        showToast('PGN copied to clipboard');
      } else {
        showToast('Clipboard unavailable');
      }
    } catch {
      showToast('Failed to copy PGN');
    }
  }, [stateStack, gameMode, playerColor, isFlipped, boardRotation, engineProfile, showToast]);

  const gameReviewAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      gameReviewAbortRef.current?.abort();
    };
  }, []);

  const handleOpenGameReview = useCallback(() => {
    if (
      gameReviewReport &&
      gameReviewReport.totalPlies === stateStack.length - 1
    ) {
      setIsGameReviewOpen(true);
      return;
    }

    gameReviewAbortRef.current?.abort();
    const controller = new AbortController();
    gameReviewAbortRef.current = controller;
    showToast('Analyzing match in background...');

    computeFullGameReviewAsync(stateStack, {
      signal: controller.signal,
    }).then((report) => {
      if (controller.signal.aborted || !report) return;
      setGameReviewReport(report);
      setIsGameReviewOpen(true);
    });
  }, [gameReviewReport, stateStack, showToast]);

  const handleStartRetryBlunder = useCallback(
    (turningPoint: TurningPoint) => {
      const stateBefore = stateStack[turningPoint.plyIndex];
      if (!stateBefore) return;
      setIsGameReviewOpen(false);
      setInspectingGameOverBoard(false);
      setPreviewPly(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setPlannedArrows([]);
      setRetryBlunderSession({
        turningPoint,
        originalPly: turningPoint.plyIndex,
        stateBefore,
        solved: false,
        hintRevealed: false,
      });
      showToast(
        `Retry Move ${turningPoint.turnNumber}: Find the best move!`
      );
    },
    [stateStack, showToast]
  );

  const handlePracticeRatedMistakes = useCallback(
    (mistakes: RatedDebriefMoment[], startIndex = 0) => {
      const turningPoints: TurningPoint[] = [];
      for (const m of mistakes) {
        const stateBefore = stateStack[m.plyIndex];
        if (!stateBefore) continue;
        const legal = generateLegalMoves(stateBefore);
        const resolvedBestMove =
          (m.bestFrom &&
            m.bestTo &&
            legal.find(
              (mv) =>
                mv.from === m.bestFrom &&
                mv.to === m.bestTo &&
                mv.promotion === m.bestPromotion
            )) ??
          legal[0];
        if (!resolvedBestMove) continue;
        turningPoints.push({
          plyIndex: m.plyIndex,
          turnNumber: m.turnNumber,
          color: m.color,
          playedSan: m.playedSan,
          bestSan: m.bestSan,
          bestMove: resolvedBestMove,
          centipawnLoss: m.centipawnLoss,
          classification: m.classification,
          title: `Move ${m.turnNumber} · ${m.playedSan}`,
          description: m.conceptNote,
        });
      }

      if (turningPoints.length === 0) {
        showToast('Unable to load mistake positions for this match');
        return;
      }

      const safeIdx = Math.max(
        0,
        Math.min(startIndex, turningPoints.length - 1)
      );
      const first = turningPoints[safeIdx];
      const stateBefore = stateStack[first.plyIndex];
      if (!stateBefore) return;

      setIsGameReviewOpen(false);
      setInspectingGameOverBoard(false);
      setPreviewPly(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setPlannedArrows([]);
      setShellState('playing');
      document.body.dataset.state = 'playing';
      setRetryBlunderSession({
        turningPoint: first,
        originalPly: first.plyIndex,
        stateBefore,
        solved: false,
        hintRevealed: false,
        queue: turningPoints,
        queueIndex: safeIdx,
        fromRatedDebrief: true,
      });
      showToast(
        `Mistake Drill ${safeIdx + 1}/${turningPoints.length} · Move ${first.turnNumber}`
      );
    },
    [stateStack, showToast]
  );

  const handleAdvanceMistakeDrill = useCallback(() => {
    if (
      !retryBlunderSession?.queue ||
      retryBlunderSession.queueIndex === undefined
    ) {
      return;
    }
    const nextIdx = retryBlunderSession.queueIndex + 1;
    if (nextIdx >= retryBlunderSession.queue.length) {
      setRetryBlunderSession(null);
      setShellState('gameover');
      document.body.dataset.state = 'gameover';
      return;
    }
    const nextTp = retryBlunderSession.queue[nextIdx];
    const nextStateBefore = stateStack[nextTp.plyIndex];
    if (!nextStateBefore) return;
    setSelectedSquare(null);
    setPendingPromotion(null);
    setRetryBlunderSession({
      turningPoint: nextTp,
      originalPly: nextTp.plyIndex,
      stateBefore: nextStateBefore,
      solved: false,
      hintRevealed: false,
      queue: retryBlunderSession.queue,
      queueIndex: nextIdx,
      fromRatedDebrief: retryBlunderSession.fromRatedDebrief,
    });
    showToast(
      `Mistake Drill ${nextIdx + 1}/${retryBlunderSession.queue.length} · Move ${nextTp.turnNumber}`
    );
  }, [retryBlunderSession, stateStack, showToast]);

  const aiAbortRef = useRef<AbortController | null>(null);
  const gameOverTimeoutRef = useRef<number | null>(null);

  const clearPendingTimers = useCallback(() => {
    if (aiAbortRef.current !== null) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    if (drawEvalAbortRef.current !== null) {
      drawEvalAbortRef.current.abort();
      drawEvalAbortRef.current = null;
    }
    if (gameOverTimeoutRef.current !== null) {
      window.clearTimeout(gameOverTimeoutRef.current);
      gameOverTimeoutRef.current = null;
    }
  }, []);

  const resetDrawState = useCallback(() => {
    if (drawEvalAbortRef.current !== null) {
      drawEvalAbortRef.current.abort();
      drawEvalAbortRef.current = null;
    }
    setPendingDrawOffer(null);
    setIsEvaluatingDrawOffer(false);
    setDrawDecisionNotice(null);
    setDrawHistory(INITIAL_DRAW_HISTORY);
    drawHistoryRef.current = INITIAL_DRAW_HISTORY;
    setDrawAgreementNote(null);
    recentWhiteEvalsRef.current = [];
  }, []);

  // Cleanup any pending timers on unmount
  useEffect(() => {
    return () => {
      clearPendingTimers();
    };
  }, [clearPendingTimers]);

  // Sync document.body.dataset.state with shellState
  useEffect(() => {
    document.body.dataset.state = shellState;
  }, [shellState]);

  const handleToggleEngineStats = useCallback(() => {
    setShowEngineStats((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ENGINE_STATS_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  const handleToggleHelperMode = useCallback(() => {
    setHelperMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HELPER_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
    setHighlightedHelperRank(null);
  }, []);

  const handleToggleBoardSuggestions = useCallback(() => {
    setShowBoardSuggestions((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          BOARD_SUGGESTIONS_STORAGE_KEY,
          String(next)
        );
      } catch {}
      return next;
    });
  }, []);

  const legalMoves = useMemo(() => {
    if (retryBlunderSession) {
      return generateLegalMoves(retryBlunderSession.stateBefore);
    }
    if (gameState.status !== 'playing') return [];
    return generateLegalMoves(gameState);
  }, [retryBlunderSession, gameState]);

  const handleTogglePlannedArrow = useCallback(
    (from: Square, to: Square) => {
      setPlannedArrows((prev) =>
        togglePlannedArrow(prev, gameState, legalMoves, from, to)
      );
    },
    [gameState, legalMoves]
  );

  const handleClearPlannedArrows = useCallback(() => {
    setPlannedArrows((prev) => (prev.length === 0 ? prev : []));
  }, []);

  // Only compute and render Helper Mode overlays during the human player's active turn
  const isHumanTurn =
    shellState === 'playing' &&
    gameState.status === 'playing' &&
    !isAIThinking &&
    (gameMode === 'pass_and_play' || gameState.turn === playerColor);

  // Effective helper flags (locked off in Rated Journey)
  const effectiveHelperMode = !isRatedJourneyGame && helperMode;
  const effectiveShowBoardSuggestions =
    !isRatedJourneyGame && showBoardSuggestions;

  // Instant 3000+ fast tactical preview (up to 8-ply + Quiescence) so there is never an empty frame
  const fastHelperAnalysis: TacticsAnalysis | null = useMemo(() => {
    if (!effectiveHelperMode || !isHumanTurn) return null;
    return analyzeTactics(gameState, undefined, coachPlaystyle);
  }, [effectiveHelperMode, isHumanTurn, gameState, coachPlaystyle]);

  // Progressive 3000+ GM Deep Coach Focused Multi-PV analysis (up to 20–24 ply + Quiescence) in dedicated Web Worker
  const [deepCoachState, setDeepCoachState] = useState<{
    forState: GameState;
    playstyleKey: string;
    analysis: TacticsAnalysis;
    isBoosted?: boolean;
  } | null>(null);
  const [isCoachBoosting, setIsCoachBoosting] = useState(false);
  const prevCoachGameStateRef = useRef<GameState | null>(null);
  const boostAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    // Cancel any active Go Deeper boost when the position, turn, or playstyle changes
    if (boostAbortRef.current) {
      boostAbortRef.current.abort();
      boostAbortRef.current = null;
    }
    setIsCoachBoosting(false);

    if (!effectiveHelperMode || !isHumanTurn) {
      return;
    }

    const isPositionChange = prevCoachGameStateRef.current !== gameState;
    prevCoachGameStateRef.current = gameState;

    const abortController = new AbortController();
    const runDeepSearch = () => {
      if (abortController.signal.aborted) return;
      computeDeepCoachAnalysis(
        gameState,
        abortController.signal,
        undefined,
        coachPlaystyle
      ).then((deepResult) => {
        if (!abortController.signal.aborted && deepResult) {
          setDeepCoachState({
            forState: gameState,
            playstyleKey: coachPlaystyleKey,
            analysis: deepResult,
            isBoosted: false,
          });
        }
      });
    };

    // Launch immediately on turn/position changes; keep a light 100ms debounce only when
    // dragging playstyle tuning sliders on the exact same board state.
    if (isPositionChange) {
      runDeepSearch();
      return () => {
        abortController.abort();
      };
    }

    const debounceTimer = window.setTimeout(runDeepSearch, 100);

    return () => {
      window.clearTimeout(debounceTimer);
      abortController.abort();
    };
  }, [effectiveHelperMode, isHumanTurn, gameState, coachPlaystyle, coachPlaystyleKey]);

  const isCurrentDeepReady = Boolean(
    deepCoachState &&
      deepCoachState.forState === gameState &&
      deepCoachState.playstyleKey === coachPlaystyleKey
  );
  const isCoachDeepening =
    effectiveHelperMode && isHumanTurn && !isCurrentDeepReady;
  const isCoachBoosted = Boolean(
    isCurrentDeepReady && deepCoachState?.isBoosted
  );

  const handleBoostCoachAnalysis = useCallback(() => {
    if (!effectiveHelperMode || !isHumanTurn || isCoachBoosting) return;

    if (boostAbortRef.current) {
      boostAbortRef.current.abort();
    }
    const controller = new AbortController();
    boostAbortRef.current = controller;
    setIsCoachBoosting(true);

    let pieceCount = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (gameState.board[r][c]) pieceCount++;
      }
    }
    const boostConfig = buildCoachEngineConfig(
      coachPlaystyle,
      'boost',
      undefined,
      pieceCount <= 12
    );

    const targetState = gameState;
    const targetPlaystyleKey = coachPlaystyleKey;

    computeDeepCoachAnalysis(
      targetState,
      controller.signal,
      boostConfig,
      coachPlaystyle
    )
      .then((boostedResult) => {
        if (!controller.signal.aborted && boostedResult) {
          setDeepCoachState({
            forState: targetState,
            playstyleKey: targetPlaystyleKey,
            analysis: boostedResult,
            isBoosted: true,
          });
        }
      })
      .finally(() => {
        if (boostAbortRef.current === controller) {
          boostAbortRef.current = null;
          setIsCoachBoosting(false);
        }
      });
  }, [
    effectiveHelperMode,
    isHumanTurn,
    isCoachBoosting,
    gameState,
    coachPlaystyle,
    coachPlaystyleKey,
  ]);

  const helperAnalysis: TacticsAnalysis | null = useMemo(() => {
    if (!effectiveHelperMode || !isHumanTurn) return null;
    if (isCurrentDeepReady && deepCoachState) {
      return deepCoachState.analysis;
    }
    return fastHelperAnalysis;
  }, [
    effectiveHelperMode,
    isHumanTurn,
    isCurrentDeepReady,
    deepCoachState,
    fastHelperAnalysis,
  ]);

  const openingAnalysis: OpeningAnalysisResult = useMemo(() => {
    return analyzeOpeningAndStrategy(gameState);
  }, [gameState]);

  const openingPrinciplesReport: OpeningPrinciplesReport = useMemo(() => {
    return analyzeOpeningPrinciples(gameState, playerColor);
  }, [gameState, playerColor]);

  const ratedDangerRadarTierMode = useMemo(
    () => getRatedDangerRadarMode(journeyProfile.rating),
    [journeyProfile.rating]
  );

  const ratedDangerRadar = useMemo(() => {
    if (!isRatedJourneyGame) {
      return evaluateRatedDangerRadar(gameState, playerColor, 2000, false);
    }
    return evaluateRatedDangerRadar(
      gameState,
      playerColor,
      journeyProfile.rating,
      ratedDangerRadarEnabled
    );
  }, [
    isRatedJourneyGame,
    gameState,
    playerColor,
    journeyProfile.rating,
    ratedDangerRadarEnabled,
  ]);

  const playMoveAudio = useCallback((nextState: GameState, move: Move) => {
    if (nextState.status !== 'playing') {
      const isWin = nextState.status === 'checkmate';
      soundFX.playGameOver(isWin);
    } else if (nextState.inCheck) {
      soundFX.playCheck();
    } else if (move.isCastle) {
      soundFX.playCastle();
    } else if (move.captured) {
      soundFX.playCapture();
    } else {
      soundFX.playMove();
    }
  }, []);

  const finalizeRatedMatch = useCallback(
    (
      finalStack: GameState[],
      outcome: RatedMatchOutcome,
      termination: RatedMatchTermination
    ) => {
      if (!isRatedJourneyGame || ratedMatchFinalizedRef.current) return;
      ratedMatchFinalizedRef.current = true;
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();

      const controller = new AbortController();
      ratedFinalizeAbortRef.current = controller;
      setIsScoringRatedMatch(true);
      setRatedScoringProgress(null);
      setRatedMatchSummary(null);
      setRatedBlunderAlert(null);

      const snapshotProfile = journeyProfile;
      const oppElo = ratedMatchOpponentElo;
      const side = playerColor;
      const usedUndos = ratedUndosUsed;
      const usedHints = ratedCoachHintsUsed;
      const allowedUndos = ratedUndosAllowed;
      const oppProfile = createRatedOpponentProfileFromElo(oppElo);

      scoreRemainingRatedPliesAsync(
        finalStack,
        side,
        { ...liveRatedScoresRef.current },
        {
          signal: controller.signal,
          onProgress: (completed, total) => {
            if (!controller.signal.aborted) {
              setRatedScoringProgress({ completed, total });
            }
          },
        }
      ).then((scoredPlies) => {
        if (controller.signal.aborted || !scoredPlies) return;

        // Clear the in-progress auto-save now that the rated match has concluded
        clearActiveSession();
        setActiveSession(null);

        // Auto-archive rated games with >= 6 moves so players can Replay/Review from Journey Hub
        let archivedSessionId: string | undefined;
        if (finalStack.length >= 11) {
          const outcomeTag =
            outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : 'Draw';
          const ratedSession = createStoredSession({
            stateStack: finalStack,
            gameMode: 'ai',
            playerColor: side,
            isFlipped: side === 'b',
            engineProfile: oppProfile,
            customTitle: `Rated vs. AI ${oppElo} Elo · ${outcomeTag}`,
            isAutoSave: false,
            ratedJourney: {
              opponentElo: oppElo,
              undosAllowed: allowedUndos,
              undosRemaining: Math.max(0, allowedUndos - usedUndos - usedHints),
              undosUsed: usedUndos,
              isFinalized: true,
            },
          });
          archivedSessionId = ratedSession.id;
          const updatedList = saveSessionSlot(ratedSession);
          setSavedSessions(updatedList);
        }

        const { updatedProfile, summary } = applyRatedMatchResult(
          snapshotProfile,
          {
            opponentElo: oppElo,
            playerColor: side,
            outcome,
            termination,
            scoredPlies,
            undosUsed: usedUndos,
            undosAllowed: allowedUndos,
            coachHintsUsed: usedHints,
            totalPlies: Math.max(0, finalStack.length - 1),
            sessionId: archivedSessionId,
          }
        );

        saveJourneyProfile(updatedProfile);
        setJourneyProfile(updatedProfile);
        setRatedMatchSummary(summary);
        setIsScoringRatedMatch(false);
        setRatedScoringProgress(null);

        if (summary.promotedTier) {
          soundFX.playTierPromotion();
        }
      });
    },
    [
      isRatedJourneyGame,
      journeyProfile,
      ratedMatchOpponentElo,
      playerColor,
      ratedUndosUsed,
      ratedCoachHintsUsed,
      ratedUndosAllowed,
    ]
  );

  const concludeDrawByAgreement = useCallback(
    (agreementNote: string) => {
      if (gameState.status !== 'playing') return;
      clearPendingTimers();
      setIsAIThinking(false);
      setPendingDrawOffer(null);
      setIsEvaluatingDrawOffer(false);
      setDrawDecisionNotice(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setDrawAgreementNote(agreementNote);

      const drawnState = applyDrawByAgreement(gameState);
      const nextStack = [...stateStack.slice(0, -1), drawnState];
      setStateStack(nextStack);
      soundFX.playDrawAgreed();

      if (isRatedJourneyGame) {
        finalizeRatedMatch(nextStack, 'draw', 'draw');
      }

      if (gameOverTimeoutRef.current !== null) {
        window.clearTimeout(gameOverTimeoutRef.current);
      }
      gameOverTimeoutRef.current = window.setTimeout(() => {
        gameOverTimeoutRef.current = null;
        setShellState('gameover');
      }, GAME_OVER_MODAL_DELAY_MS);
    },
    [
      gameState,
      stateStack,
      clearPendingTimers,
      isRatedJourneyGame,
      finalizeRatedMatch,
    ]
  );

  const drawOfferEligibility = useMemo(() => {
    if (isAIThinking) {
      return {
        allowed: false,
        reason: 'Wait for AI to finish its move before offering a draw',
        pliesRemaining: 0,
      };
    }
    if (retryBlunderSession !== null) {
      return {
        allowed: false,
        reason: 'Exit mistake practice to offer a draw',
        pliesRemaining: 0,
      };
    }
    return canHumanOfferDraw({
      gameState,
      pendingOffer: pendingDrawOffer,
      history: drawHistory,
      isEvaluatingOffer: isEvaluatingDrawOffer,
      isPreviewingHistory,
    });
  }, [
    isAIThinking,
    retryBlunderSession,
    gameState,
    pendingDrawOffer,
    drawHistory,
    isEvaluatingDrawOffer,
    isPreviewingHistory,
  ]);

  const handleOfferDraw = useCallback(() => {
    if (!drawOfferEligibility.allowed || gameState.status !== 'playing') {
      if (drawOfferEligibility.reason) {
        showToast(drawOfferEligibility.reason);
      }
      return;
    }

    // 2-Player Pass & Play: present draw proposal to the opposing side
    if (gameMode === 'pass_and_play') {
      setDrawDecisionNotice(null);
      soundFX.playDrawOffer();
      setPendingDrawOffer({
        initiator: 'human',
        offeredByColor: gameState.turn,
        offeredAtPly: gameState.moveHistory.length,
        fullMoveNumber: gameState.fullMoveNumber,
        reason: `${
          gameState.turn === 'w' ? 'White' : 'Black'
        } proposes ending the match in a draw by mutual agreement.`,
      });
      return;
    }

    // Human vs AI: evaluate the live board in the AI worker before responding
    drawEvalAbortRef.current?.abort();
    const controller = new AbortController();
    drawEvalAbortRef.current = controller;

    setDrawDecisionNotice(null);
    setIsEvaluatingDrawOffer(true);
    soundFX.playDrawOffer();

    const targetState = gameState;
    const aiColor: Color = playerColor === 'w' ? 'b' : 'w';

    evaluatePositionForDrawAsync(
      targetState,
      aiDifficulty,
      engineProfile.config,
      controller.signal
    )
      .then((evalWhiteCp) => {
        if (controller.signal.aborted) return;
        if (drawEvalAbortRef.current === controller) {
          drawEvalAbortRef.current = null;
        }
        setIsEvaluatingDrawOffer(false);

        const resolvedEvalCp =
          evalWhiteCp !== null
            ? evalWhiteCp
            : evaluateBoardWhitePerspective(
                targetState.board,
                engineProfile.config
              );

        const decision = evaluateHumanDrawOffer({
          gameState: targetState,
          aiColor,
          aiElo: engineProfile.elo,
          engineEvalWhiteCp: resolvedEvalCp,
          isRatedJourney: isRatedJourneyGame,
        });

        if (decision.accept) {
          concludeDrawByAgreement(
            `${decision.reason} (Move ${targetState.fullMoveNumber})`
          );
        } else {
          soundFX.playDrawDeclined();
          const currentPly = targetState.moveHistory.length;
          const nextHistory: DrawOfferHistoryState = {
            ...drawHistoryRef.current,
            lastHumanDeclinedAtPly: currentPly,
          };
          drawHistoryRef.current = nextHistory;
          setDrawHistory(nextHistory);
          setDrawDecisionNotice({
            outcome: 'declined_by_ai',
            headline: 'Draw Offer Declined ·',
            reason: decision.reason,
            ply: currentPly,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIsEvaluatingDrawOffer(false);
        }
      });
  }, [
    drawOfferEligibility,
    gameState,
    gameMode,
    playerColor,
    aiDifficulty,
    engineProfile.config,
    engineProfile.elo,
    isRatedJourneyGame,
    concludeDrawByAgreement,
    showToast,
  ]);

  const handleAcceptDrawOffer = useCallback(() => {
    if (!pendingDrawOffer || gameState.status !== 'playing') return;
    const note =
      pendingDrawOffer.initiator === 'ai' && gameMode === 'ai'
        ? `You accepted the AI's draw offer on move ${gameState.fullMoveNumber}.`
        : `${
            pendingDrawOffer.offeredByColor === 'w' ? 'Black' : 'White'
          } accepted ${
            pendingDrawOffer.offeredByColor === 'w' ? 'White' : 'Black'
          }'s draw offer on move ${gameState.fullMoveNumber}.`;
    concludeDrawByAgreement(note);
  }, [pendingDrawOffer, gameState, gameMode, concludeDrawByAgreement]);

  const handleDeclineDrawOffer = useCallback(() => {
    if (!pendingDrawOffer) return;
    setPendingDrawOffer(null);
    soundFX.playDrawDeclined();
    showToast('Draw offer declined — play continues');
  }, [pendingDrawOffer, showToast]);

  const commitMove = useCallback(
    (move: Move): GameState | null => {
      try {
        const stateBefore = gameState;
        const plyIndex = stateStack.length - 1;
        const nextState = makeMove(stateBefore, move);
        const nextStack = [...stateStack, nextState];
        if (drawEvalAbortRef.current !== null) {
          drawEvalAbortRef.current.abort();
          drawEvalAbortRef.current = null;
        }
        setIsEvaluatingDrawOffer(false);
        setPendingDrawOffer(null);
        setDrawDecisionNotice(null);
        setStateStack(nextStack);
        setSelectedSquare(null);
        setPendingPromotion(null);
        setHighlightedHelperRank(null);
        setPlannedArrows([]);
        setPreviewPly(null);
        setActiveRatedConceptHint(null);
        if (stateBefore.turn === playerColor) {
          setRatedUndoNudge(null);
        }
        playMoveAudio(nextState, move);

        // Background single-ply move scoring for Rated Journey player moves
        if (isRatedJourneyGame && stateBefore.turn === playerColor) {
          setRatedBlunderAlert(null);
          const plyAbort = new AbortController();
          ratedPlyAbortRef.current?.abort();
          ratedPlyAbortRef.current = plyAbort;
          const alertsEnabled = isBlunderAlertEnabledForRating(
            journeyProfile.rating
          );
          scoreRatedPlyAsync(
            stateBefore,
            nextState,
            plyIndex,
            plyAbort.signal
          ).then((scored) => {
            if (!scored || plyAbort.signal.aborted) return;
            liveRatedScoresRef.current[plyIndex] = scored;
            setRatedScoredPlies(
              Object.values(liveRatedScoresRef.current).sort(
                (a, b) => a.plyIndex - b.plyIndex
              )
            );
            if (
              alertsEnabled &&
              nextState.status === 'playing' &&
              isSevereBlunderPly(scored)
            ) {
              setRatedBlunderAlert({
                plyIndex,
                turnNumber: scored.turnNumber,
                playedSan: scored.playedSan,
                conceptNote: scored.conceptNote,
                undoNudge: scored.undoNudge,
              });
            }
          });
        }

        if (nextState.status !== 'playing') {
          setInspectingGameOverBoard(false);
          if (isRatedJourneyGame) {
            const outcome: RatedMatchOutcome =
              nextState.status === 'checkmate'
                ? nextState.winner === playerColor
                  ? 'win'
                  : 'loss'
                : 'draw';
            const termination: RatedMatchTermination =
              nextState.status === 'checkmate'
                ? 'checkmate'
                : nextState.status === 'stalemate'
                ? 'stalemate'
                : 'draw';
            finalizeRatedMatch(nextStack, outcome, termination);
          }
          if (gameOverTimeoutRef.current !== null) {
            window.clearTimeout(gameOverTimeoutRef.current);
          }
          gameOverTimeoutRef.current = window.setTimeout(() => {
            gameOverTimeoutRef.current = null;
            setShellState('gameover');
          }, GAME_OVER_MODAL_DELAY_MS);
        }
        return nextState;
      } catch (err) {
        console.error('Failed to commit move:', err);
        return null;
      }
    },
    [
      gameState,
      stateStack,
      playMoveAudio,
      isRatedJourneyGame,
      playerColor,
      journeyProfile.rating,
      finalizeRatedMatch,
    ]
  );

  // Start / Restart game helper (Custom or Local match — clears Rated Journey lock)
  const startNewMatch = useCallback(
    (overrideColor?: Color, overrideMode?: GameMode) => {
      clearPendingTimers();
      resetDrawState();
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      const nextColor = overrideColor ?? playerColor;
      const nextMode = overrideMode ?? gameMode;
      setIsRatedJourneyGame(false);
      setRatedCoachHintsUsed(0);
      setRatedScoredPlies([]);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedBlunderAlert(null);
      setRatedMatchSummary(null);
      setIsScoringRatedMatch(false);
      setRatedScoringProgress(null);
      liveRatedScoresRef.current = {};
      ratedMatchFinalizedRef.current = false;
      setIsAIThinking(false);
      setLastSearchStats(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setGameReviewReport(null);
      setRetryBlunderSession(null);
      setReplayBranchOrigin(null);
      const initialStack = [createInitialGameState()];
      setStateStack(initialStack);
      const nextRotation: BoardRotation =
        nextMode === 'ai' ? (nextColor === 'b' ? 180 : 0) : boardRotation;
      setBoardRotation(nextRotation);
      setShellState('playing');
      document.body.dataset.state = 'playing';

      const cleanProfile = stripRatedEngineProfileMetadata(engineProfile);
      setEngineProfile(cleanProfile);
      const freshSession = createStoredSession({
        stateStack: initialStack,
        gameMode: nextMode,
        playerColor: nextColor,
        isFlipped: nextRotation === 180,
        boardRotation: nextRotation,
        engineProfile: cleanProfile,
        isAutoSave: true,
      });
      saveActiveSession(freshSession);
      setActiveSession(freshSession);
    },
    [playerColor, gameMode, engineProfile, boardRotation, clearPendingTimers]
  );

  // Launch an unrated Warmup Match vs. the exact Rated Opponent Elo with full Tactical Coach unlocked
  const handleStartCoachWarmup = useCallback(
    (targetElo: number) => {
      const oppProfile = createRatedOpponentProfileFromElo(targetElo);
      const side = journeyProfile.nextColor;
      clearPendingTimers();
      resetDrawState();
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      liveRatedScoresRef.current = {};
      ratedMatchFinalizedRef.current = false;

      setIsRatedJourneyGame(false);
      setRatedCoachHintsUsed(0);
      setRatedScoredPlies([]);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedBlunderAlert(null);
      setRatedMatchSummary(null);
      setIsScoringRatedMatch(false);
      setRatedScoringProgress(null);

      setGameMode('ai');
      setPlayerColor(side);
      persistEngineProfile(oppProfile);
      setHelperMode(true);
      updateUiPrefs({ isCoachPanelOpen: true }, true);

      const nextRotation: BoardRotation = side === 'b' ? 180 : 0;
      setBoardRotation(nextRotation);
      setIsAIThinking(false);
      setLastSearchStats(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setGameReviewReport(null);
      setRetryBlunderSession(null);
      setReplayBranchOrigin(null);

      const initialStack = [createInitialGameState()];
      setStateStack(initialStack);
      setShellState('playing');
      document.body.dataset.state = 'playing';
      showToast(`Warmup vs. AI ${targetElo} Elo · Full Tactical Coach active`);
    },
    [
      journeyProfile.nextColor,
      clearPendingTimers,
      persistEngineProfile,
      updateUiPrefs,
      showToast,
    ]
  );

  // Launch a Rated Journey match directly from the current profile
  const startRatedJourneyMatch = useCallback(
    (profileOverride?: RatedJourneyProfile) => {
      const activeProfile = profileOverride ?? journeyProfile;
      clearPendingTimers();
      resetDrawState();
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      liveRatedScoresRef.current = {};
      ratedMatchFinalizedRef.current = false;

      const targetElo = activeProfile.nextOpponentElo;
      const side = activeProfile.nextColor;
      const allowedUndos = getUndoAllowanceForRating(activeProfile.rating);
      const baseOpponentProfile = createRatedOpponentProfileFromElo(targetElo);
      const opponentProfile = {
        ...baseOpponentProfile,
        label: `Rated Challenger (${targetElo} Elo)`,
      };

      setIsRatedJourneyGame(true);
      setRatedMatchOpponentElo(targetElo);
      setRatedUndosAllowed(allowedUndos);
      setRatedUndosRemaining(allowedUndos);
      setRatedUndosUsed(0);
      setRatedCoachHintsUsed(0);
      setRatedScoredPlies([]);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedBlunderAlert(null);
      setRatedMatchSummary(null);
      setIsScoringRatedMatch(false);
      setRatedScoringProgress(null);

      setGameMode('ai');
      setPlayerColor(side);
      setEngineProfile(opponentProfile);
      setBoardRotation(side === 'b' ? 180 : 0);
      setIsAIThinking(false);
      setLastSearchStats(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setGameReviewReport(null);
      setRetryBlunderSession(null);
      setReplayBranchOrigin(null);

      const initialStack = [createInitialGameState()];
      setStateStack(initialStack);
      clearActiveSession();
      setActiveSession(null);
      setShellState('playing');
      document.body.dataset.state = 'playing';
    },
    [journeyProfile, clearPendingTimers]
  );

  const handleReturnToTitle = useCallback(() => {
    clearPendingTimers();
    resetDrawState();
    ratedPlyAbortRef.current?.abort();
    ratedFinalizeAbortRef.current?.abort();
    setIsAIThinking(false);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHighlightedHelperRank(null);
    setPlannedArrows([]);
    setPreviewPly(null);
    setInspectingGameOverBoard(false);
    setIsGameReviewOpen(false);
    setRetryBlunderSession(null);
    setIsRatedJourneyGame(false);
    setShellState('title');
    document.body.dataset.state = 'title';
  }, [clearPendingTimers]);

  const handleOpenJourney = useCallback(() => {
    clearPendingTimers();
    setIsAIThinking(false);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHighlightedHelperRank(null);
    setPlannedArrows([]);
    setPreviewPly(null);
    setInspectingGameOverBoard(false);
    setShellState('journey');
    document.body.dataset.state = 'journey';
  }, [clearPendingTimers]);

  const handleSelectStartingTier = useCallback(
    (tierId: StartingTierId, customElo?: number) => {
      const initializedProfile = createInitialJourneyProfile(tierId, customElo);
      saveJourneyProfile(initializedProfile);
      setJourneyProfile(initializedProfile);
      setCalibrationResult(null);
      showToast(
        `Rated Journey started at ${initializedProfile.rating} Elo`
      );
    },
    [showToast]
  );

  const handleResetJourney = useCallback(() => {
    const fresh = clearJourneyProfile();
    setJourneyProfile(fresh);
    setIsRatedJourneyGame(false);
    setRatedMatchSummary(null);
    setCalibrationResult(null);
    showToast('Rated Journey reset');
  }, [showToast]);

  const handleRunSavedGamesCalibration = useCallback(() => {
    calibrationAbortRef.current?.abort();
    const controller = new AbortController();
    calibrationAbortRef.current = controller;
    setIsCalibratingSavedGames(true);
    setCalibrationProgress({
      completedGames: 0,
      totalGames: Math.min(5, savedSessions.length),
      currentGameTitle: 'Preparing archive scan...',
    });

    const puzzleStats = loadPlayerPuzzleStats();
    const puzzlePrior =
      puzzleStats.totalSolved + puzzleStats.totalFailed >= 3
        ? puzzleStats.rating
        : null;

    calibrateSavedGamesAsync(savedSessions, puzzlePrior, {
      signal: controller.signal,
      onProgress: (prog) => {
        if (!controller.signal.aborted) {
          setCalibrationProgress(prog);
        }
      },
    }).then((result) => {
      if (controller.signal.aborted) return;
      setIsCalibratingSavedGames(false);
      setCalibrationProgress(null);
      if (result) {
        setCalibrationResult(result);
      }
    });
  }, [savedSessions]);

  const handleResignRatedMatch = useCallback(() => {
    if (!isRatedJourneyGame || gameState.status !== 'playing') return;
    clearPendingTimers();
    resetDrawState();
    setIsAIThinking(false);
    setInspectingGameOverBoard(false);
    soundFX.playGameOver(false);
    finalizeRatedMatch(stateStack, 'loss', 'resignation');
    setShellState('gameover');
    document.body.dataset.state = 'gameover';
  }, [
    isRatedJourneyGame,
    gameState.status,
    clearPendingTimers,
    finalizeRatedMatch,
    stateStack,
  ]);

  // Spend 1 shared lifeline for a non-spoiler Concept Hint during a Rated Journey turn
  const handleRequestRatedConceptHint = useCallback(() => {
    if (
      !isRatedJourneyGame ||
      gameState.status !== 'playing' ||
      isAIThinking ||
      gameState.turn !== playerColor
    ) {
      return;
    }
    if (ratedUndosRemaining <= 0) {
      showToast('No Coach Lifelines remaining in this Rated Match');
      return;
    }
    if (
      activeRatedConceptHint &&
      activeRatedConceptHint.forPly === gameState.moveHistory.length
    ) {
      return;
    }
    const hint = generateRatedConceptHint(gameState);
    if (!hint) return;
    setActiveRatedConceptHint(hint);
    setRatedUndosRemaining((prev) => Math.max(0, prev - 1));
    setRatedCoachHintsUsed((prev) => prev + 1);
    showToast(`Concept Hint: ${hint.themeLabel}`);
  }, [
    isRatedJourneyGame,
    gameState,
    isAIThinking,
    playerColor,
    ratedUndosRemaining,
    activeRatedConceptHint,
    showToast,
  ]);

  const handleRevealRatedHintPiece = useCallback(() => {
    setActiveRatedConceptHint((prev) =>
      prev ? { ...prev, pieceRevealed: true } : null
    );
  }, []);

  // Escape hatch: Honestly conclude the rated match (abort if <6 moves, resign if >=6) and immediately
  // unlock full 3000+ Tactical Coach & Eval Bar from the current position or the move before a mistake.
  const handleConvertRatedToSparring = useCallback(
    (rewindToPly?: number) => {
      if (!isRatedJourneyGame || gameState.status !== 'playing') return;
      clearPendingTimers();
      resetDrawState();
      setIsAIThinking(false);

      const finalStackSnapshot = stateStack;
      const snapshotProfile = journeyProfile;
      const oppElo = ratedMatchOpponentElo;
      const side = playerColor;
      const usedUndos = ratedUndosUsed;
      const usedHints = ratedCoachHintsUsed;
      const allowedUndos = ratedUndosAllowed;

      // Record rated result honestly in the background if >= 6 player moves
      if (!ratedMatchFinalizedRef.current) {
        ratedMatchFinalizedRef.current = true;
        const playerMovesCount = Object.keys(liveRatedScoresRef.current).length;
        const estimatedMoves = Math.max(
          playerMovesCount,
          Math.floor((finalStackSnapshot.length - 1) / 2)
        );
        if (estimatedMoves >= 6) {
          const controller = new AbortController();
          ratedFinalizeAbortRef.current?.abort();
          ratedFinalizeAbortRef.current = controller;
          scoreRemainingRatedPliesAsync(
            finalStackSnapshot,
            side,
            { ...liveRatedScoresRef.current },
            { signal: controller.signal }
          ).then((scoredPlies) => {
            if (controller.signal.aborted || !scoredPlies) return;
            const { updatedProfile } = applyRatedMatchResult(snapshotProfile, {
              opponentElo: oppElo,
              playerColor: side,
              outcome: 'loss',
              termination: 'resignation',
              scoredPlies,
              undosUsed: usedUndos,
              undosAllowed: allowedUndos,
              coachHintsUsed: usedHints,
              totalPlies: Math.max(0, finalStackSnapshot.length - 1),
            });
            saveJourneyProfile(updatedProfile);
            setJourneyProfile(updatedProfile);
          });
        }
      }

      const nextStack =
        typeof rewindToPly === 'number' &&
        rewindToPly >= 0 &&
        rewindToPly < finalStackSnapshot.length
          ? finalStackSnapshot.slice(0, rewindToPly + 1)
          : finalStackSnapshot;

      setIsRatedJourneyGame(false);
      setRatedBlunderAlert(null);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedScoredPlies([]);
      liveRatedScoresRef.current = {};
      setEngineProfile(stripRatedEngineProfileMetadata(engineProfile));
      setSelectedSquare(null);
      setPendingPromotion(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setStateStack(nextStack);
      setHelperMode(true);
      updateUiPrefs({ isCoachPanelOpen: true }, true);

      showToast(
        typeof rewindToPly === 'number'
          ? `Switched to Full Coach Sparring from Move ${Math.floor(rewindToPly / 2) + 1}`
          : 'Switched to Full Tactical Coach Sparring (Unrated)'
      );
    },
    [
      isRatedJourneyGame,
      gameState.status,
      clearPendingTimers,
      stateStack,
      journeyProfile,
      ratedMatchOpponentElo,
      playerColor,
      ratedUndosUsed,
      ratedCoachHintsUsed,
      ratedUndosAllowed,
      engineProfile,
      updateUiPrefs,
      showToast,
    ]
  );

  const handleOpenPuzzles = useCallback(() => {
    clearPendingTimers();
    setIsAIThinking(false);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHighlightedHelperRank(null);
    setPlannedArrows([]);
    setPreviewPly(null);
    setPuzzleCoachFocus(null);
    setPuzzleReturnShell('title');
    setShellState('puzzles');
    document.body.dataset.state = 'puzzles';
  }, [clearPendingTimers]);

  const handleStartFocusedPuzzles = useCallback(
    (focusLabel: string, themes: string[], targetElo: number) => {
      clearPendingTimers();
      setIsAIThinking(false);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setPuzzleCoachFocus({
        label: focusLabel,
        themes,
        targetElo,
        returnLabel: 'Journey Hub',
      });
      setPuzzleReturnShell('journey');
      setShellState('puzzles');
      document.body.dataset.state = 'puzzles';
    },
    [clearPendingTimers]
  );

  const handleOpenMasterGamesModal = useCallback(() => {
    if (shellState === 'title' || shellState === 'playing') {
      setReplayReturnShell(shellState);
    }
    setIsMasterGamesOpen(true);
  }, [shellState]);

  const handleSelectReplayGame = useCallback(
    (game: ParsedPgnGame, startPly = 0) => {
      clearPendingTimers();
      setIsAIThinking(false);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setRetryBlunderSession(null);
      setActiveReplayGame(game);
      setReplayInitialPly(startPly);
      setShellState('replay');
      document.body.dataset.state = 'replay';
    },
    [clearPendingTimers]
  );

  const handleOpenSessionInReplay = useCallback(
    (session: StoredGameSession) => {
      const parsed = convertSessionToParsedPgnGame(session);
      setReplayReturnShell(
        shellState === 'title'
          ? 'title'
          : shellState === 'journey'
          ? 'journey'
          : 'playing'
      );
      handleSelectReplayGame(parsed, Math.max(0, parsed.timeline.length - 1));
    },
    [shellState, handleSelectReplayGame]
  );

  const handleOpenCurrentMatchInReplay = useCallback(() => {
    const whiteName =
      gameMode === 'ai'
        ? playerColor === 'w'
          ? 'You'
          : `AI (${engineProfile.elo} Elo)`
        : 'Player 1 (White)';
    const blackName =
      gameMode === 'ai'
        ? playerColor === 'b'
          ? 'You'
          : `AI (${engineProfile.elo} Elo)`
        : 'Player 2 (Black)';
    const parsed = convertStateStackToParsedPgnGame({
      stateStack,
      gameMode,
      playerColor,
      engineProfile,
      title: `${whiteName} vs. ${blackName}`,
    });
    setReplayReturnShell('playing');
    handleSelectReplayGame(parsed, Math.max(0, parsed.timeline.length - 1));
  }, [stateStack, gameMode, playerColor, engineProfile, handleSelectReplayGame]);

  const handleContinuePlayFromHere = useCallback(
    (
      ply: number,
      choice: BranchPlayChoice,
      shouldFlip: boolean,
      customStateStack?: GameState[]
    ) => {
      if (!activeReplayGame) return;
      const branchStack =
        customStateStack && customStateStack.length > 0
          ? customStateStack
          : buildStateStackUpToPly(activeReplayGame, ply);
      if (branchStack.length === 0) return;

      const nextGameMode: GameMode =
        choice === 'both' ? 'pass_and_play' : 'ai';
      const nextPlayerColor: Color =
        choice === 'both'
          ? branchStack[branchStack.length - 1].turn
          : choice;

      clearPendingTimers();
      resetDrawState();
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      liveRatedScoresRef.current = {};
      ratedMatchFinalizedRef.current = false;

      const branchResolution = resolveReplayBranchState({
        wasRatedJourneyGame: isRatedJourneyGame,
        engineProfile,
        replayGame: activeReplayGame,
      });

      setIsRatedJourneyGame(branchResolution.isRatedJourneyGame);
      setRatedCoachHintsUsed(0);
      setRatedScoredPlies([]);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedBlunderAlert(null);
      setRatedMatchSummary(null);
      setIsScoringRatedMatch(false);
      setRatedScoringProgress(null);
      setEngineProfile(branchResolution.cleanEngineProfile);

      if (branchResolution.shouldEnableTacticalCoach) {
        setHelperMode(true);
        updateUiPrefs({ isCoachPanelOpen: true }, true);
      }

      setIsAIThinking(false);
      setLastSearchStats(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setGameReviewReport(null);
      setRetryBlunderSession(null);

      setStateStack(branchStack);
      setGameMode(nextGameMode);
      setPlayerColor(nextPlayerColor);
      const branchRotation: BoardRotation = shouldFlip ? 180 : 0;
      setBoardRotation(branchRotation);
      setReplayBranchOrigin({ game: activeReplayGame, branchPly: ply });
      setShellState('playing');
      document.body.dataset.state = 'playing';

      const branchSession = createStoredSession({
        stateStack: branchStack,
        gameMode: nextGameMode,
        playerColor: nextPlayerColor,
        isFlipped: shouldFlip,
        boardRotation: branchRotation,
        engineProfile: branchResolution.cleanEngineProfile,
        customTitle: `${activeReplayGame.headers.White} vs. ${activeReplayGame.headers.Black} (Ply ${ply})`,
        isAutoSave: true,
      });
      saveActiveSession(branchSession);
      setActiveSession(branchSession);
      soundFX.playMove();
      showToast(
        branchResolution.originatedFromRatedMatch
          ? choice === 'both'
            ? `Custom Match (both sides) from ply ${ply} · Undos & Coach unlocked`
            : `Custom Match as ${choice === 'w' ? 'White' : 'Black'} from ply ${ply} · Undos & Coach unlocked`
          : choice === 'both'
          ? `Playing as both sides from ply ${ply}`
          : `Playing as ${choice === 'w' ? 'White' : 'Black'} from ply ${ply}`
      );
    },
    [
      activeReplayGame,
      clearPendingTimers,
      engineProfile,
      isRatedJourneyGame,
      showToast,
      updateUiPrefs,
    ]
  );

  const handleReturnToOriginalReplay = useCallback(() => {
    if (!replayBranchOrigin) return;
    handleSelectReplayGame(
      replayBranchOrigin.game,
      replayBranchOrigin.branchPly
    );
  }, [replayBranchOrigin, handleSelectReplayGame]);

  // Auto-save active game session strictly while actively playing or paused
  useEffect(() => {
    if (
      (shellState === 'playing' || shellState === 'paused') &&
      stateStack.length > 1
    ) {
      if (isRatedJourneyGame && ratedMatchFinalizedRef.current) {
        return;
      }
      const ratedJourneyMeta = isRatedJourneyGame
        ? {
            opponentElo: ratedMatchOpponentElo,
            undosAllowed: ratedUndosAllowed,
            undosRemaining: ratedUndosRemaining,
            undosUsed: ratedUndosUsed,
            isFinalized: ratedMatchFinalizedRef.current,
          }
        : undefined;
      const session = createStoredSession({
        stateStack,
        gameMode,
        playerColor,
        isFlipped,
        boardRotation,
        engineProfile,
        isAutoSave: true,
        ratedJourney: ratedJourneyMeta,
      });
      saveActiveSession(session);
      setActiveSession(session);
    }
  }, [
    shellState,
    stateStack,
    gameMode,
    playerColor,
    isFlipped,
    boardRotation,
    engineProfile,
    isRatedJourneyGame,
    ratedMatchOpponentElo,
    ratedUndosAllowed,
    ratedUndosRemaining,
    ratedUndosUsed,
  ]);

  const handleSaveCurrentSession = useCallback(
    (customTitle?: string) => {
      const ratedJourneyMeta = isRatedJourneyGame
        ? {
            opponentElo: ratedMatchOpponentElo,
            undosAllowed: ratedUndosAllowed,
            undosRemaining: ratedUndosRemaining,
            undosUsed: ratedUndosUsed,
            isFinalized: ratedMatchFinalizedRef.current,
          }
        : undefined;
      const session = createStoredSession({
        stateStack,
        gameMode,
        playerColor,
        isFlipped,
        boardRotation,
        engineProfile,
        customTitle,
        isAutoSave: false,
        ratedJourney: ratedJourneyMeta,
      });
      const updated = saveSessionSlot(session);
      setSavedSessions(updated);
      if (!(isRatedJourneyGame && ratedMatchFinalizedRef.current)) {
        saveActiveSession(session);
        setActiveSession(session);
      }
    },
    [
      stateStack,
      gameMode,
      playerColor,
      isFlipped,
      boardRotation,
      engineProfile,
      isRatedJourneyGame,
      ratedMatchOpponentElo,
      ratedUndosAllowed,
      ratedUndosRemaining,
      ratedUndosUsed,
    ]
  );

  const handleLoadSession = useCallback(
    (session: StoredGameSession) => {
      clearPendingTimers();
      resetDrawState();
      ratedPlyAbortRef.current?.abort();
      ratedFinalizeAbortRef.current?.abort();
      liveRatedScoresRef.current = {};

      setIsAIThinking(false);
      setLastSearchStats(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHighlightedHelperRank(null);
      setPlannedArrows([]);
      setPreviewPly(null);
      setInspectingGameOverBoard(false);
      setIsGameReviewOpen(false);
      setGameReviewReport(null);
      setRetryBlunderSession(null);
      setReplayBranchOrigin(null);
      setRatedBlunderAlert(null);
      setRatedCoachHintsUsed(0);
      setRatedScoredPlies([]);
      setActiveRatedConceptHint(null);
      setRatedUndoNudge(null);
      setRatedMatchSummary(null);
      setIsScoringRatedMatch(false);
      setRatedScoringProgress(null);

      const ratedMeta = session.ratedJourney;

      if (ratedMeta && shouldResumeSessionAsRated(session)) {
        ratedMatchFinalizedRef.current = false;
        setIsRatedJourneyGame(true);
        setRatedMatchOpponentElo(ratedMeta.opponentElo);
        setRatedUndosAllowed(ratedMeta.undosAllowed);
        setRatedUndosRemaining(ratedMeta.undosRemaining);
        setRatedUndosUsed(ratedMeta.undosUsed);
        setGameMode('ai');
        setPlayerColor(session.playerColor);
        setBoardRotation(
          resolveBoardRotation(session.boardRotation, session.isFlipped)
        );
        const restoredOppProfile = createRatedOpponentProfileFromElo(
          ratedMeta.opponentElo
        );
        setEngineProfile(restoredOppProfile);
        setStateStack(session.stateStack);
        saveActiveSession(session);
        setActiveSession(session);
        showToast(`Resumed Rated Journey · vs. AI ${ratedMeta.opponentElo} Elo`);
      } else {
        const wasFinishedRated = Boolean(ratedMeta);
        ratedMatchFinalizedRef.current = false;
        setIsRatedJourneyGame(false);
        setStateStack(session.stateStack);
        setGameMode(session.gameMode);
        setPlayerColor(session.playerColor);
        setBoardRotation(
          resolveBoardRotation(session.boardRotation, session.isFlipped)
        );
        const restoredProfile = session.engineProfile
          ? stripRatedEngineProfileMetadata(session.engineProfile)
          : ratedMeta
          ? stripRatedEngineProfileMetadata(
              createRatedOpponentProfileFromElo(ratedMeta.opponentElo)
            )
          : null;
        if (restoredProfile) {
          persistEngineProfile(restoredProfile);
        }
        if (wasFinishedRated) {
          setHelperMode(true);
          updateUiPrefs({ isCoachPanelOpen: true }, true);
          const customCopy = createStoredSession({
            stateStack: session.stateStack,
            gameMode: session.gameMode,
            playerColor: session.playerColor,
            isFlipped: session.isFlipped,
            boardRotation: resolveBoardRotation(
              session.boardRotation,
              session.isFlipped
            ),
            engineProfile: restoredProfile ?? stripRatedEngineProfileMetadata(engineProfile),
            customTitle: `Custom Replay · ${session.title}`,
            isAutoSave: true,
          });
          saveActiveSession(customCopy);
          setActiveSession(customCopy);
          showToast('Loaded finished rated game as Custom Match · Undos & Coach unlocked');
        } else {
          saveActiveSession(session);
          setActiveSession(session);
        }
      }

      setShellState('playing');
      document.body.dataset.state = 'playing';
      soundFX.playMove();
    },
    [
      clearPendingTimers,
      engineProfile,
      persistEngineProfile,
      showToast,
      updateUiPrefs,
    ]
  );

  const handleDeleteSession = useCallback((id: string) => {
    const updated = deleteSessionSlot(id);
    setSavedSessions(updated);
  }, []);

  const handleRenameSession = useCallback((id: string, newTitle: string) => {
    const updated = renameSessionSlot(id, newTitle);
    setSavedSessions(updated);
  }, []);

  const handleClearActiveSession = useCallback(() => {
    clearActiveSession();
    setActiveSession(null);
  }, []);

  const handleImportSession = useCallback(
    (session: StoredGameSession) => {
      const updated = saveSessionSlot(session);
      setSavedSessions(updated);
      handleLoadSession(session);
    },
    [handleLoadSession]
  );

  // Trigger AI turn when in 'ai' mode and it's the AI's turn
  useEffect(() => {
    if (
      shellState !== 'playing' ||
      gameMode !== 'ai' ||
      gameState.status !== 'playing' ||
      gameState.turn === playerColor
    ) {
      setIsAIThinking(false);
      return;
    }

    setIsAIThinking(true);
    const abortController = new AbortController();
    aiAbortRef.current = abortController;

    computeAIMoveWithCadence(
      gameState,
      aiDifficulty,
      abortController.signal,
      engineProfile.config
    ).then((searchResult) => {
      if (abortController.signal.aborted) return;
      if (aiAbortRef.current === abortController) {
        aiAbortRef.current = null;
      }
      setIsAIThinking(false);
      setLastSearchStats(searchResult);
      if (searchResult.move) {
        recentWhiteEvalsRef.current = [
          ...recentWhiteEvalsRef.current.slice(-11),
          searchResult.score,
        ];
        const nextState = commitMove(searchResult.move);
        if (nextState && nextState.status === 'playing') {
          const aiColor: Color = playerColor === 'w' ? 'b' : 'w';
          const proposal = evaluateAIDrawOffer({
            nextState,
            aiColor,
            aiElo: engineProfile.elo,
            engineEvalWhiteCp: searchResult.score,
            recentWhiteEvalsCp: recentWhiteEvalsRef.current,
            history: drawHistoryRef.current,
            isRatedJourney: isRatedJourneyGame,
          });
          if (proposal.shouldOffer) {
            const nextHistory: DrawOfferHistoryState = {
              ...drawHistoryRef.current,
              lastAiOfferAtPly: nextState.moveHistory.length,
              aiOffersCount: drawHistoryRef.current.aiOffersCount + 1,
              usedDefensiveOffer:
                drawHistoryRef.current.usedDefensiveOffer ||
                proposal.trigger === 'defensive_pressure',
            };
            drawHistoryRef.current = nextHistory;
            setDrawHistory(nextHistory);
            setPendingDrawOffer({
              initiator: 'ai',
              offeredByColor: aiColor,
              offeredAtPly: nextState.moveHistory.length,
              fullMoveNumber: nextState.fullMoveNumber,
              reason: proposal.reason,
              trigger: proposal.trigger ?? undefined,
              evalWhiteCp: searchResult.score,
            });
            setDrawDecisionNotice(null);
            soundFX.playDrawOffer();
          }
        }
      }
    });

    return () => {
      abortController.abort();
      if (aiAbortRef.current === abortController) {
        aiAbortRef.current = null;
      }
    };
  }, [
    shellState,
    gameMode,
    gameState,
    playerColor,
    aiDifficulty,
    engineProfile.config,
    engineProfile.elo,
    isRatedJourneyGame,
    commitMove,
  ]);

  // Handle user attempting to move from `from` to `to`
  const handleAttemptMove = useCallback(
    (from: Square, to: Square) => {
      if (!isValidSquare(from) || !isValidSquare(to)) return false;

      if (retryBlunderSession) {
        const matchingMoves = legalMoves.filter(
          (m) => m.from === from && m.to === to
        );
        if (matchingMoves.length === 0) return false;

        const targetBest = retryBlunderSession.turningPoint.bestMove;
        const isMatch = from === targetBest.from && to === targetBest.to;

        setSelectedSquare(null);
        if (isMatch) {
          soundFX.playGameOver(true);
          setRetryBlunderSession((prev) =>
            prev ? { ...prev, solved: true } : null
          );
          showToast(
            `★ Brilliant! You found the best move: ${retryBlunderSession.turningPoint.bestSan}!`
          );
        } else {
          soundFX.playUndo();
          showToast(`Not quite! Look for a more decisive continuation.`);
        }
        return true;
      }

      const matchingMoves = legalMoves.filter(
        (m) => m.from === from && m.to === to
      );
      if (matchingMoves.length === 0) return false;

      // If move is a pawn promotion (multiple promotion choices), open Promotion UI picker
      if (matchingMoves.some((m) => Boolean(m.promotion))) {
        setSelectedSquare(null);
        setPendingPromotion({ from, to });
        return true;
      }

      commitMove(matchingMoves[0]);
      return true;
    },
    [legalMoves, commitMove, retryBlunderSession, showToast]
  );

  // Handle square click (select piece or move to legal destination)
  const handleSquareClick = useCallback(
    (square: Square) => {
      if (!isValidSquare(square)) return;

      if (retryBlunderSession) {
        if (selectedSquare && selectedSquare !== square) {
          const moved = handleAttemptMove(selectedSquare, square);
          if (moved) return;
        }
        const activeBoard = retryBlunderSession.stateBefore.board;
        const piece = getPieceAt(activeBoard, square);
        if (piece && piece.color === retryBlunderSession.stateBefore.turn) {
          setSelectedSquare((prev) => (prev === square ? null : square));
        } else {
          setSelectedSquare(null);
        }
        return;
      }

      if (
        gameState.status !== 'playing' ||
        isAIThinking ||
        pendingPromotion !== null ||
        pendingDrawOffer !== null ||
        isEvaluatingDrawOffer
      ) {
        return;
      }
      if (gameMode === 'ai' && gameState.turn !== playerColor) return;

      // If a square is already selected and user clicked a legal destination for it
      if (selectedSquare && selectedSquare !== square) {
        const moved = handleAttemptMove(selectedSquare, square);
        if (moved) return;
      }

      // Otherwise, if clicked square contains a friendly piece of the active turn, select it
      const piece = getPieceAt(gameState.board, square);
      if (piece && piece.color === gameState.turn) {
        setSelectedSquare((prev) => (prev === square ? null : square));
      } else {
        setSelectedSquare(null);
      }
    },
    [
      gameState,
      isAIThinking,
      pendingPromotion,
      pendingDrawOffer,
      isEvaluatingDrawOffer,
      gameMode,
      playerColor,
      selectedSquare,
      retryBlunderSession,
      handleAttemptMove,
    ]
  );

  const handleSelectPromotion = useCallback(
    (promoPiece: PromotionPieceType) => {
      if (!pendingPromotion) return;
      const matched = legalMoves.find(
        (m) =>
          m.from === pendingPromotion.from &&
          m.to === pendingPromotion.to &&
          m.promotion === promoPiece
      );
      if (matched) {
        commitMove(matched);
      }
    },
    [pendingPromotion, legalMoves, commitMove]
  );

  const handleUndoMove = useCallback(() => {
    if (!canUndoState(stateStack, gameMode, playerColor)) return;
    if (isRatedJourneyGame) {
      if (ratedUndosRemaining <= 0) {
        showToast('No Undos remaining in this Rated Match');
        return;
      }
      if (gameState.status !== 'playing') {
        return;
      }
    }
    clearPendingTimers();
    ratedPlyAbortRef.current?.abort();
    setIsAIThinking(false);
    setLastSearchStats(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHighlightedHelperRank(null);
    setPlannedArrows([]);
    setPreviewPly(null);
    setInspectingGameOverBoard(false);
    setRatedBlunderAlert(null);
    setActiveRatedConceptHint(null);
    setPendingDrawOffer(null);
    setIsEvaluatingDrawOffer(false);
    setDrawDecisionNotice(null);
    setDrawAgreementNote(null);
    soundFX.playUndo();

    const rewoundStack = rewindStateStack(stateStack, gameMode, playerColor);
    const rewoundPly = Math.max(0, rewoundStack.length - 1);
    const trimmedDrawHistory: DrawOfferHistoryState = {
      ...drawHistoryRef.current,
      lastHumanDeclinedAtPly:
        drawHistoryRef.current.lastHumanDeclinedAtPly !== null &&
        drawHistoryRef.current.lastHumanDeclinedAtPly <= rewoundPly
          ? drawHistoryRef.current.lastHumanDeclinedAtPly
          : null,
      lastAiOfferAtPly:
        drawHistoryRef.current.lastAiOfferAtPly !== null &&
        drawHistoryRef.current.lastAiOfferAtPly <= rewoundPly
          ? drawHistoryRef.current.lastAiOfferAtPly
          : null,
    };
    drawHistoryRef.current = trimmedDrawHistory;
    setDrawHistory(trimmedDrawHistory);
    if (isRatedJourneyGame) {
      const maxValidPly = rewoundStack.length - 1;
      // Preserve a Socratic nudge from the undone move if it had one
      let capturedNudge: string | null = null;
      for (const key of Object.keys(liveRatedScoresRef.current)) {
        const plyNum = Number(key);
        if (plyNum >= maxValidPly) {
          const removed = liveRatedScoresRef.current[plyNum];
          if (removed?.undoNudge) {
            capturedNudge = removed.undoNudge;
          }
          delete liveRatedScoresRef.current[plyNum];
        }
      }
      setRatedScoredPlies(
        Object.values(liveRatedScoresRef.current).sort(
          (a, b) => a.plyIndex - b.plyIndex
        )
      );
      setRatedUndoNudge(capturedNudge);
      const nextRemaining = Math.max(0, ratedUndosRemaining - 1);
      setRatedUndosRemaining(nextRemaining);
      setRatedUndosUsed((prev) => prev + 1);
      showToast(
        nextRemaining > 0
          ? `Move undone · ${nextRemaining} ${
              nextRemaining === 1 ? 'Lifeline' : 'Lifelines'
            } remaining`
          : 'Move undone · Last Lifeline used for this match'
      );
    }

    setStateStack(rewoundStack);
    setShellState('playing');
  }, [
    stateStack,
    gameMode,
    playerColor,
    isRatedJourneyGame,
    ratedUndosRemaining,
    gameState.status,
    clearPendingTimers,
    showToast,
  ]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      soundFX.muted = next;
      return next;
    });
  }, []);

  const canUndo = useMemo(() => {
    if (!canUndoState(stateStack, gameMode, playerColor)) return false;
    if (isRatedJourneyGame) {
      return gameState.status === 'playing' && ratedUndosRemaining > 0;
    }
    return true;
  }, [
    stateStack,
    gameMode,
    playerColor,
    isRatedJourneyGame,
    gameState.status,
    ratedUndosRemaining,
  ]);

  // Global keyboard shortcuts (Enter/Space on Title, P/Escape for Pause, R for New Game, F for Flip, M for Mute, H for Helper, B for Board Suggestions, U/Ctrl+Z for Undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (isMasterGamesOpen) {
        if (e.key === 'Escape') {
          setIsMasterGamesOpen(false);
        }
        return;
      }

      if (shellState === 'replay' || shellState === 'journey') {
        return;
      }

      if (isSavedGamesOpen) {
        if (e.key === 'Escape') {
          setIsSavedGamesOpen(false);
        }
        return;
      }

      if (isCustomizerOpen) {
        if (e.key === 'Escape') {
          setIsCustomizerOpen(false);
        }
        return;
      }

      if (isBoardCustomizerOpen) {
        if (e.key === 'Escape') {
          setIsBoardCustomizerOpen(false);
        }
        return;
      }

      if (shellState === 'title') {
        if (e.key === 's' || e.key === 'S') {
          setIsSavedGamesOpen((prev) => !prev);
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startNewMatch();
        }
        return;
      }

      if (shellState === 'playing' && pendingDrawOffer !== null) {
        return;
      }

      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (previewPly !== null) {
          setPreviewPly(null);
          return;
        }
        if (pendingPromotion) {
          setPendingPromotion(null);
          return;
        }
        if (shellState === 'playing') {
          setShellState('paused');
        } else if (shellState === 'paused') {
          setShellState('playing');
        }
      } else if (e.key === 's' || e.key === 'S') {
        if (!e.metaKey && !e.ctrlKey) {
          setIsSavedGamesOpen((prev) => !prev);
        }
      } else if (e.key === 'f' || e.key === 'F') {
        handleFlipBoard();
      } else if (e.key === 't' || e.key === 'T') {
        if (e.shiftKey) {
          handleRotateBoardCCW();
        } else {
          handleRotateBoardCW();
        }
      } else if (e.key === 'r' || e.key === 'R') {
        if (isRatedJourneyGame) {
          startRatedJourneyMatch();
        } else {
          startNewMatch();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleMute();
      } else if (e.key === 'h' || e.key === 'H') {
        if (!isRatedJourneyGame) {
          handleToggleHelperMode();
        }
      } else if (e.key === 'b' || e.key === 'B') {
        if (!isRatedJourneyGame) {
          handleToggleBoardSuggestions();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPreviewPly((prev) => {
          const current = prev !== null ? prev : stateStack.length - 1;
          return Math.max(0, current - 1);
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPreviewPly((prev) => {
          if (prev === null) return null;
          const next = prev + 1;
          return next >= stateStack.length - 1 ? null : next;
        });
      } else if (e.key === 'Home') {
        e.preventDefault();
        if (stateStack.length > 1) {
          setPreviewPly(0);
        }
      } else if (e.key === 'End') {
        e.preventDefault();
        setPreviewPly(null);
      } else if (e.key === 'd' || e.key === 'D') {
        if (shellState === 'playing' && drawOfferEligibility.allowed) {
          e.preventDefault();
          handleOfferDraw();
        }
      } else if (
        e.key === 'u' ||
        e.key === 'U' ||
        ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z'))
      ) {
        if (canUndo) {
          e.preventDefault();
          handleUndoMove();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shellState,
    isMasterGamesOpen,
    isSavedGamesOpen,
    isCustomizerOpen,
    isBoardCustomizerOpen,
    previewPly,
    pendingPromotion,
    pendingDrawOffer,
    canUndo,
    drawOfferEligibility.allowed,
    stateStack.length,
    handleUndoMove,
    handleOfferDraw,
    startNewMatch,
    startRatedJourneyMatch,
    isRatedJourneyGame,
    handleToggleMute,
    handleToggleHelperMode,
    handleToggleBoardSuggestions,
  ]);

  if (shellState === 'journey') {
    const puzzleStats = loadPlayerPuzzleStats();
    const puzzlePrior =
      puzzleStats.totalSolved + puzzleStats.totalFailed >= 3
        ? puzzleStats.rating
        : null;
    return (
      <RatedJourneyView
        profile={journeyProfile}
        savedSessions={savedSessions}
        puzzleRatingPrior={puzzlePrior}
        calibrationProgress={calibrationProgress}
        calibrationResult={calibrationResult}
        isCalibrating={isCalibratingSavedGames}
        onSelectStartingTier={handleSelectStartingTier}
        onStartNextMatch={() => startRatedJourneyMatch()}
        onStartCoachWarmup={handleStartCoachWarmup}
        onStartFocusedPuzzles={handleStartFocusedPuzzles}
        onRunSavedGamesCalibration={handleRunSavedGamesCalibration}
        onResetJourney={handleResetJourney}
        onOpenMatchInReplay={(sessionId) => {
          const found = savedSessions.find((s) => s.id === sessionId);
          if (found) {
            handleOpenSessionInReplay(found);
          }
        }}
        onExit={() => {
          calibrationAbortRef.current?.abort();
          setIsCalibratingSavedGames(false);
          setShellState('title');
          document.body.dataset.state = 'title';
        }}
      />
    );
  }

  if (shellState === 'puzzles') {
    return (
      <>
        <PuzzleModeView
          onExit={() => {
            clearPendingTimers();
            setIsAIThinking(false);
            setPuzzleCoachFocus(null);
            setShellState(puzzleReturnShell);
            document.body.dataset.state = puzzleReturnShell;
          }}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          uiPrefs={uiPrefs}
          onUpdateUiPrefs={updateUiPrefs}
          onOpenBoardCustomizer={() => setIsBoardCustomizerOpen(true)}
          coachFocus={puzzleCoachFocus}
          onClearCoachFocus={() => setPuzzleCoachFocus(null)}
        />
        <BoardCustomizerModal
          isOpen={isBoardCustomizerOpen}
          preferences={uiPrefs}
          currentBoardPx={boardGeometry.boardSizePx}
          maxFitBoardPx={boardGeometry.maxFitSizePx}
          onClose={() => setIsBoardCustomizerOpen(false)}
          onChangePreferences={(patch) => updateUiPrefs(patch, true)}
          onResetDefaults={resetUiPrefs}
        />
      </>
    );
  }

  if (shellState === 'replay' && activeReplayGame) {
    return (
      <>
        <ReplayModeView
          game={activeReplayGame}
          initialPly={replayInitialPly}
          engineProfile={engineProfile}
          isMuted={isMuted}
          uiPrefs={uiPrefs}
          isAnyModalOpen={
            isMasterGamesOpen || isBoardCustomizerOpen || isCustomizerOpen
          }
          onToggleMute={handleToggleMute}
          onUpdateUiPrefs={updateUiPrefs}
          onOpenLibrary={() => setIsMasterGamesOpen(true)}
          onOpenBoardCustomizer={() => setIsBoardCustomizerOpen(true)}
          onOpenEngineCustomizer={() => setIsCustomizerOpen(true)}
          onContinuePlayFromHere={handleContinuePlayFromHere}
          onExit={() => {
            clearPendingTimers();
            setIsAIThinking(false);
            setShellState(replayReturnShell);
          }}
        />
        <MasterGamesModal
          isOpen={isMasterGamesOpen}
          onClose={() => setIsMasterGamesOpen(false)}
          onSelectGame={(game) => handleSelectReplayGame(game, 0)}
          importedBatch={importedPgnBatch}
          onUpdateImportedBatch={setImportedPgnBatch}
        />
        <BoardCustomizerModal
          isOpen={isBoardCustomizerOpen}
          preferences={uiPrefs}
          currentBoardPx={boardGeometry.boardSizePx}
          maxFitBoardPx={boardGeometry.maxFitSizePx}
          onClose={() => setIsBoardCustomizerOpen(false)}
          onChangePreferences={(patch) => updateUiPrefs(patch, true)}
          onResetDefaults={resetUiPrefs}
        />
        <EngineCustomizerModal
          isOpen={isCustomizerOpen}
          engineProfile={engineProfile}
          savedProfiles={savedProfiles}
          onClose={() => setIsCustomizerOpen(false)}
          onChangeElo={handleChangeElo}
          onSelectPreset={handleSelectPreset}
          onUpdateCustomConfig={handleUpdateCustomConfig}
          onSaveProfile={handleSaveCustomProfile}
          onLoadProfile={handleLoadCustomProfile}
          onDeleteProfile={handleDeleteCustomProfile}
          onResetToEloDefault={handleResetToEloDefault}
        />
      </>
    );
  }

  if (shellState === 'title') {
    return (
      <>
        <TitleScreen
          gameMode={gameMode}
          playerColor={playerColor}
          aiDifficulty={aiDifficulty}
          engineProfile={engineProfile}
          activeSession={activeSession}
          savedSessionsCount={savedSessions.length}
          journeyProfile={journeyProfile}
          onSelectMode={setGameMode}
          onSelectColor={(color) => {
            setPlayerColor(color);
            setBoardRotation(color === 'b' ? 180 : 0);
          }}
          onSelectDifficulty={handleSelectDifficulty}
          onSelectPreset={handleSelectPreset}
          onChangeElo={handleChangeElo}
          onOpenCustomizer={() => setIsCustomizerOpen(true)}
          onOpenSavedGames={() => setIsSavedGamesOpen(true)}
          onResumeActiveGame={() => {
            if (activeSession) {
              handleLoadSession(activeSession);
            }
          }}
          onOpenPuzzles={handleOpenPuzzles}
          onOpenMasterGames={handleOpenMasterGamesModal}
          onOpenJourney={handleOpenJourney}
          onStartGame={() => startNewMatch()}
        />
        <MasterGamesModal
          isOpen={isMasterGamesOpen}
          onClose={() => setIsMasterGamesOpen(false)}
          onSelectGame={(game) => handleSelectReplayGame(game, 0)}
          importedBatch={importedPgnBatch}
          onUpdateImportedBatch={setImportedPgnBatch}
        />
        <EngineCustomizerModal
          isOpen={isCustomizerOpen}
          engineProfile={engineProfile}
          savedProfiles={savedProfiles}
          onClose={() => setIsCustomizerOpen(false)}
          onChangeElo={handleChangeElo}
          onSelectPreset={handleSelectPreset}
          onUpdateCustomConfig={handleUpdateCustomConfig}
          onSaveProfile={handleSaveCustomProfile}
          onLoadProfile={handleLoadCustomProfile}
          onDeleteProfile={handleDeleteCustomProfile}
          onResetToEloDefault={handleResetToEloDefault}
        />
        <SavedGamesModal
          isOpen={isSavedGamesOpen}
          onClose={() => setIsSavedGamesOpen(false)}
          savedSessions={savedSessions}
          activeSession={activeSession}
          onSaveCurrentSession={handleSaveCurrentSession}
          onLoadSession={handleLoadSession}
          onDeleteSession={handleDeleteSession}
          onRenameSession={handleRenameSession}
          onClearActiveSession={handleClearActiveSession}
          onImportSession={handleImportSession}
          onOpenInReplay={handleOpenSessionInReplay}
        />
      </>
    );
  }

  const isBoardLocked =
    isPreviewingHistory ||
    (retryBlunderSession === null && gameState.status !== 'playing') ||
    isAIThinking ||
    pendingPromotion !== null ||
    pendingDrawOffer !== null ||
    isEvaluatingDrawOffer ||
    (retryBlunderSession === null && gameMode === 'ai' && gameState.turn !== playerColor);

  return (
    <div
      className={`w-full bg-[#111815] text-[#F4EFE6] flex flex-col relative overflow-x-hidden ${
        lockViewportHeight
          ? 'h-dvh overflow-hidden'
          : 'min-h-dvh overflow-y-auto'
      }`}
    >
      {/* Full-Width Top Header Bar: Status, AI Difficulty/Telemetry, Move History Popover, Board Customizer, Undo & Options */}
      <TopHeaderBar
        gameState={gameState}
        gameMode={gameMode}
        playerColor={playerColor}
        aiDifficulty={aiDifficulty}
        engineProfile={engineProfile}
        lastSearchStats={lastSearchStats}
        showEngineStats={showEngineStats}
        isFlipped={isFlipped}
        boardRotation={boardRotation}
        isAIThinking={isAIThinking}
        canUndo={canUndo}
        isMuted={isMuted}
        helperMode={helperMode}
        showBoardSuggestions={showBoardSuggestions}
        previewPly={previewPly}
        onPreviewPly={setPreviewPly}
        helperAnalysis={helperAnalysis}
        openingAnalysis={openingAnalysis}
        openingPrinciplesReport={openingPrinciplesReport}
        highlightedHelperRank={highlightedHelperRank}
        onSelectDifficulty={handleSelectDifficulty}
        onSelectPreset={handleSelectPreset}
        onChangeElo={handleChangeElo}
        onOpenCustomizer={() => setIsCustomizerOpen(true)}
        onOpenBoardCustomizer={() => setIsBoardCustomizerOpen(true)}
        isCoachPanelOpen={uiPrefs.isCoachPanelOpen}
        onToggleCoachPanel={() =>
          updateUiPrefs({ isCoachPanelOpen: !uiPrefs.isCoachPanelOpen })
        }
        onOpenSavedGames={() => setIsSavedGamesOpen(true)}
        onSaveCurrentSession={() => handleSaveCurrentSession()}
        savedSessionsCount={savedSessions.length}
        onToggleEngineStats={handleToggleEngineStats}
        onToggleHelperMode={handleToggleHelperMode}
        onToggleBoardSuggestions={handleToggleBoardSuggestions}
        onHoverHelperRank={setHighlightedHelperRank}
        onPlayRecommendedMove={(rec: RecommendedMove) => {
          if (!isBoardLocked) {
            commitMove(rec.move);
          }
        }}
        onNewGame={() =>
          isRatedJourneyGame ? startRatedJourneyMatch() : startNewMatch()
        }
        onFlipBoard={handleFlipBoard}
        onRotateBoardCW={handleRotateBoardCW}
        onRotateBoardCCW={handleRotateBoardCCW}
        onSetBoardRotation={setBoardRotation}
        pieceOrientation={uiPrefs.pieceOrientation}
        onChangePieceOrientation={(mode) =>
          updateUiPrefs({ pieceOrientation: mode })
        }
        onTogglePlayAsColor={(nextColor) => {
          setPlayerColor(nextColor);
          startNewMatch(nextColor, gameMode);
        }}
        onToggleGameMode={(nextMode) => {
          setGameMode(nextMode);
          startNewMatch(playerColor, nextMode);
        }}
        onUndoMove={handleUndoMove}
        onOpenPause={() => setShellState('paused')}
        onReturnToTitle={handleReturnToTitle}
        onToggleMute={handleToggleMute}
        onOpenPuzzles={handleOpenPuzzles}
        onOpenMasterGames={handleOpenMasterGamesModal}
        replayBranchLabel={
          replayBranchOrigin
            ? formatPgnGameSummary(replayBranchOrigin.game)
            : null
        }
        onReturnToOriginalReplay={
          replayBranchOrigin ? handleReturnToOriginalReplay : undefined
        }
        onOpenGameReview={handleOpenGameReview}
        onCopyFen={handleCopyCurrentFen}
        onCopyPgn={handleCopyCurrentPgn}
        canOfferDraw={drawOfferEligibility.allowed}
        drawOfferDisabledReason={drawOfferEligibility.reason}
        isEvaluatingDrawOffer={isEvaluatingDrawOffer}
        hasIncomingDrawOffer={pendingDrawOffer !== null}
        onOfferDraw={handleOfferDraw}
        ratedJourneyContext={
          isRatedJourneyGame
            ? {
                playerRating: journeyProfile.rating,
                playerRd: journeyProfile.rd,
                opponentElo: ratedMatchOpponentElo,
                undosRemaining: ratedUndosRemaining,
                undosAllowed: ratedUndosAllowed,
                tierName: getRankTierForRating(journeyProfile.rating).name,
                onResignMatch: handleResignRatedMatch,
                onOpenJourneyHub: handleOpenJourney,
              }
            : null
        }
      />

      {/* Full-Viewport Fluid Split-Pane Arena: Left (Auto-Fit Resizable Board + Strip) · Draggable Divider · Right (Scalable Tactical Coach) */}
      <main
        ref={arenaRef}
        data-testid="game-arena"
        className={`flex-1 min-h-0 w-full max-w-[1920px] mx-auto px-2.5 sm:px-4 py-2 flex ${
          isDesktopSplit
            ? 'flex-row items-stretch justify-center gap-0'
            : 'flex-col items-center justify-start gap-3 pb-6'
        }`}
      >
        <div
          data-testid="board-stage"
          className={`flex flex-col items-center justify-center gap-2 min-w-0 min-h-0 ${
            isDesktopSplit ? 'flex-1' : 'w-full shrink-0'
          }`}
        >
          <div className="flex items-start justify-center gap-2 max-w-full">
            {effectiveShowEvalBar && (() => {
              let evalCp: number;
              if (displayedGameState.status === 'checkmate') {
                evalCp = displayedGameState.winner === 'w' ? 100000 : -100000;
              } else if (
                !isPreviewingHistory &&
                helperAnalysis?.topMoves[0]
              ) {
                evalCp = helperAnalysis.topMoves[0].engineEval;
              } else {
                evalCp = evaluateBoardWhitePerspective(
                  displayedGameState.board,
                  'club'
                );
              }
              return (
                <EvalBar
                  evalWhiteCp={evalCp}
                  formattedScore={formatEvalScore(evalCp)}
                  heightPx={boardGeometry.frameHeightPx}
                  isFlipped={isFlipped}
                  boardRotation={boardRotation}
                  isLoading={isAIThinking}
                />
              );
            })()}

            <div className="relative shrink-0">
              <ChessBoard
                gameState={displayedGameState}
                legalMoves={isPreviewingHistory ? [] : legalMoves}
                selectedSquare={isPreviewingHistory ? null : selectedSquare}
                pendingPromotion={pendingPromotion}
                isFlipped={isFlipped}
                boardRotation={boardRotation}
                isInteractionDisabled={isBoardLocked}
                helperMode={isPreviewingHistory ? false : effectiveHelperMode}
                showBoardSuggestions={effectiveShowBoardSuggestions}
                isPreviewingHistory={isPreviewingHistory}
                helperAnalysis={helperAnalysis}
                highlightedHelperRank={highlightedHelperRank}
                plannedArrows={plannedArrows}
                hintPieceSquare={
                  retryBlunderSession?.hintRevealed
                    ? retryBlunderSession.turningPoint.bestMove.from
                    : isRatedJourneyGame &&
                      activeRatedConceptHint?.pieceRevealed &&
                      activeRatedConceptHint.forPly ===
                        gameState.moveHistory.length
                    ? activeRatedConceptHint.pieceSquare
                    : null
                }
                hintDestSquare={
                  retryBlunderSession?.solved
                    ? retryBlunderSession.turningPoint.bestMove.to
                    : null
                }
                hintArrow={
                  retryBlunderSession?.solved
                    ? {
                        from: retryBlunderSession.turningPoint.bestMove.from,
                        to: retryBlunderSession.turningPoint.bestMove.to,
                      }
                    : null
                }
                ratedThreatenedPieces={
                  isRatedJourneyGame &&
                  !isPreviewingHistory &&
                  !retryBlunderSession &&
                  ratedDangerRadar.boardHighlights.size > 0
                    ? ratedDangerRadar.boardHighlights
                    : null
                }
                onSquareClick={handleSquareClick}
                onMovePiece={(from, to) => {
                  if (!isBoardLocked) {
                    handleAttemptMove(from, to);
                  }
                }}
                onTogglePlannedArrow={handleTogglePlannedArrow}
                onClearPlannedArrows={handleClearPlannedArrows}
                onSelectPromotion={handleSelectPromotion}
                onCancelPromotion={() => setPendingPromotion(null)}
                hideHelperBox={isRatedJourneyGame || !uiPrefs.showBoardTooltip}
                boardSizePx={boardGeometry.boardSizePx}
                maxFitSizePx={boardGeometry.maxFitSizePx}
                boardTheme={uiPrefs.boardTheme}
                coordinateStyle={uiPrefs.coordinateStyle}
                pieceOrientation={uiPrefs.pieceOrientation}
                perspectiveColor={playerColor}
                boardScale={uiPrefs.boardScale}
                isResizable={true}
                onBoardScaleChange={(nextScale) =>
                  updateUiPrefs({ boardScale: nextScale }, true)
                }
                onResetBoardScale={() => updateUiPrefs({ boardScale: 1.0 }, true)}
              />

              {/* Board-Centered Draw Offer Popup (Action Required) & Zero-Shift Feedback Overlays */}
              {gameState.status === 'playing' && (
                <DrawOfferBanner
                  pendingOffer={pendingDrawOffer}
                  isEvaluatingHumanOffer={isEvaluatingDrawOffer}
                  decisionNotice={drawDecisionNotice}
                  gameMode={gameMode}
                  onAcceptOffer={handleAcceptDrawOffer}
                  onDeclineOffer={handleDeclineDrawOffer}
                  onDismissNotice={() => setDrawDecisionNotice(null)}
                />
              )}
            </div>
          </div>

          {/* Beginner (<1000 Elo) Quiet Blunder Alert Strip during Rated Journey */}
          {isRatedJourneyGame &&
            ratedBlunderAlert &&
            gameState.status === 'playing' && (
              <div
                data-testid="rated-blunder-alert"
                role="status"
                className="w-full max-w-xl px-3.5 py-2.5 rounded-lg bg-[#241E12] border border-[#C6923A]/70 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 text-[#F4EFE6] space-y-0.5">
                  <div>
                    <span className="font-mono font-bold text-[#FACC15]">
                      Blunder Alert · Move {ratedBlunderAlert.turnNumber} (
                      {ratedBlunderAlert.playedSan})
                    </span>
                    <span className="text-[#A69F91] ml-2 font-mono text-[11px] tabular-nums">
                      {ratedUndosRemaining > 0
                        ? `${ratedUndosRemaining} ${
                            ratedUndosRemaining === 1 ? 'Lifeline' : 'Lifelines'
                          } left`
                        : '0 Lifelines left'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#EADBC8] leading-snug">
                    {ratedBlunderAlert.conceptNote ??
                      'Heavy mistake spotted — review piece safety before continuing.'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {ratedUndosRemaining > 0 && canUndo && (
                    <button
                      type="button"
                      data-testid="rated-blunder-undo-btn"
                      onClick={handleUndoMove}
                      className="px-2.5 py-1.5 rounded bg-[#C6923A] hover:bg-[#D4A048] text-[#111815] font-bold text-[11px] cursor-pointer whitespace-nowrap"
                    >
                      Use Undo
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss blunder alert"
                    onClick={() => setRatedBlunderAlert(null)}
                    className="px-2 py-1.5 rounded bg-[#1A241E] hover:bg-[#25332B] text-[#A69F91] text-[11px] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

          <UnderBoardPlayerStrip
            gameState={displayedGameState}
            gameMode={gameMode}
            playerColor={playerColor}
            aiDifficulty={aiDifficulty}
            engineProfile={engineProfile}
            boardRotation={boardRotation}
            previewPly={previewPly}
            totalPlies={stateStack.length - 1}
            frameWidthPx={
              boardGeometry.frameWidthPx +
              (effectiveShowEvalBar ? EVAL_BAR_RESERVE_PX : 0)
            }
            onPreviewPly={setPreviewPly}
            onRotateBoardCW={handleRotateBoardCW}
            onRotateBoardCCW={handleRotateBoardCCW}
            onFlipBoard={handleFlipBoard}
            onCopyFen={handleCopyCurrentFen}
            onCopyPgn={handleCopyCurrentPgn}
            onOpenGameReview={
              isRatedJourneyGame && gameState.status === 'playing'
                ? undefined
                : handleOpenGameReview
            }
          />
        </div>

        {/* Draggable Split-Pane Resize Handle (Desktop Split Mode) */}
        {isDesktopSplit && (
          <div
            data-testid="coach-resize-handle"
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize Tactical Coach panel width"
            aria-valuemin={MIN_COACH_WIDTH}
            aria-valuemax={clampCoachPanelWidth(
              MAX_COACH_WIDTH,
              arenaSize.width
            )}
            aria-valuenow={effectiveCoachWidth}
            title="Drag left or right to resize Tactical Coach · Double-click to reset width"
            onPointerDown={handleStartCoachResize}
            onDoubleClick={() =>
              updateUiPrefs({
                coachPanelWidth: clampCoachPanelWidth(
                  DEFAULT_UI_LAYOUT_PREFERENCES.coachPanelWidth,
                  arenaSize.width
                ),
              })
            }
            onKeyDown={handleCoachDividerKeyDown}
            style={{ width: `${SPLITTER_WIDTH_PX}px` }}
            className="shrink-0 flex items-center justify-center cursor-col-resize group relative touch-none select-none focus:outline-none"
          >
            <div
              className={`w-[3px] h-16 rounded-full transition-all ${
                isDraggingCoach
                  ? 'h-32 bg-[#C6923A] shadow-[0_0_10px_rgba(198,146,58,0.55)]'
                  : 'bg-[#2B3B32] group-hover:bg-[#C6923A] group-hover:h-24 group-focus-visible:bg-[#C6923A]'
              }`}
            />
            {isDraggingCoach && (
              <div
                data-testid="coach-resize-readout"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-4 z-40 px-2 py-1 rounded-md bg-[#121A16]/95 border border-[#C6923A] text-[11px] font-mono font-bold text-[#F4EFE6] shadow-lg whitespace-nowrap tabular-nums"
              >
                Coach {effectiveCoachWidth}px · Board {boardGeometry.boardSizePx}px
              </div>
            )}
          </div>
        )}

        {/* Right Column: Tactical Coach (Casual/Sparring) OR Non-Spoiler Rated Coach (Rated Journey) */}
        {effectiveCoachPanelOpen &&
          (isRatedJourneyGame ? (
            <RatedCoachPanel
              gameState={gameState}
              playerRating={journeyProfile.rating}
              opponentElo={ratedMatchOpponentElo}
              lifelinesRemaining={ratedUndosRemaining}
              lifelinesAllowed={ratedUndosAllowed}
              undosUsed={ratedUndosUsed}
              hintsUsed={ratedCoachHintsUsed}
              isPlayerTurn={isHumanTurn}
              isAIThinking={isAIThinking}
              scoredPlies={ratedScoredPlies}
              activeConceptHint={activeRatedConceptHint}
              undoNudgeText={ratedUndoNudge}
              openingPrinciplesReport={openingPrinciplesReport}
              dangerRadar={ratedDangerRadar}
              dangerRadarTierMode={ratedDangerRadarTierMode}
              dangerRadarEnabled={ratedDangerRadarEnabled}
              panelWidthPx={isDesktopSplit ? effectiveCoachWidth : undefined}
              isDesktopSplit={isDesktopSplit}
              onHidePanel={() => updateUiPrefs({ isCoachPanelOpen: false })}
              onRequestConceptHint={handleRequestRatedConceptHint}
              onRevealHintPiece={handleRevealRatedHintPiece}
              onDismissUndoNudge={() => setRatedUndoNudge(null)}
              onToggleDangerRadar={handleToggleRatedDangerRadar}
              onConvertToSparring={handleConvertRatedToSparring}
            />
          ) : (
            <TacticalCoachPanel
              gameState={gameState}
              helperMode={helperMode}
              showBoardSuggestions={showBoardSuggestions}
              helperAnalysis={helperAnalysis}
              isCoachDeepening={isCoachDeepening}
              isCoachBoosting={isCoachBoosting}
              isCoachBoosted={isCoachBoosted}
              onBoostCoachAnalysis={handleBoostCoachAnalysis}
              openingAnalysis={openingAnalysis}
              openingPrinciplesReport={openingPrinciplesReport}
              highlightedHelperRank={highlightedHelperRank}
              playerColor={playerColor}
              panelWidthPx={isDesktopSplit ? effectiveCoachWidth : undefined}
              isDesktopSplit={isDesktopSplit}
              onHidePanel={() => updateUiPrefs({ isCoachPanelOpen: false })}
              onToggleHelperMode={handleToggleHelperMode}
              onToggleBoardSuggestions={handleToggleBoardSuggestions}
              onHoverHelperRank={setHighlightedHelperRank}
              onPlayRecommendedMove={(rec: RecommendedMove) => {
                if (!isBoardLocked) {
                  commitMove(rec.move);
                }
              }}
              coachPlaystyle={coachPlaystyle}
              onSelectCoachPlaystylePreset={handleSelectCoachPlaystylePreset}
              onChangeCoachPlaystyleKnob={handleChangeCoachPlaystyleKnob}
              onResetCoachPlaystyle={handleResetCoachPlaystyle}
            />
          ))}
      </main>

      {/* Board & Workspace Layout Customizer Modal */}
      <BoardCustomizerModal
        isOpen={isBoardCustomizerOpen}
        preferences={uiPrefs}
        currentBoardPx={boardGeometry.boardSizePx}
        maxFitBoardPx={boardGeometry.maxFitSizePx}
        boardRotation={boardRotation}
        onChangeBoardRotation={setBoardRotation}
        onClose={() => setIsBoardCustomizerOpen(false)}
        onChangePreferences={(patch) => updateUiPrefs(patch, true)}
        onResetDefaults={resetUiPrefs}
      />

      {/* Granular AI Engine Customizer Modal */}
      <EngineCustomizerModal
        isOpen={isCustomizerOpen}
        engineProfile={engineProfile}
        savedProfiles={savedProfiles}
        onClose={() => setIsCustomizerOpen(false)}
        onChangeElo={handleChangeElo}
        onSelectPreset={handleSelectPreset}
        onUpdateCustomConfig={handleUpdateCustomConfig}
        onSaveProfile={handleSaveCustomProfile}
        onLoadProfile={handleLoadCustomProfile}
        onDeleteProfile={handleDeleteCustomProfile}
        onResetToEloDefault={handleResetToEloDefault}
      />

      {/* Comprehensive Post-Game Review Modal */}
      {gameReviewReport && (
        <GameReviewModal
          isOpen={isGameReviewOpen}
          onClose={() => setIsGameReviewOpen(false)}
          report={gameReviewReport}
          gameState={gameState}
          stateStack={stateStack}
          playerColor={playerColor}
          gameMode={gameMode}
          onSelectPreviewPly={(ply) => {
            setIsGameReviewOpen(false);
            setInspectingGameOverBoard(true);
            setPreviewPly(ply);
          }}
          onStartRetryBlunder={handleStartRetryBlunder}
          onPlayAgain={() => {
            setIsGameReviewOpen(false);
            if (isRatedJourneyGame) {
              startRatedJourneyMatch();
            } else {
              startNewMatch();
            }
          }}
          playAgainLabel={
            isRatedJourneyGame
              ? `Next Rated Match · vs. AI ${journeyProfile.nextOpponentElo}`
              : 'Play Again'
          }
          onOpenInReplay={handleOpenCurrentMatchInReplay}
        />
      )}

      {/* Interactive Turning Point / Blunder Retry Banner */}
      {retryBlunderSession && (
        <aside
          data-testid="retry-blunder-banner"
          aria-label="Turning Point Retry"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-35 bg-[#17211C] border-2 border-[#C6923A] rounded-xl px-4 py-3 shadow-[0_16px_40px_rgba(0,0,0,0.85)] max-w-xl w-[92vw] space-y-2 backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-base text-[#C6923A]">↺</span>
              <span className="text-xs font-mono font-bold text-[#F4EFE6]">
                {retryBlunderSession.queue &&
                retryBlunderSession.queue.length > 1
                  ? `Mistake Drill ${(retryBlunderSession.queueIndex ?? 0) + 1} of ${retryBlunderSession.queue.length} · `
                  : 'Turning Point Practice · '}
                Move {retryBlunderSession.turningPoint.turnNumber} (
                {retryBlunderSession.turningPoint.color === 'w'
                  ? 'White'
                  : 'Black'}
                )
              </span>
            </div>
            {retryBlunderSession.solved && (
              <span className="text-xs font-bold font-mono text-[#4ADE80]">
                Solved
              </span>
            )}
          </div>

          <p className="text-xs text-[#D6CFC2] leading-snug">
            {retryBlunderSession.solved ? (
              <span>
                <strong className="text-emerald-400">Excellent find!</strong>{' '}
                {retryBlunderSession.turningPoint.bestSan} was the stronger
                continuation. {retryBlunderSession.turningPoint.description}
              </span>
            ) : (
              <span>
                In the match,{' '}
                <span className="font-mono font-bold text-rose-400">
                  {retryBlunderSession.turningPoint.playedSan}
                </span>{' '}
                was played ({retryBlunderSession.turningPoint.classification}).{' '}
                {retryBlunderSession.fromRatedDebrief
                  ? retryBlunderSession.turningPoint.description
                  : "Can you find the engine's best move?"}
              </span>
            )}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#26342C]">
            <div className="flex items-center gap-1.5">
              {!retryBlunderSession.solved && (
                <>
                  <button
                    type="button"
                    data-testid="retry-hint-btn"
                    onClick={() => {
                      setRetryBlunderSession((prev) =>
                        prev ? { ...prev, hintRevealed: true } : null
                      );
                      showToast(
                        `Hint: Move the piece on ${retryBlunderSession.turningPoint.bestMove.from}`
                      );
                    }}
                    className="px-2.5 py-1 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-semibold text-[#EADBC8] transition-colors cursor-pointer"
                  >
                    Hint Piece
                  </button>
                  <button
                    type="button"
                    data-testid="retry-reveal-btn"
                    onClick={() => {
                      showToast(
                        `Best move was ${retryBlunderSession.turningPoint.bestSan}`
                      );
                      setRetryBlunderSession((prev) =>
                        prev ? { ...prev, solved: true } : null
                      );
                    }}
                    className="px-2.5 py-1 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-semibold text-[#EADBC8] transition-colors cursor-pointer"
                  >
                    Reveal
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {retryBlunderSession.queue &&
                retryBlunderSession.queueIndex !== undefined &&
                retryBlunderSession.queueIndex + 1 <
                  retryBlunderSession.queue.length && (
                  <button
                    type="button"
                    data-testid="retry-next-drill-btn"
                    onClick={handleAdvanceMistakeDrill}
                    className="px-3 py-1 rounded bg-[#1C3829] hover:bg-[#254A36] border border-[#4ADE80]/60 text-[11px] font-bold text-[#F4EFE6] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Next Mistake →
                  </button>
                )}
              {retryBlunderSession.fromRatedDebrief ? (
                <button
                  type="button"
                  data-testid="retry-back-summary-btn"
                  onClick={() => {
                    setRetryBlunderSession(null);
                    setShellState('gameover');
                    document.body.dataset.state = 'gameover';
                  }}
                  className="px-3 py-1 rounded bg-[#C6923A] hover:bg-[#D4A048] text-[11px] font-bold text-[#111815] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Back to Summary
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setRetryBlunderSession(null);
                      setIsGameReviewOpen(true);
                    }}
                    className="px-3 py-1 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-semibold text-[#F4EFE6] transition-colors cursor-pointer"
                  >
                    Review Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setRetryBlunderSession(null)}
                    className="px-3 py-1 rounded bg-[#C6923A] hover:bg-[#D4A048] text-[11px] font-bold text-[#111815] transition-colors cursor-pointer"
                  >
                    Exit Practice
                  </button>
                </>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Pause & Game Over Modals */}
      {!inspectingGameOverBoard && (
        <StatusModal
          shellState={shellState}
          gameState={gameState}
          gameMode={gameMode}
          playerColor={playerColor}
          isRatedJourneyGame={isRatedJourneyGame}
          isScoringRatedMatch={isScoringRatedMatch}
          ratedScoringProgress={ratedScoringProgress}
          ratedMatchSummary={ratedMatchSummary}
          drawAgreementNote={drawAgreementNote}
          onResume={() => setShellState('playing')}
          onNewGame={() =>
            isRatedJourneyGame ? startRatedJourneyMatch() : startNewMatch()
          }
          onReturnToTitle={handleReturnToTitle}
          onInspectBoard={() => {
            setInspectingGameOverBoard(true);
            setShellState('playing');
          }}
          onOpenSavedGames={() => setIsSavedGamesOpen(true)}
          onOpenGameReview={handleOpenGameReview}
          onOpenInReplay={handleOpenCurrentMatchInReplay}
          onNextRatedMatch={() => startRatedJourneyMatch()}
          onOpenJourneyHub={handleOpenJourney}
          onPracticeMistakes={handlePracticeRatedMistakes}
        />
      )}

      {/* Floating Action Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-[#C6923A] text-[#111815] px-4 py-1.5 rounded-full text-xs font-mono font-bold shadow-xl flex items-center gap-1.5 pointer-events-none"
        >
          <span>✓</span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Floating Game Over Inspection Bar */}
      {inspectingGameOverBoard && (
        <aside
          data-testid="inspect-board-banner"
          aria-label="Board Inspection Mode"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 bg-[#121A16]/95 border-2 border-[#C6923A] rounded-xl px-4 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.85)] flex flex-wrap items-center justify-center gap-3 backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C6923A] animate-pulse" />
            <span className="text-xs font-mono font-bold text-[#F4EFE6]">
              Board Inspection Mode
            </span>
            <span className="text-[11px] font-mono text-[#A69F91] hidden sm:inline">
              · Final Position (Move {gameState.fullMoveNumber})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInspectingGameOverBoard(false);
                setShellState('gameover');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#C6923A] hover:bg-[#D4A048] text-xs font-bold text-[#111815] transition-colors cursor-pointer"
            >
              Reopen Summary
            </button>
            <button
              type="button"
              data-testid="inspect-new-game-btn"
              onClick={() =>
                isRatedJourneyGame ? startRatedJourneyMatch() : startNewMatch()
              }
              className="px-3 py-1.5 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#F4EFE6] transition-colors cursor-pointer"
            >
              {isRatedJourneyGame ? 'Next Rated Match [R]' : 'New Game [R]'}
            </button>
            <button
              type="button"
              onClick={() => setIsSavedGamesOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#D6CFC2] hover:text-[#F4EFE6] transition-colors cursor-pointer"
            >
              Save / Slots [S]
            </button>
          </div>
        </aside>
      )}

      {/* Master Games Library & PGN Import Modal */}
      <MasterGamesModal
        isOpen={isMasterGamesOpen}
        onClose={() => setIsMasterGamesOpen(false)}
        onSelectGame={(game) => handleSelectReplayGame(game, 0)}
        importedBatch={importedPgnBatch}
        onUpdateImportedBatch={setImportedPgnBatch}
      />

      {/* Saved Game Sessions Modal */}
      <SavedGamesModal
        isOpen={isSavedGamesOpen}
        onClose={() => setIsSavedGamesOpen(false)}
        currentState={gameState}
        currentGameMode={gameMode}
        currentPlayerColor={playerColor}
        currentEngineProfile={engineProfile}
        currentIsFlipped={isFlipped}
        savedSessions={savedSessions}
        activeSession={activeSession}
        onSaveCurrentSession={handleSaveCurrentSession}
        onLoadSession={handleLoadSession}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
        onClearActiveSession={handleClearActiveSession}
        onImportSession={handleImportSession}
        onOpenInReplay={handleOpenSessionInReplay}
      />
    </div>
  );
}
