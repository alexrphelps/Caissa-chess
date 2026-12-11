import {
  evaluateCaptureGain,
  evaluateSEE,
  getTotalHangingRisk,
  searchMultiPV,
} from './ai';
import {
  findKingSquare,
  generateLegalMoves,
  getPieceAt,
  isSquareAttacked,
  oppositeColor,
  PIECE_VALUES,
  squareToCoords,
} from './engine';
import { MoveClassification } from './gameReview';
import { analyzeOpeningPrinciples } from './openingAssistant';
import {
  analyzeTactics,
  detectThreatenedPieces,
  ThreatenedPieceInfo,
} from './tacticsHelper';
import { Color, GameState, Move, PieceType, PromotionPieceType, Square } from './types';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export type LeakCategoryId =
  | 'hanging_piece'
  | 'missed_tactic'
  | 'king_safety'
  | 'opening_principles'
  | 'positional_drift'
  | 'endgame_precision';

export interface LeakCategoryMeta {
  id: LeakCategoryId;
  label: string;
  shortLabel: string;
  summary: string;
  studyTip: string;
  puzzleThemes: string[];
  puzzleFocusLabel: string;
}

export const LEAK_CATEGORY_META: Record<LeakCategoryId, LeakCategoryMeta> = {
  hanging_piece: {
    id: 'hanging_piece',
    label: 'Hanging Pieces & Blunders',
    shortLabel: 'Piece Safety',
    summary: 'Pieces left undefended or moved onto attacked squares without enough support.',
    studyTip: 'Before releasing a move, run a 3-second blunder check: is my moved piece or another piece now undefended?',
    puzzleThemes: ['Hanging Piece', 'Fork', 'Back-Rank', 'Crushing Advantage'],
    puzzleFocusLabel: 'Piece Safety & Hanging Pieces',
  },
  missed_tactic: {
    id: 'missed_tactic',
    label: 'Missed Tactical Shots',
    shortLabel: 'Tactics',
    summary: 'Forcing captures, forks, pins, or mating attacks left on the board.',
    studyTip: 'Scan Checks, Captures, and Threats (CCT) on every turn before settling for a quiet move.',
    puzzleThemes: ['Fork', 'Pin', 'Skewer', 'Discovered', 'Mate', 'Deflection'],
    puzzleFocusLabel: 'Tactical Patterns (Forks, Pins & Mates)',
  },
  king_safety: {
    id: 'king_safety',
    label: 'King Safety & Exposure',
    shortLabel: 'King Safety',
    summary: 'Unprotected king, delayed castling, or weakened pawn shield inviting attacks.',
    studyTip: 'Castle within the first 8–10 moves and avoid pushing the pawns directly in front of your castled king.',
    puzzleThemes: ['Back-Rank', 'Mate', 'Attack', 'Sacrifice', 'Smothered'],
    puzzleFocusLabel: 'King Safety & Mating Attacks',
  },
  opening_principles: {
    id: 'opening_principles',
    label: 'Opening Discipline',
    shortLabel: 'Opening',
    summary: 'Slow minor-piece development, moving the same piece twice, or neglecting central space.',
    studyTip: 'Prioritize central pawns, develop Knights and Bishops once each, and connect your Rooks before launching wing attacks.',
    puzzleThemes: ['Center Control', 'Opening', 'Fork', 'Pin'],
    puzzleFocusLabel: 'Opening Tactics & Center Control',
  },
  positional_drift: {
    id: 'positional_drift',
    label: 'Middlegame Planning',
    shortLabel: 'Strategy',
    summary: 'Passive moves that cede open files, active squares, or piece coordination.',
    studyTip: 'Ask which of your pieces is doing the least work, and improve it toward the center or an open file.',
    puzzleThemes: ['Crushing Advantage', 'Pin', 'Discovered', 'Clearance'],
    puzzleFocusLabel: 'Middlegame Initiative & Activity',
  },
  endgame_precision: {
    id: 'endgame_precision',
    label: 'Endgame Technique',
    shortLabel: 'Endgame',
    summary: 'Slips in pawn races, king activity, or converting material advantages late in the game.',
    studyTip: 'In the endgame, bring your King toward the center immediately and push passed pawns with Rook support.',
    puzzleThemes: ['Endgame', 'Promotion', 'Zugzwang', 'Opposition', 'Pawn'],
    puzzleFocusLabel: 'Endgame Technique & Promotions',
  },
};

