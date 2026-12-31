import { useEffect, useRef, useState } from 'react';

const LIVE_API_BASE =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://healpath-2.onrender.com' : '');

/**
 * Subscribes to the backend SSE stream (/api/events/display) for instant queue
 * and broadcast push invalidations, falling back silently to polling whenever
 * EventSource is unsupported, offline, or disconnected.
 */
export function useQueueEvents({ onQueueUpdate, onBroadcastUpdate, onBedsUpdate, onPharmacyUpdate, onAmbulanceUpdate, enabled = true } = {}) {
  const [streamState, setStreamState] = useState('fallback'); // 'connecting' | 'connected' | 'fallback'
  const queueCbRef = useRef(onQueueUpdate);
  const bcCbRef = useRef(onBroadcastUpdate);
  const bedsCbRef = useRef(onBedsUpdate);
  const pharmCbRef = useRef(onPharmacyUpdate);
  const ambCbRef = useRef(onAmbulanceUpdate);
  queueCbRef.current = onQueueUpdate;
  bcCbRef.current = onBroadcastUpdate;
  bedsCbRef.current = onBedsUpdate;
  pharmCbRef.current = onPharmacyUpdate;
  ambCbRef.current = onAmbulanceUpdate;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof window.EventSource !== 'function') {
      setStreamState('fallback');
      return undefined;
    }

    let es = null;
    let debounceQueue = null;
    let debounceBc = null;
    let debounceBeds = null;
    let debouncePharm = null;
    let debounceAmb = null;
    let closed = false;

    const triggerQueue = () => {
      if (!queueCbRef.current) return;
      clearTimeout(debounceQueue);
      debounceQueue = setTimeout(() => {
        if (!closed) queueCbRef.current?.();
      }, 250);
    };

    const triggerBc = () => {
      if (!bcCbRef.current) return;
      clearTimeout(debounceBc);
      debounceBc = setTimeout(() => {
        if (!closed) bcCbRef.current?.();
      }, 250);
    };

    const triggerBeds = () => {
      if (!bedsCbRef.current) return;
      clearTimeout(debounceBeds);
      debounceBeds = setTimeout(() => {
        if (!closed) bedsCbRef.current?.();
      }, 250);
    };

    const triggerPharm = () => {
      if (!pharmCbRef.current) return;
      clearTimeout(debouncePharm);
      debouncePharm = setTimeout(() => {
        if (!closed) pharmCbRef.current?.();
      }, 250);
    };

    const triggerAmb = () => {
      if (!ambCbRef.current) return;
      clearTimeout(debounceAmb);
      debounceAmb = setTimeout(() => {
        if (!closed) ambCbRef.current?.();
      }, 250);
    };

    const connect = () => {
      if (closed || (typeof document !== 'undefined' && document.hidden)) return;
      setStreamState('connecting');
      try {
        es = new window.EventSource(`${LIVE_API_BASE}/api/events/display`);
        es.addEventListener('ready', () => {
          if (!closed) setStreamState('connected');
        });
        es.addEventListener('queue_updated', triggerQueue);
        es.addEventListener('broadcast_updated', () => {
          triggerBc();
          window.dispatchEvent(new CustomEvent('healpath-broadcasts-updated'));
        });
        es.addEventListener('beds_updated', triggerBeds);
        es.addEventListener('pharmacy_updated', triggerPharm);
        es.addEventListener('ambulance_updated', triggerAmb);
        es.onerror = () => {
          if (!closed) setStreamState('fallback');
        };
      } catch {
        if (!closed) setStreamState('fallback');
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        es?.close();
        es = null;
      } else if (!es) {
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      closed = true;
      clearTimeout(debounceQueue);
      clearTimeout(debounceBc);
      clearTimeout(debounceBeds);
      clearTimeout(debouncePharm);
      clearTimeout(debounceAmb);
      document.removeEventListener('visibilitychange', onVisibility);
      es?.close();
    };
  }, [enabled]);

  return streamState;
}
