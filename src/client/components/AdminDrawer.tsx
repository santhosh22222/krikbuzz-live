import { useState } from 'react';
import { RotateCcw, Shield, Zap } from 'lucide-react';
import { SimulateRequest } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface AdminDrawerProps {
  matchId: string;
}

export function AdminDrawer({ matchId }: AdminDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (payload: SimulateRequest, label: string) => {
    setBusy(true);
    setNote(null);
    try {
      await api.simulate(matchId, payload);
      setNote(`Sent: ${label}`);
    } catch (err) {
      setNote(err instanceof ApiError ? err.message : 'Simulation failed');
    } finally {
      setBusy(false);
    }
  };

  const actions: Array<{ label: string; payload: SimulateRequest; style: string }> = [
    { label: 'Random Ball', payload: {}, style: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' },
    { label: 'Dot (0)', payload: { runs: 0 }, style: 'bg-slate-800 border-slate-700 text-slate-200' },
    { label: '4', payload: { runs: 4 }, style: 'bg-emerald-500 text-slate-950 border-emerald-300 font-bold' },
    { label: '6', payload: { runs: 6 }, style: 'bg-amber-500 text-slate-950 border-amber-300 font-bold' },
    { label: 'Wicket', payload: { isWicket: true }, style: 'bg-rose-600 text-white border-rose-400 font-bold' },
    { label: 'Wide', payload: { extraType: 'wide', runs: 1 }, style: 'bg-sky-500/20 border-sky-400/40 text-sky-200' },
    { label: 'No Ball', payload: { extraType: 'noball', runs: 1 }, style: 'bg-sky-500/20 border-sky-400/40 text-sky-200' },
    { label: '+1 Over (6)', payload: { count: 6 }, style: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
  ];

  return (
    <section
      aria-label="Admin match simulator controls"
      className="rounded-xl border border-amber-400/30 bg-amber-500/5 p-3.5"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
          <Shield className="h-3.5 w-3.5" />
          <span>Admin Simulator Controls</span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run({ reset: true }, 'Reset match')}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" /> Reset
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            disabled={busy}
            onClick={() => void run(a.payload, a.label)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] transition hover:brightness-110 cursor-pointer disabled:opacity-50 ${a.style}`}
          >
            <Zap className="h-3 w-3" />
            {a.label}
          </button>
        ))}
      </div>

      {note && <p className="mt-2 text-[11px] text-amber-200">{note}</p>}
    </section>
  );
}