export type DangerRadarMode = 'direct_highlight' | 'danger_sense' | 'off';

export const DANGER_RADAR_DIRECT_MAX_ELO = 900;
export const DANGER_RADAR_SENSE_MAX_ELO = 1300;

/**
 * 2-stage Piece Danger Radar progression:
 * - Below 900 Elo: direct board highlight + tooltip on hanging/losing-exchange friendly pieces.
 * - 900–1299 Elo: non-spoiler "Danger Sense" alert (warns a piece is at risk without revealing which square).
 * - 1300+ Elo: graduated off during live play.
 */
export function getRatedDangerRadarMode(rating: number): DangerRadarMode {
  if (rating < DANGER_RADAR_DIRECT_MAX_ELO) return 'direct_highlight';
  if (rating < DANGER_RADAR_SENSE_MAX_ELO) return 'danger_sense';
  return 'off';
}

export interface RatedCoachTierInfo {
  id: 'guided' | 'developing' | 'focused' | 'tournament';
  name: string;
  maxElo: number | null;
  showOpeningChecklist: boolean;
  showLiveMoveNotes: boolean;
  showBlunderAlert: boolean;
  dangerRadarMode: DangerRadarMode;
  summary: string;
}

/**
 * Progressive Rated Coach support ladder mirroring the Undo allowance curve.
 * Coaching stays strictly non-spoiler at every tier (no best-move arrows or eval bar).
 */
export function getRatedCoachTier(rating: number): RatedCoachTierInfo {
  const dangerRadarMode = getRatedDangerRadarMode(rating);
  if (rating < 900) {
    return {
      id: 'guided',
      name: 'Guided Apprentice',
      maxElo: 899,
      showOpeningChecklist: true,
      showLiveMoveNotes: true,
      showBlunderAlert: true,
      dangerRadarMode,
      summary: 'Direct hanging-piece highlights, opening checklist, non-spoiler move notes, blunder alerts, and 3 shared lifelines.',
    };
  }
  if (rating < 1250) {
    return {
      id: 'developing',
      name: 'Developing Contender',
      maxElo: 1249,
      showOpeningChecklist: true,
      showLiveMoveNotes: true,
      showBlunderAlert: rating < 1000,
      dangerRadarMode,
      summary: 'Non-spoiler Danger Sense scan alerts, opening checklist, move notes, and 2 shared lifelines.',
    };
  }
  if (rating < 1600) {
    return {
      id: 'focused',
      name: 'Focused Tactician',
      maxElo: 1599,
      showOpeningChecklist: false,
      showLiveMoveNotes: true,
      showBlunderAlert: false,
      dangerRadarMode,
      summary:
        rating < DANGER_RADAR_SENSE_MAX_ELO
          ? 'Non-spoiler Danger Sense (<1300 Elo), quiet mistake notes, and 1 shared lifeline.'
          : 'Quiet retrospective mistake notes with 1 shared lifeline. Danger Radar graduated.',
    };
  }
  return {
    id: 'tournament',
    name: 'Tournament Discipline',
    maxElo: null,
    showOpeningChecklist: false,
    showLiveMoveNotes: false,
    showBlunderAlert: false,
    dangerRadarMode,
    summary: 'Silent recording during play. Full Coach Debrief & Mistake Drills unlock post-match.',
  };
}

export interface RatedDangerRadarReport {
  mode: DangerRadarMode;
  hangingCount: number;
  losingExchangeCount: number;
  totalDangerCount: number;
  /** Strictly populated ONLY when mode === 'direct_highlight'; always empty in 'danger_sense' or 'off'. */
  boardHighlights: Map<Square, ThreatenedPieceInfo>;
  /** Detailed hanging items; strictly populated ONLY when mode === 'direct_highlight'. */
  items: ThreatenedPieceInfo[];
  headline: string;
  prompt: string;
}

/**
 * Evaluates whether any of the player's own pieces (excluding the King, which has its own check indicator)
 * are currently hanging (undefended) or facing a clearly losing exchange. Equal trades ('moderate') are ignored.
 *
 * Non-spoiler guarantee:
 * - Never inspects or highlights opponent hanging pieces.
 * - In 'danger_sense' mode (900–1299 Elo), returns counts and a scan prompt ONLY — boardHighlights and items are strictly empty.
 */
