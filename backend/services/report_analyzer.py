"""
HealPath AI Medical Report Analyzer Service
Supports Multimodal Vision OCR (Google Gemini 2.5 Flash) + Deterministic Clinical Lab Parser
with verified Indian lab reference ranges and simple English / Hindi / Marathi explanations.
"""

import json
import logging
import os
import re
import zlib
from typing import Any, Dict, List, Optional, Tuple

from backend.services.ai_service import get_gemini_client

logger = logging.getLogger("healpath.report_analyzer")

MAX_REPORT_FILE_BYTES = 1800 * 1024  # Keeps payload comfortably below API body cap (2 MB)

REPORT_ANALYZER_DISCLAIMER = (
    "AI Report Analysis is educational support for patients and pre-screening assistance for doctors — "
    "NOT a medical diagnosis. Please consult a qualified physician at Sanjeevan Hospital to interpret results clinically."
)

ALLOWED_REPORT_MIMES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
}

# Unified Clinical Reference Table for Common CBC, Sugar, Lipid, Liver, Kidney & Thyroid Biomarkers
CLINICAL_LAB_MARKERS: List[Dict[str, Any]] = [
    {
        "code": "hemoglobin",
        "name": "Hemoglobin (Hb)",
        "category": "cbc",
        "aliases": [r"hemoglobin", r"haemoglobin", r"\bhb\b", r"\bhgb\b"],
        "unit": "g/dL",
        "low": 12.0,
        "high": 17.0,
        "critical_low": 8.0,
        "critical_high": 20.0,
        "ref_label": "12.0 – 17.0 g/dL",
        "meaning_en": "Carries oxygen from lungs to all body organs. Low level indicates anemia or weakness.",
        "meaning_hi": "यह खून में ऑक्सीजन ले जाने वाला मुख्य प्रोटीन है। कम होने का मतलब खून की कमी (एनीमिया) या कमजोरी हो सकता है।",
        "meaning_mr": "रक्तात ऑक्सिजन वाहून नेणारा मुख्य घटक. प्रमाण कमी असल्यास रक्तक्षय (अ‍ॅनिमिया) किंवा थकवा जाणवू शकतो.",
    },
    {
        "code": "wbc",
        "name": "Total WBC Count (TLC)",
        "category": "cbc",
        "aliases": [r"total\s+wbc(?:\s+count)?", r"\bwbc(?:\s+count)?\b", r"\btlc\b", r"total\s+leukocyte\s+count", r"white\s+blood\s+cells?"],
        "unit": "/µL",
        "low": 4000.0,
        "high": 11000.0,
        "critical_low": 2000.0,
        "critical_high": 20000.0,
        "ref_label": "4,000 – 11,000 /µL",
        "meaning_en": "White blood cells fight infections. High count often points to infection or inflammation.",
        "meaning_hi": "सफेद रक्त कोशिकाएं शरीर को संक्रमण से बचाती हैं। बढ़ी हुई संख्या संक्रमण या सूजन का संकेत हो सकती है।",
        "meaning_mr": "पांढऱ्या रक्तपेशी संसर्गाशी लढतात. प्रमाण वाढल्यास शरीरात संसर्ग किंवा सूज असण्याची शक्यता असते.",
    },
    {
        "code": "platelets",
        "name": "Platelet Count",
        "category": "cbc",
        "aliases": [r"platelet(?:\s+count)?", r"platelets", r"\bplt\b", r"thrombocytes"],
        "unit": "/µL",
        "low": 150000.0,
        "high": 450000.0,
        "critical_low": 50000.0,
        "critical_high": 700000.0,
        "ref_label": "1,50,000 – 4,50,000 /µL",
        "meaning_en": "Helps blood clot and stops bleeding. Low count requires close doctor watch (e.g. viral fever/dengue).",
        "meaning_hi": "प्लेटलेट्स खून का थक्का जमाने में मदद करते हैं। कम होने पर (जैसे डेंगू/वायरल बुखार) तुरंत डॉक्टर की सलाह जरूरी है।",
        "meaning_mr": "रक्त गोठवण्यास प्लेटलेट्स मदत करतात. कमी झाल्यास (उदा. डेंग्यू किंवा व्हायरल ताप) डॉक्टरांची तपासणी आवश्यक असते.",
    },
    {
        "code": "rbc",
        "name": "RBC Count",
        "category": "cbc",
        "aliases": [r"\brbc(?:\s+count)?\b", r"red\s+blood\s+cells?"],
        "unit": "million/µL",
        "low": 4.2,
        "high": 5.9,
        "critical_low": 3.0,
        "critical_high": 7.0,
        "ref_label": "4.2 – 5.9 million/µL",
        "meaning_en": "Red blood cells transport oxygen throughout the body.",
        "meaning_hi": "लाल रक्त कोशिकाएं पूरे शरीर में ऑक्सीजन पहुंचाती हैं।",
        "meaning_mr": "तांबड्या रक्तपेशी संपूर्ण शरीरात ऑक्सिजन पोहोचवतात.",
    },
    {
        "code": "hematocrit",
        "name": "Hematocrit (PCV)",
        "category": "cbc",
        "aliases": [r"hematocrit", r"haematocrit", r"\bpcv\b", r"\bhct\b", r"packed\s+cell\s+volume"],
        "unit": "%",
        "low": 36.0,
        "high": 50.0,
        "critical_low": 24.0,
        "critical_high": 60.0,
        "ref_label": "36 – 50 %",
        "meaning_en": "Percentage of red blood cells in your total blood volume.",
        "meaning_hi": "खून की कुल मात्रा में लाल रक्त कोशिकाओं का प्रतिशत।",
        "meaning_mr": "एकूण रक्तामध्ये तांबड्या रक्तपेशींचे प्रमाण (%).",
    },
    {
        "code": "mcv",
        "name": "MCV",
        "category": "cbc",
        "aliases": [r"\bmcv\b", r"mean\s+corpuscular\s+volume"],
        "unit": "fL",
        "low": 80.0,
        "high": 100.0,
        "critical_low": 65.0,
        "critical_high": 115.0,
        "ref_label": "80 – 100 fL",
        "meaning_en": "Average size of red blood cells; helps classify iron or vitamin B12 anemia.",
        "meaning_hi": "लाल रक्त कोशिकाओं का औसत आकार; यह आयरन या विटामिन B12 की कमी पहचानने में मदद करता है।",
        "meaning_mr": "तांबड्या रक्तपेशींचा सरासरी आकार; लोह किंवा व्हिटॅमिन B12 ची कमतरता ओळखण्यास उपयुक्त.",
    },
    {
        "code": "neutrophils",
        "name": "Neutrophils",
        "category": "cbc",
        "aliases": [r"neutrophils?", r"\bneut\b", r"polymorphs"],
        "unit": "%",
        "low": 40.0,
        "high": 75.0,
        "critical_low": 20.0,
        "critical_high": 90.0,
        "ref_label": "40 – 75 %",
        "meaning_en": "First-responder white cells; high levels often appear in bacterial infections.",
        "meaning_hi": "बैक्टीरियल संक्रमण से लड़ने वाली मुख्य सफेद कोशिकाएं।",
        "meaning_mr": "जिवाणू संसर्गाशी लढणाऱ्या मुख्य पांढऱ्या पेशी.",
    },
    {
        "code": "lymphocytes",
        "name": "Lymphocytes",
        "category": "cbc",
        "aliases": [r"lymphocytes?", r"\blymph\b"],
        "unit": "%",
        "low": 20.0,
        "high": 45.0,
        "critical_low": 10.0,
        "critical_high": 70.0,
        "ref_label": "20 – 45 %",
        "meaning_en": "Immune cells active during viral infections and long-term immunity.",
        "meaning_hi": "वायरल संक्रमण और रोग प्रतिरोधक क्षमता में सक्रिय कोशिकाएं।",
        "meaning_mr": "व्हायरल संसर्ग आणि रोगप्रतिकारक शक्तीमध्ये कार्य करणाऱ्या पेशी.",
    },
    {
        "code": "fbs",
        "name": "Fasting Blood Sugar (FBS)",
        "category": "blood_sugar",
        "aliases": [r"fasting\s+blood\s+(?:sugar|glucose)", r"blood\s+sugar\s*\(?\s*fasting\s*\)?", r"\bfbs\b", r"\bfbg\b", r"fasting\s+glucose"],
        "unit": "mg/dL",
        "low": 70.0,
        "high": 100.0,
        "critical_low": 54.0,
        "critical_high": 250.0,
        "ref_label": "70 – 100 mg/dL",
        "meaning_en": "Blood glucose after 8+ hours of fasting. Above 126 mg/dL suggests diabetes evaluation.",
        "meaning_hi": "खाली पेट ब्लड शुगर का स्तर। 100–125 सीमा पर (प्री-डायबिटीज) और 126+ मधुमेह का संकेत हो सकता है।",
        "meaning_mr": "उपाशीपोटी रक्तातील साखरेचे प्रमाण. जास्त असल्यास मधुमेहाची तपासणी डॉक्टरांकडून करून घ्यावी.",
    },
    {
        "code": "ppbs",
        "name": "Post-Meal Blood Sugar (PPBS)",
        "category": "blood_sugar",
        "aliases": [r"post[\s\-]*(?:prandial|meal)\s+blood\s+(?:sugar|glucose)", r"pp\s+blood\s+(?:sugar|glucose)", r"\bppbs\b", r"\bppbg\b"],
        "unit": "mg/dL",
        "low": 70.0,
        "high": 140.0,
        "critical_low": 54.0,
        "critical_high": 300.0,
        "ref_label": "70 – 140 mg/dL",
        "meaning_en": "Blood sugar measured 2 hours after eating a meal.",
        "meaning_hi": "खाना खाने के 2 घंटे बाद का ब्लड शुगर स्तर।",
        "meaning_mr": "जेवणानंतर २ तासांनी तपासलेली रक्तातील साखर.",
    },
    {
        "code": "rbs",
        "name": "Random Blood Sugar (RBS)",
        "category": "blood_sugar",
        "aliases": [r"random\s+blood\s+(?:sugar|glucose)", r"\brbs\b", r"\bblood\s+sugar\b", r"\bglucose\b"],
        "unit": "mg/dL",
        "low": 70.0,
        "high": 140.0,
        "critical_low": 54.0,
        "critical_high": 300.0,
        "ref_label": "70 – 140 mg/dL",
        "meaning_en": "Blood sugar measured at any time of the day regardless of last meal.",
        "meaning_hi": "दिन के किसी भी समय मापा गया ब्लड शुगर स्तर।",
        "meaning_mr": "दिवसाच्या कोणत्याही वेळी तपासलेली रक्तातील साखर.",
    },
    {
        "code": "hba1c",
        "name": "HbA1c (3-Month Sugar Avg)",
        "category": "blood_sugar",
        "aliases": [r"hba1c", r"hb\s*a1c", r"glycated\s+h(?:a)?emoglobin", r"glycosylated\s+h(?:a)?emoglobin"],
        "unit": "%",
        "low": 4.0,
        "high": 5.6,
        "critical_low": 3.5,
        "critical_high": 9.0,
        "ref_label": "4.0 – 5.6 %",
        "meaning_en": "Shows average blood sugar over the last 3 months. ≥6.5% indicates diabetes control needed.",
        "meaning_hi": "पिछले 3 महीनों का औसत शुगर स्तर दिखाता है। 6.5% या उससे अधिक होने पर शुगर नियंत्रण आवश्यक है।",
        "meaning_mr": "मागील ३ महिन्यांची सरासरी साखर दर्शवते. ६.५% पेक्षा जास्त असल्यास मधुमेह नियंत्रण आवश्यक असते.",
    },
    {
        "code": "cholesterol",
        "name": "Total Cholesterol",
        "category": "lipid",
        "aliases": [r"total\s+cholesterol", r"\bcholesterol\b"],
        "unit": "mg/dL",
        "low": 0.0,
        "high": 200.0,
        "critical_low": None,
        "critical_high": 280.0,
        "ref_label": "< 200 mg/dL",
        "meaning_en": "Total blood cholesterol. Keeping it below 200 mg/dL protects heart arteries.",
        "meaning_hi": "खून में कुल कोलेस्ट्रॉल की मात्रा। इसे 200 से कम रखना दिल के स्वास्थ्य के लिए बेहतर है।",
        "meaning_mr": "रक्तातील एकूण कोलेस्ट्रॉल. २०० पेक्षा कमी ठेवणे हृदयाच्या आरोग्यासाठी उत्तम असते.",
    },
    {
        "code": "ldl",
        "name": "LDL Cholesterol (Bad)",
        "category": "lipid",
        "aliases": [r"\bldl(?:\s+cholesterol)?\b"],
        "unit": "mg/dL",
        "low": 0.0,
        "high": 100.0,
        "critical_low": None,
        "critical_high": 190.0,
        "ref_label": "< 100 mg/dL",
        "meaning_en": "Low-density cholesterol; excess LDL can narrow heart arteries over time.",
        "meaning_hi": "यह 'बैड कोलेस्ट्रॉल' है; अधिक होने पर नसों में जमाव बढ़ सकता है।",
        "meaning_mr": "'वाईट कोलेस्ट्रॉल'; जास्त प्रमाण असल्यास रक्तवाहिन्यांमध्ये अडथळा येण्याचा धोका वाढतो.",
    },
    {
        "code": "hdl",
        "name": "HDL Cholesterol (Good)",
        "category": "lipid",
        "aliases": [r"\bhdl(?:\s+cholesterol)?\b"],
        "unit": "mg/dL",
        "low": 40.0,
        "high": 90.0,
        "critical_low": 25.0,
        "critical_high": None,
        "ref_label": "40 – 90 mg/dL",
        "meaning_en": "Protective 'good' cholesterol that helps clear excess fats from blood.",
        "meaning_hi": "यह 'अच्छा कोलेस्ट्रॉल' है जो दिल की रक्षा करता है। कम होने पर व्यायाम लाभदायक होता है।",
        "meaning_mr": "हृदयाचे रक्षण करणारे 'चांगले कोलेस्ट्रॉल'. प्रमाण ४० पेक्षा जास्त असणे चांगले.",
    },
    {
        "code": "triglycerides",
        "name": "Triglycerides",
        "category": "lipid",
        "aliases": [r"triglycerides?", r"\btgl\b", r"\btg\b"],
        "unit": "mg/dL",
        "low": 0.0,
        "high": 150.0,
        "critical_low": None,
        "critical_high": 500.0,
        "ref_label": "< 150 mg/dL",
        "meaning_en": "Blood fats raised by excess sugar, refined carbs, or oily diet.",
        "meaning_hi": "खून में चर्बी (फैट) की मात्रा; मीठा व तला हुआ कम खाने से नियंत्रित रहता है।",
        "meaning_mr": "रक्तातील मेदाचे प्रमाण; गोड व तेलकट पदार्थ कमी घेतल्यास नियंत्रणात राहते.",
    },
    {
        "code": "creatinine",
        "name": "Serum Creatinine",
        "category": "liver_kidney",
        "aliases": [r"(?:serum\s+)?creatinine", r"\bcreatinine\b"],
        "unit": "mg/dL",
        "low": 0.6,
        "high": 1.3,
        "critical_low": None,
        "critical_high": 2.5,
        "ref_label": "0.6 – 1.3 mg/dL",
        "meaning_en": "Key indicator of kidney filtering function. Elevated levels need kidney review.",
        "meaning_hi": "किडनी की कार्यक्षमता जांचने का मुख्य मानक। बढ़ा होने पर डॉक्टर की जांच आवश्यक है।",
        "meaning_mr": "मूत्रपिंडाचे (किडनीचे) कार्य तपासणारा महत्त्वाचा घटक. प्रमाण वाढल्यास डॉक्टरांचा सल्ला घ्या.",
    },
    {
        "code": "urea",
        "name": "Blood Urea",
        "category": "liver_kidney",
        "aliases": [r"blood\s+urea", r"serum\s+urea", r"\bbun\b"],
        "unit": "mg/dL",
        "low": 15.0,
        "high": 45.0,
        "critical_low": None,
        "critical_high": 90.0,
        "ref_label": "15 – 45 mg/dL",
        "meaning_en": "Protein breakdown waste cleared by the kidneys.",
        "meaning_hi": "किडनी द्वारा साफ किया जाने वाला अपशिष्ट स्तर।",
        "meaning_mr": "किडनीद्वारे शरीराबाहेर टाकल्या जाणाऱ्या घटकाचे प्रमाण.",
    },
    {
        "code": "sgot",
        "name": "SGOT (AST)",
        "category": "liver_kidney",
        "aliases": [r"\bsgot\b", r"\bast\b"],
        "unit": "U/L",
        "low": 5.0,
        "high": 40.0,
        "critical_low": None,
        "critical_high": 120.0,
        "ref_label": "5 – 40 U/L",
        "meaning_en": "Liver enzyme; high values can point to liver stress or inflammation.",
        "meaning_hi": "लिवर का एंजाइम; बढ़ा होने पर लिवर की सूजन या तनाव का संकेत हो सकता है।",
        "meaning_mr": "यकृतातील (लिव्हर) एन्झाइम; प्रमाण वाढल्यास लिव्हरवर ताण किंवा सूज असू शकते.",
    },
    {
        "code": "sgpt",
        "name": "SGPT (ALT)",
        "category": "liver_kidney",
        "aliases": [r"\bsgpt\b", r"\balt\b"],
        "unit": "U/L",
        "low": 5.0,
        "high": 45.0,
        "critical_low": None,
        "critical_high": 120.0,
        "ref_label": "5 – 45 U/L",
        "meaning_en": "Liver-specific enzyme checked for fatty liver or hepatitis.",
        "meaning_hi": "लिवर की सेहत का मुख्य एंजाइम (फैटी लिवर या पीलिया में बढ़ता है)।",
        "meaning_mr": "यकृताच्या आरोग्याचा निर्देशक (फॅटी लिव्हर किंवा काविळीत वाढतो).",
    },
    {
        "code": "bilirubin",
        "name": "Total Bilirubin",
        "category": "liver_kidney",
        "aliases": [r"total\s+bilirubin", r"bilirubin\s*\(?\s*total\s*\)?", r"\bbilirubin\b"],
        "unit": "mg/dL",
        "low": 0.2,
        "high": 1.2,
        "critical_low": None,
        "critical_high": 3.0,
        "ref_label": "0.2 – 1.2 mg/dL",
        "meaning_en": "Yellow pigment processed by the liver; high values can indicate jaundice.",
        "meaning_hi": "बिलीरुबिन बढ़ने पर पीलिया (जॉन्डिस) या लिवर संबंधी जांच की आवश्यकता होती है।",
        "meaning_mr": "बिलीरुबिन वाढल्यास कावीळ किंवा यकृताची तपासणी करणे आवश्यक असते.",
    },
    {
        "code": "tsh",
        "name": "TSH (Thyroid)",
        "category": "thyroid",
        "aliases": [r"\btsh\b", r"thyroid\s+stimulating\s+hormone"],
        "unit": "µIU/mL",
        "low": 0.4,
        "high": 4.5,
        "critical_low": 0.05,
        "critical_high": 15.0,
        "ref_label": "0.4 – 4.5 µIU/mL",
        "meaning_en": "Controls thyroid gland metabolism. High TSH often means hypothyroid; low means hyperthyroid.",
        "meaning_hi": "थायरॉयड हार्मोन संतुलन दर्शाता है। अधिक या कम होने पर डॉक्टर से दवा समायोजन कराएं।",
        "meaning_mr": "थायरॉईड ग्रंथीचे संतुलन दाखवते. प्रमाण कमी-जास्त असल्यास डॉक्टरांचा सल्ला घ्या.",
    },
]

