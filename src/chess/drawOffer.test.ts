import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDrawByAgreement,
  createInitialGameState,
  fenToGameState,
} from './engine';
import {
  AI_OFFER_COOLDOWN_PLIES,
  analyzeBoardDrawProfile,
  canHumanOfferDraw,
  DrawOfferHistoryState,
  evaluateAIDrawOffer,
  evaluateHumanDrawOffer,
  HUMAN_OFFER_COOLDOWN_PLIES,
  INITIAL_DRAW_HISTORY,
  MAX_UNSOLICITED_AI_DRAW_OFFERS,
} from './drawOffer';
import { GameState } from './types';

function withPlies(state: GameState, plyCount: number): GameState {
  const dummyRecord = {
    move: {
      from: 'e2',
      to: 'e4',
      piece: { type: 'p' as const, color: 'w' as const },
    },
    san: 'e4',
    fenHash: 'hash',
    turnNumber: 1,
    color: 'w' as const,
  };
  return {
    ...state,
    moveHistory: Array.from({ length: plyCount }, (_, idx) => ({
      ...dummyRecord,
      turnNumber: Math.floor(idx / 2) + 1,
      color: idx % 2 === 0 ? 'w' : 'b',
    })),
    fullMoveNumber: Math.floor(plyCount / 2) + 1,
  };
}

test('applyDrawByAgreement transitions active game cleanly and immutably', () => {
  const initial = createInitialGameState();
  const drawn = applyDrawByAgreement(initial);

  assert.equal(initial.status, 'playing');
  assert.equal(initial.winner, null);
  assert.equal(drawn.status, 'draw_agreement');
  assert.equal(drawn.winner, 'draw');

  // Calling again on an already-concluded game is a no-op
  assert.equal(applyDrawByAgreement(drawn), drawn);
});

test('analyzeBoardDrawProfile detects opposite-colored bishops endgame', () => {
  // White has light-squared bishop on d4 (row 4, col 3 -> odd) and Black has dark-squared bishop on d5 (row 3, col 3 -> even)
  const ocbFen = '4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 6 32';
  const state = fenToGameState(ocbFen);
  assert.ok(state);

  const profile = analyzeBoardDrawProfile(state);
  assert.equal(profile.isOppositeColoredBishopsEndgame, true);
  assert.equal(profile.isEndgame, true);
  assert.equal(profile.isEqualRookEndgame, false);
});

test('analyzeBoardDrawProfile detects equal rook endgame', () => {
  const rookFen = '4k3/5pp1/8/8/8/8/5PP1/3RK2r w - - 10 35';
  const state = fenToGameState(rookFen);
  assert.ok(state);

  const profile = analyzeBoardDrawProfile(state);
  assert.equal(profile.isEqualRookEndgame, true);
  assert.equal(profile.isEndgame, true);
});

test('evaluateHumanDrawOffer declines premature opening draws when position is equal', () => {
  const opening = withPlies(createInitialGameState(), 4);
  const res = evaluateHumanDrawOffer({
    gameState: opening,
    aiColor: 'b',
    aiElo: 1400,
    engineEvalWhiteCp: 15,
  });

  assert.equal(res.accept, false);
  assert.ok(res.factors.includes('too_early_opening'));
});

test('evaluateHumanDrawOffer accepts even early if AI is down decisively', () => {
  const opening = withPlies(createInitialGameState(), 6);
  // White is +450 cp (AI playing Black is -450 cp)
  const res = evaluateHumanDrawOffer({
    gameState: opening,
    aiColor: 'b',
    aiElo: 2000,
    engineEvalWhiteCp: 450,
  });

  assert.equal(res.accept, true);
  assert.ok(res.factors.includes('ai_losing_position'));
});

test('evaluateHumanDrawOffer always declines when AI holds a clear winning edge or mate', () => {
  const endgame = withPlies(
    fenToGameState('4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 18 35')!,
    60
  );

  // Black (AI) is ahead by +220 cp (-220 White perspective)
  const winningRes = evaluateHumanDrawOffer({
    gameState: endgame,
    aiColor: 'b',
    aiElo: 1200,
    engineEvalWhiteCp: -220,
  });
  assert.equal(winningRes.accept, false);

  // Forced mate for AI (White)
  const mateRes = evaluateHumanDrawOffer({
    gameState: endgame,
    aiColor: 'w',
    aiElo: 1800,
    engineEvalWhiteCp: 20000,
  });
  assert.equal(mateRes.accept, false);
  assert.ok(mateRes.factors.includes('forced_mate_for_ai'));
});