export function evaluateRatedDangerRadar(
  state: GameState,
  playerColor: Color,
  rating: number,
  enabledByUser = true
): RatedDangerRadarReport {
  const mode: DangerRadarMode = enabledByUser
    ? getRatedDangerRadarMode(rating)
    : 'off';

  const emptyReport: RatedDangerRadarReport = {
    mode,
    hangingCount: 0,
    losingExchangeCount: 0,
    totalDangerCount: 0,
    boardHighlights: new Map(),
    items: [],
    headline:
      mode === 'direct_highlight'
        ? 'Piece Safety Clear'
        : mode === 'danger_sense'
        ? 'Danger Sense Clear'
        : 'Danger Radar Off',
    prompt:
      mode === 'off'
        ? ''
        : 'None of your pieces are currently undefended or facing a losing capture.',
  };

  if (mode === 'off' || state.status !== 'playing' || state.turn !== playerColor) {
    return emptyReport;
  }

  const allThreatened = detectThreatenedPieces(state.board, playerColor);
  const dangerous: ThreatenedPieceInfo[] = [];
  for (const info of allThreatened.values()) {
    if (info.piece.type === 'k') continue;
    if (info.level === 'critical' || info.level === 'high') {
      dangerous.push(info);
    }
  }

  if (dangerous.length === 0) {
    return emptyReport;
  }

  // Sort critical (undefended) first, then highest piece value first
  dangerous.sort((a, b) => {
    if (a.level !== b.level) return a.level === 'critical' ? -1 : 1;
    return PIECE_VALUES[b.piece.type] - PIECE_VALUES[a.piece.type];
  });

  const hangingCount = dangerous.filter((d) => d.level === 'critical').length;
  const losingExchangeCount = dangerous.filter((d) => d.level === 'high').length;
  const totalDangerCount = dangerous.length;

  if (mode === 'direct_highlight') {
    const boardHighlights = new Map<Square, ThreatenedPieceInfo>();
    for (const item of dangerous) {
      boardHighlights.set(item.square, item);
    }
    const headline =
      hangingCount > 0
        ? hangingCount === 1 && totalDangerCount === 1
          ? '1 Piece Hanging'
          : `${totalDangerCount} Pieces in Danger`
        : totalDangerCount === 1
        ? '1 Losing Exchange Threat'
        : `${totalDangerCount} Pieces Under Threat`;
    const prompt =
      'Check the highlighted square on the board — decide whether to retreat, defend, block, or counter-attack.';
    return {
      mode,
      hangingCount,
      losingExchangeCount,
      totalDangerCount,
      boardHighlights,
      items: dangerous,
      headline,
      prompt,
    };
  }

  // mode === 'danger_sense' (900–1299 Elo): never reveal squares or piece types
  const headline =
    totalDangerCount === 1
      ? 'Danger Sense · 1 Piece at Risk'
      : `Danger Sense · ${totalDangerCount} Pieces at Risk`;
  const prompt =
    totalDangerCount === 1
      ? 'Pause and scan the whole board before moving — one of your pieces is undefended or faces a losing capture.'
      : `Pause and scan the whole board before moving — ${totalDangerCount} of your pieces are undefended or face losing captures.`;

  return {
    mode,
    hangingCount,
    losingExchangeCount,
    totalDangerCount,
    boardHighlights: new Map(),
    items: [],
    headline,
    prompt,
  };
}

const PIECE_LABEL: Record<PieceType, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

/**
 * Computes total non-pawn, non-king material on the board (both sides combined).
 */
export function computeNonPawnMaterial(state: GameState): number {
  let total = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = state.board[r][c];
      if (!piece || piece.type === 'p' || piece.type === 'k') continue;
      total += PIECE_VALUES[piece.type];
    }
  }
  return total;
}

/**
 * Classifies a position into Opening, Middlegame, or Endgame.
 */
