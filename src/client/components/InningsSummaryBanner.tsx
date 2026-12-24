import { Award, Sparkles } from 'lucide-react';
import { InningsSummaryRecord } from '../../shared/types';

interface InningsSummaryBannerProps {
  summaries: InningsSummaryRecord[];
}

export function InningsSummaryBanner({ summaries }: InningsSummaryBannerProps) {
  if (summaries.length === 0) return null;

  return (
    <div className="space-y-3" aria-label="AI Innings Summaries">
      {summaries.map((sum) => (
        <section
          key={sum.innings}
          className="rounded-2xl border border-amber-400/30 bg-gradient-to-r from-amber-500/10 via-slate-900/70 to-emerald-500/10 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Award className="h-4 w-4" />
              <span>Innings {sum.innings} AI Summary</span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
              <Sparkles className="h-2.5 w-2.5 text-emerald-400" />
              {sum.source === 'llm' ? 'LLM Grounded' : 'Grounded Stats'}
            </span>
          </div>
          <p className="mt-1.5 text-sm font-semibold text-white">{sum.headline}</p>
          <ul className="mt-2.5 space-y-1.5">
            {sum.highlights.map((h, idx) => (
              <li key={idx} className="flex items-start gap-2 text-xs text-slate-200 leading-relaxed">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-[10px] font-bold text-amber-300">
                  {idx + 1}
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
