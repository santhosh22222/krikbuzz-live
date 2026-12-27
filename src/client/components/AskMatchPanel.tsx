import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, ShieldQuestion, Sparkles, Volume2 } from 'lucide-react';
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

interface SpeechResultItemLike {
  isFinal: boolean;
  [index: number]: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechResultItemLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

function describeSpeechError(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission blocked. Click the lock icon in your browser address bar and allow Microphone.';
    case 'audio-capture':
      return 'No microphone detected on this device. Plug in or enable a mic and try again.';
    case 'no-speech':
      return 'No speech heard. Tap the mic and speak closer to your microphone.';
    case 'network':
      return 'Voice recognition needs an active internet connection. Please retry.';
    case 'aborted':
      return '';
    default:
      return 'Voice input stopped unexpectedly. Please tap the mic and try again.';
  }
}

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [history, setHistory] = useState<QaTurn[]>([]);
  const [listening, setListening] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const submittedForSessionRef = useRef(false);
  const lastTranscriptRef = useRef('');

  const SpeechCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionLike)
          | undefined
      : undefined;

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const submitQuestion = async (rawQ: string) => {
    const trimmed = rawQ.trim();
    if (!trimmed) return;
    setError(null);
    setVoiceStatus(null);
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

  const speakAnswer = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-IN';
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
    setVoiceStatus(null);
  };

  const toggleVoice = () => {
    if (!SpeechCtor) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    if (listening) {
      stopListening();
      return;
    }

    setError(null);
    setVoiceStatus('Listening… speak your question now');
    submittedForSessionRef.current = false;
    lastTranscriptRef.current = '';

    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }

    const rec = new SpeechCtor();
    rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
      setVoiceStatus('Listening… speak your question now');
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalText = '';

      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const text = res?.[0]?.transcript ?? '';
        if (res?.isFinal) {
          finalText += text;
        } else {
          interim += text;
        }
      }

      const combined = (finalText || interim).trim();
      if (combined) {
        lastTranscriptRef.current = combined;
        setQuestion(combined);
        setVoiceStatus(finalText ? 'Got it! Asking the match…' : `Hearing: "${combined}"`);
      }

      if (finalText.trim() && !submittedForSessionRef.current) {
        submittedForSessionRef.current = true;
        try {
          rec.stop();
        } catch {
          // ignore
        }
        void submitQuestion(finalText.trim());
      }
    };

    rec.onerror = (event) => {
      setListening(false);
      setVoiceStatus(null);
      const msg = describeSpeechError(event?.error);
      if (msg) setError(msg);
    };

    rec.onend = () => {
      setListening(false);
      // Fallback: if browser ended with a captured transcript but never flagged isFinal
      if (!submittedForSessionRef.current && lastTranscriptRef.current.trim()) {
        submittedForSessionRef.current = true;
        const text = lastTranscriptRef.current.trim();
        lastTranscriptRef.current = '';
        void submitQuestion(text);
      } else {
        setVoiceStatus(null);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
      setVoiceStatus(null);
      setError('Could not start microphone. Please refresh the page and allow microphone access.');
    }
  };

  return (
    <div className="rounded-2xl border border-[#232f42] bg-[#141b26] p-4 space-y-3">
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
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              listening
                ? 'border-rose-400/50 bg-rose-500/15 text-rose-300 animate-pulse'
                : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {listening ? 'Listening…' : 'Voice ready'}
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

      {/* Input row with voice mic (Bonus) */}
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
          placeholder={listening ? 'Speak now…' : 'Ask e.g. Who is the top scorer?'}
          className="flex-1 rounded-xl border border-[#2a384e] bg-[#101622] px-3 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none focus:ring-1 focus:ring-sky-400/40"
        />
        {SpeechCtor && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
            aria-pressed={listening}
            title={listening ? 'Listening… click to stop' : 'Voice Ask the Match'}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              listening
                ? 'border-rose-400 bg-rose-500/25 text-rose-200 animate-pulse'
                : 'border-[#2a384e] bg-[#1a2433] text-slate-200 hover:bg-[#243247]'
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

      {voiceStatus && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200"
        >
          {voiceStatus}
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {loading && (
        <p className="text-xs text-slate-400 animate-pulse">Checking stored ball-by-ball records…</p>
      )}

      {history.length === 0 && !loading ? (
        <div className="rounded-xl border border-dashed border-[#2a384e] p-5 text-center text-xs text-slate-500">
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
                  : 'border-emerald-400/25 bg-[#101622]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-slate-300">Q: {turn.question}</div>
                {typeof window !== 'undefined' && 'speechSynthesis' in window && (
                  <button
                    type="button"
                    onClick={() => speakAnswer(turn.response.answer)}
                    aria-label="Read answer aloud"
                    title="Read answer aloud"
                    className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-sky-300 cursor-pointer shrink-0"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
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
