import { Bell, BellOff, MapPin, Radio, Wifi, WifiOff } from 'lucide-react';
import { formatBallBadge } from '../../shared/cricket';
import { BallRecord, MatchRecord, MatchScorecard } from '../../shared/types';
import { ConnectionStatus } from '../lib/useMatchSocket';

interface ScoreboardProps {
  match: MatchRecord;
  scorecard: MatchScorecard;
  lastBall: BallRecord | null;
  connectionStatus: ConnectionStatus;
  replayedCount: number;
  flashEvent: 'wicket' | 'six' | 'four' | null;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
}

function getBallPillClass(label: string): string {
  if (label === 'W') return 'bg-rose-600 text-white border-rose-400/70';
  if (label === '6') return 'bg-amber-500 text-slate-950 border-amber-300 font-black';
  if (label === '4') return 'bg-emerald-500 text-slate-950 border-emerald-300 font-black';
  if (label.toLowerCase().includes('wd') || label.toLowerCase().includes('nb')) {
    return 'bg-sky-500/25 text-sky-200 border-sky-400/50';
  }
  if (label === '0') return 'bg-[#1e293b] text-slate-400 border-[#334155]';
  return 'bg-[#243247] text-white border-[#3b4f6e]';
}

function getCenterCallout(lastBall: BallRecord | null, scorecard: MatchScorecard): {
  title: string;
  subtitle: string;
  className: string;
} {
  if (scorecard.status === 'completed') {
    return {
      title: 'RESULT',
      subtitle: scorecard.resultText || 'Match Over',
      className: 'from-emerald-500/25 to-sky-500/15 border-emerald-400/50 text-emerald-300',
    };
  }
  if (!lastBall) {
    return {
      title: 'READY',
      subtitle: 'Waiting for first ball',
      className: 'from-slate-700/30 to-slate-800/30 border-[#2e3c54] text-slate-300',
    };
  }
  if (lastBall.isWicket) {
    return {
      title: 'WICKET!',
      subtitle: `${(lastBall.dismissedPlayer || lastBall.batter).split(' ').pop()} Out`,
      className: 'from-rose-600/35 to-rose-900/25 border-rose-500/80 text-rose-300',
    };
  }
  if (lastBall.runsOffBat === 6) {
    return {
      title: 'SIX!',
      subtitle: 'Maximum!',
      className: 'from-amber-500/35 to-orange-900/20 border-amber-400/80 text-amber-300',
    };
  }
  if (lastBall.runsOffBat === 4) {
    return {
      title: 'FOUR!',
      subtitle: 'Boundary',
      className: 'from-emerald-500/30 to-emerald-900/20 border-emerald-400/80 text-emerald-300',
    };
  }
  if (lastBall.extraType === 'wide') {
    return {
      title: 'WIDE',
      subtitle: `+${lastBall.extras} extra`,
      className: 'from-sky-500/30 to-sky-900/20 border-sky-400/60 text-sky-300',
    };
  }
  if (lastBall.extraType === 'noball') {
    return {
      title: 'NO BALL',
      subtitle: `+${lastBall.totalRuns} total`,
      className: 'from-sky-500/30 to-sky-900/20 border-sky-400/60 text-sky-300',
    };
  }
  if (lastBall.totalRuns === 0) {
    return {
      title: '0',
      subtitle: 'Dot Ball',
      className: 'from-[#1c2636] to-[#131a25] border-[#30405a] text-slate-200',
    };
  }
  return {
    title: String(lastBall.totalRuns),
    subtitle: lastBall.totalRuns === 1 ? 'Single' : `${lastBall.totalRuns} Runs`,
    className: 'from-[#1c2d44] to-[#131e2e] border-sky-400/40 text-sky-200',
  };
}

/** Simple live momentum percentage derived purely from stored match numbers (not an external odds feed) */
function computeMomentumPercent(scorecard: MatchScorecard): number {
  const inn = scorecard.innings[scorecard.currentInnings - 1];
  if (scorecard.status === 'completed') {
    return scorecard.resultText?.startsWith(inn.battingTeam) ? 100 : 0;
  }
  if (scorecard.currentInnings === 2 && scorecard.requiredRunRate !== null && scorecard.requiredRuns !== null) {
    const rrDiff = inn.runRate - scorecard.requiredRunRate;
    const wicketFactor = (10 - inn.wickets) * 2.5 - 12;
    return Math.max(8, Math.min(92, Math.round(50 + rrDiff * 5 + wicketFactor)));
  }
  // 1st innings batting momentum relative to 8.5 RPO par
  const rrFactor = (inn.runRate - 8.5) * 4.5;
  const wktPenalty = inn.wickets * 4.5;
  return Math.max(15, Math.min(85, Math.round(55 + rrFactor - wktPenalty)));
}

