import webpush from 'web-push';
import { AppConfig } from './config.js';
import { DatabaseRepository } from './db/index.js';

/**
 * Bonus: Web Push notification service for wickets.
 * Uses VAPID keys from env when provided; otherwise generates ephemeral keys so it works out of the box.
 */
export class PushService {
  private readonly publicKey: string;
  private readonly repo: DatabaseRepository;

  constructor(config: AppConfig, repo: DatabaseRepository) {
    this.repo = repo;
    if (config.vapidPublicKey && config.vapidPrivateKey) {
      this.publicKey = config.vapidPublicKey;
      webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    } else {
      const keys = webpush.generateVAPIDKeys();
      this.publicKey = keys.publicKey;
      webpush.setVapidDetails(config.vapidSubject, keys.publicKey, keys.privateKey);
    }
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  async notifyWicket(matchId: string, payload: { title: string; body: string; url: string }): Promise<void> {
    const subs = await this.repo.getPushSubscriptions(matchId);
    if (subs.length === 0) return;

    const json = JSON.stringify({ ...payload, tag: `wicket-${matchId}-${Date.now()}` });
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            json,
            { TTL: 60 }
          );
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await this.repo.deletePushSubscription(sub.endpoint);
          }
        }
      })
    );
  }
}
