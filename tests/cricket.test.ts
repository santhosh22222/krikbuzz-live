import { describe, expect, it } from 'vitest';
import {
  calculateRunRate,
  computeMatchScorecard,
  formatOvers,
  getRunsBucket,
  isOverLocked,
  scorePrediction,
} from '../src/shared/cricket.js';
import { BallRecord, MatchRecord } from '../src/shared/types.js';

const baseMatch: MatchRecord = {
  id: 'test-match',
  title: 'IND vs AUS',
  venue: 'Mumbai',
  format: 'T20',
  maxOvers: 2,
  status: 'live',
  teamA: {
    code: 'IND',
    name: 'India',
    color: '#2563eb',
    players: ['Rohit', 'Jaiswal', 'Kohli'],
    bowlers: ['Starc', 'Cummins'],
  },
  teamB: {
    code: 'AUS',
    name: 'Australia',
    color: '#eab308',
    players: ['Head', 'Marsh', 'Maxwell'],
    bowlers: ['Bumrah', 'Arshdeep'],
  },
  battingFirst: 'A',
  lastSeq: 0,
  currentInnings: 1,
  target: null,
  resultText: null,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeBall(seq: number, partial: Partial<BallRecord>): BallRecord {
  return {
    matchId: baseMatch.id,
    seq,
    innings: 1,
    over: 1,
    ballInOver: 1,
    isLegal: true,
    battingTeam: 'IND',
    bowlingTeam: 'AUS',
    batter: 'Rohit',
    nonStriker: 'Jaiswal',
    bowler: 'Starc',
    runsOffBat: 0,
    extras: 0,
    extraType: null,
    totalRuns: 0,
    isWicket: false,
    wicketType: null,
    dismissedPlayer: null,
    commentary: null,
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

describe('cricket pure calculations', () => {
  it('formats overs using legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(13)).toBe('2.1');
  });

  it('calculates run rate accurately', () => {
    expect(calculateRunRate(10, 0)).toBe(0);
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(10, 4)).toBe(15);
    expect(calculateRunRate(7, 3)).toBe(14);
  });

  it('maps over runs into exact buckets', () => {
    expect(getRunsBucket(0)).toBe('0-5');
    expect(getRunsBucket(5)).toBe('0-5');
    expect(getRunsBucket(6)).toBe('6-10');
    expect(getRunsBucket(10)).toBe('6-10');
    expect(getRunsBucket(11)).toBe('11+');
    expect(getRunsBucket(24)).toBe('11+');
  });

  it('scores predictions: 10 exact, 3 adjacent, 0 miss', () => {
    expect(scorePrediction('0-5', 4).points).toBe(10);
    expect(scorePrediction('6-10', 4).points).toBe(3);
    expect(scorePrediction('11+', 4).points).toBe(0);
    expect(scorePrediction('6-10', 10).points).toBe(10);
    expect(scorePrediction('6-10', 15).points).toBe(3);
    expect(scorePrediction('0-5', 15).points).toBe(0);
  });

  it('does not count wides or no-balls toward legal overs, while debiting runs properly', () => {
    const balls: BallRecord[] = [
      makeBall(1, { over: 1, ballInOver: 1, runsOffBat: 4, totalRuns: 4 }),
      makeBall(2, { over: 1, ballInOver: 1, isLegal: false, extraType: 'wide', extras: 1, totalRuns: 1 }),
      makeBall(3, { over: 1, ballInOver: 1, isLegal: false, extraType: 'noball', runsOffBat: 6, extras: 1, totalRuns: 7 }),
      makeBall(4, { over: 1, ballInOver: 2, isWicket: true, wicketType: 'bowled', dismissedPlayer: 'Rohit' }),
      makeBall(5, { over: 1, ballInOver: 3, batter: 'Kohli', runsOffBat: 2, totalRuns: 2 }),
    ];

    const sc = computeMatchScorecard(baseMatch, balls);
    const inn = sc.innings[0];
    expect(inn.runs).toBe(14);
    expect(inn.wickets).toBe(1);
    expect(inn.legalBalls).toBe(3);
    expect(inn.overs).toBe('0.3');
    expect(inn.extras).toBe(2);
    expect(inn.runRate).toBe(28);
    expect(inn.fours).toBe(1);
    expect(inn.sixes).toBe(1);
    expect(sc.topScorer?.name).toBe('Rohit');
    expect(sc.topScorer?.runs).toBe(10);
    // Wide should not increment balls faced; no-ball DOES increment balls faced
    expect(sc.topScorer?.balls).toBe(3);
    expect(sc.bestBowler?.name).toBe('Starc');
    expect(sc.bestBowler?.wickets).toBe(1);
  });

  it('locks predictions once an over starts', () => {
    const balls = [makeBall(1, { innings: 1, over: 1 })];
    expect(isOverLocked(balls, 1, 1)).toBe(true);
    expect(isOverLocked(balls, 1, 2)).toBe(false);
    expect(isOverLocked(balls, 2, 1)).toBe(false);
  });
});
