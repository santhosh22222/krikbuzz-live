import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { ChatMessage, UserPublic } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: UserPublic | null;
  onRequireAuth: () => void;
}

export function ChatPanel({ matchId, messages, user, onRequireAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ message: string; isModeration: boolean } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setSending(true);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          message: err.message,
          isModeration: err.status === 422,
        });
      } else {
        setError({ message: 'Failed to send message.', isModeration: false });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col rounded-xl border border-white/10 bg-[#0a1823]/90 overflow-hidden h-[460px]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          Fan Chat
        </h2>
        <span className="text-[10px] text-slate-400">AI-moderated · 5 msgs / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2" role="log" aria-live="polite" aria-label="Fan chat messages">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center p-6">
            <p className="text-xs text-slate-500">
              No messages yet. Start the stadium banter — keep it respectful!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user?.id === msg.userId;
            return (
              <div
                key={msg.id}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMine
                    ? 'ml-6 border-emerald-400/25 bg-emerald-500/10'
                    : 'mr-6 border-white/5 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    {msg.userName}
                    {msg.role === 'admin' && (
                      <span className="rounded bg-amber-400/20 px-1.5 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-slate-200 break-words leading-relaxed">{msg.text}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            error.isModeration
              ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
              : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error.message}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="border-t border-white/10 p-2.5 flex items-center gap-2">
        <label htmlFor="fan-chat-input" className="sr-only">
          Send a chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
          placeholder={user ? 'Say something to the crowd…' : 'Sign in to join fan chat…'}
          onFocus={() => {
            if (!user) onRequireAuth();
          }}
          className="flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/40"
        />
        <button
          type="submit"
          disabled={sending || (user !== null && !text.trim())}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
