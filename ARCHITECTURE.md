# Krikbuzz Live — Architecture & Scale Walkthrough

This document covers the three core design decisions and failure modes behind **Krikbuzz Live**:

1. How a reconnecting fan gets every missed ball in order without duplicates or gaps.
2. How the AI is prevented from inventing cricket statistics.
3. What breaks first at **100,000 concurrent fans** — and how to scale past it.

---

## 1. System Architecture

```mermaid
flowchart LR
    Client["Mobile PWA Client\n(React + SW + WS)"] -->|REST /api/*| LB["Nginx / Load Balancer\n(least_conn + WS Upgrade)"]
    Client -->|WS /ws?matchId&since| LB
    LB --> Hub1["Node Hub 1\n(Express + ws + Simulator)"]
    LB --> Hub2["Node Hub 2\n(Express + ws)"]
    Hub1 <-->|Pub/Sub| Redis["Redis\n(krikbuzz:match:events)"]
    Hub2 <-->|Pub/Sub| Redis
    Hub1 --> DB["PostgreSQL / SQLite\n(Atomic seq per match)"]
    Hub2 --> DB
    Hub1 -.->|Async non-blocking| AI["LLM Router\n(Gemini / Groq / OpenRouter\n+ Grounded Engine)"]
    Hub1 -.->|Wicket event| Push["Web Push (VAPID)"]
```

### Dual-Backend Storage & Bus
- **Database (`src/server/db/`)**: Unified async `DatabaseRepository` interface with two implementations:
  - **PostgreSQL (`pg`)**: Production multi-instance adapter using `UPDATE matches SET last_seq = last_seq + 1 ... RETURNING last_seq` inside a transaction for contention-safe monotonic sequence numbers across nodes.
  - **SQLite (`node:sqlite`, WAL mode)**: Zero-config persistent single-node default (`data/krikbuzz.db`) using `BEGIN IMMEDIATE` and `UNIQUE(match_id, seq)`.
- **Pub/Sub (`src/server/pubsub.ts`)**: `RedisPubSubBus` (`ioredis`) when `REDIS_URL` is configured (G1: 2+ hub nodes share every ball, commentary, chat, leaderboard, and innings summary event); `InMemoryPubSubBus` otherwise.

---

## 2. How a Reconnecting Fan Gets Missed Balls (Gapless Ordered Replay)

Naive reconnect implementations fetch `balls?since=lastSeq` and *then* subscribe to live events, creating a classic **race window** where a ball emitted between the DB read and subscription is silently lost (or duplicated).

In `src/server/ws.ts`, each connection uses a **3-phase replay barrier**:

1. **Buffer Before Read**: The client connects to `/ws?matchId=<id>&since=<lastSeq>`. The hub immediately adds the socket to the match room with `replaying = true` and `buffer = []` *before* querying the database.
2. **Ordered Catch-Up**: The hub queries all stored balls with `seq > since` ordered `ASC`, computing a progressive scorecard per ball and sending each with `type: "ball"` and `"replayed": true`, advancing `client.lastSentSeq`.
3. **Sort, Deduplicate & Flush**: Any live pub/sub events that arrived while the DB query was in flight were appended to `client.buffer`. After replay finishes, the hub sorts buffered balls by `seq`, **drops any event with `seq <= client.lastSentSeq`**, flushes the rest, sets `replaying = false`, and emits `replay_complete`.

On the client (`src/client/lib/useMatchSocket.ts`):
- `lastSeqRef` tracks the highest `seq` observed.
- When `online` fires or exponential backoff reconnects, the socket always reopens with `&since=${lastSeqRef.current}`.
- `setBalls` deduplicates by `seq` and sorts ascending, so the timeline stays strictly consistent even under flaky mobile networks.

---

## 3. How We Stop the AI from Inventing Stats

Every AI surface in `src/server/ai.ts` is designed so **the LLM never computes stats or remembers match history on its own**:

