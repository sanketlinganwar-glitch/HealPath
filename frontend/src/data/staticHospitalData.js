// Static Hospital Fallback Data for Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal
// Ensures instantaneous zero-latency rendering even during cloud container cold-starts.

export const FALLBACK_DEPARTMENTS = [
  { id: 1, name: 'General Medicine', code: 'G', waiting_count: 3, in_progress_count: 1, active_doctors: 8, avg_consult_min: 10, est_wait_min: 6 },
  { id: 2, name: 'Cardiology', code: 'C', waiting_count: 2, in_progress_count: 1, active_doctors: 3, avg_consult_min: 13, est_wait_min: 26 },
  { id: 3, name: 'Orthopedics', code: 'O', waiting_count: 1, in_progress_count: 1, active_doctors: 4, avg_consult_min: 9, est_wait_min: 4 },
  { id: 4, name: 'Pediatrics', code: 'P', waiting_count: 1, in_progress_count: 0, active_doctors: 2, avg_consult_min: 7, est_wait_min: 4 },
  { id: 5, name: 'ENT', code: 'E', waiting_count: 1, in_progress_count: 0, active_doctors: 2, avg_consult_min: 8, est_wait_min: 8 }
];

const DEPT_NAME_BY_ID = {
  1: 'General Medicine',
  2: 'Cardiology',
  3: 'Orthopedics',
  4: 'Pediatrics',
  5: 'ENT'
};