_MARKER_BY_CODE: Dict[str, Dict[str, Any]] = {m["code"]: m for m in CLINICAL_LAB_MARKERS}


def validate_report_upload(
    file_bytes: Optional[bytes],
    content_type: Optional[str],
    filename: Optional[str],
) -> Tuple[Optional[str], Optional[str]]:
    """Validate uploaded report filename, size, MIME type, and header magic bytes."""
    if file_bytes is None:
        return None, None
    if len(file_bytes) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(file_bytes) > MAX_REPORT_FILE_BYTES:
        raise ValueError("Report file exceeds maximum safe upload size (1.8 MB).")

    mime = (content_type or "").split(";")[0].strip().lower()
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.basename(filename or "lab_report"))[:120]

    # Infer fallback MIME from safe extension when browser sends application/octet-stream
    if not mime or mime == "application/octet-stream":
        ext = os.path.splitext(safe_name)[1].lower()
        ext_map = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".pdf": "application/pdf",
            ".txt": "text/plain",
        }
        mime = ext_map.get(ext, mime)

    if mime not in ALLOWED_REPORT_MIMES:
        raise ValueError("Unsupported file type. Upload JPG, PNG, WEBP, PDF, or TXT lab reports.")

    # Verify binary signatures to prevent spoofed file extensions
    if mime in ("image/jpeg", "image/jpg") and not file_bytes.startswith(b"\xff\xd8\xff"):
        raise ValueError("Invalid JPEG image header.")
    if mime == "image/png" and not file_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Invalid PNG image header.")
    if mime == "image/webp" and not (file_bytes.startswith(b"RIFF") and b"WEBP" in file_bytes[:16]):
        raise ValueError("Invalid WEBP image header.")
    if mime == "application/pdf" and not file_bytes.lstrip().startswith(b"%PDF-"):
        raise ValueError("Invalid PDF document header.")

    return ("image/jpeg" if mime == "image/jpg" else mime), safe_name


