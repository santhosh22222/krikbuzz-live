import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createKrikbuzzServer, KrikbuzzServerInstance } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { createSqliteRepository } from '../src/server/db/sqlite.js';
import { ServerWsMessage } from '../src/shared/types.js';

describe('Full API & WebSocket contract suite', () => {
  let instance: KrikbuzzServerInstance;
  let baseUrl = '';
  let wsUrl = '';
  let adminToken = '';
  let fanToken = '';

  const adminEmail = 'admin@krikbuzz.live';
  const adminPassword = 'TestAdminPassword1!';

  beforeAll(async () => {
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
    const repo = createSqliteRepository(':memory:');
    instance = await createKrikbuzzServer(config, { repo, startSimulator: false });
    const port = await instance.start();
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await instance.stop();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
  });

  it('POST /api/auth/signup and /login enforce roles securely', async () => {
    // Fan signup (attempting role escalation via payload must be ignored)
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'fan1@example.com',
        password: 'password123',
        name: 'Aarav',
        role: 'admin',
      }),
    });
    expect(signupRes.status).toBe(201);
    const signupJson = (await signupRes.json()) as { token: string; user: { role: string; email: string } };
    expect(signupJson.token).toBeTruthy();
    expect(signupJson.user.role).toBe('fan');
    fanToken = signupJson.token;

    // Admin login
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    expect(adminLoginRes.status).toBe(200);
    const adminJson = (await adminLoginRes.json()) as { token: string; user: { role: string } };
    expect(adminJson.user.role).toBe('admin');
    adminToken = adminJson.token;

    // POST /api/matches/:id/simulate must reject unauthenticated (401) and fan (403)
    const unauth = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: 'POST' });
    expect(unauth.status).toBe(401);

    const forbidden = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect(forbidden.status).toBe(403);
  });

  it('handles predictions, double-prediction rejection, over locking, and automatic scoring', async () => {
    // Predict Over 1 bucket '11+' before any ball is bowled
    const predRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    expect(predRes.status).toBe(201);

    // Double prediction for same over must return 409
    const dupRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    expect(dupRes.status).toBe(409);

    // Simulate 1 ball (2 runs) to start Over 1
    const sim1 = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 2 }),
    });
    expect(sim1.status).toBe(201);

    // Sign up second fan and try to predict Over 1 after it started -> locked (409)
    const fan2Signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fan2@example.com', password: 'password123', name: 'Priya' }),
    });
    const fan2Token = ((await fan2Signup.json()) as { token: string }).token;

    const lockedRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan2Token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(lockedRes.status).toBe(409);

    // Complete Over 1 with 5 more balls of 2 runs -> total 12 runs ('11+') -> exact 10 points!
    const simRest = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 2, count: 5 }),
    });
    expect(simRest.status).toBe(201);

    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as { leaderboard: Array<{ userName: string; points: number }> };
    expect(lbJson.leaderboard[0].userName).toBe('Aarav');
    expect(lbJson.leaderboard[0].points).toBe(10);
  });

  it('replays missed balls strictly in order via HTTP and WebSocket since=<seq>', async () => {
    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=2`);
    expect(ballsRes.status).toBe(200);
    const ballsJson = (await ballsRes.json()) as { balls: Array<{ seq: number }> };
    expect(ballsJson.balls.map((b) => b.seq)).toEqual([3, 4, 5, 6]);

    // WebSocket reconnect replay since=2 -> must receive seq 3,4,5,6 in order BEFORE live seq 7
    const receivedSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}/ws?matchId=demo&since=2`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WS replay timed out'));
      }, 5000);

      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw)) as ServerWsMessage;
        if (msg.type === 'ball') {
          receivedSeqs.push(msg.seq);
          if (receivedSeqs.length === 5) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        } else if (msg.type === 'replay_complete') {
          // Trigger one live ball right after replay finishes
          await fetch(`${baseUrl}/api/matches/demo/simulate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ runs: 4 }),
          });
        }
      });
      ws.on('error', reject);
    });

    expect(receivedSeqs).toEqual([3, 4, 5, 6, 7]);
  });

  it('enforces chat AI moderation (422) and rate limit (5 messages / 10s -> 429)', async () => {
    // Send 5 valid messages -> all 201
    for (let i = 1; i <= 5; i += 1) {
      const okRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ text: `Go India shot #${i}!` }),
      });
      expect(okRes.status).toBe(201);
    }

    // 6th message within 10s -> 429
    const limitedRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Too fast!' }),
    });
    expect(limitedRes.status).toBe(429);

    // Separate fan sends abusive message -> blocked by AI moderation with HTTP 422
    const modFanRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'modtest@example.com', password: 'password123', name: 'ModTest' }),
    });
    const modFanToken = ((await modFanRes.json()) as { token: string }).token;

    const abuseRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modFanToken}` },
      body: JSON.stringify({ text: 'you are an idiot moron' }),
    });
    expect(abuseRes.status).toBe(422);
  });

  it('answers grounded Ask the Match questions and refuses out-of-scope questions', async () => {
    const okAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    expect(okAsk.status).toBe(200);
    const okJson = (await okAsk.json()) as { answer: string; refused: boolean };
    expect(okJson.refused).toBe(false);
    expect(okJson.answer.length).toBeGreaterThan(10);

    const refuseAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the ticket price for tomorrow?' }),
    });
    expect(refuseAsk.status).toBe(200);
    const refuseJson = (await refuseAsk.json()) as { refused: boolean };
    expect(refuseJson.refused).toBe(true);
  });
});