export function classifyGamePhase(
  state: GameState,
  plyIndex: number
): GamePhase {
  const nonPawnMaterial = computeNonPawnMaterial(state);
  // Standard starting non-pawn material is 2*(2*320 + 2*330 + 2*500 + 900) = 6400.
  // <= 2600 corresponds to queenless or simplified rook/minor endgames.
  if (nonPawnMaterial <= 2600) {
    return 'endgame';
  }
  if (plyIndex < 20) {
    return 'opening';
  }
  return 'middlegame';
}

export interface PlyCoachDiagnosis {
  phase: GamePhase;
  leakCategory: LeakCategoryId | null;
  conceptNote: string;
  undoNudge: string;
}

/**
 * Finds the highest-value friendly piece currently hanging (attacked and poorly defended)
 * after the player's move.
 */
function findWorstHangingFriendlyPiece(
  stateAfter: GameState,
  playerColor: Color
): { square: Square; type: PieceType } | null {
  const enemy = oppositeColor(playerColor);
  let worst: { square: Square; type: PieceType; val: number } | null = null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = stateAfter.board[r][c];
      if (!piece || piece.color !== playerColor || piece.type === 'k') continue;
      if (!isSquareAttacked(stateAfter.board, r, c, enemy)) continue;
      const defended = isSquareAttacked(stateAfter.board, r, c, playerColor);
      const val = PIECE_VALUES[piece.type];
      // Undefended piece or high-value piece under attack by lower piece
      if (!defended || val >= PIECE_VALUES.r) {
        if (!worst || val > worst.val) {
          const file = String.fromCharCode(97 + c);
          const rank = String(8 - r);
          worst = {
            square: `${file}${rank}` as Square,
            type: piece.type,
            val,
          };
        }
      }
    }
  }

  return worst ? { square: worst.square, type: worst.type } : null;
}

/**
 * Produces a strictly non-spoiler explanation of why a player's move was good, inaccurate,
 * a mistake, or a blunder—never revealing `bestSan` or exact destination squares.
 */