MAX_PDF_DECOMPRESSED_BYTES_PER_STREAM = 512 * 1024  # 512 KB per stream
MAX_PDF_DECOMPRESSED_BYTES_TOTAL = 2 * 1024 * 1024  # 2 MB aggregate limit
MAX_PDF_STREAM_COUNT = 100


def _bounded_zlib_decompress(stream_data: bytes, max_bytes: int = MAX_PDF_DECOMPRESSED_BYTES_PER_STREAM) -> bytes:
    """Decompress PDF FlateDecode stream with strict output memory bounds to prevent zip bombs."""
    decomp = zlib.decompressobj()
    out = decomp.decompress(stream_data, max_bytes + 1)
    if len(out) > max_bytes or decomp.unconsumed_tail:
        raise ValueError("Compressed PDF stream exceeds safe memory ceiling.")
    tail = decomp.flush(max(0, max_bytes + 1 - len(out)))
    out += tail
    if len(out) > max_bytes:
        raise ValueError("Compressed PDF stream exceeds safe memory ceiling.")
    return out


def extract_text_from_pdf_bytes(raw_bytes: bytes) -> str:
    """Lightweight pure-Python text extractor for digital lab report PDFs."""
    chunks: List[str] = []

    def _collect_pdf_text(blob: bytes) -> None:
        text_content = blob.decode("latin-1", errors="ignore")
        # Extract literal strings from PDF text operators: (text) Tj or [(text)] TJ
        for match in re.finditer(r"\(([^()\\]{2,200})\)", text_content):
            cleaned = re.sub(r"\s+", " ", match.group(1)).strip()
            if cleaned and any(ch.isalpha() for ch in cleaned):
                chunks.append(cleaned)

    _collect_pdf_text(raw_bytes)
    total_decompressed = 0
    for idx, stream_match in enumerate(re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw_bytes, flags=re.DOTALL)):
        if idx >= MAX_PDF_STREAM_COUNT:
            raise ValueError("PDF contains too many compressed streams to safely parse.")
        stream_data = stream_match.group(1)
        if len(stream_data) > MAX_PDF_DECOMPRESSED_BYTES_PER_STREAM:
            raise ValueError("Compressed PDF stream exceeds safe input size limit.")
        remaining = MAX_PDF_DECOMPRESSED_BYTES_TOTAL - total_decompressed
        if remaining <= 0:
            raise ValueError("Total decompressed PDF content exceeds safe memory limit.")
        try:
            decompressed = _bounded_zlib_decompress(
                stream_data,
                max_bytes=min(MAX_PDF_DECOMPRESSED_BYTES_PER_STREAM, remaining),
            )
            total_decompressed += len(decompressed)
            _collect_pdf_text(decompressed)
        except ValueError:
            raise
        except Exception:
            continue

    return "\n".join(chunks[:300]).strip()


