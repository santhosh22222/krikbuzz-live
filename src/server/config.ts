import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  instanceId: string;
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
  databaseUrl: string;
  sqlitePath: string;
  redisUrl: string;
  simulatorEnabled: boolean;
  simulatorIntervalMs: number;
  geminiApiKey: string;
  geminiModel: string;
  groqApiKey: string;
  groqModel: string;
  openRouterApiKey: string;
  openRouterModel: string;
  googleClientId: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
}

const fallbackSecret = crypto.createHash('sha256').update('krikbuzz-live-default-secret-seed').digest('hex');

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT || 3000),
    nodeEnv: process.env.NODE_ENV || 'development',
    instanceId: process.env.INSTANCE_ID || `kb-${crypto.randomBytes(3).toString('hex')}`,
    jwtSecret: process.env.JWT_SECRET || fallbackSecret,
    adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || 'AdminPass123!',
    databaseUrl: (process.env.DATABASE_URL || '').trim(),
    sqlitePath: process.env.SQLITE_PATH || path.resolve(process.cwd(), 'data', 'krikbuzz.db'),
    redisUrl: (process.env.REDIS_URL || '').trim(),
    simulatorEnabled: (process.env.SIMULATOR_ENABLED ?? 'true').toLowerCase() !== 'false',
    simulatorIntervalMs: Math.max(500, Number(process.env.SIMULATOR_INTERVAL_MS || 2500)),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.0-flash').trim(),
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqModel: (process.env.GROQ_MODEL || 'llama-3.1-8b-instant').trim(),
    openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
    openRouterModel: (process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free').trim(),
    googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
    vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
    vapidSubject: (process.env.VAPID_SUBJECT || 'mailto:ops@krikbuzz.live').trim(),
  };
}
