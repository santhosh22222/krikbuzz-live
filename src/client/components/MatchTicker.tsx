import { MatchListItem } from '../lib/api';

interface MatchTickerProps {
  matches: MatchListItem[];
  activeMatchId: string;
  onSelect: (id: string) => void;
}

/** CREX-style horizontal top match strip showing live & upcoming fixtures */
export function MatchTicker({ matches, activeMatchId, onSelect }: MatchTickerProps) {
  if (matches.length === 0) return null;

  return (
    <div
      aria-label="Matches ticker"
      className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1"
    >
      {matches.map((m) => {
        const active = m.id === activeMatchId;
        const inn1 = m.scorecard.innings[0];
        const inn2 = m.scorecard.innings[1];
        const isLive = m.scorecard.status === 'live';

        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelect(m.id)}
            className={`min-w-[230px] max-w-[260px] shrink-0 rounded-xl border px-3 py-2 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              active
                ? 'border-sky-500/70 bg-[#192334] shadow-lg shadow-sky-900/20'
                : 'border-[#232f42] bg-[#141b26] hover:border-slate-500/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider">
              <span className="truncate text-slate-400">{m.format.split('(')[0].trim()}</span>
              {isLive ? (
                <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-live-dot" />
                  Live
                </span>
              ) : m.scorecard.status === 'completed' ? (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">Result</span>
              ) : (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">Upcoming</span>
              )}
            </div>

            <div className="mt-1.5 space-y-1 text-xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-white">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.teamA.color }} />
                  {m.teamA.code}
                </span>
                <span className="text-slate-200 font-bold">
                  {inn1 && inn1.legalBalls + inn1.runs > 0
                    ? `${inn1.runs}/${inn1.wickets} (${inn1.overs})`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.teamB.color }} />
                  {m.teamB.code}
                </span>
                <span className="text-slate-300 font-semibold">
                  {inn2
                    ? `${inn2.runs}/${inn2.wickets} (${inn2.overs})`
                    : m.scorecard.status === 'upcoming'
                      ? 'Yet to bat'
                      : '—'}
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
