import React, { useMemo, useState } from 'react';
import { MoveClassification } from '../chess/gameReview';
import { OpeningPrinciplesReport } from '../chess/openingAssistant';
import {
  DangerRadarMode,
  getRatedCoachTier,
  LEAK_CATEGORY_META,
  RatedConceptHint,
  RatedDangerRadarReport,
} from '../chess/ratedCoach';
import {
  MIN_RATED_PLAYER_MOVES,
  ScoredPlayerPly,
} from '../chess/ratedJourney';
import { GameState } from '../chess/types';

interface RatedCoachPanelProps {
  gameState: GameState;
  playerRating: number;
  opponentElo: number;
  lifelinesRemaining: number;
  lifelinesAllowed: number;
  undosUsed: number;
  hintsUsed: number;
  isPlayerTurn: boolean;
  isAIThinking: boolean;
  scoredPlies: ScoredPlayerPly[];
  activeConceptHint: RatedConceptHint | null;
  undoNudgeText: string | null;
  openingPrinciplesReport: OpeningPrinciplesReport;
  dangerRadar: RatedDangerRadarReport;
  dangerRadarTierMode: DangerRadarMode;
  dangerRadarEnabled: boolean;
  panelWidthPx?: number;
  isDesktopSplit: boolean;
  onHidePanel: () => void;
  onRequestConceptHint: () => void;
  onRevealHintPiece: () => void;
  onDismissUndoNudge: () => void;
  onToggleDangerRadar: () => void;
  onConvertToSparring: (rewindToPly?: number) => void;
}

const QUALITY_META: Record<
  MoveClassification,
  { label: string; textClass: string }
> = {
  best: { label: 'Best', textClass: 'text-[#4ADE80]' },
  excellent: { label: 'Excellent', textClass: 'text-[#38BDF8]' },
  good: { label: 'Good', textClass: 'text-[#93C5FD]' },
  inaccuracy: { label: 'Inaccuracy', textClass: 'text-[#FACC15]' },
  mistake: { label: 'Mistake', textClass: 'text-[#FB923C]' },
  blunder: { label: 'Blunder', textClass: 'text-[#F87171]' },
};

const PRINCIPLE_STATUS_TEXT: Record<
  OpeningPrinciplesReport['milestones'][number]['status'],
  { label: string; textClass: string }
> = {
  achieved: { label: 'Done', textClass: 'text-[#4ADE80]' },
  progress: { label: 'In Progress', textClass: 'text-[#C6923A]' },
  warning: { label: 'Watch', textClass: 'text-[#F87171]' },
  pending: { label: 'Open', textClass: 'text-[#8E8779]' },
};

