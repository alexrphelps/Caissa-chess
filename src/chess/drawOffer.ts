import { BOARD_SIZE } from './engine';
import { formatEvalScore } from './evaluation';
import { Color, GameState } from './types';

export const HUMAN_OFFER_COOLDOWN_PLIES = 4; // 2 full moves after an AI decline
export const AI_OFFER_COOLDOWN_PLIES = 8; // 4 full moves after a human decline
export const MAX_UNSOLICITED_AI_DRAW_OFFERS = 3;
export const MATE_DRAW_GUARD_CP = 15000;

export type DrawProposalTrigger =
  | 'dead_even_endgame'
  | 'opposite_bishops'
  | 'stagnant_position'
  | 'repetition_loop'
  | 'prolonged_equality'
  | 'defensive_pressure';

export interface ActiveDrawOffer {
  initiator: 'human' | 'ai';
  offeredByColor: Color;
  offeredAtPly: number;
  fullMoveNumber: number;
  reason: string;
  trigger?: DrawProposalTrigger;
  evalWhiteCp?: number;
}

export interface DrawDecisionNotice {
  outcome: 'declined_by_ai' | 'declined_by_human';
  headline: string;
  reason: string;
  ply: number;
}

export interface DrawOfferHistoryState {
  lastHumanDeclinedAtPly: number | null;
  lastAiOfferAtPly: number | null;
  aiOffersCount: number;
  usedDefensiveOffer: boolean;
}

export const INITIAL_DRAW_HISTORY: DrawOfferHistoryState = {
  lastHumanDeclinedAtPly: null,
  lastAiOfferAtPly: null,
  aiOffersCount: 0,
  usedDefensiveOffer: false,
};

export interface BoardDrawProfile {
  phaseMaterial: number; // Non-king piece points (Q=9, R=5, B=3, N=3, P=1), max 78
  nonPawnMaterial: number; // Q/R/B/N points only
  totalPieces: number; // Includes kings
  whitePawns: number;
  blackPawns: number;
  isEndgame: boolean;
  isSimplifiedMiddlegame: boolean;
  isOppositeColoredBishopsEndgame: boolean;
  isEqualRookEndgame: boolean;
  isLowMaterialEndgame: boolean;
  maxPositionRepetition: number;
}

export interface HumanDrawOfferEvaluation {
  accept: boolean;
  scoreFromAiCp: number;
  thresholdCp: number;
  reason: string;
  factors: string[];
}

export interface AIDrawProposalDecision {
  shouldOffer: boolean;
  trigger: DrawProposalTrigger | null;
  reason: string;
  scoreFromAiCp: number;
}

const PIECE_POINTS: Record<'p' | 'n' | 'b' | 'r' | 'q' | 'k', number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

/**
 * Inspects the board structure, material phase, bishop colors, and repetition count
 * to identify classic drawish chess signatures.
 */