export function diagnoseRatedPlayerPly(params: {
  stateBefore: GameState;
  stateAfter: GameState;
  plyIndex: number;
  playedMove?: Move;
  bestMove?: Move;
  classification: MoveClassification;
  centipawnLoss: number;
}): PlyCoachDiagnosis {
  const {
    stateBefore,
    stateAfter,
    plyIndex,
    playedMove,
    bestMove,
    classification,
    centipawnLoss,
  } = params;

  const playerColor = stateBefore.turn;
  const phase = classifyGamePhase(stateBefore, plyIndex);

  if (
    classification === 'best' ||
    classification === 'excellent' ||
    classification === 'good'
  ) {
    let positiveNote = 'Solid, disciplined move.';
    if (playedMove?.isCastle) {
      positiveNote = 'King tucked safely away and Rook brought into play.';
    } else if (playedMove?.captured) {
      positiveNote = 'Clean tactical capture maintaining balance.';
    } else if (classification === 'best') {
      positiveNote =
        phase === 'opening'
          ? 'Accurate opening move keeping strong piece harmony.'
          : phase === 'endgame'
          ? 'Precise endgame technique.'
          : 'Strong, principled move matching the position’s demands.';
    } else if (classification === 'excellent') {
      positiveNote = 'Very solid continuation keeping your position sound.';
    }
    return {
      phase,
      leakCategory: null,
      conceptNote: positiveNote,
      undoNudge: '',
    };
  }

  // Evaluate what went wrong without leaking bestMove coordinates or SAN
  const hangingBefore = getTotalHangingRisk(stateBefore.board, playerColor);
  const hangingAfter = getTotalHangingRisk(stateAfter.board, playerColor);
  const worstHanging = findWorstHangingFriendlyPiece(stateAfter, playerColor);

  const playedMovedToBadSquare =
    playedMove &&
    (() => {
      const { row, col } = squareToCoords(playedMove.to);
      const attacked = isSquareAttacked(
        stateAfter.board,
        row,
        col,
        oppositeColor(playerColor)
      );
      if (!attacked) return false;
      const defended = isSquareAttacked(stateAfter.board, row, col, playerColor);
      if (!defended && playedMove.piece.type !== 'p') return true;
      if (playedMove.captured) {
        const see = evaluateSEE(stateBefore.board, playedMove, playerColor);
        return see <= -150;
      }
      return false;
    })();

  // 1. Hanging piece / losing trade
  if (
    playedMovedToBadSquare ||
    (hangingAfter.totalRisk - hangingBefore.totalRisk >= 180 && worstHanging)
  ) {
    const targetPiece = worstHanging
      ? `${PIECE_LABEL[worstHanging.type]} on ${worstHanging.square}`
      : playedMove
      ? `${PIECE_LABEL[playedMove.piece.type]} on ${playedMove.to}`
      : 'a piece';
    const isSevere = classification === 'blunder';
    return {
      phase,
      leakCategory: 'hanging_piece',
      conceptNote: isSevere
        ? `Left your ${targetPiece} vulnerable to capture without adequate defense.`
        : `Your ${targetPiece} became exposed to a losing exchange.`,
      undoNudge:
        'Check which of your pieces are attacked or undefended before committing.',
    };
  }

  // 2. King safety exposure (walked into attack / weakened king shield / delayed castling)
  const kingSqAfter = findKingSquare(stateAfter.board, playerColor);
  const kingInCenterLate =
    phase !== 'endgame' &&
    plyIndex >= 14 &&
    kingSqAfter === (playerColor === 'w' ? 'e1' : 'e8');
  const pushedShieldPawn =
    playedMove &&
    playedMove.piece.type === 'p' &&
    (playedMove.from.startsWith('f') ||
      playedMove.from.startsWith('g') ||
      playedMove.from.startsWith('h')) &&
    kingSqAfter &&
    (kingSqAfter.startsWith('g') || kingSqAfter.startsWith('h'));

  if (
    stateAfter.inCheck ||
    pushedShieldPawn ||
    (kingInCenterLate && centipawnLoss >= 180)
  ) {
    return {
      phase,
      leakCategory: 'king_safety',
      conceptNote: pushedShieldPawn
        ? 'Advancing a pawn in front of your King weakened its shelter.'
        : 'King safety deteriorated — your opponent can generate threats against your King.',
      undoNudge:
        'Look at your King’s safety first: consider castling or defending key approach squares.',
    };
  }

  // 3. Endgame precision
  if (phase === 'endgame') {
    return {
      phase,
      leakCategory: 'endgame_precision',
      conceptNote:
        classification === 'blunder'
          ? 'A critical endgame slip shifted the pawn or king race.'
          : 'Imprecise endgame move — activity or pawn structure lost ground.',
      undoNudge:
        'In simplified positions, prioritize King activity, passed pawns, and defending weak pawns.',
    };
  }

  // 4. Missed tactical shot (best move was a winning capture or forcing check)
  const bestWasTacticalCapture =
    bestMove &&
    (bestMove.captured !== undefined ||
      evaluateCaptureGain(stateBefore.board, bestMove, playerColor) >= 150);

  if (bestWasTacticalCapture && centipawnLoss >= 140) {
    return {
      phase,
      leakCategory: 'missed_tactic',
      conceptNote:
        classification === 'blunder'
          ? 'Missed a decisive tactical shot or material-winning threat.'
          : 'A sharper tactical opportunity was available on the board.',
      undoNudge:
        'Scan forcing moves first: look for checks, undefended enemy pieces, or double attacks.',
    };
  }

  // 5. Opening discipline
  if (phase === 'opening') {
    const principles = analyzeOpeningPrinciples(stateAfter, playerColor);
    const warning = principles.milestones.find((m) => m.status === 'warning');
    return {
      phase,
      leakCategory: 'opening_principles',
      conceptNote: warning
        ? `Opening discipline slipped: ${warning.title.toLowerCase()} needs attention.`
        : 'Lost opening tempo — prioritize rapid piece development and central control.',
      undoNudge:
        'Focus on core opening habits: control the center, develop minor pieces, and prepare to castle.',
    };
  }

  // 6. Positional drift / middlegame planning
  return {
    phase,
    leakCategory: 'positional_drift',
    conceptNote:
      classification === 'blunder'
        ? 'Allowed the opponent to seize strong counterplay or tactical initiative.'
        : 'Passive move that gave your opponent time to improve their pieces.',
    undoNudge:
      'Ask what your opponent is threatening, then activate your least active piece.',
  };
}

