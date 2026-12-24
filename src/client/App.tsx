import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  LogOut,
  MessageSquare,
  Sparkles,
  Target,
  Trophy,
  User,
  WifiOff,
} from 'lucide-react';
import {
  BallRecord,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
  PredictionRecord,
  ServerWsMessage,
  UserPublic,
} from '../shared/types';
import {
  api,
  clearAuth,
  getStoredUser,
  loadOfflineScorecard,
  MatchListItem,
  persistAuth,
  saveOfflineScorecard,
} from './lib/api';
import { enableWicketNotifications, isNotificationSupported, showLocalWicketAlert } from './lib/notifications';
import { useMatchSocket } from './lib/useMatchSocket';
import { AdminDrawer } from './components/AdminDrawer';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { ChatPanel } from './components/ChatPanel';
import { InningsSummaryBanner } from './components/InningsSummaryBanner';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { PredictionsPanel } from './components/PredictionsPanel';
import { Scoreboard } from './components/Scoreboard';

type MobileTab = 'feed' | 'predict' | 'chat' | 'ask';

export function App() {
  const [matches, setMatches] = useState<MatchListItem[]>([]);
  const [matchId, setMatchId] = useState<string>('demo');
  const [match, setMatch] = useState<MatchRecord | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryRecord[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineBanner, setOfflineBanner] = useState<string | null>(null);

  const [user, setUser] = useState<UserPublic | null>(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<MobileTab>('feed');
  const [flashEvent, setFlashEvent] = useState<'wicket' | 'six' | 'four' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(
    () => isNotificationSupported() && Notification.permission === 'granted'
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  const triggerFlash = useCallback((kind: 'wicket' | 'six' | 'four') => {
    setFlashEvent(kind);
    window.setTimeout(() => setFlashEvent(null), 1800);
  }, []);

  // Validate stored auth token on boot
  useEffect(() => {
    if (!user) return;
    api
      .me()
      .then(({ user: fresh }) => setUser(fresh))
      .catch(() => {
        clearAuth();
        setUser(null);
      });
  }, []);

  // Load match list & hydrate active match state
  const loadMatchData = useCallback(async (targetId: string) => {
    setLoading(true);
    setError(null);
    setOfflineBanner(null);
    try {
      const [listRes, matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
        api.listMatches(),
        api.getMatch(targetId),
        api.getBalls(targetId, 0),
        api.getLeaderboard(targetId),
        api.getChat(targetId),
      ]);
      setMatches(listRes.matches);
      setMatch(matchRes.match);
      setScorecard(matchRes.scorecard);
      setSummaries(matchRes.scorecard.summaries);
      setBalls(ballsRes.balls);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);
      saveOfflineScorecard(targetId, matchRes.scorecard);

      if (getStoredUser()) {
        try {
          const predRes = await api.getMyPredictions(targetId);
          setPredictions(predRes.predictions);
        } catch {
          setPredictions([]);
        }
      } else {
        setPredictions([]);
      }
    } catch {
      const cached = loadOfflineScorecard(targetId);
      if (cached) {
        setScorecard(cached.scorecard);
        setOfflineBanner(`Offline mode — showing cached scorecard from ${new Date(cached.savedAt).toLocaleTimeString()}`);
      } else {
        setError('Unable to reach Krikbuzz Live server. Please check your connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatchData(matchId);
  }, [matchId, loadMatchData]);

  // Refresh user predictions when auth state changes
  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId)
      .then((r) => setPredictions(r.predictions))
      .catch(() => {});
  }, [user, matchId]);

  // Handle real-time WebSocket messages
  const handleWsEvent = useCallback(
    (evt: ServerWsMessage) => {
      if (evt.type === 'ball') {
        setBalls((prev) => {
          if (prev.some((b) => b.seq === evt.seq)) return prev;
          return [...prev, evt.ball].sort((a, b) => a.seq - b.seq);
        });
        setScorecard(evt.scorecard);
        saveOfflineScorecard(evt.matchId, evt.scorecard);

        // Only flash/notify for live deliveries (skip bulk replay burst)
        if (!evt.replayed) {
          if (evt.ball.isWicket) {
            triggerFlash('wicket');
            const inn = evt.scorecard.innings[evt.ball.innings - 1];
            showLocalWicketAlert(
              `WICKET! ${evt.ball.battingTeam} ${inn.runs}/${inn.wickets}`,
              `${evt.ball.dismissedPlayer || evt.ball.batter} out off ${evt.ball.bowler}`
            );
          } else if (evt.ball.runsOffBat === 6) {
            triggerFlash('six');
          } else if (evt.ball.runsOffBat === 4) {
            triggerFlash('four');
          }
        }
      } else if (evt.type === 'commentary') {
        setBalls((prev) =>
          prev.map((b) => (b.seq === evt.seq ? { ...b, commentary: evt.commentary } : b))
        );
      } else if (evt.type === 'chat') {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === evt.message.id)) return prev;
          return [...prev.slice(-99), evt.message];
        });
      } else if (evt.type === 'leaderboard') {
        setLeaderboard(evt.leaderboard);
        if (evt.settledOver) {
          showToast(
            `Over ${evt.settledOver.over} scored: ${evt.settledOver.actualRuns} runs (${evt.settledOver.actualBucket}) — leaderboard updated!`
          );
          if (getStoredUser()) {
            api
              .getMyPredictions(matchId)
              .then((r) => setPredictions(r.predictions))
              .catch(() => {});
          }
        }
      } else if (evt.type === 'summary') {
        setSummaries((prev) => {
          const filtered = prev.filter((s) => s.innings !== evt.summary.innings);
          return [...filtered, evt.summary].sort((a, b) => a.innings - b.innings);
        });
        showToast(`Innings ${evt.summary.innings} AI summary ready!`);
      } else if (evt.type === 'match_reset') {
        setBalls([]);
        setSummaries([]);
        setPredictions([]);
        setLeaderboard([]);
        setScorecard(evt.scorecard);
        saveOfflineScorecard(evt.matchId, evt.scorecard);
        showToast('New match loop started!');
      }
    },
    [matchId, showToast, triggerFlash]
  );

  const { status: wsStatus, replayedCount, instanceId } = useMatchSocket({
    matchId,
    initialSeq: scorecard?.seq ?? 0,
    enabled: !loading && Boolean(match),
    onEvent: handleWsEvent,
  });

  const handleToggleNotifications = async () => {
    const res = await enableWicketNotifications(matchId);
    if (res === 'granted') {
      setNotificationsEnabled(true);
      showToast('Wicket push notifications enabled!');
    } else if (res === 'denied') {
      showToast('Notification permission denied in browser settings.');
    } else {
      showToast('Notifications are not supported on this device.');
    }
  };

  const handleAuthenticated = (token: string, loggedUser: UserPublic) => {
    persistAuth(token, loggedUser);
    setUser(loggedUser);
    showToast(`Welcome, ${loggedUser.name}!`);
  };

  const handleLogout = () => {
    clearAuth();
    setUser(null);
    showToast('Signed out.');
  };

  const navTabs: Array<{ id: MobileTab; label: string; icon: typeof Activity }> = [
    { id: 'feed', label: 'Ball Feed', icon: Activity },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', icon: Sparkles },
  ];

  return (
    <div className="min-h-screen bg-[#060f16] text-slate-100 pb-20 lg:pb-8">
      {/* Sticky header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060f16]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
            <div>
              <span className="text-base font-black tracking-tight text-white">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </span>
              <span className="hidden sm:inline-block ml-2 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                Real-Time Match Centre
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Match selector */}
            {matches.length > 1 && (
              <label className="sr-only" htmlFor="match-select">
                Select match
              </label>
            )}
            {matches.length > 1 && (
              <select
                id="match-select"
                value={matchId}
                onChange={(e) => setMatchId(e.target.value)}
                className="hidden sm:block rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none cursor-pointer"
              >
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.teamA.code} vs {m.teamB.code} {m.id === 'demo' ? '(LIVE)' : ''}
                  </option>
                ))}
              </select>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs">
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="max-w-[100px] truncate font-medium">{user.name}</span>
                  {user.role === 'admin' && (
                    <span className="rounded bg-amber-400/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main container */}
      <main className="mx-auto max-w-6xl px-3 sm:px-4 pt-4 space-y-4">
        {/* Offline cached banner */}
        {(offlineBanner || wsStatus === 'offline') && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              {offlineBanner || 'You are offline. Viewing cached scorecard — live feed will catch up automatically once back online.'}
            </span>
          </div>
        )}

        {/* Toast notification */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-16 left-1/2 z-40 -translate-x-1/2 rounded-full border border-emerald-400/40 bg-[#0b232e] px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl"
          >
            {toast}
          </div>
        )}

        {error && !scorecard ? (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-8 text-center">
            <p className="text-sm font-semibold text-rose-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadMatchData(matchId)}
              className="mt-4 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        ) : loading && !scorecard ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading match centre">
            <div className="h-52 rounded-2xl border border-white/10 bg-white/[0.03] animate-pulse" />
            <div className="h-64 rounded-2xl border border-white/10 bg-white/[0.03] animate-pulse" />
          </div>
        ) : (
          match &&
          scorecard && (
            <>
              <Scoreboard
                match={match}
                scorecard={scorecard}
                connectionStatus={wsStatus}
                replayedCount={replayedCount}
                flashEvent={flashEvent}
                notificationsEnabled={notificationsEnabled}
                onToggleNotifications={() => void handleToggleNotifications()}
              />

              {/* Admin simulator bar (visible only to admin role) */}
              {user?.role === 'admin' && <AdminDrawer matchId={match.id} />}

              {/* G2: Innings summary banner */}
              <InningsSummaryBanner summaries={summaries} />

              {/* Desktop 2-column grid / Mobile tabbed layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left column: Ball feed (desktop always visible, mobile tab) */}
                <div className={`lg:col-span-7 space-y-3 ${activeTab === 'feed' ? 'block' : 'hidden lg:block'}`}>
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Activity className="h-4 w-4 text-emerald-400" />
                      Ball-by-Ball Commentary
                    </h2>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {balls.length} balls {instanceId ? `· node ${instanceId}` : ''}
                    </span>
                  </div>
                  <BallFeed balls={balls} loading={loading} />
                </div>

                {/* Right column: Predict, Leaderboard, Chat, Ask AI */}
                <div className="lg:col-span-5 space-y-4">
                  <div className={`space-y-4 ${activeTab === 'predict' ? 'block' : 'hidden lg:block'}`}>
                    <PredictionsPanel
                      match={match}
                      scorecard={scorecard}
                      user={user}
                      predictions={predictions}
                      onRequireAuth={() => setAuthModalOpen(true)}
                      onPredictionCreated={(p) => setPredictions((prev) => [p, ...prev])}
                    />
                    <LeaderboardPanel leaderboard={leaderboard} currentUser={user} />
                  </div>

                  <div className={activeTab === 'ask' ? 'block' : 'hidden lg:block'}>
                    <AskMatchPanel matchId={match.id} />
                  </div>

                  <div className={activeTab === 'chat' ? 'block' : 'hidden lg:block'}>
                    <ChatPanel
                      matchId={match.id}
                      messages={chatMessages}
                      user={user}
                      onRequireAuth={() => setAuthModalOpen(true)}
                    />
                  </div>
                </div>
              </div>
            </>
          )
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Match centre sections"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#07131a]/95 backdrop-blur-lg lg:hidden pb-safe"
      >
        <div className="grid grid-cols-4">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition cursor-pointer ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-emerald-400" />}
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Hidden quick icon preload */}
      <Trophy className="hidden" aria-hidden="true" />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