def _parse_numeric_value(raw_num: str, raw_suffix: str = "") -> Optional[float]:
    """Normalize numeric lab strings including Indian 'lakh' / 'k' units."""
    clean = raw_num.replace(",", "").strip()
    try:
        val = float(clean)
    except ValueError:
        return None
    suffix = (raw_suffix or "").lower()
    if "lakh" in suffix or "lac" in suffix:
        val *= 100000.0
    elif suffix in ("k", "k/ul", "k/µl", "k/cumm"):
        val *= 1000.0
    return val


def _evaluate_marker_status(value: float, spec: Dict[str, Any]) -> Tuple[str, bool]:
    """Evaluate value against reference bounds uniformly ('normal' | 'low' | 'high' | 'critical')."""
    crit_low = spec.get("critical_low")
    crit_high = spec.get("critical_high")
    low = spec.get("low")
    high = spec.get("high")

    if crit_low is not None and value < crit_low:
        return "critical", True
    if crit_high is not None and value > crit_high:
        return "critical", True
    if low is not None and value < low:
        return "low", True
    if high is not None and value > high:
        return "high", True
    return "normal", False


def _build_parameter_dict(spec: Dict[str, Any], value: float, custom_unit: Optional[str] = None) -> Dict[str, Any]:
    """Build normalized LabParameterOut payload dict from a clinical marker definition."""
    status, is_abnormal = _evaluate_marker_status(value, spec)
    display_val = f"{int(value):,}" if value >= 1000 and value.is_integer() else f"{value:g}"
    return {
        "code": spec["code"],
        "name": spec["name"],
        "value": round(value, 3),
        "display_value": display_val,
        "unit": custom_unit or spec["unit"],
        "reference_range": spec["ref_label"],
        "status": status,
        "is_abnormal": is_abnormal,
        "explanation_en": spec["meaning_en"],
        "explanation_hi": spec["meaning_hi"],
        "explanation_mr": spec["meaning_mr"],
    }


