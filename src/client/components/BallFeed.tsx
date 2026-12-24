import { Sparkles } from 'lucide-react';
import { formatBallBadge } from '../../shared/cricket';
import { BallRecord } from '../../shared/types';

interface BallFeedProps {
  balls: BallRecord[];
  loading: boolean;
}

function badgeStyle(ball: BallRecord): string {
  if (ball.isWicket) return 'bg-rose-600 text-white ring-2 ring-rose-400/40';
  if (ball.runsOffBat === 6) return 'bg-amber-500 text-slate-950 ring-2 ring-amber-300/40';
  if (ball.runsOffBat === 4) return 'bg-emerald-500 text-slate-950 ring-2 ring-emerald-300/40';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') return 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40';
  if (ball.totalRuns === 0) return 'bg-slate-800 text-slate-400 ring-1 ring-slate-700';
  return 'bg-slate-800 text-white ring-1 ring-slate-600';
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading ball-by-ball commentary">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-xl border border-white/5 bg-white/[0.03] animate-pulse" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
        <p className="text-sm font-medium text-slate-300">No deliveries bowled yet</p>
        <p className="mt-1 text-xs text-slate-500">Live balls and AI commentary will stream here automatically.</p>
      </div>
    );
  }

  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball by ball feed">
      {ordered.slice(0, 60).map((ball) => {
        const label = formatBallBadge(ball);
        const overDisp = `${ball.over - 1}.${ball.ballInOver}`;
        return (
          <article
            key={`${ball.matchId}-${ball.seq}`}
            className={`animate-ball-in rounded-xl border p-3 transition ${
              ball.isWicket
                ? 'border-rose-500/35 bg-rose-950/20'
                : ball.runsOffBat === 6
                  ? 'border-amber-400/35 bg-amber-950/15'
                  : ball.runsOffBat === 4
                    ? 'border-emerald-400/30 bg-emerald-950/15'
                    : 'border-white/8 bg-[#0a1823]/80'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                <span className="text-[11px] font-mono font-semibold text-slate-300 tabular-nums">{overDisp}</span>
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
                  <span className="font-semibold text-slate-100">
                    {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.batter}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                    INN {ball.innings} · #{ball.seq}
                  </span>
                </div>

                {ball.commentary ? (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-300">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                    <span>{ball.commentary}</span>
                  </p>
                ) : (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 italic">
                    <Sparkles className="h-3 w-3 animate-pulse text-emerald-400/60" />
                    <span>Generating AI commentary…</span>
                  </p>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
