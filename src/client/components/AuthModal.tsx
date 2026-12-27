import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { UserPublic } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: UserPublic) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(opts: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }): void;
          renderButton(
            parent: HTMLElement,
            options: {
              theme?: string;
              size?: string;
              width?: number;
              text?: string;
              shape?: string;
              logo_alignment?: string;
            }
          ): void;
        };
      };
    };
  }
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const renderedForRef = useRef<string | null>(null);
  // Keep latest callbacks in refs so live WebSocket score ticks NEVER re-render the Google iframe
  const onAuthenticatedRef = useRef(onAuthenticated);
  const onCloseRef = useRef(onClose);
  onAuthenticatedRef.current = onAuthenticated;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      renderedForRef.current = null;
      return;
    }
    let active = true;
    api
      .authConfig()
      .then((cfg) => {
        if (active) setGoogleClientId(cfg.googleClientId);
      })
      .catch(() => {
        if (active) setGoogleClientId(null);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !googleClientId || !googleBtnRef.current) return;
    if (renderedForRef.current === googleClientId) return;

    const initButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      if (renderedForRef.current === googleClientId) return;
      renderedForRef.current = googleClientId;

      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (!response.credential) {
            setError('Google sign-in did not return a credential.');
            return;
          }
          setError(null);
          setLoading(true);
          try {
            const res = await api.googleLogin(response.credential);
            onAuthenticatedRef.current(res.token, res.user);
            onCloseRef.current();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Google sign-in failed.');
          } finally {
            setLoading(false);
          }
        },
      });

      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_blue',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'rectangular',
        logo_alignment: 'left',
      });
    };

    if (window.google?.accounts?.id) {
      initButton();
      return;
    }

    const existing = document.getElementById('google-gsi-script');
    if (existing) {
      existing.addEventListener('load', initButton);
      return () => existing.removeEventListener('load', initButton);
    }

    const script = document.createElement('script');
    script.id = 'google-gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initButton;
    document.head.appendChild(script);
  }, [open, googleClientId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ name, email, password })
          : await api.login({ email, password });
      onAuthenticatedRef.current(res.token, res.user);
      setName('');
      setEmail('');
      setPassword('');
      onCloseRef.current();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#232f42] bg-[#141b26] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="auth-modal-title" className="text-base font-bold text-white">
            {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create a fan account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 rounded-xl border border-[#232f42] bg-[#101622] p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-1.5 transition cursor-pointer ${
              mode === 'login' ? 'bg-[#2f80ed] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-lg py-1.5 transition cursor-pointer ${
              mode === 'signup' ? 'bg-[#2f80ed] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Sign up
          </button>
        </div>

        {/* Official Google Sign-In Button (rendered once, zero flicker, clean rounded corners) */}
        {googleClientId && (
          <div className="mt-4 space-y-3">
            <div className="flex justify-center">
              <div
                ref={googleBtnRef}
                style={{ colorScheme: 'light' }}
                className="overflow-hidden rounded-lg min-h-[40px] w-[320px] max-w-full flex items-center justify-center bg-[#1a73e8]"
              />
            </div>
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
              <span className="h-px flex-1 bg-[#232f42]" />
              <span>or with email</span>
              <span className="h-px flex-1 bg-[#232f42]" />
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav"
                className="w-full rounded-xl border border-[#2a384e] bg-[#101622] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full rounded-xl border border-[#2a384e] bg-[#101622] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-[#2a384e] bg-[#101622] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#2f80ed] py-2.5 text-sm font-bold text-white transition hover:bg-sky-500 disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
