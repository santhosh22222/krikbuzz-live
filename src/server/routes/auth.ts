import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, signJwt, verifyPassword } from '../auth.js';
import { DatabaseRepository } from '../db/index.js';

const signupSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

export function createAuthRouter(
  repo: DatabaseRepository,
  jwtSecret: string,
  requireAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireAuth']
) {
  const router = Router();

  router.post('/signup', async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signup details', details: parsed.error.flatten().fieldErrors });
      return;
    }

    const { email, password, name } = parsed.data;
    const existing = await repo.findUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Security: public signup ALWAYS assigns role='fan' — never trust client-supplied role
    const user = await repo.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'fan',
    });

    const token = signJwt(user, jwtSecret);
    res.status(201).json({ token, user });
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid login details' });
      return;
    }

    const { email, password } = parsed.data;
    const found = await repo.findUserByEmail(email);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = {
      id: found.id,
      email: found.email,
      name: found.name,
      role: found.role,
      createdAt: found.createdAt,
    };
    const token = signJwt(user, jwtSecret);
    res.json({ token, user });
  });

  router.get('/me', requireAuth, async (req, res) => {
    const fresh = req.user ? await repo.findUserById(req.user.id) : null;
    if (!fresh) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: fresh });
  });

  return router;
}
