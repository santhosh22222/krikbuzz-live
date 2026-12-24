import { Trophy } from 'lucide-react';
import { LeaderboardEntry, UserPublic } from '../../shared/types';

interface LeaderboardPanelProps {
  leaderboard: LeaderboardEntry[];
  currentUser: UserPublic | null;
}

export function LeaderboardPanel({ leaderboard, currentUser }: LeaderboardPanelProps) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#0a1823]/90 p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <Trophy className="h-4 w-4 text-amber-400" />
          Live Prediction Leaderboard
        </h2>
        <span className="text-[11px] text-slate-400 tabular-nums">{leaderboard.length} fans</span>
      </div>

      {leaderboard.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 p-6 text-center">
          <p className="text-xs font-medium text-slate-300">No predictions on the board yet</p>
          <p className="mt-1 text-[11px] text-slate-500">Be the first fan to predict the next over and claim #1!</p>
        </div>
      ) : (
        <ol className="space-y-2" aria-label="Leaderboard rankings">
          {leaderboard.map((entry) => {
            const isMe = currentUser?.id === entry.userId;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs tabular-nums ${
                  isMe
                    ? 'border-emerald-400/40 bg-emerald-500/10'
                    : entry.rank === 1
                      ? 'border-amber-400/30 bg-amber-500/10'
                      : 'border-white/5 bg-slate-950/50'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : entry.rank === 2
                          ? 'bg-slate-300 text-slate-950'
                          : entry.rank === 3
                            ? 'bg-orange-400 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">
                      {entry.userName} {isMe && <span className="text-[10px] text-emerald-300">(you)</span>}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {entry.exactHits} exact · {entry.nearHits} close · {entry.settled}/{entry.predictions} scored
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-black text-emerald-300">{entry.points}</div>
                  <div className="text-[10px] text-slate-500">pts</div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