export function analyzeBoardDrawProfile(state: GameState): BoardDrawProfile {
  let phaseMaterial = 0;
  let nonPawnMaterial = 0;
  let totalPieces = 0;
  let whitePawns = 0;
  let blackPawns = 0;
  let whiteQueens = 0;
  let blackQueens = 0;
  let whiteRooks = 0;
  let blackRooks = 0;
  let whiteKnights = 0;
  let blackKnights = 0;
  const whiteBishopColors: number[] = [];
  const blackBishopColors: number[] = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = state.board[r][c];
      if (!piece) continue;
      totalPieces++;
      const pts = PIECE_POINTS[piece.type];
      phaseMaterial += pts;
      if (piece.type !== 'p' && piece.type !== 'k') {
        nonPawnMaterial += pts;
      }
      if (piece.type === 'p') {
        if (piece.color === 'w') whitePawns++;
        else blackPawns++;
      } else if (piece.type === 'q') {
        if (piece.color === 'w') whiteQueens++;
        else blackQueens++;
      } else if (piece.type === 'r') {
        if (piece.color === 'w') whiteRooks++;
        else blackRooks++;
      } else if (piece.type === 'n') {
        if (piece.color === 'w') whiteKnights++;
        else blackKnights++;
      } else if (piece.type === 'b') {
        const sqColor = (r + c) % 2;
        if (piece.color === 'w') whiteBishopColors.push(sqColor);
        else blackBishopColors.push(sqColor);
      }
    }
  }

  const pawnDiff = Math.abs(whitePawns - blackPawns);
  const isOppositeColoredBishopsEndgame =
    whiteQueens === 0 &&
    blackQueens === 0 &&
    whiteRooks === 0 &&
    blackRooks === 0 &&
    whiteKnights === 0 &&
    blackKnights === 0 &&
    whiteBishopColors.length === 1 &&
    blackBishopColors.length === 1 &&
    whiteBishopColors[0] !== blackBishopColors[0] &&
    pawnDiff <= 2;

  const isEqualRookEndgame =
    whiteQueens === 0 &&
    blackQueens === 0 &&
    whiteKnights === 0 &&
    blackKnights === 0 &&
    whiteBishopColors.length === 0 &&
    blackBishopColors.length === 0 &&
    whiteRooks === 1 &&
    blackRooks === 1 &&
    pawnDiff <= 1 &&
    whitePawns + blackPawns <= 6;

  const isEndgame = nonPawnMaterial <= 16 || phaseMaterial <= 20;
  const isSimplifiedMiddlegame = !isEndgame && phaseMaterial <= 36;
  const isLowMaterialEndgame = nonPawnMaterial <= 10 && whitePawns + blackPawns <= 6;

  let maxPositionRepetition = 1;
  for (const count of Object.values(state.positionCounts)) {
    if (count > maxPositionRepetition) {
      maxPositionRepetition = count;
    }
  }

  return {
    phaseMaterial,
    nonPawnMaterial,
    totalPieces,
    whitePawns,
    blackPawns,
    isEndgame,
    isSimplifiedMiddlegame,
    isOppositeColoredBishopsEndgame,
    isEqualRookEndgame,
    isLowMaterialEndgame,
    maxPositionRepetition,
  };
}

export function getEffectiveGamePly(state: GameState): number {
  const fromFullMove =
    (Math.max(1, state.fullMoveNumber) - 1) * 2 + (state.turn === 'b' ? 1 : 0);
  return Math.max(state.moveHistory.length, fromFullMove);
}

/**
 * Checks whether the human player is currently allowed to offer a draw
 * (respecting active status, pending offers, and post-decline cooldown).
 */
export function canHumanOfferDraw(params: {
  gameState: GameState;
  pendingOffer: ActiveDrawOffer | null;
  history: DrawOfferHistoryState;
  isEvaluatingOffer: boolean;
  isPreviewingHistory?: boolean;
}): { allowed: boolean; reason?: string; pliesRemaining: number } {
  const {
    gameState,
    pendingOffer,
    history,
    isEvaluatingOffer,
    isPreviewingHistory = false,
  } = params;

  if (gameState.status !== 'playing') {
    return { allowed: false, reason: 'Match has already ended', pliesRemaining: 0 };
  }
  if (isPreviewingHistory) {
    return {
      allowed: false,
      reason: 'Return to live board to offer a draw',
      pliesRemaining: 0,
    };
  }
  if (isEvaluatingOffer) {
    return {
      allowed: false,
      reason: 'AI is evaluating your draw offer',
      pliesRemaining: 0,
    };
  }
  if (pendingOffer) {
    return {
      allowed: false,
      reason: 'Respond to the active draw offer first',
      pliesRemaining: 0,
    };
  }

  const currentPly = gameState.moveHistory.length;
  if (history.lastHumanDeclinedAtPly !== null) {
    const elapsed = currentPly - history.lastHumanDeclinedAtPly;
    if (elapsed < HUMAN_OFFER_COOLDOWN_PLIES) {
      const remaining = HUMAN_OFFER_COOLDOWN_PLIES - elapsed;
      const movesLeft = Math.ceil(remaining / 2);
      return {
        allowed: false,
        reason: `Play ${movesLeft} more ${
          movesLeft === 1 ? 'move' : 'moves'
        } before offering another draw`,
        pliesRemaining: remaining,
      };
    }
  }

  return { allowed: true, pliesRemaining: 0 };
}

/**
 * Computes how much Elo-calibrated "contempt" the AI applies against accepting draws.
 * Stronger bots push harder for wins in complex positions; lower-Elo bots are more agreeable.
 */
