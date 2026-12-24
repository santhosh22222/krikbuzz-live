import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { computeMatchScorecard } from '../shared/cricket.js';
import { ServerWsMessage } from '../shared/types.js';
import { DatabaseRepository } from './db/index.js';
import { PubSubBus } from './pubsub.js';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  lastSentSeq: number;
  replaying: boolean;
  buffer: ServerWsMessage[];
  alive: boolean;
}

/**
 * Real-time WebSocket Hub at /ws?matchId=<id>&since=<seq>.
 *
 * Guarantees gapless, strictly-ordered replay on reconnect:
 * 1. Client connects with ?matchId=<id>&since=<lastSeq>.
 * 2. Hub marks client `replaying = true` BEFORE querying DB.
 * 3. Any live pub/sub events arriving during the async DB query are queued in `client.buffer`.
 * 4. Hub emits all DB balls with `seq > since` in ascending order (`type: "ball"`).
 * 5. Hub drains `client.buffer`, deduplicating any ball whose `seq <= lastSentSeq`.
 * 6. Hub flips `replaying = false` and emits `replay_complete`.
 */
export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientState>>();
  private readonly repo: DatabaseRepository;
  private readonly pubsub: PubSubBus;
  private readonly instanceId: string;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(server: HttpServer, repo: DatabaseRepository, pubsub: PubSubBus, instanceId: string) {
    this.repo = repo;
    this.pubsub = pubsub;
    this.instanceId = instanceId;

    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      perMessageDeflate: false, // Minimize latency for sub-second fan-out under burst load
    });

    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url || '/ws');
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.alive) {
            client.ws.terminate();
            clients.delete(client);
            continue;
          }
          client.alive = false;
          try {
            client.ws.ping();
          } catch {
            // ignore
          }
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref?.();
  }

  async init(): Promise<void> {
    await this.pubsub.subscribe((matchId, event) => {
      this.broadcastLocal(matchId, event);
    });
  }

  private getRoom(matchId: string): Set<ClientState> {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    return room;
  }

  getConnectionCount(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0;
    let total = 0;
    for (const room of this.rooms.values()) total += room.size;
    return total;
  }

  private sendJson(ws: WebSocket, msg: ServerWsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private deliverLiveEvent(client: ClientState, event: ServerWsMessage): void {
    if (event.type === 'ball') {
      if (event.seq <= client.lastSentSeq) return; // Deduplicate replay/live overlap
      client.lastSentSeq = event.seq;
    } else if (event.type === 'match_reset') {
      client.lastSentSeq = event.lastSeq;
    }
    this.sendJson(client.ws, event);
  }

  private broadcastLocal(matchId: string, event: ServerWsMessage): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Pre-serialize once for non-replaying clients to stay blazingly fast at high fan-out
    const serialized = JSON.stringify(event);

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.replaying) {
        client.buffer.push(event);
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
        client.ws.send(serialized);
      } else if (event.type === 'match_reset') {
        client.lastSentSeq = event.lastSeq;
        client.ws.send(serialized);
      } else {
        client.ws.send(serialized);
      }
    }
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    const url = new URL(rawUrl, 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const hasSince = rawSince !== null && rawSince !== '';
    const parsedSince = hasSince ? Math.max(0, Number.parseInt(rawSince, 10) || 0) : null;

    const match = await this.repo.getMatch(matchId);
    if (!match) {
      this.sendJson(ws, { type: 'error', message: `Match "${matchId}" not found.` });
      ws.close(1008, 'Match not found');
      return;
    }

    const client: ClientState = {
      ws,
      matchId,
      lastSentSeq: parsedSince ?? 0,
      replaying: true,
      buffer: [],
      alive: true,
    };

    const room = this.getRoom(matchId);
    room.add(client);

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as { type?: string };
        if (msg?.type === 'ping') {
          this.sendJson(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    const cleanup = () => {
      room.delete(client);
      if (room.size === 0) this.rooms.delete(matchId);
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);

    try {
      const [allBalls, summaries] = await Promise.all([
        this.repo.getBalls(matchId, 0),
        this.repo.getInningsSummaries(matchId),
      ]);

      const latestSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;
      let replayedCount = 0;

      // If client explicitly sent since=<seq>, replay every ball strictly after seq in order
      if (parsedSince !== null) {
        const missedBalls = allBalls.filter((b) => b.seq > parsedSince);
        // Build progressive running scorecard so each replayed ball carries an accurate snapshot
        const progressive: typeof allBalls = allBalls.filter((b) => b.seq <= parsedSince);

        this.sendJson(ws, {
          type: 'connected',
          matchId,
          lastSeq: parsedSince,
          replayedCount: missedBalls.length,
          instanceId: this.instanceId,
        });

        for (const ball of missedBalls) {
          progressive.push(ball);
          const scorecard = computeMatchScorecard(match, progressive, summaries);
          client.lastSentSeq = ball.seq;
          replayedCount += 1;
          this.sendJson(ws, {
            type: 'ball',
            matchId,
            seq: ball.seq,
            ball,
            scorecard,
            replayed: true,
          });
        }

        if (missedBalls.length === 0) {
          client.lastSentSeq = latestSeq;
        }
      } else {
        // Fresh live listener without since: jump to current seq
        client.lastSentSeq = latestSeq;
        this.sendJson(ws, {
          type: 'connected',
          matchId,
          lastSeq: latestSeq,
          replayedCount: 0,
          instanceId: this.instanceId,
        });
      }

      // Flush any live events buffered during the async DB catch-up query, deduplicated by seq
      const pending = client.buffer.splice(0, client.buffer.length);
      pending.sort((a, b) => {
        if (a.type === 'ball' && b.type === 'ball') return a.seq - b.seq;
        return 0;
      });
      for (const evt of pending) {
        this.deliverLiveEvent(client, evt);
      }

      client.replaying = false;

      this.sendJson(ws, {
        type: 'replay_complete',
        matchId,
        lastSeq: client.lastSentSeq,
        replayedCount,
      });
    } catch (err) {
      client.replaying = false;
      console.error('[ws] replay error:', err);
      this.sendJson(ws, { type: 'error', message: 'Failed to sync match state.' });
    }
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    await new Promise<void>((resolve) => {
      for (const room of this.rooms.values()) {
        for (const client of room) {
          client.ws.close(1001, 'Server shutting down');
        }
      }
      this.wss.close(() => resolve());
    });
  }
}
