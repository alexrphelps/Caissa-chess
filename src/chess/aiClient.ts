import { getTargetAIDelayMs, searchBestAIMove } from './ai';
import { AIWorkerRequest, AIWorkerResponse } from './aiWorker';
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

let workerInstance: Worker | null = null;
let workerFailed = false;
let coachWorkerInstance: Worker | null = null;
let coachWorkerFailed = false;
let nextRequestId = 1;

const pendingMoveResolvers = new Map<
  number,
  {
    resolve: (res: AISearchResult) => void;
    reject: (err: unknown) => void;
  }
>();

const pendingCoachResolvers = new Map<
  number,
  {
    resolve: (res: TacticsAnalysis) => void;
    reject: (err: unknown) => void;
  }
>();

const pendingReplayPlyResolvers = new Map<
  number,
  {
    resolve: (res: ReplayPlyCoachInsight) => void;
    reject: (err: unknown) => void;
  }
>();

const pendingFullReviewResolvers = new Map<
  number,
  {
    resolve: (res: GameReviewReport) => void;
    reject: (err: unknown) => void;
    onProgress?: (progress: GameReviewProgressEvent) => void;
  }
>();

const pendingRatedPlyResolvers = new Map<
  number,
  {
    resolve: (res: ScoredPlayerPly) => void;
    reject: (err: unknown) => void;
  }
>();

const pendingRemainingRatedPliesResolvers = new Map<
  number,
  {
    resolve: (res: ScoredPlayerPly[]) => void;
    reject: (err: unknown) => void;
    onProgress?: (completed: number, total: number) => void;
  }
>();

const pendingCalibrationResolvers = new Map<
  number,
  {
    resolve: (res: SavedGamesCalibrationResult) => void;
    reject: (err: unknown) => void;
    onProgress?: (progress: SavedGamesCalibrationProgress) => void;
  }
>();

function getOrCreateWorker(): Worker | null {
  if (workerFailed || typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./aiWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent<AIWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === 'info' || msg.type === 'bestmove') {
          return;
        }
        if (msg.type === 'coach_analysis') {
          const pending = pendingCoachResolvers.get(msg.requestId);
          if (pending) {
            pendingCoachResolvers.delete(msg.requestId);
            pending.resolve(msg.analysis);
          }
          return;
        }
        if (msg.type === 'replay_ply_analysis') {
          const pending = pendingReplayPlyResolvers.get(msg.requestId);
          if (pending) {
            pendingReplayPlyResolvers.delete(msg.requestId);
            pending.resolve(msg.insight);
          }
          return;
        }
        if (msg.type === 'full_game_review_progress') {
          const pending = pendingFullReviewResolvers.get(msg.requestId);
          if (pending?.onProgress) {
            pending.onProgress(msg.progress);
          }
          return;
        }
        if (msg.type === 'full_game_review') {
          const pending = pendingFullReviewResolvers.get(msg.requestId);
          if (pending) {
            pendingFullReviewResolvers.delete(msg.requestId);
            pending.resolve(msg.report);
          }
          return;
        }
        if (msg.type === 'score_rated_ply') {
          const pending = pendingRatedPlyResolvers.get(msg.requestId);
          if (pending) {
            pendingRatedPlyResolvers.delete(msg.requestId);
            pending.resolve(msg.scoredPly);
          }
          return;
        }
        if (msg.type === 'score_remaining_rated_plies_progress') {
          const pending = pendingRemainingRatedPliesResolvers.get(msg.requestId);
          if (pending?.onProgress) {
            pending.onProgress(msg.completed, msg.total);
          }
          return;
        }
        if (msg.type === 'score_remaining_rated_plies') {
          const pending = pendingRemainingRatedPliesResolvers.get(msg.requestId);
          if (pending) {
            pendingRemainingRatedPliesResolvers.delete(msg.requestId);
            pending.resolve(msg.scoredPlies);
          }
          return;
        }
        if (msg.type === 'calibrate_saved_games_progress') {
          const pending = pendingCalibrationResolvers.get(msg.requestId);
          if (pending?.onProgress) {
            pending.onProgress(msg.progress);
          }
          return;
        }
        if (msg.type === 'calibrate_saved_games') {
          const pending = pendingCalibrationResolvers.get(msg.requestId);
          if (pending) {
            pendingCalibrationResolvers.delete(msg.requestId);
            pending.resolve(msg.result);
          }
          return;
        }

        const pending = pendingMoveResolvers.get(msg.requestId);
        if (pending) {
          pendingMoveResolvers.delete(msg.requestId);
          pending.resolve(msg.result);
        }
      };
      workerInstance.onerror = (err) => {
        workerFailed = true;
        for (const [, pending] of pendingMoveResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingCoachResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingReplayPlyResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingFullReviewResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingRatedPlyResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingRemainingRatedPliesResolvers) {
          pending.reject(err);
        }
        for (const [, pending] of pendingCalibrationResolvers) {
          pending.reject(err);
        }
        pendingMoveResolvers.clear();
        pendingCoachResolvers.clear();
        pendingReplayPlyResolvers.clear();
        pendingFullReviewResolvers.clear();
        pendingRatedPlyResolvers.clear();
        pendingRemainingRatedPliesResolvers.clear();
        pendingCalibrationResolvers.clear();
        workerInstance?.terminate();
        workerInstance = null;
      };
    } catch {
      workerFailed = true;
      workerInstance = null;
    }
  }
  return workerInstance;
}