function computeAiContemptCp(aiElo: number, profile: BoardDrawProfile): number {
  const clampedElo = Math.max(400, Math.min(3000, aiElo));
  const skillFactor = (clampedElo - 400) / 2600; // 0.0 (Novice) -> 1.0 (GM 3000)

  if (profile.isOppositeColoredBishopsEndgame) {
    return Math.round(5 + skillFactor * 10);
  }
  if (profile.isEndgame) {
    return Math.round(10 + skillFactor * 20);
  }
  if (profile.isSimplifiedMiddlegame) {
    return Math.round(20 + skillFactor * 35);
  }
  // Full middlegame / opening: stronger bots prefer to keep fighting unless worse
  return Math.round(35 + skillFactor * 55);
}

/**
 * DIRECTION 1: Evaluates a human player's draw offer from the AI's perspective.
 *
 * Uses the fresh engine evaluation (`engineEvalWhiteCp`), game phase, Elo contempt,
 * 50-move clock drift, repetition pressure, and endgame draw signatures.
 */
export function evaluateHumanDrawOffer(params: {
  gameState: GameState;
  aiColor: Color;
  aiElo: number;
  engineEvalWhiteCp: number;
  isRatedJourney?: boolean;
}): HumanDrawOfferEvaluation {
  const {
    gameState,
    aiColor,
    aiElo,
    engineEvalWhiteCp,
    isRatedJourney = false,
  } = params;

  const scoreFromAiCp =
    aiColor === 'w' ? engineEvalWhiteCp : -engineEvalWhiteCp;
  const profile = analyzeBoardDrawProfile(gameState);
  const plyCount = getEffectiveGamePly(gameState);
  const factors: string[] = [];

  // 1. Forced checkmate checks
  if (scoreFromAiCp >= MATE_DRAW_GUARD_CP) {
    return {
      accept: false,
      scoreFromAiCp,
      thresholdCp: -MATE_DRAW_GUARD_CP,
      reason: isRatedJourney
        ? 'AI declines — it sees a decisive winning attack.'
        : 'AI declines — it spots a forced checkmate.',
      factors: ['forced_mate_for_ai'],
    };
  }
  if (scoreFromAiCp <= -MATE_DRAW_GUARD_CP) {
    return {
      accept: true,
      scoreFromAiCp,
      thresholdCp: MATE_DRAW_GUARD_CP,
      reason: 'AI accepts — facing a decisive attack and welcomes the draw.',
      factors: ['forced_mate_against_ai'],
    };
  }

  // 2. Clearly winning position guard (AI never throws away a winning game unless 50-move is virtually expired)
  if (scoreFromAiCp >= 135 && gameState.halfMoveClock < 92) {
    const evalTag = isRatedJourney
      ? ''
      : ` (${formatEvalScore(engineEvalWhiteCp)})`;
    return {
      accept: false,
      scoreFromAiCp,
      thresholdCp: 0,
      reason: `AI declines — it holds a clear advantage${evalTag} and plays for a win.`,
      factors: ['ai_winning_advantage'],
    };
  }

  // 3. Clearly losing position -> AI gladly accepts a draw offer at any point after move 1
  if (scoreFromAiCp <= -150) {
    return {
      accept: true,
      scoreFromAiCp,
      thresholdCp: -150,
      reason: isRatedJourney
        ? 'AI accepts — you held the stronger position.'
        : `AI accepts — you had the upper hand (${formatEvalScore(engineEvalWhiteCp)}).`,
      factors: ['ai_losing_position'],
    };
  }

  // 4. Opening etiquette guard: decline premature draws on moves 1–5 (or <6 player moves in Rated)
  // unless the AI is already down badly (handled above) or position repeated twice
  const minOpeningPlies = isRatedJourney ? 12 : 10;
  if (
    plyCount < minOpeningPlies &&
    profile.maxPositionRepetition < 2 &&
    !profile.isEndgame
  ) {
    return {
      accept: false,
      scoreFromAiCp,
      thresholdCp: -150,
      reason: isRatedJourney
        ? 'AI declines — at least 6 moves should be played before agreeing to a draw.'
        : 'AI declines — too early in the opening; let the game develop.',
      factors: ['too_early_opening'],
    };
  }

  // 5. Compute dynamic acceptance threshold: AI accepts when scoreFromAiCp <= thresholdCp
  // Base threshold starts negative due to Elo-scaled contempt (e.g., -45 cp means AI needs to be slightly worse to accept)
  let thresholdCp = -computeAiContemptCp(aiElo, profile);

  if (profile.isOppositeColoredBishopsEndgame) {
    thresholdCp += 85;
    factors.push('opposite_colored_bishops');
  } else if (profile.isEqualRookEndgame) {
    thresholdCp += 60;
    factors.push('equal_rook_endgame');
  } else if (profile.isLowMaterialEndgame) {
    thresholdCp += 55;
    factors.push('low_material_endgame');
  } else if (profile.isEndgame) {
    thresholdCp += 35;
    factors.push('endgame_phase');
  } else if (profile.isSimplifiedMiddlegame) {
    thresholdCp += 20;
    factors.push('simplified_middlegame');
  }

  // 50-move clock drift bonus
  if (gameState.halfMoveClock >= 70) {
    thresholdCp += 115;
    factors.push('near_fifty_move_rule');
  } else if (gameState.halfMoveClock >= 50) {
    thresholdCp += 75;
    factors.push('extended_quiet_play');
  } else if (gameState.halfMoveClock >= 30) {
    thresholdCp += 35;
    factors.push('quiet_play');
  }

  // Imminent threefold repetition bonus
  if (profile.maxPositionRepetition >= 2) {
    thresholdCp += 70;
    factors.push('imminent_repetition');
  }

  // Late game maturity bonus (after move 30, equal positions draw more readily)
  if (plyCount >= 60) {
    thresholdCp += 25;
    factors.push('long_match');
  }

  // Never let threshold push AI into accepting when clearly better (+115 cp cap unless clock >= 90)
  const maxThreshold = gameState.halfMoveClock >= 90 ? 150 : 110;
  thresholdCp = Math.min(maxThreshold, thresholdCp);

  const accept = scoreFromAiCp <= thresholdCp;

  if (accept) {
    let reason = 'AI accepts — position is balanced and a draw is fair.';
    if (factors.includes('opposite_colored_bishops')) {
      reason = 'AI accepts — opposite-colored bishops leave few winning chances.';
    } else if (factors.includes('imminent_repetition')) {
      reason = 'AI accepts — position is repeating with no clear breakthrough.';
    } else if (
      factors.includes('near_fifty_move_rule') ||
      factors.includes('extended_quiet_play')
    ) {
      reason = 'AI accepts — prolonged quiet play with no material progress.';
    } else if (profile.isEndgame) {
      reason = 'AI accepts — balanced endgame with limited winning chances.';
    } else if (scoreFromAiCp <= -40) {
      reason = 'AI accepts — respects your positional pressure.';
    }

    return {
      accept: true,
      scoreFromAiCp,
      thresholdCp,
      reason,
      factors,
    };
  }

  // Declined: explain clearly
  let declineReason: string;
  if (scoreFromAiCp >= 50) {
    declineReason = isRatedJourney
      ? 'AI declines — it believes it has winning chances.'
      : `AI declines — it sees winning chances (${formatEvalScore(engineEvalWhiteCp)}).`;
  } else if (profile.phaseMaterial >= 38) {
    declineReason = 'AI declines — too many pieces remain to call it a draw.';
  } else {
    declineReason = 'AI declines — it wants to keep fighting for a result.';
  }

  return {
    accept: false,
    scoreFromAiCp,
    thresholdCp,
    reason: declineReason,
    factors,
  };
}

