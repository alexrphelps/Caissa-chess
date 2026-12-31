import React, { useEffect, useRef, useState } from 'react';
import { calculateMaterialBalance } from '../chess/engine';
import {
  AI_DIFFICULTY_LEVELS,
  describeEngineProfileSummary,
  evaluateBoardWhitePerspective,
  formatEvalScore,
  getDifficultyInfo,
  MAX_ENGINE_ELO,
  MIN_ENGINE_ELO,
} from '../chess/evaluation';
import {
  COACH_ENGINE_RATING_LABEL,
  COACH_KNOB_MAX,
  COACH_KNOB_MIN,
  COACH_KNOB_STEP,
  COACH_PLAYSTYLE_KNOB_META,
  COACH_PLAYSTYLE_PRESETS,
  DEFAULT_COACH_PLAYSTYLE,
  describeCoachPlaystyle,
  isBalancedPlaystyle,
} from '../chess/coachPlaystyle';
import { OpeningAnalysisResult } from '../chess/openingBook';
import { OpeningPrinciplesReport } from '../chess/openingAssistant';
import { RecommendedMove, TacticsAnalysis } from '../chess/tacticsHelper';
import {
  AIDifficulty,
  AIPresetId,
  AISearchResult,
  BoardRotation,
  CoachPlaystyleKnobs,
  CoachPlaystylePresetId,
  CoachPlaystyleProfile,
  Color,
  EngineProfileState,
  GameMode,
  GameState,
  MoveRecord,
  PieceType,
} from '../chess/types';
import {
  BOARD_ROTATIONS,
  describeBoardRotation,
  describePieceOrientation,
  PIECE_ORIENTATION_MODES,
  PieceOrientationMode,
  resolveBoardRotation,
} from '../utils/boardOrientation';
import { ChessPieceSvg, PIECE_NAMES } from './ChessPieceSvg';
import { OpeningPrinciplesHud } from './OpeningPrinciplesHud';

export interface SharedHudProps {
  gameState: GameState;
  gameMode: GameMode;
  playerColor: Color;
  aiDifficulty: AIDifficulty;
  engineProfile?: EngineProfileState;
  lastSearchStats: AISearchResult | null;
  showEngineStats: boolean;
  isFlipped: boolean;
  boardRotation?: BoardRotation;
  isAIThinking: boolean;
  canUndo: boolean;
  isMuted: boolean;
  helperMode: boolean;
  showBoardSuggestions: boolean;
  helperAnalysis: TacticsAnalysis | null;
  openingAnalysis: OpeningAnalysisResult;
  openingPrinciplesReport?: OpeningPrinciplesReport;
  highlightedHelperRank: 1 | 2 | 3 | null;
  previewPly: number | null;
  onPreviewPly: (ply: number | null) => void;
  onSelectDifficulty: (difficulty: AIDifficulty) => void;
  onSelectPreset?: (presetId: Exclude<AIPresetId, 'custom'>) => void;
  onChangeElo?: (elo: number) => void;
  onOpenCustomizer?: () => void;
  onToggleEngineStats: () => void;
  onToggleHelperMode: () => void;
  onToggleBoardSuggestions: () => void;
  onHoverHelperRank: (rank: 1 | 2 | 3 | null) => void;
  onPlayRecommendedMove: (rec: RecommendedMove) => void;
  onNewGame: () => void;
  onFlipBoard: () => void;
  onRotateBoardCW?: () => void;
  onRotateBoardCCW?: () => void;
  onSetBoardRotation?: (rotation: BoardRotation) => void;
  pieceOrientation?: PieceOrientationMode;
  onChangePieceOrientation?: (mode: PieceOrientationMode) => void;
  onTogglePlayAsColor: (color: Color) => void;
  onToggleGameMode: (mode: GameMode) => void;
  onUndoMove: () => void;
  onOpenPause: () => void;
  onReturnToTitle?: () => void;
  onToggleMute: () => void;
  onOpenSavedGames?: () => void;
  onSaveCurrentSession?: () => void;
  savedSessionsCount?: number;
  onOpenPuzzles?: () => void;
  onOpenMasterGames?: () => void;
  replayBranchLabel?: string | null;
  onReturnToOriginalReplay?: () => void;
  onOpenGameReview?: () => void;
  onCopyFen?: () => void;
  onCopyPgn?: () => void;
  onOpenBoardCustomizer?: () => void;
  isCoachPanelOpen?: boolean;
  onToggleCoachPanel?: () => void;
  canOfferDraw?: boolean;
  drawOfferDisabledReason?: string;
  isEvaluatingDrawOffer?: boolean;
  hasIncomingDrawOffer?: boolean;
  onOfferDraw?: () => void;
  ratedJourneyContext?: {
    playerRating: number;
    playerRd: number;
    opponentElo: number;
    undosRemaining: number;
    undosAllowed: number;
    tierName: string;
    onResignMatch: () => void;
    onOpenJourneyHub: () => void;
  } | null;
}

export function getStatusBannerText(
  gameState: GameState,
  isAIThinking: boolean,
  aiDifficulty: AIDifficulty = 'casual',
  engineProfile?: EngineProfileState
): {
  headline: string;
  subline: string;
  tone: 'neutral' | 'check' | 'gameover';
} {
  const activeSide = gameState.turn === 'w' ? 'White' : 'Black';
  const diffInfo = getDifficultyInfo(aiDifficulty);
  const profileSummary = engineProfile
    ? describeEngineProfileSummary(engineProfile)
    : null;
  const thinkingLabel = profileSummary
    ? profileSummary.title
    : diffInfo.shortLabel;
  const thinkingDepth = profileSummary
    ? profileSummary.depthBadge
    : diffInfo.depthLabel;

  switch (gameState.status) {
    case 'checkmate': {
      const winnerSide = gameState.winner === 'w' ? 'White' : 'Black';
      return {
        headline: `Checkmate · ${winnerSide} Wins`,
        subline: `${activeSide} King has no legal escape`,
        tone: 'gameover',
      };
    }
    case 'stalemate':
      return {
        headline: 'Draw by Stalemate',
        subline: `${activeSide} has no legal moves and is not in check`,
        tone: 'gameover',
      };
    case 'draw_insufficient':
      return {
        headline: 'Draw · Insufficient Material',
        subline: 'Neither side has sufficient material to force checkmate',
        tone: 'gameover',
      };
    case 'draw_fifty_move':
      return {
        headline: 'Draw · Fifty-Move Rule',
        subline: '50 consecutive moves without a pawn advance or capture',
        tone: 'gameover',
      };
    case 'draw_seventy_five_move':
      return {
        headline: 'Draw · 75-Move Rule',
        subline: '75 moves without a pawn advance or capture (FIDE Rule 9.6.2)',
        tone: 'gameover',
      };
    case 'draw_repetition':
      return {
        headline: 'Draw · Threefold Repetition',
        subline: 'Exact position repeated three times',
        tone: 'gameover',
      };
    case 'draw_fivefold_repetition':
      return {
        headline: 'Draw · Fivefold Repetition',
        subline: 'Identical position reached 5 times (FIDE Rule 9.6.1)',
        tone: 'gameover',
      };
    case 'draw_agreement':
      return {
        headline: 'Draw by Agreement',
        subline: 'Both players agreed to split the point (½–½)',
        tone: 'gameover',
      };
    case 'playing':
    default: {
      if (gameState.inCheck) {
        return {
          headline: `${activeSide} to Move · CHECK!`,
          subline: isAIThinking
            ? `AI is calculating... (${thinkingLabel})`
            : `${activeSide} King is under attack — must escape or block`,
          tone: 'check',
        };
      }
      return {
        headline: `${activeSide} to Move`,
        subline: isAIThinking
          ? `AI is calculating... (${thinkingLabel} · ${thinkingDepth})`
          : `Move ${gameState.fullMoveNumber} · Standard FIDE Rules`,
        tone: 'neutral',
      };
    }
  }
}

export function pairMoveHistory(moveHistory: MoveRecord[]): {
  turnNumber: number;
  whiteSan?: string;
  blackSan?: string;
}[] {
  const pairedMoves: {
    turnNumber: number;
    whiteSan?: string;
    blackSan?: string;
  }[] = [];
  for (const record of moveHistory) {
    if (record.color === 'w') {
      pairedMoves.push({
        turnNumber: record.turnNumber,
        whiteSan: record.san,
      });
    } else {
      const lastRow = pairedMoves[pairedMoves.length - 1];
      if (
        lastRow &&
        lastRow.turnNumber === record.turnNumber &&
        !lastRow.blackSan
      ) {
        lastRow.blackSan = record.san;
      } else {
        pairedMoves.push({
          turnNumber: record.turnNumber,
          blackSan: record.san,
        });
      }
    }
  }
  return pairedMoves;
}

export function findMovePlyIndex(
  moveHistory: MoveRecord[],
  turnNumber: number,
  color: Color
): number {
  const idx = moveHistory.findIndex(
    (r) => r.turnNumber === turnNumber && r.color === color
  );
  return idx === -1 ? -1 : idx + 1;
}

export function describeTurnDelta(gameState: GameState): {
  badge: string;
  summary: string;
  detail: string;
} {
  const history = gameState.moveHistory;
  if (history.length === 0) {
    return {
      badge: 'Match Start',
      summary: 'Opening position ready — White has the first move',
      detail:
        'Select one of the Top 3 candidate moves below or click any White piece on the board.',
    };
  }

  const last = history[history.length - 1];
  const mover = last.color === 'w' ? 'White' : 'Black';
  const pieceName = PIECE_NAMES[last.move.piece.type];
  const moveNumberPrefix =
    last.color === 'w' ? `${last.turnNumber}.` : `${last.turnNumber}...`;

  let actionDesc = `moved ${pieceName} (${last.move.from} → ${last.move.to})`;
  if (last.move.isCastle === 'K') {
    actionDesc = 'castled kingside (O-O) to secure the King';
  } else if (last.move.isCastle === 'Q') {
    actionDesc = 'castled queenside (O-O-O) and activated the Rook';
  } else if (last.move.captured) {
    const capName = PIECE_NAMES[last.move.captured.type];
    actionDesc = `captured ${capName} on ${last.move.to} with ${pieceName} (${last.move.from} → ${last.move.to})`;
  }

  const checkSuffix = gameState.inCheck
    ? ' — placing the King in CHECK!'
    : '.';

  const prev = history.length >= 2 ? history[history.length - 2] : null;

  return {
    badge: `Last: ${moveNumberPrefix} ${last.san}`,
    summary: `${mover} ${actionDesc}${checkSuffix}`,
    detail: prev
      ? `Previous ply: ${
          prev.color === 'w' ? 'White' : 'Black'
        } played ${prev.san} (${prev.move.from} → ${prev.move.to})`
      : 'First ply completed — evaluate center control and piece development.',
  };
}

/* ============================================================================
 * 1. FULL-WIDTH TOP HEADER BAR
 * Houses Brand, Turn Status Banner, AI Difficulty & Engine Telemetry,
 * Collapsible Move History Popover, Quick Undo, and Consolidated Options Menu
 * ========================================================================== */
