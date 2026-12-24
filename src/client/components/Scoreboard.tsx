import { useState } from 'react';
import { Bell, BellOff, ChevronDown, ChevronUp, Radio, Wifi, WifiOff } from 'lucide-react';
import { MatchRecord, MatchScorecard } from '../../shared/types';
import { ConnectionStatus } from '../lib/useMatchSocket';

interface ScoreboardProps {
  match: MatchRecord;
  scorecard: MatchScorecard;
  connectionStatus: ConnectionStatus;
  replayedCount: number;
  flashEvent: 'wicket' | 'six' | 'four' | null;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
}

function getPillClass(label: string): string {
  if (label === 'W') return 'bg-rose-600 text-white border-rose-400/60';
  if (label === '6') return 'bg-amber-500 text-slate-950 border-amber-300/70 font-extrabold';
  if (label === '4') return 'bg-emerald-500 text-slate-950 border-emerald-300/70 font-extrabold';
  if (label.toLowerCase().includes('wd') || label.toLowerCase().includes('nb')) {
    return 'bg-sky-500/20 text-sky-200 border-sky-400/40';
  }
  if (label === '0') return 'bg-slate-800/90 text-slate-400 border-slate-700';
  return 'bg-slate-800 text-slate-100 border-slate-600/80';
}

