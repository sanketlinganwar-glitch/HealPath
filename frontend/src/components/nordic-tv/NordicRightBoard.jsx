import React from 'react';
import {
  Stethoscope,
  HeartPulse,
  Bone,
  Baby,
  Ear,
  Activity,
  Check,
  Clock,
} from 'lucide-react';

function DepartmentIcon({ name }) {
  const n = String(name || '').toLowerCase();
  const props = { size: 16, strokeWidth: 1.9, 'aria-hidden': true, style: { flexShrink: 0, color: '#78947c' } };
  if (n.includes('cardio') || n.includes('heart')) return <HeartPulse {...props} />;
  if (n.includes('ortho') || n.includes('bone')) return <Bone {...props} />;
  if (n.includes('pediatr') || n.includes('child')) return <Baby {...props} />;
  if (n.includes('ent') || n.includes('ear') || n.includes('throat')) return <Ear {...props} />;
  if (n.includes('general') || n.includes('medicine') || n.includes('internal')) return <Stethoscope {...props} />;
  return <Activity {...props} />;
}

export function NordicRightBoard({
  copy,
  departments,
  dailyStats = null,
  nextPatient,
  totalWaiting,
  queueRail,
  calledTokensSet,
}) {
  const isOddCount = departments.length % 2 === 1;
  const completedTotal =
    typeof dailyStats?.completed_total === 'number'
      ? dailyStats.completed_total
      : departments.some((d) => typeof d.completedCount === 'number')
        ? departments.reduce((s, d) => s + (d.completedCount || 0), 0)
        : null;

  return (
    <div className="ntv-right">
      {/* Band 1: Prominent NEXT PATIENT editorial strip */}
      <section aria-label="Next Patient" className="ntv-next-band">
        <div className="ntv-next-main">
          <div className="ntv-next-token-wrap">
            <span className="ntv-eyebrow">{copy.nextPatient}</span>
            <span className="ntv-next-token">
              {nextPatient ? nextPatient.tokenNumber : '—'}
            </span>
          </div>

          <div className="ntv-next-meta">
            <p className="ntv-next-dept">
              {nextPatient ? nextPatient.departmentName : copy.idleDept}
            </p>
            <p className="ntv-next-room">
              {nextPatient
                ? nextPatient.room
                  ? `${copy.room}: ${nextPatient.room}`
                  : copy.assignedOnCall
                : copy.idleSub}
            </p>
          </div>
        </div>

        <div className="ntv-next-right">
          <span className={`ntv-status-tag ${nextPatient ? 'ntv-status-tag--amber' : 'ntv-status-tag--muted'}`}>
            <span className={`ntv-dot ${nextPatient ? 'ntv-dot--amber' : 'ntv-dot--muted'}`} />
            <span>{nextPatient ? copy.waitingStatus : copy.idleDept}</span>
          </span>

          <div className="ntv-total-waiting">
            <span className="ntv-eyebrow" style={{ display: 'block' }}>{copy.waitingTotal}</span>
            <span className="ntv-total-num">{String(totalWaiting).padStart(2, '0')}</span>
          </div>

          {typeof completedTotal === 'number' && (
            <div className="ntv-total-waiting" style={{ borderLeft: '1px solid #d9d6cb', paddingLeft: '0.85rem' }}>
              <span className="ntv-eyebrow" style={{ display: 'block' }}>{copy.completed}</span>
              <span className="ntv-total-num" style={{ color: '#26352d' }}>
                {String(completedTotal).padStart(2, '0')}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Band 2: Dynamic Multi-Column DEPARTMENT-WISE QUEUE Ledger */}
      <section aria-label="Department Queue" className="ntv-dept-section">
        <div className="ntv-section-head">
          <span className="ntv-eyebrow">{copy.deptQueue}</span>
          <span className="ntv-dept-wait-pill ntv-num">
            {departments.length} OPD
          </span>
        </div>

        {departments.length === 0 ? (
          <div style={{ padding: '1.75rem', textAlign: 'center', color: '#55685d', fontSize: '0.88rem' }}>
            {copy.idleTitle}
          </div>
        ) : (
          <div className="ntv-dept-grid">
            {departments.map((dept, index) => {
              const active = dept.nowServing[0] || null;
              const isFresh = active && calledTokensSet.has(active.tokenNumber);
              const spanTwo = isOddCount && index === departments.length - 1;
              const cellClass = [
                'ntv-dept-cell',
                isFresh ? 'ntv-dept-cell--called' : '',
                spanTwo ? 'ntv-dept-cell--span2' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <article key={dept.id} className={cellClass}>
                  <div className="ntv-dept-cell-top">
                    <div className="ntv-dept-title">
                      <DepartmentIcon name={dept.name} />
                      <span>{dept.name}</span>
                    </div>
                    <span className="ntv-dept-wait-pill">
                      {dept.waitingCount} {copy.waitingTotal}
                      {typeof dept.completedCount === 'number' && dept.completedCount > 0
                        ? ` · ${dept.completedCount} done`
                        : ''}
                      {dept.estWaitMin ? ` · ~${dept.estWaitMin}m ${copy.estLabel}` : ''}
                    </span>
                  </div>

                  <div className="ntv-dept-metrics">
                    <span className={`ntv-dept-now ${active ? '' : 'ntv-dept-now--idle'}`}>
                      {active ? active.tokenNumber : copy.idleDept}
                    </span>
                    <span className="ntv-dept-next-info">
                      {copy.next}:{' '}
                      <span className="ntv-dept-next-token">
                        {dept.nextUp.length > 0 ? dept.nextUp[0] : '—'}
                      </span>
                    </span>
                  </div>

                  <div className="ntv-dept-foot">
                    <span className="ntv-dept-room-text">
                      {active?.room || copy.assignedOnCall}
                    </span>
                    {active?.doctorName && (
                      <span style={{ opacity: 0.85, flexShrink: 0 }}>{active.doctorName}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Band 3: WAITING QUEUE Airport-Style Horizontal Strip */}
      <section aria-label="Waiting Queue" className="ntv-queue-band">
        <div className="ntv-section-head">
          <span className="ntv-eyebrow">{copy.waitingQueue}</span>
          <div className="ntv-queue-legend">
            <span className="ntv-legend-item">
              <span className="ntv-dot ntv-dot--live" />
              <span>{copy.inConsultation}</span>
            </span>
            <span className="ntv-legend-item">
              <span className="ntv-dot ntv-dot--amber" />
              <span>{copy.called}</span>
            </span>
            <span className="ntv-legend-item">
              <span className="ntv-dot ntv-dot--muted" />
              <span>{copy.waitingStatus}</span>
            </span>
            <span className="ntv-legend-item" title={completedTotal === null ? copy.completedNote : undefined}>
              <Check size={12} strokeWidth={2.4} style={{ color: '#78947c' }} aria-hidden="true" />
              <span>{copy.completed} ({completedTotal === null ? '—' : completedTotal})</span>
            </span>
          </div>
        </div>

        {queueRail.length === 0 ? (
          <div style={{ padding: '0.8rem 1.25rem', color: '#55685d', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Clock size={14} aria-hidden="true" />
            <span>{copy.idleSub}</span>
          </div>
        ) : (
          <div className="ntv-queue-rail">
            {queueRail.map((entry) => {
              const chipClass =
                entry.status === 'called'
                  ? 'ntv-queue-chip ntv-queue-chip--called'
                  : entry.status === 'in_consultation'
                  ? 'ntv-queue-chip ntv-queue-chip--consulting'
                  : 'ntv-queue-chip';

              const dotClass =
                entry.status === 'called'
                  ? 'ntv-dot ntv-dot--amber'
                  : entry.status === 'in_consultation'
                  ? 'ntv-dot ntv-dot--live'
                  : 'ntv-dot ntv-dot--muted';

              const label =
                entry.status === 'called'
                  ? copy.called
                  : entry.status === 'in_consultation'
                  ? copy.inConsultShort || copy.inConsultation
                  : copy.waitingStatus;

              return (
                <div key={`${entry.status}-${entry.tokenNumber}`} className={chipClass}>
                  <span className="ntv-queue-chip-tok">{entry.tokenNumber}</span>
                  <span className="ntv-queue-chip-dept">{entry.departmentName}</span>
                  <span className="ntv-queue-chip-state">
                    <span className={dotClass} />
                    <span>{label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