test('evaluateHumanDrawOffer accepts dead-even opposite-colored bishops endgame', () => {
  const ocb = withPlies(
    fenToGameState('4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 14 32')!,
    44
  );

  const res = evaluateHumanDrawOffer({
    gameState: ocb,
    aiColor: 'b',
    aiElo: 2200,
    engineEvalWhiteCp: -25, // AI even slightly better by 0.25 pawns, still accepts OCB draw
  });

  assert.equal(res.accept, true);
  assert.ok(res.factors.includes('opposite_colored_bishops'));
});

test('evaluateHumanDrawOffer accepts stagnant high 50-move clock position', () => {
  const quiet = withPlies(
    fenToGameState('4k3/5pp1/8/3r4/3R4/8/5PP1/4K3 w - - 62 55')!,
    80
  );

  const res = evaluateHumanDrawOffer({
    gameState: quiet,
    aiColor: 'b',
    aiElo: 2400,
    engineEvalWhiteCp: -30,
  });

  assert.equal(res.accept, true);
  assert.ok(res.factors.includes('extended_quiet_play'));
});

test('evaluateHumanDrawOffer hides exact eval score in Rated Journey non-spoiler mode', () => {
  const middlegame = withPlies(createInitialGameState(), 24);
  const res = evaluateHumanDrawOffer({
    gameState: middlegame,
    aiColor: 'b',
    aiElo: 1500,
    engineEvalWhiteCp: -280,
    isRatedJourney: true,
  });

  assert.equal(res.accept, false);
  assert.equal(res.reason.includes('-2.8'), false);
  assert.equal(res.reason.includes('+2.8'), false);
});

test('evaluateAIDrawOffer proposes draw in dead-even opposite-colored bishops endgame', () => {
  const ocb = withPlies(
    fenToGameState('4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 12 28')!,
    34
  );

  const proposal = evaluateAIDrawOffer({
    nextState: ocb,
    aiColor: 'b',
    aiElo: 1600,
    engineEvalWhiteCp: 10,
    recentWhiteEvalsCp: [12, 8, 10],
    history: INITIAL_DRAW_HISTORY,
  });

  assert.equal(proposal.shouldOffer, true);
  assert.equal(proposal.trigger, 'opposite_bishops');
});

test('evaluateAIDrawOffer proposes draw on stagnant 50-move drift', () => {
  const quiet = withPlies(
    fenToGameState('4k3/5pp1/8/3r4/3R4/8/5PP1/4K3 w - - 36 40')!,
    60
  );

  const proposal = evaluateAIDrawOffer({
    nextState: quiet,
    aiColor: 'b',
    aiElo: 1800,
    engineEvalWhiteCp: 5,
    recentWhiteEvalsCp: [0, 5],
    history: INITIAL_DRAW_HISTORY,
  });

  assert.equal(proposal.shouldOffer, true);
  assert.equal(proposal.trigger, 'stagnant_position');
});

test('evaluateAIDrawOffer proposes draw on imminent repetition loop', () => {
  const base = withPlies(createInitialGameState(), 22);
  const repeating: GameState = {
    ...base,
    positionCounts: { repeated_pos: 2 },
  };

  const proposal = evaluateAIDrawOffer({
    nextState: repeating,
    aiColor: 'b',
    aiElo: 1500,
    engineEvalWhiteCp: 20,
    recentWhiteEvalsCp: [20, 20],
    history: INITIAL_DRAW_HISTORY,
  });

  assert.equal(proposal.shouldOffer, true);
  assert.equal(proposal.trigger, 'repetition_loop');
});

