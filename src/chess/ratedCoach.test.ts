import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialGameState,
  fenToGameState,
  generateLegalMoves,
  makeMove,
} from './engine';
import {
  classifyGamePhase,
  computeJourneyCoachDiagnostic,
  diagnoseRatedPlayerPly,
  generateRatedConceptHint,
  getRatedCoachTier,
  LEAK_CATEGORY_META,
} from './ratedCoach';
import {
  applyRatedMatchResult,
  createInitialJourneyProfile,
  scoreSinglePlayerPly,
  ScoredPlayerPly,
} from './ratedJourney';

test('getRatedCoachTier scales coaching support progressively across Elo ladder', () => {
  const guided = getRatedCoachTier(650);
  assert.equal(guided.id, 'guided');
  assert.equal(guided.showOpeningChecklist, true);
  assert.equal(guided.showLiveMoveNotes, true);
  assert.equal(guided.showBlunderAlert, true);

  const developing = getRatedCoachTier(1100);
  assert.equal(developing.id, 'developing');
  assert.equal(developing.showOpeningChecklist, true);
  assert.equal(developing.showLiveMoveNotes, true);
  assert.equal(developing.showBlunderAlert, false);

  const focused = getRatedCoachTier(1400);
  assert.equal(focused.id, 'focused');
  assert.equal(focused.showOpeningChecklist, false);
  assert.equal(focused.showLiveMoveNotes, true);

  const tournament = getRatedCoachTier(1750);
  assert.equal(tournament.id, 'tournament');
  assert.equal(tournament.showOpeningChecklist, false);
  assert.equal(tournament.showLiveMoveNotes, false);
});

function requireFen(fen: string) {
  const state = fenToGameState(fen);
  assert.ok(state, `Expected valid FEN: ${fen}`);
  return state;
}

test('classifyGamePhase distinguishes opening, middlegame, and endgame cleanly', () => {
  const start = createInitialGameState();
  assert.equal(classifyGamePhase(start, 4), 'opening');
  assert.equal(classifyGamePhase(start, 24), 'middlegame');

  const endgame = requireFen('4k3/5ppp/8/8/8/8/5PPP/3RK3 w - - 0 38');
  assert.equal(classifyGamePhase(endgame, 10), 'endgame');
});

test('diagnoseRatedPlayerPly detects hanging piece blunder without spoiling bestSan', () => {
  const pos = requireFen(
    'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq - 0 4'
  );
  const legal = generateLegalMoves(pos);
  const blunderMove = legal.find((m) => m.from === 'c3' && m.to === 'd5');
  assert.ok(blunderMove, 'Expected Nxd5 to be legal');
  const stateAfter = makeMove(pos, blunderMove);

  const scored = scoreSinglePlayerPly(pos, stateAfter, 6);
  assert.equal(scored.phase, 'opening');
  assert.ok(scored.conceptNote && scored.conceptNote.length > 10);
  // Must NEVER reveal bestSan inside conceptNote during live play
  if (scored.bestSan !== scored.playedSan) {
    assert.equal(
      scored.conceptNote.includes(scored.bestSan),
      false,
      `Non-spoiler conceptNote must not reveal bestSan (${scored.bestSan}): ${scored.conceptNote}`
    );
  }
  assert.ok(scored.bestFrom && scored.bestTo, 'Should capture drill target squares');
});

test('diagnoseRatedPlayerPly classifies direct undefended piece drop as hanging_piece', () => {
  const pos = requireFen(
    '4k3/ppp2ppp/8/4r3/8/8/PPP2PPP/3Q2K1 w - - 0 22'
  );
  const legal = generateLegalMoves(pos);
  const hangQueen = legal.find((m) => m.from === 'd1' && m.to === 'd5');
  assert.ok(hangQueen);
  const stateAfter = makeMove(pos, hangQueen);

  const diag = diagnoseRatedPlayerPly({
    stateBefore: pos,
    stateAfter,
    plyIndex: 22,
    playedMove: hangQueen,
    classification: 'blunder',
    centipawnLoss: 850,
  });

  assert.equal(diag.leakCategory, 'hanging_piece');
  assert.match(diag.conceptNote, /Queen on d5/i);
  assert.ok(diag.undoNudge.length > 10);
});

test('generateRatedConceptHint provides theme, guidance, and piece square without revealing destination', () => {
  const pos = requireFen(
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4'
  );
  const hint = generateRatedConceptHint(pos);
  assert.ok(hint, 'Expected concept hint on active playing turn');
  assert.ok(hint.themeLabel.length > 0);
  assert.ok(hint.conceptGuidance.length > 10);
  assert.ok(hint.pieceSquare.length === 2);
  assert.equal(hint.pieceRevealed, false);
});

