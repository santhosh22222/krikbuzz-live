export type UserRole = 'fan' | 'admin';

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export const PREDICTION_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export type MatchStatus = 'live' | 'innings_break' | 'completed' | 'upcoming';

export interface TeamInfo {
  code: string;
  name: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export interface MatchRecord {
  id: string;
  title: string;
  venue: string;
  format: string;
  maxOvers: number;
  status: MatchStatus;
  teamA: TeamInfo;
  teamB: TeamInfo;
  battingFirst: 'A' | 'B';
  lastSeq: number;
  currentInnings: 1 | 2;
  target: number | null;
  resultText: string | null;
  startedAt: string;
  updatedAt: string;
}

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye' | null;

export interface BallRecord {
  id?: number;
  matchId: string;
  seq: number;
  innings: 1 | 2;
  /** 1-based over number (1..maxOvers) */
  over: number;
  /** 1-based legal ball index within over (1..6), or 0 for wide/noball extras display before next legal ball */
  ballInOver: number;
  /** True for normal deliveries, byes, legbyes. False for wides and no-balls. */
  isLegal: boolean;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string | null;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  overs: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  bowler: string;
  wicketType: string;
}

export interface OverSummary {
  innings: 1 | 2;
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  bowler: string;
  balls: string[];
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  fours: number;
  sixes: number;
  dotBalls: number;
  completed: boolean;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
}

export interface MatchScorecard {
  matchId: string;
  seq: number;
  status: MatchStatus;
  currentInnings: 1 | 2;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  currentStriker: string | null;
  currentNonStriker: string | null;
  currentBowler: string | null;
  thisOver: string[];
  currentOverNumber: number;
  nextPredictableOver: number;
  innings: InningsScorecard[];
  recentOvers: OverSummary[];
  /** Quick top stats computed purely from stored balls */
  topScorer: BatterStats | null;
  bestBowler: BowlerStats | null;
  summaries: InningsSummaryRecord[];
}

export interface InningsSummaryRecord {
  matchId: string;
  innings: 1 | 2;
  headline: string;
  highlights: string[];
  source: 'llm' | 'grounded-engine';
  createdAt: string;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  settled: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  points: number;
  predictions: number;
  settled: number;
  exactHits: number;
  nearHits: number;
  accuracy: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  role: UserRole;
  text: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: 'llm' | 'grounded-engine';
  factsUsed: string[];
  seq: number;
}

export type ServerWsMessage =
  | {
      type: 'connected';
      matchId: string;
      lastSeq: number;
      replayedCount: number;
      instanceId: string;
    }
  | {
      type: 'replay_complete';
      matchId: string;
      lastSeq: number;
      replayedCount: number;
    }
  | {
      type: 'ball';
      matchId: string;
      seq: number;
      ball: BallRecord;
      scorecard: MatchScorecard;
      replayed?: boolean;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
      source: 'llm' | 'grounded-engine';
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
      settledOver?: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: PredictionBucket };
    }
  | {
      type: 'summary';
      matchId: string;
      summary: InningsSummaryRecord;
    }
  | {
      type: 'match_reset';
      matchId: string;
      lastSeq: number;
      scorecard: MatchScorecard;
    }
  | {
      type: 'pong';
      ts: number;
    }
  | {
      type: 'error';
      message: string;
    };

export interface SimulateRequest {
  runs?: number;
  isWicket?: boolean;
  extraType?: ExtraType;
  count?: number;
  reset?: boolean;
}
