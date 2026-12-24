import { Router } from 'express';
import { z } from 'zod';
import { DatabaseRepository } from '../db/index.js';
import { PushService } from '../push.js';

const subSchema = z.object({
  matchId: z.string().min(1).default('demo'),
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

export function createPushRouter(
  repo: DatabaseRepository,
  push: PushService,
  optionalAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['optionalAuth']
) {
  const router = Router();

  router.get('/public-key', (_req, res) => {
    res.json({ publicKey: push.getPublicKey() });
  });

  router.post('/subscribe', optionalAuth, async (req, res) => {
    const parsed = subSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid push subscription payload.' });
      return;
    }
    await repo.savePushSubscription({
      endpoint: parsed.data.subscription.endpoint,
      p256dh: parsed.data.subscription.keys.p256dh,
      auth: parsed.data.subscription.keys.auth,
      userId: req.user?.id ?? null,
      matchId: parsed.data.matchId,
    });
    res.status(201).json({ subscribed: true });
  });

  router.delete('/subscribe', async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (endpoint) {
      await repo.deletePushSubscription(endpoint);
    }
    res.json({ unsubscribed: true });
  });

  return router;
}
