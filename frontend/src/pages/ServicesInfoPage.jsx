import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope, Users, Clock, Calendar, ArrowRight, RefreshCw, MapPin, BedDouble } from 'lucide-react';
import { getDepartments, getDoctors } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

export function ServicesInfoPage() {
  const { t } = useLanguage();
  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = () => {
    setLoading(true);
    setErrorMsg('');
    Promise.all([getDepartments(), getDoctors()])
      .then(([depts, docs]) => {
        setDepartments(Array.isArray(depts) ? depts : []);
        setDoctors(Array.isArray(docs) ? docs : []);
      })
      .catch(() => {
        setErrorMsg(t('servicesLoadError'));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
            <Stethoscope className="w-3.5 h-3.5" />
            <span>{t('publicInfoBadge')}</span>
          </span>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{t('servicesPageTitle')}</h1>
          <p className="text-sm text-slate-600 max-w-2xl">{t('servicesPageLead')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
          <Link
            to="/beds"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-sm transition shrink-0"
          >
            <BedDouble className="w-4 h-4 text-teal-100" />
            <span>Beds &amp; ICU</span>
          </Link>
          <Link
            to="/floor-map"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-xs font-bold shadow-sm transition shrink-0"
          >
            <MapPin className="w-4 h-4 text-[#FDB931]" />
            <span>Interactive Floor Map</span>
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center space-y-3 text-slate-500 text-sm">
          <RefreshCw className="w-7 h-7 animate-spin text-teal-600" />
          <span>{t('servicesLoadingLabel')}</span>
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-800">{errorMsg}</p>
          <button
            type="button"
            onClick={loadData}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition"
          >
            {t('retryBtn')}
          </button>
        </div>
      ) : departments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          {t('servicesEmptyLabel')}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {departments.map((dept) => {
            const deptDocs = doctors.filter((d) => d.department_id === dept.id);
            return (
              <div key={dept.id} className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-xs font-black">
                      {dept.code}
                    </span>
                    <span className="text-xs font-semibold text-slate-500 inline-flex items-center space-x-1">
                      <Clock className="w-3.5 h-3.5 text-teal-600" />
                      <span>
                        {(dept.waiting_count ?? 0) === 0
                          ? t('servicesNoWait') || 'No Wait'
                          : `~${dept.est_wait_min ?? dept.default_consult_min ?? 8} min`}
                      </span>
                    </span>
                  </div>
                  <h2 className="text-lg font-extrabold text-slate-900">{dept.name}</h2>
                  <div className="flex items-center space-x-4 text-xs text-slate-600">
                    <span className="inline-flex items-center space-x-1 font-semibold">
                      <Users className="w-3.5 h-3.5 text-sky-600" />
                      <span>{deptDocs.length} {t('servicesDoctorsCount')}</span>
                    </span>
                    <span>{t('servicesWaitingLabel')}: {dept.waiting_count ?? 0}</span>
                  </div>
                </div>
                <Link
                  to={`/book-appointment?dept_id=${dept.id}`}
                  className="inline-flex items-center justify-center space-x-1.5 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{t('bookAppointment')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
