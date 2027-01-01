import React, { useState, useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle, Info, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function ToastContainer({ offsetForMobileBar = false }) {
  const { t } = useLanguage();
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    const handleToast = (e) => {
      const { message, type = 'error' } = e.detail;
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { id, message, type }]);

      const timer = setTimeout(() => {
        timers.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
      timers.set(id, timer);
    };

    window.addEventListener('healpath-toast', handleToast);
    return () => {
      window.removeEventListener('healpath-toast', handleToast);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const removeToast = (id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className={`fixed right-4 z-[90] flex flex-col space-y-2 max-w-sm w-full px-3 pointer-events-none ${
        offsetForMobileBar ? 'bottom-[138px] lg:bottom-24' : 'bottom-20 sm:bottom-24'
      }`}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-start p-3.5 rounded-xl shadow-lg border text-sm transition-all duration-300 animate-slide-up ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : toast.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : toast.type === 'info'
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="mr-2.5 mt-0.5 flex-shrink-0">
            {toast.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-emerald-600" />
            ) : toast.type === 'warning' ? (
              <Info className="w-5 h-5 text-amber-600" />
            ) : toast.type === 'info' ? (
              <Info className="w-5 h-5 text-sky-600" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600" />
            )}
          </div>
          <div className="flex-1 font-medium">{toast.message}</div>
          <button
            type="button"
            aria-label={t('toastDismissLabel')}
            onClick={() => removeToast(toast.id)}
            className="ml-2 text-slate-400 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
