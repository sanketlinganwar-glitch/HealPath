import React from 'react';
import { ArrowRight } from 'lucide-react';

export function NordicHeroServing({
  copy,
  spotlight,
  allServing,
  activeIndex,
  onSelectIndex,
  isAnnouncing,
}) {
  const isFreshlyCalled = Boolean(spotlight && (isAnnouncing || spotlight.isCalled));

  return (
    <section
      aria-label="Now Serving Hero"
      className={`ntv-hero ${isFreshlyCalled ? 'ntv-hero--called' : ''}`}
    >
      <div className="ntv-hero-top">
        <div className="ntv-hero-badge">
          <span
            className={`ntv-dot ${isFreshlyCalled ? 'ntv-dot--amber' : 'ntv-anim-pulse'}`}
            style={{ backgroundColor: isFreshlyCalled ? '#d8a65d' : '#dce8dc' }}
          />
          <span>{isAnnouncing ? copy.nowCalling : copy.nowServing}</span>
        </div>

        {allServing.length > 1 && (
          <div className="ntv-hero-pager" role="tablist" aria-label="Active consultations">
            <span className="ntv-num">
              {String(activeIndex + 1).padStart(2, '0')} / {String(allServing.length).padStart(2, '0')}
            </span>
            {allServing.slice(0, 5).map((item, idx) => (
              <button
                key={item.tokenNumber}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={`Show token ${item.tokenNumber}`}
                onClick={() => onSelectIndex(idx)}
                className={`ntv-hero-dotbtn ${idx === activeIndex ? 'ntv-hero-dotbtn--active' : ''}`}
              />
            ))}
          </div>
        )}
      </div>

      {spotlight ? (
        <div key={spotlight.tokenNumber} className="ntv-hero-stage ntv-anim-enter">
          <p className="ntv-hero-dept-line">{spotlight.departmentName}</p>
          <p className="ntv-hero-token">{spotlight.tokenNumber}</p>

          <div className="ntv-hero-rule" />

          <div className="ntv-hero-details">
            <div>
              <p className="ntv-hero-detail-label">{copy.doctor}</p>
              <p className="ntv-hero-detail-value">{spotlight.doctorName || '—'}</p>
            </div>
            <div className="ntv-hero-room">
              <p className="ntv-hero-detail-label">{copy.room}</p>
              <p className="ntv-hero-detail-value">{spotlight.room || copy.assignedOnCall}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="ntv-hero-empty">
          <p className="ntv-hero-empty-title">{copy.idleTitle}</p>
          <p className="ntv-hero-sub-instruction">{copy.idleSub}</p>
        </div>
      )}

      {spotlight && (
        <div className="ntv-hero-footer">
          <p className="ntv-hero-instruction">
            <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />
            <span>{copy.proceed}</span>
          </p>
        </div>
      )}
    </section>
  );
}
