import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { AiService } from './ai.js';
import { createAuthMiddleware } from './auth.js';
import { AppConfig } from './config.js';
import { createRepository, DatabaseRepository } from './db/index.js';
import { createPubSubBus, PubSubBus } from './pubsub.js';
import { PushService } from './push.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createPushRouter } from './routes/push.js';
import { seedDatabase } from './seed.js';
import { MatchEngine } from './simulator.js';
import { MatchWebSocketHub } from './ws.js';

export interface KrikbuzzServerInstance {
  app: express.Express;
  server: http.Server;
  repo: DatabaseRepository;
  pubsub: PubSubBus;
  wsHub: MatchWebSocketHub;
  engine: MatchEngine;
  ai: AiService;
  start(): Promise<number>;
  stop(): Promise<void>;
}

export async function createKrikbuzzServer(
  config: AppConfig,
  overrides?: { repo?: DatabaseRepository; startSimulator?: boolean }
): Promise<KrikbuzzServerInstance> {
  const repo = overrides?.repo ?? createRepository(config);
  await repo.init();
  await seedDatabase(repo, config);

  const pubsub = createPubSubBus(config.redisUrl, config.instanceId);
  const ai = new AiService(config);
  const push = new PushService(config, repo);
  const engine = new MatchEngine(repo, pubsub, ai, push, config.simulatorIntervalMs);

  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub(server, repo, pubsub, config.instanceId);
  await wsHub.init();

  const { optionalAuth, requireAuth, requireRole } = createAuthMiddleware(config.jwtSecret);

  /** Required contract: GET /api/health -> { "status": "ok" } */
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      db: repo.driver,
      pubsub: pubsub.mode,
      ai: ai.activeProvider,
      wsConnections: wsHub.getConnectionCount(),
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.use('/api/auth', createAuthRouter(repo, config.jwtSecret, requireAuth, config.googleClientId));
  app.use('/api/matches', createMatchesRouter(repo, engine, requireAuth, requireRole));
  app.use('/api/matches', createPredictionsRouter(repo, optionalAuth, requireAuth));
  app.use('/api/matches', createChatRouter(repo, pubsub, ai, requireAuth));
  app.use('/api/matches', createAskRouter(repo, ai));
  app.use('/api/push', createPushRouter(repo, push, optionalAuth));

  // JSON error handler for malformed payloads
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  // Serve built Vite SPA in production
  const clientDir = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDir)) {
    app.use(
      express.static(clientDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get(/^(?!\/api(?:\/|$)|\/ws(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        hint: 'Run `npm run build` to serve the web client from this server, or `npm run dev` for Vite HMR.',
      });
    });
  }

  return {
    app,
    server,
    repo,
    pubsub,
    wsHub,
    engine,
    ai,
    async start() {
      const shouldSim = overrides?.startSimulator ?? config.simulatorEnabled;
      if (shouldSim) {
        engine.startDemoLoop();
      }
      return new Promise<number>((resolve) => {
        server.listen(config.port, () => {
          const addr = server.address();
          const boundPort = typeof addr === 'object' && addr ? addr.port : config.port;
          console.log(
            `[krikbuzz] ${config.instanceId} listening on http://localhost:${boundPort} (db=${repo.driver}, pubsub=${pubsub.mode}, ai=${ai.activeProvider})`
          );
          resolve(boundPort);
        });
      });
    },
    async stop() {
      engine.stop();
      await wsHub.close();
      await pubsub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}
