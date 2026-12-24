import { Router } from 'express';
import { z } from 'zod';
import { isOverLocked } from '../../shared/cricket.js';
import { DatabaseRepository } from '../db/index.js';

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export function createPredictionsRouter(
  repo: DatabaseRepository,
  optionalAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['optionalAuth'],
  requireAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireAuth']
) {
  const router = Router();

  /** Required contract: POST /api/matches/:id/predictions {innings, over, bucket} */
  router.post('/:id/predictions', requireAuth, async (req, res) => {
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid prediction. Provide innings (1 or 2), over (integer), and bucket (0-5, 6-10, or 11+).',
      });
      return;
    }

    const { innings, over, bucket } = parsed.data;
    if (over > match.maxOvers) {
      res.status(400).json({ error: `Over must be between 1 and ${match.maxOvers} for this match.` });
      return;
    }

    const balls = await repo.getBalls(match.id, 0);
    // Lock rule: cannot predict an over once its first ball has been bowled (or any later innings started)
    if (isOverLocked(balls, innings, over) || balls.some((b) => b.innings > innings)) {
      res.status(409).json({ error: `Predictions for Innings ${innings}, Over ${over} are locked (over already started).` });
      return;
    }

    // One prediction per fan per over (enforced both in handler and via UNIQUE DB constraint)
    const user = req.user!;
    const existing = await repo.getUserPrediction(match.id, user.id, innings, over);
    if (existing) {
      res.status(409).json({
        error: `You have already predicted "${existing.bucket}" for Innings ${innings}, Over ${over}.`,
        prediction: existing,
      });
      return;
    }

    try {
      const prediction = await repo.createPrediction({
        matchId: match.id,
        userId: user.id,
        userName: user.name,
        innings,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch {
      res.status(409).json({ error: `Duplicate prediction for Innings ${innings}, Over ${over}.` });
    }
  });

  router.get('/:id/predictions', optionalAuth, async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const predictions = req.user ? await repo.getPredictionsByMatch(match.id, req.user.id) : [];
    res.json({ predictions });
  });

  /** Required contract: GET /api/matches/:id/leaderboard */
  router.get('/:id/leaderboard', async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const leaderboard = await repo.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  return router;
}
