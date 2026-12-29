import React, { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { NORDIC_COPY } from './nordicTvData';

const ORDER = ['en', 'hi', 'mr'];

export function NordicAnnouncementBar({ lang, onSelectLang }) {
  const [messageIdx, setMessageIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  const activeCopy = NORDIC_COPY[lang] || NORDIC_COPY.en;
  const messages = activeCopy.messages;

  useEffect(() => {
    if (paused) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    const id = setInterval(() => {
      setMessageIdx((prev) => (prev + 1) % messages.length);
    }, 9000);
    return () => clearInterval(id);
  }, [paused, messages.length]);

  const currentMsg = messages[messageIdx % messages.length];

  return (
    <footer
      className="ntv-footer"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="ntv-frame ntv-footer-inner">
        <div className="ntv-announce-left">
          <span className="ntv-announce-label">
            <Volume2 size={12} aria-hidden="true" />
            <span>{activeCopy.announcements}</span>
          </span>
          <p key={`${lang}-${messageIdx}`} className="ntv-announce-copy ntv-anim-enter">
            {currentMsg}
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
