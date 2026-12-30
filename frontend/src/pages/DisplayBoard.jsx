import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Volume2,
  VolumeX,
  Globe,
  Home,
  Wifi,
  WifiOff,
  RefreshCw,
  Maximize2,
  Minimize2,
  DoorOpen,
  Clock,
  Users,
  Stethoscope,
  Megaphone,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { usePolling } from '../hooks/usePolling';
import { useQueueEvents } from '../hooks/useQueueEvents';
import { useLanguage } from '../context/LanguageContext';
import { fetchActiveBroadcasts } from '../api/client';

const POLL_INTERVAL_MS = 5000;
const REQUEST_TIMEOUT_MS = 10000;
const LIVE_API_BASE =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://healpath-2.onrender.com' : '');

/**
 * Fetches live /api/display data directly without silent fake-data fallback,
 * so the TV board reports honest connecting/live/error status during outages.
 */
async function fetchLiveDisplayPayload() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${LIVE_API_BASE}/api/display`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.departments)) {
      throw new Error('Malformed display payload');
    }
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Normalizes and deduplicates backend /api/display payloads so duplicate
 * or stale tokens never appear across departments or inside Next/Waiting lists.
 */
function normalizeDisplayDepartments(rawDepartments) {
  if (!Array.isArray(rawDepartments)) return [];

  const seenDepts = new Set();
  const normalized = [];

  for (const dept of rawDepartments) {
    if (!dept || dept.department_id == null) continue;
    const deptKey = String(dept.department_id);
    if (seenDepts.has(deptKey)) continue;
    seenDepts.add(deptKey);

    const seenServing = new Set();
    const nowServing = [];
    if (Array.isArray(dept.now_serving)) {
      for (const srv of dept.now_serving) {
        const tok = String(srv?.token_number || '').trim();
        if (!tok || seenServing.has(tok)) continue;
        seenServing.add(tok);
        nowServing.push({
          token_number: tok,
          doctor_name: srv?.doctor_name ? String(srv.doctor_name).trim() : null,
          room: srv?.room ? String(srv.room).trim() : null,
        });
      }
    }

    const seenNext = new Set();
    const nextUp = [];
    if (Array.isArray(dept.next_up)) {
      for (const rawTok of dept.next_up) {
        const tok = String(rawTok || '').trim();
        if (!tok || seenServing.has(tok) || seenNext.has(tok)) continue;
        seenNext.add(tok);
        nextUp.push(tok);
      }
    }

    const waitingCount =
      typeof dept.waiting_count === 'number' && dept.waiting_count >= 0
        ? dept.waiting_count
        : nextUp.length;

    const estWaitMin =
      typeof dept.est_wait_min === 'number' && dept.est_wait_min > 0 ? dept.est_wait_min : null;

    const waitRange =
      Array.isArray(dept.wait_time_range_min) &&
      dept.wait_time_range_min.length === 2 &&
      typeof dept.wait_time_range_min[0] === 'number' &&
      typeof dept.wait_time_range_min[1] === 'number' &&
      dept.wait_time_range_min[1] > 0
        ? dept.wait_time_range_min
        : null;

    const completedCount =
      typeof dept.completed_count === 'number' && dept.completed_count >= 0
        ? dept.completed_count
        : null;

    const activeDoctorsCount =
      typeof dept.active_doctors_count === 'number' && dept.active_doctors_count >= 0
        ? dept.active_doctors_count
        : null;

    normalized.push({
      department_id: dept.department_id,
      department_name: String(dept.department_name || 'OPD Department').trim(),
      now_serving: nowServing,
      next_up: nextUp,
      waiting_count: waitingCount,
      completed_count: completedCount,
      active_doctors_count: activeDoctorsCount,
      est_wait_min: estWaitMin,
      wait_time_range_min: waitRange,
    });
  }

  // Pin departments to consistent physical screen slots across live updates
  normalized.sort((a, b) => {
    const aNum = Number(a.department_id);
    const bNum = Number(b.department_id);
    if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) {
      return aNum - bNum;
    }
    return String(a.department_id).localeCompare(String(b.department_id));
  });

  return normalized;
}

/**
 * Formats an honest wait-time string ONLY when backend telemetry provides positive values.
 */
function formatWaitLabel(dept, waitWord) {
  if (!dept || !dept.est_wait_min) return null;
  if (dept.waiting_count === 0 && dept.now_serving.length === 0) return null;
  const rangePart = dept.wait_time_range_min
    ? ` (${dept.wait_time_range_min[0]}–${dept.wait_time_range_min[1]}m)`
    : '';
  return `${waitWord ? '~' : ''}${dept.est_wait_min}m${rangePart}`;
}

export function DisplayBoard() {
  // Honest connection state: never seed fake tokens as live hospital data
  const [displayData, setDisplayData] = useState([]);
  const [dailyStats, setDailyStats] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting'); // 'connecting' | 'live' | 'error'
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [activeAnnouncement, setActiveAnnouncement] = useState(null);
  const [spotlightOverride, setSpotlightOverride] = useState(null);
  const [recentlyCalledTokens, setRecentlyCalledTokens] = useState(() => new Set());
  const [audioSupported, setAudioSupported] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveBroadcasts, setLiveBroadcasts] = useState([]);

  useEffect(() => {
    let active = true;
    const loadAlerts = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const list = await fetchActiveBroadcasts({ timeoutMs: 8000 });
      if (active) setLiveBroadcasts(list);
    };
    loadAlerts();
    const id = setInterval(loadAlerts, 20000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const { lang, setLang, t } = useLanguage();

  // Refs for stable speech synthesis & deduplication across 5s polls
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const langRef = useRef(lang);
  langRef.current = lang;

  const initialLoadRef = useRef(true);
  const knownServingTokensRef = useRef(new Set());
  const announcementQueueRef = useRef([]);
  const isSpeakingRef = useRef(false);
  const activeUtteranceRef = useRef(null);
  const speechTimeoutRef = useRef(null);
  const pendingTimersRef = useRef(new Set());

  // Speech availability check + cleanup
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setAudioSupported(false);
      return;
    }

    const loadVoices = () => {
      window.speechSynthesis.getVoices();
    };
    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.onvoiceschanged === loadVoices) {
          window.speechSynthesis.onvoiceschanged = null;
        }
      }
      if (speechTimeoutRef.current) clearTimeout(speechTimeoutRef.current);
      pendingTimersRef.current.forEach((tid) => clearTimeout(tid));
      pendingTimersRef.current.clear();
    };
  }, []);

  // Track Fullscreen API state
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Live clock (1s tick)
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const toggleFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      /* Browser may block fullscreen outside user gesture or kiosk policy */
    }
  };

  // Voice lookup helper for Indian locales
  const getVoiceForLanguage = useCallback((currentLang) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;

    let targetLocale = 'en-IN';
    if (currentLang === 'hi') targetLocale = 'hi-IN';
    if (currentLang === 'mr') targetLocale = 'mr-IN';

    let match = voices.find(
      (v) => v.lang === targetLocale || v.lang.replace('_', '-') === targetLocale
    );
    if (match) return match;

    if (currentLang === 'mr') {
      match = voices.find((v) => v.lang.startsWith('hi'));
      if (match) return match;
    }

    const prefix = currentLang === 'mr' ? 'hi' : currentLang;
    match = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (match) return match;

    return voices.find((v) => v.default) || voices[0] || null;
  }, []);

  // Privacy-safe announcement phrasing: token number, doctor, and room only (no patient names)
  const buildAnnouncementText = useCallback((item, currentLang) => {
    const { tokenNumber, doctorName, room } = item;

    if (currentLang === 'hi') {
      let msg = `टोकन नंबर ${tokenNumber}. `;
      if (doctorName && room) msg += `कृपया ${room} में ${doctorName} के पास जाएं।`;
      else if (room) msg += `कृपया ${room} में जाएं।`;
      else if (doctorName) msg += `कृपया ${doctorName} के परामर्श कक्ष में जाएं।`;
      else msg += `कृपया अपने परामर्श कक्ष में जाएं।`;
      return msg;
    }

    if (currentLang === 'mr') {
      let msg = `टोकन क्रमांक ${tokenNumber}. `;
      if (doctorName && room) msg += `कृपया ${room} मध्ये ${doctorName} यांच्याकडे जावे.`;
      else if (room) msg += `कृपया ${room} मध्ये जावे.`;
      else if (doctorName) msg += `कृपया ${doctorName} यांच्या तपासणी कक्षात जावे.`;
      else msg += `कृपया आपल्या तपासणी कक्षात जावे.`;
      return msg;
    }

    let msg = `Token number ${tokenNumber}. `;
    if (doctorName && room) msg += `Please proceed to ${doctorName} in ${room}.`;
    else if (room) msg += `Please proceed to ${room}.`;
    else if (doctorName) msg += `Please proceed to ${doctorName}.`;
    else msg += `Please proceed to your consultation room.`;
    return msg;
  }, []);

  // Sequential voice announcement queue
  const processQueue = useCallback(() => {
    if (!audioEnabledRef.current) return;
    if (isSpeakingRef.current) return;
    if (announcementQueueRef.current.length === 0) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const item = announcementQueueRef.current.shift();
    if (!item) return;

    isSpeakingRef.current = true;
    setActiveAnnouncement(item);

    try {
      window.speechSynthesis.cancel();
      const text = buildAnnouncementText(item, langRef.current);
      const utterance = new SpeechSynthesisUtterance(text);
      activeUtteranceRef.current = utterance;

      utterance.rate = 0.9;
      utterance.pitch = 1.0;

      const voice = getVoiceForLanguage(langRef.current);
      if (voice) utterance.voice = voice;
      utterance.lang =
        langRef.current === 'hi' ? 'hi-IN' : langRef.current === 'mr' ? 'mr-IN' : 'en-IN';

      const finishSpeech = () => {
        if (speechTimeoutRef.current) {
          clearTimeout(speechTimeoutRef.current);
          speechTimeoutRef.current = null;
        }
        activeUtteranceRef.current = null;
        isSpeakingRef.current = false;

        const clearAnnounceTimer = setTimeout(() => {
          pendingTimersRef.current.delete(clearAnnounceTimer);
          setActiveAnnouncement(null);
        }, 1800);
        pendingTimersRef.current.add(clearAnnounceTimer);

        const nextQueueTimer = setTimeout(() => {
          pendingTimersRef.current.delete(nextQueueTimer);
          processQueue();
        }, 650);
        pendingTimersRef.current.add(nextQueueTimer);
      };

      utterance.onend = finishSpeech;
      utterance.onerror = () => finishSpeech();

      speechTimeoutRef.current = setTimeout(() => {
        finishSpeech();
      }, 10000);

      window.speechSynthesis.speak(utterance);
    } catch {
      isSpeakingRef.current = false;
      setActiveAnnouncement(null);
    }
  }, [buildAnnouncementText, getVoiceForLanguage]);

  // Schedule subtle visual highlight when a new token is called
  const triggerHighlightForTokens = useCallback((newTokens) => {
    if (!newTokens.length) return;

    setSpotlightOverride(newTokens[newTokens.length - 1]);
    setRecentlyCalledTokens((prev) => {
      const next = new Set(prev);
      newTokens.forEach((tItem) => next.add(tItem.tokenNumber));
      return next;
    });

    const timerId = setTimeout(() => {
      pendingTimersRef.current.delete(timerId);
      setRecentlyCalledTokens((prev) => {
        const next = new Set(prev);
        newTokens.forEach((tItem) => next.delete(tItem.tokenNumber));
        return next;
      });
    }, 6000);
    pendingTimersRef.current.add(timerId);
  }, []);

  // Live backend display fetcher (direct /api/display read — zero silent fake fallback)
  const fetchDisplay = useCallback(async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    try {
      const res = await fetchLiveDisplayPayload();
      const departments = normalizeDisplayDepartments(res.departments);
      setDisplayData(departments);
      setDailyStats(
        res.daily_stats && typeof res.daily_stats.completed_total === 'number'
          ? res.daily_stats
          : null
      );
      setConnectionState('live');
      setErrorMessage('');
      setLastSyncedAt(new Date());

      const currentServingList = [];
      departments.forEach((dept) => {
        dept.now_serving.forEach((srv) => {
          currentServingList.push({
            tokenNumber: srv.token_number,
            doctorName: srv.doctor_name,
            room: srv.room,
            departmentName: dept.department_name,
            departmentId: dept.department_id,
          });
        });
      });

      // Keep spotlight synced if the highlighted token finished consultation
      setSpotlightOverride((prev) => {
        if (!prev) return null;
        const stillServing = currentServingList.find((s) => s.tokenNumber === prev.tokenNumber);
        return stillServing || null;
      });

      if (initialLoadRef.current) {
        currentServingList.forEach((srv) => knownServingTokensRef.current.add(srv.tokenNumber));
        initialLoadRef.current = false;
        return;
      }

      const newTokens = [];
      currentServingList.forEach((srv) => {
        if (!knownServingTokensRef.current.has(srv.tokenNumber)) {
          knownServingTokensRef.current.add(srv.tokenNumber);
          newTokens.push(srv);
        }
      });

      // Bound known token set to avoid unbounded growth during multi-day TV uptime
      if (knownServingTokensRef.current.size > 200) {
        const activeNums = new Set(currentServingList.map((s) => s.tokenNumber));
        knownServingTokensRef.current.forEach((tok) => {
          if (!activeNums.has(tok)) knownServingTokensRef.current.delete(tok);
        });
      }

      if (newTokens.length > 0) {
        triggerHighlightForTokens(newTokens);
        if (audioEnabledRef.current) {
          newTokens.forEach((tok) => announcementQueueRef.current.push(tok));
          processQueue();
        }
      }
    } catch {
      setConnectionState('error');
      setErrorMessage('Unable to reach live OPD queue server. Retrying automatically every 5 seconds.');
    } finally {
      if (isManual) setIsRefreshing(false);
    }
  }, [processQueue, triggerHighlightForTokens]);

  const sseState = useQueueEvents({
    onQueueUpdate: () => fetchDisplay(false),
    enabled: true,
  });

  // Safety-net polling: 15s reconciliation when SSE push is live, 5s fallback otherwise
  usePolling(() => fetchDisplay(false), sseState === 'connected' ? 15000 : POLL_INTERVAL_MS);

  // Audio unlock & toggle
  const toggleAudio = () => {
    if (!audioSupported) return;
    if (!audioEnabled) {
      setAudioEnabled(true);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const unlockPhrases = {
            en: 'Voice announcements enabled',
            hi: 'आवाज घोषणाएं चालू कर दी गई हैं',
            mr: 'ध्वनी घोषणा सुरू करण्यात आल्या आहेत',
          };
          const utterance = new SpeechSynthesisUtterance(unlockPhrases[lang] || unlockPhrases.en);
          utterance.rate = 1.0;
          utterance.volume = 0.6;
          const voice = getVoiceForLanguage(lang);
          if (voice) utterance.voice = voice;
          window.speechSynthesis.speak(utterance);
        } catch {
          /* ignore unlock warning */
        }
      }
    } else {
      setAudioEnabled(false);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      announcementQueueRef.current = [];
      isSpeakingRef.current = false;
      setActiveAnnouncement(null);
    }
  };

  // Derive Spotlight token (active announcement -> latest called -> first currently serving)
  const allServing = useMemo(() => {
    const list = [];
    const seen = new Set();
    displayData.forEach((dept) => {
      dept.now_serving.forEach((srv) => {
        if (seen.has(srv.token_number)) return;
        seen.add(srv.token_number);
        list.push({
          tokenNumber: srv.token_number,
          doctorName: srv.doctor_name,
          room: srv.room,
          departmentName: dept.department_name,
          departmentId: dept.department_id,
        });
      });
    });
    return list;
  }, [displayData]);

  const spotlight = activeAnnouncement || spotlightOverride || allServing[0] || null;
  const secondaryServing = spotlight
    ? allServing.filter((item) => item.tokenNumber !== spotlight.tokenNumber)
    : [];

  // Derive deduplicated Next Patients list (interleaved fairly across departments)
  const upcomingQueue = useMemo(() => {
    const activeSet = new Set(allServing.map((s) => s.tokenNumber));
    const seen = new Set();
    const result = [];
    let round = 0;
    const maxRounds = 5;

    while (round < maxRounds && result.length < 8) {
      let addedInRound = false;
      for (const dept of displayData) {
        const tok = dept.next_up[round];
        if (!tok) continue;
        addedInRound = true;
        if (activeSet.has(tok) || seen.has(tok)) continue;
        seen.add(tok);
        result.push({
          tokenNumber: tok,
          departmentName: dept.department_name,
          departmentCode: dept.department_name.charAt(0).toUpperCase(),
          isNext: result.length === 0 || round === 0,
        });
        if (result.length >= 8) break;
      }
      if (!addedInRound) break;
      round += 1;
    }
    return result;
  }, [displayData, allServing]);

  const totalWaiting = useMemo(
    () => displayData.reduce((sum, dept) => sum + (dept.waiting_count || 0), 0),
    [displayData]
  );

  // Scoped lightweight motion & responsive TV layout CSS (respects prefers-reduced-motion)
  const tvStyles = `
    .hp-tv-shell {
      min-height: 100vh;
      overflow-x: hidden;
    }
    .hp-tv-container {
      width: 100%;
      max-width: 2240px;
      margin-left: auto;
      margin-right: auto;
    }
    .hp-tv-hero-token {
      font-size: clamp(3.75rem, 7vw, 8.75rem);
      line-height: 0.96;
    }
    .hp-tv-dept-token {
      font-size: clamp(1.9rem, 2.5vw, 3.25rem);
      line-height: 1;
    }
    .hp-tv-room-val {
      font-size: clamp(1.5rem, 2.2vw, 2.75rem);
      line-height: 1.1;
    }
    @media (min-width: 1440px) and (min-height: 900px) {
      .hp-tv-shell {
        height: 100vh;
        overflow: hidden;
      }
      .hp-tv-top-row {
        flex: 1.15 1 0%;
        min-height: 0;
      }
      .hp-tv-dept-row {
        flex: 1 1 0%;
        min-height: 0;
      }
    }
    @media (min-width: 2400px) {
      .hp-tv-container {
        max-width: 3560px;
      }
      .hp-tv-hero-token {
        font-size: clamp(9.5rem, 8.5vw, 15.5rem);
      }
      .hp-tv-dept-token {
        font-size: clamp(3.75rem, 3vw, 5.75rem);
      }
      .hp-tv-room-val {
        font-size: clamp(3.25rem, 2.5vw, 4.75rem);
      }
      .hp-tv-header-title {
        font-size: 2.65rem;
        line-height: 1.22;
      }
      .hp-tv-header-sub {
        font-size: 1.3rem;
        line-height: 1.35;
        margin-top: 0.2rem;
      }
      .hp-tv-card-pad {
        padding: 2.5rem;
      }
      .hp-tv-doctor-name {
        font-size: 2.85rem;
        line-height: 1.2;
      }
      .hp-tv-next-tok {
        font-size: 3rem;
        line-height: 1.05;
      }
      .hp-tv-next-dept {
        font-size: 1.55rem;
        line-height: 1.45;
        padding-bottom: 0.1rem;
      }
      .hp-tv-dept-name {
        font-size: 1.95rem;
        line-height: 1.35;
      }
      .hp-tv-dept-meta {
        font-size: 1.2rem;
        line-height: 1.4;
      }
      .hp-tv-dept-doc {
        font-size: 1.45rem;
        line-height: 1.4;
      }
      .hp-tv-chip {
        font-size: 1.15rem;
        padding: 0.5rem 0.9rem;
      }
      .hp-tv-ticker {
        font-size: 1.5rem;
      }
    }
    @keyframes hpTvCall {
      0% { opacity: 0.4; transform: translateY(10px) scale(0.985); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes hpTvGlow {
      0% { box-shadow: 0 0 0 0 rgba(79, 209, 204, 0.38); }
      100% { box-shadow: 0 0 0 18px rgba(79, 209, 204, 0); }
    }
    @keyframes hpTvTicker {
      0% { transform: translateX(0%); }
      100% { transform: translateX(-50%); }
    }
    .hp-tv-call-anim { animation: hpTvCall 420ms cubic-bezier(0.16, 1, 0.3, 1) both; }
    .hp-tv-glow-anim { animation: hpTvGlow 1.6s ease-out 2; }
    .hp-tv-ticker-wrap {
      -webkit-mask-image: linear-gradient(to right, transparent 0%, black 24px, black calc(100% - 24px), transparent 100%);
      mask-image: linear-gradient(to right, transparent 0%, black 24px, black calc(100% - 24px), transparent 100%);
    }
    .hp-tv-ticker-track {
      display: flex;
      width: max-content;
      animation: hpTvTicker 36s linear infinite;
    }
    .hp-tv-ticker-wrap:hover .hp-tv-ticker-track { animation-play-state: paused; }
    @media (prefers-reduced-motion: reduce) {
      .hp-tv-call-anim, .hp-tv-glow-anim, .hp-tv-ticker-track { animation: none !important; }
    }
  `;

  const tickerText = `${t('proceedToCabin')}   •   OPD Hours: Mon – Sat, 9:00 AM – 6:00 PM   •   24/7 Emergency & Trauma Desk: Ground Floor (Room 001)   •   Ambulance Helpline: +91 95526 25262 / 112   •   Please keep your appointment QR pass or token number ready.`;

  return (
    <div className="hp-tv-shell bg-[#071928] text-white flex flex-col justify-between select-none">
      <style>{tvStyles}</style>

      {/* Soft ambient architectural radial lighting — calm hospital atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(960px 520px at 22% 18%, rgba(8, 125, 128, 0.22), transparent 65%), radial-gradient(760px 440px at 88% 82%, rgba(18, 59, 86, 0.38), transparent 65%)',
        }}
      />

      {/* === A. HOSPITAL TV HEADER === */}
      <header className="relative z-10 shrink-0 bg-[#0B2235]/90 backdrop-blur-md border-b border-[#1A4360] px-4 sm:px-6 2xl:px-10 py-3">
        <div className="hp-tv-container flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3">
          {/* Logo & Official Hospital Name */}
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 2xl:w-14 2xl:h-14 rounded-2xl bg-[#071928] border border-[#4FD1CC]/45 flex items-center justify-center shrink-0 shadow-lg">
              <Activity className="w-5 h-5 sm:w-7 sm:h-7 text-[#4FD1CC] stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="hp-tv-header-title text-base sm:text-lg lg:text-xl 2xl:text-2xl font-black tracking-tight text-white leading-snug">
                  Sanjeevan Multispecialty Hospital &amp; Research Institute
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-[#087D80]/30 border border-[#4FD1CC]/40 text-[#E7F6F5] text-[10px] sm:text-[11px] 2xl:text-xs font-extrabold uppercase tracking-wider whitespace-nowrap">
                  {t('displayBoard')}
                </span>
              </div>
              <p className="hp-tv-header-sub text-[11px] sm:text-xs 2xl:text-sm text-slate-300 font-medium leading-snug">
                HealPath Live OPD Announcement Board &bull; Yavatmal, Maharashtra
              </p>
            </div>
          </div>

          {/* Controls, Honest Live Status & Clock */}
          <div className="flex items-center justify-between xl:justify-end flex-wrap gap-2 shrink-0">
            <div className="flex items-center flex-wrap gap-2">
              {/* Honest Connection Status Pill */}
              <div
                role="status"
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold whitespace-nowrap ${
                  connectionState === 'live'
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                    : connectionState === 'error'
                    ? 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                    : 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                }`}
              >
                {connectionState === 'live' ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-300" />
                    <span className="tabular-nums">
                      LIVE
                      {lastSyncedAt
                        ? ` • ${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                        : ''}
                    </span>
                  </>
                ) : connectionState === 'error' ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-rose-300" />
                    <span>{lastSyncedAt ? 'Reconnecting (Last Data)' : 'Connection Lost'}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-300" />
                    <span>Connecting…</span>
                  </>
                )}
              </div>

              <Link
                to="/"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-[#071928] border border-[#1E4B6B] text-slate-200 hover:bg-[#123B56] hover:text-white text-xs font-bold transition"
                title="Back to Home"
                aria-label="Back to Home"
              >
                <Home className="w-4 h-4 text-[#4FD1CC]" />
                <span className="hidden sm:inline">Home</span>
              </Link>

              {/* Language Selector */}
              <div className="flex items-center bg-[#071928] rounded-xl border border-[#1E4B6B] p-0.5">
                <Globe className="w-3.5 h-3.5 text-[#4FD1CC] ml-2 mr-1" />
                {[
                  ['en', 'EN'],
                  ['hi', 'हिन्दी'],
                  ['mr', 'मराठी'],
                ].map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`px-2 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer ${
                      lang === code ? 'bg-[#087D80] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Audio Toggle */}
              {audioSupported ? (
                <button
                  type="button"
                  onClick={toggleAudio}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl font-bold text-xs border transition cursor-pointer ${
                    audioEnabled
                      ? 'bg-emerald-600/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-600/30'
                      : 'bg-[#071928] border-[#1E4B6B] text-slate-200 hover:bg-[#123B56]'
                  }`}
                  title={audioEnabled ? t('muteVoice') : t('enableVoice')}
                >
                  {audioEnabled ? (
                    <>
                      <Volume2 className="w-4 h-4 text-emerald-300" />
                      <span className="hidden sm:inline">{t('voiceActive')}</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-4 h-4 text-[#E5A33B]" />
                      <span className="hidden sm:inline">{t('voiceMuted')}</span>
                    </>
                  )}
                </button>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#071928] border border-[#1E4B6B] text-[11px] text-slate-400"
                  title={t('speechUnsupported')}
                >
                  <VolumeX className="w-4 h-4" />
                  <span>Audio N/A</span>
                </div>
              )}

              {/* Fullscreen Toggle */}
              <button
                type="button"
                onClick={toggleFullscreen}
                className="hidden sm:inline-flex items-center justify-center p-2 rounded-xl bg-[#071928] border border-[#1E4B6B] text-slate-200 hover:bg-[#123B56] hover:text-white transition cursor-pointer"
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen TV Mode'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen TV Mode'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>

            {/* Live Clock & Date */}
            <div className="bg-[#071928] px-3 sm:px-3.5 py-1.5 rounded-xl border border-[#1E4B6B] text-right min-w-[126px] ml-auto xl:ml-0">
              <div className="text-sm sm:text-base 2xl:text-2xl font-black font-mono text-[#4FD1CC] leading-tight tabular-nums tracking-wider">
                {currentTime.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </div>
              <div className="text-[10px] sm:text-[11px] text-slate-300 font-semibold uppercase tracking-wide tabular-nums">
                {currentTime.toLocaleDateString([], {
                  weekday: 'short',
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Non-blocking API reconnect strip when displaying last real snapshot */}
      {connectionState === 'error' && displayData.length > 0 && (
        <div
          role="alert"
          className="relative z-10 shrink-0 bg-rose-950/90 border-b border-rose-500/40 px-4 sm:px-6 2xl:px-10 py-2"
        >
          <div className="hp-tv-container flex flex-wrap items-center justify-between gap-2 text-xs text-rose-100">
            <span className="inline-flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
              <span>
                {errorMessage}{' '}
                {lastSyncedAt &&
                  `(Showing last verified data from ${lastSyncedAt.toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })})`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => fetchDisplay(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Retry Now</span>
            </button>
          </div>
        </div>
      )}

      {/* === MAIN TV CONTENT AREA === */}
      <main className="relative z-10 flex-1 hp-tv-container px-4 sm:px-6 2xl:px-10 py-3.5 sm:py-4 2xl:py-6 flex flex-col gap-3.5 sm:gap-4 2xl:gap-5">
        {/* Initial Loading Skeleton State (No Fake Data!) */}
        {connectionState === 'connecting' && displayData.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-16 text-center space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-[#0B2235] border border-[#4FD1CC]/40 flex items-center justify-center">
              <RefreshCw className="w-8 h-8 text-[#4FD1CC] animate-spin" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-2xl sm:text-3xl font-black text-white">
                Connecting to Live OPD Queue…
              </h2>
              <p className="text-sm text-slate-300">
                Fetching real-time token status from Sanjeevan Hospital backend.
              </p>
            </div>
          </div>
        ) : connectionState === 'error' && displayData.length === 0 ? (
          /* Honest Full Error State when no snapshot exists */
          <div className="flex-1 flex flex-col items-center justify-center py-16 text-center">
            <div className="max-w-lg w-full bg-[#0B2235] border border-rose-500/40 rounded-3xl p-8 space-y-4 shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-400/40 flex items-center justify-center">
                <WifiOff className="w-7 h-7 text-rose-300" />
              </div>
              <h2 className="text-2xl font-black text-white">Live Queue Unavailable</h2>
              <p className="text-sm text-slate-300 leading-relaxed">{errorMessage}</p>
              <button
                type="button"
                onClick={() => fetchDisplay(true)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#087D80] hover:bg-[#066163] text-white text-sm font-extrabold transition cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Retry Connection</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Top Row: B. NOW SERVING Spotlight (8 cols) + C. NEXT PATIENTS (4 cols) */}
            <div className="hp-tv-top-row grid grid-cols-1 xl:grid-cols-12 gap-3.5 sm:gap-4 2xl:gap-6 shrink-0">
              {/* B. NOW SERVING — MAIN HERO HIGHLIGHT */}
              <section
                aria-label="Currently Serving Token"
                className={`hp-tv-card-pad xl:col-span-8 rounded-3xl border p-5 sm:p-6 2xl:p-10 flex flex-col justify-between shadow-2xl transition-colors ${
                  spotlight
                    ? recentlyCalledTokens.has(spotlight.tokenNumber) || activeAnnouncement
                      ? 'bg-[#0E3947] border-[#4FD1CC] hp-tv-glow-anim'
                      : 'bg-[#0B2235] border-[#205173]'
                    : 'bg-[#0B2235] border-[#1A4360]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/45 text-emerald-200 text-xs sm:text-sm 2xl:text-base font-black uppercase tracking-widest">
                    <CheckCircle2 className="w-4 h-4 2xl:w-5 2xl:h-5 text-emerald-300" />
                    <span>{activeAnnouncement ? t('nowCalling') : t('nowServing')}</span>
                  </div>

                  {spotlight ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#123B56] border border-[#2B6084] text-[#E7F6F5] text-xs sm:text-sm 2xl:text-base font-bold">
                      <Sparkles className="w-4 h-4 text-[#4FD1CC]" />
                      <span>{spotlight.departmentName}</span>
                    </span>
                  ) : (
                    <span className="text-xs sm:text-sm font-semibold text-slate-300">
                      Waiting: {totalWaiting}
                    </span>
                  )}
                </div>

                {spotlight ? (
                  <div
                    key={spotlight.tokenNumber}
                    className="hp-tv-call-anim my-3 sm:my-4 2xl:my-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4 sm:gap-5"
                  >
                    <div>
                      <div className="hp-tv-hero-token font-black font-mono text-[#4FD1CC] tracking-tight tabular-nums drop-shadow-md">
                        {spotlight.tokenNumber}
                      </div>
                      {spotlight.doctorName && (
                        <div className="hp-tv-doctor-name mt-2.5 sm:mt-3.5 inline-flex items-center gap-2.5 text-lg sm:text-xl 2xl:text-3xl font-extrabold text-white">
                          <Stethoscope className="w-5 h-5 sm:w-6 sm:h-6 text-[#E5A33B] shrink-0" />
                          <span>{spotlight.doctorName}</span>
                        </div>
                      )}
                    </div>

                    {spotlight.room && (
                      <div className="bg-[#071928] border border-[#4FD1CC]/45 rounded-2xl px-5 py-3.5 2xl:px-7 2xl:py-5 text-left lg:text-right shrink-0 shadow-inner">
                        <span className="inline-flex items-center gap-1.5 text-xs 2xl:text-sm font-extrabold uppercase tracking-widest text-[#4FD1CC]">
                          <DoorOpen className="w-4 h-4" />
                          <span>{t('room')}</span>
                        </span>
                        <div className="hp-tv-room-val font-black text-white mt-1">
                          {spotlight.room}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="my-6 sm:my-8 text-center space-y-2">
                    <div className="text-2xl sm:text-4xl 2xl:text-5xl font-black text-white tracking-tight">
                      No Token Currently Called
                    </div>
                    <p className="text-sm sm:text-base text-slate-300">
                      {totalWaiting > 0
                        ? `${totalWaiting} patient${totalWaiting !== 1 ? 's' : ''} waiting — the next token will appear here automatically.`
                        : 'All consultation cabins are currently free.'}
                    </p>
                  </div>
                )}

                {/* Secondary Active Serving Tokens (if multiple departments are calling concurrently) */}
                {secondaryServing.length > 0 && (
                  <div className="pt-3 border-t border-[#1A4360] flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 mr-1">
                      Also Serving:
                    </span>
                    {secondaryServing.slice(0, 4).map((srv) => (
                      <button
                        key={srv.tokenNumber}
                        type="button"
                        onClick={() => setSpotlightOverride(srv)}
                        className="hp-tv-chip inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-xl bg-[#071928] border border-[#2B6084] hover:border-[#4FD1CC] text-xs font-bold transition cursor-pointer"
                      >
                        <span className="font-mono font-black text-emerald-300 tabular-nums">
                          {srv.tokenNumber}
                        </span>
                        <span className="text-slate-200">{srv.departmentName}</span>
                        {srv.room && (
                          <span className="text-[#4FD1CC] font-semibold">
                            &rarr; {srv.room}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* C. NEXT PATIENTS LIST */}
              <section
                aria-label="Next Patients Queue"
                className="hp-tv-card-pad xl:col-span-4 bg-[#0B2235] border border-[#1A4360] rounded-3xl p-4 sm:p-5 2xl:p-6 flex flex-col justify-between shadow-xl"
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-[#1A4360] gap-2">
                  <div className="flex items-center gap-2">
                    <ArrowRight className="w-5 h-5 text-[#E5A33B]" />
                    <h2 className="text-sm sm:text-base 2xl:text-xl font-black text-white tracking-tight uppercase">
                      Next Patients
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#123B56] border border-[#2B6084] text-[11px] sm:text-xs font-bold text-[#E7F6F5] tabular-nums whitespace-nowrap">
                      <Users className="w-3.5 h-3.5 text-[#4FD1CC]" />
                      <span>{totalWaiting} {t('statusWaiting')}</span>
                    </span>
                    {typeof dailyStats?.completed_total === 'number' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[11px] sm:text-xs font-bold text-emerald-200 tabular-nums whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                        <span>{dailyStats.completed_total} Done</span>
                      </span>
                    )}
                  </div>
                </div>

                {upcomingQueue.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2 my-2.5 flex-1">
                    {upcomingQueue.slice(0, 5).map((item, idx) => {
                      const isFirst = idx === 0;
                      return (
                        <div
                          key={item.tokenNumber}
                          className={`rounded-2xl px-3.5 py-2 2xl:py-2.5 border flex items-center justify-between gap-2 transition ${
                            isFirst
                              ? 'bg-[#E5A33B]/15 border-[#E5A33B]/55'
                              : 'bg-[#071928] border-[#1A4360]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            <span
                              className={`hp-tv-next-tok text-xl sm:text-2xl 2xl:text-3xl font-black font-mono tabular-nums whitespace-nowrap ${
                                isFirst ? 'text-[#FCD58D]' : 'text-white'
                              }`}
                            >
                              {item.tokenNumber}
                            </span>
                            <span className="hp-tv-next-dept text-xs sm:text-sm text-slate-200 font-semibold truncate">
                              {item.departmentName}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide shrink-0 border ${
                              isFirst
                                ? 'bg-[#E5A33B] text-[#071928] border-[#E5A33B]'
                                : 'bg-[#123B56] text-slate-200 border-[#2B6084]'
                            }`}
                          >
                            {isFirst ? 'Next' : 'Waiting'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-slate-300 text-sm font-medium">
                    Queue is currently empty — no patients waiting.
                  </div>
                )}

                {/* Accessible non-color-only Status Legend (only real backend statuses) */}
                <div className="pt-2.5 border-t border-[#1A4360] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                    <span>Now Serving</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#E5A33B]" />
                    <span>Next</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#2B6084]" />
                    <span>Waiting</span>
                  </span>
                </div>
              </section>
            </div>

            {/* D. DEPARTMENT-WISE QUEUE GRID */}
            <section aria-label="Department Queue Status" className="hp-tv-dept-row flex flex-col shrink-0">
              {displayData.length === 0 ? (
                <div className="bg-[#0B2235] border border-[#1A4360] rounded-2xl p-6 text-center text-sm text-slate-300">
                  No active OPD departments reported by the server right now.
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
                    displayData.length >= 5 ? 'xl:grid-cols-5' : displayData.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
                  } gap-3 sm:gap-3.5 2xl:gap-5 flex-1`}
                >
                  {displayData.map((dept) => {
                    const active = dept.now_serving[0] || null;
                    const waitLabel = formatWaitLabel(dept, t('estWait'));
                    const isFreshCall = active && recentlyCalledTokens.has(active.token_number);

                    return (
                      <div
                        key={dept.department_id}
                        className={`rounded-2xl border p-3.5 sm:p-4 2xl:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 transition ${
                          isFreshCall
                            ? 'bg-[#0E3947] border-[#4FD1CC] hp-tv-glow-anim'
                            : 'bg-[#0B2235]/95 border-[#1A4360]'
                        }`}
                      >
                        {/* Dept Title Row */}
                        <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#1A4360]">
                          <div className="min-w-0">
                            <h3 className="hp-tv-dept-name text-sm sm:text-base 2xl:text-lg font-black text-white leading-tight truncate">
                              {dept.department_name}
                            </h3>
                            <p className="hp-tv-dept-meta text-[11px] 2xl:text-xs text-slate-300 font-semibold mt-0.5 tabular-nums whitespace-nowrap">
                              {dept.waiting_count} {t('statusWaiting')}
                              {typeof dept.completed_count === 'number' && (
                                <span className="text-emerald-300"> &bull; {dept.completed_count} Done</span>
                              )}
                            </p>
                            {waitLabel && (
                              <p className="hp-tv-dept-meta text-[11px] 2xl:text-xs text-[#4FD1CC] font-bold mt-0.5 tabular-nums flex items-center gap-1 whitespace-nowrap">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>Est. {waitLabel}</span>
                              </p>
                            )}
                          </div>
                          <span className="w-8 h-8 rounded-lg bg-[#123B56] border border-[#2B6084] text-[#4FD1CC] font-mono font-black text-xs flex items-center justify-center shrink-0">
                            {dept.department_name.charAt(0).toUpperCase()}
                          </span>
                        </div>

                        {/* Dept Now Serving */}
                        <div className="space-y-1.5 flex-1 flex flex-col justify-center">
                          <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            <span>{t('nowServing')}</span>
                          </span>

                          {active ? (
                            <div className="bg-[#071928] border border-emerald-400/35 rounded-xl px-3.5 py-3 2xl:py-4">
                              <div className="hp-tv-dept-token font-black font-mono text-emerald-300 tabular-nums">
                                {active.token_number}
                              </div>
                              {active.doctor_name && (
                                <p className="hp-tv-dept-doc text-xs 2xl:text-sm text-slate-100 font-semibold mt-2 truncate">
                                  {active.doctor_name}
                                </p>
                              )}
                              {active.room && (
                                <p className="hp-tv-dept-meta text-[11px] 2xl:text-xs text-[#4FD1CC] font-bold truncate mt-0.5">
                                  {active.room}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="bg-[#071928]/70 border border-[#1A4360] rounded-xl px-3.5 py-5 text-center text-xs 2xl:text-sm text-slate-300 font-semibold">
                              No active token
                            </div>
                          )}
                        </div>

                        {/* Dept Upcoming Tokens */}
                        <div className="pt-2 border-t border-[#1A4360] flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                            Next:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {dept.next_up.length > 0 ? (
                              dept.next_up.slice(0, 3).map((tok, i) => (
                                <span
                                  key={tok}
                                  className={`hp-tv-chip px-2 py-0.5 rounded-lg font-mono text-xs 2xl:text-sm font-extrabold tabular-nums border ${
                                    i === 0
                                      ? 'bg-[#E5A33B]/20 border-[#E5A33B]/60 text-[#FCD58D]'
                                      : 'bg-[#123B56] border-[#2B6084] text-slate-100'
                                  }`}
                                >
                                  {tok}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-slate-400">None</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* === E. LIVE BROADCAST ALERT RIBBON (shown only when active) === */}
      {liveBroadcasts.length > 0 && (
        <div
          className={`relative z-10 shrink-0 border-t px-4 sm:px-6 2xl:px-10 py-2 flex items-center gap-3 text-xs sm:text-sm 2xl:text-base font-bold ${
            liveBroadcasts[0].severity === 'urgent'
              ? 'bg-rose-700 border-rose-600 text-white'
              : liveBroadcasts[0].severity === 'warning'
                ? 'bg-amber-500 border-amber-400 text-[#071928]'
                : 'bg-[#0B6E87] border-[#38A1C2] text-white'
          }`}
        >
          <span className="px-2.5 py-0.5 rounded-md bg-black/20 text-[10px] sm:text-xs font-black uppercase tracking-wider shrink-0">
            LIVE ALERT
          </span>
          <span className="truncate">
            {liveBroadcasts[0].title}
            {liveBroadcasts[0].delay_minutes ? ` (+${liveBroadcasts[0].delay_minutes} min)` : ''} — {liveBroadcasts[0].message}
          </span>
        </div>
      )}

      {/* === E. BOTTOM INFORMATION TICKER === */}
      <footer className="relative z-10 shrink-0 bg-[#0B2235] border-t border-[#1A4360] px-4 sm:px-6 2xl:px-10 py-2.5 flex items-center gap-3 overflow-hidden">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#E5A33B] text-[#071928] font-black text-xs uppercase tracking-wider shrink-0">
          <Megaphone className="w-3.5 h-3.5" />
          <span>Notice</span>
        </span>
        <div className="hp-tv-ticker-wrap flex-1 overflow-hidden">
          <div className="hp-tv-ticker-track hp-tv-ticker text-xs sm:text-sm 2xl:text-base font-semibold text-slate-100 whitespace-nowrap">
            <span className="pr-16">{tickerText}</span>
            <span aria-hidden="true" className="pr-16">{tickerText}</span>
          </div>
        </div>
        <span className="hidden md:inline-flex items-center text-xs font-extrabold text-[#4FD1CC] whitespace-nowrap shrink-0 tabular-nums">
          ER: +91 95526 25262 / 112
        </span>
      </footer>
    </div>
  );
}
