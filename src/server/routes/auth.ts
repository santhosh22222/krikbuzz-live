import crypto from 'node:crypto';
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

const googleSchema = z.object({
  credential: z.string().min(20).max(4096),
});

interface GoogleTokenInfo {
  aud?: string;
  iss?: string;
  exp?: string;
  email?: string;
  email_verified?: string;
  name?: string;
}

export function createAuthRouter(
  repo: DatabaseRepository,
  jwtSecret: string,
  requireAuth: ReturnType<typeof import('../auth.js').createAuthMiddleware>['requireAuth'],
  googleClientId = ''
) {
  const router = Router();

  router.get('/config', (_req, res) => {
    res.json({ googleClientId: googleClientId || null });
  });

  router.post('/google', async (req, res) => {
    if (!googleClientId) {
      res.status(503).json({ error: 'Google Sign-In is not configured on this server yet.' });
      return;
    }

    const parsed = googleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Missing or invalid Google credential.' });
      return;
    }

    try {
      const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(
        parsed.data.credential
      )}`;
      const verifyRes = await fetch(verifyUrl);
      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Google token verification failed.' });
        return;
      }

      const info = (await verifyRes.json()) as GoogleTokenInfo;
      const validIssuer = info.iss === 'https://accounts.google.com' || info.iss === 'accounts.google.com';
      const notExpired = info.exp ? Number(info.exp) > Math.floor(Date.now() / 1000) : false;

      if (
        info.aud !== googleClientId ||
        !validIssuer ||
        !notExpired ||
        info.email_verified !== 'true' ||
        !info.email
      ) {
        res.status(401).json({ error: 'Invalid or unverified Google ID token.' });
        return;
      }

      const normalizedEmail = info.email.toLowerCase().trim();
      const existing = await repo.findUserByEmail(normalizedEmail);
      const user = existing
        ? {
            id: existing.id,
            email: existing.email,
            name: existing.name,
            role: existing.role,
            createdAt: existing.createdAt,
          }
        : await repo.createUser({
            email: normalizedEmail,
            name: (info.name || normalizedEmail.split('@')[0]).trim().slice(0, 80),
            passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
            role: 'fan',
          });

      const token = signJwt(user, jwtSecret);
      res.json({ token, user });
    } catch {
      res.status(502).json({ error: 'Could not verify Google sign-in right now.' });
    }
  });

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
