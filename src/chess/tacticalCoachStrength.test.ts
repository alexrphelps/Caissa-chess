import assert from 'node:assert/strict';
import test from 'node:test';
import { searchBestAIMove, searchMultiPV } from './ai';
import { buildCoachEngineConfig, DEFAULT_COACH_PLAYSTYLE } from './coachPlaystyle';
import { createInitialGameState, makeMove } from './engine';
import { FastBoard } from './engineCore/board';
import { FastSearchEngine } from './engineCore/search';
import { TranspositionTable } from './engineCore/tt';
import { fenToGameState } from './sessionStorage';
import { analyzeTacticsDeep } from './tacticsHelper';

test('Focused Multi-PV search dramatically reduces nodes vs legacy open-window Multi-PV and matches 3000 AI depth', () => {
  // Complex middlegame position (Ruy Lopez / Italian structure with tactical tension)
  const fen = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9';
  const state = fenToGameState(fen);
  assert.ok(state, 'Test FEN should parse');

  const cfg = buildCoachEngineConfig(DEFAULT_COACH_PLAYSTYLE, 'deep');

  // Deterministic fixed-depth comparison: Focused Multi-PV vs Legacy open-window Multi-PV at depth 8
  const boardFocused = new FastBoard();
  boardFocused.loadFen(fen);
  const engFocused = new FastSearchEngine(new TranspositionTable(16));
  const focusedOut = engFocused.search(boardFocused, {
    maxDepth: 8,
    maxTimeMs: 12000,
    softTimeMs: 12000,
    multiPv: 3,
    focusedMultiPv: true,
    config: cfg,
  });

  const boardLegacy = new FastBoard();
  boardLegacy.loadFen(fen);
  const engLegacy = new FastSearchEngine(new TranspositionTable(16));
  const legacyOut = engLegacy.search(boardLegacy, {
    maxDepth: 8,
    maxTimeMs: 12000,
    softTimeMs: 12000,
    multiPv: 3,
    focusedMultiPv: false,
    config: cfg,
  });

  assert.equal(focusedOut.depth, 8, 'Focused Multi-PV should complete depth 8');
  assert.equal(legacyOut.depth, 8, 'Legacy Multi-PV should complete depth 8');
  assert.ok(focusedOut.multiPvLines && focusedOut.multiPvLines.length === 3, 'Focused Multi-PV should return 3 distinct candidates');
  assert.ok(
    focusedOut.nodes < legacyOut.nodes * 0.6,
    `Expected Focused Multi-PV (${focusedOut.nodes} nodes) to search < 60% of Legacy Multi-PV (${legacyOut.nodes} nodes) at depth 8`
  );

  // Verify the 3 returned moves are strictly distinct
  const moveSet = new Set(focusedOut.multiPvLines.map((l) => l.move));
  assert.equal(moveSet.size, 3, 'Focused Multi-PV lines must be 3 distinct legal moves');

  // Verify analyzeTacticsDeep matches or exceeds 3000-rated AI ('club') depth on this middlegame
  const aiRes = searchBestAIMove(state, 'club');
  const coachRes = analyzeTacticsDeep(state, undefined, 1850, undefined, DEFAULT_COACH_PLAYSTYLE);
  assert.ok(
    coachRes.searchDepth >= aiRes.depth - 1,
    `Expected Deep Tactical Coach depth (${coachRes.searchDepth}) to match/exceed 3000 AI depth (${aiRes.depth})`
  );
  assert.equal(coachRes.topMoves.length, 3);
});