/**
 * DIRECTION 2: Evaluates right after the AI makes its move whether the AI should
 * proactively propose a draw to the human player.
 */
export function evaluateAIDrawOffer(params: {
  nextState: GameState;
  aiColor: Color;
  aiElo: number;
  engineEvalWhiteCp: number;
  recentWhiteEvalsCp: number[];
  history: DrawOfferHistoryState;
  isRatedJourney?: boolean;
}): AIDrawProposalDecision {
  const {
    nextState,
    aiColor,
    aiElo,
    engineEvalWhiteCp,
    recentWhiteEvalsCp,
    history,
    isRatedJourney = false,
  } = params;

  const scoreFromAiCp =
    aiColor === 'w' ? engineEvalWhiteCp : -engineEvalWhiteCp;

  const noOffer = (reason = ''): AIDrawProposalDecision => ({
    shouldOffer: false,
    trigger: null,
    reason,
    scoreFromAiCp,
  });

  // Never propose if game already ended
  if (nextState.status !== 'playing') {
    return noOffer('game_ended');
  }

  // Never propose if AI has a forced mate or clear advantage
  if (scoreFromAiCp >= 65 || scoreFromAiCp >= MATE_DRAW_GUARD_CP) {
    return noOffer('ai_is_better');
  }

  // Never propose if AI is getting forcibly mated (would feel cheesy/unrealistic)
  if (scoreFromAiCp <= -MATE_DRAW_GUARD_CP) {
    return noOffer('forced_mate_against_ai');
  }

  const plyCount = nextState.moveHistory.length;
  const effectivePlyCount = getEffectiveGamePly(nextState);
  const profile = analyzeBoardDrawProfile(nextState);

  // Enforce Rated Journey minimum move floor so draws aren't offered on move 4
  if (isRatedJourney && plyCount < 14) {
    return noOffer('rated_opening_floor');
  }

  // Enforce cooldown since AI's last offer
  if (
    history.lastAiOfferAtPly !== null &&
    plyCount - history.lastAiOfferAtPly < AI_OFFER_COOLDOWN_PLIES
  ) {
    return noOffer('ai_offer_cooldown');
  }

  // Respect total cap unless the game is genuinely stuck near 50-move or repeating
  const isEmergencyDrawState =
    nextState.halfMoveClock >= 70 || profile.maxPositionRepetition >= 2;
  if (
    history.aiOffersCount >= MAX_UNSOLICITED_AI_DRAW_OFFERS &&
    !isEmergencyDrawState
  ) {
    return noOffer('max_offers_reached');
  }

  // Trigger 1: Imminent repetition loop (position occurred twice, AI isn't winning)
  if (
    profile.maxPositionRepetition >= 2 &&
    effectivePlyCount >= 14 &&
    scoreFromAiCp >= -220 &&
    scoreFromAiCp <= 40
  ) {
    return {
      shouldOffer: true,
      trigger: 'repetition_loop',
      reason: 'The position is repeating with no clear breakthrough.',
      scoreFromAiCp,
    };
  }

  // Trigger 2: Stagnant / locked position (high 50-move half-move clock)
  if (
    nextState.halfMoveClock >= 32 &&
    scoreFromAiCp >= -140 &&
    scoreFromAiCp <= 45
  ) {
    const quietMoves = Math.floor(nextState.halfMoveClock / 2);
    return {
      shouldOffer: true,
      trigger: 'stagnant_position',
      reason: `${quietMoves} moves without a capture or pawn advance — position appears locked.`,
      scoreFromAiCp,
    };
  }

  // Trigger 3: Classic Opposite-Colored Bishops drawish endgame
  if (
    profile.isOppositeColoredBishopsEndgame &&
    effectivePlyCount >= 22 &&
    Math.abs(scoreFromAiCp) <= 65
  ) {
    return {
      shouldOffer: true,
      trigger: 'opposite_bishops',
      reason: 'Opposite-colored bishops endgame with balanced pawns.',
      scoreFromAiCp,
    };
  }

  // Trigger 4: Dead-even low-material endgame (or equal rook endgame)
  const endgameEvalTolerance = aiElo >= 2000 ? 35 : 50;
  if (
    (profile.isLowMaterialEndgame || profile.isEqualRookEndgame) &&
    effectivePlyCount >= 24 &&
    Math.abs(scoreFromAiCp) <= endgameEvalTolerance
  ) {
    return {
      shouldOffer: true,
      trigger: 'dead_even_endgame',
      reason: 'Balanced endgame with minimal winning chances for either side.',
      scoreFromAiCp,
    };
  }

  // Trigger 5: Prolonged flat equality over the last 6+ plies in a simplified position
  if (
    effectivePlyCount >= 40 &&
    profile.phaseMaterial <= 28 &&
    recentWhiteEvalsCp.length >= 6
  ) {
    const window = recentWhiteEvalsCp.slice(-6);
    const allFlat = window.every((cp) => Math.abs(cp) <= 45);
    if (allFlat && Math.abs(scoreFromAiCp) <= 40) {
      return {
        shouldOffer: true,
        trigger: 'prolonged_equality',
        reason: 'Neither side has gained an edge over the last several moves.',
        scoreFromAiCp,
      };
    }
  }

  // Trigger 6: Realistic defensive draw offer (once per game) when AI is defending a tough, slightly worse endgame
  if (
    !history.usedDefensiveOffer &&
    profile.isEndgame &&
    effectivePlyCount >= 30 &&
    scoreFromAiCp <= -110 &&
    scoreFromAiCp >= -280 &&
    nextState.halfMoveClock >= 10
  ) {
    return {
      shouldOffer: true,
      trigger: 'defensive_pressure',
      reason: 'Tough defensive endgame — AI proposes splitting the point.',
      scoreFromAiCp,
    };
  }

  return noOffer('play_continues');
}
