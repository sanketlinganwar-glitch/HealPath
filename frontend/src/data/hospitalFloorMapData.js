/**
 * Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal
 * Indicative multi-floor schematic data grounded strictly in real database room names.
 * Note: Coordinates represent a simplified schematic layout for wing/floor orientation.
 */

export const FLOORS = [
  {
    level: 0,
    shortLabel: 'G',
    code: 'Ground Floor',
    label: { en: 'Ground Floor', hi: 'भूतल', mr: 'तळमजला' },
    title: {
      en: 'Ground Floor — Emergency, Reception & Diagnostics',
      hi: 'भूतल — इमरजेंसी, रिसेप्शन और जांच केंद्र',
      mr: 'तळमजला — आपत्कालीन कक्ष, रिसेप्शन व तपासणी',
    },
    subtitle: {
      en: 'Main entrance, 24/7 casualty, cashless TPA desk, radiology & pathology labs',
      hi: 'मुख्य प्रवेश द्वार, 24/7 इमरजेंसी, कैशलेस टीपीए डेस्क, रेडियोलॉजी और लैब',
      mr: 'मुख्य प्रवेशद्वार, 24/7 आपत्कालीन कक्ष, कॅशलेस टीपीए डेस्क, रेडिओलॉजी व लॅब',
    },
    origin: { x: 485, y: 478 }, // Main Entrance (top edge of entrance pill, clear of text)
    originLabel: { en: 'Main Entrance', hi: 'मुख्य द्वार', mr: 'मुख्य प्रवेशद्वार' },
    zones: [
      {
        id: 'g-emergency',
        roomMatch: 'Room 001',
        name: 'Emergency & Trauma (001)',
        wing: 'Casualty Wing',
        kind: 'emergency',
        x: 34, y: 34, w: 235, h: 118,
        entry: { x: 269, y: 94 },
        path: [[485, 478], [312, 478], [312, 94], [269, 94]],
        description: {
          en: '24/7 Ambulance bay, emergency triage & trauma stabilization.',
          hi: '24/7 एम्बुलेंस बे, इमरजेंसी ट्राइएज और ट्रॉमा उपचार।',
          mr: '24/7 रुग्णवाहिका कक्ष, आपत्कालीन ट्रायएज व उपचार.',
        },
        side: 'left',
      },
      {
        id: 'g-room-1',
        roomMatch: 'Room 1 (Consultant Suite)',
        name: 'Room 1 (Consultant Suite)',
        wing: 'Consultant Wing',
        kind: 'opd',
        departmentId: 1,
        x: 34, y: 170, w: 235, h: 88,
        entry: { x: 269, y: 214 },
        path: [[485, 478], [312, 478], [312, 214], [269, 214]],
        side: 'left',
      },
      {
        id: 'g-room-2',
        roomMatch: 'Room 2 (Surgical OPD)',
        name: 'Room 2 (Surgical OPD)',
        wing: 'Surgical OPD',
        kind: 'opd',
        departmentId: 1,
        x: 34, y: 276, w: 235, h: 88,
        entry: { x: 269, y: 320 },
        path: [[485, 478], [312, 478], [312, 320], [269, 320]],
        side: 'left',
      },
      {
        id: 'g-room-3',
        roomMatch: 'Room 3 (Medicine Wing)',
        name: 'Room 3 (Medicine Wing)',
        wing: 'Medicine Wing',
        kind: 'opd',
        departmentId: 1,
        x: 34, y: 382, w: 235, h: 88,
        entry: { x: 269, y: 426 },
        path: [[485, 478], [312, 478], [312, 426], [269, 426]],
        side: 'left',
      },
      {
        id: 'g-reception',
        roomMatch: 'Reception',
        name: 'Main Reception & TPA Desk',
        wing: 'Central Atrium',
        kind: 'facility',
        x: 356, y: 364, w: 260, h: 94,
        entry: { x: 485, y: 458 },
        path: [[485, 478], [485, 458]],
        description: {
          en: 'OPD token kiosk, patient registration, MJPJAY / PM-JAY & cashless insurance helpdesk.',
          hi: 'ओपीडी टोकन कियोस्क, पंजीकरण, MJPJAY / PM-JAY और कैशलेस बीमा डेस्क।',
          mr: 'ओपीडी टोकन किऑस्क, नोंदणी, MJPJAY / PM-JAY व कॅशलेस विमा डेस्क.',
        },
        side: 'center',
      },
      {
        id: 'g-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 478], [312, 478], [312, 166], [485, 166], [485, 142]],
        description: {
          en: 'Wheelchair-accessible lifts & staircase connecting Levels 0–5.',
          hi: 'व्हीलचेयर अनुकूल लिफ्ट और सीढ़ियां (तल 0–5)।',
          mr: 'व्हीलचेअर अनुकूल लिफ्ट व जिने (मजला 0–5).',
        },
        side: 'center',
      },
      {
        id: 'g-room-4',
        roomMatch: 'Room 4 (Chest Clinic)',
        name: 'Room 4 (Chest Clinic)',
        wing: 'Pulmonary Wing',
        kind: 'opd',
        departmentId: 1,
        x: 702, y: 34, w: 264, h: 80,
        entry: { x: 702, y: 74 },
        path: [[485, 478], [658, 478], [658, 74], [702, 74]],
        side: 'right',
      },
      {
        id: 'g-room-5',
        roomMatch: 'Room 5 (Women Clinic)',
        name: 'Room 5 (Women Clinic)',
        wing: 'Maternal Care Wing',
        kind: 'opd',
        departmentId: 4,
        x: 702, y: 126, w: 264, h: 80,
        entry: { x: 702, y: 166 },
        path: [[485, 478], [658, 478], [658, 166], [702, 166]],
        side: 'right',
      },
      {
        id: 'g-room-6',
        roomMatch: 'Room 6 (Imaging Suite)',
        name: 'Room 6 (Imaging Suite)',
        wing: 'Radiology Wing',
        kind: 'diagnostics',
        departmentId: 3,
        x: 702, y: 218, w: 264, h: 80,
        entry: { x: 702, y: 258 },
        path: [[485, 478], [658, 478], [658, 258], [702, 258]],
        side: 'right',
      },
      {
        id: 'g-pathology',
        roomMatch: 'Central Pathology Lab',
        name: 'Central Pathology Lab',
        wing: 'Diagnostics Wing',
        kind: 'diagnostics',
        departmentId: 3,
        x: 702, y: 310, w: 264, h: 80,
        entry: { x: 702, y: 350 },
        path: [[485, 478], [658, 478], [658, 350], [702, 350]],
        side: 'right',
      },
      {
        id: 'g-diagnostics',
        roomMatch: 'Diagnostics Wing',
        name: 'Diagnostics Wing',
        wing: 'Diagnostics Wing',
        kind: 'diagnostics',
        departmentId: 3,
        x: 702, y: 402, w: 264, h: 72,
        entry: { x: 702, y: 438 },
        path: [[485, 478], [658, 478], [658, 438], [702, 438]],
        side: 'right',
      },
    ],
  },
  {
    level: 1,
    shortLabel: '1',
    code: 'First Floor',
    label: { en: 'First Floor', hi: 'पहला तल', mr: 'पहिला मजला' },
    title: {
      en: 'First Floor — Surgical, Medicine & Renal Suites',
      hi: 'पहला तल — सर्जिकल, मेडिसिन और किडनी विंग',
      mr: 'पहिला मजला — सर्जिकल, मेडिसिन व किडनी विभाग',
    },
    subtitle: {
      en: 'Rooms 102–107: General Surgery, Diabetology, Gastroenterology, Dialysis & Urology',
      hi: 'कक्ष 102–107: सर्जरी, डायबिटीज, गैस्ट्रो, डायलिसिस और यूरोलॉजी',
      mr: 'कक्ष 102–107: शस्त्रक्रिया, मधुमेह, गॅस्ट्रो, डायलिसिस व युरोलॉजी',
    },
    origin: { x: 485, y: 142 },
    originLabel: { en: 'Lift & Stairs', hi: 'लिफ्ट / सीढ़ियां', mr: 'लिफ्ट / जिने' },
    zones: [
      {
        id: 'f1-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 142]],
        side: 'center',
      },
      {
        id: 'f1-102',
        roomMatch: 'Room 102 (Surgical Wing)',
        name: 'Room 102 (Surgical Wing)',
        wing: 'Surgical Wing',
        kind: 'opd',
        departmentId: 1,
        x: 42, y: 74, w: 280, h: 112,
        entry: { x: 322, y: 130 },
        path: [[485, 142], [485, 210], [360, 210], [360, 130], [322, 130]],
        side: 'left',
      },
      {
        id: 'f1-103',
        roomMatch: 'Room 103 (Surgical Wing)',
        name: 'Room 103 (Surgical Wing)',
        wing: 'Surgical Wing',
        kind: 'opd',
        departmentId: 1,
        x: 42, y: 212, w: 280, h: 112,
        entry: { x: 322, y: 268 },
        path: [[485, 142], [485, 268], [322, 268]],
        side: 'left',
      },
      {
        id: 'f1-104',
        roomMatch: 'Room 104 (Medicine Wing)',
        name: 'Room 104 (Medicine Wing)',
        wing: 'Medicine Wing',
        kind: 'opd',
        departmentId: 1,
        x: 42, y: 350, w: 280, h: 112,
        entry: { x: 322, y: 406 },
        path: [[485, 142], [485, 406], [322, 406]],
        side: 'left',
      },
      {
        id: 'f1-105',
        roomMatch: 'Room 105 (GI Clinic)',
        name: 'Room 105 (GI Clinic)',
        wing: 'Gastroenterology',
        kind: 'opd',
        departmentId: 1,
        x: 668, y: 74, w: 290, h: 112,
        entry: { x: 668, y: 130 },
        path: [[485, 142], [485, 210], [620, 210], [620, 130], [668, 130]],
        side: 'right',
      },
      {
        id: 'f1-106',
        roomMatch: 'Room 106 (Dialysis Wing)',
        name: 'Room 106 (Dialysis Wing)',
        wing: 'Nephrology & Dialysis',
        kind: 'opd',
        departmentId: 1,
        x: 668, y: 212, w: 290, h: 112,
        entry: { x: 668, y: 268 },
        path: [[485, 142], [485, 268], [668, 268]],
        side: 'right',
      },
      {
        id: 'f1-107',
        roomMatch: 'Room 107 (Urology Clinic)',
        name: 'Room 107 (Urology Clinic)',
        wing: 'Urology Clinic',
        kind: 'opd',
        departmentId: 1,
        x: 668, y: 350, w: 290, h: 112,
        entry: { x: 668, y: 406 },
        path: [[485, 142], [485, 406], [668, 406]],
        side: 'right',
      },
    ],
  },
  {
    level: 2,
    shortLabel: '2',
    code: 'Second Floor',
    label: { en: 'Second Floor', hi: 'दूसरा तल', mr: 'दुसरा मजला' },
    title: {
      en: 'Second Floor — Cardiology, ICU & OT Complex',
      hi: 'दूसरा तल — हृदय रोग, आईसीयू और ऑपरेशन थिएटर',
      mr: 'दुसरा मजला — हृदयविकार, आयसीयू व शस्त्रक्रिया विभाग',
    },
    subtitle: {
      en: 'Heart Wing (Room 201), Cardiac/Cath ICU, Intensive Care & Perioperative OT',
      hi: 'हार्ट विंग (कक्ष 201), कार्डियक/कैथ आईसीयू और ओटी कॉम्प्लेक्स',
      mr: 'हार्ट विंग (कक्ष 201), कार्डियाक/कॅथ आयसीयू व ओटी कॉम्प्लेक्स',
    },
    origin: { x: 485, y: 142 },
    originLabel: { en: 'Lift & Stairs', hi: 'लिफ्ट / सीढ़ियां', mr: 'लिफ्ट / जिने' },
    zones: [
      {
        id: 'f2-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 142]],
        side: 'center',
      },
      {
        id: 'f2-201',
        roomMatch: 'Room 201 (Heart Wing)',
        name: 'Room 201 (Heart Wing)',
        wing: 'Cardiology OPD',
        kind: 'opd',
        departmentId: 2,
        x: 48, y: 162, w: 292, h: 132,
        entry: { x: 340, y: 228 },
        path: [[485, 142], [485, 228], [340, 228]],
        side: 'left',
      },
      {
        id: 'f2-cath',
        roomMatch: 'ICU / Cath Wing',
        name: 'ICU / Cath Wing',
        wing: 'Critical Care',
        kind: 'critical',
        departmentId: 2,
        x: 48, y: 326, w: 292, h: 132,
        entry: { x: 340, y: 392 },
        path: [[485, 142], [485, 392], [340, 392]],
        side: 'left',
      },
      {
        id: 'f2-icu',
        roomMatch: 'ICU Wing',
        name: 'ICU Wing',
        wing: 'Intensive Care',
        kind: 'critical',
        departmentId: 2,
        x: 650, y: 162, w: 300, h: 132,
        entry: { x: 650, y: 228 },
        path: [[485, 142], [485, 228], [650, 228]],
        side: 'right',
      },
      {
        id: 'f2-ot',
        roomMatch: 'OT Complex',
        name: 'OT Complex',
        wing: 'Operation Theatres',
        kind: 'critical',
        departmentId: 2,
        x: 650, y: 326, w: 300, h: 132,
        entry: { x: 650, y: 392 },
        path: [[485, 142], [485, 392], [650, 392]],
        side: 'right',
      },
    ],
  },
  {
    level: 3,
    shortLabel: '3',
    code: 'Third Floor',
    label: { en: 'Third Floor', hi: 'तीसरा तल', mr: 'तिसरा मजला' },
    title: {
      en: 'Third Floor — Orthopedics & Joint Replacement',
      hi: 'तीसरा तल — हड्डी रोग और जॉइंट रिप्लेसमेंट',
      mr: 'तिसरा मजला — अस्थिरोग व सांधेरोपण विभाग',
    },
    subtitle: {
      en: 'Rooms 301–302: Orthopedic Consultation, Arthroscopy & Joint Care Wing',
      hi: 'कक्ष 301–302: ऑर्थोपेडिक परामर्श और जॉइंट केयर विंग',
      mr: 'कक्ष 301–302: अस्थिरोग सल्ला व जॉइंट केअर विंग',
    },
    origin: { x: 485, y: 142 },
    originLabel: { en: 'Lift & Stairs', hi: 'लिफ्ट / सीढ़ियां', mr: 'लिफ्ट / जिने' },
    zones: [
      {
        id: 'f3-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 142]],
        side: 'center',
      },
      {
        id: 'f3-301',
        roomMatch: 'Room 301 (Ortho Wing)',
        name: 'Room 301 (Ortho Wing)',
        wing: 'Ortho Wing',
        kind: 'opd',
        departmentId: 3,
        x: 68, y: 190, w: 300, h: 180,
        entry: { x: 368, y: 280 },
        path: [[485, 142], [485, 280], [368, 280]],
        side: 'left',
      },
      {
        id: 'f3-302',
        roomMatch: 'Room 302 (Ortho Wing)',
        name: 'Room 302 (Ortho Wing)',
        wing: 'Ortho Wing',
        kind: 'opd',
        departmentId: 3,
        x: 622, y: 190, w: 300, h: 180,
        entry: { x: 622, y: 280 },
        path: [[485, 142], [485, 280], [622, 280]],
        side: 'right',
      },
    ],
  },
  {
    level: 4,
    shortLabel: '4',
    code: 'Fourth Floor',
    label: { en: 'Fourth Floor', hi: 'चौथा तल', mr: 'चौथा मजला' },
    title: {
      en: 'Fourth Floor — Pediatrics & Women’s Care',
      hi: 'चौथा तल — बाल रोग और महिला चिकित्सा',
      mr: 'चौथा मजला — बालरोग व स्त्रीरोग विभाग',
    },
    subtitle: {
      en: 'Rooms 401–402: Child Care OPD, Obstetrics & Maternal Clinics',
      hi: 'कक्ष 401–402: बाल रोग ओपीडी और मातृ देखभाल क्लिनिक',
      mr: 'कक्ष 401–402: बालरोग ओपीडी व प्रसूती चिकित्सा',
    },
    origin: { x: 485, y: 142 },
    originLabel: { en: 'Lift & Stairs', hi: 'लिफ्ट / सीढ़ियां', mr: 'लिफ्ट / जिने' },
    zones: [
      {
        id: 'f4-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 142]],
        side: 'center',
      },
      {
        id: 'f4-401',
        roomMatch: 'Room 401 (Pediatric Wing)',
        name: 'Room 401 (Pediatric Wing)',
        wing: 'Pediatric Wing',
        kind: 'opd',
        departmentId: 4,
        x: 68, y: 190, w: 300, h: 180,
        entry: { x: 368, y: 280 },
        path: [[485, 142], [485, 280], [368, 280]],
        side: 'left',
      },
      {
        id: 'f4-402',
        roomMatch: 'Room 402 (Women Clinic)',
        name: 'Room 402 (Women Clinic)',
        wing: 'Maternal Care Wing',
        kind: 'opd',
        departmentId: 4,
        x: 622, y: 190, w: 300, h: 180,
        entry: { x: 622, y: 280 },
        path: [[485, 142], [485, 280], [622, 280]],
        side: 'right',
      },
    ],
  },
  {
    level: 5,
    shortLabel: '5',
    code: 'Fifth Floor',
    label: { en: 'Fifth Floor', hi: 'पांचवां तल', mr: 'पाचवा मजला' },
    title: {
      en: 'Fifth Floor — Ophthalmology, ENT & Dental Suites',
      hi: 'पांचवां तल — नेत्र, ईएनटी और डेंटल सुइट्स',
      mr: 'पाचवा मजला — नेत्र, कान-नाक-घसा व दंत विभाग',
    },
    subtitle: {
      en: 'Rooms 501–503: Eye & ENT Wing and Dental Implant Suites',
      hi: 'कक्ष 501–503: नेत्र व ईएनटी विंग और डेंटल क्लिनिक',
      mr: 'कक्ष 501–503: नेत्र व ईएनटी विंग व दंत चिकित्सा',
    },
    origin: { x: 485, y: 142 },
    originLabel: { en: 'Lift & Stairs', hi: 'लिफ्ट / सीढ़ियां', mr: 'लिफ्ट / जिने' },
    zones: [
      {
        id: 'f5-lift',
        roomMatch: 'Lift',
        name: 'Elevators & Stairs',
        wing: 'Central Core',
        kind: 'lift',
        x: 392, y: 34, w: 186, h: 108,
        entry: { x: 485, y: 142 },
        path: [[485, 142]],
        side: 'center',
      },
      {
        id: 'f5-501',
        roomMatch: 'Room 501 (Eye & ENT Wing)',
        name: 'Room 501 (Eye & ENT Wing)',
        wing: 'Eye & ENT Wing',
        kind: 'opd',
        departmentId: 5,
        x: 48, y: 190, w: 282, h: 180,
        entry: { x: 330, y: 280 },
        path: [[485, 142], [485, 280], [330, 280]],
        side: 'left',
      },
      {
        id: 'f5-502',
        roomMatch: 'Room 502 (Dental Suite)',
        name: 'Room 502 (Dental Suite)',
        wing: 'Dental Suite',
        kind: 'opd',
        departmentId: 5,
        x: 650, y: 128, w: 300, h: 140,
        entry: { x: 650, y: 198 },
        path: [[485, 142], [485, 198], [650, 198]],
        side: 'right',
      },
      {
        id: 'f5-503',
        roomMatch: 'Room 503 (Dental Suite)',
        name: 'Room 503 (Dental Suite)',
        wing: 'Dental Suite',
        kind: 'opd',
        departmentId: 5,
        x: 650, y: 300, w: 300, h: 140,
        entry: { x: 650, y: 370 },
        path: [[485, 142], [485, 370], [650, 370]],
        side: 'right',
      },
    ],
  },
];

