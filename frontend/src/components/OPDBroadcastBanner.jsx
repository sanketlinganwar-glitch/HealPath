import React, { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Info, Megaphone, X } from 'lucide-react';
import { fetchActiveBroadcasts } from '../api/client';
import { useQueueEvents } from '../hooks/useQueueEvents';

const DISMISS_KEY = 'healpath_dismissed_broadcasts';

function readDismissed() {
  try {
    const raw = sessionStorage.getItem(DISMISS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function saveDismissed(ids) {
  try {
    sessionStorage.setItem(DISMISS_KEY, JSON.stringify(ids.slice(-30)));
  } catch {
    // ignore storage errors
  }
}

const SEVERITY_STYLE = {
  urgent: {
    bar: 'bg-rose-700 text-white border-rose-800',
    inline: 'bg-rose-50 text-rose-950 border-rose-300',
    pill: 'bg-white/20 text-white',
    inlinePill: 'bg-rose-600 text-white',
    icon: AlertTriangle,
    label: 'URGENT OPD',
  },
  warning: {
    bar: 'bg-amber-500 text-slate-950 border-amber-600',
    inline: 'bg-amber-50 text-amber-950 border-amber-300',
    pill: 'bg-slate-900/15 text-slate-950',
    inlinePill: 'bg-amber-600 text-white',
    icon: Clock,
    label: 'DELAY UPDATE',
  },
  info: {
    bar: 'bg-[#003B4D] text-white border-[#002633]',
    inline: 'bg-[#EEF5F8] text-[#002633] border-[#B8D8E3]',
    pill: 'bg-white/15 text-cyan-100',
    inlinePill: 'bg-[#0B6E87] text-white',
    icon: Info,
    label: 'OPD NOTICE',
  },
};

export function OPDBroadcastBanner({ inline = false, departmentId = null, doctorId = null }) {
  const [items, setItems] = useState([]);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [index, setIndex] = useState(0);

  const load = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const list = await fetchActiveBroadcasts({ departmentId, doctorId });
    setItems(list);
  }, [departmentId, doctorId]);

  useQueueEvents({
    onBroadcastUpdate: load,
    enabled: !inline, // Global navbar banner subscribes once & dispatches window event for inline copies
  });

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    const onRefresh = () => load();
    window.addEventListener('healpath-broadcasts-updated', onRefresh);
    document.addEventListener('visibilitychange', onRefresh);
    return () => {
      clearInterval(id);
      window.removeEventListener('healpath-broadcasts-updated', onRefresh);
      document.removeEventListener('visibilitychange', onRefresh);
    };
  }, [load]);

  const visible = inline
    ? items
    : items.filter((b) => !dismissed.includes(String(b.id)));

  if (!visible.length) return null;

  const safeIdx = index % visible.length;
  const active = visible[safeIdx];
  const st = SEVERITY_STYLE[active.severity] || SEVERITY_STYLE.info;
  const Icon = st.icon;
  const scopeLabel = active.doctor_name
    ? active.doctor_name
    : active.department_name
      ? active.department_name
      : 'All OPD';

  const handleDismiss = () => {
    const next = [...new Set([...dismissed, String(active.id)])];
    setDismissed(next);
    saveDismissed(next);
    setIndex(0);
  };

  if (inline) {
    return (
      <div className="space-y-2" role="status" aria-live="polite">
        {visible.map((b) => {
          const bst = SEVERITY_STYLE[b.severity] || SEVERITY_STYLE.info;
          const BIcon = bst.icon;
          const bScope = b.doctor_name || b.department_name || 'All OPD';
          return (
            <div
              key={b.id}
              className={`rounded-2xl border px-4 py-3 flex items-start gap-3 text-xs shadow-sm ${bst.inline}`}
            >
              <BIcon className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${bst.inlinePill}`}>
                    {bst.label}
                  </span>
                  <span className="font-extrabold">{b.title}</span>
                  {b.delay_minutes && (
                    <span className="px-1.5 py-0.5 rounded bg-black/10 text-[10px] font-extrabold tabular-nums">
                      +{b.delay_minutes} min
                    </span>
                  )}
                  <span className="text-[10px] font-bold opacity-75">• {bScope}</span>
                </div>
                <p className="text-[11px] opacity-90 leading-relaxed">{b.message}</p>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-b text-xs transition-colors ${st.bar}`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center gap-2.5">
        <span className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${st.pill}`}>
          <Megaphone className="w-3 h-3" />
          <span>{st.label}</span>
        </span>
        <Icon className="w-4 h-4 shrink-0 sm:hidden" />

        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
          <span className="font-extrabold">{active.title}</span>
          {active.delay_minutes && (
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums shrink-0 ${st.pill}`}>
              +{active.delay_minutes} min
            </span>
          )}
          <span className="opacity-90 font-medium">{active.message}</span>
          <span className="opacity-75 text-[11px] font-bold">({scopeLabel})</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {visible.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous OPD broadcast"
                onClick={() => setIndex((prev) => (prev - 1 + visible.length) % visible.length)}
                className="p-1 rounded-lg hover:bg-black/15 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-bold tabular-nums px-0.5">
                {safeIdx + 1}/{visible.length}
              </span>
              <button
                type="button"
                aria-label="Next OPD broadcast"
                onClick={() => setIndex((prev) => (prev + 1) % visible.length)}
                className="p-1 rounded-lg hover:bg-black/15 transition"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Dismiss OPD notice"
            onClick={handleDismiss}
            className="p-1 rounded-lg hover:bg-black/15 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