export const FALLBACK_DOCTORS = [
  [1, 'Dr. Sunil M. Agrawal', 1, 'Chief Surgeon & Laparoscopy Specialist', 'Room 1 (Consultant Suite)', 'busy', 'available', '10:00', '14:00', 'MMC 74218', 'M.B.B.S., M.S. (Gen Surgery)', '/images/doctors/dr_sunil_agrawal.jpg'],
  [2, 'Dr. Vijay S. Kawalkar', 1, 'Senior Consultant Laparoscopic Surgeon', 'Room 2 (Surgical OPD)', 'available', 'available', '11:00', '14:00', 'MMC 65192', 'M.S. (Gen Surgery), FIAGES, FMAS', '/images/doctors/dr_vijay_kawalkar.jpg'],
  [3, 'Dr. H. S. Bora', 1, 'Senior Consultant Physician & Critical Care', 'Room 3 (Medicine Wing)', 'busy', 'available', '10:30', '14:30', 'MMC 58910', 'M.B.B.S., M.D. (Medicine)', '/images/doctors/dr_hs_bora.jpg'],
  [4, 'Dr. Piyush Kalantri', 2, 'Interventional Cardiologist', 'Room 201 (Heart Wing)', 'available', 'available', '10:00', '17:00', 'MMC 71042', 'M.D. (Medicine), D.M. (Cardiology)', '/images/doctors/dr_piyush_kalantri.jpg'],
  [5, 'Dr. Tushar Chhattani', 3, 'Joint Replacement & Orthopedic Surgeon', 'Room 301 (Ortho Wing)', 'busy', 'available', '09:30', '17:00', 'MMC 64320', 'M.S. (Ortho), FIJR, FIAIS', '/images/doctors/dr_tushar_chhattani.jpg'],
  [6, 'Dr. Sheetal S. Agrawal', 4, 'Obstetrics, Gynecology & Maternal Care', 'Room 5 (Women Clinic)', 'available', 'available', '10:00', '15:00', 'MMC 79331', 'M.B.B.S., M.D. (Obst & Gyn)', '/images/doctors/dr_sheetal_agrawal.jpg'],
  [7, 'Dr. Vinay Pande', 1, 'Chest Physician & Pulmonary Care', 'Room 4 (Chest Clinic)', 'available', 'available', '10:00', '14:00', 'MMC 81290', 'M.B.B.S., TDD, PGDCE', '/images/doctors/dr_vinay_pande.jpg'],
  [8, 'Dr. Amol Deshpande', 1, 'Laparoscopic & General Surgeon', 'Room 102 (Surgical Wing)', 'available', 'available', '09:30', '16:00', 'MMC 70215', 'M.S., D.N.B., F.M.A.S.', '/images/doctors/dr_amol_deshpande.jpg'],
  [9, 'Dr. Rajendra Kadukar', 1, 'General & Minimally Invasive Surgeon', 'Room 103 (Surgical Wing)', 'off', 'off_duty', '14:00', '20:00', 'MMC 69410', 'M.B.B.S., M.S., F.M.A.S.', '/images/doctors/dr_rajendra_kadukar.jpg'],
  [10, 'Dr. Durgesh Mahajan', 1, 'Consultant Physician & Diabetology', 'Room 104 (Medicine Wing)', 'available', 'available', '09:00', '16:00', 'MMC 73812', 'M.B.B.S., M.D. (Medicine)', '/images/doctors/dr_durgesh_mahajan.jpg'],
  [11, 'Dr. Hitesh Dudhe', 1, 'Medical Gastroenterology & Endoscopy', 'Room 105 (GI Clinic)', 'available', 'available', '11:00', '18:00', 'MMC 84120', 'M.D., DrNB (Medical Gastroenterology)', '/images/doctors/dr_hitesh_dudhe.jpg'],
  [12, 'Dr. Navin Chhattani', 1, 'Consultant Nephrologist & Kidney Care', 'Room 106 (Dialysis Wing)', 'off', 'off_duty', '12:00', '18:00', 'MMC 81904', 'D.N.B. (Med), D.N.B. (Nephrology)', '/images/doctors/dr_navin_chhattani.jpg'],
  [13, 'Dr. Pramod Jethwani', 1, 'Consultant Urologist & Endo-Urology', 'Room 107 (Urology Clinic)', 'available', 'available', '10:00', '17:00', 'MMC 82715', 'D.N.B. (Gen Surg), DrNB (Urology)', '/images/doctors/dr_pramod_jethwani.jpg'],
  [14, 'Dr. S. Mundhada', 2, 'Cardiac & Critical Care Anesthesiology', 'ICU / Cath Wing', 'available', 'available', '09:00', '16:00', 'MMC 61480', 'M.B.B.S., M.D. (Anesthesiology)', '/images/doctors/dr_s_mundhada.jpg'],
  [15, 'Dr. Pradip Bhojne', 2, 'Intensive Care & Anesthesiology', 'ICU Wing', 'off', 'off_duty', '13:00', '21:00', 'MMC 75310', 'M.B.B.S., M.D. (Anesthesia)', '/images/doctors/dr_pradip_bhojne.jpg'],
  [16, 'Dr. Gauri Bule', 2, 'Critical Care & Perioperative Anesthesia', 'OT Complex', 'available', 'available', '08:30', '15:30', 'MMC 77820', 'M.B.B.S., M.D. (Anesthesia)', '/images/doctors/dr_gauri_bule.jpg'],
  [17, 'Dr. Chetan Singhania', 3, 'Orthopedic & Arthroscopy Surgeon', 'Room 302 (Ortho Wing)', 'off', 'off_duty', '11:00', '19:00', 'MMC 76540', 'M.S. (Orthopedics), FIJR, FIAS', '/images/doctors/dr_chetan_singhania.jpg'],
  [18, 'Dr. Lalit Paldiwal', 3, 'MD Radiology & Sonography', 'Room 6 (Imaging Suite)', 'available', 'available', '09:30', '13:30', 'MMC 68904', 'M.B.B.S., M.D. (Radiodiagnosis)', '/images/doctors/dr_lalit_paldiwal.jpg'],
  [19, 'Dr. Vijaya Kawalkar', 3, 'Clinical Pathology & Hematology', 'Central Pathology Lab', 'available', 'available', '09:00', '17:00', 'MMC 66210', 'M.B.B.S., M.D. (Pathology)', '/images/doctors/dr_vijaya_kawalkar.jpg'],
  [20, 'Dr. Virendra Bubna', 3, 'Clinical Biochemistry & Lab Diagnostics', 'Diagnostics Wing', 'off', 'off_duty', '10:00', '17:00', 'MMC 63890', 'M.B.B.S., M.D. (Biochemistry)', '/images/doctors/dr_virendra_bubna.jpg'],
  [21, 'Dr. Trupti Saraswat', 3, 'Clinical Pathology & Bacteriology', 'Central Pathology Lab', 'available', 'available', '09:30', '16:30', 'MMC 72115', 'M.B.B.S., D.P.B. (Pathology)', '/images/doctors/dr_trupti_saraswat.jpg'],
  [22, 'Dr. Anil Loya', 4, 'Senior Pediatrician & Child Care', 'Room 401 (Pediatric Wing)', 'available', 'available', '09:00', '16:00', 'MMC 64890', 'M.B.B.S., D.C.H. (Pediatrics)', '/images/doctors/dr_anil_loya.jpg'],
  [23, 'Dr. Rekha Mundhada', 4, 'Obstetrics, Gynecology & Maternal Care', 'Room 402 (Women Clinic)', 'off', 'off_duty', '12:00', '19:00', 'MMC 67530', 'M.B.B.S., M.D. (Obst & Gyn)', '/images/doctors/dr_rekha_mundhada.jpg'],
  [24, 'Dr. Ashish Potphode', 5, 'Consultant Ophthalmic Surgeon', 'Room 501 (Eye & ENT Wing)', 'available', 'available', '10:00', '17:00', 'MMC 74910', 'M.B.B.S., M.S. (Ophthalmology)', '/images/doctors/dr_ashish_potphode.jpg'],
  [25, 'Dr. Kalyani Gandhi (Patil)', 5, 'Prosthodontist & Dental Implantologist', 'Room 502 (Dental Suite)', 'available', 'available', '10:00', '18:00', 'MDS 8812', 'B.D.S., M.D.S. (Prosthodontics)', '/images/doctors/dr_kalyani_gandhi.jpg'],
  [26, 'Dr. Ankush M. Sune', 5, 'Dental & Maxillofacial Specialist', 'Room 503 (Dental Suite)', 'off', 'off_duty', '13:00', '20:00', 'MDS 9045', 'B.D.S., M.D.S.', '/images/doctors/dr_ankush_sune.jpg']
].map(([id, name, department_id, specialization, room, status, duty_status, shift_start, shift_end, registration_number, qualification, image_url]) => ({
  id,
  name,
  department_id,
  department_name: DEPT_NAME_BY_ID[department_id],
  specialization,
  room,
  status,
  duty_status,
  shift_start,
  shift_end,
  break_start: '13:00',
  break_end: '14:00',
  registration_number,
  qualification,
  image_url
}));

