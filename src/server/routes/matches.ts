import { Router } from 'express';
import { z } from 'zod';
import { computeMatchScorecard } from '../../shared/cricket.js';
import { DatabaseRepository } from '../db/index.js';
import { MatchEngine } from '../simulator.js';

const simulateSchema = z
  .object({
    runs: z.number().int().min(0).max(6).optional(),
    isWicket: z.boolean().optional(),
    extraType: z.enum(['wide', 'noball', 'bye', 'legbye']).nullable().optional(),
    count: z.number().int().min(1).max(30).optional(),
    reset: z.boolean().optional(),
  })
  .optional();

export function createMatchesRouter(
  repo: DatabaseRepository,
  engine: MatchEngine,
  requireAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireAuth'],
  requireRole: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireRole']
) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const matches = await repo.listMatches();
    const enriched = await Promise.all(
      matches.map(async (match) => {
        const [balls, summaries] = await Promise.all([
          repo.getBalls(match.id, 0),
          repo.getInningsSummaries(match.id),
        ]);
        const scorecard = computeMatchScorecard(match, balls, summaries);
        return { ...match, scorecard };
      })
    );
    res.json({ matches: enriched });
  });

  router.get('/:id', async (req, res) => {
    const match = await repo.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const [balls, summaries] = await Promise.all([
      repo.getBalls(match.id, 0),
      repo.getInningsSummaries(match.id),
    ]);
    const scorecard = computeMatchScorecard(match, balls, summaries);
    res.json({ match, scorecard });
  });

  /** Required contract: GET /api/matches/:id/balls?since=<seq> -> { "balls": [...] } */
  router.get('/:id/balls', async (req, res) => {
    const match = await repo.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const rawSince = req.query.since;
    const since = rawSince !== undefined ? Math.max(0, Number.parseInt(String(rawSince), 10) || 0) : 0;
    const balls = await repo.getBalls(match.id, since);
    res.json({ balls });
  });

  router.get('/:id/scorecard', async (req, res) => {
    const match = await repo.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const [balls, summaries] = await Promise.all([
      repo.getBalls(match.id, 0),
      repo.getInningsSummaries(match.id),
    ]);
    res.json({ scorecard: computeMatchScorecard(match, balls, summaries) });
  });

  router.get('/:id/summaries', async (req, res) => {
    const match = await repo.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const summaries = await repo.getInningsSummaries(match.id);
    res.json({ summaries });
  });

  /** Required contract: POST /api/matches/:id/simulate is admin only */
  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = simulateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid simulation parameters', details: parsed.error.flatten() });
      return;
    }

    const opts = parsed.data ?? {};
    const count = opts.count ?? 1;

    if (opts.reset && !opts.count && opts.runs === undefined && !opts.isWicket && !opts.extraType) {
      const scorecard = await engine.resetMatch(match.id);
      res.json({ reset: true, scorecard });
      return;
    }

    let lastResult = null;
    const simulated = [];
    for (let i = 0; i < count; i += 1) {
      lastResult = await engine.simulateBall(match.id, {
        runs: opts.runs,
        isWicket: opts.isWicket,
        extraType: opts.extraType ?? undefined,
        reset: i === 0 ? opts.reset : false,
      });
      simulated.push(lastResult.ball);
    }

    res.status(201).json({
      ball: lastResult?.ball ?? null,
      balls: simulated,
      scorecard: lastResult?.scorecard ?? null,
    });
  });

  return router;
}
