/**
 * Deterministic, multilingual (EN / HI / MR + Hinglish) structured symptom triage engine.
 * Safety-first: ALWAYS checks red-flag emergencies first before routine OPD routing.
 * Not a medical diagnosis tool — purely OPD navigation & emergency escalation guidance.
 */

export const RED_FLAG_ITEMS = [
  {
    id: 'chest_pain',
    label: {
      en: 'Severe chest pain, pressure, tightness, or pain spreading to left arm / jaw',
      hi: 'सीने में तेज़ दर्द, दबाव, या बाएँ हाथ / जबड़े तक फैलता दर्द',
      mr: 'छातीत तीव्र दुखणे, दाब किंवा डाव्या हातापर्यंत / जबड्यापर्यंत जाणारी वेदना',
    },
  },
  {
    id: 'breathing',
    label: {
      en: 'Severe difficulty breathing, blue lips, gasping, or choking',
      hi: 'साँस लेने में गंभीर तकलीफ़, होंठ नीले पड़ना, या घुटन',
      mr: 'श्वास घेण्यास तीव्र त्रास, ओठ निळे पडणे किंवा गुदमरणे',
    },
  },
  {
    id: 'stroke',
    label: {
      en: 'Sudden face drooping, slurred speech, confusion, or one-sided weakness',
      hi: 'अचानक चेहरे का टेढ़ा होना, बोलने में दिक्कत, या एक तरफ़ कमज़ोरी',
      mr: 'अचानक चेहरा वाकडा होणे, बोलण्यात अडचण किंवा एका बाजूचा अशक्तपणा',
    },
  },
  {
    id: 'bleeding_trauma',
    label: {
      en: 'Uncontrolled bleeding, major accident, head injury, or unconsciousness',
      hi: 'अनियंत्रित खून बहना, बड़ा हादसा, सिर की चोट, या बेहोशी',
      mr: 'अनियंत्रित रक्तस्त्राव, मोठा अपघात, डोक्याला दुखापत किंवा बेशुद्ध होणे',
    },
  },
  {
    id: 'seizure_newborn',
    label: {
      en: 'Seizure / fits, stiff neck with high fever, or fever in a baby under 3 months',
      hi: 'दौरे / मिर्गी, तेज़ बुख़ार के साथ गर्दन अकड़ना, या 3 महीने से छोटे शिशु को बुख़ार',
      mr: 'झटके येणे, तीव्र तापासह मान आखडणे किंवा ३ महिन्यांपेक्षा लहान बाळाला ताप',
    },
  },
];

