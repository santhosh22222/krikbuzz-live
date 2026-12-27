import { useState } from 'react';
import { MatchScorecard } from '../../shared/types';
import { InningsSummaryBanner } from './InningsSummaryBanner';

interface ScorecardTabProps {
  scorecard: MatchScorecard;
}

/** Dedicated CREX-style Scorecard tab with innings toggle, batting table, FoW pills, and bowling figures */
export function ScorecardTab({ scorecard }: ScorecardTabProps) {
  const [selectedInn, setSelectedInn] = useState<1 | 2>(scorecard.currentInnings);
  const inn = scorecard.innings.find((i) => i.innings === selectedInn) ?? scorecard.innings[0];

  return (
    <div className="space-y-4">
      {/* Innings pills */}
      <div className="flex flex-wrap gap-2">
        {scorecard.innings.map((i) => {
          const active = i.innings === inn.innings;
          return (
            <button
              key={i.innings}
              type="button"
              onClick={() => setSelectedInn(i.innings)}
              className={`rounded-xl border px-4 py-2 text-xs font-bold tabular-nums transition cursor-pointer ${
                active
                  ? 'border-sky-500 bg-sky-500/20 text-white'
                  : 'border-[#232f42] bg-[#141b26] text-slate-400 hover:text-white'
              }`}
            >
              {i.battingTeam} {i.innings === 1 ? '1st Inn' : '2nd Inn'}{' '}
              <span className="ml-1 text-sky-300">
                {i.runs}-{i.wickets} ({i.overs})
              </span>
            </button>
          );
        })}
      </div>

      {/* Batting Card */}
      <section className="overflow-hidden rounded-2xl border border-[#232f42] bg-[#141b26]">
        <div className="flex items-center justify-between bg-[#101622] px-4 py-2.5 border-b border-[#232f42]">
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            {inn.battingTeam} Batting
          </h2>
          <span className="text-xs font-bold text-sky-400 tabular-nums">
            {inn.runs}-{inn.wickets} ({inn.overs} Ov)
          </span>
        </div>

        {inn.batters.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">No batting records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-[#182130] text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">Batter</th>
                  <th className="px-2.5 py-2 text-right">R</th>
                  <th className="px-2.5 py-2 text-right">B</th>
                  <th className="px-2.5 py-2 text-right">4s</th>
                  <th className="px-2.5 py-2 text-right">6s</th>
                  <th className="px-4 py-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#202b3d]">
                {inn.batters.map((b) => (
                  <tr key={b.name} className={b.out ? 'text-slate-300' : 'bg-sky-500/[0.04] text-white'}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">
                        {b.name} {!b.out && <span className="text-emerald-400">*</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {b.out ? b.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 text-right text-sm font-black">{b.runs}</td>
                    <td className="px-2.5 py-2.5 text-right text-slate-300">{b.balls}</td>
                    <td className="px-2.5 py-2.5 text-right text-emerald-300">{b.fours}</td>
                    <td className="px-2.5 py-2.5 text-right text-amber-300">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{b.strikeRate.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#101622] border-t border-[#232f42] text-xs">
                <tr>
                  <td className="px-4 py-2 text-slate-400">Extras</td>
                  <td colSpan={5} className="px-4 py-2 text-right font-bold text-slate-200">
                    {inn.extras}
                  </td>
                </tr>
                <tr className="border-t border-[#202b3d]">
                  <td className="px-4 py-2.5 font-bold text-white">Total</td>
                  <td colSpan={5} className="px-4 py-2.5 text-right font-black text-white">
                    {inn.runs}-{inn.wickets}{' '}
                    <span className="text-slate-400 font-semibold">
                      ({inn.overs} Ov, RR: {inn.runRate.toFixed(2)})
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <section className="rounded-2xl border border-[#232f42] bg-[#141b26] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2.5">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {inn.fallOfWickets.map((w) => (
              <span
                key={w.wicketNumber}
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs tabular-nums text-rose-100"
              >
                <strong>
                  {w.score}-{w.wicketNumber}
                </strong>{' '}
                ({w.batter}, {w.overs})
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Bowling Card */}
      <section className="overflow-hidden rounded-2xl border border-[#232f42] bg-[#141b26]">
        <div className="bg-[#101622] px-4 py-2.5 border-b border-[#232f42]">
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            {inn.bowlingTeam} Bowling
          </h2>
        </div>

        {inn.bowlers.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">No bowling records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-[#182130] text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">Bowler</th>
                  <th className="px-2.5 py-2 text-right">O</th>
                  <th className="px-2.5 py-2 text-right">M</th>
                  <th className="px-2.5 py-2 text-right">R</th>
                  <th className="px-2.5 py-2 text-right">W</th>
                  <th className="px-4 py-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#202b3d]">
                {inn.bowlers.map((bw) => (
                  <tr key={bw.name} className="text-slate-200">
                    <td className="px-4 py-2.5 font-semibold text-white">{bw.name}</td>
                    <td className="px-2.5 py-2.5 text-right">{bw.overs}</td>
                    <td className="px-2.5 py-2.5 text-right text-slate-400">{bw.maidens}</td>
                    <td className="px-2.5 py-2.5 text-right">{bw.runs}</td>
                    <td className="px-2.5 py-2.5 text-right font-black text-sky-400">{bw.wickets}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{bw.economy.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* AI Innings Summaries (G2) */}
      <InningsSummaryBanner summaries={scorecard.summaries} />
    </div>
  );
}
