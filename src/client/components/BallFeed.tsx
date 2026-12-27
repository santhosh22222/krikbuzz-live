import { Fragment } from 'react';
import { Sparkles } from 'lucide-react';
import { formatBallBadge } from '../../shared/cricket';
import { BallRecord, MatchScorecard } from '../../shared/types';

interface BallFeedProps {
  balls: BallRecord[];
  scorecard?: MatchScorecard;
  loading: boolean;
}

function badgeStyle(ball: BallRecord): string {
  if (ball.isWicket) return 'bg-rose-600 text-white ring-2 ring-rose-400/40';
  if (ball.runsOffBat === 6) return 'bg-amber-500 text-slate-950 ring-2 ring-amber-300/40';
  if (ball.runsOffBat === 4) return 'bg-emerald-500 text-slate-950 ring-2 ring-emerald-300/40';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40';
  }
  if (ball.totalRuns === 0) return 'bg-[#1e293b] text-slate-400 ring-1 ring-[#334155]';
  return 'bg-[#243247] text-white ring-1 ring-[#3b4f6e]';
}

export function BallFeed({ balls, scorecard, loading }: BallFeedProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading ball-by-ball commentary">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-xl border border-[#232f42] bg-[#141b26] animate-pulse" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#2b384e] bg-[#141b26] p-8 text-center">
        <p className="text-sm font-semibold text-slate-200">No deliveries bowled yet</p>
        <p className="mt-1 text-xs text-slate-500">Live balls and AI commentary will stream here automatically.</p>
      </div>
    );
  }

  // Group newest-first and insert CREX-style END OF OVER summary cards
  const ordered = [...balls].sort((a, b) => b.seq - a.seq).slice(0, 60);

  // Build cumulative score lookup per over completion
  const overTotals = new Map<string, { runs: number; wickets: number; team: string; balls: string[]; overRuns: number }>();
  if (scorecard) {
    for (const inn of scorecard.innings) {
      let cumRuns = 0;
      let cumWkts = 0;
      for (const ov of inn.overSummaries) {
        cumRuns += ov.runs;
        cumWkts += ov.wickets;
        if (ov.completed) {
          overTotals.set(`${inn.innings}-${ov.over}`, {
            runs: cumRuns,
            wickets: cumWkts,
            team: inn.battingTeam,
            balls: ov.balls,
            overRuns: ov.runs,
          });
        }
      }
    }
  }

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball by ball feed">
      {ordered.map((ball, idx) => {
        const label = formatBallBadge(ball);
        const overDisp = `${ball.over - 1}.${ball.ballInOver}`;
        const prevDisplayed = ordered[idx - 1];
        const showOverBanner =
          overTotals.has(`${ball.innings}-${ball.over}`) &&
          (!prevDisplayed || prevDisplayed.innings !== ball.innings || prevDisplayed.over !== ball.over);
        const overInfo = showOverBanner ? overTotals.get(`${ball.innings}-${ball.over}`) : undefined;

        return (
          <Fragment key={`${ball.matchId}-${ball.seq}`}>
            {overInfo && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-gradient-to-r from-[#13253b] to-[#111c2b] px-3.5 py-2.5 text-xs tabular-nums">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-sky-300">
                    End of Over {ball.over}
                  </span>
                  <span className="font-bold text-white">{overInfo.overRuns} Runs</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="hidden sm:flex items-center gap-1">
                    {overInfo.balls.map((p, i) => (
                      <span
                        key={`${ball.over}-b-${i}`}
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white/10 px-1 text-[10px] font-bold text-slate-200"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                  <span className="font-black text-sky-300">
                    {overInfo.team} {overInfo.runs}-{overInfo.wickets}
                  </span>
                </div>
              </div>
            )}

            <article
              className={`animate-ball-in rounded-xl border p-3 transition ${
                ball.isWicket
                  ? 'border-rose-500/45 bg-rose-950/20'
                  : ball.runsOffBat === 6
                    ? 'border-amber-400/40 bg-amber-950/15'
                    : ball.runsOffBat === 4
                      ? 'border-emerald-500/35 bg-emerald-950/15'
                      : 'border-[#232f42] bg-[#141b26]'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5 w-10">
                  <span className="text-[11px] font-mono font-bold text-slate-300 tabular-nums">{overDisp}</span>
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-black tabular-nums ${badgeStyle(
                      ball
                    )}`}
                  >
                    {label}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-bold text-white">
                      {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.batter}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                      INN {ball.innings} · #{ball.seq}
                    </span>
                  </div>

                  {ball.commentary ? (
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-300">
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400/80" />
                      <span>{ball.commentary}</span>
                    </p>
                  ) : (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 italic">
                      <Sparkles className="h-3 w-3 animate-pulse text-sky-400/60" />
                      <span>Generating commentary…</span>
                    </p>
                  )}
                </div>
              </div>
            </article>
          </Fragment>
        );
      })}
    </div>
  );
}
