import {
  getSharedFastBoard,
  getSharedFastEngine,
  resolveEngineConfig,
  searchBestAIMove,
} from './ai';
import { FastBoard, START_FEN } from './engineCore/board';
import { SearchInfoEvent, fastMoveToUci } from './engineCore/types';
import {
  GameReviewProgressEvent,
  GameReviewReport,
  generateGameReview,
} from './gameReview';
import { ReplayPlyCoachInsight, TimelineNode } from './pgnTypes';
import { analyzeReplayPly } from './replayCoach';
import { analyzeTacticsDeep, TacticsAnalysis } from './tacticsHelper';
import {
  calibrateFromSavedSessions,
  SavedGamesCalibrationProgress,
  SavedGamesCalibrationResult,
  ScoredPlayerPly,
  scoreMissingPlayerPlies,
  scoreSinglePlayerPly,
} from './ratedJourney';
import {
  AIDifficulty,
  AISearchResult,
  ChessEngineConfig,
  CoachPlaystyleProfile,
  Color,
  GameState,
  StoredGameSession,
} from './types';

export type AIWorkerRequest =
  | {
      type?: 'ai_move';
      requestId: number;
      state: GameState;
      difficulty: AIDifficulty;
      engineConfig?: Partial<ChessEngineConfig>;
    }
  | {
      type: 'coach_analysis';
      requestId: number;
      state: GameState;
      maxDepth?: number;
      maxTimeMs?: number;
      engineConfig?: Partial<ChessEngineConfig>;
      coachPlaystyle?: CoachPlaystyleProfile;
    }
  | {
      type: 'replay_ply_analysis';
      requestId: number;
      stateBefore: GameState | null;
      playedNode: TimelineNode;
      stateAfter: GameState;
      cacheKey?: string;
      maxDepth?: number;
      maxTimeMs?: number;
    }
  | {
      type: 'full_game_review';
      requestId: number;
      stateStack: GameState[];
    }
  | {
      type: 'position';
      fen?: string;
      moves?: string[];
      state?: GameState;
    }
  | {
      type: 'go';
      requestId: number;
      movetime?: number;
      depth?: number;
      nodes?: number;
      engineConfig?: Partial<ChessEngineConfig>;
    }
  | {
      type: 'stop';
    }
  | {
      type: 'score_rated_ply';
      requestId: number;
      stateBefore: GameState;
      stateAfter: GameState;
      plyIndex: number;
    }
  | {
      type: 'score_remaining_rated_plies';
      requestId: number;
      stateStack: GameState[];
      playerColor: Color;
      existingScores: Record<number, ScoredPlayerPly>;
    }
  | {
      type: 'calibrate_saved_games';
      requestId: number;
      sessions: StoredGameSession[];
      puzzleRatingPrior?: number | null;
    }
  | {
      type: 'clear_hash';
    };

export type AIWorkerResponse =
  | {
      type: 'ai_move';
      requestId: number;
      result: AISearchResult;
    }
  | {
      type: 'coach_analysis';
      requestId: number;
      analysis: TacticsAnalysis;
    }
  | {
      type: 'replay_ply_analysis';
      requestId: number;
      insight: ReplayPlyCoachInsight;
    }
  | {
      type: 'full_game_review_progress';
      requestId: number;
      progress: GameReviewProgressEvent;
    }
  | {
      type: 'full_game_review';
      requestId: number;
      report: GameReviewReport;
    }
  | {
      type: 'info';
      requestId: number;
      info: SearchInfoEvent;
    }
  | {
      type: 'score_rated_ply';
      requestId: number;
      scoredPly: ScoredPlayerPly;
    }
  | {
      type: 'score_remaining_rated_plies_progress';
      requestId: number;
      completed: number;
      total: number;
    }
  | {
      type: 'score_remaining_rated_plies';
      requestId: number;
      scoredPlies: ScoredPlayerPly[];
    }
  | {
      type: 'calibrate_saved_games_progress';
      requestId: number;
      progress: SavedGamesCalibrationProgress;
    }
  | {
      type: 'calibrate_saved_games';
      requestId: number;
      result: SavedGamesCalibrationResult;
    }
  | {
      type: 'bestmove';
      requestId: number;
      bestmove: string;
      score: number;
      depth: number;
      nodes: number;
      nps: number;
      elapsedMs: number;
      pv: string[];
    };

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<AIWorkerRequest>) => void) | null;
  postMessage: (message: AIWorkerResponse) => void;
};

// Lazily resolved worker-resident FastBoard & FastSearchEngine so dedicated
// Coach workers only allocate their own 64 MB Coach TT (not a duplicate AI TT).
let workerBoard: FastBoard | null = null;
let workerEngine: ReturnType<typeof getSharedFastEngine> | null = null;

function ensureWorkerBoard(): FastBoard {
  if (!workerBoard) workerBoard = getSharedFastBoard();
  return workerBoard;
}

function ensureWorkerEngine(): ReturnType<typeof getSharedFastEngine> {
  if (!workerEngine) workerEngine = getSharedFastEngine();
  return workerEngine;
}

