import { Router } from 'express';
import { z } from 'zod';
import { AiService } from '../ai.js';
import { DatabaseRepository } from '../db/index.js';
import { PubSubBus } from '../pubsub.js';
import { SlidingWindowRateLimiter } from '../ratelimit.js';

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(280, 'Message must be 280 characters or fewer'),
});

export function createChatRouter(
  repo: DatabaseRepository,
  pubsub: PubSubBus,
  ai: AiService,
  requireAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireAuth']
) {
  const router = Router();
  // M5: Rate limit 5 messages per 10 seconds per user per match
  const limiter = new SlidingWindowRateLimiter(5, 10_000);
  const cleanupTimer = setInterval(() => limiter.prune(), 60_000);
  cleanupTimer.unref?.();

  router.get('/:id/chat', async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const messages = await repo.getChatMessages(match.id, 60);
    res.json({ messages });
  });

  /** Required contract: POST /api/matches/:id/chat {text} */
  router.post('/:id/chat', requireAuth, async (req, res) => {
    const match = await repo.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message.' });
      return;
    }

    const user = req.user!;
    const rl = limiter.check(`${match.id}:${user.id}`);
    if (!rl.allowed) {
      const retrySec = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Slow down! Rate limit is 5 messages per 10 seconds. Try again in ${retrySec}s.`,
        retryAfterMs: rl.retryAfterMs,
      });
      return;
    }

    // M5: AI moderation blocks abuse with HTTP 422
    const mod = await ai.moderateChatMessage(parsed.data.text);
    if (!mod.allowed) {
      res.status(422).json({
        error: mod.reason || 'Message blocked by AI moderation.',
        category: mod.category || 'moderation',
        moderated: true,
      });
      return;
    }

    const message = await repo.saveChatMessage({
      matchId: match.id,
      userId: user.id,
      userName: user.name,
      role: user.role,
      text: parsed.data.text,
    });

    await pubsub.publish(match.id, {
      type: 'chat',
      matchId: match.id,
      message,
    });

    res.status(201).json({
      message,
      remaining: rl.remaining,
    });
  });

  return router;
}
