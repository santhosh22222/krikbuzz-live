import { MatchScorecard } from '../../shared/types';

interface CreaseStripProps {
  scorecard: MatchScorecard;
}

/** CREX-style active crease batters & bowler table card */
export function CreaseStrip({ scorecard }: CreaseStripProps) {
  const inn = scorecard.innings[scorecard.currentInnings - 1];
  const striker = inn.batters.find((b) => b.name === scorecard.currentStriker);
  const nonStriker = inn.batters.find((b) => b.name === scorecard.currentNonStriker);
  const bowler = inn.bowlers.find((b) => b.name === scorecard.currentBowler);

  const activeBatters = [
    striker ? { ...striker, onStrike: true } : null,
    nonStriker ? { ...nonStriker, onStrike: false } : null,
  ].filter(Boolean) as Array<NonNullable<typeof striker> & { onStrike: boolean }>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
      {/* Batters */}
      <div className="md:col-span-7 overflow-hidden rounded-2xl border border-[#232f42] bg-[#141b26]">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="bg-[#101622] text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-[#232f42]">
            <tr>
              <th className="px-3.5 py-2">Batter</th>
              <th className="px-2 py-2 text-right">R</th>
              <th className="px-2 py-2 text-right">B</th>
              <th className="px-2 py-2 text-right">4s</th>
              <th className="px-2 py-2 text-right">6s</th>
              <th className="px-3.5 py-2 text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#202b3d]">
            {activeBatters.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3.5 py-3 text-slate-500">
                  Waiting for openers…
                </td>
              </tr>
            ) : (
              activeBatters.map((b) => (
                <tr key={b.name} className={b.onStrike ? 'bg-sky-500/[0.05]' : ''}>
                  <td className="px-3.5 py-2.5 font-semibold text-white truncate max-w-[160px]">
                    {b.name}
                    {b.onStrike && <span className="ml-1 text-emerald-400 font-black">*</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right font-black text-white">{b.runs}</td>
                  <td className="px-2 py-2.5 text-right text-slate-300">{b.balls}</td>
                  <td className="px-2 py-2.5 text-right text-emerald-300">{b.fours}</td>
                  <td className="px-2 py-2.5 text-right text-amber-300">{b.sixes}</td>
                  <td className="px-3.5 py-2.5 text-right text-slate-300">{b.strikeRate.toFixed(1)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Bowler */}
      <div className="md:col-span-5 overflow-hidden rounded-2xl border border-[#232f42] bg-[#141b26]">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="bg-[#101622] text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-[#232f42]">
            <tr>
              <th className="px-3.5 py-2">Bowler</th>
              <th className="px-2 py-2 text-right">W-R</th>
              <th className="px-2 py-2 text-right">Ov</th>
              <th className="px-3.5 py-2 text-right">Econ</th>
            </tr>
          </thead>
          <tbody>
            {!bowler ? (
              <tr>
                <td colSpan={4} className="px-3.5 py-3 text-slate-500">
                  —
                </td>
              </tr>
            ) : (
              <tr>
                <td className="px-3.5 py-2.5 font-semibold text-white truncate max-w-[140px]">
                  {bowler.name}
                </td>
                <td className="px-2 py-2.5 text-right font-black text-sky-400">
                  {bowler.wickets}-{bowler.runs}
                </td>
                <td className="px-2 py-2.5 text-right text-slate-300">{bowler.overs}</td>
                <td className="px-3.5 py-2.5 text-right text-slate-300">{bowler.economy.toFixed(2)}</td>
              </tr>
            )}
            <tr className="border-t border-[#202b3d] bg-[#101622]/60 text-[11px] text-slate-400">
              <td colSpan={4} className="px-3.5 py-1.5">
                Innings extras: <strong className="text-slate-200">{inn.extras}</strong> · Dots:{' '}
                <strong className="text-slate-200">{inn.dotBalls}</strong> · 4s/6s:{' '}
                <strong className="text-emerald-300">{inn.fours}</strong>/
                <strong className="text-amber-300">{inn.sixes}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
