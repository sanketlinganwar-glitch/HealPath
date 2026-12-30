import React, { useEffect, useState } from 'react';
import { Volume2, AlertTriangle } from 'lucide-react';
import { NORDIC_COPY } from './nordicTvData';
import { fetchActiveBroadcasts } from '../../api/client';

const ORDER = ['en', 'hi', 'mr'];

export function NordicAnnouncementBar({ lang, onSelectLang }) {
  const [messageIdx, setMessageIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [liveAlerts, setLiveAlerts] = useState([]);

  useEffect(() => {
    let active = true;
    const loadAlerts = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const list = await fetchActiveBroadcasts({ timeoutMs: 8000 });
      if (active) setLiveAlerts(list);
    };
    loadAlerts();
    const id = setInterval(loadAlerts, 20000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const activeCopy = NORDIC_COPY[lang] || NORDIC_COPY.en;
  const combinedMessages = [
    ...liveAlerts.map((b) => ({
      isLive: true,
      severity: b.severity,
      text: `${b.title}${b.delay_minutes ? ` (+${b.delay_minutes} min)` : ''} — ${b.message}`,
    })),
    ...activeCopy.messages.map((m) => ({ isLive: false, severity: 'info', text: m })),
  ];

  useEffect(() => {
    if (paused || combinedMessages.length <= 1) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    const id = setInterval(() => {
      setMessageIdx((prev) => (prev + 1) % combinedMessages.length);
    }, liveAlerts.length > 0 ? 7500 : 9000);
    return () => clearInterval(id);
  }, [paused, combinedMessages.length, liveAlerts.length]);

  const currentItem = combinedMessages[messageIdx % combinedMessages.length] || { isLive: false, text: '' };

  return (
    <footer
      className="ntv-footer"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="ntv-frame ntv-footer-inner">
        <div className="ntv-announce-left">
          <span
            className="ntv-announce-label"
            style={
              currentItem.isLive
                ? {
                    background: currentItem.severity === 'urgent' ? '#B91C1C' : '#D97706',
                    color: '#FFFFFF',
                  }
                : undefined
            }
          >
            {currentItem.isLive ? (
              <AlertTriangle size={12} aria-hidden="true" />
            ) : (
              <Volume2 size={12} aria-hidden="true" />
            )}
            <span>{currentItem.isLive ? 'LIVE ALERT' : activeCopy.announcements}</span>
          </span>
          <p key={`${lang}-${currentItem.isLive}-${messageIdx}`} className="ntv-announce-copy ntv-anim-enter">
            {currentItem.text}
          </p>
        </div>

        <div className="ntv-announce-langs" aria-label="Announcement language">
          {ORDER.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => onSelectLang(code)}
              className={`ntv-lang-step ${lang === code ? 'ntv-lang-step--active' : ''}`}
              aria-pressed={lang === code}
            >
              {code === 'en' ? 'EN' : code === 'hi' ? 'हिन्दी' : 'मराठी'}
            </button>
          ))}
        </div>

        <div className="ntv-er-block">
          <span>24/7 ER: +91 95526 25262 / 112</span>
        </div>
      </div>
    </footer>
  );
}