export function Scoreboard({
  match,
  scorecard,
  connectionStatus,
  replayedCount,
  flashEvent,
  notificationsEnabled,
  onToggleNotifications,
}: ScoreboardProps) {
  const [showFullCard, setShowFullCard] = useState(false);

  const activeInn = scorecard.innings[scorecard.currentInnings - 1];
  const prevInn = scorecard.currentInnings === 2 ? scorecard.innings[0] : null;
  const battingTeam = activeInn.battingTeam === match.teamA.code ? match.teamA : match.teamB;
  const bowlingTeam = activeInn.bowlingTeam === match.teamA.code ? match.teamA : match.teamB;

  const strikerStats = activeInn.batters.find((b) => b.name === scorecard.currentStriker);
  const nonStrikerStats = activeInn.batters.find((b) => b.name === scorecard.currentNonStriker);
  const bowlerStats = activeInn.bowlers.find((b) => b.name === scorecard.currentBowler);

  const borderGlow =
    flashEvent === 'wicket'
      ? 'border-rose-500/70 shadow-rose-500/20'
      : flashEvent === 'six'
        ? 'border-amber-400/70 shadow-amber-500/20'
        : flashEvent === 'four'
          ? 'border-emerald-400/70 shadow-emerald-500/20'
          : 'border-white/10';

  return (
    <section
      aria-label="Live match scoreboard"
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br from-[#0b1f2c] via-[#081722] to-[#061119] shadow-2xl transition-colors duration-300 ${borderGlow} ${
        flashEvent ? 'animate-event-flash' : ''
      }`}
    >
      {/* Top ambient stripe */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1"
        style={{
          background:
            flashEvent === 'wicket'
              ? 'linear-gradient(90deg, #e11d48, #fb7185, #e11d48)'
              : flashEvent === 'six'
                ? 'linear-gradient(90deg, #f59e0b, #fde047, #f59e0b)'
                : `linear-gradient(90deg, ${battingTeam.color}, #10b981, ${bowlingTeam.color})`,
        }}
      />

      <div className="p-4 sm:p-5">
        {/* Meta bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="min-w-0">
            <h1 className="truncate text-sm sm:text-base font-semibold text-white tracking-tight">{match.title}</h1>
            <p className="text-xs text-slate-400 truncate">
              {match.venue} · {match.format}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Wicket alerts toggle */}
            <button
              type="button"
              onClick={onToggleNotifications}
              aria-label={notificationsEnabled ? 'Wicket alerts enabled' : 'Enable wicket push notifications'}
              title={notificationsEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                notificationsEnabled
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {notificationsEnabled ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
              <span className="hidden sm:inline">{notificationsEnabled ? 'Alerts ON' : 'Wicket Alerts'}</span>
            </button>

            {/* Connection badge */}
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                connectionStatus === 'live'
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                    : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
              }`}
            >
              {connectionStatus === 'live' ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-live-dot" />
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

        {/* Replay catch-up toast */}
        {replayedCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 flex items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200"
          >
            <Radio className="h-3.5 w-3.5 shrink-0" />
            <span>
              Caught up seamlessly: replayed <strong>{replayedCount}</strong> missed ball{replayedCount === 1 ? '' : 's'} in order.
            </span>
          </div>
        )}

        {/* Primary score row */}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-sm font-black tracking-wide text-white shadow-lg ring-1 ring-white/20"
              style={{ backgroundColor: battingTeam.color }}
            >
              {battingTeam.code}
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span
                  aria-live="polite"
                  className="text-4xl sm:text-5xl font-black tracking-tight text-white tabular-nums"
                >
                  {activeInn.runs}/{activeInn.wickets}
                </span>
                <span className="text-base sm:text-lg font-semibold text-slate-300 tabular-nums">
                  ({activeInn.overs}/{match.maxOvers})
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-300 tabular-nums">
                <span>
                  CRR <strong className="text-white">{activeInn.runRate.toFixed(2)}</strong>
                </span>
                {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' && (
                  <span>
                    RRR <strong className="text-amber-300">{scorecard.requiredRunRate.toFixed(2)}</strong>
                  </span>
                )}
                <span className="text-slate-500">seq #{scorecard.seq}</span>
              </div>
            </div>
          </div>

          {/* Opposition / 1st innings summary */}
          <div className="text-right">
            {prevInn ? (
              <div className="text-xs text-slate-300 tabular-nums">
                <span className="font-semibold text-slate-200">{prevInn.battingTeam}</span>{' '}
                <span>
                  {prevInn.runs}/{prevInn.wickets} ({prevInn.overs})
                </span>
                {scorecard.target !== null && (
                  <div className="mt-1 rounded-full bg-white/5 border border-white/10 px-2.5 py-0.5 text-[11px] text-amber-200">
                    Target {scorecard.target}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                <span className="font-medium text-slate-300">{bowlingTeam.name}</span> bowling
                <div className="mt-1 text-[11px] text-slate-500">1st Innings</div>
              </div>
            )}
          </div>
        </div>

        {/* Event flash / Chase equation / Result banner */}
        {(flashEvent || scorecard.resultText || (scorecard.currentInnings === 2 && scorecard.requiredRuns !== null)) && (
          <div
            aria-live="assertive"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs sm:text-sm font-semibold ${
              flashEvent === 'wicket'
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                : flashEvent === 'six'
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-100'
                  : flashEvent === 'four'
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                    : scorecard.status === 'completed'
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/10 bg-white/5 text-slate-200'
            }`}
          >
            {flashEvent === 'wicket'
              ? 'WICKET! Big breakthrough for the bowling side!'
              : flashEvent === 'six'
                ? 'MAXIMUM! Launched clean over the ropes for SIX!'
                : flashEvent === 'four'
                  ? 'FOUR! Crisp strike to the boundary!'
                  : scorecard.resultText
                    ? scorecard.resultText
                    : `${activeInn.battingTeam} need ${scorecard.requiredRuns} runs in ${scorecard.ballsRemaining} ball${
                        scorecard.ballsRemaining === 1 ? '' : 's'
                      }`}
          </div>
        )}

        {/* Active crease & bowler grid */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Batters</div>
            <div className="space-y-1 text-xs sm:text-sm tabular-nums">
              {strikerStats ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-white">{strikerStats.name} *</span>
                  <span className="shrink-0 text-emerald-300 font-bold">
                    {strikerStats.runs} <span className="text-slate-400 font-normal">({strikerStats.balls})</span>
                  </span>
                </div>
              ) : (
                <div className="text-slate-500 text-xs">Waiting for first ball...</div>
              )}
              {nonStrikerStats && (
                <div className="flex items-center justify-between gap-2 text-slate-300">
                  <span className="truncate">{nonStrikerStats.name}</span>
                  <span className="shrink-0">
                    {nonStrikerStats.runs} <span className="text-slate-500">({nonStrikerStats.balls})</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3 flex flex-col justify-between gap-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">Bowler</div>
              {bowlerStats ? (
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm tabular-nums">
                  <span className="truncate font-semibold text-white">{bowlerStats.name}</span>
                  <span className="shrink-0 text-sky-300 font-bold">
                    {bowlerStats.wickets}-{bowlerStats.runs}{' '}
                    <span className="text-slate-400 font-normal">({bowlerStats.overs})</span>
                  </span>
                </div>
              ) : (
                <div className="text-slate-500 text-xs">—</div>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-white/5">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-0.5">Over</span>
              {scorecard.thisOver.length === 0 ? (
                <span className="text-[11px] text-slate-500">No balls yet</span>
              ) : (
                scorecard.thisOver.map((pill, i) => (
                  <span
                    key={`${scorecard.currentOverNumber}-${i}-${pill}`}
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 text-[11px] font-bold tabular-nums ${getPillClass(
                      pill
                    )}`}
                  >
                    {pill}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Toggle full scorecard */}
        <button
          type="button"
          onClick={() => setShowFullCard((v) => !v)}
          aria-expanded={showFullCard}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <span>{showFullCard ? 'Hide full scorecard' : 'View full scorecard'}</span>
          {showFullCard ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {showFullCard && (
          <div className="mt-3 space-y-4 pt-2 border-t border-white/10">
            {scorecard.innings.map((inn) => (
              <div key={inn.innings} className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-300">
                  <span>
                    Innings {inn.innings} · {inn.battingTeam}
                  </span>
                  <span className="tabular-nums">
                    {inn.runs}/{inn.wickets} ({inn.overs} ov · {inn.extras} extras)
                  </span>
                </div>
                {inn.batters.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-white/10">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="px-2.5 py-1.5">Batter</th>
                          <th className="px-2 py-1.5 text-right">R</th>
                          <th className="px-2 py-1.5 text-right">B</th>
                          <th className="px-2 py-1.5 text-right">4s</th>
                          <th className="px-2 py-1.5 text-right">6s</th>
                          <th className="px-2.5 py-1.5 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {inn.batters.map((b) => (
                          <tr key={b.name} className={b.out ? 'text-slate-400' : 'text-slate-100'}>
                            <td className="px-2.5 py-1.5">
                              <div className="font-medium">{b.name}</div>
                              <div className="text-[10px] text-slate-500">{b.out ? b.dismissal : 'not out'}</div>
                            </td>
                            <td className="px-2 py-1.5 text-right font-bold">{b.runs}</td>
                            <td className="px-2 py-1.5 text-right">{b.balls}</td>
                            <td className="px-2 py-1.5 text-right">{b.fours}</td>
                            <td className="px-2 py-1.5 text-right">{b.sixes}</td>
                            <td className="px-2.5 py-1.5 text-right">{b.strikeRate.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {inn.bowlers.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-white/10">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="px-2.5 py-1.5">Bowler</th>
                          <th className="px-2 py-1.5 text-right">O</th>
                          <th className="px-2 py-1.5 text-right">M</th>
                          <th className="px-2 py-1.5 text-right">R</th>
                          <th className="px-2 py-1.5 text-right">W</th>
                          <th className="px-2.5 py-1.5 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {inn.bowlers.map((bw) => (
                          <tr key={bw.name} className="text-slate-200">
                            <td className="px-2.5 py-1.5 font-medium">{bw.name}</td>
                            <td className="px-2 py-1.5 text-right">{bw.overs}</td>
                            <td className="px-2 py-1.5 text-right">{bw.maidens}</td>
                            <td className="px-2 py-1.5 text-right">{bw.runs}</td>
                            <td className="px-2 py-1.5 text-right font-bold text-sky-300">{bw.wickets}</td>
                            <td className="px-2.5 py-1.5 text-right">{bw.economy.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
