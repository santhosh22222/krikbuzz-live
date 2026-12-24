import {
  BallRecord,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchStatus,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
  UserRole,
} from '../../shared/types.js';
import { AppConfig } from '../config.js';
import { createPostgresRepository } from './postgres.js';
import { createSqliteRepository } from './sqlite.js';

export interface UserWithPassword extends UserPublic {
  passwordHash: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userId: string | null;
  matchId: string;
  createdAt: string;
}

export interface NewBallInput {
  matchId: string;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: BallRecord['extraType'];
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary?: string | null;
}

export interface DatabaseRepository {
  readonly driver: 'postgres' | 'sqlite';
  init(): Promise<void>;
  close(): Promise<void>;

  // Users
  createUser(input: { email: string; name: string; passwordHash: string; role: UserRole }): Promise<UserPublic>;
  findUserByEmail(email: string): Promise<UserWithPassword | null>;
  findUserById(id: string): Promise<UserPublic | null>;

  // Matches
  upsertMatch(match: MatchRecord): Promise<MatchRecord>;
  listMatches(): Promise<MatchRecord[]>;
  getMatch(id: string): Promise<MatchRecord | null>;
  updateMatchState(
    id: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'currentInnings' | 'target' | 'resultText'>>
  ): Promise<void>;
  resetMatch(id: string): Promise<MatchRecord>;

  // Balls (strictly sequenced per match via atomic transaction)
  appendBall(input: NewBallInput): Promise<BallRecord>;
  getBalls(matchId: string, sinceSeq?: number): Promise<BallRecord[]>;
  updateBallCommentary(matchId: string, seq: number, commentary: string): Promise<void>;

  // Innings summaries (G2)
  saveInningsSummary(summary: InningsSummaryRecord): Promise<InningsSummaryRecord>;
  getInningsSummaries(matchId: string): Promise<InningsSummaryRecord[]>;

  // Predictions & Leaderboard
  createPrediction(input: {
    matchId: string;
    userId: string;
    userName: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRecord>;
  getUserPrediction(matchId: string, userId: string, innings: 1 | 2, over: number): Promise<PredictionRecord | null>;
  getPredictionsByMatch(matchId: string, userId?: string): Promise<PredictionRecord[]>;
  getUnsettledPredictionsForOver(matchId: string, innings: 1 | 2, over: number): Promise<PredictionRecord[]>;
  settlePrediction(input: {
    id: string;
    actualRuns: number;
    actualBucket: PredictionBucket;
    points: number;
  }): Promise<void>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;

  // Chat
  saveChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    role: UserRole;
    text: string;
  }): Promise<ChatMessage>;
  getChatMessages(matchId: string, limit?: number): Promise<ChatMessage[]>;

  // Push notifications (Bonus)
  savePushSubscription(sub: Omit<PushSubscriptionRecord, 'id' | 'createdAt'>): Promise<void>;
  getPushSubscriptions(matchId: string): Promise<PushSubscriptionRecord[]>;
  deletePushSubscription(endpoint: string): Promise<void>;
}

export function buildLeaderboardFromPredictions(preds: PredictionRecord[]): LeaderboardEntry[] {
  const byUser = new Map<
    string,
    {
      userId: string;
      userName: string;
      points: number;
      predictions: number;
      settled: number;
      exactHits: number;
      nearHits: number;
    }
  >();

  for (const p of preds) {
    let entry = byUser.get(p.userId);
    if (!entry) {
      entry = {
        userId: p.userId,
        userName: p.userName,
        points: 0,
        predictions: 0,
        settled: 0,
        exactHits: 0,
        nearHits: 0,
      };
      byUser.set(p.userId, entry);
    }
    entry.userName = p.userName;
    entry.predictions += 1;
    if (p.settled) {
      entry.settled += 1;
      const pts = p.points ?? 0;
      entry.points += pts;
      if (pts === 10) entry.exactHits += 1;
      else if (pts === 3) entry.nearHits += 1;
    }
  }

  const sorted = Array.from(byUser.values()).sort(
    (a, b) =>
      b.points - a.points ||
      b.exactHits - a.exactHits ||
      b.settled - a.settled ||
      a.userName.localeCompare(b.userName)
  );

  return sorted.map((item, idx) => ({
    rank: idx + 1,
    userId: item.userId,
    userName: item.userName,
    points: item.points,
    predictions: item.predictions,
    settled: item.settled,
    exactHits: item.exactHits,
    nearHits: item.nearHits,
    accuracy: item.settled > 0 ? Math.round(((item.exactHits + item.nearHits * 0.3) / item.settled) * 100) : 0,
  }));
}

export function createRepository(config: AppConfig): DatabaseRepository {
  if (config.databaseUrl) {
    return createPostgresRepository(config.databaseUrl);
  }
  return createSqliteRepository(config.sqlitePath);
}

export type { MatchStatus };