export function Scoreboard({
  match,
  scorecard,
  lastBall,
  connectionStatus,
  replayedCount,
  flashEvent,
  notificationsEnabled,
  onToggleNotifications,
}: ScoreboardProps) {
  const activeInn = scorecard.innings[scorecard.currentInnings - 1];
  const prevInn = scorecard.currentInnings === 2 ? scorecard.innings[0] : null;
  const battingTeam = activeInn.battingTeam === match.teamA.code ? match.teamA : match.teamB;
  const bowlingTeam = activeInn.bowlingTeam === match.teamA.code ? match.teamA : match.teamB;
  const callout = getCenterCallout(lastBall, scorecard);
  const battingPct = computeMomentumPercent(scorecard);
  const bowlingPct = 100 - battingPct;

  const flashClass =
    flashEvent === 'wicket'
      ? 'border-rose-500/70 animate-flash-wicket'
      : flashEvent === 'six' || flashEvent === 'four'
        ? 'border-emerald-400/70 animate-flash-boundary'
        : 'border-[#232f42]';

  // Build horizontal over-by-over timeline for active innings
  const overTimeline = activeInn.overSummaries;

  return (
    <section
      aria-label="Live match scoreboard"
      className={`overflow-hidden rounded-2xl border bg-[#141b26] shadow-2xl transition-colors duration-300 ${flashClass}`}
    >
      {/* CREX Top Match Meta Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#101622] px-4 py-2.5 border-b border-[#232f42]">
        <div className="min-w-0 flex items-center gap-2">
          <h1 className="truncate text-xs sm:text-sm font-bold text-white tracking-tight">{match.title}</h1>
          <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-400">
            <MapPin className="h-3 w-3" /> {match.venue}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={notificationsEnabled ? 'Wicket alerts enabled' : 'Enable wicket push notifications'}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition cursor-pointer ${
              notificationsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-[#2b384e] bg-[#182130] text-slate-300 hover:border-slate-500'
            }`}
          >
            {notificationsEnabled ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
            <span className="hidden sm:inline">{notificationsEnabled ? 'Alerts On' : 'Alerts'}</span>
          </button>

          <div
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
              connectionStatus === 'live'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                  : 'border-slate-600 bg-slate-800 text-slate-300'
            }`}
          >
            {connectionStatus === 'live' ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-live-dot" />
                <span>Live</span>
              </>
            ) : connectionStatus === 'offline' ? (
              <>
                <WifiOff className="h-3 w-3" />
                <span>Offline</span>
              </>
            ) : (
              <>
                <Wifi className="h-3 w-3 animate-pulse" />
                <span>Syncing</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Replay catch-up toast bar */}
      {replayedCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-1.5 text-[11px] font-medium text-sky-200"
        >
          <Radio className="h-3.5 w-3.5 shrink-0" />
          <span>
            Replayed <strong>{replayedCount}</strong> missed ball{replayedCount === 1 ? '' : 's'} in exact order.
          </span>
        </div>
      )}

      {/* Signature CREX 3-Column Hero Broadcast Row */}
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4">
          {/* LEFT: Batting team big score */}
          <div className="md:col-span-5 flex items-center gap-3.5">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-base font-black text-white shadow-lg ring-2 ring-white/15"
              style={{ backgroundColor: battingTeam.color }}
            >
              {battingTeam.code}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <span className="truncate">{battingTeam.name}</span>
                <span className="rounded bg-[#1f2b3e] px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
                  #{scorecard.seq}
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span
                  aria-live="polite"
                  className="text-4xl sm:text-[42px] leading-none font-black tracking-tight text-white tabular-nums"
                >
                  {activeInn.runs}-{activeInn.wickets}
                </span>
                <span className="text-lg font-bold text-slate-400 tabular-nums">
                  ({activeInn.overs})
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold tabular-nums">
                <span className="rounded-md border border-[#2a384e] bg-[#1a2433] px-2 py-0.5 text-slate-200">
                  CRR: <strong className="text-sky-400">{activeInn.runRate.toFixed(2)}</strong>
                </span>
                {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' && (
                  <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-200">
                    RRR: <strong>{scorecard.requiredRunRate.toFixed(2)}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* CENTER: Iconic CREX Giant Ball Event Box */}
          <div className="md:col-span-3 flex justify-center">
            <div
              key={lastBall ? `ball-${lastBall.seq}` : 'ready'}
              aria-live="assertive"
              className={`animate-pop-badge flex h-24 w-full max-w-[200px] flex-col items-center justify-center rounded-2xl border bg-gradient-to-b px-3 text-center shadow-inner ${callout.className}`}
            >
              <span className="text-3xl sm:text-[34px] font-black leading-none tracking-tight">
                {callout.title}
              </span>
              <span className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-90 truncate max-w-full">
                {callout.subtitle}
              </span>
              {lastBall && (
                <span className="mt-0.5 text-[10px] font-mono opacity-65 tabular-nums">
                  Ov {lastBall.over - 1}.{lastBall.ballInOver}
                </span>
              )}
            </div>
          </div>

          {/* RIGHT: Bowling / Target / Equation */}
          <div className="md:col-span-4 flex flex-col md:items-end justify-center gap-2 text-left md:text-right">
            <div className="flex items-center md:flex-row-reverse gap-2.5">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white ring-1 ring-white/15"
                style={{ backgroundColor: bowlingTeam.color }}
              >
                {bowlingTeam.code}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-200">{bowlingTeam.name}</div>
                {prevInn ? (
                  <div className="text-sm font-extrabold text-white tabular-nums">
                    {prevInn.runs}-{prevInn.wickets}{' '}
                    <span className="text-xs font-medium text-slate-400">({prevInn.overs})</span>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">Bowling · {match.maxOvers} Ov match</div>
                )}
              </div>
            </div>

            {scorecard.target !== null && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-200 tabular-nums">
                <span>Target {scorecard.target}</span>
                {scorecard.requiredRuns !== null && scorecard.status !== 'completed' && (
                  <span className="text-amber-300">
                    · Need {scorecard.requiredRuns} in {scorecard.ballsRemaining}b
                  </span>
                )}
              </div>
            )}

            {scorecard.resultText && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
                {scorecard.resultText}
              </div>
            )}
          </div>
        </div>

        {/* CREX-style Match Status / Momentum Bar */}
        <div className="mt-4 rounded-xl border border-[#232f42] bg-[#101622] px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-bold tabular-nums mb-1.5">
            <span className="text-sky-400">
              {battingTeam.code} {battingPct}%
            </span>
            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
              Live Run-Rate Index
            </span>
            <span className="text-amber-300">
              {bowlingTeam.code} {bowlingPct}%
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1e293b]">
            <div
              className="h-full bg-gradient-to-r from-[#2f80ed] to-[#38bdf8] transition-all duration-500"
              style={{ width: `${battingPct}%` }}
            />
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-amber-400 transition-all duration-500"
              style={{ width: `${bowlingPct}%` }}
            />
          </div>
        </div>

        {/* Signature CREX Horizontal Over-by-Over Timeline Strip */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {overTimeline.length === 0 ? (
            <span className="text-xs text-slate-500 px-1 py-1">Over timeline starts on the first ball…</span>
          ) : (
            overTimeline.map((ov) => {
              const isCurrent = !ov.completed && ov.over === scorecard.currentOverNumber;
              return (
                <div
                  key={`ov-${ov.innings}-${ov.over}`}
                  className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 tabular-nums ${
                    isCurrent
                      ? 'border-sky-500/50 bg-[#192638]'
                      : 'border-[#232f42] bg-[#101622]'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase text-slate-400 pr-1">
                    Ov {ov.over}
                  </span>
                  <div className="flex items-center gap-1">
                    {ov.balls.map((pill, i) => (
                      <span
                        key={`${ov.over}-${i}-${pill}`}
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1 text-[10px] font-bold ${getBallPillClass(
                          pill
                        )}`}
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                  <span className="ml-1 border-l border-[#2a384e] pl-2 text-xs font-extrabold text-white">
                    = {ov.runs}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