/**
 * Dedicated persistent Web Worker for Tactical Coach deep analysis.
 * Isolated from the AI opponent worker so both keep their own 64 MB
 * transposition tables and history tables hot across the entire match.
 */
function getOrCreateCoachWorker(): Worker | null {
  if (coachWorkerFailed || typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!coachWorkerInstance) {
    try {
      coachWorkerInstance = new Worker(new URL('./aiWorker.ts', import.meta.url), {
        type: 'module',
      });
      coachWorkerInstance.onmessage = (event: MessageEvent<AIWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === 'coach_analysis') {
          const pending = pendingCoachResolvers.get(msg.requestId);
          if (pending) {
            pendingCoachResolvers.delete(msg.requestId);
            pending.resolve(msg.analysis);
          }
        }
      };
      coachWorkerInstance.onerror = (err) => {
        coachWorkerFailed = true;
        for (const [, pending] of pendingCoachResolvers) {
          pending.reject(err);
        }
        pendingCoachResolvers.clear();
        coachWorkerInstance?.terminate();
        coachWorkerInstance = null;
      };
    } catch {
      coachWorkerFailed = true;
      coachWorkerInstance = null;
    }
  }
  return coachWorkerInstance;
}

/**
 * Executes the AI move search asynchronously inside a Web Worker (with graceful main-thread
 * fallback if Worker is unavailable) and applies the human-like cadence delay.
 */