def _match_marker_spec(raw_name: str) -> Optional[Dict[str, Any]]:
    """Find matching clinical marker definition from a test label or OCR string."""
    lower = (raw_name or "").strip().lower()
    if not lower:
        return None
    if lower in _MARKER_BY_CODE:
        return _MARKER_BY_CODE[lower]
    for spec in CLINICAL_LAB_MARKERS:
        for alias_pat in spec["aliases"]:
            if re.search(alias_pat, lower):
                return spec
    return None


def parse_lab_parameters_from_text(raw_text: str) -> List[Dict[str, Any]]:
    """Deterministic clinical OCR regex parser matching lab names and measured values without overlap."""
    if not raw_text:
        return []

    results: List[Dict[str, Any]] = []
    seen_codes: set = set()
    lines = [line.strip() for line in re.split(r"[\r\n;]+", raw_text) if line.strip()]

    for line in lines:
        candidates: List[Tuple[int, int, Dict[str, Any], float]] = []
        for spec in CLINICAL_LAB_MARKERS:
            if spec["code"] in seen_codes:
                continue
            for alias_pat in spec["aliases"]:
                pattern = (
                    rf"(?:{alias_pat})"
                    r"[^0-9\n]{0,28}"
                    r"(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
                    r"\s*(lakh|lac|k(?:/[µu]l|/cumm)?)?"
                )
                match = re.search(pattern, line, flags=re.IGNORECASE)
                if match:
                    val = _parse_numeric_value(match.group(1), match.group(2) or "")
                    if val is not None:
                        candidates.append((match.start(), match.end(), spec, val))
                        break

        # Prioritize earliest match start, breaking ties by longest (most specific) label span
        candidates.sort(key=lambda item: (item[0], -(item[1] - item[0])))
        claimed_spans: List[Tuple[int, int]] = []
        for start, end, spec, val in candidates:
            if spec["code"] in seen_codes:
                continue
            if any(start < c_end and end > c_start for c_start, c_end in claimed_spans):
                continue
            seen_codes.add(spec["code"])
            claimed_spans.append((start, end))
            results.append(_build_parameter_dict(spec, val))

    return results


