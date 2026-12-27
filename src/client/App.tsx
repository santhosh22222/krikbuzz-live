import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  ClipboardList,
  LogOut,
  MessageSquare,
  Sparkles,
  Target,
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
import { CreaseStrip } from './components/CreaseStrip';
import { InningsSummaryBanner } from './components/InningsSummaryBanner';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { MatchTicker } from './components/MatchTicker';
import { OverStatsTab } from './components/OverStatsTab';
import { PredictionsPanel } from './components/PredictionsPanel';
import { Scoreboard } from './components/Scoreboard';
import { ScorecardTab } from './components/ScorecardTab';

type CrexTab = 'live' | 'scorecard' | 'stats' | 'predict' | 'chat' | 'ask';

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
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<CrexTab>('live');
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

  const handleWsEvent = useCallback(
    (evt: ServerWsMessage) => {
      if (evt.type === 'ball') {
        setBalls((prev) => {
          if (prev.some((b) => b.seq === evt.seq)) return prev;
          return [...prev, evt.ball].sort((a, b) => a.seq - b.seq);
        });
        setScorecard(evt.scorecard);
        // Keep ticker card live in sync
        setMatches((prev) =>
          prev.map((m) => (m.id === evt.matchId ? { ...m, scorecard: evt.scorecard, lastSeq: evt.seq } : m))
        );
        saveOfflineScorecard(evt.matchId, evt.scorecard);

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
        setMatches((prev) =>
          prev.map((m) => (m.id === evt.matchId ? { ...m, scorecard: evt.scorecard, lastSeq: 0 } : m))
        );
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
    setLogoutConfirmOpen(false);
    showToast('Signed out.');
  };

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const scorecardWithSummaries: MatchScorecard | null = scorecard
    ? { ...scorecard, summaries }
    : null;

  const crexTabs: Array<{ id: CrexTab; label: string; icon: typeof Activity }> = [
    { id: 'live', label: 'Live', icon: Activity },
    { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
    { id: 'stats', label: 'Over Stats', icon: BarChart3 },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', icon: Sparkles },
  ];

  return (
    <div className="min-h-screen bg-[#0b0f14] text-slate-100 pb-20 lg:pb-10">
      {/* CREX-style Navy Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#232f42] bg-[#101622]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2f80ed] to-[#0ea5e9] shadow-lg shadow-sky-900/40">
              <img src="/icon.svg" alt="" className="h-6 w-6 rounded" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-black tracking-tight text-white">
                KRIKBUZZ<span className="text-sky-400">LIVE</span>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-400">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-live-dot" />
                Live Exchange
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-full border border-[#2a384e] bg-[#182130] px-2.5 py-1 text-xs">
                  <User className="h-3.5 w-3.5 text-sky-400" />
                  <span className="max-w-[100px] truncate font-semibold text-white">{user.name}</span>
                  {user.role === 'admin' && (
                    <span className="rounded bg-amber-400/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setLogoutConfirmOpen(true)}
                  aria-label="Sign out"
                  title="Sign out"
                  className="rounded-lg border border-[#2a384e] bg-[#182130] p-1.5 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 cursor-pointer transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="rounded-xl bg-[#2f80ed] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-sky-500 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 sm:px-4 pt-3.5 space-y-3.5">
        {/* Top CREX Horizontal Match Ticker */}
        {matches.length > 0 && (
          <MatchTicker
            matches={matches}
            activeMatchId={matchId}
            onSelect={(id) => setMatchId(id)}
          />
        )}

        {/* Offline cached banner */}
        {(offlineBanner || wsStatus === 'offline') && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              {offlineBanner || 'You are offline. Viewing cached scorecard — live feed will catch up automatically once back online.'}
            </span>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-16 left-1/2 z-40 -translate-x-1/2 rounded-full border border-sky-400/40 bg-[#12263d] px-4 py-2 text-xs font-semibold text-sky-200 shadow-2xl"
          >
            {toast}
          </div>
        )}

        {error && !scorecardWithSummaries ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-8 text-center">
            <p className="text-sm font-semibold text-rose-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadMatchData(matchId)}
              className="mt-4 rounded-xl bg-[#2f80ed] px-4 py-2 text-xs font-bold text-white hover:bg-sky-500 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        ) : loading && !scorecardWithSummaries ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading match centre">
            <div className="h-56 rounded-2xl border border-[#232f42] bg-[#141b26] animate-pulse" />
            <div className="h-64 rounded-2xl border border-[#232f42] bg-[#141b26] animate-pulse" />
          </div>
        ) : (
          match &&
          scorecardWithSummaries && (
            <>
              {/* CREX Hero Broadcast Scoreboard */}
              <Scoreboard
                match={match}
                scorecard={scorecardWithSummaries}
                lastBall={lastBall}
                connectionStatus={wsStatus}
                replayedCount={replayedCount}
                flashEvent={flashEvent}
                notificationsEnabled={notificationsEnabled}
                onToggleNotifications={() => void handleToggleNotifications()}
              />

              {/* Admin simulator bar (visible only to admin role) */}
              {user?.role === 'admin' && <AdminDrawer matchId={match.id} />}

              {/* CREX Horizontal Tab Bar */}
              <nav
                aria-label="Match centre tabs"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[#232f42] bg-[#101622] p-1"
              >
                {crexTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'bg-[#2f80ed] text-white shadow-md shadow-sky-900/40'
                          : 'text-slate-400 hover:bg-[#1a2433] hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Tab Content */}
              {activeTab === 'live' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Left: Crease Strip + Innings Summary + Grouped Ball-by-Ball */}
                  <div className="lg:col-span-8 space-y-3.5">
                    <CreaseStrip scorecard={scorecardWithSummaries} />
                    <InningsSummaryBanner summaries={summaries} />
                    <div className="flex items-center justify-between px-0.5">
                      <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
                        <Activity className="h-4 w-4 text-sky-400" />
                        Ball-by-Ball Commentary
                      </h2>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {balls.length} deliveries {instanceId ? `· ${instanceId}` : ''}
                      </span>
                    </div>
                    <BallFeed balls={balls} scorecard={scorecardWithSummaries} loading={loading} />
                  </div>

                  {/* Right rail: Quick Predict + Leaderboard + Ask AI (always live beside feed on desktop) */}
                  <div className="lg:col-span-4 space-y-4">
                    <PredictionsPanel
                      match={match}
                      scorecard={scorecardWithSummaries}
                      user={user}
                      predictions={predictions}
                      onRequireAuth={() => setAuthModalOpen(true)}
                      onPredictionCreated={(p) => setPredictions((prev) => [p, ...prev])}
                    />
                    <LeaderboardPanel leaderboard={leaderboard} currentUser={user} />
                    <AskMatchPanel matchId={match.id} />
                  </div>
                </div>
              )}

              {activeTab === 'scorecard' && <ScorecardTab scorecard={scorecardWithSummaries} />}

              {activeTab === 'stats' && <OverStatsTab scorecard={scorecardWithSummaries} />}

              {activeTab === 'predict' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div className="lg:col-span-7">
                    <PredictionsPanel
                      match={match}
                      scorecard={scorecardWithSummaries}
                      user={user}
                      predictions={predictions}
                      onRequireAuth={() => setAuthModalOpen(true)}
                      onPredictionCreated={(p) => setPredictions((prev) => [p, ...prev])}
                    />
                  </div>
                  <div className="lg:col-span-5">
                    <LeaderboardPanel leaderboard={leaderboard} currentUser={user} />
                  </div>
                </div>
              )}

              {activeTab === 'chat' && (
                <div className="max-w-3xl mx-auto">
                  <ChatPanel
                    matchId={match.id}
                    messages={chatMessages}
                    user={user}
                    onRequireAuth={() => setAuthModalOpen(true)}
                  />
                </div>
              )}

              {activeTab === 'ask' && (
                <div className="max-w-3xl mx-auto">
                  <AskMatchPanel matchId={match.id} />
                </div>
              )}
            </>
          )
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#232f42] bg-[#101622]/95 backdrop-blur-lg lg:hidden pb-safe"
      >
        <div className="grid grid-cols-5">
          {crexTabs
            .filter((t) => t.id !== 'stats')
            .map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-bold transition cursor-pointer ${
                    active ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {active && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-sky-400" />}
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      {/* Sign out confirmation dialog */}
      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-confirm-title"
        >
          <div className="w-full max-w-xs rounded-2xl border border-[#232f42] bg-[#141b26] p-5 shadow-2xl text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/15 text-rose-400">
              <LogOut className="h-5 w-5" />
            </div>
            <h2 id="logout-confirm-title" className="text-base font-bold text-white">
              Sign out?
            </h2>
            <p className="mt-1.5 text-xs text-slate-400">
              Are you sure you want to sign out{user ? ` of ${user.name}` : ''}?
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="rounded-xl border border-[#2a384e] bg-[#182130] py-2 text-xs font-bold text-slate-200 hover:bg-[#1f2b3e] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-xl bg-rose-600 py-2 text-xs font-bold text-white hover:bg-rose-500 transition cursor-pointer"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