1. **Retrieval-First Fact Packet**: For *Ask the Match*, `computeMatchScorecard()` deterministically computes exact runs, wickets, legal overs, run rates, boundaries, extras, dot balls, fall of wickets, batter/bowler splits, over summaries, and leaderboard standings directly from SQL balls. Only that structured JSON packet is sent to the LLM.
2. **Hard Scope Gate (Pre-LLM Refusal)**: Questions asking for data that does not exist in our schema (weather, tickets, speed in kmph, DRS, toss, player salaries, other tournaments like 2011 WC) are rejected *before* calling the LLM with `refused: true`.
3. **Prompt Constraint + `REFUSE` Escape Hatch**: The LLM system prompt instructs it to answer strictly from the provided JSON or output the exact token `REFUSE`.
4. **Post-Generation Numeric Hallucination Verifier (`verifyNumbersGrounded`)**: Every integer and decimal literal in the LLM's output is extracted via regex and verified against the set of numbers present in the facts JSON (plus the user's question). If **even one number** is ungrounded (e.g., an invented "112-meter six" or wrong strike rate), the LLM response is discarded and replaced by the deterministic fact-computed answer.
5. **Non-Blocking Commentary**: Ball commentary is triggered fire-and-forget *after* `pubsub.publish({ type: 'ball', ... })`, so LLM latency or provider outages can never stall the 1-second live feed SLA. Once ready, commentary is persisted to `balls.commentary` and broadcast as `{ type: 'commentary', seq, commentary }`.
6. **Multi-Layer Chat Moderation**: Normalized leetspeak/regex filter catches obvious profanity, slurs, harassment, threats, and betting spam instantaneously with HTTP `422`, backed by an optional LLM classifier when a key is configured.

---

## 4. What Breaks First at 100,000 Concurrent Fans?

At 100,000 simultaneous mobile viewers watching one India match:

1. **First bottleneck — Single Node.js Event Loop & Socket Fan-out**:
   - Even with pre-serialized JSON, looping `ws.send()` over 100k TLS sockets in one process consumes significant CPU/memory (~20–40 KB per socket ≈ 2–4 GB RAM) and pushes tail latency past 1 second.
   - **Fix**: Shard connections horizontally across ~10–20 edge WebSocket gateway nodes (e.g. 5k–10k sockets per node), or move broadcast fan-out to a dedicated push tier (uWebSockets.js / Go / Elixir / managed Ably/Pusher) fed by Kafka or Redis Streams.
2. **Second bottleneck — Database Replay Storm After a Spike or Network Flap**:
   - If a tower drops or the match resumes from an ad break, 50,000 phones reconnecting at once with `?since=N` will hammer Postgres with 50k `SELECT * FROM balls` queries.
   - **Fix**: Maintain a **per-match ring buffer of the last ~500 serialized balls in Redis / in-process memory** so reconnect replays are served from RAM in microseconds without touching Postgres; fall back to DB only for deep historical gaps, and add client reconnect jitter.
3. **Third bottleneck — Per-Instance In-Memory Rate Limiter**:
   - `SlidingWindowRateLimiter` in `src/server/ratelimit.ts` is per-process, so across 20 instances a user could send `20 × 5` chat messages per 10s.
   - **Fix**: Move chat rate limiting to an atomic Redis Lua script (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD`) keyed by `chat_rl:{matchId}:{userId}`.
4. **Fourth bottleneck — LLM Rate Limits & Cost for Commentary / Q&A**:
   - Generating chat moderation or Q&A calls for 100k fans would exhaust API quotas instantly.
   - **Fix**: Ball commentary is generated **once per ball** (shared by all 100k fans — tiny cost). For *Ask the Match*, cache common Q&A intents per `(matchId, seq)` in Redis so "who is the top scorer?" hits cache for 99% of fans.
5. **Fifth bottleneck — Live Chat Broadcast Amplification (N²)**:
   - 100k fans chatting at even 0.1% rate = 100 msgs/s × 100k recipients = **10 million WS frames/second**.
   - **Fix**: Shard chat into match rooms/sub-channels (e.g., 500–2,000 fans per room) or batch/sample chat messages into 500ms digest frames for mega-matches.
6. **Sixth bottleneck — Re-Computing Scorecards on Every Replay Ball**:
   - In `ws.ts`, replaying 20 missed balls calls `computeMatchScorecard()` 20 times in a loop.
   - **Fix**: Store the computed scorecard snapshot (or compact delta) directly on the ball row / Redis hash so replay is O(missed balls) zero-recompute reads.
7. **Leader Election for the Simulator / Match Ingestion**:
   - Only one writer should ingest/simulate deliveries per match (using a Redis lease or Postgres advisory lock) while all fan-out nodes stay read-only subscribers.