export const TopHeaderBar: React.FC<SharedHudProps> = ({
  gameState,
  gameMode,
  playerColor,
  aiDifficulty,
  engineProfile,
  lastSearchStats,
  showEngineStats,
  isFlipped,
  boardRotation,
  isAIThinking,
  canUndo,
  isMuted,
  helperMode,
  showBoardSuggestions,
  previewPly,
  onPreviewPly,
  onSelectDifficulty,
  onSelectPreset,
  onChangeElo,
  onOpenCustomizer,
  onToggleEngineStats,
  onToggleHelperMode,
  onToggleBoardSuggestions,
  onNewGame,
  onFlipBoard,
  onRotateBoardCW,
  onRotateBoardCCW,
  onSetBoardRotation,
  pieceOrientation = 'facing',
  onChangePieceOrientation,
  onTogglePlayAsColor,
  onToggleGameMode,
  onUndoMove,
  onOpenPause,
  onReturnToTitle,
  onToggleMute,
  onOpenSavedGames,
  onSaveCurrentSession,
  savedSessionsCount = 0,
  onOpenPuzzles,
  onOpenMasterGames,
  replayBranchLabel,
  onReturnToOriginalReplay,
  onOpenGameReview,
  onCopyFen,
  onCopyPgn,
  onOpenBoardCustomizer,
  isCoachPanelOpen = true,
  onToggleCoachPanel,
  canOfferDraw = false,
  drawOfferDisabledReason,
  isEvaluatingDrawOffer = false,
  hasIncomingDrawOffer = false,
  onOfferDraw,
  ratedJourneyContext = null,
}) => {
  const [openPopover, setOpenPopover] = useState<'history' | 'options' | null>(
    null
  );
  const [confirmingResign, setConfirmingResign] = useState(false);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);
  const moveListRef = useRef<HTMLDivElement | null>(null);

  const handleSetOpenPopover = (target: 'history' | 'options' | null) => {
    setOpenPopover(target);
    if (target !== 'history') {
      onPreviewPly(null);
    }
  };

  const activeRotation = resolveBoardRotation(boardRotation, isFlipped);
  const activeDiffInfo = getDifficultyInfo(aiDifficulty);
  const profileSummary = engineProfile
    ? describeEngineProfileSummary(engineProfile)
    : null;
  const statusInfo = getStatusBannerText(
    gameState,
    isAIThinking,
    aiDifficulty,
    engineProfile
  );

  const staticEvalFormatted = formatEvalScore(
    evaluateBoardWhitePerspective(
      gameState.board,
      engineProfile ? engineProfile.config : aiDifficulty
    )
  );
  const displayedEval = lastSearchStats
    ? lastSearchStats.formattedScore
    : staticEvalFormatted;
  const displayedDepth = lastSearchStats
    ? `${lastSearchStats.depth}p${
        (lastSearchStats.config?.enableQuiescence ?? aiDifficulty === 'club')
          ? '+Q'
          : ''
      }`
    : profileSummary
    ? profileSummary.depthBadge
    : aiDifficulty === 'club'
    ? '5-6p+Q'
    : activeDiffInfo.depthLabel;
  const displayedNodes = lastSearchStats ? lastSearchStats.nodes : 0;

  const pairedMoves = pairMoveHistory(gameState.moveHistory);
  const latestMove =
    gameState.moveHistory.length > 0
      ? gameState.moveHistory[gameState.moveHistory.length - 1]
      : null;

  // Quick-select items for the top header bar (keeps legacy testids and adds Reactive + Tune)
  const quickHeaderTiers: {
    id: Exclude<AIPresetId, 'custom'>;
    legacyDiff: AIDifficulty;
    label: string;
    eloBadge: string;
    title: string;
  }[] = [
    {
      id: 'novice',
      legacyDiff: 'novice',
      label: 'Novice',
      eloBadge: '600',
      title: 'Beginner (600 Elo) — Shallow 1-ply lookahead',
    },
    {
      id: 'casual',
      legacyDiff: 'casual',
      label: 'Casual',
      eloBadge: '1000',
      title: 'Casual (1000 Elo) — 2-ply lookahead with light human errors',
    },
    {
      id: 'reactive',
      legacyDiff: 'casual',
      label: 'Reactive',
      eloBadge: '1150',
      title:
        'Reactive (1150 Elo) — Smart piece safety & sound trades without deep multi-turn traps',
    },
    {
      id: 'intermediate',
      legacyDiff: 'intermediate',
      label: 'Interm.',
      eloBadge: '1400',
      title: 'Intermediate (1400 Elo) — 3-ply tactical search with Quiescence',
    },
    {
      id: 'club',
      legacyDiff: 'club',
      label: 'GM 3000',
      eloBadge: '3000',
      title: 'Grandmaster (3000+ Elo) — 0x88 PVS + 64MB TT + Aspiration + NMP/LMR/RFP + PeSTO Eval',
    },
  ];

  // Auto-scroll move history when opened or updated
  useEffect(() => {
    if (openPopover === 'history' && moveListRef.current) {
      moveListRef.current.scrollTop = moveListRef.current.scrollHeight;
    }
  }, [openPopover, gameState.moveHistory.length]);

  // Close popovers on outside click and restore live board state
  useEffect(() => {
    if (!openPopover) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(e.target as Node)
      ) {
        setOpenPopover(null);
        onPreviewPly(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [openPopover, onPreviewPly]);

  return (
    <header
      data-testid="top-header-bar"
      className="w-full shrink-0 bg-[#151E19] border-b border-[#293830] px-3 sm:px-5 py-2 z-30"
    >
      <div className="w-full max-w-[1920px] mx-auto flex flex-wrap items-center justify-between gap-2">
        {/* Zone 1: Main Menu Return + Brand Identity */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          {onReturnToTitle && (
            <button
              type="button"
              data-testid="hud-main-menu-btn"
              onClick={onReturnToTitle}
              title="Return to Main Menu"
              aria-label="Return to Main Menu"
              className="h-[38px] px-2.5 rounded-xl border border-[#34463C] bg-[#1C2822] hover:bg-[#26362E] hover:border-[#C6923A]/70 text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span aria-hidden="true">←</span>
              <span>Menu</span>
            </button>
          )}
          <div className="min-w-[108px] max-w-[144px] flex items-center shrink-0 overflow-hidden">
            <div className="min-w-0 w-full">
              <h1
                className="text-sm sm:text-base font-bold tracking-tight text-[#F4EFE6] leading-tight whitespace-nowrap truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                CAÏSSA CHESS
              </h1>
              <p
                data-testid="header-engine-profile-summary"
                className="text-[11px] text-[#A69F91] mt-0.5 whitespace-nowrap truncate"
              >
                {gameMode === 'ai'
                  ? profileSummary && engineProfile
                    ? `${profileSummary.title} · ${engineProfile.config.maxDepth}p${
                        engineProfile.config.enableQuiescence ? '+Q' : ''
                      }`
                    : `${activeDiffInfo.name} · ${activeDiffInfo.depthLabel}`
                  : '2-Player Pass & Play'}
              </p>
            </div>
          </div>
        </div>

        {/* Zone 2: Turn & Status Banner */}
        <div
          data-testid="game-status-banner"
          className={`flex-1 min-w-[172px] max-w-[232px] h-[44px] px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 transition-colors overflow-hidden ${
            statusInfo.tone === 'check'
              ? 'bg-[#3B1818] border-[#EF4444] text-[#FEE2E2]'
              : statusInfo.tone === 'gameover'
              ? 'bg-[#2C2314] border-[#C6923A] text-[#F4EFE6]'
              : 'bg-[#1D2A23] border-[#2F4238] text-[#F4EFE6]'
          }`}
        >
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <span className="text-xs sm:text-sm font-bold tracking-normal whitespace-nowrap truncate">
              {statusInfo.headline}
            </span>
            <p className="text-[11px] text-[#C6BFA8] truncate leading-tight mt-0.5">
              {statusInfo.subline}
            </p>
          </div>

          <div className="shrink-0 text-right">
            {isAIThinking ? (
              <span
                data-testid="ai-thinking-indicator"
                className="text-[11px] font-mono font-semibold text-[#C6923A] animate-pulse whitespace-nowrap block"
              >
                Thinking
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#A69F91] tabular-nums whitespace-nowrap block">
                Move {gameState.fullMoveNumber}
              </span>
            )}
          </div>
        </div>

        {/* Zone 3: Rated Journey Readout OR AI Difficulty, Reactive Preset, Customizer Button & Telemetry Strip */}
        {ratedJourneyContext ? (
          <div
            data-testid="hud-rated-journey-bar"
            className="flex items-center gap-2.5 h-[44px] bg-[#14201A] border border-[#345040] rounded-xl px-3 shrink-0"
          >
            <button
              type="button"
              data-testid="hud-journey-hub-btn"
              onClick={ratedJourneyContext.onOpenJourneyHub}
              title="Open Rated Journey Hub"
              className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#F4EFE6] hover:text-[#4ADE80] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="font-bold text-[#4ADE80]">Rated</span>
              <span className="text-[#4B6356]" aria-hidden="true">·</span>
              <span>
                You <strong className="text-[#F4EFE6]">{ratedJourneyContext.playerRating}</strong>
                <span className="hidden 2xl:inline text-[#8E8779]">
                  {' '}±{ratedJourneyContext.playerRd}
                </span>
              </span>
              <span className="text-[#4B6356]" aria-hidden="true">vs</span>
              <span className="text-[#C6923A] font-bold">
                AI {ratedJourneyContext.opponentElo}
              </span>
            </button>
            <span className="hidden lg:inline text-[11px] font-mono text-[#C6923A] border-l border-[#26362E] pl-2.5 whitespace-nowrap">
              Rated Coach
            </span>
          </div>
        ) : gameMode === 'ai' && (
          <div
            data-testid="hud-difficulty-panel"
            className="hidden xl:flex items-center justify-between gap-2 h-[44px] bg-[#121A16] border border-[#26342C] rounded-xl px-2.5 py-1.5 shrink-0"
          >
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#A69F91] whitespace-nowrap mr-0.5">
                AI:
              </span>
              <div
                role="radiogroup"
                aria-label="In-Game AI Difficulty"
                className="flex items-center gap-0.5"
              >
                {quickHeaderTiers.map((tier) => {
                  const isSelected = engineProfile
                    ? !engineProfile.isCustom && engineProfile.presetId === tier.id
                    : aiDifficulty === tier.legacyDiff && tier.id !== 'reactive';
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={`hud-diff-${tier.id}`}
                      onClick={() => {
                        if (onSelectPreset) {
                          onSelectPreset(tier.id);
                        } else {
                          onSelectDifficulty(tier.legacyDiff);
                        }
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-[#C6923A] text-[#111815] font-bold'
                          : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#212E27]'
                      }`}
                      title={tier.title}
                    >
                      {tier.label}
                    </button>
                  );
                })}
              </div>

              {onOpenCustomizer && (
                <button
                  type="button"
                  data-testid="hud-open-customizer-btn"
                  onClick={onOpenCustomizer}
                  title="Open Granular AI Engine Customizer & Custom Profiles (400–3000 Elo)"
                  className={`ml-1 px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 border ${
                    engineProfile?.isCustom ||
                    engineProfile?.presetId === 'custom' ||
                    engineProfile?.presetId === 'club_1800'
                      ? 'bg-[#C6923A]/20 border-[#C6923A] text-[#C6923A]'
                      : 'bg-[#1B2620] hover:bg-[#25352C] border-[#34463C] text-[#EADBC8]'
                  }`}
                >
                  <span className="tabular-nums">
                    {engineProfile?.elo ?? 1000} Elo
                  </span>
                  <span className="text-[#C6923A]" aria-hidden="true">
                    ⚙
                  </span>
                </button>
              )}
            </div>

            {showEngineStats && (
              <div
                data-testid="engine-telemetry-bar"
                className="hidden 2xl:flex items-center justify-between w-[202px] pl-2 border-l border-[#26342C] text-[11px] font-mono text-[#A69F91] tabular-nums whitespace-nowrap shrink-0"
              >
                <span className="w-[64px] shrink-0">
                  Depth <strong className="text-[#F4EFE6]">{displayedDepth}</strong>
                </span>
                <span className="w-[78px] shrink-0 text-center">
                  Nodes{' '}
                  <strong className="text-[#F4EFE6]">
                    {displayedNodes.toLocaleString()}
                  </strong>
                </span>
                <span className="w-[56px] shrink-0 text-right">
                  Eval{' '}
                  <strong
                    data-testid="engine-eval-score"
                    className={
                      displayedEval.startsWith('+') || displayedEval.startsWith('M')
                        ? 'text-[#4ADE80]'
                        : displayedEval.startsWith('-')
                        ? 'text-[#F87171]'
                        : 'text-[#EADBC8]'
                    }
                  >
                    {displayedEval}
                  </strong>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Zone 4: Right Controls (Moves Popover + Undo + Puzzles + Layout + Saved + Options) */}
        <div
          ref={popoverContainerRef}
          className="relative flex flex-wrap items-center gap-1.5 max-w-full min-w-0"
        >
          {/* Move History Popover Trigger */}
          <button
            type="button"
            data-testid="move-history-toggle"
            aria-expanded={openPopover === 'history'}
            onClick={() =>
              handleSetOpenPopover(openPopover === 'history' ? null : 'history')
            }
            className={`min-w-[104px] sm:min-w-[126px] max-w-[152px] sm:max-w-[168px] h-[44px] px-2.5 sm:px-3 rounded-xl border text-xs font-mono font-medium flex items-center justify-between gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              openPopover === 'history'
                ? 'bg-[#25352C] border-[#C6923A] text-[#F4EFE6]'
                : 'bg-[#1D2A23] hover:bg-[#25352C] border-[#34463C] text-[#D6CFC2] hover:text-[#F4EFE6]'
            }`}
          >
            <div className="flex items-center gap-1 min-w-0 truncate">
              <span className="shrink-0 tabular-nums">
                Moves ({gameState.moveHistory.length})
              </span>
              <span className="text-[#C6923A] font-bold tabular-nums truncate">
                {latestMove
                  ? `· ${latestMove.turnNumber}${
                      latestMove.color === 'w' ? '.' : '...'
                    }${latestMove.san}`
                  : '· Start'}
              </span>
            </div>
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className={`w-3.5 h-3.5 text-[#A69F91] shrink-0 transition-transform duration-150 ${
                openPopover === 'history' ? 'rotate-180' : ''
              }`}
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          {/* Quick Action: Undo Move (with Rated Journey budget counter when active) */}
          <button
            type="button"
            data-testid="quick-undo-button"
            disabled={
              !canUndo ||
              (ratedJourneyContext !== null &&
                ratedJourneyContext.undosRemaining <= 0)
            }
            onClick={onUndoMove}
            title={
              ratedJourneyContext
                ? ratedJourneyContext.undosRemaining > 0
                  ? `Undo Move (${ratedJourneyContext.undosRemaining} of ${ratedJourneyContext.undosAllowed} left) [U]`
                  : 'No Undos remaining in this Rated Match'
                : isAIThinking && canUndo
                ? 'Undo Move (Cancels AI thinking) [U]'
                : 'Undo Move [U]'
            }
            className={`h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isAIThinking && canUndo && (!ratedJourneyContext || ratedJourneyContext.undosRemaining > 0)
                ? 'bg-[#2A2318] hover:bg-[#3B2F1F] border-[#C6923A]/80 text-[#F4EFE6] shadow-[0_0_8px_rgba(198,146,58,0.25)]'
                : 'bg-[#212E27] hover:bg-[#2C3D34] disabled:opacity-40 disabled:pointer-events-none border-[#34463C] text-[#F4EFE6]'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="w-3.5 h-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                d="M9 14L4 9l5-5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M20 20v-7a4 4 0 0 0-4-4H4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="tabular-nums">
              {ratedJourneyContext
                ? `Undo (${ratedJourneyContext.undosRemaining}/${ratedJourneyContext.undosAllowed})`
                : 'Undo'}
            </span>
          </button>

          {/* Quick Action: Offer Draw (½) */}
          {onOfferDraw && gameState.status === 'playing' && (
            <button
              type="button"
              data-testid="hud-offer-draw-btn"
              disabled={!canOfferDraw}
              onClick={onOfferDraw}
              title={
                isEvaluatingDrawOffer
                  ? 'AI is considering your draw offer...'
                  : hasIncomingDrawOffer
                  ? 'Respond to the incoming draw offer below the board'
                  : canOfferDraw
                  ? gameMode === 'ai'
                    ? 'Offer a draw to the AI [D]'
                    : 'Offer a draw to your opponent [D]'
                  : drawOfferDisabledReason ?? 'Draw offer temporarily unavailable'
              }
              aria-label={
                isEvaluatingDrawOffer
                  ? 'Evaluating Draw Offer'
                  : hasIncomingDrawOffer
                  ? 'Draw Offered'
                  : 'Offer Draw'
              }
              className={`h-[44px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                hasIncomingDrawOffer
                  ? 'bg-[#2C2314] border-[#C6923A] text-[#F4EFE6]'
                  : isEvaluatingDrawOffer
                  ? 'bg-[#262015] border-[#C6923A]/75 text-[#EADBC8] animate-pulse'
                  : 'bg-[#212E27] hover:bg-[#2C3D34] hover:border-[#C6923A]/65 disabled:opacity-40 disabled:pointer-events-none border-[#34463C] text-[#EADBC8] hover:text-[#F4EFE6]'
              }`}
            >
              <span
                aria-hidden="true"
                className="font-mono font-bold text-[#C6923A] text-sm leading-none"
              >
                ½
              </span>
              <span>
                {isEvaluatingDrawOffer ? (
                  'Evaluating...'
                ) : hasIncomingDrawOffer ? (
                  'Pending'
                ) : (
                  <>
                    <span className="hidden 2xl:inline">Offer </span>Draw
                  </>
                )}
              </span>
            </button>
          )}

          {/* Rated Journey Inline Two-Step Resign Control */}
          {ratedJourneyContext && gameState.status === 'playing' && (
            !confirmingResign ? (
              <button
                type="button"
                data-testid="rated-resign-btn"
                onClick={() => setConfirmingResign(true)}
                title="Resign Rated Match"
                className="h-[44px] px-3 rounded-xl border bg-[#24191A] hover:bg-[#342022] border-[#5B2B2E] text-xs font-semibold text-[#FCA5A5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Resign
              </button>
            ) : (
              <div className="h-[44px] px-2 rounded-xl border border-[#EF4444]/70 bg-[#2A1516] flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="rated-resign-confirm-btn"
                  onClick={() => {
                    setConfirmingResign(false);
                    ratedJourneyContext.onResignMatch();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#B91C1C] hover:bg-[#DC2626] text-[11px] font-bold text-[#FEF2F2] cursor-pointer whitespace-nowrap"
                >
                  Confirm Resign
                </button>
                <button
                  type="button"
                  data-testid="rated-resign-cancel-btn"
                  onClick={() => setConfirmingResign(false)}
                  className="px-2 py-1.5 rounded-lg bg-[#1F2C25] hover:bg-[#2B3D34] text-[11px] font-medium text-[#D6CFC2] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )
          )}

          {/* Quick Action: Return to Original Replay (when branched from a PGN replay) */}
          {replayBranchLabel && onReturnToOriginalReplay && (
            <button
              type="button"
              data-testid="hud-return-to-replay-btn"
              aria-label="Return to Original Replay"
              onClick={onReturnToOriginalReplay}
              title={`Return to original replay: ${replayBranchLabel}`}
              className="h-[44px] px-2.5 rounded-xl border bg-[#292215] hover:bg-[#382E1C] border-[#C6923A] text-[#F4EFE6] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 text-xs font-semibold whitespace-nowrap"
            >
              <span className="text-[#C6923A]" aria-hidden="true">
                ↩
              </span>
              <span className="2xl:hidden">Replay</span>
              <span className="hidden 2xl:inline">Return to Replay</span>
            </button>
          )}

          {/* Quick Action: Master Games Library & PGN Import */}
          {onOpenMasterGames && (
            <button
              type="button"
              data-testid="hud-master-games-btn"
              aria-label="Master Games Library and PGN Replay"
              onClick={onOpenMasterGames}
              title="Master Games Library & PGN Replay"
              className="w-[44px] h-[44px] rounded-xl border bg-[#212E27] hover:bg-[#2C3D34] border-[#C6923A]/55 hover:border-[#C6923A] text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-[#C6923A]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
            </button>
          )}

          {/* Quick Action: Tactical Puzzles Mode */}
          {onOpenPuzzles && (
            <button
              type="button"
              data-testid="hud-puzzles-btn"
              aria-label="Tactical Puzzles"
              onClick={onOpenPuzzles}
              title="Tactical Puzzles (Adaptive Rush)"
              className="h-[44px] min-w-[44px] px-2.5 rounded-xl border bg-[#162B21] hover:bg-[#1E3B2D] border-emerald-500/50 text-emerald-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 text-xs font-mono font-bold whitespace-nowrap"
            >
              <span aria-hidden="true">⚡</span>
              <span className="hidden md:inline xl:hidden 2xl:inline">
                Puzzles
              </span>
            </button>
          )}

          {/* Restore Coach Panel Pill when Hidden (works for both Tactical Coach and Rated Coach) */}
          {!isCoachPanelOpen && onToggleCoachPanel && (
            <button
              type="button"
              data-testid="hud-restore-coach-btn"
              onClick={onToggleCoachPanel}
              title={
                ratedJourneyContext
                  ? 'Show Non-Spoiler Rated Coach Panel'
                  : 'Show Tactical Coach Panel'
              }
              className="h-[44px] px-3 rounded-xl border bg-[#262015] hover:bg-[#352C1B] border-[#C6923A]/70 text-[#EADBC8] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 text-xs font-semibold whitespace-nowrap"
            >
              <span>{ratedJourneyContext ? 'Show Rated Coach' : 'Show Coach'}</span>
            </button>
          )}

          {/* Quick Action: Board & Workspace Customizer */}
          {onOpenBoardCustomizer && (
            <button
              type="button"
              data-testid="hud-board-customizer-btn"
              aria-label="Customize Board and Layout"
              onClick={onOpenBoardCustomizer}
              title="Customize Board Theme, Size & Coach Layout"
              className="w-[44px] h-[44px] rounded-xl border bg-[#212E27] hover:bg-[#2C3D34] border-[#34463C] hover:border-[#C6923A]/70 text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-[#C6923A]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="14" y1="3" x2="14" y2="21" />
                <line x1="3" y1="12" x2="14" y2="12" />
              </svg>
            </button>
          )}

          {/* Quick Action: Save Current Match / Saved Games Modal [S] */}
          {onOpenSavedGames && (
            <button
              type="button"
              data-testid="hud-saved-games-btn"
              aria-label="Saved Game Sessions"
              onClick={onOpenSavedGames}
              title="Saved Game Sessions & Slots [S]"
              className="w-[44px] h-[44px] rounded-xl border bg-[#212E27] hover:bg-[#2C3D34] border-[#34463C] text-[#F4EFE6] flex items-center justify-center transition-colors cursor-pointer shrink-0 relative"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-[#C6923A]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <polyline points="17 21 17 13 7 13 7 21" />
                <polyline points="7 3 7 8 15 8" />
              </svg>
              {savedSessionsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#C6923A] text-[#111815] text-[9px] font-mono font-bold flex items-center justify-center">
                  {savedSessionsCount}
                </span>
              )}
            </button>
          )}

          {/* Single Consolidated Options Menu Icon Button */}
          <button
            type="button"
            data-testid="options-menu-button"
            aria-label="Game Options"
            aria-expanded={openPopover === 'options'}
            title="Game Options & Controls"
            onClick={() =>
              handleSetOpenPopover(openPopover === 'options' ? null : 'options')
            }
            className={`w-[44px] h-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              openPopover === 'options'
                ? 'bg-[#C6923A] border-[#C6923A] text-[#111815]'
                : 'bg-[#212E27] hover:bg-[#2C3D34] border-[#34463C] text-[#F4EFE6]'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="3" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {/* Anchored Dropdown 1: Move History (SAN) Popover */}
          {openPopover === 'history' && (
            <div
              data-testid="move-history-popover"
              role="dialog"
              aria-label="Move History"
              className="absolute right-0 top-[calc(100%+8px)] w-[320px] sm:w-[360px] bg-[#16201B] border border-[#34463C] rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.75)] overflow-hidden z-50"
            >
              <div className="px-3.5 py-2.5 bg-[#121A16] border-b border-[#26342C] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-[#F4EFE6]">
                    Move History (SAN)
                  </span>
                  <span className="text-[11px] font-mono text-[#A69F91] tabular-nums">
                    · {gameState.moveHistory.length} Plies
                  </span>
                </div>
                {previewPly !== null ? (
                  <button
                    type="button"
                    data-testid="return-to-live-board-btn"
                    onClick={() => onPreviewPly(null)}
                    className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#C6923A]/20 hover:bg-[#C6923A]/30 text-[#C6923A] border border-[#C6923A]/40 transition-colors cursor-pointer"
                  >
                    Return to Live
                  </button>
                ) : (
                  <span className="text-[11px] font-mono text-[#857F72] tabular-nums">
                    50-Move: {Math.floor(gameState.halfMoveClock / 2)}/50
                  </span>
                )}
              </div>

              <div
                ref={moveListRef}
                data-testid="move-history-list"
                className="max-h-[280px] overflow-y-auto p-3 font-mono text-xs space-y-1 tabular-nums"
              >
                {pairedMoves.length === 0 ? (
                  <div className="py-8 text-center text-[#7A7467] text-xs">
                    No moves played yet. Make an opening move on the board.
                  </div>
                ) : (
                  pairedMoves.map((row) => {
                    const whitePlyIndex = findMovePlyIndex(
                      gameState.moveHistory,
                      row.turnNumber,
                      'w'
                    );
                    const blackPlyIndex = findMovePlyIndex(
                      gameState.moveHistory,
                      row.turnNumber,
                      'b'
                    );
                    const isWhiteActive =
                      previewPly !== null && previewPly === whitePlyIndex;
                    const isBlackActive =
                      previewPly !== null && previewPly === blackPlyIndex;

                    return (
                      <div
                        key={row.turnNumber}
                        className="grid grid-cols-7 items-center py-0.5 px-2 rounded odd:bg-[#1B2721] text-[#F4EFE6] gap-1"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (whitePlyIndex !== -1) {
                              onPreviewPly(whitePlyIndex);
                            }
                          }}
                          title={`Preview turn ${row.turnNumber}`}
                          className="col-span-1 text-[#857F72] hover:text-[#C6923A] text-left font-mono text-xs cursor-pointer transition-colors"
                        >
                          {row.turnNumber}.
                        </button>
                        {row.whiteSan ? (
                          <button
                            type="button"
                            data-testid={`history-cell-${row.turnNumber}-w`}
                            onClick={() => {
                              onPreviewPly(whitePlyIndex);
                            }}
                            title={`Preview board after ${row.turnNumber}. ${row.whiteSan}`}
                            className={`col-span-3 py-1 px-2 rounded font-semibold text-left transition-colors cursor-pointer truncate ${
                              isWhiteActive
                                ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
                                : 'hover:bg-[#25352C] text-[#F4EFE6]'
                            }`}
                          >
                            {row.whiteSan}
                          </button>
                        ) : (
                          <span className="col-span-3 px-2 text-[#7A7467]">
                            ...
                          </span>
                        )}
                        {row.blackSan ? (
                          <button
                            type="button"
                            data-testid={`history-cell-${row.turnNumber}-b`}
                            onClick={() => {
                              onPreviewPly(blackPlyIndex);
                            }}
                            title={`Preview board after ${row.turnNumber}... ${row.blackSan}`}
                            className={`col-span-3 py-1 px-2 rounded font-semibold text-left transition-colors cursor-pointer truncate ${
                              isBlackActive
                                ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
                                : 'hover:bg-[#25352C] text-[#C6BFA8]'
                            }`}
                          >
                            {row.blackSan}
                          </button>
                        ) : (
                          <span className="col-span-3 px-2 text-[#7A7467]" />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Anchored Dropdown 2: Consolidated Options & Game Controls Popover */}
          {openPopover === 'options' && (
            <div
              data-testid="options-menu-popover"
              role="dialog"
              aria-label="Game Options Menu"
              className="absolute right-0 top-[calc(100%+8px)] w-[310px] sm:w-[336px] bg-[#16201B] border border-[#34463C] rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-3.5 space-y-3 z-50"
            >
              <div className="flex items-center justify-between border-b border-[#26342C] pb-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#F4EFE6]">
                  Match Options & Controls
                </span>
                <span className="text-[10px] font-mono text-[#A69F91]">
                  Shortcuts Active
                </span>
              </div>

              {/* Section 0: AI Engine Strength & Customizer (when vs. AI, hidden during Rated Journey) */}
              {!ratedJourneyContext && gameMode === 'ai' && engineProfile && (
                <div className="p-2.5 rounded-lg bg-[#121A16] border border-[#26342C] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#A69F91]">
                      AI Rating ({profileSummary?.title})
                    </span>
                    <span className="text-xs font-mono font-bold text-[#C6923A] tabular-nums">
                      {engineProfile.elo} Elo · {profileSummary?.depthBadge}
                    </span>
                  </div>
                  {onChangeElo && (
                    <input
                      type="range"
                      min={MIN_ENGINE_ELO}
                      max={MAX_ENGINE_ELO}
                      step={25}
                      value={engineProfile.elo}
                      data-testid="options-elo-slider"
                      onChange={(e) => onChangeElo(Number(e.target.value))}
                      className="w-full h-1.5 bg-[#25352C] rounded-lg appearance-none cursor-pointer accent-[#C6923A]"
                    />
                  )}
                  {onOpenCustomizer && (
                    <button
                      type="button"
                      data-testid="options-open-customizer-btn"
                      onClick={() => {
                        setOpenPopover(null);
                        onOpenCustomizer();
                      }}
                      className="w-full h-7 px-2.5 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#C6923A]/40 text-[11px] font-semibold text-[#EADBC8] flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>Customize AI Engine & Profiles</span>
                      <span className="text-[10px] font-mono text-[#C6923A]">
                        Tune ⚙
                      </span>
                    </button>
                  )}
                </div>
              )}
              {ratedJourneyContext && (
                <div className="p-2.5 rounded-lg bg-[#13201A] border border-[#2F4A3B] space-y-1">
                  <div className="text-[11px] font-mono font-bold text-[#4ADE80]">
                    Rated Coach · Non-Spoiler Mode
                  </div>
                  <div className="text-[11px] text-[#A69F91] leading-snug">
                    Opponent Elo ({ratedJourneyContext.opponentElo}), best-move
                    arrows, and Eval Bar stay hidden to keep your rating honest.
                    Retrospective mistake notes & Concept Hints remain active.
                  </div>
                </div>
              )}

              {/* Section 1: Board & Match Setup */}
              <div className="space-y-1.5">
                {onOpenBoardCustomizer && (
                  <button
                    type="button"
                    data-testid="options-board-customizer-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenBoardCustomizer();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#242117] hover:bg-[#312C1D] border border-[#C6923A]/50 text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span>Board Theme & Layout Customizer</span>
                    <span className="text-[10px] font-mono text-[#C6923A] font-bold">
                      Customize
                    </span>
                  </button>
                )}

                {onOpenMasterGames && (
                  <button
                    type="button"
                    data-testid="options-master-games-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenMasterGames();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#242117] hover:bg-[#312C1D] border border-[#C6923A]/55 text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span>Master Games & PGN Replay</span>
                    <span className="text-[10px] font-mono text-[#C6923A] font-bold">
                      Library
                    </span>
                  </button>
                )}

                {onOpenPuzzles && (
                  <button
                    type="button"
                    data-testid="options-puzzles-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenPuzzles();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#162B21] hover:bg-[#1E3B2D] border border-emerald-500/50 text-xs font-semibold text-emerald-300 hover:text-emerald-200 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span>⚡</span>
                      <span>Tactical Puzzles Mode</span>
                    </span>
                    <span className="text-[10px] font-mono px-1 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                      Adaptive
                    </span>
                  </button>
                )}

                {onOpenSavedGames && (
                  <button
                    type="button"
                    data-testid="options-saved-games-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenSavedGames();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="text-[#C6923A]">📁</span>
                      <span>Saved Game Sessions</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#C6923A] font-bold">
                      {savedSessionsCount > 0 ? `${savedSessionsCount} Slots` : '[S]'}
                    </span>
                  </button>
                )}

                {onOpenGameReview &&
                  !(ratedJourneyContext && gameState.status === 'playing') && (
                  <button
                    type="button"
                    data-testid="options-game-review-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenGameReview();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#162B21] hover:bg-[#1E3B2D] border border-emerald-500/50 text-xs font-semibold text-emerald-300 hover:text-emerald-200 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span>📊</span>
                      <span>Review Match & Accuracies</span>
                    </span>
                    <span className="text-[10px] font-mono px-1 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                      Report
                    </span>
                  </button>
                )}

                {onCopyFen && (
                  <button
                    type="button"
                    data-testid="options-copy-fen-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onCopyFen();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span>📋</span>
                      <span>Copy Position (FEN)</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#A69F91]">
                      Clip
                    </span>
                  </button>
                )}

                {onCopyPgn && (
                  <button
                    type="button"
                    data-testid="options-copy-pgn-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onCopyPgn();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span>📜</span>
                      <span>Copy Match (PGN)</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#A69F91]">
                      PGN
                    </span>
                  </button>
                )}

                {/* Board Rotation & Perspective Controls */}
                <div className="p-2 rounded-lg bg-[#121A16] border border-[#26342C] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-semibold text-[#EADBC8]">
                      Board Angle
                    </span>
                    <span className="text-[11px] font-mono text-[#C6923A] tabular-nums">
                      {activeRotation}° · {describeBoardRotation(activeRotation)}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {BOARD_ROTATIONS.map((deg) => {
                      const isActive = activeRotation === deg;
                      return (
                        <button
                          key={deg}
                          type="button"
                          data-testid={`options-rotate-${deg}`}
                          aria-pressed={isActive}
                          onClick={() => onSetBoardRotation?.(deg)}
                          className={`h-7 rounded text-[11px] font-mono font-bold border transition-colors cursor-pointer tabular-nums ${
                            isActive
                              ? 'bg-[#C6923A] border-[#C6923A] text-[#111815]'
                              : 'bg-[#1C2822] hover:bg-[#27362E] border-[#34463C] text-[#D6CFC2]'
                          }`}
                        >
                          {deg}°
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="options-rotate-cw-btn"
                      onClick={() => onRotateBoardCW?.()}
                      className="h-7 px-2 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>Rotate +90°</span>
                      <span className="text-[10px] font-mono text-[#A69F91]">
                        [T]
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="options-flip-board-btn"
                      onClick={() => {
                        onFlipBoard();
                      }}
                      className="h-7 px-2 rounded bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>Flip 180°</span>
                      <span className="text-[10px] font-mono text-[#A69F91]">
                        [F]
                      </span>
                    </button>
                  </div>
                  {onChangePieceOrientation && (
                    <div className="pt-1.5 border-t border-[#1F2D25] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-semibold text-[#A69F91] uppercase tracking-wider">
                          Piece Orientation
                        </span>
                        <span className="text-[10px] font-mono text-[#C6923A]">
                          {describePieceOrientation(pieceOrientation)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {PIECE_ORIENTATION_MODES.map((mode) => {
                          const isActive = pieceOrientation === mode;
                          const label =
                            mode === 'facing'
                              ? 'Facing'
                              : mode === 'board'
                              ? 'Board'
                              : 'Upright';
                          return (
                            <button
                              key={mode}
                              type="button"
                              data-testid={`options-piece-orient-${mode}`}
                              aria-pressed={isActive}
                              onClick={() => onChangePieceOrientation(mode)}
                              className={`h-6 rounded text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[#C6923A] border-[#C6923A] text-[#111815]'
                                  : 'bg-[#1C2822] hover:bg-[#27362E] border-[#34463C] text-[#D6CFC2]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {!ratedJourneyContext && (
                  <>
                    <div className="p-2 rounded-lg bg-[#121A16] border border-[#26342C] space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono font-semibold text-[#EADBC8]">
                          Play Side
                        </span>
                        <span className="text-[10px] font-mono text-[#A69F91]">
                          Starts new match
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          data-testid="options-play-white-btn"
                          aria-pressed={playerColor === 'w'}
                          onClick={() => {
                            onTogglePlayAsColor('w');
                            setOpenPopover(null);
                          }}
                          className={`h-7 px-2 rounded text-xs font-semibold border transition-colors cursor-pointer ${
                            playerColor === 'w'
                              ? 'bg-[#EADBC8] border-[#C6923A] text-[#111815] font-bold'
                              : 'bg-[#1C2822] hover:bg-[#27362E] border-[#34463C] text-[#D6CFC2]'
                          }`}
                        >
                          Play White
                        </button>
                        <button
                          type="button"
                          data-testid="options-play-black-btn"
                          aria-pressed={playerColor === 'b'}
                          onClick={() => {
                            onTogglePlayAsColor('b');
                            setOpenPopover(null);
                          }}
                          className={`h-7 px-2 rounded text-xs font-semibold border transition-colors cursor-pointer ${
                            playerColor === 'b'
                              ? 'bg-[#C6923A] border-[#C6923A] text-[#111815] font-bold'
                              : 'bg-[#1C2822] hover:bg-[#27362E] border-[#34463C] text-[#D6CFC2]'
                          }`}
                        >
                          Play Black
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onToggleGameMode(
                          gameMode === 'ai' ? 'pass_and_play' : 'ai'
                        );
                        setOpenPopover(null);
                      }}
                      className="w-full h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>
                        {gameMode === 'ai' ? 'Mode: vs. AI' : 'Mode: 2-Player'}
                      </span>
                      <span className="text-[10px] font-mono text-[#A69F91]">
                        Switch
                      </span>
                    </button>
                  </>
                )}
              </div>

              {/* Section 2: Coach & Telemetry Toggles */}
              <div className="pt-2 border-t border-[#26342C] space-y-1.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={ratedJourneyContext ? false : helperMode}
                  disabled={Boolean(ratedJourneyContext)}
                  onClick={onToggleHelperMode}
                  className="w-full h-8 px-3 rounded-lg bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-45 disabled:pointer-events-none border border-[#34463C] text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span>
                    Helper Mode:{' '}
                    {ratedJourneyContext ? 'LOCKED' : helperMode ? 'ON' : 'OFF'}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold ${
                      !ratedJourneyContext && helperMode
                        ? 'text-[#4ADE80]'
                        : 'text-[#A69F91]'
                    }`}
                  >
                    {ratedJourneyContext ? 'Rated' : '[H]'}
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={ratedJourneyContext ? false : showBoardSuggestions}
                  disabled={Boolean(ratedJourneyContext)}
                  onClick={onToggleBoardSuggestions}
                  className="w-full h-8 px-3 rounded-lg bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-45 disabled:pointer-events-none border border-[#34463C] text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span>
                    Board Suggestions:{' '}
                    {ratedJourneyContext
                      ? 'LOCKED'
                      : showBoardSuggestions
                      ? 'ON'
                      : 'OFF'}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold ${
                      !ratedJourneyContext && showBoardSuggestions
                        ? 'text-[#C6923A]'
                        : 'text-[#A69F91]'
                    }`}
                  >
                    {ratedJourneyContext ? 'Rated' : '[B]'}
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={ratedJourneyContext ? false : showEngineStats}
                  disabled={Boolean(ratedJourneyContext)}
                  data-testid="engine-stats-toggle"
                  onClick={onToggleEngineStats}
                  className="w-full h-8 px-3 rounded-lg bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-45 disabled:pointer-events-none border border-[#34463C] text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span>
                    Engine Stats:{' '}
                    {ratedJourneyContext
                      ? 'LOCKED'
                      : showEngineStats
                      ? 'ON'
                      : 'OFF'}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold ${
                      !ratedJourneyContext && showEngineStats
                        ? 'text-[#C6923A]'
                        : 'text-[#A69F91]'
                    }`}
                  >
                    {ratedJourneyContext
                      ? 'Rated'
                      : showEngineStats
                      ? 'Visible'
                      : 'Hidden'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleMute}
                  className="w-full h-8 px-3 rounded-lg bg-[#1C2822] hover:bg-[#25352C] border border-[#34463C] text-xs font-semibold text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span>{isMuted ? 'Unmute Audio' : 'Mute Audio'}</span>
                  <span className="text-[10px] font-mono text-[#A69F91]">
                    [M]
                  </span>
                </button>
              </div>

              {/* Section 3: Pause, Offer Draw, New Game & Main Menu */}
              <div className="pt-2 border-t border-[#26342C] space-y-2">
                {onOfferDraw && gameState.status === 'playing' && (
                  <button
                    type="button"
                    data-testid="options-offer-draw-btn"
                    disabled={!canOfferDraw}
                    onClick={() => {
                      setOpenPopover(null);
                      onOfferDraw();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2C3D34] disabled:opacity-45 disabled:pointer-events-none border border-[#C6923A]/55 text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="font-mono font-bold text-[#C6923A]">½</span>
                      <span>
                        {isEvaluatingDrawOffer
                          ? 'AI Evaluating Draw...'
                          : hasIncomingDrawOffer
                          ? 'Draw Offer Pending'
                          : 'Offer Draw'}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono text-[#A69F91]">
                      [D]
                    </span>
                  </button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenPause();
                    }}
                    className="h-8 px-3 rounded-lg bg-[#212E27] hover:bg-[#2C3D34] border border-[#34463C] text-xs font-semibold text-[#D6CFC2] hover:text-[#F4EFE6] transition-colors cursor-pointer"
                  >
                    Pause [P]
                  </button>

                  <button
                    type="button"
                    data-testid="options-new-game-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onNewGame();
                    }}
                    className="h-8 px-3 rounded-lg bg-[#C6923A] hover:bg-[#D4A048] text-xs font-bold text-[#111815] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {ratedJourneyContext ? 'Next Rated [R]' : 'New Game [R]'}
                  </button>
                </div>

                {onReturnToTitle && (
                  <button
                    type="button"
                    data-testid="options-main-menu-btn"
                    onClick={() => {
                      setOpenPopover(null);
                      onReturnToTitle();
                    }}
                    className="w-full h-8 px-3 rounded-lg bg-[#1A241F] hover:bg-[#25352C] border border-[#34463C] text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span aria-hidden="true">←</span>
                    <span>Return to Main Menu</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

/* ============================================================================
 * 2. WIDE, THIN WHITE vs. BLACK PLAYER STRIP BELOW THE BOARD
 * Displays Turn Indicator, Check Alert, Captured Pieces, and Material Balance
 * ========================================================================== */
interface PlayerRackSegmentProps {
  color: Color;
  label: string;
  isActiveTurn: boolean;
  isInCheck: boolean;
  capturedPieces: PieceType[];
  capturedPieceColor: Color;
  materialAdvantage: number;
}

const PlayerRackSegment: React.FC<PlayerRackSegmentProps> = ({
  color,
  label,
  isActiveTurn,
  isInCheck,
  capturedPieces,
  capturedPieceColor,
  materialAdvantage,
}) => {
  return (
    <div
      className={`h-[44px] flex items-center justify-between px-3 rounded-lg border transition-colors overflow-hidden ${
        isActiveTurn
          ? 'bg-[#1E2B24] border-[#C6923A] shadow-[0_0_0_1px_rgba(198,146,58,0.25)]'
          : 'bg-[#151F1A] border-[#293830]'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div
          className={`w-6 h-6 rounded flex items-center justify-center shrink-0 border ${
            color === 'w'
              ? 'bg-[#EADBC8] border-[#C6923A] text-[#1A1410]'
              : 'bg-[#1D2125] border-[#525D68] text-[#F4EFE6]'
          }`}
        >
          <span className="text-xs font-bold font-mono">
            {color === 'w' ? 'W' : 'B'}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 leading-tight">
            <span className="text-xs font-semibold text-[#F4EFE6] truncate">
              {label}
            </span>
            {isActiveTurn && (
              <span className="hidden @[380px]/strip:inline text-[10px] font-mono uppercase tracking-wider text-[#C6923A] font-bold shrink-0">
                · Turn
              </span>
            )}
            {isInCheck && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#F87171] font-bold shrink-0">
                · CHECK
              </span>
            )}
          </div>

          <div
            className="flex items-center gap-0.5 h-3.5 mt-0.5 overflow-hidden"
            aria-label={`Pieces captured by ${color === 'w' ? 'White' : 'Black'}`}
          >
            {capturedPieces.length === 0 ? (
              <span className="text-[10px] text-[#7A7467] font-mono leading-none truncate">
                No captures
              </span>
            ) : (
              capturedPieces.map((pt, i) => (
                <div
                  key={`${pt}-${i}`}
                  className="w-3.5 h-3.5 -ml-0.5 first:ml-0 shrink-0"
                >
                  <ChessPieceSvg type={pt} color={capturedPieceColor} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 pl-2 text-right">
        {materialAdvantage > 0 ? (
          <span className="text-xs font-mono font-bold text-[#C6923A] tabular-nums">
            +{materialAdvantage}
          </span>
        ) : (
          <span className="text-[11px] font-mono text-[#7A7467] tabular-nums">
            Even
          </span>
        )}
      </div>
    </div>
  );
};

export interface UnderBoardPlayerStripProps {
  gameState: GameState;
  gameMode: GameMode;
  playerColor: Color;
  aiDifficulty: AIDifficulty;
  engineProfile?: EngineProfileState;
  boardRotation?: BoardRotation;
  previewPly?: number | null;
  totalPlies?: number;
  frameWidthPx?: number;
  onPreviewPly?: (ply: number | null) => void;
  onRotateBoardCW?: () => void;
  onRotateBoardCCW?: () => void;
  onFlipBoard?: () => void;
  onCopyFen?: () => void;
  onCopyPgn?: () => void;
  onOpenGameReview?: () => void;
}

export const UnderBoardPlayerStrip: React.FC<UnderBoardPlayerStripProps> = ({
  gameState,
  gameMode,
  playerColor,
  aiDifficulty,
  engineProfile,
  boardRotation = 0,
  previewPly = null,
  totalPlies = 0,
  frameWidthPx,
  onPreviewPly,
  onRotateBoardCW,
  onRotateBoardCCW,
  onFlipBoard,
  onCopyFen,
  onCopyPgn,
  onOpenGameReview,
}) => {
  const material = calculateMaterialBalance(gameState.board);
  const whiteAdvantage = Math.max(0, material.diff);
  const blackAdvantage = Math.max(0, -material.diff);
  const activeDiffInfo = getDifficultyInfo(aiDifficulty);
  const profileSummary = engineProfile
    ? describeEngineProfileSummary(engineProfile)
    : null;
  const aiBadge = profileSummary
    ? `${profileSummary.title}`
    : activeDiffInfo.name;

  const isCompactStrip =
    typeof frameWidthPx === 'number' && frameWidthPx < 460;

  const whiteLabel =
    gameMode === 'ai'
      ? playerColor === 'w'
        ? isCompactStrip
          ? 'White'
          : 'White (You)'
        : isCompactStrip
        ? 'White (AI)'
        : `White (AI · ${aiBadge})`
      : 'White';

  const blackLabel =
    gameMode === 'ai'
      ? playerColor === 'b'
        ? isCompactStrip
          ? 'Black'
          : 'Black (You)'
        : isCompactStrip
        ? 'Black (AI)'
        : `Black (AI · ${aiBadge})`
      : 'Black';

  const isScrubbing = previewPly !== null;
  const currentPly = isScrubbing ? previewPly : totalPlies;
  const canGoBack = currentPly > 0;
  const canGoForward = isScrubbing;

  const isSideways = boardRotation === 90 || boardRotation === 270;
  const whiteSideHint =
    boardRotation === 90
      ? isCompactStrip
        ? ' · L'
        : ' · Left'
      : boardRotation === 270
      ? isCompactStrip
        ? ' · R'
        : ' · Right'
      : '';
  const blackSideHint =
    boardRotation === 90
      ? isCompactStrip
        ? ' · R'
        : ' · Right'
      : boardRotation === 270
      ? isCompactStrip
        ? ' · L'
        : ' · Left'
      : '';

  const whiteRack = (
    <PlayerRackSegment
      key="rack-w"
      color="w"
      label={`${whiteLabel}${whiteSideHint}`}
      isActiveTurn={gameState.status === 'playing' && gameState.turn === 'w'}
      isInCheck={gameState.inCheck && gameState.turn === 'w'}
      capturedPieces={gameState.capturedByWhite}
      capturedPieceColor="b"
      materialAdvantage={whiteAdvantage}
    />
  );

  const blackRack = (
    <PlayerRackSegment
      key="rack-b"
      color="b"
      label={`${blackLabel}${blackSideHint}`}
      isActiveTurn={gameState.status === 'playing' && gameState.turn === 'b'}
      isInCheck={gameState.inCheck && gameState.turn === 'b'}
      capturedPieces={gameState.capturedByBlack}
      capturedPieceColor="w"
      materialAdvantage={blackAdvantage}
    />
  );

  return (
    <div
      data-testid="under-board-player-strip"
      style={
        frameWidthPx
          ? {
              width: `${frameWidthPx}px`,
              maxWidth: '100%',
              containerType: 'inline-size',
            }
          : { containerType: 'inline-size' }
      }
      className="@container/strip w-full flex flex-col gap-2 shrink-0 select-none"
    >
      <div className="w-full grid grid-cols-1 @[340px]/strip:grid-cols-2 gap-2">
        {boardRotation === 270 ? (
          <>
            {blackRack}
            {whiteRack}
          </>
        ) : (
          <>
            {whiteRack}
            {blackRack}
          </>
        )}
      </div>

      {/* Under-Board Move Scrubbing & FEN Export Toolbar */}
      <div
        data-testid="under-board-playback-toolbar"
        className="min-h-9 px-2.5 py-1 rounded-lg bg-[#141E19] border border-[#26372E] flex flex-wrap items-center justify-between gap-1.5 text-xs font-mono"
      >
        {/* Playback Scrubbing Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="First Move (Home)"
            aria-label="First Move"
            disabled={!canGoBack || !onPreviewPly}
            onClick={() => onPreviewPly?.(0)}
            className="w-7 h-7 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-35 disabled:hover:bg-[#1C2822] text-[#EADBC8] transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            |◀
          </button>
          <button
            type="button"
            title="Previous Move (Arrow Left)"
            aria-label="Previous Move"
            disabled={!canGoBack || !onPreviewPly}
            onClick={() => {
              if (onPreviewPly) {
                const next = Math.max(0, currentPly - 1);
                onPreviewPly(next);
              }
            }}
            className="w-7 h-7 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-35 disabled:hover:bg-[#1C2822] text-[#EADBC8] transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            ◀
          </button>
          <button
            type="button"
            title="Next Move (Arrow Right)"
            aria-label="Next Move"
            disabled={!canGoForward || !onPreviewPly}
            onClick={() => {
              if (onPreviewPly) {
                const next = currentPly + 1;
                onPreviewPly(next >= totalPlies ? null : next);
              }
            }}
            className="w-7 h-7 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-35 disabled:hover:bg-[#1C2822] text-[#EADBC8] transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            ▶
          </button>
          <button
            type="button"
            title="Live Board (End)"
            aria-label="Live Board"
            disabled={!isScrubbing || !onPreviewPly}
            onClick={() => onPreviewPly?.(null)}
            className="w-7 h-7 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#25352C] disabled:opacity-35 disabled:hover:bg-[#1C2822] text-[#EADBC8] transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            ▶|
          </button>
        </div>

        {/* Current Status / Ply Indicator */}
        <div className="flex items-center gap-1.5 text-[11px] min-w-0 truncate tabular-nums">
          {isScrubbing ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[#C6923A] font-bold">
                Ply {previewPly}/{totalPlies}
              </span>
              <button
                type="button"
                onClick={() => onPreviewPly?.(null)}
                className="px-1.5 py-0.5 rounded bg-[#C6923A]/20 hover:bg-[#C6923A]/30 text-[#C6923A] text-[10px] uppercase font-bold cursor-pointer"
              >
                Live
              </button>
            </div>
          ) : (
            <span className="text-[#857F72] truncate">
              <span className="hidden @[490px]/strip:inline">
                Live Board · Move {gameState.fullMoveNumber} ({totalPlies}{' '}
                {totalPlies === 1 ? 'ply' : 'plies'})
              </span>
              <span className="@[490px]/strip:hidden">
                Move {gameState.fullMoveNumber} ({totalPlies}p)
              </span>
            </span>
          )}
        </div>

        {/* Action Buttons: 90° Board Rotation, FEN, PGN, Review */}
        <div className="flex items-center gap-1 shrink-0">
          {(onRotateBoardCW || onRotateBoardCCW) && (
            <div
              role="group"
              aria-label="Board rotation controls"
              className="inline-flex items-center rounded bg-[#101713] border border-[#2C3E34] p-0.5 gap-0.5"
            >
              {onRotateBoardCCW && (
                <button
                  type="button"
                  data-testid="strip-rotate-ccw-btn"
                  aria-label="Rotate board 90 degrees counter-clockwise"
                  title="Rotate Board 90° Left (Shift+T)"
                  onClick={onRotateBoardCCW}
                  className="w-6 h-6 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#283830] text-[#EADBC8] hover:text-[#C6923A] transition-colors cursor-pointer"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                data-testid="strip-board-angle-btn"
                aria-label={`Board angle ${boardRotation} degrees (${describeBoardRotation(
                  boardRotation
                )}). Click to flip 180 degrees`}
                title={`Angle: ${boardRotation}° (${describeBoardRotation(
                  boardRotation
                )}) · Click to Flip 180° (F)`}
                onClick={onFlipBoard}
                className={`h-6 px-1.5 rounded text-[10px] font-mono font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                  isSideways
                    ? 'bg-[#C6923A]/20 text-[#C6923A] hover:bg-[#C6923A]/30'
                    : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#1C2822]'
                }`}
              >
                {boardRotation}°
              </button>
              {onRotateBoardCW && (
                <button
                  type="button"
                  data-testid="strip-rotate-cw-btn"
                  aria-label="Rotate board 90 degrees clockwise"
                  title="Rotate Board 90° Right (T)"
                  onClick={onRotateBoardCW}
                  className="w-6 h-6 rounded flex items-center justify-center bg-[#1C2822] hover:bg-[#283830] text-[#EADBC8] hover:text-[#C6923A] transition-colors cursor-pointer"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                    <path d="M21 3v5h-5" />
                  </svg>
                </button>
              )}
            </div>
          )}

          {onCopyFen && (
            <button
              type="button"
              data-testid="strip-copy-fen-btn"
              title="Copy current board position as FEN string"
              onClick={onCopyFen}
              className="px-1.5 @[420px]/strip:px-2 py-1 rounded bg-[#1C2822] hover:bg-[#283830] border border-[#34463C] text-[11px] font-mono text-[#D6CFC2] hover:text-[#F4EFE6] flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span className="text-[#C6923A]">📋</span>
              <span className="hidden @[420px]/strip:inline">FEN</span>
            </button>
          )}

          {onCopyPgn && (
            <button
              type="button"
              data-testid="strip-copy-pgn-btn"
              title="Copy match notation as PGN string"
              onClick={onCopyPgn}
              className="px-1.5 @[420px]/strip:px-2 py-1 rounded bg-[#1C2822] hover:bg-[#283830] border border-[#34463C] text-[11px] font-mono text-[#D6CFC2] hover:text-[#F4EFE6] flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span className="text-[#C6923A]">📜</span>
              <span className="hidden @[420px]/strip:inline">PGN</span>
            </button>
          )}

          {onOpenGameReview && (
            <button
              type="button"
              data-testid="strip-review-btn"
              title="Open full game review & move accuracy breakdown"
              onClick={onOpenGameReview}
              className="px-2 @[420px]/strip:px-2.5 py-1 rounded bg-[#162B21] hover:bg-[#1E3B2D] border border-emerald-500/50 text-[11px] font-bold font-mono text-emerald-300 hover:text-emerald-200 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>📊</span>
              <span className="hidden @[360px]/strip:inline">Review</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. SPACIOUS TABBED TACTICAL COACH STUDIO (RIGHT PANEL)
 * Separates At-a-Glance Live Tactics from Pause-and-Learn Study & Opening Book
 * ========================================================================== */
function formatSignedPawns(cp: number): string {
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export const TacticalCoachPanel: React.FC<{
  gameState: GameState;
  helperMode: boolean;
  showBoardSuggestions: boolean;
  helperAnalysis: TacticsAnalysis | null;
  isCoachDeepening?: boolean;
  isCoachBoosting?: boolean;
  isCoachBoosted?: boolean;
  onBoostCoachAnalysis?: () => void;
  openingAnalysis: OpeningAnalysisResult;
  openingPrinciplesReport?: OpeningPrinciplesReport;
  highlightedHelperRank: 1 | 2 | 3 | null;
  playerColor?: Color;
  panelWidthPx?: number;
  isDesktopSplit?: boolean;
  coachPlaystyle?: CoachPlaystyleProfile;
  onSelectCoachPlaystylePreset?: (
    presetId: Exclude<CoachPlaystylePresetId, 'custom'>
  ) => void;
  onChangeCoachPlaystyleKnob?: (
    key: keyof CoachPlaystyleKnobs,
    value: number
  ) => void;
  onResetCoachPlaystyle?: () => void;
  onToggleHelperMode: () => void;
  onToggleBoardSuggestions: () => void;
  onHoverHelperRank: (rank: 1 | 2 | 3 | null) => void;
  onPlayRecommendedMove: (rec: RecommendedMove) => void;
  onHidePanel?: () => void;
}> = ({
  gameState,
  helperMode,
  showBoardSuggestions,
  helperAnalysis,
  isCoachDeepening = false,
  isCoachBoosting = false,
  isCoachBoosted = false,
  onBoostCoachAnalysis,
  openingAnalysis,
  openingPrinciplesReport,
  highlightedHelperRank,
  playerColor = 'w',
  panelWidthPx,
  isDesktopSplit = false,
  coachPlaystyle = DEFAULT_COACH_PLAYSTYLE,
  onSelectCoachPlaystylePreset,
  onChangeCoachPlaystyleKnob,
  onResetCoachPlaystyle,
  onToggleHelperMode,
  onToggleBoardSuggestions,
  onHoverHelperRank,
  onPlayRecommendedMove,
  onHidePanel,
}) => {
  const [activeTab, setActiveTab] = useState<
    'tactics' | 'style' | 'principles' | 'opening'
  >('tactics');

  const playstyleInfo = describeCoachPlaystyle(coachPlaystyle);
  const isDefaultStyle = isBalancedPlaystyle(coachPlaystyle);

  // Preserve last valid analysis during AI calculation so the Coach Studio never collapses or flickers
  const cachedAnalysisRef = useRef<TacticsAnalysis | null>(null);
  if (helperAnalysis) {
    cachedAnalysisRef.current = helperAnalysis;
  }
  const displayAnalysis = helperAnalysis ?? cachedAnalysisRef.current;

  const threatsList = displayAnalysis
    ? Array.from(displayAnalysis.threatenedPieces.values())
    : [];
  const criticalThreats = threatsList.filter((t) => t.level === 'critical');
  const highThreats = threatsList.filter((t) => t.level === 'high');

  const activeCoachRec: RecommendedMove | undefined =
    displayAnalysis?.topMoves.find(
      (m) => m.rank === (highlightedHelperRank ?? 1)
    ) ?? displayAnalysis?.topMoves[0];

  const opponentThreat = displayAnalysis?.opponentThreat ?? null;
  const turnDelta = describeTurnDelta(gameState);
  const isMiddlegamePhase = openingAnalysis.phase === 'middlegame_plan';
  const breakdown = displayAnalysis?.evalBreakdown;

  return (
    <aside
      data-testid="helper-mode-panel"
      data-panel-width={panelWidthPx ?? undefined}
      style={{
        containerType: 'inline-size',
        ...(isDesktopSplit && panelWidthPx
          ? {
              width: `${panelWidthPx}px`,
              flex: `0 0 ${panelWidthPx}px`,
            }
          : {}),
      }}
      className={`@container/coach w-full min-w-0 min-h-0 flex flex-col bg-[#16201B] border border-[#2C3A33] rounded-xl p-3.5 @[420px]/coach:p-4 @[520px]/coach:p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] gap-2.5 @[420px]/coach:gap-3 overflow-y-auto overflow-x-hidden ${
        isDesktopSplit ? 'h-full' : ''
      }`}
    >
      {/* Top Row: Coach Title, Deep Engine Badge & Helper Mode + Board Suggestions Switches */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#26342C] pb-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
          <h2
            className="text-base @[420px]/coach:text-lg font-bold tracking-tight text-[#F4EFE6] whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Tactical Coach
          </h2>
          {helperMode && displayAnalysis && (
            <span
              data-testid="coach-engine-depth-badge"
              data-deepening={isCoachDeepening || isCoachBoosting ? 'true' : 'false'}
              data-boosted={isCoachBoosted ? 'true' : 'false'}
              className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold whitespace-nowrap tabular-nums ${
                isCoachBoosting
                  ? 'text-[#38BDF8]'
                  : isCoachDeepening
                  ? 'text-[#EAB308]'
                  : isCoachBoosted
                  ? 'text-[#4ADE80]'
                  : 'text-[#C6923A]'
              }`}
              title={`${
                displayAnalysis.engineRatingLabel || COACH_ENGINE_RATING_LABEL
              } 0x88 Focused PVS + 64 MB Zobrist TT + NMP + LMR + Quiescence (${displayAnalysis.searchNodes.toLocaleString()} nodes, ${displayAnalysis.ttHits.toLocaleString()} TT hits in ${displayAnalysis.elapsedMs}ms · Phase ${displayAnalysis.evalBreakdown.gamePhase}/24)`}
            >
              {(isCoachDeepening || isCoachBoosting) && (
                <span
                  aria-hidden="true"
                  className={`inline-block w-1.5 h-1.5 rounded-full animate-pulse ${
                    isCoachBoosting ? 'bg-[#38BDF8]' : 'bg-[#EAB308]'
                  }`}
                />
              )}
              {isCoachBoosting
                ? `Boosting… ${displayAnalysis.searchDepth}p+Q`
                : isCoachDeepening
                ? `Refining… ${displayAnalysis.searchDepth}p+Q`
                : isCoachBoosted
                ? `· 3200+ Boost · ${displayAnalysis.searchDepth}p+Q`
                : `· ${displayAnalysis.engineRatingLabel || COACH_ENGINE_RATING_LABEL} · ${displayAnalysis.searchDepth}p+Q`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <button
            type="button"
            role="switch"
            aria-checked={helperMode}
            data-testid="helper-mode-toggle"
            onClick={onToggleHelperMode}
            className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
              helperMode
                ? 'bg-[#16A34A]/20 border-[#22C55E] text-[#4ADE80]'
                : 'bg-[#1D2822] border-[#34463C] text-[#A69F91] hover:text-[#F4EFE6]'
            }`}
          >
            Helper: {helperMode ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={showBoardSuggestions}
            data-testid="board-suggestions-toggle"
            onClick={onToggleBoardSuggestions}
            title="Show or hide move suggestion arrows and badges on the chessboard"
            className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
              !helperMode
                ? 'bg-[#17201B] border-[#26342C] text-[#6E6A5F]'
                : showBoardSuggestions
                ? 'bg-[#C6923A]/20 border-[#C6923A] text-[#F4EFE6]'
                : 'bg-[#1D2822] border-[#34463C] text-[#A69F91] hover:text-[#F4EFE6]'
            }`}
          >
            Arrows: {showBoardSuggestions ? 'ON' : 'OFF'}
          </button>

          {onHidePanel && (
            <button
              type="button"
              data-testid="hide-coach-panel-btn"
              aria-label="Hide Tactical Coach panel to maximize chessboard"
              title="Hide Coach Panel (Maximize Chessboard)"
              onClick={onHidePanel}
              className="w-7 h-7 rounded-lg bg-[#1D2822] hover:bg-[#27362E] border border-[#34463C] text-[#A69F91] hover:text-[#F4EFE6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className="w-3.5 h-3.5"
              >
                <path
                  fillRule="evenodd"
                  d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Turn Delta + Live Opponent Threat Predictor Strip */}
      <div
        data-testid="coach-what-changed-banner"
        className="bg-[#121A16] border border-[#26342C] rounded-xl px-3 py-2 shrink-0 space-y-1 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs font-mono">
          <span className="font-bold text-[#C6923A]">{turnDelta.badge}</span>
          <span className="text-[11px] text-[#857F72] tabular-nums">
            {helperMode && displayAnalysis
              ? `${displayAnalysis.evalBreakdown.phaseLabel} · ${displayAnalysis.searchNodes.toLocaleString()}n (${displayAnalysis.ttHits.toLocaleString()} TT)`
              : 'What Changed This Turn'}
          </span>
        </div>
        <p className="text-xs @[420px]/coach:text-sm font-semibold text-[#F4EFE6] leading-snug break-words">
          {turnDelta.summary}
        </p>
        {helperMode && opponentThreat ? (
          <div
            data-testid="coach-opponent-threat"
            data-threat-severity={opponentThreat.severity}
            className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-0.5 text-xs font-mono"
          >
            <span
              className={`min-w-0 break-words font-semibold ${
                opponentThreat.severity === 'critical'
                  ? 'text-[#F87171]'
                  : opponentThreat.severity === 'high'
                  ? 'text-[#FBBF24]'
                  : 'text-[#A69F91]'
              }`}
              title={
                opponentThreat.continuationLine
                  ? `${opponentThreat.detail} (Threat line: ${opponentThreat.continuationLine})`
                  : opponentThreat.detail
              }
            >
              {opponentThreat.headline}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#857F72] shrink-0">
              {opponentThreat.severity === 'critical'
                ? 'Counter Now'
                : opponentThreat.severity === 'high'
                ? 'Watch Reply'
                : 'Next Plan'}
            </span>
          </div>
        ) : (
          <p className="text-xs text-[#A69F91] leading-snug break-words">
            {turnDelta.detail}
          </p>
        )}
      </div>

      {/* Tabbed Navigation: Live Tactics, Playstyle Tuning, Opening Principles & ECO Book */}
      <div
        role="tablist"
        aria-label="Coach Study Views"
        className="grid grid-cols-4 gap-1 p-1 bg-[#121A16] border border-[#24332B] rounded-xl shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tactics'}
          data-testid="coach-tab-tactics"
          onClick={() => setActiveTab('tactics')}
          className={`py-1.5 px-1 @[520px]/coach:py-2 @[520px]/coach:px-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 min-w-0 ${
            activeTab === 'tactics'
              ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
              : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#1B2721]'
          }`}
        >
          <span className="whitespace-nowrap">Tactics</span>
          <span
            className={`text-[10px] font-mono whitespace-nowrap ${
              activeTab === 'tactics' ? 'text-[#111815]/80' : 'text-[#857F72]'
            }`}
          >
            Top 3
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'style'}
          data-testid="coach-tab-style"
          onClick={() => setActiveTab('style')}
          className={`py-1.5 px-1 @[520px]/coach:py-2 @[520px]/coach:px-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 min-w-0 ${
            activeTab === 'style'
              ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
              : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#1B2721]'
          }`}
        >
          <span className="whitespace-nowrap">Style</span>
          <span
            className={`text-[10px] font-mono truncate max-w-full ${
              activeTab === 'style'
                ? 'text-[#111815]/85 font-bold'
                : playstyleInfo.isCustomized
                ? 'text-[#C6923A] font-semibold'
                : 'text-[#857F72]'
            }`}
          >
            {playstyleInfo.shortTag}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'principles'}
          data-testid="coach-tab-principles"
          onClick={() => setActiveTab('principles')}
          className={`py-1.5 px-1 @[520px]/coach:py-2 @[520px]/coach:px-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 min-w-0 ${
            activeTab === 'principles'
              ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
              : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#1B2721]'
          }`}
        >
          <span className="whitespace-nowrap">Principles</span>
          <span
            className={`text-[10px] font-mono font-bold truncate max-w-full ${
              activeTab === 'principles'
                ? 'text-[#111815]/90'
                : 'text-[#22C55E]'
            }`}
          >
            {openingPrinciplesReport?.grade ?? 'Guide'}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'opening'}
          data-testid="coach-tab-opening"
          onClick={() => setActiveTab('opening')}
          className={`py-1.5 px-1 @[520px]/coach:py-2 @[520px]/coach:px-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 min-w-0 ${
            activeTab === 'opening'
              ? 'bg-[#C6923A] text-[#111815] font-bold shadow-xs'
              : 'text-[#C6BFA8] hover:text-[#F4EFE6] hover:bg-[#1B2721]'
          }`}
        >
          <span className="whitespace-nowrap">ECO Book</span>
          <span
            className={`text-[10px] font-mono whitespace-nowrap ${
              activeTab === 'opening' ? 'text-[#111815]/80' : 'text-[#857F72]'
            }`}
          >
            {openingAnalysis.eco}
          </span>
        </button>
      </div>

      {!helperMode ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-5 bg-[#121A16] border border-[#24332B] rounded-xl space-y-3">
          <p className="text-sm font-semibold text-[#F4EFE6]">
            Helper Mode is Currently Off
          </p>
          <p className="text-xs text-[#A69F91] max-w-sm leading-relaxed">
            You are playing in standard tournament view without board arrows or
            move recommendations. Press <kbd className="font-mono text-[#EADBC8]">[H]</kbd> or
            click below whenever you want live coaching.
          </p>
          <button
            type="button"
            onClick={onToggleHelperMode}
            className="px-4 py-2 rounded-lg bg-[#C6923A] hover:bg-[#D4A048] text-xs font-bold text-[#111815] transition-colors cursor-pointer"
          >
            Enable Tactical Coach
          </button>
        </div>
      ) : activeTab === 'tactics' ? (
        /* ====================================================================
         * TAB 1: LIVE TACTICS (AT-A-GLANCE TOP MOVES + PAUSE-AND-LEARN BOX)
         * ================================================================== */
        <div
          className={`flex-1 min-h-0 flex flex-col justify-between gap-2.5 transition-opacity duration-150 ${
            !helperAnalysis ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {/* Opening Milestone Quick Link Banner (Active during first 12 moves) */}
          {openingPrinciplesReport && gameState.fullMoveNumber <= 12 && (
            <button
              type="button"
              data-testid="coach-opening-milestone-pill"
              onClick={() => setActiveTab('principles')}
              className="w-full px-3 py-1.5 rounded-lg bg-[#141D18] hover:bg-[#1A2620] border border-[#273B2F] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs transition-colors cursor-pointer shrink-0 text-left"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[#C6923A] text-xs font-bold">
                  ♔ Opening Milestone:
                </span>
                <span className="font-mono text-emerald-400 font-bold tabular-nums">
                  Grade {openingPrinciplesReport.grade} (
                  {openingPrinciplesReport.overallScore}%)
                </span>
              </div>
              <span className="text-xs text-[#C6923A] font-semibold hover:underline shrink-0">
                Milestones →
              </span>
            </button>
          )}

          {/* Active Playstyle Bias Strip (visible whenever user has tuned away from Balanced) */}
          {playstyleInfo.isCustomized && (
            <button
              type="button"
              data-testid="coach-active-style-strip"
              onClick={() => setActiveTab('style')}
              className="w-full px-3 py-1.5 rounded-lg bg-[#141D18] hover:bg-[#1A2620] border border-[#2F3E34] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs transition-colors cursor-pointer shrink-0 text-left"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="text-[#C6923A] font-semibold">
                  Style: {playstyleInfo.label}
                </span>
                <span className="font-mono text-[11px] text-[#A69F91] tabular-nums">
                  {playstyleInfo.focusSummary}
                </span>
              </div>
              <span className="text-xs font-mono text-[#C6923A] font-semibold shrink-0">
                Tune →
              </span>
            </button>
          )}

          {/* Section A: At a Glance — Top 3 Recommended Moves with Deep Eval & Win% */}
          <div className="space-y-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono text-[#A69F91]">
              <span>MULTI-PV CANDIDATES (EVAL · WIN%)</span>
              <div className="flex items-center gap-2 shrink-0">
                {onBoostCoachAnalysis && helperAnalysis && (
                  <button
                    type="button"
                    data-testid="coach-go-deeper-btn"
                    aria-label="Run extended Grandmaster deep search on this position"
                    disabled={isCoachDeepening || isCoachBoosting || isCoachBoosted}
                    onClick={onBoostCoachAnalysis}
                    title={
                      isCoachBoosted
                        ? 'Extended 4.2s Grandmaster boost already complete for this position'
                        : 'Run an extended 4.2s Grandmaster search reusing the 64 MB hash table'
                    }
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border transition-colors whitespace-nowrap ${
                      isCoachBoosting
                        ? 'bg-[#0EA5E9]/20 border-[#38BDF8]/60 text-[#7DD3FC] cursor-wait'
                        : isCoachBoosted
                        ? 'bg-[#16A34A]/15 border-[#22C55E]/40 text-[#4ADE80] cursor-default'
                        : isCoachDeepening
                        ? 'bg-[#17201B] border-[#26342C] text-[#6E6A5F] cursor-not-allowed'
                        : 'bg-[#1D2A22] hover:bg-[#26392E] border-[#C6923A]/60 text-[#F4EFE6] cursor-pointer'
                    }`}
                  >
                    {isCoachBoosting
                      ? 'Boosting…'
                      : isCoachBoosted
                      ? 'Deepened ✓'
                      : 'Go Deeper'}
                  </button>
                )}
                <span className="text-[#857F72] hidden @[420px]/coach:inline">
                  Hover · Click play
                </span>
              </div>
            </div>

            <div
              data-testid="helper-recommendations-list"
              className="space-y-1.5"
            >
              {([1, 2, 3] as const).map((rank) => {
                const rec = displayAnalysis?.topMoves.find(
                  (m) => m.rank === rank
                );
                const rankLabel =
                  rank === 1 ? '#1 Best' : rank === 2 ? '#2 Alt' : '#3 Option';
                const rankColor =
                  rank === 1
                    ? 'text-[#22C55E]'
                    : rank === 2
                    ? 'text-[#06B6D4]'
                    : 'text-[#60A5FA]';
                const isHighlighted =
                  (highlightedHelperRank ?? 1) === rank && Boolean(rec);

                if (!rec) {
                  const hasMateInOne =
                    (displayAnalysis?.topMoves[0]?.score ?? 0) >= 90000;
                  return (
                    <div
                      key={`empty-slot-${rank}`}
                      data-testid={`helper-empty-slot-${rank}`}
                      className="py-2 px-3 rounded-xl bg-[#121A16]/60 border border-[#223028] flex items-center text-xs font-mono text-[#6E6A5F]"
                    >
                      {hasMateInOne && rank === 2
                        ? '#2 — Forced Checkmate in 1 Found Above (#1)'
                        : `#${rank} — No additional candidate move`}
                    </div>
                  );
                }

                const evalColor =
                  rec.formattedEval.startsWith('+') ||
                  rec.formattedEval.startsWith('M')
                    ? 'text-[#4ADE80]'
                    : rec.formattedEval.startsWith('-')
                    ? 'text-[#F87171]'
                    : 'text-[#EADBC8]';

                return (
                  <button
                    key={`slot-${rank}`}
                    type="button"
                    data-testid={`helper-rec-item-${rec.rank}`}
                    disabled={!helperAnalysis}
                    onMouseEnter={() => onHoverHelperRank(rec.rank)}
                    onMouseLeave={() => onHoverHelperRank(null)}
                    onFocus={() => onHoverHelperRank(rec.rank)}
                    onBlur={() => onHoverHelperRank(null)}
                    onClick={() => {
                      if (helperAnalysis) onPlayRecommendedMove(rec);
                    }}
                    className={`w-full text-left py-2 px-3 rounded-xl flex flex-wrap items-center justify-between gap-x-2 gap-y-1 transition-colors cursor-pointer border ${
                      isHighlighted
                        ? 'bg-[#1F2E26] border-[#C6923A] shadow-xs'
                        : 'bg-[#121A16] border-[#24332B] hover:border-[#3A5044]'
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0 flex-1">
                      <span
                        className={`text-xs font-mono font-bold shrink-0 ${rankColor}`}
                      >
                        {rankLabel}
                      </span>
                      <span className="text-sm font-mono font-bold text-[#F4EFE6] shrink-0">
                        {rec.san}
                      </span>
                      <span
                        className="text-[#56635B] shrink-0"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className="text-xs @[420px]/coach:text-sm text-[#D6CFC2] font-medium break-words">
                        {rec.headline}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-xs tabular-nums ml-auto">
                      <span
                        data-testid={`helper-rec-eval-${rec.rank}`}
                        className={`font-bold ${evalColor}`}
                        title={`Engine Evaluation: ${rec.formattedEval} · Win Probability: ${rec.winProb}%`}
                      >
                        {rec.formattedEval}
                      </span>
                      <span className="text-[11px] text-[#A69F91]">
                        {rec.winProb}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section B: Pause & Learn — Deep-Dive Tactical & Principal Variation Breakdown */}
          <div
            data-testid="coach-commentary-box"
            className="flex-1 min-h-0 p-3 @[420px]/coach:p-3.5 rounded-xl bg-[#121A16] border border-[#26362E] flex flex-col justify-between gap-2.5 min-w-0"
          >
            {activeCoachRec ? (
              <>
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#223028] pb-1.5">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                      <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#C6923A]">
                        Move #{activeCoachRec.rank} ({activeCoachRec.san})
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#4ADE80]">
                        · {activeCoachRec.tacticalMotif}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-[#A69F91] tabular-nums shrink-0">
                      Eval {activeCoachRec.formattedEval} ·{' '}
                      {activeCoachRec.winProb}% Win
                    </span>
                  </div>

                  {/* Why It Works */}
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#857F72]">
                      Why This Move Works
                    </span>
                    <p className="text-xs @[420px]/coach:text-sm leading-snug text-[#F4EFE6] font-medium break-words">
                      {activeCoachRec.coachWhy}
                    </p>
                    {activeCoachRec.playstyleNote && (
                      <p
                        data-testid="coach-playstyle-alignment-note"
                        className="text-xs leading-snug text-[#C6923A] font-medium pt-0.5 break-words"
                      >
                        {activeCoachRec.playstyleNote}
                      </p>
                    )}
                  </div>

                  {/* Next-Turn Follow-Up & Principal Variation Line */}
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-[#857F72]">
                        Principal Variation & Follow-Up Plan
                      </span>
                      {activeCoachRec.pvFormatted && (
                        <span
                          data-testid="coach-pv-line"
                          className="text-[11px] font-mono text-[#C6923A] break-words tabular-nums"
                        >
                          PV: {activeCoachRec.pvFormatted}
                        </span>
                      )}
                    </div>
                    <p className="text-xs @[420px]/coach:text-sm leading-snug text-[#D6CFC2] break-words">
                      {activeCoachRec.followUpPlan}
                    </p>
                  </div>

                  {/* 3-Step Visual Calculation Sequence — Auto-reflows 3 -> 2+1 -> 1 column */}
                  {activeCoachRec.opponentReply && (
                    <div
                      data-testid="coach-sequence-grid"
                      className="grid grid-cols-[repeat(auto-fit,minmax(112px,1fr))] gap-2 pt-0.5"
                    >
                      <div className="p-2 rounded-lg bg-[#17211C] border border-[#26342C] flex flex-col gap-0.5 min-w-0">
                        <span className="text-[10px] font-mono uppercase text-[#22C55E]">
                          1. Your Move
                        </span>
                        <span className="text-xs @[420px]/coach:text-sm font-mono font-bold text-[#F4EFE6] tabular-nums truncate">
                          {activeCoachRec.san}
                        </span>
                        <span className="text-[11px] font-mono text-[#857F72] tabular-nums">
                          {activeCoachRec.from} → {activeCoachRec.to}
                        </span>
                      </div>

                      <div className="p-2 rounded-lg bg-[#17211C] border border-[#26342C] flex flex-col gap-0.5 min-w-0">
                        <span className="text-[10px] font-mono uppercase text-[#F59E0B]">
                          2. Best Reply
                        </span>
                        <span className="text-xs @[420px]/coach:text-sm font-mono font-bold text-[#F4EFE6] tabular-nums truncate">
                          ...{activeCoachRec.opponentReply.san}
                        </span>
                        <span className="text-[11px] font-mono text-[#857F72] tabular-nums">
                          {activeCoachRec.opponentReply.from} →{' '}
                          {activeCoachRec.opponentReply.to}
                        </span>
                      </div>

                      <div className="p-2 rounded-lg bg-[#17211C] border border-[#26342C] flex flex-col gap-0.5 min-w-0">
                        <span className="text-[10px] font-mono uppercase text-[#60A5FA]">
                          3. Follow-Up
                        </span>
                        <span className="text-xs @[420px]/coach:text-sm font-mono font-bold text-[#F4EFE6] tabular-nums truncate">
                          {activeCoachRec.playerFollowUp
                            ? activeCoachRec.playerFollowUp.san
                            : 'Consolidate'}
                        </span>
                        <span className="text-[11px] font-mono text-[#857F72] tabular-nums">
                          {activeCoachRec.playerFollowUp
                            ? `${activeCoachRec.playerFollowUp.from} → ${activeCoachRec.playerFollowUp.to}`
                            : 'Center / King'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Tapered Evaluation Breakdown + Piece Safety Audit & Opening Link */}
                <div className="space-y-1.5 pt-1.5 border-t border-[#223028] min-w-0">
                  {breakdown && (
                    <div
                      data-testid="coach-tapered-breakdown"
                      className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-1.5 text-[11px] font-mono tabular-nums"
                    >
                      <div className="px-2 py-1 rounded bg-[#17211C] border border-[#24332B] flex items-center justify-between gap-1">
                        <span className="text-[#857F72]">Mat</span>
                        <span className="text-[#F4EFE6] font-semibold">
                          {formatSignedPawns(breakdown.material)}
                        </span>
                      </div>
                      <div className="px-2 py-1 rounded bg-[#17211C] border border-[#24332B] flex items-center justify-between gap-1">
                        <span className="text-[#857F72]">Act</span>
                        <span className="text-[#F4EFE6] font-semibold">
                          {formatSignedPawns(
                            breakdown.mobility + breakdown.pieceSquareTables
                          )}
                        </span>
                      </div>
                      <div className="px-2 py-1 rounded bg-[#17211C] border border-[#24332B] flex items-center justify-between gap-1">
                        <span className="text-[#857F72]">Pawn</span>
                        <span className="text-[#F4EFE6] font-semibold">
                          {formatSignedPawns(breakdown.pawnStructure)}
                        </span>
                      </div>
                      <div className="px-2 py-1 rounded bg-[#17211C] border border-[#24332B] flex items-center justify-between gap-1">
                        <span className="text-[#857F72]">King</span>
                        <span className="text-[#F4EFE6] font-semibold">
                          {formatSignedPawns(breakdown.kingSafety)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs font-mono">
                    <span className="text-[#857F72]">Board Safety Audit:</span>
                    {criticalThreats.length > 0 ? (
                      <span className="text-[#F87171] font-semibold break-words">
                        Hanging:{' '}
                        {criticalThreats
                          .map(
                            (t) => `${PIECE_NAMES[t.piece.type]} on ${t.square}`
                          )
                          .join(', ')}
                      </span>
                    ) : highThreats.length > 0 ? (
                      <span className="text-[#FB923C] font-semibold break-words">
                        Exchange Risk:{' '}
                        {highThreats
                          .map(
                            (t) => `${PIECE_NAMES[t.piece.type]} on ${t.square}`
                          )
                          .join(', ')}
                      </span>
                    ) : (
                      <span className="text-[#34D399]">
                        All friendly pieces defended
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                    <span className="text-[#A69F91] min-w-0 break-words">
                      Opening:{' '}
                      <strong className="text-[#D6CFC2]">
                        {openingAnalysis.fullTitle}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('opening')}
                      className="text-xs font-mono font-semibold text-[#C6923A] hover:underline shrink-0 cursor-pointer"
                    >
                      Study Opening →
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs font-mono text-[#7A7467]">
                Evaluating tactical plans...
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'style' ? (
        /* ====================================================================
         * TAB 2: TACTICAL COACH PLAYSTYLE TUNING (3000+ GM ENGINE ALWAYS ON)
         * ================================================================== */
        <div
          data-testid="coach-playstyle-panel"
          className="flex-1 min-h-0 flex flex-col justify-between gap-2 overflow-y-auto pr-0.5"
        >
          <div className="space-y-2">
            {/* Engine Strength Guarantee */}
            <div className="px-3 py-2 rounded-xl bg-[#121A16] border border-[#26362E] space-y-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F4EFE6]">
                  Coach Playstyle Tuning
                </span>
                <span
                  data-testid="coach-style-rating-indicator"
                  className="text-[11px] font-mono font-semibold text-[#C6923A] tabular-nums"
                >
                  {COACH_ENGINE_RATING_LABEL} · Always Active
                </span>
              </div>
              <p className="text-[11px] text-[#A69F91] leading-snug">
                Always calculates at 3000+ GM strength regardless of opponent
                Elo. Adjust weights to steer recommendations toward your style.
              </p>
            </div>

            {/* Quick Playstyle Presets */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#A69F91]">
                <span>PLAYSTYLE PRESETS</span>
                <span className="text-[#C6923A] font-semibold">
                  {playstyleInfo.label}
                </span>
              </div>
              <div className="grid grid-cols-3 @[400px]/coach:grid-cols-5 gap-1">
                {COACH_PLAYSTYLE_PRESETS.map((preset) => {
                  const isActive = coachPlaystyle.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`coach-preset-${preset.id}`}
                      aria-pressed={isActive}
                      onClick={() => onSelectCoachPlaystylePreset?.(preset.id)}
                      className={`px-1.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border text-center ${
                        isActive
                          ? 'bg-[#C6923A] border-[#D4A048] text-[#111815] font-bold'
                          : 'bg-[#121A16] border-[#26362E] text-[#D6CFC2] hover:text-[#F4EFE6] hover:border-[#3A5044]'
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Granular Playstyle Sliders */}
            <div className="px-3 py-2.5 rounded-xl bg-[#121A16] border border-[#26362E] space-y-2.5">
              {COACH_PLAYSTYLE_KNOB_META.map((knob) => {
                const value = coachPlaystyle.knobs[knob.key];
                const pct = Math.round(value * 100);
                const valColor =
                  value > 1.05
                    ? 'text-[#C6923A]'
                    : value < 0.95
                    ? 'text-[#94A3B8]'
                    : 'text-[#F4EFE6]';
                return (
                  <div key={knob.key} className="space-y-0.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={`coach-knob-${knob.key}`}
                        className="text-xs font-semibold text-[#F4EFE6]"
                      >
                        {knob.label}
                      </label>
                      <span
                        data-testid={`coach-knob-value-${knob.key}`}
                        className={`text-xs font-mono font-bold tabular-nums ${valColor}`}
                      >
                        {pct}%
                      </span>
                    </div>
                    <input
                      id={`coach-knob-${knob.key}`}
                      data-testid={`coach-knob-${knob.key}`}
                      type="range"
                      min={COACH_KNOB_MIN}
                      max={COACH_KNOB_MAX}
                      step={COACH_KNOB_STEP}
                      value={value}
                      onChange={(e) =>
                        onChangeCoachPlaystyleKnob?.(
                          knob.key,
                          Number(e.target.value)
                        )
                      }
                      className="w-full h-1.5 rounded-lg bg-[#223028] accent-[#C6923A] cursor-pointer"
                    />
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#857F72]">
                      <span className="whitespace-nowrap shrink-0">{knob.lowLabel}</span>
                      <span
                        title={knob.description}
                        className="truncate text-[#989182] font-sans text-center"
                      >
                        {knob.description}
                      </span>
                      <span className="whitespace-nowrap shrink-0">{knob.highLabel}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer Controls */}
          <div className="px-3 py-2 rounded-xl bg-[#121A16] border border-[#24332B] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <button
              type="button"
              data-testid="coach-style-reset-btn"
              disabled={isDefaultStyle}
              onClick={() => onResetCoachPlaystyle?.()}
              className={`px-2.5 py-1 rounded-lg font-mono text-xs font-semibold border transition-colors ${
                isDefaultStyle
                  ? 'bg-[#151E19] border-[#223028] text-[#5F5B52] cursor-not-allowed'
                  : 'bg-[#1D2822] hover:bg-[#27362E] border-[#34463C] text-[#EADBC8] cursor-pointer'
              }`}
            >
              Reset Balanced
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tactics')}
              className="text-xs font-mono font-semibold text-[#C6923A] hover:underline cursor-pointer"
            >
              ← Back to Live Tactics
            </button>
          </div>
        </div>
      ) : activeTab === 'principles' ? (
        /* ====================================================================
         * TAB 3: LIVE OPENING PRINCIPLES CHECKLIST & MILESTONES
         * ================================================================== */
        <div className="flex-1 min-h-0 flex flex-col justify-between overflow-y-auto pr-1 space-y-3">
          {openingPrinciplesReport ? (
            <OpeningPrinciplesHud
              report={openingPrinciplesReport}
              playerColor={playerColor}
            />
          ) : (
            <div className="p-6 text-center text-xs text-[#A69F91]">
              Opening principles are actively monitored during the first 12 moves.
            </div>
          )}

          <div className="p-3 rounded-xl bg-[#121A16] border border-[#24332B] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#A69F91]">Looking for tactical advice?</span>
            <button
              type="button"
              onClick={() => setActiveTab('tactics')}
              className="text-xs font-mono font-semibold text-[#C6923A] hover:underline cursor-pointer"
            >
              ← Back to Live Tactics
            </button>
          </div>
        </div>
      ) : (
        /* ====================================================================
         * TAB 3: OPENING & STRATEGY STUDY (FULL SPACIOUS VIEW)
         * ================================================================== */
        <div
          data-testid="opening-coach-box"
          data-opening-phase={openingAnalysis.phase}
          className="flex-1 min-h-0 flex flex-col justify-between gap-3"
        >
          <div className="space-y-3">
            {/* Card 1: Opening Title, ECO Code & Variation Line */}
            <div className="p-3.5 rounded-xl bg-[#121A16] border border-[#26362E] space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#A69F91]">
                  {isMiddlegamePhase
                    ? 'Middlegame Strategic Transition'
                    : 'FIDE ECO Opening Classification'}
                </span>
                <span
                  data-testid="opening-coach-progress"
                  className={`text-xs font-mono font-semibold tabular-nums ${
                    openingAnalysis.isTransposition
                      ? 'text-[#38BDF8]'
                      : isMiddlegamePhase
                      ? 'text-[#34D399]'
                      : 'text-[#C6923A]'
                  }`}
                >
                  {openingAnalysis.moveProgressLabel}
                </span>
              </div>

              <h3
                data-testid="opening-coach-title"
                className="text-base @[420px]/coach:text-lg font-bold text-[#F4EFE6] leading-snug break-words"
              >
                {openingAnalysis.fullTitle}
              </h3>

              <div
                data-testid="opening-coach-variation"
                className="text-xs @[420px]/coach:text-sm font-mono text-[#C6BFA8] leading-relaxed pt-1 border-t border-[#223028] break-words"
              >
                {openingAnalysis.variation}
              </div>
            </div>

            {/* Card 2: Structural Strengths & Key Themes */}
            <div className="p-3.5 rounded-xl bg-[#121A16] border border-[#26362E] space-y-1">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#C6923A] font-semibold">
                {isMiddlegamePhase
                  ? 'Active Structural Priorities'
                  : 'Key Opening Strengths & Themes'}
              </span>
              <p
                data-testid="opening-coach-strengths"
                className="text-xs @[420px]/coach:text-sm leading-relaxed text-[#F4EFE6] font-medium break-words"
              >
                {openingAnalysis.strengths}
              </p>
            </div>

            {/* Card 3: Grandmaster Study Commentary */}
            <div className="p-3.5 rounded-xl bg-[#121A16] border border-[#26362E] space-y-1">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#A69F91] font-semibold">
                Grandmaster Strategic Commentary
              </span>
              <p
                data-testid="opening-coach-commentary"
                className="text-xs @[420px]/coach:text-sm leading-relaxed text-[#D6CFC2] break-words"
              >
                {openingAnalysis.commentary}
              </p>
            </div>

            {/* Card 4: Classical Opening & Middlegame Principles Guide — Auto-reflows to new lines */}
            <div className="p-3.5 rounded-xl bg-[#121A16] border border-[#26362E] space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#857F72] font-semibold">
                Classical Study Principles
              </span>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(124px,1fr))] gap-2 text-xs font-mono">
                <div className="p-2 rounded bg-[#17211C] border border-[#24332B]">
                  <div className="text-[#C6923A] font-bold">01. Center</div>
                  <div className="text-[11px] text-[#A69F91] mt-0.5 leading-snug">
                    Contest d4, e4, d5, e5 with pawns & knights
                  </div>
                </div>
                <div className="p-2 rounded bg-[#17211C] border border-[#24332B]">
                  <div className="text-[#C6923A] font-bold">02. Tempo</div>
                  <div className="text-[11px] text-[#A69F91] mt-0.5 leading-snug">
                    Develop Knights & Bishops before Queen
                  </div>
                </div>
                <div className="p-2 rounded bg-[#17211C] border border-[#24332B]">
                  <div className="text-[#C6923A] font-bold">03. Safety</div>
                  <div className="text-[11px] text-[#A69F91] mt-0.5 leading-snug">
                    Castle early & connect Rooks on open files
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer: Quick Switch Back to Live Tactics */}
          <div className="p-3 rounded-xl bg-[#121A16] border border-[#24332B] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#A69F91]">
              Ready to calculate your next move?
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('tactics')}
              className="text-xs font-mono font-semibold text-[#C6923A] hover:underline cursor-pointer"
            >
              ← Back to Live Tactics
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
