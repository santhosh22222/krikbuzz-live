import { computeMatchScorecard, isOverComplete, scorePrediction } from '../shared/cricket.js';
import { BallRecord, ExtraType, MatchRecord, SimulateRequest } from '../shared/types.js';
import { AiService } from './ai.js';
import { DatabaseRepository, NewBallInput } from './db/index.js';
import { PubSubBus } from './pubsub.js';
import { PushService } from './push.js';

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

interface SimulationOutcome {
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

function pickRandomOutcome(override?: SimulateRequest): SimulationOutcome {
  if (override?.extraType === 'wide') {
    const extras = Math.max(1, override.runs ?? 1);
    return { runsOffBat: 0, extras, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  }
  if (override?.extraType === 'noball') {
    const batRuns = override.runs ?? 0;
    return { runsOffBat: batRuns, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  }
  if (override?.extraType === 'bye' || override?.extraType === 'legbye') {
    const extras = Math.max(1, override.runs ?? 1);
    return { runsOffBat: 0, extras, extraType: override.extraType, isLegal: true, isWicket: false, wicketType: null };
  }
  if (override?.isWicket) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      isLegal: true,
      isWicket: true,
      wicketType: WICKET_TYPES[Math.floor(Math.random() * 4)],
    };
  }
  if (typeof override?.runs === 'number' && Number.isFinite(override.runs)) {
    const r = Math.max(0, Math.min(6, Math.floor(override.runs)));
    return { runsOffBat: r, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }

  // Weighted realistic T20 distribution
  const roll = Math.random();
  if (roll < 0.055) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      isLegal: true,
      isWicket: true,
      wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
    };
  }
  if (roll < 0.095) {
    return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  }
  if (roll < 0.11) {
    const nbBat = Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0;
    return { runsOffBat: nbBat, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  }
  if (roll < 0.13) {
    return { runsOffBat: 0, extras: 1, extraType: 'legbye', isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.34) return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.64) return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.77) return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.80) return { runsOffBat: 3, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.92) return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
}

