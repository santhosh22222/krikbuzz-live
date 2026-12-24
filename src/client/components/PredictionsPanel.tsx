import { useState } from 'react';
import { CheckCircle2, Lock, Target } from 'lucide-react';
import {
  MatchRecord,
  MatchScorecard,
  PREDICTION_BUCKETS,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
} from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface PredictionsPanelProps {
  match: MatchRecord;
  scorecard: MatchScorecard;
  user: UserPublic | null;
  predictions: PredictionRecord[];
  onRequireAuth: () => void;
  onPredictionCreated: (prediction: PredictionRecord) => void;
}

const BUCKET_META: Record<PredictionBucket, { label: string; hint: string }> = {
  '0-5': { label: '0–5 runs', hint: 'Tight over / wicket' },
  '6-10': { label: '6–10 runs', hint: 'Steady scoring' },
  '11+': { label: '11+ runs', hint: 'Big hitting over' },
};

export function PredictionsPanel({
  match,
  scorecard,
  user,
  predictions,
  onRequireAuth,
  onPredictionCreated,
}: PredictionsPanelProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const targetInnings = scorecard.currentInnings;
  const activeInn = scorecard.innings[targetInnings - 1];
  const canPredictThisInnings = !activeInn.completed && scorecard.status !== 'completed';
  const nextOver = scorecard.nextPredictableOver;
  const overAlreadyStarted =
    activeInn.overSummaries.some((o) => o.over === nextOver) || nextOver > match.maxOvers || !canPredictThisInnings;

  const existingForNext = predictions.find(
    (p) => p.innings === targetInnings && p.over === nextOver
  );

  const handleSubmit = async () => {
    setError(null);
    setSuccess(null);
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    try {
      const { prediction } = await api.createPrediction(match.id, {
        innings: targetInnings,
        over: nextOver,
        bucket: selectedBucket,
      });
      onPredictionCreated(prediction);
      setSuccess(`Locked "${selectedBucket}" for Inn ${targetInnings}, Over ${nextOver}!`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not save prediction. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#0a1823]/90 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Target className="h-4 w-4 text-emerald-400" />
              Predict Over {nextOver} ({activeInn.battingTeam})
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Innings {targetInnings} · <strong className="text-emerald-300">10 pts</strong> exact ·{' '}
              <strong className="text-sky-300">3 pts</strong> adjacent bucket
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
            {existingForNext || overAlreadyStarted ? (
              <>
                <Lock className="h-2.5 w-2.5" /> Locked
              </>
            ) : (
              'Open'
            )}
          </span>
        </div>

        {existingForNext ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Your pick for Over {nextOver} is locked in: <strong>{existingForNext.bucket} runs</strong>. Scored automatically when the over ends!
            </span>
          </div>
        ) : overAlreadyStarted ? (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-slate-400">
            {scorecard.status === 'completed'
              ? 'Match finished! Next match loop opens shortly.'
              : 'All remaining overs in this innings have already started. Get ready for the next innings!'}
          </div>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Runs prediction bucket">
              {PREDICTION_BUCKETS.map((bucket) => {
                const active = selectedBucket === bucket;
                return (
                  <button
                    key={bucket}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSelectedBucket(bucket)}
                    className={`rounded-xl border p-2.5 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-inner'
                        : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-sm font-black tabular-nums">{BUCKET_META[bucket].label}</div>
                    <div className="mt-0.5 text-[10px] text-slate-400 leading-tight">{BUCKET_META[bucket].hint}</div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="mt-3 w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              {!user
                ? 'Sign in to Lock Prediction'
                : submitting
                  ? 'Locking prediction…'
                  : `Lock "${selectedBucket}" for Over ${nextOver}`}
            </button>
          </>
        )}

        {error && (
          <p role="alert" className="mt-2.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="mt-2.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {success}
          </p>
        )}
      </div>

      {/* User prediction history */}
      <div className="rounded-xl border border-white/10 bg-[#0a1823]/70 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your Predictions</h3>
        {!user ? (
          <p className="mt-2 text-xs text-slate-500">Sign in to track your over-by-over picks and climb the leaderboard.</p>
        ) : predictions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No predictions yet. Pick the bucket for Over {nextOver} above!</p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {predictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-slate-950/50 px-3 py-2 text-xs tabular-nums"
              >
                <div>
                  <span className="font-semibold text-slate-100">
                    Inn {p.innings} · Over {p.over}
                  </span>
                  <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                    Pick: {p.bucket}
                  </span>
                </div>
                <div className="text-right">
                  {p.settled ? (
                    <span
                      className={`font-bold ${
                        p.points === 10 ? 'text-emerald-300' : p.points === 3 ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      +{p.points} pts ({p.actualRuns} runs)
                    </span>
                  ) : (
                    <span className="text-amber-300">Pending</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