export const SYMPTOM_CHIPS = [
  // General Medicine
  { id: 'fever', dept: 'General Medicine', label: { en: 'Fever / chills', hi: 'बुख़ार / ठंड लगना', mr: 'ताप / थंडी वाजणे' }, pediatricRedirect: true },
  { id: 'cough_cold', dept: 'General Medicine', label: { en: 'Cough / cold / flu', hi: 'खाँसी / सर्दी / ज़ुकाम', mr: 'खोकला / सर्दी' }, pediatricRedirect: true },
  { id: 'stomach', dept: 'General Medicine', label: { en: 'Stomach pain / vomiting', hi: 'पेट दर्द / उल्टी / दस्त', mr: 'पोटदुखी / उलट्या / जुलाब' }, pediatricRedirect: true },
  { id: 'diabetes_bp', dept: 'General Medicine', label: { en: 'Diabetes / BP follow-up', hi: 'शुगर / बीपी जांच', mr: 'मधुमेह / बीपी तपासणी' } },
  { id: 'headache', dept: 'General Medicine', label: { en: 'Headache / weakness', hi: 'सिरदर्द / कमज़ोरी', mr: 'डोकेदुखी / अशक्तपणा' } },

  // Cardiology
  { id: 'palpitations', dept: 'Cardiology', label: { en: 'Fast / irregular heartbeat', hi: 'दिल की तेज़ / अनियमित धड़कन', mr: 'हृदयाचे ठोके वेगवान / अनियमित' }, urgentIfSevere: true },
  { id: 'mild_sob', dept: 'Cardiology', label: { en: 'Breathlessness on stairs / exertion', hi: 'सीढ़ियाँ चढ़ने पर साँस फूलना', mr: 'जिना चढताना दम लागणे' }, urgentIfSevere: true },
  { id: 'chest_check', dept: 'Cardiology', label: { en: 'Mild chest discomfort / ECG check', hi: 'हल्की छाती में बेचैनी / ECG', mr: 'छातीत सौम्य अस्वस्थता / ECG' }, urgentIfSevere: true },
  { id: 'feet_swelling', dept: 'Cardiology', label: { en: 'Swelling in both feet / ankles', hi: 'दोनों पैरों में सूजन', mr: 'दोन्ही पायांवर सूज' } },

  // Orthopedics
  { id: 'joint_pain', dept: 'Orthopedics', label: { en: 'Knee / joint pain', hi: 'घुटने / जोड़ों में दर्द', mr: 'गुडघे / सांधेदुखी' } },
  { id: 'back_neck', dept: 'Orthopedics', label: { en: 'Back / neck / spine pain', hi: 'कमर / गर्दन दर्द', mr: 'पाठ / मान दुखणे' } },
  { id: 'sprain', dept: 'Orthopedics', label: { en: 'Sprain / sports injury / fall', hi: 'मोच / खेल चोट / गिरना', mr: 'लचक / खेळात दुखापत' } },
  { id: 'fracture_fu', dept: 'Orthopedics', label: { en: 'Fracture / cast follow-up', hi: 'फ्रैक्चर / प्लास्टर फॉलो-अप', mr: 'हाड मोडणे / प्लास्टर तपासणी' } },

  // Pediatrics
  { id: 'child_vax', dept: 'Pediatrics', label: { en: 'Vaccination / growth check', hi: 'टीकाकरण / बच्चों का विकास', mr: 'लसीकरण / मुलांची वाढ तपासणी' } },
  { id: 'child_cry', dept: 'Pediatrics', label: { en: 'Child poor appetite / crying', hi: 'बच्चे को भूख न लगना / चिड़चिड़ापन', mr: 'मूल जेवत नाही / खूप रडणे' } },

  // ENT
  { id: 'sore_throat', dept: 'ENT', label: { en: 'Sore throat / tonsils / voice', hi: 'गले में दर्द / टॉन्सिल / आवाज़', mr: 'घसा दुखणे / टॉन्सिल / आवाज बसणे' } },
  { id: 'ear_pain', dept: 'ENT', label: { en: 'Ear pain / discharge / ringing', hi: 'कान दर्द / बहना / आवाज़ आना', mr: 'कान दुखणे / स्राव / शिट्टी वाजणे' } },
  { id: 'sinus', dept: 'ENT', label: { en: 'Sinus / blocked nose / allergy', hi: 'साइनस / बंद नाक / एलर्जी', mr: 'सायनस / नाक बंद / ॲलर्जी' } },
  { id: 'vertigo', dept: 'ENT', label: { en: 'Dizziness / spinning (vertigo)', hi: 'चक्कर आना (वर्टिगो)', mr: 'चक्कर येणे (व्हर्टिगो)' } },
];

const RED_FLAG_KEYWORDS = [
  'chest pain', 'heart attack', 'left arm pain', 'crushing chest', 'chhati me dard', 'seene me dard', 'sine me dard', 'सीने में दर्द', 'छातीत दुख',
  'cannot breathe', "can't breathe", 'difficulty breathing', 'shortness of breath', 'choking', 'blue lips', 'saans nahi', 'sans nahi', 'साँस नहीं', 'सांस लेने में तकलीफ', 'श्वास घेण्यास',
  'stroke', 'paralysis', 'face droop', 'slurred speech', 'lakwa', 'लकवा', 'पक्षाघात',
  'unconscious', 'fainted', 'behosh', 'बेहोश', 'बेशुद्ध',
  'severe bleeding', 'heavy bleeding', 'blood vomiting', 'khun beh', 'खून बह', 'रक्तस्त्राव',
  'seizure', 'convulsion', 'fits', 'daura', 'दौरे', 'झटके', 'head injury', 'poison', 'snake bite', 'accident', 'burn',
];

const DEPT_KEYWORDS = [
  { dept: 'Cardiology', words: ['heart', 'cardiac', 'ecg', 'echo', 'palpitation', 'dhadkan', 'dil ', 'chest', 'chhati', 'छाती', 'हृदय', 'धड़कन', 'ठोके'] },
  { dept: 'Orthopedics', words: ['bone', 'fracture', 'knee', 'joint', 'spine', 'back pain', 'slip disc', 'sprain', 'ortho', 'arthritis', 'ghutn', 'kamar', 'haddi', 'plaster', 'घुटने', 'कमर', 'हड्डी', 'गुडघ', 'पाठ', 'सांध'] },
  { dept: 'ENT', words: ['ear', 'nose', 'throat', 'tonsil', 'sinus', 'vertigo', 'hearing', 'ringing', 'hoarse', 'kan ', 'kaan', 'gala', 'naak', 'कान', 'नाक', 'गला', 'घसा', 'टॉन्सिल', 'साइनस', 'चक्कर', 'chakkar'] },
  { dept: 'Pediatrics', words: ['baby', 'infant', 'newborn', 'toddler', 'child', 'kid', 'vaccin', 'immuniz', 'bacch', 'bachch', 'बच्च', 'शिशु', 'बाळ', 'लसीकरण', 'टीका'] },
  { dept: 'General Medicine', words: ['fever', 'bukhar', 'tap', 'cold', 'cough', 'khansi', 'flu', 'stomach', 'pet', 'vomit', 'diarrhea', 'loose motion', 'sugar', 'diabetes', 'thyroid', 'headache', 'sir dard', 'weakness', 'बुखार', 'ताप', 'खांसी', 'खोकला', 'पोट', 'पेट', 'मधुमेह', 'शुगर'] },
];

