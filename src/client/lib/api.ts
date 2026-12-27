import {
  AskResponse,
  BallRecord,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  SimulateRequest,
  UserPublic,
} from '../../shared/types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const SCORECARD_STORAGE_PREFIX = 'krikbuzz_offline_scorecard_';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): UserPublic | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as UserPublic) : null;
  } catch {
    return null;
  }
}

export function persistAuth(token: string, user: UserPublic): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

export function saveOfflineScorecard(matchId: string, scorecard: MatchScorecard): void {
  try {
    localStorage.setItem(
      `${SCORECARD_STORAGE_PREFIX}${matchId}`,
      JSON.stringify({ scorecard, savedAt: new Date().toISOString() })
    );
  } catch {
    // ignore
  }
}

export function loadOfflineScorecard(matchId: string): { scorecard: MatchScorecard; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(`${SCORECARD_STORAGE_PREFIX}${matchId}`);
    return raw ? (JSON.parse(raw) as { scorecard: MatchScorecard; savedAt: string }) : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { error: text || res.statusText };
  }

  if (!res.ok) {
    const message = typeof json.error === 'string' ? json.error : `Request failed (${res.status})`;
    throw new ApiError(res.status, message, json);
  }

  return json as T;
}

export interface MatchListItem extends MatchRecord {
  scorecard: MatchScorecard;
}

export const api = {
  health: () => request<{ status: string; db: string; pubsub: string; ai: string; wsConnections: number }>('/api/health'),

  signup: (payload: { email: string; password: string; name: string }) =>
    request<{ token: string; user: UserPublic }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: UserPublic }>('/api/auth/me'),

  authConfig: () => request<{ googleClientId: string | null }>('/api/auth/config'),

  googleLogin: (credential: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),

  listMatches: () => request<{ matches: MatchListItem[] }>('/api/matches'),

  getMatch: (matchId: string) =>
    request<{ match: MatchRecord; scorecard: MatchScorecard }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBalls: (matchId: string, since = 0) =>
    request<{ balls: BallRecord[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),

  getSummaries: (matchId: string) =>
    request<{ summaries: InningsSummaryRecord[] }>(`/api/matches/${encodeURIComponent(matchId)}/summaries`),

  simulate: (matchId: string, payload: SimulateRequest = {}) =>
    request<{ ball: BallRecord | null; scorecard: MatchScorecard | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  createPrediction: (matchId: string, payload: { innings: 1 | 2; over: number; bucket: PredictionBucket }) =>
    request<{ prediction: PredictionRecord }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyPredictions: (matchId: string) =>
    request<{ predictions: PredictionRecord[] }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage; remaining: number }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  askMatch: (matchId: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  getVapidKey: () => request<{ publicKey: string }>('/api/push/public-key'),

  savePushSubscription: (matchId: string, subscription: PushSubscriptionJSON) =>
    request<{ subscribed: boolean }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ matchId, subscription }),
    }),
};
