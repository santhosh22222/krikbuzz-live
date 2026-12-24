import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
import {
  buildLeaderboardFromPredictions,
  DatabaseRepository,
  NewBallInput,
  PushSubscriptionRecord,
  UserWithPassword,
} from './index.js';

interface SqliteRow {
  [key: string]: unknown;
}

function parseMatchRow(row: SqliteRow): MatchRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    venue: String(row.venue),
    format: String(row.format),
    maxOvers: Number(row.max_overs),
    status: String(row.status) as MatchStatus,
    teamA: JSON.parse(String(row.team_a_json)),
    teamB: JSON.parse(String(row.team_b_json)),
    battingFirst: String(row.batting_first) as 'A' | 'B',
    lastSeq: Number(row.last_seq),
    currentInnings: Number(row.current_innings) as 1 | 2,
    target: row.target === null || row.target === undefined ? null : Number(row.target),
    resultText: row.result_text === null || row.result_text === undefined ? null : String(row.result_text),
    startedAt: String(row.started_at),
    updatedAt: String(row.updated_at),
  };
}

function parseBallRow(row: SqliteRow): BallRecord {
  return {
    id: Number(row.id),
    matchId: String(row.match_id),
    seq: Number(row.seq),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    isLegal: Boolean(row.is_legal),
    battingTeam: String(row.batting_team),
    bowlingTeam: String(row.bowling_team),
    batter: String(row.batter),
    nonStriker: String(row.non_striker),
    bowler: String(row.bowler),
    runsOffBat: Number(row.runs_off_bat),
    extras: Number(row.extras),
    extraType: (row.extra_type as BallRecord['extraType']) ?? null,
    totalRuns: Number(row.total_runs),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type ? String(row.wicket_type) : null,
    dismissedPlayer: row.dismissed_player ? String(row.dismissed_player) : null,
    commentary: row.commentary ? String(row.commentary) : null,
    createdAt: String(row.created_at),
  };
}

function parsePredictionRow(row: SqliteRow): PredictionRecord {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    userId: String(row.user_id),
    userName: String(row.user_name),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    bucket: String(row.bucket) as PredictionBucket,
    actualRuns: row.actual_runs === null || row.actual_runs === undefined ? null : Number(row.actual_runs),
    actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
    points: row.points === null || row.points === undefined ? null : Number(row.points),
    settled: Boolean(row.settled),
    createdAt: String(row.created_at),
  };
}