export const FALLBACK_DISPLAY = {
  departments: [
    {
      department_id: 1,
      department_name: 'General Medicine',
      now_serving: [{ token_number: 'G-003', doctor_name: 'Dr. H. S. Bora', room: 'Room 3 (Medicine Wing)', patient_name: 'Rohan G***' }],
      next_up: ['G-004', 'G-005', 'G-006'],
      waiting_count: 3,
      est_wait_min: 6,
      wait_time_range_min: [5, 10],
      prediction_mode: 'BASELINE'
    },
    {
      department_id: 2,
      department_name: 'Cardiology',
      now_serving: [{ token_number: 'C-002', doctor_name: 'Dr. Piyush Kalantri', room: 'Room 201 (Heart Wing)', patient_name: 'Ananya S***' }],
      next_up: ['C-003', 'C-004'],
      waiting_count: 2,
      est_wait_min: 26,
      wait_time_range_min: [21, 34],
      prediction_mode: 'BASELINE'
    },
    {
      department_id: 3,
      department_name: 'Orthopedics',
      now_serving: [{ token_number: 'O-001', doctor_name: 'Dr. Tushar Chhattani', room: 'Room 301 (Ortho Wing)', patient_name: 'Balkrishna G***' }],
      next_up: ['O-002'],
      waiting_count: 1,
      est_wait_min: 4,
      wait_time_range_min: [3, 7],
      prediction_mode: 'BASELINE'
    },
    {
      department_id: 4,
      department_name: 'Pediatrics',
      now_serving: [],
      next_up: ['P-001'],
      waiting_count: 1,
      est_wait_min: 4,
      wait_time_range_min: [3, 7],
      prediction_mode: 'BASELINE'
    },
    {
      department_id: 5,
      department_name: 'ENT',
      now_serving: [],
      next_up: ['E-001'],
      waiting_count: 1,
      est_wait_min: 8,
      wait_time_range_min: [6, 12],
      prediction_mode: 'BASELINE'
    }
  ]
};