export async function computeAIMoveWithCadence(
  state: GameState,
  difficulty: AIDifficulty,
  signal?: AbortSignal,
  engineConfig?: Partial<ChessEngineConfig>
): Promise<AISearchResult> {
  const blankAbortedResult: AISearchResult = {
    move: null,
    difficulty,
    score: 0,
    depth: 0,
    nodes: 0,
    elapsedMs: 0,
    formattedScore: '0.0',
  };

  if (signal?.aborted) {
    return blankAbortedResult;
  }

  const startWallMs = performance.now();

  const computePromise = new Promise<AISearchResult>((resolve) => {
    if (signal?.aborted) {
      resolve(blankAbortedResult);
      return;
    }

    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(blankAbortedResult);
          return;
        }
        resolve(
          searchBestAIMove(state, difficulty, Math.random, engineConfig)
        );
      }, 16);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(blankAbortedResult);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingMoveResolvers.delete(requestId);
      // Terminate running worker to immediately halt background minimax search
      if (workerInstance) {
        workerInstance.terminate();
        workerInstance = null;
      }
      resolve(blankAbortedResult);
    };

    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingMoveResolvers.set(requestId, {
      resolve: (res) => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(res);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(blankAbortedResult);
        } else {
          resolve(
            searchBestAIMove(state, difficulty, Math.random, engineConfig)
          );
        }
      },
    });

    const payload: AIWorkerRequest = {
      type: 'ai_move',
      requestId,
      state,
      difficulty,
      engineConfig,
    };
    worker.postMessage(payload);
  });

  const result = await computePromise;
  if (signal?.aborted) {
    return result;
  }

  const totalElapsedSoFar = performance.now() - startWallMs;
  const remainingDelayMs = getTargetAIDelayMs(difficulty, totalElapsedSoFar);

  if (remainingDelayMs > 0) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, remainingDelayMs);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      }
    });
  }

  return result;
}

/**
 * Runs a fast, focused search in the AI worker to evaluate the current board
 * from White's perspective when the human offers a draw, paired with a natural
 * minimum cadence so the AI's response feels deliberate and responsive.
 */
export async function evaluatePositionForDrawAsync(
  state: GameState,
  difficulty: AIDifficulty,
  engineConfig?: Partial<ChessEngineConfig>,
  signal?: AbortSignal
): Promise<number | null> {
  if (signal?.aborted || state.status !== 'playing') {
    return null;
  }

  const startWallMs = performance.now();
  const baseDepth = engineConfig?.maxDepth ?? (difficulty === 'novice' ? 2 : 4);
  const evalConfig: Partial<ChessEngineConfig> = {
    ...engineConfig,
    maxDepth: Math.max(3, Math.min(6, baseDepth)),
    maxTimeMs: Math.min(240, engineConfig?.maxTimeMs ?? 240),
    enableQuiescence: true,
    errorProbability: 0,
    errorMarginCentipawns: 0,
  };

  const searchResult = await new Promise<AISearchResult | null>((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(searchBestAIMove(state, difficulty, Math.random, evalConfig));
      }, 16);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingMoveResolvers.delete(requestId);
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingMoveResolvers.set(requestId, {
      resolve: (res) => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(res);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
        } else {
          resolve(searchBestAIMove(state, difficulty, Math.random, evalConfig));
        }
      },
    });

    const payload: AIWorkerRequest = {
      type: 'ai_move',
      requestId,
      state,
      difficulty,
      engineConfig: evalConfig,
    };
    worker.postMessage(payload);
  });

  if (signal?.aborted || !searchResult) {
    return null;
  }

  // Smooth human-like consideration beat (~420ms total)
  const elapsed = performance.now() - startWallMs;
  const remainingMs = Math.max(0, 420 - elapsed);
  if (remainingMs > 0) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, remainingMs);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }

  if (signal?.aborted) return null;
  return searchResult.score;
}

/**
 * Executes the Deep 3000+ GM Focused Multi-PV Tactical Coach analysis inside its
 * dedicated Web Worker so the UI stays 60fps responsive and the Coach's 64 MB
 * transposition table stays warm across turns without colliding with the AI worker.
 */
