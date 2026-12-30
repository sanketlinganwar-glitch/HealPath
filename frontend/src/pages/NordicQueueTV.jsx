import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, WifiOff, AlertCircle } from 'lucide-react';
import { usePolling } from '../hooks/usePolling';
import { useQueueEvents } from '../hooks/useQueueEvents';
import { useLanguage } from '../context/LanguageContext';
import { NordicTvHeader } from '../components/nordic-tv/NordicTvHeader';
import { NordicHeroServing } from '../components/nordic-tv/NordicHeroServing';
import { NordicRightBoard } from '../components/nordic-tv/NordicRightBoard';
import { NordicAnnouncementBar } from '../components/nordic-tv/NordicAnnouncementBar';
import {
  NORDIC_COPY,
  NORDIC_POLL_INTERVAL_MS,
  buildNordicQueueSnapshot,
  buildSpeechMessage,
  fetchNordicDisplayPayload,
  normalizeNordicDepartments,
} from '../components/nordic-tv/nordicTvData';
import '../styles/nordicQueueTv.css';

export function NordicQueueTV() {
  const { lang, setLang } = useLanguage();
  const copy = NORDIC_COPY[lang] || NORDIC_COPY.en;

  const [departments, setDepartments] = useState([]);
  const [dailyStats, setDailyStats] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting'); // connecting | live | error
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const [audioSupported, setAudioSupported] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [activeAnnouncement, setActiveAnnouncement] = useState(null);
  const [calledTokensSet, setCalledTokensSet] = useState(() => new Set());

  const initialLoadRef = useRef(true);
  const knownServingRef = useRef(new Set());
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const langRef = useRef(lang);
  langRef.current = lang;
  const speakQueueRef = useRef([]);
  const speakingRef = useRef(false);
  const timersRef = useRef(new Set());

  // Live clock (1s tick)
  useEffect(() => {
    const id = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Online / offline listeners
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Fullscreen listener
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Speech synthesis check & cleanup
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setAudioSupported(false);
      return undefined;
    }
    return () => {
      window.speechSynthesis.cancel();
      timersRef.current.forEach((tid) => clearTimeout(tid));
      timersRef.current.clear();
    };
  }, []);

  const pickVoice = useCallback((code) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const target = code === 'hi' ? 'hi-IN' : code === 'mr' ? 'mr-IN' : 'en-IN';
    return (
      voices.find((v) => v.lang.replace('_', '-') === target) ||
      (code === 'mr' ? voices.find((v) => v.lang.startsWith('hi')) : null) ||
      voices.find((v) => v.default) ||
      null
    );
  }, []);

  const drainSpeechQueue = useCallback(() => {
    if (!audioEnabledRef.current || speakingRef.current || speakQueueRef.current.length === 0) {
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const item = speakQueueRef.current.shift();
    if (!item) return;
    speakingRef.current = true;
    setActiveAnnouncement(item);

    const finish = () => {
      speakingRef.current = false;
      const clearId = setTimeout(() => {
        timersRef.current.delete(clearId);
        setActiveAnnouncement(null);
      }, 1800);
      timersRef.current.add(clearId);

      const nextId = setTimeout(() => {
        timersRef.current.delete(nextId);
        drainSpeechQueue();
      }, 650);
      timersRef.current.add(nextId);
    };

    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(buildSpeechMessage(item, langRef.current));
      utt.rate = 0.92;
      utt.lang = langRef.current === 'hi' ? 'hi-IN' : langRef.current === 'mr' ? 'mr-IN' : 'en-IN';
      const voice = pickVoice(langRef.current);
      if (voice) utt.voice = voice;
      utt.onend = finish;
      utt.onerror = finish;
      const failSafe = setTimeout(finish, 10000);
      timersRef.current.add(failSafe);
      window.speechSynthesis.speak(utt);
    } catch {
      finish();
    }
  }, [pickVoice]);

  const markCalledTokens = useCallback((newTokens) => {
    if (!newTokens.length) return;
    setCalledTokensSet((prev) => {
      const next = new Set(prev);
      newTokens.forEach((item) => next.add(item.tokenNumber));
      return next;
    });
    const tid = setTimeout(() => {
      timersRef.current.delete(tid);
      setCalledTokensSet((prev) => {
        const next = new Set(prev);
        newTokens.forEach((item) => next.delete(item.tokenNumber));
        return next;
      });
    }, 8000);
    timersRef.current.add(tid);
  }, []);

  const loadQueue = useCallback(
    async (manual = false) => {
      if (manual) setIsRefreshing(true);
      try {
        const payload = await fetchNordicDisplayPayload();
        const normalized = normalizeNordicDepartments(payload.departments);
        setDepartments(normalized);
        setDailyStats(
          payload.daily_stats && typeof payload.daily_stats.completed_total === 'number'
            ? payload.daily_stats
            : null
        );
        setConnectionState('live');
        setLastSyncedAt(new Date());

        const activeNow = [];
        normalized.forEach((dept) => {
          dept.nowServing.forEach((srv) => {
            activeNow.push({
              tokenNumber: srv.tokenNumber,
              doctorName: srv.doctorName,
              room: srv.room,
              departmentName: dept.name,
            });
          });
        });

        if (initialLoadRef.current) {
          activeNow.forEach((item) => knownServingRef.current.add(item.tokenNumber));
          initialLoadRef.current = false;
          return;
        }

        const fresh = activeNow.filter((item) => !knownServingRef.current.has(item.tokenNumber));
        fresh.forEach((item) => knownServingRef.current.add(item.tokenNumber));

        if (knownServingRef.current.size > 240) {
          const activeIds = new Set(activeNow.map((x) => x.tokenNumber));
          knownServingRef.current.forEach((id) => {
            if (!activeIds.has(id)) knownServingRef.current.delete(id);
          });
        }

        if (fresh.length > 0) {
          markCalledTokens(fresh);
          const idx = activeNow.findIndex((x) => x.tokenNumber === fresh[fresh.length - 1].tokenNumber);
          if (idx >= 0) setActiveIndex(idx);
          if (audioEnabledRef.current) {
            fresh.forEach((item) => speakQueueRef.current.push(item));
            drainSpeechQueue();
          }
        }
      } catch {
        setConnectionState('error');
      } finally {
        if (manual) setIsRefreshing(false);
      }
    },
    [drainSpeechQueue, markCalledTokens]
  );

  const sseState = useQueueEvents({
    onQueueUpdate: () => loadQueue(false),
    enabled: isOnline,
  });

  // Safety-net polling: 15s reconciliation when SSE push is live, 5s fallback otherwise
  usePolling(
    () => loadQueue(false),
    sseState === 'connected' ? 15000 : NORDIC_POLL_INTERVAL_MS
  );

  const snapshot = useMemo(
    () => buildNordicQueueSnapshot(departments, calledTokensSet),
    [departments, calledTokensSet]
  );

  // Keep active index bounded and gently cycle concurrent active tokens
  useEffect(() => {
    if (snapshot.allServing.length === 0) {
      setActiveIndex(0);
      return undefined;
    }
    if (activeIndex >= snapshot.allServing.length) {
      setActiveIndex(0);
    }
    if (snapshot.allServing.length <= 1 || activeAnnouncement) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    const id = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % snapshot.allServing.length);
    }, 10000);
    return () => clearInterval(id);
  }, [snapshot.allServing.length, activeIndex, activeAnnouncement]);

  const spotlight =
    activeAnnouncement || snapshot.allServing[activeIndex] || snapshot.allServing[0] || null;

  const toggleAudio = () => {
    if (!audioSupported) return;
    if (audioEnabled) {
      setAudioEnabled(false);
      window.speechSynthesis?.cancel();
      speakQueueRef.current = [];
      speakingRef.current = false;
      setActiveAnnouncement(null);
    } else {
      setAudioEnabled(true);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      /* Browser policy may decline fullscreen */
    }
  };

  const hasData = departments.length > 0;
  const showFullError = (!isOnline || connectionState === 'error') && !hasData;
  const showReconnectBar = (!isOnline || connectionState === 'error') && hasData;

  return (
    <div className="ntv-root">
      <NordicTvHeader
        copy={copy}
        currentTime={currentTime}
        connectionState={connectionState}
        lastSyncedAt={lastSyncedAt}
        isOnline={isOnline}
        lang={lang}
        setLang={setLang}
        audioSupported={audioSupported}
        audioEnabled={audioEnabled}
        onToggleAudio={toggleAudio}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
      />

      {showReconnectBar && (
        <div role="alert" className="ntv-reconnect-bar">
          <div className="ntv-frame ntv-reconnect-inner">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertCircle size={15} aria-hidden="true" />
              <span>
                {copy.offlineSub}
                {lastSyncedAt
                  ? ` (${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
                  : ''}
              </span>
            </span>
            <button type="button" onClick={() => loadQueue(true)} className="ntv-btn-retry">
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{copy.retry}</span>
            </button>
          </div>
        </div>
      )}

      <main className="ntv-main">
        {connectionState === 'connecting' && !hasData ? (
          <div className="ntv-state-screen">
            <div className="ntv-state-card">
              <RefreshCw size={28} className="animate-spin" style={{ color: '#26352d' }} aria-hidden="true" />
              <h2 className="ntv-state-title">{copy.connecting}</h2>
              <p className="ntv-state-text">{copy.connectingSub}</p>
            </div>
          </div>
        ) : showFullError ? (
          <div className="ntv-state-screen">
            <div className="ntv-state-card ntv-state-card--error">
              <WifiOff size={30} style={{ color: '#9f3e34' }} aria-hidden="true" />
              <h2 className="ntv-state-title">{copy.offlineTitle}</h2>
              <p className="ntv-state-text">{copy.offlineSub}</p>
              <button type="button" onClick={() => loadQueue(true)} className="ntv-btn-retry">
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{copy.retry}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="ntv-frame ntv-grid">
            <NordicHeroServing
              copy={copy}
              spotlight={spotlight}
              allServing={snapshot.allServing}
              activeIndex={Math.min(activeIndex, Math.max(0, snapshot.allServing.length - 1))}
              onSelectIndex={setActiveIndex}
              isAnnouncing={Boolean(activeAnnouncement)}
            />

            <NordicRightBoard
              copy={copy}
              departments={departments}
              dailyStats={dailyStats}
              nextPatient={snapshot.nextPatient}
              totalWaiting={snapshot.totalWaiting}
              queueRail={snapshot.queueRail}
              calledTokensSet={calledTokensSet}
            />
          </div>
        )}
      </main>

      <NordicAnnouncementBar lang={lang} onSelectLang={setLang} />
    </div>
  );
}