export interface RatedConceptHint {
  forPly: number;
  themeLabel: string;
  conceptGuidance: string;
  checklistPrompt: string;
  pieceSquare: Square;
  pieceName: string;
  pieceRevealed: boolean;
}

/**
 * Generates a strictly non-spoiler Concept Hint for the active turn in Rated Journey.
 * Identifies the strategic/tactical theme and which piece matters—never reveals destination square or SAN.
 */
export function generateRatedConceptHint(
  state: GameState
): RatedConceptHint | null {
  if (state.status !== 'playing') return null;
  const legal = generateLegalMoves(state);
  if (legal.length === 0) return null;

  const analysis = analyzeTactics(state, { maxDepth: 4, maxTimeMs: 90 });
  const top = analysis.topMoves[0];
  if (!top) {
    const fallbackSearch = searchMultiPV(state, {
      multiPvCount: 1,
      maxDepth: 3,
      maxTimeMs: 65,
      forCoach: true,
    });
    const best = fallbackSearch.items[0]?.move ?? legal[0];
    const piece = getPieceAt(state.board, best.from);
    return {
      forPly: state.moveHistory.length,
      themeLabel: 'Positional Priority',
      conceptGuidance:
        'Look for a move that improves your piece activity while keeping every piece defended.',
      checklistPrompt: 'Check opponent threats first, then activate your quietest piece.',
      pieceSquare: best.from,
      pieceName: piece ? PIECE_LABEL[piece.type] : 'Piece',
      pieceRevealed: false,
    };
  }

  const piece = getPieceAt(state.board, top.from);
  const pieceName = piece ? PIECE_LABEL[piece.type] : 'Piece';

  let themeLabel = 'Positional Improvement';
  let conceptGuidance =
    'Improve piece coordination and look for active squares controlling the center.';
  let checklistPrompt =
    'Ask which of your pieces has the least scope right now.';

  const threatenedList = Array.from(analysis.threatenedPieces.values());
  const crit = threatenedList.find((t) => t.level === 'critical');
  if (crit) {
    themeLabel = 'Piece Safety First';
    conceptGuidance = `Your ${PIECE_LABEL[crit.piece.type]} on ${crit.square} is in immediate danger — address the threat before attacking.`;
    checklistPrompt =
      'Can you retreat to a safe square, add a defender, or counter-attack with tempo?';
  } else {
    switch (top.tacticalMotif) {
      case 'CHECKMATE':
      case 'FORCED MATE':
        themeLabel = 'Mating Attack';
        conceptGuidance =
          'Your opponent’s King is exposed — look closely at forcing checks.';
        checklistPrompt =
          'List every legal check and see which ones restrict the enemy King’s escape squares.';
        break;
      case 'THREAT RESCUE':
        themeLabel = 'Defend Under Attack';
        conceptGuidance =
          'One of your pieces is threatened — rescue it or counter-defend cleanly.';
        checklistPrompt =
          'Verify whether the target square is safe from enemy recaptures.';
        break;
      case 'FORK':
        themeLabel = 'Double Attack / Fork';
        conceptGuidance =
          'Look for a move that attacks two enemy targets (or the King and a loose piece) at once.';
        checklistPrompt =
          'Spot undefended enemy pieces and see if one of your pieces can hit two simultaneously.';
        break;
      case 'PIN / SKEWER':
        themeLabel = 'Pin or Skewer';
        conceptGuidance =
          'Enemy pieces are lined up on a file, rank, or diagonal — exploit the alignment.';
        checklistPrompt =
          'Scan files and diagonals pointing toward the enemy King or Queen.';
        break;
      case 'DISCOVERED ATTACK':
        themeLabel = 'Discovered Threat';
        conceptGuidance =
          'Moving a blocking piece can unleash a hidden attack behind it.';
        checklistPrompt =
          'Check if your Rook, Bishop, or Queen sits behind another friendly piece.';
        break;
      case 'WINNING CAPTURE':
        themeLabel = 'Material Opportunity';
        conceptGuidance =
          'There is a favorable capture available — count attackers versus defenders carefully.';
        checklistPrompt =
          'Look for an undefended or under-defended enemy piece you can win cleanly.';
        break;
      case 'KING SAFETY':
        themeLabel = 'King Safety';
        conceptGuidance =
          'Securing your King takes priority over side attacks right now.';
        checklistPrompt =
          'Consider castling or fortifying the squares directly around your King.';
        break;
      case 'PASSED PAWN':
        themeLabel = 'Passed Pawn Push';
        conceptGuidance =
          'Your passed pawn is a major asset — support or advance it with care.';
        checklistPrompt =
          'Ensure the advance square is controlled before pushing.';
        break;
      case 'OPEN FILE / 7TH RANK':
        themeLabel = 'Open File Control';
        conceptGuidance =
          'Claim an open file or active rank to maximize your heavy pieces.';
        checklistPrompt =
          'Look for files with no pawns where a Rook can penetrate.';
        break;
      case 'BOOK LINE':
      case 'CENTER & TEMPO':
        themeLabel = 'Center & Development';
        conceptGuidance =
          'Develop an unmoved minor piece or strengthen your grip on the central squares.';
        checklistPrompt =
          'Avoid moving already-developed pieces twice unless meeting a direct threat.';
        break;
      default:
        break;
    }
  }

  return {
    forPly: state.moveHistory.length,
    themeLabel,
    conceptGuidance,
    checklistPrompt,
    pieceSquare: top.from,
    pieceName,
    pieceRevealed: false,
  };
}