def _infer_report_metadata(parameters: List[Dict[str, Any]], explicit_title: Optional[str]) -> Tuple[str, str]:
    """Infer concise report category and title from extracted markers."""
    if not parameters:
        return (explicit_title or "Lab Medical Report").strip(), "general"

    counts: Dict[str, int] = {}
    for p in parameters:
        spec = _MARKER_BY_CODE.get(p["code"])
        cat = spec["category"] if spec else "general"
        counts[cat] = counts.get(cat, 0) + 1

    dominant = max(counts.items(), key=lambda kv: kv[1])[0]
    title_map = {
        "cbc": "Complete Blood Count (CBC) Report",
        "blood_sugar": "Blood Sugar & Diabetes Profile",
        "lipid": "Lipid / Cholesterol Profile",
        "liver_kidney": "Liver & Kidney Function Panel",
        "thyroid": "Thyroid Profile (TSH)",
        "general": "Comprehensive Blood Report",
    }
    final_title = (explicit_title or "").strip() or title_map.get(dominant, "Lab Medical Report")
    return final_title[:150], dominant


def _build_multilingual_summaries(
    report_title: str,
    parameters: List[Dict[str, Any]],
    ai_summaries: Optional[Dict[str, str]] = None,
) -> Tuple[str, str, str, str]:
    """Build deterministic fallback or enriched EN/HI/MR summaries + urgency classification."""
    abnormal = [p for p in parameters if p["is_abnormal"]]
    critical = [p for p in parameters if p["status"] == "critical"]

    if critical:
        urgency = "priority"
    elif abnormal:
        urgency = "attention"
    else:
        urgency = "normal"

    ab_names = ", ".join(f"{p['name']} ({p['display_value']} {p['unit']} - {p['status'].upper()})" for p in abnormal)

    if ai_summaries and ai_summaries.get("en") and ai_summaries.get("hi") and ai_summaries.get("mr"):
        return ai_summaries["en"], ai_summaries["hi"], ai_summaries["mr"], urgency

    if not parameters:
        return (
            "No structured test numbers could be automatically recognized. Please ensure clear image focus or verify values directly with a physician.",
            "रिपोर्ट से परीक्षण के अंक स्वतः पहचाने नहीं जा सके। कृपया स्पष्ट फोटो अपलोड करें या डॉक्टर को दिखाएं।",
            "रिपोर्टमधील चाचणीचे आकडे आपोआप ओळखता आले नाहीत. कृपया स्पष्ट फोटो अपलोड करा किंवा डॉक्टरांना दाखवा.",
            "attention",
        )

    if abnormal:
        en = (
            f"Analyzed {len(parameters)} tests in {report_title}. "
            f"{len(abnormal)} out-of-range value(s) highlighted for doctor review: {ab_names}."
        )
        hi = (
            f"{report_title} में {len(parameters)} जांचें पढ़ी गईं। "
            f"{len(abnormal)} मान सामान्य सीमा से बाहर हैं और डॉक्टर समीक्षा के लिए चिह्नित किए गए हैं: {ab_names}।"
        )
        mr = (
            f"{report_title} मधील {len(parameters)} चाचण्या तपासल्या गेल्या. "
            f"{len(abnormal)} चाचण्यांचे प्रमाण सामान्य मर्यादेबाहेर आहे आणि डॉक्टरांच्या तपासणीसाठी ठळक केले आहे: {ab_names}."
        )
    else:
        en = f"Analyzed {len(parameters)} tests in {report_title}. All detected values appear within standard reference ranges."
        hi = f"{report_title} में {len(parameters)} जांचें पढ़ी गईं। सभी पहचाने गए मान सामान्य सीमा के भीतर हैं।"
        mr = f"{report_title} मधील {len(parameters)} चाचण्या तपासल्या गेल्या. सर्व तपासलेले घटक सामान्य मर्यादेत आहेत."

    return en, hi, mr, urgency