function applyUciMoveToWorkerBoard(uci: string): boolean {
  const board = ensureWorkerBoard();
  const buf = new Int32Array(256);
  const end = board.generateMoves(buf, 0, false);
  const target = uci.trim().toLowerCase();
  for (let i = 0; i < end; i++) {
    const m = buf[i];
    if (fastMoveToUci(m) === target) {
      return board.makeMove(m);
    }
  }
  return false;
}

ctx.onmessage = (event: MessageEvent<AIWorkerRequest>) => {
  const data = event.data;

  if (data.type === 'stop') {
    workerEngine?.requestStop();
    return;
  }

  if (data.type === 'clear_hash') {
    workerEngine?.clearState();
    return;
  }

  if (data.type === 'position') {
    const board = ensureWorkerBoard();
    if (data.state) {
      board.loadGameState(data.state);
    } else {
      board.loadFen(data.fen && data.fen !== 'startpos' ? data.fen : START_FEN);
      if (data.moves && data.moves.length > 0) {
        for (const uci of data.moves) {
          applyUciMoveToWorkerBoard(uci);
        }
      }
    }
    return;
  }

  if (data.type === 'go') {
    const board = ensureWorkerBoard();
    const engine = ensureWorkerEngine();
    const cfg = resolveEngineConfig('club', data.engineConfig);
    const maxTimeMs = data.movetime ?? cfg.maxTimeMs;
    const maxDepth = data.depth ?? cfg.maxDepth;
    const outcome = engine.search(board, {
      maxDepth,
      maxTimeMs,
      softTimeMs: Math.max(20, Math.floor(maxTimeMs * 0.45)),
      maxNodes: data.nodes,
      config: cfg,
      onInfo: (info) => {
        ctx.postMessage({
          type: 'info',
          requestId: data.requestId,
          info,
        });
      },
    });

    ctx.postMessage({
      type: 'bestmove',
      requestId: data.requestId,
      bestmove: outcome.bestUci,
      score: outcome.score,
      depth: outcome.depth,
      nodes: outcome.nodes,
      nps: outcome.nps,
      elapsedMs: outcome.elapsedMs,
      pv: outcome.pv.map(fastMoveToUci),
    });
    return;
  }

  if (data.type === 'coach_analysis') {
    const analysis = analyzeTacticsDeep(
      data.state,
      data.maxDepth,
      data.maxTimeMs,
      data.engineConfig,
      data.coachPlaystyle
    );
    const response: AIWorkerResponse = {
      type: 'coach_analysis',
      requestId: data.requestId,
      analysis,
    };
    ctx.postMessage(response);
    return;
  }

  if (data.type === 'replay_ply_analysis') {
    const insight = analyzeReplayPly(
      data.stateBefore,
      data.playedNode,
      data.stateAfter,
      {
        cacheKey: data.cacheKey,
        maxDepth: data.maxDepth,
        maxTimeMs: data.maxTimeMs,
      }
    );
    const response: AIWorkerResponse = {
      type: 'replay_ply_analysis',
      requestId: data.requestId,
      insight,
    };
    ctx.postMessage(response);
    return;
  }

  if (data.type === 'full_game_review') {
    const report = generateGameReview(data.stateStack, (progress) => {
      ctx.postMessage({
        type: 'full_game_review_progress',
        requestId: data.requestId,
        progress,
      });
    });
    const response: AIWorkerResponse = {
      type: 'full_game_review',
      requestId: data.requestId,
      report,
    };
    ctx.postMessage(response);
    return;
  }

  if (data.type === 'score_rated_ply') {
    const scoredPly = scoreSinglePlayerPly(
      data.stateBefore,
      data.stateAfter,
      data.plyIndex
    );
    ctx.postMessage({
      type: 'score_rated_ply',
      requestId: data.requestId,
      scoredPly,
    });
    return;
  }

  if (data.type === 'score_remaining_rated_plies') {
    const scoredPlies = scoreMissingPlayerPlies(
      data.stateStack,
      data.playerColor,
      data.existingScores,
      (completed, total) => {
        ctx.postMessage({
          type: 'score_remaining_rated_plies_progress',
          requestId: data.requestId,
          completed,
          total,
        });
      }
    );
    ctx.postMessage({
      type: 'score_remaining_rated_plies',
      requestId: data.requestId,
      scoredPlies,
    });
    return;
  }

  if (data.type === 'calibrate_saved_games') {
    const result = calibrateFromSavedSessions(
      data.sessions,
      data.puzzleRatingPrior,
      (progress) => {
        ctx.postMessage({
          type: 'calibrate_saved_games_progress',
          requestId: data.requestId,
          progress,
        });
      }
    );
    ctx.postMessage({
      type: 'calibrate_saved_games',
      requestId: data.requestId,
      result,
    });
    return;
  }

  const { requestId, state, difficulty, engineConfig } = data;
  const result = searchBestAIMove(
    state,
    difficulty,
    Math.random,
    engineConfig
  );
  const response: AIWorkerResponse = {
    type: 'ai_move',
    requestId,
    result,
  };
  ctx.postMessage(response);
};