export interface PhaseAccuracyBucket {
  phase: GamePhase;
  label: string;
  accuracy: number | null;
  moveCount: number;
  status: 'strong' | 'steady' | 'focus' | 'nodata';
}

export interface LeakSummaryItem {
  category: LeakCategoryId;
  label: string;
  shortLabel: string;
  count: number;
  sharePct: number;
  summary: string;
  studyTip: string;
  puzzleThemes: string[];
  puzzleFocusLabel: string;
}

export interface JourneyCoachDiagnostic {
  gamesAnalyzed: number;
  totalMistakesTracked: number;
  phases: PhaseAccuracyBucket[];
  weakestPhase: PhaseAccuracyBucket | null;
  strongestPhase: PhaseAccuracyBucket | null;
  topLeaks: LeakSummaryItem[];
  primaryLeak: LeakSummaryItem | null;
  headlineSummary: string;
}

export interface MatchPhaseMetrics {
  opening: { accuracy: number | null; moves: number };
  middlegame: { accuracy: number | null; moves: number };
  endgame: { accuracy: number | null; moves: number };
}

export interface DiagnosticHistoryInput {
  accuracy: number;
  blunders: number;
  mistakes: number;
  phaseStats?: MatchPhaseMetrics;
  leakCounts?: Partial<Record<LeakCategoryId, number>>;
}

function phaseStatusForAccuracy(
  accuracy: number | null
): PhaseAccuracyBucket['status'] {
  if (accuracy === null) return 'nodata';
  if (accuracy >= 82) return 'strong';
  if (accuracy >= 68) return 'steady';
  return 'focus';
}

/**
 * Aggregates phase accuracy and recurring mistake categories across recent rated matches
 * (up to the 12 most recent games) so the Journey Hub tells the player exactly where to improve.
 */
