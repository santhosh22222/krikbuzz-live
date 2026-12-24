import {
  BallRecord,
  BatterStats,
  BowlerStats,
  FallOfWicket,
  InningsScorecard,
  InningsSummaryRecord,
  MatchRecord,
  MatchScorecard,
  OverSummary,
  PredictionBucket,
} from './types.js';

/** Convert legal balls count to cricket overs string e.g. 0 -> "0.0", 7 -> "1.1", 12 -> "2.0" */
export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const overs = Math.floor(safe / 6);
  const balls = safe % 6;
  return `${overs}.${balls}`;
}

/** Calculate run rate rounded to 2 decimal places (legal balls only) */
export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/** Bucket mapping for over predictions: 0-5, 6-10, 11+ */
export function getRunsBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

/**
 * Score a prediction against actual runs in the over:
 * - Exact bucket: 10 points
 * - Adjacent bucket: 3 points
 * - Otherwise: 0 points
 */
export function scorePrediction(predicted: PredictionBucket, actualRuns: number): {
  points: number;
  actualBucket: PredictionBucket;
  isExact: boolean;
  isNear: boolean;
} {
  const actualBucket = getRunsBucket(actualRuns);
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);
  if (diff === 0) {
    return { points: 10, actualBucket, isExact: true, isNear: false };
  }
  if (diff === 1) {
    return { points: 3, actualBucket, isExact: false, isNear: true };
  }
  return { points: 0, actualBucket, isExact: false, isNear: false };
}

/** Compact label for a ball pill inside "This over" / over summary */
export function formatBallBadge(ball: BallRecord): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.runsOffBat > 0 ? `${ball.runsOffBat}nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.extras}b`;
  if (ball.extraType === 'legbye') return `${ball.extras}lb`;
  return String(ball.runsOffBat);
}

/**
 * Pure deterministic scorecard computation strictly from stored ball records.
 * Used on both server (for API/WS/AI grounding) and client (for offline PWA resilience).
 */
export function computeInningsScorecard(
  match: MatchRecord,
  balls: BallRecord[],
  inningsNumber: 1 | 2
): InningsScorecard {
  const firstIsA = match.battingFirst === 'A';
  const battingTeamObj =
    inningsNumber === 1 ? (firstIsA ? match.teamA : match.teamB) : firstIsA ? match.teamB : match.teamA;
  const bowlingTeamObj =
    inningsNumber === 1 ? (firstIsA ? match.teamB : match.teamA) : firstIsA ? match.teamA : match.teamB;

  const innBalls = balls.filter((b) => b.innings === inningsNumber);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;

  const batterMap = new Map<string, BatterStats>();
  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, dismissal: null };
      batterMap.set(name, b);
    }
    return b;
  };

  const bowlerMap = new Map<string, BowlerStats & { runsByOver: Map<number, number>; legalByOver: Map<number, number> }>();
  const ensureBowler = (name: string) => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        overs: '0.0',
        legalBalls: 0,
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        runsByOver: new Map(),
        legalByOver: new Map(),
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, OverSummary>();

  for (const ball of innBalls) {
    runs += ball.totalRuns;
    extras += ball.extras;
    if (ball.isLegal) legalBalls += 1;
    if (ball.runsOffBat === 4) fours += 1;
    if (ball.runsOffBat === 6) sixes += 1;
    if (ball.isLegal && ball.totalRuns === 0 && !ball.isWicket) dotBalls += 1;

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    batter.runs += ball.runsOffBat;
    // By cricket laws: wide does not count as ball faced; no-ball does count as ball faced
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : 0;

    const bowler = ensureBowler(ball.bowler);
    // Byes and leg-byes are not debited against the bowler
    const bowlerRuns = ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.totalRuns;
    bowler.runs += bowlerRuns;
    if (ball.isLegal) {
      bowler.legalBalls += 1;
      bowler.legalByOver.set(ball.over, (bowler.legalByOver.get(ball.over) ?? 0) + 1);
    }
    bowler.runsByOver.set(ball.over, (bowler.runsByOver.get(ball.over) ?? 0) + bowlerRuns);

    if (ball.isWicket) {
      wickets += 1;
      const dismissedName = ball.dismissedPlayer || ball.batter;
      const dismissedBatter = ensureBatter(dismissedName);
      dismissedBatter.out = true;
      dismissedBatter.dismissal =
        ball.wicketType === 'run out'
          ? 'run out'
          : `${ball.wicketType || 'out'} b ${ball.bowler}`;

      if (ball.wicketType !== 'run out') {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: dismissedName,
        bowler: ball.bowler,
        wicketType: ball.wicketType || 'out',
      });
    }

    let overSum = overMap.get(ball.over);
    if (!overSum) {
      overSum = {
        innings: inningsNumber,
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        bowler: ball.bowler,
        balls: [],
      };
      overMap.set(ball.over, overSum);
    }
    overSum.runs += ball.totalRuns;
    if (ball.isWicket) overSum.wickets += 1;
    if (ball.isLegal) overSum.legalBalls += 1;
    if (overSum.legalBalls >= 6) overSum.completed = true;
    overSum.bowler = ball.bowler;
    overSum.balls.push(formatBallBadge(ball));
  }

  const bowlers: BowlerStats[] = Array.from(bowlerMap.values()).map((bw) => {
    let maidens = 0;
    for (const [ov, lBalls] of bw.legalByOver.entries()) {
      if (lBalls >= 6 && (bw.runsByOver.get(ov) ?? 0) === 0) {
        maidens += 1;
      }
    }
    return {
      name: bw.name,
      overs: formatOvers(bw.legalBalls),
      legalBalls: bw.legalBalls,
      maidens,
      runs: bw.runs,
      wickets: bw.wickets,
      economy: calculateRunRate(bw.runs, bw.legalBalls),
    };
  });

  const maxBalls = match.maxOvers * 6;
  const completed =
    innBalls.length > 0 &&
    (wickets >= 10 || legalBalls >= maxBalls || (inningsNumber === 2 && match.target !== null && runs >= match.target));

  return {
    innings: inningsNumber,
    battingTeam: battingTeamObj.code,
    bowlingTeam: bowlingTeamObj.code,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    fours,
    sixes,
    dotBalls,
    completed,
    batters: Array.from(batterMap.values()),
    bowlers,
    fallOfWickets,
    overSummaries: Array.from(overMap.values()).sort((a, b) => a.over - b.over),
  };
}