export function detectRedFlagKeywords(freeText = '') {
  const normalized = String(freeText || '').toLowerCase().trim();
  if (!normalized) return [];
  return RED_FLAG_KEYWORDS.filter((kw) => normalized.includes(kw));
}

export function evaluateTriage({
  ageGroup = 'adult',
  checkedRedFlags = [],
  selectedChipIds = [],
  freeText = '',
  duration = 'days',
  severity = 'moderate',
} = {}) {
  const typedRedFlags = detectRedFlagKeywords(freeText);
  const allRedFlags = Array.from(new Set([...(checkedRedFlags || []), ...typedRedFlags]));

  if (allRedFlags.length > 0) {
    return {
      isEmergency: true,
      priority: 'emergency',
      departmentName: 'Emergency & Casualty',
      matchedRedFlags: allRedFlags,
      reason: 'Red-flag warning sign detected — immediate emergency evaluation required.',
      urgentNote: 'Call +91 95526 25262 or 112 immediately. Do not wait in routine OPD queue.',
    };
  }

  const scores = {
    'General Medicine': 0,
    Cardiology: 0,
    Orthopedics: 0,
    Pediatrics: 0,
    ENT: 0,
  };

  let hasUrgentChip = false;
  let hasPediatricRedirect = false;
  const selectedChips = SYMPTOM_CHIPS.filter((c) => selectedChipIds.includes(c.id));
  for (const chip of selectedChips) {
    scores[chip.dept] = (scores[chip.dept] || 0) + 3;
    if (chip.urgentIfSevere) hasUrgentChip = true;
    if (chip.pediatricRedirect) hasPediatricRedirect = true;
  }

  const text = String(freeText || '').toLowerCase();
  if (text) {
    for (const rule of DEPT_KEYWORDS) {
      for (const word of rule.words) {
        if (text.includes(word)) scores[rule.dept] = (scores[rule.dept] || 0) + 2;
      }
    }
  }

  // Severe cardiac/breathing chip escalates to emergency alert safely
  if (severity === 'severe' && hasUrgentChip) {
    return {
      isEmergency: true,
      priority: 'emergency',
      departmentName: 'Emergency & Casualty',
      matchedRedFlags: ['severe_cardiopulmonary_symptom'],
      reason: 'Severe cardiac or breathlessness symptoms require immediate Casualty / ECG assessment.',
      urgentNote: 'Proceed directly to Ground Floor 24/7 Emergency or call +91 95526 25262.',
    };
  }

  // Age-based Pediatric routing for common child illnesses when no Ortho/ENT specialty clearly dominates
  if (ageGroup === 'child') {
    const topNonPed = Math.max(scores.Cardiology, scores.Orthopedics, scores.ENT);
    if (hasPediatricRedirect || topNonPed === 0) {
      scores.Pediatrics += 4;
    }
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [bestDept, bestScore] = sorted[0];
  const recommendedDept = bestScore > 0 ? bestDept : ageGroup === 'child' ? 'Pediatrics' : 'General Medicine';

  const priority =
    severity === 'severe' || (severity === 'moderate' && duration === 'today' && recommendedDept === 'Cardiology')
      ? 'urgent'
      : 'routine';

  return {
    isEmergency: false,
    priority,
    departmentName: recommendedDept,
    matchedRedFlags: [],
    reason:
      bestScore > 0
        ? `Matched your reported symptoms to ${recommendedDept}${ageGroup === 'child' && recommendedDept === 'Pediatrics' ? ' (Pediatric care)' : ''}.`
        : `Default primary triage recommends ${recommendedDept} for an initial evaluation.`,
    urgentNote:
      priority === 'urgent'
        ? 'Priority same-day OPD consultation recommended. If symptoms worsen suddenly, visit 24/7 Emergency.'
        : 'Book a guaranteed OPD slot or take a live walk-in token.',
  };
}
