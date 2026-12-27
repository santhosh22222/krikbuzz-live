import { Award, BarChart3, Target } from 'lucide-react';
import { MatchScorecard } from '../../shared/types';

interface OverStatsTabProps {
  scorecard: MatchScorecard;
}

/** CREX-style Over Stats / Manhattan Bar Chart (pure SVG) + key match performers */
export function OverStatsTab({ scorecard }: OverStatsTabProps) {
  const inn1 = scorecard.innings[0];
  const inn2 = scorecard.innings[1];
  const maxRuns = Math.max(
    12,
    ...scorecard.innings.flatMap((i) => i.overSummaries.map((o) => o.runs))
  );

  return (
    <div className="space-y-4">
      {/* Top performer highlight tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#232f42] bg-[#141b26] p-4">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
            <Award className="h-3.5 w-3.5" />
            Top Scorer
          </div>
          {scorecard.topScorer ? (
            <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
              <div>
                <div className="text-base font-black text-white">{scorecard.topScorer.name}</div>
                <div className="text-[11px] text-slate-400">
                  {scorecard.topScorer.fours} fours · {scorecard.topScorer.sixes} sixes · SR{' '}
                  {scorecard.topScorer.strikeRate}
                </div>
              </div>
              <div className="text-right">
                <span className="text-2xl font-black text-emerald-400">{scorecard.topScorer.runs}</span>
                <span className="ml-1 text-xs text-slate-400">({scorecard.topScorer.balls})</span>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No data yet.</p>
          )}
        </div>

        <div className="rounded-2xl border border-[#232f42] bg-[#141b26] p-4">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-400">
            <Target className="h-3.5 w-3.5" />
            Best Bowler
          </div>
          {scorecard.bestBowler ? (
            <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
              <div>
                <div className="text-base font-black text-white">{scorecard.bestBowler.name}</div>
                <div className="text-[11px] text-slate-400">
                  {scorecard.bestBowler.overs} overs · Econ {scorecard.bestBowler.economy}
                </div>
              </div>
              <div className="text-right">
                <span className="text-2xl font-black text-sky-400">
                  {scorecard.bestBowler.wickets}-{scorecard.bestBowler.runs}
                </span>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No data yet.</p>
          )}
        </div>
      </div>

      {/* Over-by-Over Manhattan Chart */}
      <section className="rounded-2xl border border-[#232f42] bg-[#141b26] p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
            <BarChart3 className="h-4 w-4 text-sky-400" />
            Runs Per Over (Manhattan)
          </h2>
          <div className="flex items-center gap-3 text-[10px] text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> {inn1?.battingTeam || 'Inn 1'}
            </span>
            {inn2 && (
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> {inn2.battingTeam}
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Wicket
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {scorecard.innings.map((inn) => (
            <div key={inn.innings} className="rounded-xl border border-[#202b3d] bg-[#101622] p-3">
              <div className="flex items-center justify-between text-xs font-bold mb-2 tabular-nums">
                <span className={inn.innings === 1 ? 'text-sky-400' : 'text-amber-300'}>
                  {inn.battingTeam} (Inn {inn.innings})
                </span>
                <span className="text-slate-300">
                  {inn.runs}-{inn.wickets} ({inn.overs})
                </span>
              </div>

              {inn.overSummaries.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No overs bowled yet.</p>
              ) : (
                <div className="flex items-end gap-2 h-36 pt-6 px-1">
                  {inn.overSummaries.map((ov) => {
                    const heightPct = Math.max(8, Math.round((ov.runs / maxRuns) * 100));
                    return (
                      <div key={ov.over} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <div className="flex flex-col items-center gap-0.5">
                          {ov.wickets > 0 && (
                            <span className="flex gap-0.5" title={`${ov.wickets} wicket(s)`}>
                              {Array.from({ length: Math.min(ov.wickets, 3) }).map((_, i) => (
                                <span key={i} className="h-2 w-2 rounded-full bg-rose-500" />
                              ))}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-slate-200 tabular-nums">{ov.runs}</span>
                        </div>
                        <div
                          className={`w-full max-w-[36px] rounded-t-md transition-all duration-500 ${
                            inn.innings === 1 ? 'bg-sky-500' : 'bg-amber-400'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                        <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                          O{ov.over}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Boundary & Dot Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        {[
          {
            label: 'Total Fours',
            value: scorecard.innings.reduce((s, i) => s + i.fours, 0),
            color: 'text-emerald-400',
          },
          {
            label: 'Total Sixes',
            value: scorecard.innings.reduce((s, i) => s + i.sixes, 0),
            color: 'text-amber-400',
          },
          {
            label: 'Dot Balls',
            value: scorecard.innings.reduce((s, i) => s + i.dotBalls, 0),
            color: 'text-slate-200',
          },
          {
            label: 'Extras',
            value: scorecard.innings.reduce((s, i) => s + i.extras, 0),
            color: 'text-sky-400',
          },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-[#232f42] bg-[#141b26] p-3.5 text-center">
            <div className={`text-2xl font-black ${stat.color}`}>{stat.value}</div>
            <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {stat.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
