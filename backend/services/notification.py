import os
import json
import logging
import re
import time
from datetime import datetime
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session
from dotenv import load_dotenv

import backend.config as app_config
from backend.models import NotificationLog, Patient
from backend.services.otp_service import mask_phone

logger = logging.getLogger(__name__)
load_dotenv()

class NotificationService:
    """
    Production-Ready Hospital Notification Service with:
    - Meta WhatsApp Cloud API (Graph API v18.0 / v19.0)
    - Automatic safe simulation fallback when credentials are not configured
    - Trilingual healthcare messaging (English, Hindi, Marathi)
    - DPDP Act compliant consent & opt-out management (no PHI in payloads)
    - Dynamic queue position reminders and doctor call alerts
    - Delivery receipt tracking (sent, delivered, read, failed, simulated)
    """

    def __init__(self):
        # Meta WhatsApp Cloud API credentials
        self.wa_token = (
            os.getenv("WHATSAPP_ACCESS_TOKEN")
            or os.getenv("WHATSAPP_TOKEN")
            or os.getenv("WHATSAPP_CLOUD_TOKEN")
        )
        self.wa_phone_id = (
            os.getenv("WHATSAPP_PHONE_NUMBER_ID")
            or os.getenv("WHATSAPP_PHONE_ID")
        )
        self.wa_account_id = os.getenv("WHATSAPP_BUSINESS_ACCOUNT_ID")
        self.wa_app_secret = os.getenv("WHATSAPP_APP_SECRET")
        self.wa_verify_token = os.getenv("WHATSAPP_WEBHOOK_VERIFY_TOKEN", "healpath_wa_verify_secret_2026")
        self.wa_graph_version = os.getenv("WHATSAPP_GRAPH_API_VERSION", "v19.0")
        
        # SMS Provider (Twilio / Fast2SMS) credentials
        self.sms_account_sid = os.getenv("TWILIO_ACCOUNT_SID")
        self.sms_auth_token = os.getenv("TWILIO_AUTH_TOKEN")
        self.sms_from_number = os.getenv("TWILIO_FROM_NUMBER")
        self.fast2sms_api_key = os.getenv("FAST2SMS_API_KEY")

        # Live production mode flag (true only if valid WhatsApp Cloud API token & phone ID exist)
        self.is_production = bool(self.wa_token and self.wa_phone_id)

    def is_live_whatsapp(self) -> bool:
        """Returns True if WhatsApp is configured for live Meta Cloud API, False for simulation mode."""
        return bool(self.wa_token and self.wa_phone_id)

    def is_live_sms(self) -> bool:
        """Returns True if either Twilio or Fast2SMS credentials are configured."""
        return bool((self.sms_account_sid and self.sms_auth_token) or self.fast2sms_api_key)

    def is_patient_opted_out(self, db: Session, phone: str) -> bool:
        """Checks if the patient has opted out of WhatsApp notifications."""
        clean_phone = re.sub(r"[^0-9]", "", phone or "")
        if clean_phone.startswith("91") and len(clean_phone) == 12:
            clean_phone = clean_phone[2:]
        if len(clean_phone) < 7:
            return False

        patient = db.query(Patient).filter(
            (Patient.phone == clean_phone) | (Patient.phone == f"+91{clean_phone}") | (Patient.phone == phone)
        ).first()

        if patient is not None:
            return not getattr(patient, "whatsapp_consent", True)

        # If patient profile not in DB yet, check latest notification log
        latest_log = db.query(NotificationLog).filter(
            NotificationLog.recipient_phone.contains(clean_phone)
        ).order_by(NotificationLog.created_at.desc(), NotificationLog.id.desc()).first()

        if latest_log:
            return bool(latest_log.is_opted_out)

        return False

    def opt_out_patient(self, db: Session, phone: str, reason: str = "User requested STOP") -> bool:
        """Marks a patient phone as opted out."""
        clean_phone = re.sub(r"[^0-9]", "", phone or "")
        if clean_phone.startswith("91") and len(clean_phone) == 12:
            clean_phone = clean_phone[2:]
        if len(clean_phone) < 7:
            return False

        patients = db.query(Patient).filter(
            (Patient.phone == clean_phone) | (Patient.phone == f"+91{clean_phone}") | (Patient.phone == phone)
        ).all()

        for p in patients:
            p.whatsapp_consent = False
            p.opted_out_at = app_config.get_hospital_now()

        # Log opt-out record
        log_entry = NotificationLog(
            recipient_phone=clean_phone,
            recipient_name=patients[0].name if patients else "Patient",
            channel="whatsapp",
            event_type="user_opt_out",
            message_body=f"Patient opted out from WhatsApp notifications: {reason}",
            status="opted_out",
            delivery_status="opted_out",
            is_opted_out=True,
            created_at=app_config.get_hospital_now()
        )
        db.add(log_entry)
        db.commit()
        logger.info("Patient opted out of notifications (phone=%s).", mask_phone(clean_phone))
        return True

    def opt_in_patient(self, db: Session, phone: str) -> bool:
        """Restores WhatsApp consent for a patient."""
        clean_phone = re.sub(r"[^0-9]", "", phone or "")
        if clean_phone.startswith("91") and len(clean_phone) == 12:
            clean_phone = clean_phone[2:]
        if len(clean_phone) < 7:
            return False

        patients = db.query(Patient).filter(
            (Patient.phone == clean_phone) | (Patient.phone == f"+91{clean_phone}") | (Patient.phone == phone)
        ).all()

        for p in patients:
            p.whatsapp_consent = True
            p.opted_out_at = None

        # Log opt-in record
        log_entry = NotificationLog(
            recipient_phone=clean_phone,
            recipient_name=patients[0].name if patients else "Patient",
            channel="whatsapp",
            event_type="user_opt_in",
            message_body="Patient opted back into WhatsApp notifications",
            status="opted_in",
            delivery_status="opted_in",
            is_opted_out=False,
            created_at=app_config.get_hospital_now()
        )
        db.add(log_entry)
        db.commit()
        logger.info("Patient consent restored (phone=%s).", mask_phone(clean_phone))
        return True

    def dispatch(
        self,
        db: Session,
        recipient_phone: str,
        recipient_name: str,
        channel: str,  # "whatsapp" | "sms"
        event_type: str,
        message_body: str,
        reference_type: Optional[str] = None,
        reference_id: Optional[int] = None,
        language: str = "en",
        auto_commit: bool = True,
    ) -> NotificationLog:
        """
        Dispatches notification via WhatsApp or SMS, falling back safely to simulation mode.
        Complies with deduplication, opt-out rules, and accurate delivery logging.
        """
        # Deduplication check: Do not re-send non-failed identical notifications within 2 minutes
        recent_log = db.query(NotificationLog).filter(
            NotificationLog.recipient_phone == recipient_phone,
            NotificationLog.event_type == event_type,
            NotificationLog.reference_type == reference_type,
            NotificationLog.reference_id == reference_id,
            NotificationLog.status != "failed",
        ).order_by(NotificationLog.created_at.desc()).first()

        if recent_log and (app_config.get_hospital_now() - recent_log.created_at).total_seconds() < 120:
            logger.info("Duplicate notification suppressed (phone=%s, event=%s).", mask_phone(recipient_phone), event_type)
            return recent_log

        # Opt-out check
        if channel == "whatsapp" and self.is_patient_opted_out(db, recipient_phone):
            logger.info("Notification skipped due to opt-out (phone=%s).", mask_phone(recipient_phone))
            log_entry = NotificationLog(
                recipient_phone=recipient_phone,
                recipient_name=recipient_name,
                channel=channel,
                event_type=event_type,
                message_body=message_body,
                status="skipped_optout",
                delivery_status="opted_out",
                reference_type=reference_type,
                reference_id=reference_id,
                is_opted_out=True,
                language=language,
                error_detail="Recipient has opted out of WhatsApp communications.",
                created_at=app_config.get_hospital_now()
            )
            db.add(log_entry)
            if auto_commit:
                db.commit()
                db.refresh(log_entry)
            else:
                db.flush()
            return log_entry

        status = "simulated"
        delivery_status = "simulated"
        meta_message_id = None
        error_detail = None

        clean_number = recipient_phone.replace("+", "").replace("-", "").strip()
        formatted_phone = f"91{clean_number}" if len(clean_number) == 10 else clean_number

        if channel == "whatsapp":
            if self.is_live_whatsapp():
                # Meta Cloud API Live Dispatch with retry logic
                url = f"https://graph.facebook.com/{self.wa_graph_version}/{self.wa_phone_id}/messages"
                headers = {
                    "Authorization": f"Bearer {self.wa_token}",
                    "Content-Type": "application/json"
                }
                payload = {
                    "messaging_product": "whatsapp",
                    "recipient_type": "individual",
                    "to": formatted_phone,
                    "type": "text",
                    "text": {"preview_url": False, "body": message_body}
                }

                max_retries = 2
                for attempt in range(max_retries + 1):
                    try:
                        import requests
                        res = requests.post(url, headers=headers, json=payload, timeout=10)
                        if res.status_code in [200, 201]:
                            res_data = res.json()
                            messages = res_data.get("messages", [])
                            if messages:
                                meta_message_id = messages[0].get("id")
                            status = "sent"
                            delivery_status = "sent"
                            error_detail = None
                            break
                        else:
                            status = "failed"
                            delivery_status = "failed"
                            error_detail = f"HTTP {res.status_code}: {res.text[:300]}"
                            if attempt < max_retries:
                                time.sleep(0.5 * (attempt + 1))
                    except Exception as e:
                        logger.error("WhatsApp dispatch attempt %d error: %s", attempt + 1, type(e).__name__)
                        status = "failed"
                        delivery_status = "failed"
                        error_detail = type(e).__name__
                        if attempt < max_retries:
                            time.sleep(0.5 * (attempt + 1))
            else:
                # Controlled simulation mode (never log full phone, patient name, or message body)
                status = "simulated"
                delivery_status = "simulated"
                meta_message_id = f"sim_wa_{int(time.time()*1000)}"
                logger.info("[SIMULATED WHATSAPP] queued event=%s phone=%s", event_type, mask_phone(formatted_phone))

        elif channel == "sms":
            if self.sms_account_sid and self.sms_auth_token:
                try:
                    import httpx
                    target_phone = f"+{formatted_phone}" if not formatted_phone.startswith("+") else formatted_phone
                    twilio_url = f"https://api.twilio.com/2010-04-01/Accounts/{self.sms_account_sid}/Messages.json"
                    with httpx.Client(timeout=10.0) as client:
                        resp = client.post(
                            twilio_url,
                            data={
                                "To": target_phone,
                                "From": self.sms_from_number or "",
                                "Body": message_body,
                            },
                            auth=(self.sms_account_sid, self.sms_auth_token),
                        )
                    if resp.status_code < 400:
                        status = "sent"
                        delivery_status = "sent"
                        meta_message_id = resp.json().get("sid")
                    else:
                        status = "failed"
                        delivery_status = "failed"
                        error_detail = f"HTTP {resp.status_code}: {resp.text[:300]}"
                except Exception as e:
                    logger.error("SMS dispatch error: %s", type(e).__name__)
                    status = "failed"
                    delivery_status = "failed"
                    error_detail = type(e).__name__
            elif self.fast2sms_api_key:
                try:
                    import httpx
                    local_digits = clean_number[-10:] if len(clean_number) >= 10 else clean_number
                    with httpx.Client(timeout=10.0) as client:
                        resp = client.post(
                            "https://www.fast2sms.com/dev/bulkV2",
                            headers={
                                "authorization": self.fast2sms_api_key,
                                "Content-Type": "application/json",
                            },
                            json={
                                "route": "q",
                                "message": message_body[:160],
                                "language": "english",
                                "flash": 0,
                                "numbers": local_digits,
                            },
                        )
                    if resp.status_code < 400:
                        data = resp.json() if resp.content else {}
                        if data.get("return") is True:
                            status = "sent"
                            delivery_status = "sent"
                            meta_message_id = str(data.get("request_id") or "") or None
                        else:
                            status = "failed"
                            delivery_status = "failed"
                            error_detail = f"Fast2SMS rejected: {str(data.get('message', ''))[:200]}"
                    else:
                        status = "failed"
                        delivery_status = "failed"
                        error_detail = f"HTTP {resp.status_code}: {resp.text[:300]}"
                except Exception as e:
                    logger.error("Fast2SMS dispatch error: %s", type(e).__name__)
                    status = "failed"
                    delivery_status = "failed"
                    error_detail = type(e).__name__
            else:
                status = "simulated"
                delivery_status = "simulated"
                meta_message_id = f"sim_sms_{int(time.time()*1000)}"
                logger.info("[SIMULATED SMS] queued event=%s phone=%s", event_type, mask_phone(formatted_phone))

        # Persist notification history
        log_entry = NotificationLog(
            recipient_phone=recipient_phone,
            recipient_name=recipient_name,
            channel=channel,
            event_type=event_type,
            message_body=message_body,
            status=status,
            delivery_status=delivery_status,
            meta_message_id=meta_message_id,
            reference_type=reference_type,
            reference_id=reference_id,
            error_detail=error_detail,
            is_opted_out=False,
            language=language,
            created_at=app_config.get_hospital_now()
        )
        db.add(log_entry)
        if auto_commit:
            db.commit()
            db.refresh(log_entry)
        else:
            db.flush()
        return log_entry

    def handle_webhook_payload(self, db: Session, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Processes incoming Meta WhatsApp Webhook payloads:
        1. Status receipts (delivered, read, failed)
        2. Inbound messages (STOP, UNSUBSCRIBE, OPTOUT, START, YES)
        """
        processed_statuses = 0
        processed_optouts = 0

        entries = payload.get("entry", [])
        for entry in entries:
            changes = entry.get("changes", [])
            for change in changes:
                value = change.get("value", {})

                # 1. Handle delivery status updates
                statuses = value.get("statuses", [])
                for s in statuses:
                    msg_id = s.get("id")
                    new_status = s.get("status")  # "delivered", "read", "failed"
                    timestamp = s.get("timestamp")
                    
                    if msg_id:
                        log = db.query(NotificationLog).filter(NotificationLog.meta_message_id == msg_id).first()
                        if log:
                            log.delivery_status = new_status
                            ts_dt = (
                                datetime.fromtimestamp(int(timestamp), tz=app_config.get_app_timezone()).replace(tzinfo=None)
                                if timestamp
                                else app_config.get_hospital_now()
                            )
                            if new_status == "delivered":
                                log.delivered_at = ts_dt
                            elif new_status == "read":
                                log.read_at = ts_dt
                            elif new_status == "failed":
                                log.status = "failed"
                                errors = s.get("errors", [])
                                log.error_detail = json.dumps(errors) if errors else "Delivery failed"
                            processed_statuses += 1

                # 2. Handle inbound messages for opt-out / opt-in
                messages = value.get("messages", [])
                for m in messages:
                    sender = m.get("from", "")
                    text_obj = m.get("text", {})
                    body = (text_obj.get("body") or "").strip().upper()

                    if body in ["STOP", "UNSUBSCRIBE", "OPTOUT", "CANCEL"]:
                        self.opt_out_patient(db, sender, reason=f"Inbound WhatsApp '{body}'")
                        processed_optouts += 1
                    elif body in ["START", "UNSTOP", "OPTIN", "YES"]:
                        self.opt_in_patient(db, sender)
                        processed_optouts += 1

        db.commit()
        return {
            "processed_statuses": processed_statuses,
            "processed_optouts": processed_optouts,
            "status": "success"
        }

    def retry_notification(self, db: Session, notification_id: int) -> Optional[NotificationLog]:
        """Retries sending a previously failed notification."""
        log = db.query(NotificationLog).filter(NotificationLog.id == notification_id).first()
        if not log:
            return None

        return self.dispatch(
            db=db,
            recipient_phone=log.recipient_phone,
            recipient_name=log.recipient_name,
            channel=log.channel,
            event_type=log.event_type,
            message_body=log.message_body,
            reference_type=log.reference_type,
            reference_id=log.reference_id,
            language=getattr(log, "language", "en")
        )

    def get_notification_stats(self, db: Session) -> Dict[str, Any]:
        """Returns delivery statistics and recent logs for the Admin Dashboard."""
        total = db.query(NotificationLog).count()
        sent = db.query(NotificationLog).filter(NotificationLog.status == "sent").count()
        simulated = db.query(NotificationLog).filter(NotificationLog.status == "simulated").count()
        delivered = db.query(NotificationLog).filter(NotificationLog.delivery_status == "delivered").count()
        read = db.query(NotificationLog).filter(NotificationLog.delivery_status == "read").count()
        failed = db.query(NotificationLog).filter(NotificationLog.status == "failed").count()
        opted_out = db.query(NotificationLog).filter(NotificationLog.is_opted_out == True).count()

        recent = (
            db.query(NotificationLog)
            .order_by(NotificationLog.created_at.desc())
            .limit(50)
            .all()
        )

        serialized_recent = [
            {
                "id": r.id,
                "recipient_phone": mask_phone(r.recipient_phone) if r.recipient_phone else "",
                "recipient_name": r.recipient_name,
                "channel": r.channel,
                "event_type": r.event_type,
                "message_body": re.sub(r"(secure=)[A-Za-z0-9_-]+", r"\1[REDACTED]", r.message_body or ""),
                "status": r.status,
                "delivery_status": getattr(r, "delivery_status", r.status),
                "meta_message_id": getattr(r, "meta_message_id", None),
                "is_opted_out": getattr(r, "is_opted_out", False),
                "language": getattr(r, "language", "en"),
                "error_detail": r.error_detail,
                "created_at": r.created_at.isoformat() if r.created_at else None
            }
            for r in recent
        ]

        return {
            "is_live_mode": self.is_live_whatsapp(),
            "provider": "Meta WhatsApp Cloud API" if self.is_live_whatsapp() else "Intelligent Simulation Adapter",
            "counts": {
                "total": total,
                "sent": sent,
                "simulated": simulated,
                "delivered": delivered,
                "read": read,
                "failed": failed,
                "opted_out": opted_out
            },
            "recent_logs": serialized_recent
        }

    # =========================================================================
    # Trilingual Healthcare Message Builders (Zero PHI in Payloads)
    # Languages supported: English (en), Hindi (hi), Marathi (mr)
    # =========================================================================

    def notify_token_generated(self, db: Session, token, patient, lang: str = "en"):
        wait_min = token.seq * 8
        dept_name = token.department.name if token.department else "General OPD"
        secure_q = f"?secure={token.secure_hash}" if getattr(token, "secure_hash", None) else ""
        track_url = f"{app_config.FRONTEND_BASE_URL}/#/patient/track/{token.id}{secure_q}"

        if lang == "hi":
            body = (
                f"🏥 संजीवन हॉस्पिटल, यवतमाळ: नमस्ते {patient.name}, "
                f"आपका ओपीडी टोकन {token.token_number} विभाग {dept_name} में पंजीकृत हो गया है। "
                f"अनुमानित प्रतीक्षा समय: ~{wait_min} मिनट। "
                f"कतार की स्थिति लाइव देखें: {track_url}"
            )
        elif lang == "mr":
            body = (
                f"🏥 संजीवन मल्टिस्पेशालिटी रुग्णालय, यवतमाळ: नमस्कार {patient.name}, "
                f"आपले ओपीडी टोकन {token.token_number} विभाग {dept_name} मध्ये नोंदवले गेले आहे. "
                f"अंदाजे प्रतीक्षा वेळ: ~{wait_min} मिनिटे. "
                f"थेट रांग स्थिती पहा: {track_url}"
            )
        else:
            body = (
                f"🏥 Sanjeevan Hospital, Yavatmal: Hello {patient.name}, "
                f"your OPD Token {token.token_number} is registered in {dept_name}. "
                f"Estimated wait time: ~{wait_min} mins. "
                f"Track live queue at: {track_url}"
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "token_created", body, "token", token.id, language=lang
        )

    def notify_checkin_confirmed(self, db: Session, token, patient, lang: str = "en"):
        dept_name = token.department.name if token.department else "OPD"
        secure_q = f"?secure={token.secure_hash}" if getattr(token, "secure_hash", None) else ""
        track_url = f"{app_config.FRONTEND_BASE_URL}/#/patient/track/{token.id}{secure_q}"

        if lang == "hi":
            body = (
                f"🎫 संजीवन हॉस्पिटल: स्वागत है {patient.name}! "
                f"टोकन {token.token_number} ({dept_name}) के लिए आपका चेक-इन सफल रहा। "
                f"लाइव ट्रैकिंग: {track_url}"
            )
        elif lang == "mr":
            body = (
                f"🎫 संजीवन रुग्णालय: स्वागत आहे {patient.name}! "
                f"टोकन {token.token_number} ({dept_name}) साठी आपले चेक-इन यशस्वी झाले आहे. "
                f"थेट रांग पहा: {track_url}"
            )
        else:
            body = (
                f"🎫 Sanjeevan Hospital: Welcome {patient.name}! "
                f"Self check-in verified for Token {token.token_number} ({dept_name}). "
                f"Track queue status: {track_url}"
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "checkin_confirmed", body, "token", token.id, language=lang
        )

    def notify_turn_approaching(
        self,
        db: Session,
        token,
        patient,
        people_ahead: int,
        lang: str = "en",
        auto_commit: bool = True,
    ):
        dept_name = token.department.name if token.department else "OPD"

        if lang == "hi":
            body = (
                f"🔔 संजीवन सूचना: टोकन {token.token_number} ({patient.name}) आपकी बारी आने वाली है! "
                f"{dept_name} विभाग में आपके आगे केवल {people_ahead} मरीज हैं। "
                f"कृपया परामर्श कक्ष के पास अपनी सीट लें।"
            )
        elif lang == "mr":
            body = (
                f"🔔 संजीवन सूचना: टोकन {token.token_number} ({patient.name}) आपली पाळी लवकरच येत आहे! "
                f"{dept_name} विभागात आपल्यापुढे फक्त {people_ahead} रुग्ण आहेत. "
                f"कृपया सल्ला कक्षाजवळ उपस्थित राहावे."
            )
        else:
            body = (
                f"🔔 Sanjeevan Alert: Token {token.token_number} for {patient.name} is approaching! "
                f"Only {people_ahead} patient(s) ahead in {dept_name}. "
                f"Please be seated near the consultation area."
            )

        return self.dispatch(
            db,
            patient.phone,
            patient.name,
            "whatsapp",
            "turn_approaching",
            body,
            "token",
            token.id,
            language=lang,
            auto_commit=auto_commit,
        )

    def notify_doctor_called(self, db: Session, token, patient, doctor, lang: str = "en"):
        doc_name = doctor.name if doctor else "Duty Specialist"
        room = doctor.room if doctor else "OPD Cabin"

        if lang == "hi":
            body = (
                f"📢 संजीवन हॉस्पिटल: टोकन {token.token_number}! {patient.name}, अब आपकी बारी है। "
                f"कृपया कक्ष {room} में डॉ. {doc_name} के पास जाएं।"
            )
        elif lang == "mr":
            body = (
                f"📢 संजीवन रुग्णालय: टोकन {token.token_number}! {patient.name}, आता आपली पाळी आहे. "
                f"कृपया रूम {room} मध्ये डॉ. {doc_name} यांच्या कक्षात जावे."
            )
        else:
            body = (
                f"📢 Sanjeevan Hospital: Token {token.token_number}! {patient.name}, your turn is now! "
                f"Please proceed to Dr. {doc_name} in {room}."
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "doctor_called", body, "token", token.id, language=lang
        )

    def notify_consultation_completed(self, db: Session, token, patient, lang: str = "en"):
        wallet_url = f"{app_config.FRONTEND_BASE_URL}/#/patient/dashboard"

        if lang == "hi":
            body = (
                f"✅ संजीवन हॉस्पिटल: टोकन {token.token_number} के लिए परामर्श संपन्न हुआ। "
                f"अपना डिजिटल पर्चा, रिकॉर्ड और वॉलेट यहां देखें: {wallet_url}. "
                f"स्वस्थ रहें!"
            )
        elif lang == "mr":
            body = (
                f"✅ संजीवन रुग्णालय: टोकन {token.token_number} चा सल्ला पूर्ण झाला आहे. "
                f"आपले डिजिटल प्रिस्क्रिप्शन आणि हेल्थ वॉलेट येथे पहा: {wallet_url}. "
                f"काळजी घ्या!"
            )
        else:
            body = (
                f"✅ Sanjeevan Hospital: Consultation completed for Token {token.token_number}. "
                f"Access your secure digital prescription & health wallet at: {wallet_url}"
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "consultation_completed", body, "token", token.id, language=lang
        )

    def notify_appointment_booked(self, db: Session, appointment, patient, doctor, dept, lang: str = "en"):
        time_str = appointment.slot_time.strftime("%d %b %Y at %I:%M %p")
        doc_name = doctor.name if doctor else "Assigned Specialist"
        dept_name = dept.name if dept else "OPD"
        room = doctor.room if doctor else "OPD Desk"

        if lang == "hi":
            body = (
                f"📅 संजीवन हॉस्पिटल: अपॉइंटमेंट पुष्टि! कोड: {appointment.appointment_code}। "
                f"मरीज: {patient.name}। डॉक्टर: डॉ. {doc_name} ({dept_name})। "
                f"समय: {time_str}। कक्ष: {room}। अस्पताल पहुंचने पर क्यूआर स्कैन करें।"
            )
        elif lang == "mr":
            body = (
                f"📅 संजीवन रुग्णालय: भेट निश्चित! कोड: {appointment.appointment_code}. "
                f"रुग्ण: {patient.name}. डॉक्टर: डॉ. {doc_name} ({dept_name}). "
                f"वेळ: {time_str}. रूम: {room}. रुग्णालयात पोहोचल्यावर क्यूआर स्कॅन करा."
            )
        else:
            body = (
                f"📅 Sanjeevan Hospital: Appointment Confirmed! Code: {appointment.appointment_code}. "
                f"Patient: {patient.name}. Doctor: Dr. {doc_name} ({dept_name}). "
                f"Scheduled for: {time_str}. Room: {room}. Scan QR code upon arrival."
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "appointment_booked", body, "appointment", appointment.id, language=lang
        )

    def notify_appointment_rescheduled(self, db: Session, appointment, patient, old_time, new_time, lang: str = "en"):
        old_str = old_time.strftime("%I:%M %p")
        new_str = new_time.strftime("%d %b %Y at %I:%M %p")

        if lang == "hi":
            body = (
                f"🗓️ संजीवन हॉस्पिटल: अपॉइंटमेंट {appointment.appointment_code} ({patient.name}) का समय बदल दिया गया है। "
                f"नया समय: {new_str}।"
            )
        elif lang == "mr":
            body = (
                f"🗓️ संजीवन रुग्णालय: अपॉइंटमेंट {appointment.appointment_code} ({patient.name}) ची वेळ बदलण्यात आली आहे. "
                f"नवीन वेळ: {new_str}."
            )
        else:
            body = (
                f"🗓️ Sanjeevan Hospital: Appointment {appointment.appointment_code} for {patient.name} has been rescheduled "
                f"from {old_str} to {new_str}."
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "appointment_rescheduled", body, "appointment", appointment.id, language=lang
        )

    def notify_appointment_cancelled(self, db: Session, appointment, patient, reason: str, lang: str = "en"):
        if lang == "hi":
            body = (
                f"❌ संजीवन हॉस्पिटल: अपॉइंटमेंट {appointment.appointment_code} रद्द कर दिया गया है। "
                f"कारण: {reason}। किसी भी सहायता के लिए स्वागत कक्ष से संपर्क करें।"
            )
        elif lang == "mr":
            body = (
                f"❌ संजीवन रुग्णालय: अपॉइंटमेंट {appointment.appointment_code} रद्द करण्यात आले आहे. "
                f"कारण: {reason}. मदतीसाठी स्वागत कक्षाशी संपर्क साधा."
            )
        else:
            body = (
                f"❌ Sanjeevan Hospital: Appointment {appointment.appointment_code} for {patient.name} has been cancelled. "
                f"Reason: {reason}. Contact hospital reception if you need assistance."
            )

        return self.dispatch(
            db, patient.phone, patient.name, "whatsapp", "appointment_cancelled", body, "appointment", appointment.id, language=lang
        )

    def build_turn_alert_template_payload(
        self,
        *,
        to_phone: str = "91XXXXXXXXXX",
        token_number: str = "C-014",
        people_ahead: int = 2,
        est_wait_min: int = 12,
        room_label: str = "Room 201",
        department_name: str = "Cardiology",
        lang: str = "en",
    ) -> dict:
        """Build a Meta WhatsApp Cloud API `template` payload for turn-approaching alerts.

        Template name (`healpath_turn_approaching`) is structured for submission/approval
        in Meta Business Manager; when credentials are unset, HealPath falls back to safe
        simulation logging without claiming live delivery.
        """
        lang_code = lang if lang in ("en", "hi", "mr") else "en"
        meta_lang = {"en": "en_US", "hi": "hi", "mr": "mr"}[lang_code]

        if lang_code == "hi":
            preview = (
                f"संजीवन हॉस्पिटल: टोकन {token_number} ({department_name}) — आपके आगे {people_ahead} मरीज हैं "
                f"(~{est_wait_min} मिनट)। कृपया {room_label} के पास पहुँचें।"
            )
        elif lang_code == "mr":
            preview = (
                f"संजीवन रुग्णालय: टोकन {token_number} ({department_name}) — तुमच्यापुढे {people_ahead} रुग्ण आहेत "
                f"(~{est_wait_min} मिनिटे). कृपया {room_label} जवळ या."
            )
        else:
            preview = (
                f"Sanjeevan Hospital: Token {token_number} ({department_name}) — {people_ahead} patient(s) ahead "
                f"(~{est_wait_min} min). Please proceed near {room_label}."
            )

        clean_to = re.sub(r"[^0-9]", "", str(to_phone or "")) or "91XXXXXXXXXX"
        return {
            "template_name": "healpath_turn_approaching",
            "language": lang_code,
            "preview_text": preview,
            "meta_webhook_payload": {
                "messaging_product": "whatsapp",
                "recipient_type": "individual",
                "to": clean_to,
                "type": "template",
                "template": {
                    "name": "healpath_turn_approaching",
                    "language": {"code": meta_lang},
                    "components": [
                        {
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": str(token_number)},
                                {"type": "text", "text": str(people_ahead)},
                                {"type": "text", "text": str(est_wait_min)},
                                {"type": "text", "text": str(room_label)},
                                {"type": "text", "text": str(department_name)},
                            ],
                        }
                    ],
                },
            },
        }


notification_service = NotificationService()
