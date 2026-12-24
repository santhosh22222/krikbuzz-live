import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { ServerWsMessage } from '../shared/types.js';

export type PubSubPayload = {
  origin: string;
  matchId: string;
  event: ServerWsMessage;
};

export interface PubSubBus {
  readonly mode: 'redis' | 'memory';
  publish(matchId: string, event: ServerWsMessage): Promise<void>;
  subscribe(handler: (matchId: string, event: ServerWsMessage, origin: string) => void): Promise<void>;
  close(): Promise<void>;
}

const CHANNEL = 'krikbuzz:match:events';

/** Single-instance in-memory event bus (default when REDIS_URL is unset) */
export class InMemoryPubSubBus implements PubSubBus {
  readonly mode = 'memory' as const;
  private readonly emitter = new EventEmitter();
  private readonly instanceId: string;

  constructor(instanceId: string) {
    this.instanceId = instanceId;
    this.emitter.setMaxListeners(50);
  }

  async publish(matchId: string, event: ServerWsMessage): Promise<void> {
    this.emitter.emit('event', { origin: this.instanceId, matchId, event } satisfies PubSubPayload);
  }

  async subscribe(handler: (matchId: string, event: ServerWsMessage, origin: string) => void): Promise<void> {
    this.emitter.on('event', (payload: PubSubPayload) => {
      handler(payload.matchId, payload.event, payload.origin);
    });
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

/**
 * Multi-instance Redis Pub/Sub bus (G1).
 * Enables 2+ horizontally scaled WebSocket hub nodes to fan out every ball,
 * commentary line, chat message, and leaderboard update to every connected fan.
 */
export class RedisPubSubBus implements PubSubBus {
  readonly mode = 'redis' as const;
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly instanceId: string;

  constructor(redisUrl: string, instanceId: string) {
    this.instanceId = instanceId;
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.pub.on('error', (err) => console.error('[redis-pub] error:', err.message));
    this.sub.on('error', (err) => console.error('[redis-sub] error:', err.message));
  }

  async publish(matchId: string, event: ServerWsMessage): Promise<void> {
    const payload: PubSubPayload = { origin: this.instanceId, matchId, event };
    await this.pub.publish(CHANNEL, JSON.stringify(payload));
  }

  async subscribe(handler: (matchId: string, event: ServerWsMessage, origin: string) => void): Promise<void> {
    await this.sub.subscribe(CHANNEL);
    this.sub.on('message', (_channel, raw) => {
      try {
        const parsed = JSON.parse(raw) as PubSubPayload;
        if (parsed && parsed.matchId && parsed.event) {
          handler(parsed.matchId, parsed.event, parsed.origin);
        }
      } catch (err) {
        console.error('[redis-sub] invalid message payload:', err);
      }
    });
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export function createPubSubBus(redisUrl: string, instanceId: string): PubSubBus {
  if (redisUrl) {
    return new RedisPubSubBus(redisUrl, instanceId);
  }
  return new InMemoryPubSubBus(instanceId);
}
