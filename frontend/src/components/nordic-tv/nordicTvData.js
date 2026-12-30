/**
 * Isolated data layer and localized copy for the Nordic Queue TV (/queue-tv-nordic).
 * Reuses the existing public /api/display endpoint strictly read-only without silent
 * fake-data fallback, and strips all patient identity fields for lobby privacy.
 */

export const NORDIC_POLL_INTERVAL_MS = 5000;
const REQUEST_TIMEOUT_MS = 10000;
const LIVE_API_BASE =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://healpath-2.onrender.com' : '');

export async function fetchNordicDisplayPayload() {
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
      throw new Error('Malformed queue display response');
    }
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Normalizes and deduplicates departments/tokens from /api/display.
 * Privacy guarantee: never reads or forwards patient_name, phone, or clinical info.
 */
export function normalizeNordicDepartments(rawDepartments) {
  if (!Array.isArray(rawDepartments)) return [];

  const seenDepts = new Set();
  const result = [];

  for (const dept of rawDepartments) {
    if (!dept || dept.department_id == null) continue;
    const deptKey = String(dept.department_id);
    if (seenDepts.has(deptKey)) continue;
    seenDepts.add(deptKey);

    const seenServing = new Set();
    const nowServing = [];
    if (Array.isArray(dept.now_serving)) {
      for (const srv of dept.now_serving) {
        const tokenNumber = String(srv?.token_number || '').trim();
        if (!tokenNumber || seenServing.has(tokenNumber)) continue;
        seenServing.add(tokenNumber);
        nowServing.push({
          tokenNumber,
          doctorName: srv?.doctor_name ? String(srv.doctor_name).trim() : null,
          room: srv?.room ? String(srv.room).trim() : null,
        });
      }
    }

    const seenNext = new Set();
    const nextUp = [];
    if (Array.isArray(dept.next_up)) {
      for (const rawTok of dept.next_up) {
        const tokenNumber = String(rawTok || '').trim();
        if (!tokenNumber || seenServing.has(tokenNumber) || seenNext.has(tokenNumber)) continue;
        seenNext.add(tokenNumber);
        nextUp.push(tokenNumber);
      }
    }

    const waitingCount =
      typeof dept.waiting_count === 'number' && dept.waiting_count >= 0
        ? dept.waiting_count
        : nextUp.length;

    const estWaitMin =
      typeof dept.est_wait_min === 'number' && dept.est_wait_min > 0 ? dept.est_wait_min : null;

    const completedCount =
      typeof dept.completed_count === 'number' && dept.completed_count >= 0
        ? dept.completed_count
        : null;

    const activeDoctorsCount =
      typeof dept.active_doctors_count === 'number' && dept.active_doctors_count >= 0
        ? dept.active_doctors_count
        : null;

    result.push({
      id: dept.department_id,
      name: String(dept.department_name || 'OPD Department').trim(),
      nowServing,
      nextUp,
      waitingCount,
      completedCount,
      activeDoctorsCount,
      estWaitMin,
      activeRoom: nowServing[0]?.room || null,
    });
  }

  result.sort((a, b) => {
    const aNum = Number(a.id);
    const bNum = Number(b.id);
    if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) {
      return aNum - bNum;
    }
    return String(a.id).localeCompare(String(b.id));
  });

  return result;
}

export function buildNordicQueueSnapshot(departments, calledTokensSet) {
  const allServing = [];
  const seenServing = new Set();
  for (const dept of departments) {
    for (const srv of dept.nowServing) {
      if (seenServing.has(srv.tokenNumber)) continue;
      seenServing.add(srv.tokenNumber);
      allServing.push({
        tokenNumber: srv.tokenNumber,
        doctorName: srv.doctorName,
        room: srv.room,
        departmentId: dept.id,
        departmentName: dept.name,
        isCalled: calledTokensSet.has(srv.tokenNumber),
      });
    }
  }

  // Fairly interleave waiting tokens across departments
  const waitingEntries = [];
  const seenWait = new Set();
  for (let round = 0; round < 5; round += 1) {
    let added = false;
    for (const dept of departments) {
      const tokenNumber = dept.nextUp[round];
      if (!tokenNumber) continue;
      added = true;
      if (seenServing.has(tokenNumber) || seenWait.has(tokenNumber)) continue;
      seenWait.add(tokenNumber);
      waitingEntries.push({
        tokenNumber,
        departmentName: dept.name,
        room: dept.activeRoom,
        status: 'waiting',
      });
    }
    if (!added) break;
  }

  // Combined queue strip: active/called tokens followed by next waiting tokens
  const queueRail = [
    ...allServing.slice(0, 4).map((item) => ({
      tokenNumber: item.tokenNumber,
      departmentName: item.departmentName,
      status: item.isCalled ? 'called' : 'in_consultation',
    })),
    ...waitingEntries.slice(0, 5).map((item) => ({
      tokenNumber: item.tokenNumber,
      departmentName: item.departmentName,
      status: 'waiting',
    })),
  ].slice(0, 8);

  const totalWaiting = departments.reduce((sum, d) => sum + d.waitingCount, 0);

  return {
    allServing,
    nextPatient: waitingEntries[0] || null,
    waitingEntries,
    queueRail,
    totalWaiting,
  };
}