export async function computeDeepCoachAnalysis(
  state: GameState,
  signal?: AbortSignal,
  engineConfig?: Partial<ChessEngineConfig>,
  coachPlaystyle?: CoachPlaystyleProfile
): Promise<TacticsAnalysis | null> {
  if (signal?.aborted || state.status !== 'playing') return null;

  const targetMaxTimeMs = engineConfig?.maxTimeMs ?? 1850;
  const isExtendedBoost = targetMaxTimeMs > 2500;

  return new Promise<TacticsAnalysis | null>((resolve) => {
    const worker = getOrCreateCoachWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(
          analyzeTacticsDeep(
            state,
            engineConfig?.maxDepth,
            targetMaxTimeMs,
            engineConfig,
            coachPlaystyle
          )
        );
      }, 16);
      const fallbackAbortHandler = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      signal?.addEventListener('abort', fallbackAbortHandler, { once: true });
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      const wasInFlight = pendingCoachResolvers.delete(requestId);
      // Only terminate if an extended "Go Deeper" boost is actively running so a quick
      // move isn't stalled behind a 4s search. For normal searches, keep the dedicated
      // Coach worker alive so its 64 MB transposition table stays hot across turns!
      if (wasInFlight && isExtendedBoost && coachWorkerInstance) {
        coachWorkerInstance.terminate();
        coachWorkerInstance = null;
      }
      resolve(null);
    };

    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingCoachResolvers.set(requestId, {
      resolve: (analysis) => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(analysis);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(
          analyzeTacticsDeep(
            state,
            engineConfig?.maxDepth,
            targetMaxTimeMs,
            engineConfig,
            coachPlaystyle
          )
        );
      },
    });

    const payload: AIWorkerRequest = {
      type: 'coach_analysis',
      requestId,
      state,
      maxDepth: engineConfig?.maxDepth,
      maxTimeMs: targetMaxTimeMs,
      engineConfig,
      coachPlaystyle,
    };
    worker.postMessage(payload);
  });
}

/**
 * Executes Replay Studio per-ply coach analysis inside the Web Worker so stepping
 * through master games or sidelines remains instant and non-blocking.
 */
export async function computeReplayPlyCoachAnalysis(
  stateBefore: GameState | null,
  playedNode: TimelineNode,
  stateAfter: GameState,
  options?: {
    cacheKey?: string;
    maxDepth?: number;
    maxTimeMs?: number;
    signal?: AbortSignal;
  }
): Promise<ReplayPlyCoachInsight | null> {
  const signal = options?.signal;
  if (signal?.aborted) return null;

  const analysisOpts = {
    cacheKey: options?.cacheKey,
    maxDepth: options?.maxDepth,
    maxTimeMs: options?.maxTimeMs,
  };

  return new Promise<ReplayPlyCoachInsight | null>((resolve) => {
    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(analyzeReplayPly(stateBefore, playedNode, stateAfter, analysisOpts));
      }, 16);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingReplayPlyResolvers.delete(requestId);
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingReplayPlyResolvers.set(requestId, {
      resolve: (insight) => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(insight);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(analyzeReplayPly(stateBefore, playedNode, stateAfter, analysisOpts));
      },
    });

    const payload: AIWorkerRequest = {
      type: 'replay_ply_analysis',
      requestId,
      stateBefore,
      playedNode,
      stateAfter,
      cacheKey: options?.cacheKey,
      maxDepth: options?.maxDepth,
      maxTimeMs: options?.maxTimeMs,
    };
    worker.postMessage(payload);
  });
}

/**
 * Runs a full-game accuracy, advantage graph, and turning-point review asynchronously
 * inside the Web Worker with live progress updates.
 */
export async function computeFullGameReviewAsync(
  stateStack: GameState[],
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: GameReviewProgressEvent) => void;
  }
): Promise<GameReviewReport | null> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;
  if (signal?.aborted) return null;

  return new Promise<GameReviewReport | null>((resolve) => {
    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(generateGameReview(stateStack, onProgress));
      }, 24);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingFullReviewResolvers.delete(requestId);
      if (
        workerInstance &&
        pendingMoveResolvers.size === 0 &&
        pendingCoachResolvers.size === 0
      ) {
        workerInstance.terminate();
        workerInstance = null;
      }
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingFullReviewResolvers.set(requestId, {
      onProgress,
      resolve: (report) => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(report);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(generateGameReview(stateStack, onProgress));
      },
    });

    const payload: AIWorkerRequest = {
      type: 'full_game_review',
      requestId,
      stateStack,
    };
    worker.postMessage(payload);
  });
}