export function createSqliteRepository(dbPath: string): DatabaseRepository {
  let db: DatabaseSync;

  const ensureDb = () => {
    if (!db) throw new Error('SQLite database not initialized');
    return db;
  };

  return {
    driver: 'sqlite',

    async init() {
      if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      }
      db = new DatabaseSync(dbPath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('fan', 'admin')),
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS matches (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          venue TEXT NOT NULL,
          format TEXT NOT NULL,
          max_overs INTEGER NOT NULL,
          status TEXT NOT NULL,
          team_a_json TEXT NOT NULL,
          team_b_json TEXT NOT NULL,
          batting_first TEXT NOT NULL CHECK(batting_first IN ('A', 'B')),
          last_seq INTEGER NOT NULL DEFAULT 0,
          current_innings INTEGER NOT NULL DEFAULT 1,
          target INTEGER,
          result_text TEXT,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS balls (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
          over_num INTEGER NOT NULL,
          ball_in_over INTEGER NOT NULL,
          is_legal INTEGER NOT NULL,
          batting_team TEXT NOT NULL,
          bowling_team TEXT NOT NULL,
          batter TEXT NOT NULL,
          non_striker TEXT NOT NULL,
          bowler TEXT NOT NULL,
          runs_off_bat INTEGER NOT NULL,
          extras INTEGER NOT NULL,
          extra_type TEXT,
          total_runs INTEGER NOT NULL,
          is_wicket INTEGER NOT NULL,
          wicket_type TEXT,
          dismissed_player TEXT,
          commentary TEXT,
          created_at TEXT NOT NULL,
          UNIQUE(match_id, seq)
        );
        CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);

        CREATE TABLE IF NOT EXISTS innings_summaries (
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
          headline TEXT NOT NULL,
          highlights_json TEXT NOT NULL,
          source TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY(match_id, innings)
        );

        CREATE TABLE IF NOT EXISTS predictions (
          id TEXT PRIMARY KEY,
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_name TEXT NOT NULL,
          innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
          over_num INTEGER NOT NULL,
          bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
          actual_runs INTEGER,
          actual_bucket TEXT,
          points INTEGER,
          settled INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE(match_id, user_id, innings, over_num)
        );
        CREATE INDEX IF NOT EXISTS idx_preds_match_over ON predictions(match_id, innings, over_num);

        CREATE TABLE IF NOT EXISTS chat_messages (
          id TEXT PRIMARY KEY,
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_name TEXT NOT NULL,
          role TEXT NOT NULL,
          text TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages(match_id, created_at);

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_id TEXT,
          match_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    },

    async close() {
      if (db) {
        db.close();
      }
    },

    async createUser({ email, name, passwordHash, role }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const normalizedEmail = email.toLowerCase().trim();
      ensureDb()
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, normalizedEmail, name.trim(), passwordHash, role, createdAt);
      return { id, email: normalizedEmail, name: name.trim(), role, createdAt };
    },

    async findUserByEmail(email) {
      const row = ensureDb()
        .prepare(`SELECT * FROM users WHERE email = ?`)
        .get(email.toLowerCase().trim()) as SqliteRow | undefined;
      if (!row) return null;
      return {
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        passwordHash: String(row.password_hash),
        role: String(row.role) as UserRole,
        createdAt: String(row.created_at),
      };
    },

    async findUserById(id): Promise<UserPublic | null> {
      const row = ensureDb()
        .prepare(`SELECT id, email, name, role, created_at FROM users WHERE id = ?`)
        .get(id) as SqliteRow | undefined;
      if (!row) return null;
      return {
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        role: String(row.role) as UserRole,
        createdAt: String(row.created_at),
      };
    },

    async upsertMatch(match) {
      const existing = await this.getMatch(match.id);
      if (existing) return existing;
      ensureDb()
        .prepare(
          `INSERT INTO matches (
            id, title, venue, format, max_overs, status, team_a_json, team_b_json,
            batting_first, last_seq, current_innings, target, result_text, started_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          match.id,
          match.title,
          match.venue,
          match.format,
          match.maxOvers,
          match.status,
          JSON.stringify(match.teamA),
          JSON.stringify(match.teamB),
          match.battingFirst,
          match.lastSeq,
          match.currentInnings,
          match.target,
          match.resultText,
          match.startedAt,
          match.updatedAt
        );
      return match;
    },

    async listMatches() {
      const rows = ensureDb()
        .prepare(`SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, started_at DESC`)
        .all() as SqliteRow[];
      return rows.map(parseMatchRow);
    },

    async getMatch(id) {
      const row = ensureDb().prepare(`SELECT * FROM matches WHERE id = ?`).get(id) as SqliteRow | undefined;
      return row ? parseMatchRow(row) : null;
    },

    async updateMatchState(id, patch) {
      const existing = await this.getMatch(id);
      if (!existing) return;
      ensureDb()
        .prepare(
          `UPDATE matches
           SET status = ?, current_innings = ?, target = ?, result_text = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          patch.status ?? existing.status,
          patch.currentInnings ?? existing.currentInnings,
          patch.target === undefined ? existing.target : patch.target,
          patch.resultText === undefined ? existing.resultText : patch.resultText,
          new Date().toISOString(),
          id
        );
    },

    async resetMatch(id) {
      const d = ensureDb();
      const now = new Date().toISOString();
      d.exec('BEGIN IMMEDIATE');
      try {
        d.prepare(`DELETE FROM balls WHERE match_id = ?`).run(id);
        d.prepare(`DELETE FROM innings_summaries WHERE match_id = ?`).run(id);
        d.prepare(`DELETE FROM predictions WHERE match_id = ?`).run(id);
        d.prepare(
          `UPDATE matches
           SET status = 'live', last_seq = 0, current_innings = 1, target = NULL, result_text = NULL,
               started_at = ?, updated_at = ?
           WHERE id = ?`
        ).run(now, now, id);
        d.exec('COMMIT');
      } catch (err) {
        d.exec('ROLLBACK');
        throw err;
      }
      const updated = await this.getMatch(id);
      if (!updated) throw new Error(`Match ${id} not found`);
      return updated;
    },

    async appendBall(input: NewBallInput): Promise<BallRecord> {
      const d = ensureDb();
      const createdAt = new Date().toISOString();
      d.exec('BEGIN IMMEDIATE');
      try {
        const row = d.prepare(`SELECT last_seq FROM matches WHERE id = ?`).get(input.matchId) as
          | { last_seq: number }
          | undefined;
        if (!row) {
          throw new Error(`Match ${input.matchId} not found`);
        }
        const nextSeq = Number(row.last_seq) + 1;
        d.prepare(`UPDATE matches SET last_seq = ?, current_innings = ?, updated_at = ? WHERE id = ?`).run(
          nextSeq,
          input.innings,
          createdAt,
          input.matchId
        );
        const result = d
          .prepare(
            `INSERT INTO balls (
              match_id, seq, innings, over_num, ball_in_over, is_legal,
              batting_team, bowling_team, batter, non_striker, bowler,
              runs_off_bat, extras, extra_type, total_runs,
              is_wicket, wicket_type, dismissed_player, commentary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            input.matchId,
            nextSeq,
            input.innings,
            input.over,
            input.ballInOver,
            input.isLegal ? 1 : 0,
            input.battingTeam,
            input.bowlingTeam,
            input.batter,
            input.nonStriker,
            input.bowler,
            input.runsOffBat,
            input.extras,
            input.extraType,
            input.totalRuns,
            input.isWicket ? 1 : 0,
            input.wicketType,
            input.dismissedPlayer,
            input.commentary ?? null,
            createdAt
          );
        d.exec('COMMIT');
        return {
          id: Number(result.lastInsertRowid),
          matchId: input.matchId,
          seq: nextSeq,
          innings: input.innings,
          over: input.over,
          ballInOver: input.ballInOver,
          isLegal: input.isLegal,
          battingTeam: input.battingTeam,
          bowlingTeam: input.bowlingTeam,
          batter: input.batter,
          nonStriker: input.nonStriker,
          bowler: input.bowler,
          runsOffBat: input.runsOffBat,
          extras: input.extras,
          extraType: input.extraType,
          totalRuns: input.totalRuns,
          isWicket: input.isWicket,
          wicketType: input.wicketType,
          dismissedPlayer: input.dismissedPlayer,
          commentary: input.commentary ?? null,
          createdAt,
        };
      } catch (err) {
        d.exec('ROLLBACK');
        throw err;
      }
    },

    async getBalls(matchId, sinceSeq = 0) {
      const safeSince = Number.isFinite(sinceSeq) ? Math.max(0, Math.floor(sinceSeq)) : 0;
      const rows = ensureDb()
        .prepare(`SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`)
        .all(matchId, safeSince) as SqliteRow[];
      return rows.map(parseBallRow);
    },

    async updateBallCommentary(matchId, seq, commentary) {
      ensureDb()
        .prepare(`UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?`)
        .run(commentary, matchId, seq);
    },

    async saveInningsSummary(summary: InningsSummaryRecord) {
      ensureDb()
        .prepare(
          `INSERT INTO innings_summaries (match_id, innings, headline, highlights_json, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(match_id, innings) DO UPDATE SET
             headline = excluded.headline,
             highlights_json = excluded.highlights_json,
             source = excluded.source,
             created_at = excluded.created_at`
        )
        .run(
          summary.matchId,
          summary.innings,
          summary.headline,
          JSON.stringify(summary.highlights),
          summary.source,
          summary.createdAt
        );
      return summary;
    },

    async getInningsSummaries(matchId) {
      const rows = ensureDb()
        .prepare(`SELECT * FROM innings_summaries WHERE match_id = ? ORDER BY innings ASC`)
        .all(matchId) as SqliteRow[];
      return rows.map((r) => ({
        matchId: String(r.match_id),
        innings: Number(r.innings) as 1 | 2,
        headline: String(r.headline),
        highlights: JSON.parse(String(r.highlights_json)) as string[],
        source: String(r.source) as 'llm' | 'grounded-engine',
        createdAt: String(r.created_at),
      }));
    },

    async createPrediction({ matchId, userId, userName, innings, over, bucket }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      ensureDb()
        .prepare(
          `INSERT INTO predictions (id, match_id, user_id, user_name, innings, over_num, bucket, settled, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
        )
        .run(id, matchId, userId, userName, innings, over, bucket, createdAt);
      return {
        id,
        matchId,
        userId,
        userName,
        innings,
        over,
        bucket,
        actualRuns: null,
        actualBucket: null,
        points: null,
        settled: false,
        createdAt,
      };
    },

    async getUserPrediction(matchId, userId, innings, over) {
      const row = ensureDb()
        .prepare(`SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND innings = ? AND over_num = ?`)
        .get(matchId, userId, innings, over) as SqliteRow | undefined;
      return row ? parsePredictionRow(row) : null;
    },

    async getPredictionsByMatch(matchId, userId) {
      if (userId) {
        const rows = ensureDb()
          .prepare(`SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY innings DESC, over_num DESC`)
          .all(matchId, userId) as SqliteRow[];
        return rows.map(parsePredictionRow);
      }
      const rows = ensureDb()
        .prepare(`SELECT * FROM predictions WHERE match_id = ? ORDER BY created_at DESC`)
        .all(matchId) as SqliteRow[];
      return rows.map(parsePredictionRow);
    },

    async getUnsettledPredictionsForOver(matchId, innings, over) {
      const rows = ensureDb()
        .prepare(`SELECT * FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND settled = 0`)
        .all(matchId, innings, over) as SqliteRow[];
      return rows.map(parsePredictionRow);
    },

    async settlePrediction({ id, actualRuns, actualBucket, points }) {
      ensureDb()
        .prepare(
          `UPDATE predictions SET actual_runs = ?, actual_bucket = ?, points = ?, settled = 1 WHERE id = ?`
        )
        .run(actualRuns, actualBucket, points, id);
    },

    async getLeaderboard(matchId): Promise<LeaderboardEntry[]> {
      const preds = await this.getPredictionsByMatch(matchId);
      return buildLeaderboardFromPredictions(preds);
    },

    async saveChatMessage({ matchId, userId, userName, role, text }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      ensureDb()
        .prepare(
          `INSERT INTO chat_messages (id, match_id, user_id, user_name, role, text, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, matchId, userId, userName, role, text, createdAt);
      return { id, matchId, userId, userName, role, text, createdAt };
    },

    async getChatMessages(matchId, limit = 60): Promise<ChatMessage[]> {
      const rows = ensureDb()
        .prepare(
          `SELECT * FROM (
             SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?
           ) sub ORDER BY created_at ASC`
        )
        .all(matchId, limit) as SqliteRow[];
      return rows.map((r) => ({
        id: String(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        role: String(r.role) as UserRole,
        text: String(r.text),
        createdAt: String(r.created_at),
      }));
    },

    async savePushSubscription(sub) {
      ensureDb()
        .prepare(
          `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, user_id, match_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             user_id = excluded.user_id,
             match_id = excluded.match_id`
        )
        .run(crypto.randomUUID(), sub.endpoint, sub.p256dh, sub.auth, sub.userId, sub.matchId, new Date().toISOString());
    },

    async getPushSubscriptions(matchId): Promise<PushSubscriptionRecord[]> {
      const rows = ensureDb()
        .prepare(`SELECT * FROM push_subscriptions WHERE match_id = ?`)
        .all(matchId) as SqliteRow[];
      return rows.map((r) => ({
        id: String(r.id),
        endpoint: String(r.endpoint),
        p256dh: String(r.p256dh),
        auth: String(r.auth),
        userId: r.user_id ? String(r.user_id) : null,
        matchId: String(r.match_id),
        createdAt: String(r.created_at),
      }));
    },

    async deletePushSubscription(endpoint) {
      ensureDb().prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`).run(endpoint);
    },
  };
}
