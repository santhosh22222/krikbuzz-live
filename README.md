# Krikbuzz Live

A mobile-first, real-time cricket match centre engineered for sub-second ball fan-out, gapless WebSocket reconnect replay, locked over predictions with live leaderboards, moderated fan chat, and strictly grounded AI commentary & Q&A.

## Highlights

- **M1 Auth & Roles** — Salted `scrypt` password hashing, HMAC-SHA256 Bearer JWTs, public signup strictly assigns `fan`, admin-only simulation enforced on the server (`401` / `403`).
- **M2 Live Feed & Scorecard** — Every delivery stored with an atomic monotonic `seq` per match. Scorecard calculates runs, wickets, legal-only overs, run rate, extras, strike rates, bowling economy, fall of wickets, and chase equation.
- **M3 Realtime & Gapless Replay** — Native `ws` hub at `/ws?matchId=<id>&since=<seq>`. Pre-serialized broadcast delivers balls in milliseconds; reconnecting clients receive every missed ball strictly in ascending order *before* buffered live balls.
- **M4 Predictions & Leaderboard** — Predict next over bucket (`0-5`, `6-10`, `11+`). Locked once the over starts, unique constraint prevents double predictions, auto-scored on over completion (`10` exact, `3` adjacent, `0` miss), live leaderboard broadcast over WS.
- **M5 Fan Chat** — Realtime per-match chat, sliding-window rate limit (`5` msgs / `10s` → HTTP `429`), multi-layer moderation (`HTTP 422`) catching profanity, leetspeak obfuscation, harassment, threats, hate speech, and spam (plus optional LLM classifier).
- **M6 Grounded AI** — Supports **Gemini**, **Groq**, or **OpenRouter** with an automatic deterministic strictly-grounded fallback engine:
  - One-line ball commentary generated asynchronously (never blocks the live feed).
  - "Ask the match" answers from stored SQL data only, runs a numeric hallucination verifier on LLM output, and refuses out-of-scope questions.
- **M7 Mobile-First Product Quality** — Responsive stadium-dark UI (mobile bottom tabs + desktop 2-column grid), skeletons, empty/error states, ARIA live regions, keyboard focus rings.
- **G1 Multi-Instance Scaling** — Redis pub/sub (`ioredis`) + PostgreSQL (`pg`) + Nginx WS load balancer included in `docker-compose.yml` running **2 hub instances** (`hub-1`, `hub-2`).
- **G2 AI Innings Summary** — Automatically generates a headline and 3 grounded highlights when each innings finishes.
- **Bonus Features** — Offline-capable **PWA** (Service Worker + cached scorecard fallback), **Wicket Push Notifications** (Web Push VAPID + Notification API fallback), and **Voice "Ask the Match"** (Web Speech API mic button).

## Quick Start (Local)

```bash
npm install
cp .env.example .env
npm run build
npm start
```

Open `http://localhost:3000`.

- Zero external database required locally: uses built-in persistent `node:sqlite` (`data/krikbuzz.db`) in WAL mode.
- Set `DATABASE_URL` to automatically switch to PostgreSQL.
- Set `REDIS_URL` to automatically switch to Redis Pub/Sub.
- Set `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` to enable live LLM generation (with automatic numeric grounding verification).
- Default demo match `demo` runs a 5-over blitz loop (`~2.5s`/ball) so you can watch over scoring, innings summaries, and match loops live within minutes.
- Seeded admin account (change via env in production): `admin@krikbuzz.live` / `AdminPass123!`.

For development with Vite HMR:

```bash
npm run dev
```

## Multi-Instance Scaling (G1)

```bash
docker compose up --build
```

Spins up PostgreSQL, Redis, `app1` (`hub-1`, runs simulator), `app2` (`hub-2`, fan-out only), and Nginx load-balancing HTTP + `/ws` across both instances at `http://localhost:8080`.

## API & WebSocket Contract

| Method / Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", instanceId, db, pubsub, ai, wsConnections }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (`role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Current authenticated user |
| `GET /api/matches` | Public | List matches with live scorecards (`demo` always live) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Ordered replay then live `{"type":"ball","seq":...}` messages |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket: "0-5" \| "6-10" \| "11+" }` |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked fan prediction leaderboard |
| `GET /api/matches/:id/chat` | Public | Recent match chat history |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — rate limit `5/10s` (`429`), AI mod (`422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused, source, seq }` |
| `POST /api/matches/:id/simulate` | Admin | Advance match by 1+ balls (`401` unauth, `403` fan) |
| `GET /api/push/public-key` | Public | VAPID public key for Web Push subscriptions |
| `POST /api/push/subscribe` | Optional | Register browser push subscription for wicket alerts |

## Tests

```bash
# Typecheck + unit tests + full HTTP/WS contract tests
npm run typecheck
npm test

# 50-client concurrent WebSocket fan-out latency (< 1s SLA) & replay check
npm run test:load

# Run the same 50-client load test against a deployed URL
TARGET_URL=https://your-app.onrender.com ADMIN_EMAIL=admin@krikbuzz.live ADMIN_PASSWORD=... npm run test:load
```

## Deploying Live (Persistent WebSockets)

Because this app hosts a stateful WebSocket hub and a continuous 2.5-second ball simulator, deploy it on a container/long-running host such as **Render** (using the included `render.yaml`), **Railway**, or **Fly.io** — rather than stateless serverless functions.

1. Push this repo to GitHub (public).
2. Connect the repo on Render using the included `render.yaml` Blueprint (or Dockerfile).
3. Set `ADMIN_PASSWORD`, optionally `DATABASE_URL` (e.g. Neon Postgres), `REDIS_URL` (e.g. Upstash Redis), and `GEMINI_API_KEY` or `GROQ_API_KEY`.
4. Verify `GET /api/health` returns `{ "status": "ok" }` and run `TARGET_URL=... npm run test:load`.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the deep dive on replay ordering, AI grounding guardrails, and what breaks first at 100,000 fans.