/**
 * Silently scores a single player move in the background Web Worker during a Rated Journey game.
 */
export async function scoreRatedPlyAsync(
  stateBefore: GameState,
  stateAfter: GameState,
  plyIndex: number,
  signal?: AbortSignal
): Promise<ScoredPlayerPly | null> {
  if (signal?.aborted) return null;

  return new Promise<ScoredPlayerPly | null>((resolve) => {
    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(scoreSinglePlayerPly(stateBefore, stateAfter, plyIndex));
      }, 24);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingRatedPlyResolvers.delete(requestId);
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingRatedPlyResolvers.set(requestId, {
      resolve: (scored) => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(signal?.aborted ? null : scored);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(
          signal?.aborted
            ? null
            : scoreSinglePlayerPly(stateBefore, stateAfter, plyIndex)
        );
      },
    });

    worker.postMessage({
      type: 'score_rated_ply',
      requestId,
      stateBefore,
      stateAfter,
      plyIndex,
    } satisfies AIWorkerRequest);
  });
}

/**
 * Scores any remaining unscored player plies on Rated Journey match completion.
 */
export async function scoreRemainingRatedPliesAsync(
  stateStack: GameState[],
  playerColor: Color,
  existingScores: Record<number, ScoredPlayerPly>,
  options?: {
    signal?: AbortSignal;
    onProgress?: (completed: number, total: number) => void;
  }
): Promise<ScoredPlayerPly[] | null> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;
  if (signal?.aborted) return null;

  return new Promise<ScoredPlayerPly[] | null>((resolve) => {
    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(
          scoreMissingPlayerPlies(
            stateStack,
            playerColor,
            existingScores,
            onProgress
          )
        );
      }, 20);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingRemainingRatedPliesResolvers.delete(requestId);
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingRemainingRatedPliesResolvers.set(requestId, {
      onProgress,
      resolve: (plies) => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(signal?.aborted ? null : plies);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(
          signal?.aborted
            ? null
            : scoreMissingPlayerPlies(
                stateStack,
                playerColor,
                existingScores,
                onProgress
              )
        );
      },
    });

    worker.postMessage({
      type: 'score_remaining_rated_plies',
      requestId,
      stateStack,
      playerColor,
      existingScores,
    } satisfies AIWorkerRequest);
  });
}

/**
 * Scans saved AI games asynchronously in the Web Worker to estimate an initial Rated Journey tier.
 */
export async function calibrateSavedGamesAsync(
  sessions: StoredGameSession[],
  puzzleRatingPrior?: number | null,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: SavedGamesCalibrationProgress) => void;
  }
): Promise<SavedGamesCalibrationResult | null> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;
  if (signal?.aborted) return null;

  return new Promise<SavedGamesCalibrationResult | null>((resolve) => {
    const worker = getOrCreateWorker();
    if (!worker) {
      const timer = window.setTimeout(() => {
        if (signal?.aborted) {
          resolve(null);
          return;
        }
        resolve(
          calibrateFromSavedSessions(sessions, puzzleRatingPrior, onProgress)
        );
      }, 24);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const requestId = nextRequestId++;
    const abortHandler = () => {
      pendingCalibrationResolvers.delete(requestId);
      resolve(null);
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    pendingCalibrationResolvers.set(requestId, {
      onProgress,
      resolve: (res) => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(signal?.aborted ? null : res);
      },
      reject: () => {
        signal?.removeEventListener('abort', abortHandler);
        resolve(
          signal?.aborted
            ? null
            : calibrateFromSavedSessions(sessions, puzzleRatingPrior, onProgress)
        );
      },
    });

    worker.postMessage({
      type: 'calibrate_saved_games',
      requestId,
      sessions,
      puzzleRatingPrior,
    } satisfies AIWorkerRequest);
  });
}


