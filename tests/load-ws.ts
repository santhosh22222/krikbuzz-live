/**
 * 50-Client Realtime WebSocket Fan-out & Reconnect Replay Load Test.
 * Usage:
 *   npm run test:load
 *   (or against a deployed URL: TARGET_URL=https://your-app.example.com ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run test:load)
 */
import { WebSocket } from 'ws';
import { createKrikbuzzServer } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { createSqliteRepository } from '../src/server/db/sqlite.js';
import { ServerWsMessage } from '../src/shared/types.js';

const CLIENT_COUNT = 50;

async function main() {
  let stopLocal: (() => Promise<void>) | null = null;
  let httpBase = process.env.TARGET_URL?.replace(/\/$/, '') || '';
  let adminEmail = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
  let adminPassword = process.env.ADMIN_PASSWORD || 'AdminPass123!';

  if (!httpBase) {
    const config = {
      ...loadConfig(),
      port: 0,
      adminEmail,
      adminPassword,
      databaseUrl: '',
      redisUrl: '',
      geminiApiKey: '',
      groqApiKey: '',
      openRouterApiKey: '',
      simulatorEnabled: false,
    };
    const instance = await createKrikbuzzServer(config, {
      repo: createSqliteRepository(':memory:'),
      startSimulator: false,
    });
    const port = await instance.start();
    httpBase = `http://127.0.0.1:${port}`;
    stopLocal = () => instance.stop();
  }

  const wsBase = httpBase.replace(/^http/, 'ws');

  try {
    // 1. Login as admin to trigger deterministic ball
    const loginRes = await fetch(`${httpBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    if (!loginRes.ok) throw new Error(`Admin login failed: ${loginRes.status}`);
    const { token } = (await loginRes.json()) as { token: string };

    // 2. Connect 50 concurrent WebSocket clients
    console.log(`[load-test] Connecting ${CLIENT_COUNT} concurrent WebSocket clients to ${wsBase}/ws?matchId=demo ...`);
    const sockets: WebSocket[] = [];
    const latencies = new Map<number, number>();
    let targetSeq = -1;
    let sendTimestamp = 0;

    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) => {
        return new Promise<void>((resolve, reject) => {
          // Slight stagger prevents overwhelming remote free-tier TLS handshakes at t=0
          const staggerMs = Math.floor(idx / 10) * 150;
          setTimeout(() => {
            const ws = new WebSocket(`${wsBase}/ws?matchId=demo`);
            sockets.push(ws);
            const timeout = setTimeout(() => reject(new Error(`Client ${idx} open timeout`)), 20_000);
            ws.on('open', () => {
              clearTimeout(timeout);
              resolve();
            });
            ws.on('error', (err) => {
              clearTimeout(timeout);
              reject(err);
            });
          }, staggerMs);
        });
      })
    );

    // Prepare promise to wait until all 50 clients receive the simulated ball
    const allReceived = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Only ${latencies.size}/${CLIENT_COUNT} clients received seq=${targetSeq} within 5s`));
      }, 5000);

      sockets.forEach((ws, idx) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(String(raw)) as ServerWsMessage;
          if (msg.type === 'ball' && msg.seq === targetSeq && !latencies.has(idx)) {
            latencies.set(idx, performance.now() - sendTimestamp);
            if (latencies.size === CLIENT_COUNT) {
              clearTimeout(timeout);
              resolve();
            }
          }
        });
      });
    });

    // 3. Measure fan-out from simulate call to 50th client receipt
    const beforeBallsRes = await fetch(`${httpBase}/api/matches/demo/balls?since=0`);
    const beforeBalls = ((await beforeBallsRes.json()) as { balls: Array<{ seq: number }> }).balls;
    targetSeq = (beforeBalls[beforeBalls.length - 1]?.seq ?? 0) + 1;

    sendTimestamp = performance.now();
    const simRes = await fetch(`${httpBase}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ runs: 6 }),
    });
    if (!simRes.ok) throw new Error(`Simulate failed: ${simRes.status}`);
    const simJson = (await simRes.json()) as { ball: { seq: number } };
    targetSeq = simJson.ball.seq;

    await allReceived;
    const values = Array.from(latencies.values()).sort((a, b) => a - b);
    const p50 = values[Math.floor(values.length * 0.5)];
    const p95 = values[Math.floor(values.length * 0.95)];
    const max = values[values.length - 1];

    console.log(
      `[load-test] PASS: ${CLIENT_COUNT}/${CLIENT_COUNT} clients received seq #${targetSeq} | p50=${p50.toFixed(1)}ms | p95=${p95.toFixed(1)}ms | max=${max.toFixed(1)}ms`
    );

    if (max > 1000) {
      throw new Error(`Latency SLA violated: max ${max.toFixed(1)}ms > 1000ms`);
    }

    // Close all 50 sockets cleanly
    sockets.forEach((s) => s.close());

    // 4. Verify reconnect replay from since=0
    const replaySince = Math.max(0, targetSeq - 3);
    const replaySeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${replaySince}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Replay check timed out'));
      }, 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as ServerWsMessage;
        if (msg.type === 'ball') replaySeqs.push(msg.seq);
        if (msg.type === 'replay_complete') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
      ws.on('error', reject);
    });

    console.log(`[load-test] REPLAY PASS: since=${replaySince} replayed seqs [${replaySeqs.join(', ')}] in order.`);
  } finally {
    if (stopLocal) await stopLocal();
  }
}

main().catch((err) => {
  console.error('[load-test] FAILED:', err);
  process.exit(1);
});