test('applyRatedMatchResult records phaseStats, leakCounts, coachHintsUsed, and top keyMistakes', () => {
  const profile = createInitialJourneyProfile('beginner');
  const plies: ScoredPlayerPly[] = [
    {
      plyIndex: 0,
      turnNumber: 1,
      color: 'w',
      playedSan: 'e4',
      bestSan: 'e4',
      bestFrom: 'e2',
      bestTo: 'e4',
      centipawnLoss: 0,
      deltaWinProb: 0,
      classification: 'best',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: 20,
      phase: 'opening',
      leakCategory: null,
      conceptNote: 'Accurate opening move.',
    },
    {
      plyIndex: 6,
      turnNumber: 4,
      color: 'w',
      playedSan: 'Qh5',
      bestSan: 'Nf3',
      bestFrom: 'g1',
      bestTo: 'f3',
      centipawnLoss: 190,
      deltaWinProb: 0.16,
      classification: 'mistake',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: 25,
      phase: 'opening',
      leakCategory: 'opening_principles',
      conceptNote: 'Opening discipline slipped.',
    },
    {
      plyIndex: 22,
      turnNumber: 12,
      color: 'w',
      playedSan: 'Nd5',
      bestSan: 'Re1',
      bestFrom: 'f1',
      bestTo: 'e1',
      centipawnLoss: 420,
      deltaWinProb: 0.34,
      classification: 'blunder',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: 10,
      phase: 'middlegame',
      leakCategory: 'hanging_piece',
      conceptNote: 'Left your Knight on d5 vulnerable to capture.',
    },
    {
      plyIndex: 24,
      turnNumber: 13,
      color: 'w',
      playedSan: 'c3',
      bestSan: 'c3',
      bestFrom: 'c2',
      bestTo: 'c3',
      centipawnLoss: 10,
      deltaWinProb: 0.01,
      classification: 'best',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: -380,
      phase: 'middlegame',
      leakCategory: null,
      conceptNote: 'Solid move.',
    },
    {
      plyIndex: 26,
      turnNumber: 14,
      color: 'w',
      playedSan: 'd4',
      bestSan: 'd4',
      bestFrom: 'd2',
      bestTo: 'd4',
      centipawnLoss: 15,
      deltaWinProb: 0.01,
      classification: 'best',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: -370,
      phase: 'middlegame',
      leakCategory: null,
      conceptNote: 'Solid move.',
    },
    {
      plyIndex: 42,
      turnNumber: 22,
      color: 'w',
      playedSan: 'Kf2',
      bestSan: 'Ke2',
      bestFrom: 'e1',
      bestTo: 'e2',
      centipawnLoss: 25,
      deltaWinProb: 0.02,
      classification: 'excellent',
      isBookOrForced: false,
      isDecidedPosition: false,
      evalBeforeWhite: -200,
      phase: 'endgame',
      leakCategory: null,
      conceptNote: 'Active king.',
    },
  ];

  const { updatedProfile, summary } = applyRatedMatchResult(profile, {
    opponentElo: 575,
    playerColor: 'w',
    outcome: 'win',
    termination: 'checkmate',
    scoredPlies: plies,
    undosUsed: 0,
    undosAllowed: 3,
    coachHintsUsed: 1,
    totalPlies: 44,
  });

  assert.equal(summary.coachHintsUsed, 1);
  assert.equal(summary.undoPenaltyPct, 12, '1 concept hint applies 12% gain dampening');
  assert.equal(summary.keyMistakes.length, 2);
  assert.equal(summary.keyMistakes[0].turnNumber, 4);
  assert.equal(summary.keyMistakes[1].turnNumber, 12);
  assert.equal(summary.phaseStats.opening.moves, 2);
  assert.equal(summary.phaseStats.middlegame.moves, 3);
  assert.equal(summary.phaseStats.endgame.moves, 1);
  assert.equal(updatedProfile.history[0].coachHintsUsed, 1);
  assert.equal(updatedProfile.history[0].leakCounts?.hanging_piece, 1);
});

test('computeJourneyCoachDiagnostic aggregates multi-game phases and primary recurring leak', () => {
  const diag = computeJourneyCoachDiagnostic([
    {
      accuracy: 74,
      blunders: 2,
      mistakes: 1,
      phaseStats: {
        opening: { accuracy: 86, moves: 8 },
        middlegame: { accuracy: 62, moves: 12 },
        endgame: { accuracy: 78, moves: 6 },
      },
      leakCounts: { hanging_piece: 2, missed_tactic: 1 },
    },
    {
      accuracy: 71,
      blunders: 1,
      mistakes: 2,
      phaseStats: {
        opening: { accuracy: 82, moves: 9 },
        middlegame: { accuracy: 65, moves: 10 },
        endgame: { accuracy: 70, moves: 4 },
      },
      leakCounts: { hanging_piece: 2, opening_principles: 1 },
    },
  ]);

  assert.equal(diag.gamesAnalyzed, 2);
  assert.equal(diag.totalMistakesTracked, 6);
  assert.equal(diag.weakestPhase?.phase, 'middlegame');
  assert.equal(diag.strongestPhase?.phase, 'opening');
  assert.equal(diag.primaryLeak?.category, 'hanging_piece');
  assert.equal(diag.primaryLeak?.count, 4);
  assert.deepEqual(
    diag.primaryLeak?.puzzleThemes,
    LEAK_CATEGORY_META.hanging_piece.puzzleThemes
  );
});