test('evaluateAIDrawOffer does NOT propose draw when winning or during cooldown', () => {
  const ocb = withPlies(
    fenToGameState('4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 12 28')!,
    34
  );

  // Winning (+180 cp for Black AI) -> no offer
  const winningProposal = evaluateAIDrawOffer({
    nextState: ocb,
    aiColor: 'b',
    aiElo: 1600,
    engineEvalWhiteCp: -180,
    recentWhiteEvalsCp: [-180],
    history: INITIAL_DRAW_HISTORY,
  });
  assert.equal(winningProposal.shouldOffer, false);

  // Within cooldown window -> no offer
  const recentHistory: DrawOfferHistoryState = {
    lastHumanDeclinedAtPly: null,
    lastAiOfferAtPly: 34 - (AI_OFFER_COOLDOWN_PLIES - 2),
    aiOffersCount: 1,
    usedDefensiveOffer: false,
  };
  const cooldownProposal = evaluateAIDrawOffer({
    nextState: ocb,
    aiColor: 'b',
    aiElo: 1600,
    engineEvalWhiteCp: 0,
    recentWhiteEvalsCp: [0],
    history: recentHistory,
  });
  assert.equal(cooldownProposal.shouldOffer, false);

  // Exceeded max offers cap on non-emergency position -> no offer
  const maxedHistory: DrawOfferHistoryState = {
    lastHumanDeclinedAtPly: null,
    lastAiOfferAtPly: 10,
    aiOffersCount: MAX_UNSOLICITED_AI_DRAW_OFFERS,
    usedDefensiveOffer: false,
  };
  const maxedProposal = evaluateAIDrawOffer({
    nextState: ocb,
    aiColor: 'b',
    aiElo: 1600,
    engineEvalWhiteCp: 0,
    recentWhiteEvalsCp: [0],
    history: maxedHistory,
  });
  assert.equal(maxedProposal.shouldOffer, false);
});

test('evaluateAIDrawOffer proposes draw on prolonged flat equality', () => {
  const simplified = withPlies(
    fenToGameState('4k3/2r2pp1/4n3/8/8/4N3/2R2PP1/4K3 w - - 8 30')!,
    46
  );

  const proposal = evaluateAIDrawOffer({
    nextState: simplified,
    aiColor: 'b',
    aiElo: 1700,
    engineEvalWhiteCp: 10,
    recentWhiteEvalsCp: [5, -10, 15, 0, -5, 10],
    history: INITIAL_DRAW_HISTORY,
  });

  assert.equal(proposal.shouldOffer, true);
  assert.equal(proposal.trigger, 'prolonged_equality');
});

test('canHumanOfferDraw enforces cooldown and blocks when offer is pending or game ended', () => {
  const stateAtPly10 = withPlies(createInitialGameState(), 10);

  // Allowed initially
  assert.equal(
    canHumanOfferDraw({
      gameState: stateAtPly10,
      pendingOffer: null,
      history: INITIAL_DRAW_HISTORY,
      isEvaluatingOffer: false,
    }).allowed,
    true
  );

  // Blocked during cooldown
  const declinedHistory: DrawOfferHistoryState = {
    ...INITIAL_DRAW_HISTORY,
    lastHumanDeclinedAtPly: 10,
  };
  const blocked = canHumanOfferDraw({
    gameState: withPlies(createInitialGameState(), 10 + HUMAN_OFFER_COOLDOWN_PLIES - 1),
    pendingOffer: null,
    history: declinedHistory,
    isEvaluatingOffer: false,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.pliesRemaining, 1);

  // Re-allowed once cooldown elapses
  const unblocked = canHumanOfferDraw({
    gameState: withPlies(createInitialGameState(), 10 + HUMAN_OFFER_COOLDOWN_PLIES),
    pendingOffer: null,
    history: declinedHistory,
    isEvaluatingOffer: false,
  });
  assert.equal(unblocked.allowed, true);

  // Blocked when game already ended
  assert.equal(
    canHumanOfferDraw({
      gameState: applyDrawByAgreement(stateAtPly10),
      pendingOffer: null,
      history: INITIAL_DRAW_HISTORY,
      isEvaluatingOffer: false,
    }).allowed,
    false
  );
});

test('custom endgame FEN with empty moveHistory evaluates draw thresholds accurately using fullMoveNumber', () => {
  const customOcb = fenToGameState('4k3/5pp1/8/3b4/3B4/8/5PP1/4K3 w - - 14 32');
  assert.ok(customOcb);
  assert.equal(customOcb.moveHistory.length, 0);

  const humanEval = evaluateHumanDrawOffer({
    gameState: customOcb,
    aiColor: 'b',
    aiElo: 1800,
    engineEvalWhiteCp: 0,
  });
  assert.equal(humanEval.accept, true);

  const aiProposal = evaluateAIDrawOffer({
    nextState: customOcb,
    aiColor: 'b',
    aiElo: 1800,
    engineEvalWhiteCp: 0,
    recentWhiteEvalsCp: [0],
    history: INITIAL_DRAW_HISTORY,
  });
  assert.equal(aiProposal.shouldOffer, true);
  assert.equal(aiProposal.trigger, 'opposite_bishops');
});

