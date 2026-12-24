import crypto from 'node:crypto';
import pg from 'pg';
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

const { Pool } = pg;

function parseMatchRow(row: Record<string, unknown>): MatchRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    venue: String(row.venue),
    format: String(row.format),
    maxOvers: Number(row.max_overs),
    status: String(row.status) as MatchStatus,
    teamA: typeof row.team_a_json === 'string' ? JSON.parse(row.team_a_json) : (row.team_a_json as MatchRecord['teamA']),
    teamB: typeof row.team_b_json === 'string' ? JSON.parse(row.team_b_json) : (row.team_b_json as MatchRecord['teamB']),
    battingFirst: String(row.batting_first) as 'A' | 'B',
    lastSeq: Number(row.last_seq),
    currentInnings: Number(row.current_innings) as 1 | 2,
    target: row.target === null || row.target === undefined ? null : Number(row.target),
    resultText: row.result_text === null || row.result_text === undefined ? null : String(row.result_text),
    startedAt: new Date(String(row.started_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function parseBallRow(row: Record<string, unknown>): BallRecord {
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
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function parsePredictionRow(row: Record<string, unknown>): PredictionRecord {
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
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export function createPostgresRepository(databaseUrl: string): DatabaseRepository {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 15,
    idleTimeoutMillis: 30_000,
    ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1') || databaseUrl.includes('@postgres:')
      ? false
      : { rejectUnauthorized: false },
  });

  return {
    driver: 'postgres',

    async init() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('fan', 'admin')),
          created_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS matches (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          venue TEXT NOT NULL,
          format TEXT NOT NULL,
          max_overs INTEGER NOT NULL,
          status TEXT NOT NULL,
          team_a_json JSONB NOT NULL,
          team_b_json JSONB NOT NULL,
          batting_first TEXT NOT NULL CHECK(batting_first IN ('A', 'B')),
          last_seq INTEGER NOT NULL DEFAULT 0,
          current_innings INTEGER NOT NULL DEFAULT 1,
          target INTEGER,
          result_text TEXT,
          started_at TIMESTAMPTZ NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS balls (
          id BIGSERIAL PRIMARY KEY,
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
          over_num INTEGER NOT NULL,
          ball_in_over INTEGER NOT NULL,
          is_legal BOOLEAN NOT NULL,
          batting_team TEXT NOT NULL,
          bowling_team TEXT NOT NULL,
          batter TEXT NOT NULL,
          non_striker TEXT NOT NULL,
          bowler TEXT NOT NULL,
          runs_off_bat INTEGER NOT NULL,
          extras INTEGER NOT NULL,
          extra_type TEXT,
          total_runs INTEGER NOT NULL,
          is_wicket BOOLEAN NOT NULL,
          wicket_type TEXT,
          dismissed_player TEXT,
          commentary TEXT,
          created_at TIMESTAMPTZ NOT NULL,
          UNIQUE(match_id, seq)
        );
        CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);

        CREATE TABLE IF NOT EXISTS innings_summaries (
          match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
          headline TEXT NOT NULL,
          highlights_json JSONB NOT NULL,
          source TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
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
          settled BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL,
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
          created_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages(match_id, created_at);

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_id TEXT,
          match_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL
        );
      `);
    },

    async close() {
      await pool.end();
    },

    async createUser({ email, name, passwordHash, role }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const normalizedEmail = email.toLowerCase().trim();
      await pool.query(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, normalizedEmail, name.trim(), passwordHash, role, createdAt]
      );
      return { id, email: normalizedEmail, name: name.trim(), role, createdAt };
    },

    async findUserByEmail(email): Promise<UserWithPassword | null> {
      const res = await pool.query(`SELECT * FROM users WHERE email = $1`, [email.toLowerCase().trim()]);
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        passwordHash: String(row.password_hash),
        role: String(row.role) as UserRole,
        createdAt: new Date(String(row.created_at)).toISOString(),
      };
    },

    async findUserById(id): Promise<UserPublic | null> {
      const res = await pool.query(`SELECT id, email, name, role, created_at FROM users WHERE id = $1`, [id]);
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        role: String(row.role) as UserRole,
        createdAt: new Date(String(row.created_at)).toISOString(),
      };
    },

    async upsertMatch(match) {
      await pool.query(
        `INSERT INTO matches (
          id, title, venue, format, max_overs, status, team_a_json, team_b_json,
          batting_first, last_seq, current_innings, target, result_text, started_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT(id) DO NOTHING`,
        [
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
          match.updatedAt,
        ]
      );
      return (await this.getMatch(match.id)) ?? match;
    },

    async listMatches() {
      const res = await pool.query(
        `SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, started_at DESC`
      );
      return res.rows.map(parseMatchRow);
    },

    async getMatch(id) {
      const res = await pool.query(`SELECT * FROM matches WHERE id = $1`, [id]);
      return res.rows[0] ? parseMatchRow(res.rows[0]) : null;
    },

    async updateMatchState(id, patch) {
      const existing = await this.getMatch(id);
      if (!existing) return;
      await pool.query(
        `UPDATE matches SET status = $1, current_innings = $2, target = $3, result_text = $4, updated_at = $5 WHERE id = $6`,
        [
          patch.status ?? existing.status,
          patch.currentInnings ?? existing.currentInnings,
          patch.target === undefined ? existing.target : patch.target,
          patch.resultText === undefined ? existing.resultText : patch.resultText,
          new Date().toISOString(),
          id,
        ]
      );
    },

    async resetMatch(id) {
      const client = await pool.connect();
      const now = new Date().toISOString();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM balls WHERE match_id = $1`, [id]);
        await client.query(`DELETE FROM innings_summaries WHERE match_id = $1`, [id]);
        await client.query(`DELETE FROM predictions WHERE match_id = $1`, [id]);
        await client.query(
          `UPDATE matches SET status = 'live', last_seq = 0, current_innings = 1, target = NULL, result_text = NULL, started_at = $1, updated_at = $2 WHERE id = $3`,
          [now, now, id]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      const updated = await this.getMatch(id);
      if (!updated) throw new Error(`Match ${id} not found`);
      return updated;
    },

    async appendBall(input: NewBallInput): Promise<BallRecord> {
      const client = await pool.connect();
      const createdAt = new Date().toISOString();
      try {
        await client.query('BEGIN');
        // Row-level lock guarantees strictly increasing monotonic seq even across multiple app instances
        const matchRes = await client.query(
          `UPDATE matches SET last_seq = last_seq + 1, current_innings = $1, updated_at = $2 WHERE id = $3 RETURNING last_seq`,
          [input.innings, createdAt, input.matchId]
        );
        if (!matchRes.rows[0]) {
          throw new Error(`Match ${input.matchId} not found`);
        }
        const nextSeq = Number(matchRes.rows[0].last_seq);
        const ins = await client.query(
          `INSERT INTO balls (
            match_id, seq, innings, over_num, ball_in_over, is_legal,
            batting_team, bowling_team, batter, non_striker, bowler,
            runs_off_bat, extras, extra_type, total_runs,
            is_wicket, wicket_type, dismissed_player, commentary, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
          RETURNING id`,
          [
            input.matchId,
            nextSeq,
            input.innings,
            input.over,
            input.ballInOver,
            input.isLegal,
            input.battingTeam,
            input.bowlingTeam,
            input.batter,
            input.nonStriker,
            input.bowler,
            input.runsOffBat,
            input.extras,
            input.extraType,
            input.totalRuns,
            input.isWicket,
            input.wicketType,
            input.dismissedPlayer,
            input.commentary ?? null,
            createdAt,
          ]
        );
        await client.query('COMMIT');
        return {
          id: Number(ins.rows[0].id),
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
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async getBalls(matchId, sinceSeq = 0) {
      const safeSince = Number.isFinite(sinceSeq) ? Math.max(0, Math.floor(sinceSeq)) : 0;
      const res = await pool.query(
        `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
        [matchId, safeSince]
      );
      return res.rows.map(parseBallRow);
    },

    async updateBallCommentary(matchId, seq, commentary) {
      await pool.query(`UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3`, [commentary, matchId, seq]);
    },

    async saveInningsSummary(summary: InningsSummaryRecord) {
      await pool.query(
        `INSERT INTO innings_summaries (match_id, innings, headline, highlights_json, source, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT(match_id, innings) DO UPDATE SET
           headline = EXCLUDED.headline,
           highlights_json = EXCLUDED.highlights_json,
           source = EXCLUDED.source,
           created_at = EXCLUDED.created_at`,
        [summary.matchId, summary.innings, summary.headline, JSON.stringify(summary.highlights), summary.source, summary.createdAt]
      );
      return summary;
    },

    async getInningsSummaries(matchId) {
      const res = await pool.query(`SELECT * FROM innings_summaries WHERE match_id = $1 ORDER BY innings ASC`, [matchId]);
      return res.rows.map((r) => ({
        matchId: String(r.match_id),
        innings: Number(r.innings) as 1 | 2,
        headline: String(r.headline),
        highlights: (typeof r.highlights_json === 'string' ? JSON.parse(r.highlights_json) : r.highlights_json) as string[],
        source: String(r.source) as 'llm' | 'grounded-engine',
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    },

    async createPrediction({ matchId, userId, userName, innings, over, bucket }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await pool.query(
        `INSERT INTO predictions (id, match_id, user_id, user_name, innings, over_num, bucket, settled, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8)`,
        [id, matchId, userId, userName, innings, over, bucket, createdAt]
      );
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
      const res = await pool.query(
        `SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 AND innings = $3 AND over_num = $4`,
        [matchId, userId, innings, over]
      );
      return res.rows[0] ? parsePredictionRow(res.rows[0]) : null;
    },

    async getPredictionsByMatch(matchId, userId) {
      if (userId) {
        const res = await pool.query(
          `SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY innings DESC, over_num DESC`,
          [matchId, userId]
        );
        return res.rows.map(parsePredictionRow);
      }
      const res = await pool.query(`SELECT * FROM predictions WHERE match_id = $1 ORDER BY created_at DESC`, [matchId]);
      return res.rows.map(parsePredictionRow);
    },

    async getUnsettledPredictionsForOver(matchId, innings, over) {
      const res = await pool.query(
        `SELECT * FROM predictions WHERE match_id = $1 AND innings = $2 AND over_num = $3 AND settled = FALSE`,
        [matchId, innings, over]
      );
      return res.rows.map(parsePredictionRow);
    },

    async settlePrediction({ id, actualRuns, actualBucket, points }) {
      await pool.query(
        `UPDATE predictions SET actual_runs = $1, actual_bucket = $2, points = $3, settled = TRUE WHERE id = $4`,
        [actualRuns, actualBucket, points, id]
      );
    },

    async getLeaderboard(matchId): Promise<LeaderboardEntry[]> {
      const preds = await this.getPredictionsByMatch(matchId);
      return buildLeaderboardFromPredictions(preds);
    },

    async saveChatMessage({ matchId, userId, userName, role, text }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await pool.query(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, role, text, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, matchId, userId, userName, role, text, createdAt]
      );
      return { id, matchId, userId, userName, role, text, createdAt };
    },

    async getChatMessages(matchId, limit = 60): Promise<ChatMessage[]> {
      const res = await pool.query(
        `SELECT * FROM (
           SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2
         ) sub ORDER BY created_at ASC`,
        [matchId, limit]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        role: String(r.role) as UserRole,
        text: String(r.text),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    },

    async savePushSubscription(sub) {
      await pool.query(
        `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, user_id, match_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(endpoint) DO UPDATE SET
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           user_id = EXCLUDED.user_id,
           match_id = EXCLUDED.match_id`,
        [crypto.randomUUID(), sub.endpoint, sub.p256dh, sub.auth, sub.userId, sub.matchId, new Date().toISOString()]
      );
    },

    async getPushSubscriptions(matchId): Promise<PushSubscriptionRecord[]> {
      const res = await pool.query(`SELECT * FROM push_subscriptions WHERE match_id = $1`, [matchId]);
      return res.rows.map((r) => ({
        id: String(r.id),
        endpoint: String(r.endpoint),
        p256dh: String(r.p256dh),
        auth: String(r.auth),
        userId: r.user_id ? String(r.user_id) : null,
        matchId: String(r.match_id),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    },

    async deletePushSubscription(endpoint) {
      await pool.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
    },
  };
}
