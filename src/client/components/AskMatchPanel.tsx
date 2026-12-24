import { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, ShieldQuestion, Sparkles } from 'lucide-react';
import { AskResponse } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QaTurn {
  id: string;
  question: string;
  response: AskResponse;
}

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the current run rate?',
  'How many sixes so far?',
  'What is the weather forecast?',
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaTurn[]>([]);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const SpeechCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionLike)
          | undefined
      : undefined;

  const submitQuestion = async (rawQ: string) => {
    const trimmed = rawQ.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [{ id: `${Date.now()}`, question: trimmed, response }, ...prev.slice(0, 14)]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to query match data.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!SpeechCtor) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechCtor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#0a1823]/90 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            Ask the Match
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Strictly grounded in stored balls — never invents stats, refuses what data can’t answer.
          </p>
        </div>
        {SpeechCtor && (
          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Voice ready
          </span>
        )}
      </div>

      {/* Quick chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(q)}
            className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-400/40 hover:text-emerald-200 transition cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input row with optional voice mic (Bonus) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder="Ask e.g. Who is the top scorer?"
          className="flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/40"
        />
        {SpeechCtor && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
            title={listening ? 'Listening… click to stop' : 'Voice Ask the Match'}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              listening
                ? 'border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse'
                : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {loading && (
        <p className="text-xs text-slate-400 animate-pulse">Checking stored ball-by-ball records…</p>
      )}

      {history.length === 0 && !loading ? (
        <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-slate-500">
          Tap a suggestion above, type a question, or use the mic to query verified live stats.
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
          {history.map((turn) => (
            <article
              key={turn.id}
              className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                turn.response.refused
                  ? 'border-amber-400/25 bg-amber-500/5'
                  : 'border-emerald-400/25 bg-slate-950/60'
              }`}
            >
              <div className="font-semibold text-slate-300">Q: {turn.question}</div>
              <p className="text-slate-100 leading-relaxed">{turn.response.answer}</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-slate-400">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                    turn.response.refused
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {turn.response.refused ? (
                    <>
                      <ShieldQuestion className="h-3 w-3" /> Refused (out of data scope)
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3 w-3" /> Grounded · seq #{turn.response.seq}
                    </>
                  )}
                </span>
                <span>{turn.response.source === 'llm' ? 'LLM + numeric guard' : 'Fact engine'}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