/** Derive the exact next delivery context (innings, over, ball, striker, non-striker, bowler) from stored balls */
function deriveNextBallContext(match: MatchRecord, balls: BallRecord[]) {
  const firstIsA = match.battingFirst === 'A';
  const inn1Balls = balls.filter((b) => b.innings === 1);
  const inn2Balls = balls.filter((b) => b.innings === 2);

  const inn1Wkts = inn1Balls.filter((b) => b.isWicket).length;
  const inn1Legal = inn1Balls.filter((b) => b.isLegal).length;
  const inn1Runs = inn1Balls.reduce((s, b) => s + b.totalRuns, 0);
  const inn1Done = inn1Wkts >= 10 || inn1Legal >= match.maxOvers * 6;

  const innings: 1 | 2 = inn1Done ? 2 : 1;
  const activeBalls = innings === 1 ? inn1Balls : inn2Balls;

  const battingTeam = innings === 1 ? (firstIsA ? match.teamA : match.teamB) : firstIsA ? match.teamB : match.teamA;
  const bowlingTeam = innings === 1 ? (firstIsA ? match.teamB : match.teamA) : firstIsA ? match.teamA : match.teamB;

  const legalBalls = activeBalls.filter((b) => b.isLegal).length;
  const totalRuns = activeBalls.reduce((s, b) => s + b.totalRuns, 0);
  const wickets = activeBalls.filter((b) => b.isWicket).length;
  const target = inn1Done ? inn1Runs + 1 : null;

  if (innings === 2 && (wickets >= 10 || legalBalls >= match.maxOvers * 6 || (target !== null && totalRuns >= target))) {
    return { matchCompleted: true as const, innings, battingTeam, bowlingTeam, target };
  }

  const over = Math.floor(legalBalls / 6) + 1;
  const legalInCurrentOver = legalBalls % 6;
  const bowler = bowlingTeam.bowlers[(over - 1) % bowlingTeam.bowlers.length];

  // Track striker, non-striker, and next batting index strictly deterministically
  let striker = battingTeam.players[0];
  let nonStriker = battingTeam.players[1];
  let nextIdx = 2;

  let runningLegal = 0;
  for (const b of activeBalls) {
    striker = b.batter;
    nonStriker = b.nonStriker;
    if (b.isLegal) runningLegal += 1;

    if (b.isWicket) {
      const replacement = battingTeam.players[nextIdx] ?? battingTeam.players[battingTeam.players.length - 1];
      nextIdx += 1;
      striker = replacement;
    } else if (b.runsOffBat % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (b.isLegal && runningLegal % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  return {
    matchCompleted: false as const,
    innings,
    over,
    legalInCurrentOver,
    battingTeam,
    bowlingTeam,
    striker,
    nonStriker,
    bowler,
    target,
  };
}

export class MatchEngine {
  private readonly repo: DatabaseRepository;
  private readonly pubsub: PubSubBus;
  private readonly ai: AiService;
  private readonly push: PushService;
  private readonly intervalMs: number;
  private readonly matchLocks = new Map<string, Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;
  private resetPendingAt: number | null = null;

  constructor(
    repo: DatabaseRepository,
    pubsub: PubSubBus,
    ai: AiService,
    push: PushService,
    intervalMs: number
  ) {
    this.repo = repo;
    this.pubsub = pubsub;
    this.ai = ai;
    this.push = push;
    this.intervalMs = intervalMs;
  }

  /** Serialize concurrent mutations per match so seq, innings transitions & scoring never race */
  private async withLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.matchLocks.get(matchId) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    this.matchLocks.set(matchId, run);
    try {
      return await run;
    } finally {
      if (this.matchLocks.get(matchId) === run) {
        this.matchLocks.delete(matchId);
      }
    }
  }

  /** Advance a match by 1 ball (or reset if requested) and fan out to all WS clients immediately */
  async simulateBall(
    matchId: string,
    override?: SimulateRequest
  ): Promise<{ ball: BallRecord; scorecard: ReturnType<typeof computeMatchScorecard> }> {
    return this.withLock(matchId, async () => {
      let match = await this.repo.getMatch(matchId);
      if (!match) {
        throw new Error(`Match "${matchId}" not found`);
      }

      if (override?.reset) {
        match = await this.repo.resetMatch(matchId);
        const emptyScorecard = computeMatchScorecard(match, [], []);
        await this.pubsub.publish(matchId, {
          type: 'match_reset',
          matchId,
          lastSeq: 0,
          scorecard: emptyScorecard,
        });
      }

      let balls = await this.repo.getBalls(matchId, 0);
      let ctx = deriveNextBallContext(match, balls);

      // If match already completed, reset seamlessly to loop forever
      if (ctx.matchCompleted) {
        match = await this.repo.resetMatch(matchId);
        balls = [];
        ctx = deriveNextBallContext(match, balls);
        const emptyScorecard = computeMatchScorecard(match, [], []);
        await this.pubsub.publish(matchId, {
          type: 'match_reset',
          matchId,
          lastSeq: 0,
          scorecard: emptyScorecard,
        });
      }

      if (ctx.matchCompleted) {
        throw new Error('Unexpected completed state after reset');
      }

      const outcome = pickRandomOutcome(override);
      const ballInOver = outcome.isLegal ? ctx.legalInCurrentOver + 1 : ctx.legalInCurrentOver;
      const totalRuns = outcome.runsOffBat + outcome.extras;

      const input: NewBallInput = {
        matchId,
        innings: ctx.innings,
        over: ctx.over,
        ballInOver,
        isLegal: outcome.isLegal,
        battingTeam: ctx.battingTeam.code,
        bowlingTeam: ctx.bowlingTeam.code,
        batter: ctx.striker,
        nonStriker: ctx.nonStriker,
        bowler: ctx.bowler,
        runsOffBat: outcome.runsOffBat,
        extras: outcome.extras,
        extraType: outcome.extraType,
        totalRuns,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        dismissedPlayer: outcome.isWicket ? ctx.striker : null,
      };

      // 1. Persist ball atomically with strictly increasing seq
      const ball = await this.repo.appendBall(input);
      const updatedBalls = [...balls, ball];
      const summaries = await this.repo.getInningsSummaries(matchId);
      const scorecard = computeMatchScorecard(match, updatedBalls, summaries);

      // Persist updated match status/target/result
      await this.repo.updateMatchState(matchId, {
        status: scorecard.status,
        currentInnings: scorecard.currentInnings,
        target: scorecard.target,
        resultText: scorecard.resultText,
      });

      // 2. IMMEDIATELY fan out the ball event (< 10ms, never blocked by AI commentary!)
      await this.pubsub.publish(matchId, {
        type: 'ball',
        matchId,
        seq: ball.seq,
        ball,
        scorecard,
      });

      // 3. Fire-and-forget async AI commentary (M6a: never blocks live feed)
      void this.ai
        .generateBallCommentary(ball, scorecard)
        .then(async ({ commentary, source }) => {
          await this.repo.updateBallCommentary(matchId, ball.seq, commentary);
          await this.pubsub.publish(matchId, {
            type: 'commentary',
            matchId,
            seq: ball.seq,
            commentary,
            source,
          });
        })
        .catch((err) => console.error('[ai] commentary error:', err));

      // 4. Settle predictions when an over completes (M4)
      const overState = isOverComplete(updatedBalls, ball.innings, ball.over, match.maxOvers);
      if (overState.complete) {
        const unsettled = await this.repo.getUnsettledPredictionsForOver(matchId, ball.innings, ball.over);
        if (unsettled.length > 0) {
          let actualBucket: '0-5' | '6-10' | '11+' = '0-5';
          for (const pred of unsettled) {
            const scored = scorePrediction(pred.bucket, overState.totalRuns);
            actualBucket = scored.actualBucket;
            await this.repo.settlePrediction({
              id: pred.id,
              actualRuns: overState.totalRuns,
              actualBucket: scored.actualBucket,
              points: scored.points,
            });
          }
          const leaderboard = await this.repo.getLeaderboard(matchId);
          await this.pubsub.publish(matchId, {
            type: 'leaderboard',
            matchId,
            leaderboard,
            settledOver: {
              innings: ball.innings,
              over: ball.over,
              actualRuns: overState.totalRuns,
              actualBucket,
            },
          });
        }
      }

      // 5. Generate G2 AI innings summary with 3 highlights when an innings completes
      const justFinishedInn = scorecard.innings[ball.innings - 1];
      if (justFinishedInn.completed && !summaries.some((s) => s.innings === ball.innings)) {
        void this.ai
          .generateInningsSummary(match, justFinishedInn)
          .then(async (summary) => {
            await this.repo.saveInningsSummary(summary);
            await this.pubsub.publish(matchId, {
              type: 'summary',
              matchId,
              summary,
            });
          })
          .catch((err) => console.error('[ai] summary error:', err));
      }

      // 6. Send Web Push notification for wickets (Bonus)
      if (ball.isWicket) {
        void this.push.notifyWicket(matchId, {
          title: `WICKET! ${ball.battingTeam} ${justFinishedInn.runs}/${justFinishedInn.wickets}`,
          body: `${ball.dismissedPlayer || ball.batter} is ${ball.wicketType || 'out'} off ${ball.bowler} (${justFinishedInn.overs} ov)`,
          url: '/',
        });
      }

      return { ball, scorecard };
    });
  }

  /** Reset a match cleanly (admin action or demo loop restart) */
  async resetMatch(matchId: string) {
    return this.withLock(matchId, async () => {
      const match = await this.repo.resetMatch(matchId);
      const scorecard = computeMatchScorecard(match, [], []);
      await this.pubsub.publish(matchId, {
        type: 'match_reset',
        matchId,
        lastSeq: 0,
        scorecard,
      });
      return scorecard;
    });
  }

  /** Start the always-live demo match simulator loop (<= 3s per ball, looping forever) */
  startDemoLoop(): void {
    if (this.timer) return;
    console.log(`[simulator] Starting always-live "demo" match loop (interval=${this.intervalMs}ms)`);

    // Seed an opening few deliveries on a totally blank DB so first-time visitors see live action right away
    void this.repo.getBalls('demo', 0).then(async (balls) => {
      if (balls.length === 0) {
        for (let i = 0; i < 4; i += 1) {
          await this.simulateBall('demo');
        }
      }
    });

    this.timer = setInterval(() => {
      void this.tickDemo();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  private async tickDemo(): Promise<void> {
    try {
      const match = await this.repo.getMatch('demo');
      if (!match) return;

      if (match.status === 'completed') {
        if (this.resetPendingAt === null) {
          this.resetPendingAt = Date.now() + 9000;
          return;
        }
        if (Date.now() < this.resetPendingAt) {
          return;
        }
        this.resetPendingAt = null;
        await this.resetMatch('demo');
        return;
      }

      this.resetPendingAt = null;
      await this.simulateBall('demo');
    } catch (err) {
      console.error('[simulator] demo tick error:', err);
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
