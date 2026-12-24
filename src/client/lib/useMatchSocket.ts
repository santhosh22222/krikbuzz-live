import { useEffect, useRef, useState } from 'react';
import { ServerWsMessage } from '../../shared/types';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  enabled: boolean;
  onEvent: (event: ServerWsMessage) => void;
}

/**
 * Reconnecting WebSocket hook that tracks the highest received `seq` and always reconnects
 * with `/ws?matchId=<id>&since=<lastSeq>` so zero balls are ever missed across network drops.
 */
export function useMatchSocket({ matchId, initialSeq, enabled, onEvent }: UseMatchSocketOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [replayedCount, setReplayedCount] = useState(0);
  const [instanceId, setInstanceId] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(initialSeq);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  // Keep lastSeq synced forward when initial hydration finishes
  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
    }
  }, [initialSeq]);

  // Reset tracked seq when switching matches
  useEffect(() => {
    lastSeqRef.current = initialSeq;
  }, [matchId]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

      socket = new WebSocket(url);

      socket.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setStatus('live');
        pingTimer = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20_000);
      };

      socket.onmessage = (evt) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(evt.data)) as ServerWsMessage;
          if (msg.type === 'connected') {
            setInstanceId(msg.instanceId);
            if (msg.replayedCount > 0) setReplayedCount(msg.replayedCount);
          } else if (msg.type === 'replay_complete') {
            if (msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
            }
            if (msg.replayedCount > 0) {
              setReplayedCount(msg.replayedCount);
              window.setTimeout(() => setReplayedCount(0), 4000);
            }
          } else if (msg.type === 'ball') {
            if (msg.seq > lastSeqRef.current) {
              lastSeqRef.current = msg.seq;
            }
          } else if (msg.type === 'match_reset') {
            lastSeqRef.current = msg.lastSeq;
          }
          onEventRef.current(msg);
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (cancelled) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(8000, 600 * Math.pow(1.6, attempt));
        retryTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    const handleOnline = () => {
      if (cancelled) return;
      attempt = 1;
      connect();
    };
    const handleOffline = () => {
      if (cancelled) return;
      setStatus('offline');
      socket?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      socket?.close();
    };
  }, [matchId, enabled]);

  return {
    status,
    replayedCount,
    instanceId,
    resetSeq: () => {
      lastSeqRef.current = 0;
    },
  };
}
