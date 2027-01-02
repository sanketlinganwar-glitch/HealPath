/**
 * Client-side PWA / Browser Push Turn Alerts ("2 patients ahead!") + gentle chime.
 * Deduplicates alerts per token state via caller-supplied Set / sessionStorage.
 *
 * Honesty note: ServiceWorkerRegistration.showNotification() works cleanly while
 * the browser/PWA is running; closed-tab background push requires VAPID keys on server.
 */

export function evaluateTurnAlert({
  tokenId,
  tokenNumber,
  status,
  peopleAhead,
  estWaitMin = 0,
  room = 'OPD Cabin',
  threshold = 2,
  lang = 'en',
  sentKeys = new Set(),
} = {}) {
  const safeId = tokenId ?? tokenNumber ?? 'token';
  const safeTok = tokenNumber || 'Token';
  const safeRoom = room || 'OPD Cabin';
  const st = String(status || '').toLowerCase();

  if (st === 'completed' || st === 'cancelled' || st === 'no_show') {
    return null;
  }

  // 1) Immediate NOW SERVING / CALLED alert
  if (st === 'in_progress' || st === 'called') {
    const key = `turn:${safeId}:called`;
    if (sentKeys.has(key)) return null;
    if (lang === 'hi') {
      return {
        type: 'now_called',
        key,
        title: `अभी आपका नंबर है — टोकन ${safeTok}`,
        body: `कृपया तुरंत ${safeRoom} में जाएँ।`,
      };
    }
    if (lang === 'mr') {
      return {
        type: 'now_called',
        key,
        title: `आता तुमचा नंबर आहे — टोकन ${safeTok}`,
        body: `कृपया त्वरित ${safeRoom} मध्ये या.`,
      };
    }
    return {
      type: 'now_called',
      key,
      title: `Now Calling — Token ${safeTok}`,
      body: `Please proceed to ${safeRoom} now.`,
    };
  }

  // 2) Approaching turn alert (peopleAhead <= threshold)
  if (st === 'waiting' && typeof peopleAhead === 'number' && peopleAhead <= threshold) {
    const key = `turn:${safeId}:ahead:${threshold}:${peopleAhead === 0 ? 'next' : 'soon'}`;
    if (sentKeys.has(key)) return null;
    const waitStr = estWaitMin > 0 ? `~${estWaitMin} min` : 'shortly';
    if (lang === 'hi') {
      return {
        type: 'approaching',
        key,
        title: peopleAhead === 0
          ? `टोकन ${safeTok} — आप अगले नंबर पर हैं!`
          : `टोकन ${safeTok} — आगे सिर्फ़ ${peopleAhead} मरीज़!`,
        body: `अनुमानित समय: ${waitStr}। कृपया ${safeRoom} के पास आ जाएँ।`,
      };
    }
    if (lang === 'mr') {
      return {
        type: 'approaching',
        key,
        title: peopleAhead === 0
          ? `टोकन ${safeTok} — तुमचा पुढचा नंबर आहे!`
          : `टोकन ${safeTok} — पुढे फक्त ${peopleAhead} रुग्ण!`,
        body: `अंदाजे वेळ: ${waitStr}. कृपया ${safeRoom} जवळ या.`,
      };
    }
    return {
      type: 'approaching',
      key,
      title: peopleAhead === 0
        ? `Token ${safeTok} — You're Next!`
        : `Token ${safeTok} — ${peopleAhead} patient(s) ahead!`,
      body: `Estimated wait: ${waitStr}. Please head toward ${safeRoom}.`,
    };
  }

  return null;
}

export function playGentleChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [
      { freq: 587.33, start: 0, dur: 0.16 }, // D5
      { freq: 880.0, start: 0.18, dur: 0.24 }, // A5
    ];
    for (const tn of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = tn.freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + tn.start);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + tn.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + tn.start + tn.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + tn.start);
      osc.stop(ctx.currentTime + tn.start + tn.dur + 0.02);
    }
    setTimeout(() => ctx.close?.().catch(() => {}), 700);
  } catch {
    // Ignore audio restrictions silently
  }
}

export async function showBrowserTurnNotification({ title, body, tag = 'healpath-turn-alert', icon = './pwa-192x192.png' }) {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: Notification.permission };
  }
  const options = {
    body,
    tag,
    icon,
    badge: icon,
    renotify: true,
    vibrate: [200, 100, 200],
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return { ok: true, via: 'service_worker' };
      }
    }
    new Notification(title, options);
    return { ok: true, via: 'window_notification' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
