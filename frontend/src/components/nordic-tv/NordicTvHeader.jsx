import React from 'react';
import { Link } from 'react-router-dom';
import { Maximize2, Minimize2, Volume2, VolumeX, LayoutGrid } from 'lucide-react';

export function NordicTvHeader({
  copy,
  currentTime,
  connectionState,
  lastSyncedAt,
  isOnline,
  lang,
  setLang,
  audioSupported,
  audioEnabled,
  onToggleAudio,
  isFullscreen,
  onToggleFullscreen,
}) {
  const effectiveState = !isOnline ? 'error' : connectionState;
  const pillClass =
    effectiveState === 'live'
      ? 'ntv-status-pill ntv-status-pill--live'
      : effectiveState === 'connecting'
      ? 'ntv-status-pill ntv-status-pill--connecting'
      : 'ntv-status-pill ntv-status-pill--error';

  const dotClass =
    effectiveState === 'live'
      ? 'ntv-dot ntv-dot--live'
      : effectiveState === 'connecting'
      ? 'ntv-dot ntv-dot--amber ntv-anim-pulse'
      : 'ntv-dot ntv-dot--danger';

  const statusText =
    effectiveState === 'live'
      ? `${copy.live}${
          lastSyncedAt
            ? ` · ${lastSyncedAt.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}`
            : ''
        }`
      : effectiveState === 'connecting'
      ? copy.connecting
      : lastSyncedAt
      ? copy.reconnecting
      : copy.offline;

  return (
    <header className="ntv-header">
      <div className="ntv-frame ntv-header-inner">
        <div className="ntv-brand">
          {/* Minimal Scandinavian geometric cross mark */}
          <div className="ntv-monogram" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <rect x="10" y="3" width="4" height="18" rx="0.8" fill="currentColor" />
              <rect x="3" y="10" width="18" height="4" rx="0.8" fill="currentColor" />
            </svg>
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="ntv-brand-title">
              Sanjeevan Multispecialty Hospital &amp; Research Institute
            </h1>
            <p className="ntv-brand-meta">
              <span>Yavatmal, Maharashtra</span>
              <span aria-hidden="true">&middot;</span>
              <span className="ntv-brand-tag">{copy.signageTag}</span>
            </p>
          </div>
        </div>

        <div className="ntv-header-right">
          <div role="status" aria-live="polite" className={pillClass}>
            <span className={dotClass} />
            <span className="ntv-num">{statusText}</span>
          </div>

          <div className="ntv-utility-bar" role="group" aria-label="Display controls">
            {[
              ['en', 'EN'],
              ['hi', 'हि'],
              ['mr', 'म'],
            ].map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`ntv-util-btn ${lang === code ? 'ntv-util-btn--active' : ''}`}
                aria-pressed={lang === code}
                title={`Language: ${label}`}
              >
                {label}
              </button>
            ))}

            {audioSupported && (
              <button
                type="button"
                onClick={onToggleAudio}
                className={`ntv-util-btn ${audioEnabled ? 'ntv-util-btn--active' : ''}`}
                title={audioEnabled ? 'Mute voice callouts' : 'Enable voice callouts'}
                aria-label={audioEnabled ? 'Mute voice callouts' : 'Enable voice callouts'}
              >
                {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleFullscreen}
              className="ntv-util-btn"
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen TV mode'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen TV mode'}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>

            <Link
              to="/display"
              className="ntv-util-btn"
              title="Switch to Classic Queue TV"
              aria-label="Switch to Classic Queue TV"
            >
              <LayoutGrid size={14} />
            </Link>
          </div>

          <div className="ntv-clock">
            <div className="ntv-clock-time">
              {currentTime.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </div>
            <div className="ntv-clock-date">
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
  );
}