export const NORDIC_COPY = {
  en: {
    signageTag: 'OPD Queue',
    nowServing: 'Now Serving',
    nowCalling: 'Now Calling',
    doctor: 'Consulting Physician',
    room: 'Consultation Room',
    proceed: 'Please proceed calmly to your consultation room.',
    nextPatient: 'Next Patient',
    waitingStatus: 'Waiting',
    waitingTotal: 'Waiting',
    deptQueue: 'Department Queue',
    waitingQueue: 'Waiting Queue',
    inConsultation: 'In Consultation',
    inConsultShort: 'Consulting',
    called: 'Called',
    completed: 'Completed',
    completedNote: 'Completed counts require staff feed',
    next: 'Next',
    idleDept: 'Open',
    idleTitle: 'No token currently in consultation',
    idleSub: 'Please remain seated comfortably. Your token will appear here automatically.',
    connecting: 'Connecting to live queue',
    connectingSub: 'Retrieving active OPD schedules from Sanjeevan Hospital.',
    offlineTitle: 'Live queue temporarily unavailable',
    offlineSub: 'Unable to reach the hospital queue service. Retrying automatically every 5 seconds.',
    retry: 'Retry now',
    announcements: 'Notice',
    live: 'Live',
    reconnecting: 'Reconnecting',
    offline: 'Offline',
    assignedOnCall: 'Assigned when called',
    estLabel: 'est.',
    messages: [
      'OPD Hours: Mon – Sat, 9:00 AM – 6:00 PM  ·  Please keep your appointment QR pass or token number ready.',
      '24/7 Emergency & Trauma Desk: Ground Floor (Room 001)  ·  Ambulance: +91 95526 25262 / 112.',
      'Please proceed directly to your assigned room when your token number is called.',
    ],
  },
  hi: {
    signageTag: 'ओपीडी कतार',
    nowServing: 'वर्तमान में जारी',
    nowCalling: 'कृपया ध्यान दें',
    doctor: 'परामर्श चिकित्सक',
    room: 'परामर्श कक्ष',
    proceed: 'कृपया शांतिपूर्वक अपने परामर्श कक्ष में जाएं।',
    nextPatient: 'अगला टोकन',
    waitingStatus: 'प्रतीक्षा में',
    waitingTotal: 'प्रतीक्षा',
    deptQueue: 'विभाग-वार कतार',
    waitingQueue: 'प्रतीक्षा सूची',
    inConsultation: 'परामर्श जारी',
    inConsultShort: 'परामर्श जारी',
    called: 'बुलाया गया',
    completed: 'पूर्ण',
    completedNote: 'पूर्ण संख्या स्टाफ फीड से',
    next: 'अगला',
    idleDept: 'उपलब्ध',
    idleTitle: 'वर्तमान में कोई टोकन बुलाया नहीं गया है',
    idleSub: 'कृपया आराम से प्रतीक्षा करें। आपका टोकन स्वतः स्क्रीन पर दिखाई देगा।',
    connecting: 'लाइव कतार से जुड़ रहे हैं',
    connectingSub: 'संजीवन हॉस्पिटल से वर्तमान ओपीडी जानकारी प्राप्त की जा रही है।',
    offlineTitle: 'लाइव कतार अस्थायी रूप से अनुपलब्ध',
    offlineSub: 'हॉस्पिटल कतार सेवा से संपर्क नहीं हो पा रहा। हर 5 सेकंड में पुनः प्रयास जारी है।',
    retry: 'पुनः प्रयास करें',
    announcements: 'सूचना',
    live: 'लाइव',
    reconnecting: 'पुनः जुड़ रहा है',
    offline: 'ऑफलाइन',
    assignedOnCall: 'कॉल के समय निर्धारित',
    estLabel: 'अनु.',
    messages: [
      'ओपीडी समय: सोम – शनि, सुबह 9:00 – शाम 6:00  ·  कृपया अपना क्यूआर पास या टोकन नंबर तैयार रखें।',
      '24/7 आपातकालीन एवं ट्रॉमा डेस्क: भूतल (रूम 001)  ·  एम्बुलेंस: +91 95526 25262 / 112।',
      'आपका टोकन बुलाए जाने पर कृपया सीधे अपने निर्धारित परामर्श कक्ष में जाएं।',
    ],
  },
  mr: {
    signageTag: 'ओपीडी रांग',
    nowServing: 'सध्या सुरू',
    nowCalling: 'कृपया लक्ष द्या',
    doctor: 'तज्ञ डॉक्टर',
    room: 'तपासणी कक्ष',
    proceed: 'कृपया शांतपणे आपल्या तपासणी कक्षात जावे.',
    nextPatient: 'पुढील टोकन',
    waitingStatus: 'प्रतीक्षेत',
    waitingTotal: 'प्रतीक्षेत',
    deptQueue: 'विभागनिहाय रांग',
    waitingQueue: 'प्रतीक्षा यादी',
    inConsultation: 'तपासणी सुरू',
    inConsultShort: 'तपासणी सुरू',
    called: 'बोलावले',
    completed: 'पूर्ण',
    completedNote: 'पूर्ण संख्या स्टाफ फीडवर',
    next: 'पुढील',
    idleDept: 'उपलब्ध',
    idleTitle: 'सध्या कोणतेही टोकन बोलावलेले नाही',
    idleSub: 'कृपया आरामात प्रतीक्षा करा. तुमचे टोकन आपोआप स्क्रीनवर दिसेल.',
    connecting: 'थेट रांगेशी जोडत आहोत',
    connectingSub: 'संजीवन हॉस्पिटलमधून सध्याची ओपीडी माहिती मिळवली जात आहे.',
    offlineTitle: 'थेट रांग तात्पुरती उपलब्ध नाही',
    offlineSub: 'हॉस्पिटल रांग सेवेशी संपर्क होत नाही. दर 5 सेकंदांनी पुन्हा प्रयत्न सुरू आहे.',
    retry: 'पुन्हा प्रयत्न करा',
    announcements: 'सूचना',
    live: 'थेट',
    reconnecting: 'पुन्हा जोडत आहे',
    offline: 'ऑफलाइन',
    assignedOnCall: 'बोलावताना कळवले जाईल',
    estLabel: 'अंदाजे',
    messages: [
      'ओपीडी वेळ: सोम – शनि, स. 9:00 – सायं. 6:00  ·  कृपया तुमचा क्यूआर पास किंवा टोकन क्रमांक तयार ठेवा.',
      '24/7 आपत्कालीन व ट्रॉमा डेस्क: तळमजला (रूम 001)  ·  रुग्णवाहिका: +91 95526 25262 / 112.',
      'तुमचे टोकन बोलावल्यावर कृपया थेट आपल्या तपासणी कक्षात जावे.',
    ],
  },
};

export function buildSpeechMessage(item, langCode) {
  const { tokenNumber, doctorName, room } = item;
  if (langCode === 'hi') {
    if (doctorName && room) return `टोकन नंबर ${tokenNumber}. कृपया ${room} में ${doctorName} के पास जाएं।`;
    if (room) return `टोकन नंबर ${tokenNumber}. कृपया ${room} में जाएं।`;
    return `टोकन नंबर ${tokenNumber}. कृपया अपने परामर्श कक्ष में जाएं।`;
  }
  if (langCode === 'mr') {
    if (doctorName && room) return `टोकन क्रमांक ${tokenNumber}. कृपया ${room} मध्ये ${doctorName} यांच्याकडे जावे.`;
    if (room) return `टोकन क्रमांक ${tokenNumber}. कृपया ${room} मध्ये जावे.`;
    return `टोकन क्रमांक ${tokenNumber}. कृपया आपल्या तपासणी कक्षात जावे.`;
  }
  if (doctorName && room) return `Token ${tokenNumber}. Please proceed to ${doctorName}, ${room}.`;
  if (room) return `Token ${tokenNumber}. Please proceed to ${room}.`;
  return `Token ${tokenNumber}. Please proceed to your consultation room.`;
}
