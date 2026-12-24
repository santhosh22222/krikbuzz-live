import { Router } from 'express';
import { z } from 'zod';
import { computeMatchScorecard } from '../../shared/cricket.js';
import { AiService } from '../ai.js';
import { DatabaseRepository } from '../db/index.js';

const askSchema = z.object({
  question: z.string().trim().min(2, 'Please ask a question').max(300, 'Question is too long'),
});

export function createAskRouter(repo: DatabaseRepository, ai: AiService) {
  const router = Router();

  /** Required contract: POST /api/matches/:id/ask {question} -> { "answer": "..." } */
  router.post('/:id/ask', async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question.' });
      return;
    }

    const [balls, summaries, leaderboard] = await Promise.all([
      repo.getBalls(match.id, 0),
      repo.getInningsSummaries(match.id),
      repo.getLeaderboard(match.id),
    ]);
    const scorecard = computeMatchScorecard(match, balls, summaries);
    const result = await ai.answerMatchQuestion(parsed.data.question, match, balls, scorecard, leaderboard);
    res.json(result);
  });

  return router;
}