export const RatedCoachPanel: React.FC<RatedCoachPanelProps> = ({
  gameState,
  playerRating,
  opponentElo,
  lifelinesRemaining,
  lifelinesAllowed,
  undosUsed,
  hintsUsed,
  isPlayerTurn,
  isAIThinking,
  scoredPlies,
  activeConceptHint,
  undoNudgeText,
  openingPrinciplesReport,
  dangerRadar,
  dangerRadarTierMode,
  dangerRadarEnabled,
  panelWidthPx,
  isDesktopSplit,
  onHidePanel,
  onRequestConceptHint,
  onRevealHintPiece,
  onDismissUndoNudge,
  onToggleDangerRadar,
  onConvertToSparring,
}) => {
  const [confirmingSparring, setConfirmingSparring] = useState(false);
  const [showPrinciplesExpanded, setShowPrinciplesExpanded] = useState(true);

  const coachTier = useMemo(
    () => getRatedCoachTier(playerRating),
    [playerRating]
  );

  // Newest scored player moves first
  const recentMoves = useMemo(
    () => [...scoredPlies].sort((a, b) => b.plyIndex - a.plyIndex),
    [scoredPlies]
  );

  // Biggest mistake so far (so user can rewind straight to it when switching to Coach Sparring)
  const worstMistakeSoFar = useMemo(() => {
    const candidates = scoredPlies.filter(
      (p) => p.classification === 'blunder' || p.classification === 'mistake'
    );
    if (candidates.length === 0) return null;
    return [...candidates].sort((a, b) => b.centipawnLoss - a.centipawnLoss)[0];
  }, [scoredPlies]);

  const playerMovesPlayed = scoredPlies.length;
  const hasPlayedAnyMove = gameState.moveHistory.length > 0;
  const isPlaying = gameState.status === 'playing';
  const hintAlreadyActiveForTurn =
    activeConceptHint !== null &&
    activeConceptHint.forPly === gameState.moveHistory.length;

  const canAskHint =
    isPlaying &&
    isPlayerTurn &&
    !isAIThinking &&
    lifelinesRemaining > 0 &&
    !hintAlreadyActiveForTurn;

  const showOpeningSection =
    coachTier.showOpeningChecklist && openingPrinciplesReport.phaseActive;

  return (
    <aside
      data-testid="rated-coach-panel"
      aria-label="Rated Journey Coach"
      style={
        isDesktopSplit && panelWidthPx
          ? { width: `${panelWidthPx}px` }
          : undefined
      }
      className={`bg-[#141D18] border border-[#283830] rounded-xl flex flex-col min-h-0 overflow-hidden ${
        isDesktopSplit ? 'shrink-0 h-full' : 'w-full max-w-2xl'
      }`}
    >
      {/* Top Header */}
      <div className="px-4 py-3 border-b border-[#24322A] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h2
              className="text-base font-bold text-[#F4EFE6] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Rated Coach
            </h2>
            <span className="text-[11px] font-mono text-[#C6923A] whitespace-nowrap">
              Non-Spoiler
            </span>
          </div>
          <div className="text-[11px] font-mono text-[#A69F91] truncate tabular-nums">
            {coachTier.name} · vs. AI {opponentElo} Elo
          </div>
        </div>
        <button
          type="button"
          data-testid="rated-coach-hide-btn"
          onClick={onHidePanel}
          aria-label="Hide Rated Coach panel"
          className="px-2.5 py-1.5 rounded-lg bg-[#1C2822] hover:bg-[#25352C] border border-[#304238] text-[11px] font-semibold text-[#D6CFC2] hover:text-[#F4EFE6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Hide
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
        {/* 2-Stage Piece Danger Radar (<900 Direct Highlight, 900-1299 Non-Spoiler Danger Sense, 1300+ Off) */}
        {isPlaying && dangerRadarTierMode !== 'off' && (
          <section
            data-testid="rated-danger-radar-section"
            data-radar-tier-mode={dangerRadarTierMode}
            className="space-y-2 pb-3.5 border-b border-[#223029]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[#F4EFE6]">
                  {dangerRadarTierMode === 'direct_highlight'
                    ? 'Hanging-Piece Radar'
                    : 'Danger Sense'}
                </span>
                <span className="ml-2 text-[11px] font-mono text-[#8E8779] tabular-nums">
                  {dangerRadarTierMode === 'direct_highlight'
                    ? '<900 Elo'
                    : '900–1299 Elo'}
                </span>
              </div>
              <button
                type="button"
                data-testid="rated-danger-radar-toggle"
                onClick={onToggleDangerRadar}
                aria-pressed={dangerRadarEnabled}
                className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  dangerRadarEnabled
                    ? 'bg-[#1F3127] border-[#4ADE80]/45 text-[#4ADE80] hover:bg-[#273E31]'
                    : 'bg-[#18221D] border-[#2E3E35] text-[#8E8779] hover:text-[#D6CFC2]'
                }`}
              >
                {dangerRadarEnabled ? 'On' : 'Off'}
              </button>
            </div>

            {!dangerRadarEnabled ? (
              <p
                data-testid="rated-danger-radar-paused"
                className="text-[11px] text-[#8E8779] leading-snug"
              >
                Paused for stricter practice. Toggle On anytime below 1300 Elo.
              </p>
            ) : !isPlayerTurn || isAIThinking ? (
              <p className="text-[11px] text-[#8E8779] leading-snug">
                Scanning once your turn begins...
              </p>
            ) : dangerRadar.totalDangerCount > 0 ? (
              <div
                data-testid="rated-danger-radar-alert"
                data-radar-mode={dangerRadar.mode}
                className={`p-3 rounded-lg border space-y-2 ${
                  dangerRadar.mode === 'direct_highlight'
                    ? 'bg-[#261617] border-[#F87171]/55'
                    : 'bg-[#241E12] border-[#C6923A]/65'
                }`}
              >
                <div
                  className={`text-xs font-mono font-bold tabular-nums ${
                    dangerRadar.mode === 'direct_highlight'
                      ? 'text-[#FCA5A5]'
                      : 'text-[#FACC15]'
                  }`}
                >
                  {dangerRadar.headline}
                </div>
                <p className="text-[11px] text-[#EADBC8] leading-relaxed">
                  {dangerRadar.prompt}
                </p>
                {dangerRadar.mode === 'direct_highlight' &&
                  dangerRadar.items.length > 0 && (
                    <ul
                      data-testid="rated-danger-radar-items"
                      className="space-y-1 pt-1 border-t border-[#442426]"
                    >
                      {dangerRadar.items.slice(0, 3).map((item) => (
                        <li
                          key={item.square}
                          className="text-[11px] text-[#F4EFE6] leading-snug flex items-baseline justify-between gap-2"
                        >
                          <span className="truncate">{item.label}</span>
                          <span
                            className={`font-mono text-[10px] font-bold uppercase shrink-0 ${
                              item.level === 'critical'
                                ? 'text-[#F87171]'
                                : 'text-[#FB923C]'
                            }`}
                          >
                            {item.level === 'critical' ? 'Hanging' : 'Risk'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            ) : (
              <p
                data-testid="rated-danger-radar-clear"
                className="text-[11px] text-[#86EFAC]/85 leading-snug"
              >
                {dangerRadar.prompt}
              </p>
            )}
          </section>
        )}

        {/* Shared Lifeline & Concept Hint Control */}
        <section className="space-y-2.5 pb-3.5 border-b border-[#223029]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[#F4EFE6]">
              Coach Lifelines
            </span>
            <span
              data-testid="rated-coach-lifelines-count"
              className="text-xs font-mono font-bold text-[#C6923A] tabular-nums whitespace-nowrap"
            >
              {lifelinesRemaining} / {lifelinesAllowed} left
            </span>
          </div>

          <p className="text-[11px] text-[#A69F91] leading-relaxed">
            {lifelinesAllowed > 0
              ? 'Spend a lifeline for either an Undo or a non-spoiler Concept Hint. Used lifelines gently dampen rating gains (-12% each).'
              : 'At 1600+ Elo, live lifelines are off. Full coaching debrief unlocks immediately after the match.'}
          </p>

          {lifelinesAllowed > 0 && (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="rated-concept-hint-btn"
                disabled={!canAskHint}
                onClick={onRequestConceptHint}
                className="flex-1 py-2 px-3 rounded-lg bg-[#202F27] hover:bg-[#2A3D33] disabled:opacity-45 disabled:cursor-not-allowed border border-[#C6923A]/60 text-xs font-semibold text-[#F4EFE6] transition-colors cursor-pointer whitespace-nowrap"
              >
                {hintAlreadyActiveForTurn
                  ? 'Concept Hint Active'
                  : isAIThinking
                  ? 'Waiting for AI...'
                  : lifelinesRemaining > 0
                  ? 'Ask Concept Hint (-1 Lifeline)'
                  : 'No Lifelines Left'}
              </button>
            </div>
          )}

          {(undosUsed > 0 || hintsUsed > 0) && (
            <div className="text-[11px] font-mono text-[#8E8779] tabular-nums">
              Used this match: {undosUsed}{' '}
              {undosUsed === 1 ? 'Undo' : 'Undos'} · {hintsUsed}{' '}
              {hintsUsed === 1 ? 'Hint' : 'Hints'}
            </div>
          )}
        </section>

        {/* Active Concept Hint Display (Non-Spoiler) */}
        {hintAlreadyActiveForTurn && activeConceptHint && (
          <section
            data-testid="rated-concept-hint-card"
            className="p-3.5 rounded-lg bg-[#1C2820] border border-[#C6923A]/70 space-y-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-mono font-bold text-[#C6923A]">
                Concept Hint · {activeConceptHint.themeLabel}
              </span>
            </div>
            <p className="text-xs text-[#F4EFE6] leading-relaxed">
              {activeConceptHint.conceptGuidance}
            </p>
            <p className="text-[11px] text-[#B8B1A3] leading-relaxed">
              {activeConceptHint.checklistPrompt}
            </p>

            <div className="pt-2 border-t border-[#2B3D32] flex items-center justify-between gap-2">
              {activeConceptHint.pieceRevealed ? (
                <span
                  data-testid="rated-hint-piece-revealed"
                  className="text-xs font-mono font-semibold text-[#4ADE80]"
                >
                  Focus piece: {activeConceptHint.pieceName} on{' '}
                  {activeConceptHint.pieceSquare}
                </span>
              ) : (
                <>
                  <span className="text-[11px] text-[#8E8779]">
                    Need a stronger nudge?
                  </span>
                  <button
                    type="button"
                    data-testid="rated-hint-reveal-piece-btn"
                    onClick={onRevealHintPiece}
                    className="px-2.5 py-1 rounded bg-[#27382E] hover:bg-[#32473B] border border-[#4ADE80]/50 text-[11px] font-semibold text-[#4ADE80] cursor-pointer whitespace-nowrap"
                  >
                    Highlight Piece
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {/* Undo Socratic Nudge (Shown after taking back a mistake) */}
        {undoNudgeText && isPlaying && (
          <section
            data-testid="rated-undo-nudge-card"
            className="p-3 rounded-lg bg-[#231F14] border border-[#C6923A]/60 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-bold text-[#FACC15]">
                Second Chance Nudge
              </span>
              <button
                type="button"
                onClick={onDismissUndoNudge}
                className="text-[11px] text-[#A69F91] hover:text-[#F4EFE6] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <p className="text-xs text-[#EADBC8] leading-relaxed">
              {undoNudgeText}
            </p>
          </section>
        )}

        {/* Opening Principles Checklist (Moves 1-12 for Guided & Developing tiers) */}
        {showOpeningSection && (
          <section
            data-testid="rated-opening-principles"
            className="space-y-2.5 pb-3.5 border-b border-[#223029]"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPrinciplesExpanded((v) => !v)}
                className="text-left flex items-baseline gap-2 cursor-pointer"
              >
                <span className="text-xs font-semibold text-[#F4EFE6]">
                  Opening Principles
                </span>
                <span className="text-[11px] font-mono text-[#C6923A] tabular-nums">
                  {openingPrinciplesReport.overallScore}% · Grade{' '}
                  {openingPrinciplesReport.grade}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowPrinciplesExpanded((v) => !v)}
                className="text-[11px] text-[#8E8779] hover:text-[#F4EFE6] cursor-pointer"
              >
                {showPrinciplesExpanded ? 'Collapse' : 'Expand'}
              </button>
            </div>

            {showPrinciplesExpanded && (
              <div className="space-y-2">
                {openingPrinciplesReport.milestones.map((m) => {
                  const statusMeta = PRINCIPLE_STATUS_TEXT[m.status];
                  return (
                    <div key={m.id} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <span className="text-[#D6CFC2] font-medium">
                          {m.shortLabel}
                        </span>
                        <span
                          className={`font-mono font-semibold ${statusMeta.textClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#0E1512] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            m.status === 'achieved'
                              ? 'bg-[#4ADE80]'
                              : m.status === 'warning'
                              ? 'bg-[#F87171]'
                              : 'bg-[#C6923A]'
                          }`}
                          style={{ width: `${m.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Retrospective Move Journal */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#F4EFE6]">
              Move Feedback Journal
            </h3>
            <span className="text-[11px] font-mono text-[#8E8779] tabular-nums">
              {playerMovesPlayed}{' '}
              {playerMovesPlayed === 1 ? 'move' : 'moves'} scored
            </span>
          </div>

          {!coachTier.showLiveMoveNotes ? (
            <div className="p-3 rounded-lg bg-[#111815] border border-[#23312A] text-xs text-[#A69F91] leading-relaxed">
              Live move feedback is muted at 1600+ Elo to preserve tournament
              focus. Every move is still being recorded for your Post-Match
              Debrief and Career Diagnostic.
            </div>
          ) : recentMoves.length === 0 ? (
            <div className="p-3 rounded-lg bg-[#111815] border border-[#23312A] text-xs text-[#A69F91] leading-relaxed">
              Play your move on the board. After each turn, your Rated Coach
              will note how the move held up and explain any mistake without
              spoiling upcoming moves.
            </div>
          ) : (
            <div
              data-testid="rated-coach-move-feed"
              className="space-y-2"
            >
              {recentMoves.slice(0, 10).map((ply) => {
                const q = QUALITY_META[ply.classification];
                const isSlip =
                  ply.classification === 'inaccuracy' ||
                  ply.classification === 'mistake' ||
                  ply.classification === 'blunder';
                const leakLabel = ply.leakCategory
                  ? LEAK_CATEGORY_META[ply.leakCategory].shortLabel
                  : null;
                return (
                  <div
                    key={ply.plyIndex}
                    className={`p-2.5 rounded-lg border text-xs space-y-1 ${
                      ply.classification === 'blunder'
                        ? 'bg-[#251617] border-[#7F1D1D]/80'
                        : ply.classification === 'mistake'
                        ? 'bg-[#241B13] border-[#9A3412]/70'
                        : 'bg-[#111915] border-[#223029]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <span className="font-bold text-[#F4EFE6]">
                        Move {ply.turnNumber} · {ply.playedSan}
                      </span>
                      <span className={`font-semibold text-[11px] ${q.textClass}`}>
                        {q.label}
                        {leakLabel && isSlip ? ` · ${leakLabel}` : ''}
                      </span>
                    </div>
                    {ply.conceptNote && (
                      <p
                        className={`text-[11px] leading-relaxed ${
                          isSlip ? 'text-[#EADBC8]' : 'text-[#A69F91]'
                        }`}
                      >
                        {ply.conceptNote}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Footer Escape Hatch: Switch to Full Tactical Coach Sparring */}
      {isPlaying && hasPlayedAnyMove && (
        <div className="px-4 py-3 border-t border-[#24322A] bg-[#111815] shrink-0 space-y-2">
          {!confirmingSparring ? (
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#A69F91] leading-snug">
                {lifelinesRemaining === 0 && lifelinesAllowed > 0
                  ? 'Out of lifelines in a tough spot? Turn this game into an unrated coaching lesson.'
                  : 'Want to explore this position with the full 3000+ Tactical Coach & Eval Bar?'}
              </div>
              <button
                type="button"
                data-testid="rated-switch-sparring-trigger"
                onClick={() => setConfirmingSparring(true)}
                className="w-full py-2 px-3 rounded-lg bg-[#1A2620] hover:bg-[#23332B] border border-[#34493E] text-xs font-semibold text-[#EADBC8] hover:text-[#F4EFE6] transition-colors cursor-pointer whitespace-nowrap"
              >
                Switch to Coach Sparring
              </button>
            </div>
          ) : (
            <div
              data-testid="rated-switch-sparring-confirm-box"
              className="space-y-2"
            >
              <p className="text-[11px] text-[#EADBC8] leading-snug">
                {playerMovesPlayed < MIN_RATED_PLAYER_MOVES
                  ? `Fewer than ${MIN_RATED_PLAYER_MOVES} moves played — ends rated match unrated and unlocks full Tactical Coach.`
                  : 'Records this rated match as a resignation and immediately unlocks full Tactical Coach & Eval Bar.'}
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="rated-confirm-sparring-current"
                  onClick={() => {
                    setConfirmingSparring(false);
                    onConvertToSparring();
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-[#C6923A] hover:bg-[#D4A048] text-[#111815] text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Spar from Current Position
                </button>
                {worstMistakeSoFar && (
                  <button
                    type="button"
                    data-testid="rated-confirm-sparring-rewind"
                    onClick={() => {
                      setConfirmingSparring(false);
                      onConvertToSparring(worstMistakeSoFar.plyIndex);
                    }}
                    className="w-full py-1.5 px-3 rounded-lg bg-[#203028] hover:bg-[#293E33] border border-[#4ADE80]/50 text-[#4ADE80] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Rewind & Spar from Move {worstMistakeSoFar.turnNumber} (
                    {worstMistakeSoFar.playedSan})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmingSparring(false)}
                  className="w-full py-1.5 px-3 rounded-lg bg-[#18221D] hover:bg-[#212E27] text-[#A69F91] text-xs cursor-pointer"
                >
                  Keep Playing Rated
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