def _analyze_with_gemini_ocr(
    raw_bytes: Optional[bytes],
    mime_type: Optional[str],
    fallback_text: str,
    report_title: Optional[str],
) -> Optional[Dict[str, Any]]:
    """Run multimodal Gemini Vision / Text extraction for real medical report images, PDFs, or text."""
    client = get_gemini_client()
    if not client:
        return None

    try:
        from google.genai import types
    except Exception:
        return None

    model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    instruction = (
        "You are an OCR & Clinical Lab Data Extractor for Sanjeevan Multispecialty Hospital, Yavatmal.\n"
        "Extract EVERY blood test / CBC / blood sugar / lipid / kidney / liver / thyroid measurement visible in the report.\n"
        "STRICT RULES:\n"
        "1. Do NOT invent or guess numbers not present in the document.\n"
        "2. Explain findings simply for patients in English, Hindi, and Marathi without prescribing drugs or diagnosing.\n"
        "Return ONLY valid JSON matching:\n"
        '{\n'
        '  "report_title": "Detected report title",\n'
        '  "raw_ocr_text": "Plain text transcription of key lines",\n'
        '  "parameters": [\n'
        '    {"name": "Test name", "value": 10.5, "unit": "g/dL", "reference_range": "12-17 g/dL", '
        '"status": "normal|low|high|critical", "explanation_en": "...", "explanation_hi": "...", "explanation_mr": "..."}\n'
        '  ],\n'
        '  "summary_en": "...",\n'
        '  "summary_hi": "...",\n'
        '  "summary_mr": "..."\n'
        '}'
    )
    if report_title:
        instruction += f"\nProvided report title hint: {report_title}"
    if fallback_text:
        instruction += f"\nAdditional pasted/extracted text:\n{fallback_text[:6000]}"

    parts: List[Any] = [instruction]
    if raw_bytes and mime_type and mime_type != "text/plain":
        parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime_type))

    try:
        response = client.models.generate_content(model=model_name, contents=parts)
        raw_reply = (response.text or "").strip()
        if raw_reply.startswith("```"):
            raw_reply = raw_reply.split("```")[1]
            if raw_reply.lower().startswith("json"):
                raw_reply = raw_reply[4:].strip()
        parsed = json.loads(raw_reply.strip())
        if not isinstance(parsed, dict):
            return None
        return parsed
    except Exception as exc:
        logger.warning("Gemini OCR report extraction failed (%s); falling back to rule parser.", type(exc).__name__)
        return None