export function computeJourneyCoachDiagnostic(
  history: DiagnosticHistoryInput[]
): JourneyCoachDiagnostic {
  const recent = history.slice(0, 12);

  const phaseAccum: Record<GamePhase, { weightedAcc: number; moves: number }> = {
    opening: { weightedAcc: 0, moves: 0 },
    middlegame: { weightedAcc: 0, moves: 0 },
    endgame: { weightedAcc: 0, moves: 0 },
  };

  const leakAccum: Record<LeakCategoryId, number> = {
    hanging_piece: 0,
    missed_tactic: 0,
    king_safety: 0,
    opening_principles: 0,
    positional_drift: 0,
    endgame_precision: 0,
  };

  let gamesWithDiagnostics = 0;

  for (const match of recent) {
    let hasDiag = false;
    if (match.phaseStats) {
      hasDiag = true;
      (['opening', 'middlegame', 'endgame'] as GamePhase[]).forEach((p) => {
        const entry = match.phaseStats?.[p];
        if (entry && entry.accuracy !== null && entry.moves > 0) {
          phaseAccum[p].weightedAcc += entry.accuracy * entry.moves;
          phaseAccum[p].moves += entry.moves;
        }
      });
    }
    if (match.leakCounts) {
      hasDiag = true;
      for (const key of Object.keys(match.leakCounts) as LeakCategoryId[]) {
        const count = match.leakCounts[key] ?? 0;
        if (count > 0 && key in leakAccum) {
          leakAccum[key] += count;
        }
      }
    }
    if (hasDiag) {
      gamesWithDiagnostics++;
    }
  }

  const phaseLabels: Record<GamePhase, string> = {
    opening: 'Opening',
    middlegame: 'Middlegame',
    endgame: 'Endgame',
  };

  const phases: PhaseAccuracyBucket[] = (
    ['opening', 'middlegame', 'endgame'] as GamePhase[]
  ).map((phase) => {
    const acc =
      phaseAccum[phase].moves > 0
        ? Math.round((phaseAccum[phase].weightedAcc / phaseAccum[phase].moves) * 10) /
          10
        : null;
    return {
      phase,
      label: phaseLabels[phase],
      accuracy: acc,
      moveCount: phaseAccum[phase].moves,
      status: phaseStatusForAccuracy(acc),
    };
  });

  const populatedPhases = phases.filter((p) => p.accuracy !== null);
  const weakestPhase =
    populatedPhases.length > 0
      ? [...populatedPhases].sort(
          (a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100)
        )[0]
      : null;
  const strongestPhase =
    populatedPhases.length > 0
      ? [...populatedPhases].sort(
          (a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0)
        )[0]
      : null;

  const totalMistakesTracked = Object.values(leakAccum).reduce(
    (sum, n) => sum + n,
    0
  );

  const topLeaks: LeakSummaryItem[] = (
    Object.keys(leakAccum) as LeakCategoryId[]
  )
    .filter((id) => leakAccum[id] > 0)
    .sort((a, b) => leakAccum[b] - leakAccum[a])
    .map((id) => {
      const meta = LEAK_CATEGORY_META[id];
      const count = leakAccum[id];
      return {
        category: id,
        label: meta.label,
        shortLabel: meta.shortLabel,
        count,
        sharePct:
          totalMistakesTracked > 0
            ? Math.round((count / totalMistakesTracked) * 100)
            : 0,
        summary: meta.summary,
        studyTip: meta.studyTip,
        puzzleThemes: meta.puzzleThemes,
        puzzleFocusLabel: meta.puzzleFocusLabel,
      };
    });

  const primaryLeak = topLeaks[0] ?? null;

  let headlineSummary =
    'Play your first Rated Match to unlock phase accuracy and recurring habit tracking.';
  if (gamesWithDiagnostics > 0) {
    if (primaryLeak && weakestPhase) {
      headlineSummary = `Biggest rating gain opportunity: ${primaryLeak.label} (${primaryLeak.count} recent ${
        primaryLeak.count === 1 ? 'slip' : 'slips'
      }), with ${weakestPhase.label.toLowerCase()} accuracy at ${weakestPhase.accuracy}%.`;
    } else if (primaryLeak) {
      headlineSummary = `Primary focus area: ${primaryLeak.label} (${primaryLeak.sharePct}% of tracked mistakes).`;
    } else if (weakestPhase) {
      headlineSummary = `Clean recent play — keep sharpening your ${weakestPhase.label.toLowerCase()} (${weakestPhase.accuracy}% accuracy).`;
    } else {
      headlineSummary = 'Strong recent discipline with minimal tactical leaks.';
    }
  }

  return {
    gamesAnalyzed: gamesWithDiagnostics,
    totalMistakesTracked,
    phases,
    weakestPhase,
    strongestPhase,
    topLeaks,
    primaryLeak,
    headlineSummary,
  };
}

/**
 * Helper to create a playable TurningPoint-compatible structure from a scored mistake
 * so players can jump straight into interactive Retry Mistake drills without re-running full review.
 */
export interface RatedDebriefMoment {
  plyIndex: number;
  turnNumber: number;
  color: Color;
  playedSan: string;
  bestSan: string;
  bestFrom?: Square;
  bestTo?: Square;
  bestPromotion?: PromotionPieceType;
  centipawnLoss: number;
  classification: MoveClassification;
  phase: GamePhase;
  leakCategory: LeakCategoryId | null;
  conceptNote: string;
}