export const ALL_FLOOR_ZONES = FLOORS.flatMap((floor) =>
  floor.zones.map((zone) => ({ ...zone, floorLevel: floor.level, floorCode: floor.code }))
);

/** Resolve any DB room string (e.g. "Room 201 (Heart Wing)") to its floor & zone. */
export function findZoneByRoom(rawRoom) {
  const q = String(rawRoom || '').trim().toLowerCase();
  if (!q) return null;

  // 1. Exact or substring match against roomMatch / name
  let found = ALL_FLOOR_ZONES.find(
    (z) => z.roomMatch.toLowerCase() === q || z.name.toLowerCase() === q
  );
  if (found) return found;

  found = ALL_FLOOR_ZONES.find(
    (z) => z.kind !== 'lift' && (q.includes(z.roomMatch.toLowerCase()) || z.roomMatch.toLowerCase().includes(q))
  );
  if (found) return found;

  // 2. Match by room number token (e.g. "room 201" or "room 3")
  const numMatch = q.match(/\broom\s*(\d{1,3})\b/);
  if (numMatch) {
    const targetPrefix = `room ${numMatch[1]}`;
    found = ALL_FLOOR_ZONES.find((z) => {
      const zm = z.name.toLowerCase().match(/\broom\s*(\d{1,3})\b/);
      return zm && `room ${zm[1]}` === targetPrefix;
    });
    if (found) return found;
  }

  return null;
}

