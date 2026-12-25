from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str = "postgresql+psycopg://joy:joy@localhost:5432/joy"

    @field_validator("database_url", mode="before")
    @classmethod
    def _psycopg_driver(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        if value.startswith("postgresql://"):
            return "postgresql+psycopg://" + value.removeprefix("postgresql://")
        if value.startswith("postgres://"):
            return "postgresql+psycopg://" + value.removeprefix("postgres://")
        return value
    redis_url: str = "redis://localhost:6379/0"
    # OpenAI only: Gemini was removed on 14 Nov 2026 (owner) so no patient data goes to Google
    llm_provider: str = "openai"
    # Crisis replies always give Rehabify's number (safety/contact.py); vetted mental-health / GBV helplines are added here only once
    # the clinical lead approves them (app/safety/crisis.py)
    joy_crisis_helplines: str = ""
    openai_api_key: str = ""
    # Benchmarked on Joy's patient prompt (Nov 2026): gpt-5.4-mini answered in ~2.5s with valid
    # JSON in English, Pidgin and Yoruba; gpt-4.1-mini ~3.5s. Tried in order on 429/5xx.
    openai_text_model: str = "gpt-5.4-mini"
    openai_fallback_models: str = "gpt-4.1-mini"
    # Voice notes are transcribed by OpenAI
    openai_transcribe_model: str = "gpt-4o-transcribe"
    # A voice note back when the patient sends one (app/conversation/voice_reply.py)
    joy_voice_replies: bool = True
    # Languages Joy answers in a voice note; the others get text. Igbo added by the owner on
    # 25 Dec 2026, spoken by YarnGPT.
    joy_voice_reply_languages: str = "en,pcm,yo,ha,ig"
    # YarnGPT, a Nigerian voice service, speaks Pidgin, Yoruba, Igbo and Hausa when YARNGPT_API_KEY
    # is set (owner, 25 Dec 2026). "adaora" ("Warm, Engaging") is also Joy's voice in the Rehabify
    # Care clips. If it fails or is out of credit: ElevenLabs below, or text for Igbo.
    yarngpt_api_key: str = ""
    yarngpt_voice: str = "adaora"
    yarngpt_languages: str = "pcm,yo,ig,ha"
    openai_tts_model: str = "gpt-4o-mini-tts"
    openai_tts_voice: str = "coral"
    # ElevenLabs voice for Joy's voice notes when ELEVENLABS_API_KEY is set.
    # Adeola, "Warm, Engaging and Soft": a young female Nigerian English voice. The owner picked this
    # one on 12 Nov 2026 after rejecting Adeola "Warm & Soothing" (t2zuPBtbBvwLINfk1lqx) as not Nigerian.
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id: str = "tMe86XfyOYDzkWDEk6AQ"
    # Languages spoken in the ElevenLabs voice. English and Pidgin fall back to the OpenAI voice above
    # (coral) if ElevenLabs fails; Yoruba and Hausa never use coral (it sounds wrong in them).
    elevenlabs_languages: str = "en,pcm,yo,ha"
    # English and Pidgin; Yoruba and Hausa need the newer model (Igbo isn't supported by ElevenLabs yet)
    elevenlabs_model: str = "eleven_multilingual_v2"
    elevenlabs_local_language_model: str = "eleven_v4"
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_text_model: str = ""
    openrouter_fallback_models: str = ""
    llm_provider_timeout_seconds: float = 8.0
    whatsapp_verify_token: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    # Approved Meta template (one body variable {{1}}) used for messages sent more
    # than 24 hours after the person last wrote. Empty: always send plain text.
    whatsapp_update_template: str = ""
    whatsapp_update_template_language: str = "en"
    # The published sign-up WhatsApp Flow (scripts/publish_signup_flow.py). Empty: no form,
    # Joy collects details in the chat as before. Mode "draft" lets the owner test an
    # unpublished form on their own phone.
    whatsapp_signup_flow_id: str = ""
    whatsapp_signup_flow_mode: str = "published"
    # In draft mode the form goes only to these numbers (comma-separated, +234...), so patients
    # never see an unpublished form
    whatsapp_signup_flow_testers: str = ""
    whatsapp_business_account_id: str = ""
    resend_api_key: str = ""
    from_email: str = ""
    from_name: str = "Rehabify Joy"
    paystack_secret_key: str = ""
    paystack_webhook_secret: str = ""
    paystack_callback_url: str = ""
    joy_environment: str = "development"
    # Local-only developer console. It is deliberately separate from the
    # production internal API secret so a local test credential cannot grant
    # access to a deployed Joy instance.
    dev_console_token: str = ""
    disable_whatsapp_delivery: bool = False
    # Joy's fixed messages in the patient's language (app/conversation/localize.py)
    joy_translate_messages: bool = True
    # The structured self-referral flow (app/triage/self_referral.py): language, consent, profile,
    # the 7-item red-flag screen, short questions, then named physios. Off = the older flow.
    joy_self_referral_v2: bool = False
    # Joy is for patients and their families only (owner, 2026-11-07). Physios still get Joy's
    # booking requests and can reply ACCEPT/REJECT; everything else for them is on the dashboard.
    joy_patient_only: bool = False
    # Joy Wellbeing (app/conversation/wellbeing.py, app/queue/wellbeing_delivery.py): everyday health
    # tips for direct Rehabify users only. RH decides who and what; Joy runs the chat and delivers.
    # Off: none of it runs (the erasure and the broadcast gate always apply).
    joy_wellbeing: bool = False
    internal_api_secret: str = ""
    internal_job_token: str = ""
    rh_api_base_url: str = ""
    rh_api_key_id: str = ""
    rh_api_hmac_secret: str = ""
    rh_convex_read_base_url: str = ""
    # The Convex deployment URL (https://<name>.convex.cloud) for RH's public price list. Empty:
    # derived from the .convex.site URLs above (app/integrations/rh_catalogue.py).
    rh_convex_url: str = ""
    rh_convex_read_hmac_secret: str = ""
    # Optional operational gateway.  Unlike the read-only gateway, this key
    # can invoke a small, fixed set of RH-owned Convex mutations (for example
    # a pending booking hold).  It is never a Convex admin credential.
    rh_convex_gateway_base_url: str = ""
    rh_convex_gateway_hmac_secret: str = ""
    rh_safety_hmac_secret: str = ""
    rh_event_hmac_secret: str = ""
    # Release controls for RH-owned operational paths. They permit an
    # immediate safe disable without rolling back the deployed service.
    rh_physio_operations_enabled: bool = True
    rh_family_operations_enabled: bool = True
    rh_reconciliation_enabled: bool = True
    typesafe_api_key: str = ""
    typesafe_model: str = "jev-latest"
    typesafe_enabled: bool = False
    typesafe_shadow_mode: bool = True


def get_settings() -> Settings:
    return Settings()