/**
 * Computes full live match scorecard, target/chase equation, top scorer, best bowler,
 * current crease pair, and next predictable over number.
 */
export function computeMatchScorecard(
  match: MatchRecord,
  balls: BallRecord[],
  summaries: InningsSummaryRecord[] = []
): MatchScorecard {
  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);
  const inn1 = computeInningsScorecard(match, sortedBalls, 1);
  const hasInn2 = sortedBalls.some((b) => b.innings === 2);
  const innings: InningsScorecard[] = hasInn2 ? [inn1, computeInningsScorecard(match, sortedBalls, 2)] : [inn1];

  const activeInnNumber: 1 | 2 = hasInn2 ? 2 : 1;
  const activeInn = innings[activeInnNumber - 1];
  const target = inn1.completed ? inn1.runs + 1 : match.target;

  const maxBalls = match.maxOvers * 6;
  let requiredRuns: number | null = null;
  let ballsRemaining: number | null = null;
  let requiredRunRate: number | null = null;
  let status = match.status;
  let resultText = match.resultText;

  if (activeInnNumber === 2 && target !== null) {
    requiredRuns = Math.max(0, target - activeInn.runs);
    ballsRemaining = Math.max(0, maxBalls - activeInn.legalBalls);
    requiredRunRate = ballsRemaining > 0 ? calculateRunRate(requiredRuns, ballsRemaining) : 0;

    if (activeInn.runs >= target) {
      status = 'completed';
      const wktsLeft = Math.max(0, 10 - activeInn.wickets);
      resultText = `${activeInn.battingTeam} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (activeInn.completed) {
      status = 'completed';
      if (activeInn.runs === target - 1) {
        resultText = 'Match tied';
      } else {
        const margin = target - 1 - activeInn.runs;
        resultText = `${activeInn.bowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    } else {
      status = 'live';
    }
  } else if (inn1.completed && !hasInn2) {
    status = 'innings_break';
  } else if (sortedBalls.length > 0) {
    status = 'live';
  }

  // Derive active striker, non-striker, bowler
  let currentStriker: string | null = null;
  let currentNonStriker: string | null = null;
  let currentBowler: string | null = null;
  const activeBalls = sortedBalls.filter((b) => b.innings === activeInnNumber);
  if (activeBalls.length > 0) {
    const last = activeBalls[activeBalls.length - 1];
    currentBowler = last.bowler;
    currentStriker = last.batter;
    currentNonStriker = last.nonStriker;
    // Rotate crease visually on odd runs if not wicket
    if (!last.isWicket && last.runsOffBat % 2 === 1) {
      [currentStriker, currentNonStriker] = [currentNonStriker, currentStriker];
    }
    // End of over swaps strike
    if (last.isLegal && activeInn.legalBalls % 6 === 0) {
      [currentStriker, currentNonStriker] = [currentNonStriker, currentStriker];
    }
    // If striker was dismissed, next batter comes in
    if (last.isWicket && (last.dismissedPlayer === currentStriker || !last.dismissedPlayer)) {
      const battingTeam = activeInn.battingTeam === match.teamA.code ? match.teamA : match.teamB;
      const used = new Set(activeInn.batters.map((b) => b.name));
      const next = battingTeam.players.find((p) => !used.has(p));
      if (next) currentStriker = next;
    }
  }

  const currentOverNumber = Math.floor(activeInn.legalBalls / 6) + 1;
  // Next over that has NOT started yet (open for predictions)
  const nextPredictableOver =
    activeInn.legalBalls % 6 === 0 && !activeBalls.some((b) => b.over === currentOverNumber)
      ? currentOverNumber
      : currentOverNumber + 1;

  const currentOverObj = activeInn.overSummaries.find((o) => o.over === currentOverNumber);
  const lastCompletedOverObj =
    !currentOverObj && activeInn.overSummaries.length > 0
      ? activeInn.overSummaries[activeInn.overSummaries.length - 1]
      : undefined;
  const thisOver = (currentOverObj ?? lastCompletedOverObj)?.balls ?? [];

  // Aggregate across both innings for top scorer and best bowler
  const allBatters = innings.flatMap((i) => i.batters);
  const topScorer =
    allBatters.length > 0
      ? [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
      : null;

  const allBowlers = innings.flatMap((i) => i.bowlers);
  const bestBowler =
    allBowlers.length > 0
      ? [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legalBalls - a.legalBalls)[0]
      : null;

  const recentOvers = [...innings.flatMap((i) => i.overSummaries)].slice(-6).reverse();

  return {
    matchId: match.id,
    seq: sortedBalls.length > 0 ? sortedBalls[sortedBalls.length - 1].seq : 0,
    status,
    currentInnings: activeInnNumber,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    resultText,
    currentStriker,
    currentNonStriker,
    currentBowler,
    thisOver,
    currentOverNumber: Math.min(currentOverNumber, match.maxOvers),
    nextPredictableOver: Math.min(nextPredictableOver, match.maxOvers),
    innings,
    recentOvers,
    topScorer,
    bestBowler,
    summaries,
  };
}

/** Determine whether a prediction for (innings, over) is locked */
export function isOverLocked(balls: BallRecord[], innings: 1 | 2, over: number): boolean {
  return balls.some((b) => b.innings === innings && b.over >= over);
}

/** Determine whether an over is fully completed (6 legal balls or innings ended after that over) */
export function isOverComplete(
  balls: BallRecord[],
  innings: 1 | 2,
  over: number,
  maxOvers: number
): { complete: boolean; totalRuns: number } {
  const ovBalls = balls.filter((b) => b.innings === innings && b.over === over);
  if (ovBalls.length === 0) return { complete: false, totalRuns: 0 };
  const legal = ovBalls.filter((b) => b.isLegal).length;
  const totalRuns = ovBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const innBalls = balls.filter((b) => b.innings === innings);
  const totalWkts = innBalls.filter((b) => b.isWicket).length;
  const movedToNext = balls.some((b) => b.innings > innings || (b.innings === innings && b.over > over));
  const complete = legal >= 6 || movedToNext || totalWkts >= 10 || (over >= maxOvers && legal >= 6);
  return { complete, totalRuns };
}