/** Generate clean, honest step-by-step walking instructions in EN / HI / MR. */
export function buildWayfindingSteps(zone, lang = 'en') {
  if (!zone) return [];
  const floorLevel = zone.floorLevel ?? 0;
  const turnEn = zone.side === 'left' ? 'left' : zone.side === 'right' ? 'right' : 'straight ahead';
  const turnHi = zone.side === 'left' ? 'बाईं ओर' : zone.side === 'right' ? 'दाईं ओर' : 'सीधे आगे';
  const turnMr = zone.side === 'left' ? 'डावीकडे' : zone.side === 'right' ? 'उजवीकडे' : 'सरळ पुढे';

  if (zone.kind === 'lift') {
    return {
      en: [
        'Enter through the Ground Floor Main Entrance.',
        'Walk straight down the central corridor past the Reception & TPA Desk.',
        'Use the wheelchair-accessible Elevators or Stairs to reach Levels 1–5.',
      ],
      hi: [
        'भूतल मुख्य प्रवेश द्वार से अंदर आएं।',
        'रिसेप्शन और टीपीए डेस्क से सीधे आगे सेंट्रल कॉरिडोर में चलें।',
        'तल 1–5 के लिए व्हीलचेयर अनुकूल लिफ्ट या सीढ़ियों का उपयोग करें।',
      ],
      mr: [
        'तळमजला मुख्य प्रवेशद्वारातून आत या.',
        'रिसेप्शन व टीपीए डेस्कवरून सरळ मध्यवर्ती कॉरिडॉरमध्ये जा.',
        'मजला 1–5 साठी व्हीलचेअर अनुकूल लिफ्ट किंवा जिन्यांचा वापर करा.',
      ],
    }[lang] || [];
  }

  if (floorLevel === 0) {
    return {
      en: [
        'Enter via the Main Entrance on Mahadev Mandir Road.',
        zone.id === 'g-reception'
          ? 'The Main Reception, OPD Token Kiosk & TPA Desk are directly ahead.'
          : `Proceed along the Ground Floor central corridor and turn ${turnEn} toward the ${zone.wing}.`,
        `Look for the signage for ${zone.name}.`,
      ],
      hi: [
        'महादेव मंदिर रोड स्थित मुख्य प्रवेश द्वार से प्रवेश करें।',
        zone.id === 'g-reception'
          ? 'मुख्य रिसेप्शन, टोकन कियोस्क और टीपीए डेस्क ठीक सामने हैं।'
          : `भूतल के मुख्य कॉरिडोर से आगे बढ़ें और ${zone.wing} की ओर ${turnHi} मुड़ें।`,
        `${zone.name} के साइनबोर्ड को देखें।`,
      ],
      mr: [
        'महादेव मंदिर रोडवरील मुख्य प्रवेशद्वारातून आत या.',
        zone.id === 'g-reception'
          ? 'मुख्य रिसेप्शन, टोकन किऑस्क व टीपीए डेस्क थेट समोर आहेत.'
          : `तळमजल्यावरील मुख्य कॉरिडॉरने जाऊन ${zone.wing} कडे ${turnMr} वळा.`,
        `${zone.name} चे दिशाफलक पहा.`,
      ],
    }[lang] || [];
  }

  const floorWord = {
    en: `Level ${floorLevel} (${zone.floorCode})`,
    hi: `तल ${floorLevel} (${zone.floorCode})`,
    mr: `मजला ${floorLevel} (${zone.floorCode})`,
  }[lang] || `Level ${floorLevel}`;

  return {
    en: [
      'Enter through the Ground Floor Main Entrance and walk straight to the Central Lift / Stairs Core.',
      `Take the elevator or stairs to ${floorWord}.`,
      `Exit the lift lobby, follow the corridor, and turn ${turnEn} to ${zone.name}.`,
    ],
    hi: [
      'भूतल मुख्य द्वार से अंदर आएं और सीधे सेंट्रल लिफ्ट / सीढ़ियों तक चलें।',
      `लिफ्ट या सीढ़ियों से ${floorWord} पर जाएं।`,
      `लिफ्ट लॉबी से निकलकर कॉरिडोर से ${turnHi} मुड़ें और ${zone.name} पहुंचें।`,
    ],
    mr: [
      'तळमजला मुख्य प्रवेशद्वारातून आत येऊन सरळ मध्यवर्ती लिफ्ट / जिन्यांकडे जा.',
      `लिफ्ट किंवा जिन्यांनी ${floorWord} वर जा.`,
      `लिफ्ट लॉबीतून बाहेर पडून कॉरिडॉरने ${turnMr} वळा व ${zone.name} येथे पोहोचा.`,
    ],
  }[lang] || [];
}