test('Deep Tactical Coach does NOT demote winning tactical sacrifices with negative 1-ply SEE', () => {
  // WAC.001: 1. Qg6!! — Classic Queen sacrifice onto a square attacked by the f7 pawn (1-ply SEE = -900cp)
  // forcing checkmate or decisive win. Previously, the naive -150cp 1-ply SEE penalty risked demoting sacrifices.
  const sacFen = '2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1';
  const state = fenToGameState(sacFen);
  assert.ok(state, 'Sacrifice FEN should parse');

  const analysis = analyzeTacticsDeep(state, 16, 1200, undefined, DEFAULT_COACH_PLAYSTYLE);
  assert.ok(analysis.topMoves.length >= 1);

  const best = analysis.topMoves[0];
  assert.equal(
    best.san.replace(/[+#]/g, ''),
    'Qg6',
    `Expected winning queen sacrifice Qg6!! as #1, got ${best.san} (score ${best.score})`
  );
  assert.ok(
    best.score >= 80000,
    `Expected forced mate evaluation for Qg6!!, got ${best.score}`
  );
});

test('Opening book synergy recommends sound GM openings and immediately overrides on tactical blunders', () => {
  // 1. Standard starting position should recommend a solid GM opening move (e4, d4, Nf3, c4)
  const startState = createInitialGameState();
  const startCoach = analyzeTacticsDeep(startState, 16, 900, undefined, DEFAULT_COACH_PLAYSTYLE);
  assert.ok(startCoach.topMoves.length === 3);
  assert.ok(
    ['e4', 'd4', 'Nf3', 'c4'].includes(startCoach.topMoves[0].san),
    `Expected GM opening move from startpos, got ${startCoach.topMoves[0].san}`
  );

  // 2. Blunder override: after 1. e4 e5 2. Nf3 f6? 3. Nxe5 fxe5? -> 4. Qh5+! crushes
  // Even simpler: Black hangs the Queen on d5 after 1. e4 d5 2. exd5 Qxd5 3. Nc3 Qd6? wait -> hang Queen on e5: 1. e4 e5 2. Nf3 Qe7 3. Bc4 Qh4?? -> 4. Nxh4!
  const blunderFen = 'rnb1kbnr/pppp1ppp/8/4p3/2B1P2q/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4';
  const blunderState = fenToGameState(blunderFen);
  assert.ok(blunderState);

  const blunderCoach = analyzeTacticsDeep(blunderState, 16, 900, undefined, DEFAULT_COACH_PLAYSTYLE);
  assert.equal(
    blunderCoach.topMoves[0].san.replace(/[+#]/g, ''),
    'Nxh4',
    `Coach must override opening book to win hanging Queen with Nxh4, got ${blunderCoach.topMoves[0].san}`
  );
  assert.ok(blunderCoach.topMoves[0].score >= 600, `Expected decisive advantage for Nxh4, got ${blunderCoach.topMoves[0].score}`);
});

test('Boost mode (buildCoachEngineConfig boost) and multi-turn Tactical Coach vs 3000 AI parity', () => {
  const boostCfg = buildCoachEngineConfig(DEFAULT_COACH_PLAYSTYLE, 'boost', undefined, false);
  assert.equal(boostCfg.maxDepth, 22);
  assert.equal(boostCfg.maxTimeMs, 4200);

  const boostEndgameCfg = buildCoachEngineConfig(DEFAULT_COACH_PLAYSTYLE, 'boost', undefined, true);
  assert.equal(boostEndgameCfg.maxDepth, 24);

  // Run an 8-ply sparring sequence from a sharp middlegame (Sicilian Scheveningen/Najdorf):
  // White plays Tactical Coach Deep #1, Black plays 3000-rated AI ('club').
  let state = fenToGameState(
    'r1bq1rk1/1p2bppp/p1np1n2/4p3/4P3/1NN1BP2/PPPQ2PP/R3KB1R w KQ - 2 10'
  );
  assert.ok(state);

  let coachDepthSum = 0;
  let aiDepthSum = 0;
  let coachTurns = 0;
  let aiTurns = 0;
  let lastCoachScore = 0;

  for (let ply = 0; ply < 6 && state.status === 'playing'; ply++) {
    if (state.turn === 'w') {
      const analysis = analyzeTacticsDeep(state, undefined, 1400, undefined, DEFAULT_COACH_PLAYSTYLE);
      assert.ok(analysis.topMoves.length >= 1, `Coach must provide candidates on ply ${ply}`);
      coachDepthSum += analysis.searchDepth;
      coachTurns++;
      lastCoachScore = analysis.topMoves[0].score;
      state = makeMove(state, analysis.topMoves[0].move);
    } else {
      const aiRes = searchBestAIMove(state, 'club');
      assert.ok(aiRes.move, `3000 AI must return a legal move on ply ${ply}`);
      aiDepthSum += aiRes.depth;
      aiTurns++;
      state = makeMove(state, aiRes.move);
    }
  }

  const avgCoachDepth = coachDepthSum / Math.max(1, coachTurns);
  const avgAiDepth = aiDepthSum / Math.max(1, aiTurns);

  assert.ok(
    avgCoachDepth >= avgAiDepth - 0.5,
    `Expected Tactical Coach avg depth (${avgCoachDepth.toFixed(1)}) to rival 3000 AI avg depth (${avgAiDepth.toFixed(1)})`
  );
  assert.ok(
    lastCoachScore > -250,
    `Expected Tactical Coach to hold its own against 3000 AI without blundering (last eval ${lastCoachScore}cp)`
  );

  // Also ensure searchMultiPV directly exports valid focused results
  const directMulti = searchMultiPV(state, {
    multiPvCount: 3,
    maxDepth: 18,
    maxTimeMs: 500,
    forCoach: true,
  });
  assert.ok(directMulti.items.length >= 1, 'Direct searchMultiPV should return ranked candidates');
  assert.ok(directMulti.depth >= 6, `Direct searchMultiPV should reach deep ply, got ${directMulti.depth}`);
});