def analyze_medical_report(
    *,
    file_bytes: Optional[bytes] = None,
    file_mime: Optional[str] = None,
    report_text: Optional[str] = None,
    report_title: Optional[str] = None,
    use_ai: bool = True,
) -> Dict[str, Any]:
    """
    Execute multimodal OCR / rule-based extraction, standardize out-of-range detection,
    and return structured patient + doctor review analysis in EN, HI, and MR.
    """
    combined_text = (report_text or "").strip()

    if file_bytes and file_mime == "text/plain":
        decoded = file_bytes.decode("utf-8", errors="ignore").strip()
        combined_text = f"{combined_text}\n{decoded}".strip() if combined_text else decoded
    elif file_bytes and file_mime == "application/pdf":
        pdf_text = extract_text_from_pdf_bytes(file_bytes)
        if pdf_text:
            combined_text = f"{combined_text}\n{pdf_text}".strip() if combined_text else pdf_text

    # 1. Try Gemini Vision / Structured OCR first when API key is configured
    gemini_out = _analyze_with_gemini_ocr(file_bytes, file_mime, combined_text, report_title) if use_ai else None
    parameters: List[Dict[str, Any]] = []
    engine = "clinical_rule_parser"
    ai_summaries: Optional[Dict[str, str]] = None
    ai_title: Optional[str] = None

    if gemini_out:
        engine = "gemini_vision_ocr" if (file_bytes and file_mime != "text/plain") else "gemini_clinical_ocr"
        ai_title = gemini_out.get("report_title")
        ocr_transcript = (gemini_out.get("raw_ocr_text") or "").strip()
        if ocr_transcript and not combined_text:
            combined_text = ocr_transcript

        seen_names: set = set()
        for raw_param in gemini_out.get("parameters") or []:
            if not isinstance(raw_param, dict):
                continue
            p_name = str(raw_param.get("name") or "").strip()
            try:
                p_val = float(str(raw_param.get("value")).replace(",", ""))
            except (TypeError, ValueError):
                continue

            spec = _match_marker_spec(p_name)
            if spec:
                if spec["code"] in seen_names:
                    continue
                seen_names.add(spec["code"])
                built = _build_parameter_dict(spec, p_val, custom_unit=str(raw_param.get("unit") or "").strip() or None)
                parameters.append(built)
            else:
                norm_key = re.sub(r"[^a-z0-9]+", "_", p_name.lower()).strip("_") or "lab_marker"
                if norm_key in seen_names:
                    continue
                seen_names.add(norm_key)
                raw_status = str(raw_param.get("status") or "normal").strip().lower()
                status = raw_status if raw_status in ("normal", "low", "high", "critical") else "normal"
                parameters.append({
                    "code": norm_key[:40],
                    "name": p_name[:80],
                    "value": round(p_val, 3),
                    "display_value": f"{p_val:g}",
                    "unit": str(raw_param.get("unit") or "").strip(),
                    "reference_range": str(raw_param.get("reference_range") or "Check Lab Ref").strip(),
                    "status": status,
                    "is_abnormal": status != "normal",
                    "explanation_en": str(raw_param.get("explanation_en") or "Measured lab biomarker.").strip(),
                    "explanation_hi": str(raw_param.get("explanation_hi") or "लैब रिपोर्ट का परीक्षण मान।").strip(),
                    "explanation_mr": str(raw_param.get("explanation_mr") or "लॅब रिपोर्टमधील तपासणी मूल्य.").strip(),
                })

        if gemini_out.get("summary_en") and gemini_out.get("summary_hi") and gemini_out.get("summary_mr"):
            ai_summaries = {
                "en": str(gemini_out["summary_en"]).strip(),
                "hi": str(gemini_out["summary_hi"]).strip(),
                "mr": str(gemini_out["summary_mr"]).strip(),
            }

    # 2. Deterministic regex clinical OCR fallback whenever AI output is absent or missed known markers
    rule_params = parse_lab_parameters_from_text(combined_text)
    if not parameters:
        parameters = rule_params
    else:
        existing_codes = {p["code"] for p in parameters}
        for rp in rule_params:
            if rp["code"] not in existing_codes:
                parameters.append(rp)
                existing_codes.add(rp["code"])

    if not parameters and file_bytes and file_mime and file_mime.startswith("image/") and not combined_text:
        raise ValueError(
            "Image OCR requires cloud Gemini Vision (GEMINI_API_KEY) or pasted report values/text alongside the photo."
        )

    final_title, report_type = _infer_report_metadata(parameters, report_title or ai_title)
    summary_en, summary_hi, summary_mr, urgency = _build_multilingual_summaries(
        final_title,
        parameters,
        ai_summaries=ai_summaries if not rule_params or engine.startswith("gemini") else None,
    )
    abnormal_count = sum(1 for p in parameters if p["is_abnormal"])

    return {
        "report_title": final_title,
        "report_type": report_type,
        "extracted_text": combined_text[:8000] if combined_text else None,
        "parameters": parameters,
        "abnormal_count": abnormal_count,
        "flagged_for_doctor": abnormal_count > 0,
        "overall_urgency": urgency,
        "summary_en": summary_en,
        "summary_hi": summary_hi,
        "summary_mr": summary_mr,
        "extraction_engine": engine,
        "disclaimer": REPORT_ANALYZER_DISCLAIMER,
    }
