/**
 * Types for every Rehabify Partner API (v1) resource, request parameter object and
 * webhook event. Field names match the JSON on the wire (snake_case).
 */

// ─── Shared ────────────────────────────────────────────────────────────────────

/** `sandbox` for `sk_test_` keys, `live` for `sk_live_` keys. */
export type Environment = "sandbox" | "live";

/** An ISO-8601 UTC timestamp with millisecond precision, e.g. `2026-10-13T09:30:00.000Z`. */
export type Timestamp = string;

/** Timestamps you send can be ISO-8601 strings or `Date` objects. */
export type TimestampInput = string | Date;

/** Your own string tags: up to 20 keys (40 chars each), string values up to 500 chars. */
export type Metadata = Record<string, string>;

/** Metadata about the HTTP response a value came from. Not part of the JSON body. */
export interface ResponseMeta {
  /** The `X-Request-Id` header. Quote it to Rehabify support. */
  requestId: string | null;
  /** The `X-Rehabify-Environment` header: the environment that handled the request. */
  environment: Environment | null;
  /** The `X-Rehabify-Api-Version` header, e.g. `v1`. */
  apiVersion: string | null;
  /** HTTP status code. */
  statusCode: number;
  /** Response headers, with lower-cased names. */
  headers: Record<string, string>;
  /** The `Idempotency-Key` that was sent (POST requests only). */
  idempotencyKey: string | null;
  /** `true` when the response was replayed from an earlier request with the same `Idempotency-Key`. */
  idempotentReplayed: boolean;
  /** The `X-RateLimit-*` headers. `reset` is in Unix seconds. */
  rateLimit: { limit: number | null; remaining: number | null; reset: number | null };
  /** How many HTTP attempts were made (1 means no retries). */
  attempts: number;
}

/** Every object returned by the client carries a non-enumerable `lastResponse`. */
export type WithResponse<T> = T & { readonly lastResponse: ResponseMeta };

/** A page of results. */
export interface List<T> {
  object: "list";
  data: T[];
  has_more: boolean;
  /** Pass as `cursor` to get the next page. Always `null` on the last page and on single-page endpoints. */
  next_cursor: string | null;
}

/** Per-request options, passed as the last argument of any method. */
export interface RequestOptions {
  /** `Idempotency-Key` for POST requests. Generated (UUID v4) when omitted and reused across retries. */
  idempotencyKey?: string;
  /** Timeout for this request in milliseconds. */
  timeout?: number;
  /** Maximum retries for this request. */
  maxNetworkRetries?: number;
  /** Abort the request (and any pending retries). */
  signal?: AbortSignal;
  /** Extra headers for this request. */
  headers?: Record<string, string>;
}

// ─── Referrals ─────────────────────────────────────────────────────────────────

export type ReferralStatus =
  | "received"
  | "contacted"
  | "booked"
  | "in_treatment"
  | "completed"
  | "not_suitable"
  | "cancelled"
  | "closed";

export type PreferredLanguage = "en" | "yo" | "ig" | "ha";
export type Priority = "standard" | "urgent";
export type CareMode = "remote" | "in_person" | "patient_choice";
export type ContactChannel = "whatsapp" | "phone" | "email" | "sms";
export type BillingMode = "patient_self_pay" | "hmo_direct_billing" | "corporate_sponsored";
/** How the referral reached Rehabify. */
export type ReferralSource = "api" | "portal" | "referral_link" | "widget" | "doctor";

export interface ReferralPatient {
  first_name: string;
  last_name: string | null;
  /** Always E.164, e.g. `+2348012345678`. */
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  area: string | null;
  preferred_language: PreferredLanguage;
}

export interface ReferralClinical {
  condition: string | null;
  priority: Priority;
  recommended_sessions: number;
  referring_clinician: string | null;
}

export interface ReferralCare {
  preferred_mode: CareMode;
  preferred_contact_channel: ContactChannel;
}

export interface ReferralProvider {
  name: string;
  /** MRTBN licence number. `SANDBOX-0001` in sandbox. */
  license_number: string | null;
}

export interface ReferralSessionSummary {
  /** Sessions attended. */
  completed: number;
  /** Sessions prescribed. */
  total: number;
  last_session_at: Timestamp | null;
  next_session_at: Timestamp | null;
}

export interface ReferralLinks {
  /** Public status page (status timeline only, no personal data). */
  tracking_url: string;
  /** Opens WhatsApp with Joy, pre-filled with `START <tracking_code>`. */
  whatsapp_intake_url: string;
}

/** A referral as sent in webhooks: the referral object without the `patient` block. */
export interface WebhookReferral {
  object: "referral";
  id: string;
  /** `RHB-` + 10 digits (older referrals: 5 digits). */
  tracking_code: string;
  partner_reference: string | null;
  environment: Environment;
  status: ReferralStatus;
  /** How the referral reached Rehabify: `api`, `portal`, `referral_link`, `widget` or `doctor`. */
  source: ReferralSource;
  clinical: ReferralClinical;
  care: ReferralCare;
  billing_mode: BillingMode;
  /** `null` until a physiotherapist is matched. */
  provider: ReferralProvider | null;
  sessions: ReferralSessionSummary;
  links: ReferralLinks;
  metadata: Metadata;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** A referral as returned by the API. */
export interface Referral extends WebhookReferral {
  /** Contact details as stored. Never included in webhooks. */
  patient: ReferralPatient;
}

export interface ReferralCreateParams {
  /** Your own reference, 1–100 characters, unique per partner per environment. */
  partner_reference?: string;
  patient: {
    /** 1–100 characters. */
    first_name: string;
    last_name?: string;
    /** E.164 (`+2348012345678`) or Nigerian local format (`08012345678`). */
    phone: string;
    email?: string;
    city?: string;
    state?: string;
    area?: string;
    preferred_language?: PreferredLanguage;
  };
  clinical?: {
    /** Up to 200 characters. */
    condition?: string;
    /** Up to 5,000 characters. Write-only: never returned by the API or webhooks. */
    notes?: string;
    priority?: Priority;
    /** 1–52. Default 4. */
    recommended_sessions?: number;
    referring_clinician?: string;
  };
  care?: {
    preferred_mode?: CareMode;
    preferred_contact_channel?: ContactChannel;
  };
  billing_mode?: BillingMode;
  consent: {
    /** Must be `true`: the patient agreed to be contacted by Rehabify. Anything else returns 422 `consent_required`. */
    granted: boolean;
    method?: string;
    captured_at?: TimestampInput;
    privacy_notice_version?: string;
  };
  metadata?: Metadata;
}

export interface ReferralListParams {
  /** 1–100. Default 25. */
  limit?: number;
  /** The `next_cursor` from the previous page. */
  cursor?: string;
  status?: ReferralStatus;
  partner_reference?: string;
  created_after?: TimestampInput;
  created_before?: TimestampInput;
}

// ─── Sessions ──────────────────────────────────────────────────────────────────

export type SessionStatus = "scheduled" | "completed" | "cancelled" | "no_show";
export type SessionMode = "virtual" | "in_person";

export interface Session {
  object: "session";
  id: string;
  /** The referral's `id`. */
  referral_id: string;
  tracking_code: string;
  partner_reference: string | null;
  /** Position in the care plan; 1 is the first session. */
  sequence: number;
  status: SessionStatus;
  mode: SessionMode;
  scheduled_start: Timestamp;
  scheduled_end: Timestamp;
  completed_at: Timestamp | null;
  provider: { name: string } | null;
  /** `true` for sandbox sessions. */
  simulated: boolean;
}

export interface SessionListParams {
  /** Any referral identifier: `id`, `tracking_code` or your `partner_reference`. */
  referral_id?: string;
  status?: SessionStatus;
  /** Start of the range, applied to `scheduled_start`. */
  from?: TimestampInput;
  /** End of the range, applied to `scheduled_start`. */
  to?: TimestampInput;
  /** 1–100. Default 25. */
  limit?: number;
}

// ─── Reports ───────────────────────────────────────────────────────────────────

export type MilestoneKey = "referral_received" | "patient_contacted" | "provider_matched" | "first_session" | "treatment_completed";
export type MilestoneStatus = "completed" | "in_progress" | "pending";

export interface ReportMilestone {
  key: MilestoneKey;
  label: string;
  status: MilestoneStatus;
  completed_at: Timestamp | null;
}

export interface Report {
  object: "report";
  referral: {
    id: string;
    tracking_code: string;
    partner_reference: string | null;
    status: ReferralStatus;
    environment: Environment;
  };
  provider: ReferralProvider | null;
  summary: {
    prescribed_sessions: number;
    completed_sessions: number;
    upcoming_sessions: number;
    cancelled_sessions: number;
    first_session_at: Timestamp | null;
    last_session_at: Timestamp | null;
    next_session_at: Timestamp | null;
    discharged: boolean;
    discharged_at: Timestamp | null;
  };
  milestones: ReportMilestone[];
  /** Download URL for the PDF. Needs your API key: use `reports.pdf()`. */
  pdf_url: string;
  generated_at: Timestamp;
}

/** The PDF bytes of a progress report. */
export type ReportPdf = Buffer & {
  readonly lastResponse: ResponseMeta;
  /** File name from `Content-Disposition`, e.g. `rehabify-report-RHB-4829173655.pdf`. */
  readonly filename: string | null;
};

// ─── Providers ─────────────────────────────────────────────────────────────────

export type ProviderMode = "virtual" | "in_person";

export interface Provider {
  object: "provider";
  id: string;
  name: string;
  title: string | null;
  license_number: string | null;
  city: string | null;
  years_of_experience: number | null;
  rating: number | null;
  review_count: number | null;
  specializations: string[];
  modes: ProviderMode[];
}

export interface ProviderListParams {
  city?: string;
  state?: string;
  specialty?: string;
  mode?: ProviderMode;
  /** 1–100. Default 25. */
  limit?: number;
}

// ─── Referral links ────────────────────────────────────────────────────────────

/** `expired` is reported for active links whose `expires_at` has passed. */
export type ReferralLinkStatus = "active" | "inactive" | "expired";

export interface ReferralLink {
  object: "referral_link";
  id: string;
  public_code: string;
  /** `https://physioaroundme.com/r/<public_code>` */
  url: string;
  campaign_name: string | null;
  service_scope: string;
  default_care_mode: CareMode;
  status: ReferralLinkStatus;
  environment: Environment;
  expires_at: Timestamp | null;
  stats: { clicks: number; leads: number; signups: number; bookings: number; payments: number };
  created_at: Timestamp;
}

export interface ReferralLinkCreateParams {
  campaign_name?: string;
  service_scope?: string;
  default_care_mode?: CareMode;
  /** Must be in the future. */
  expires_at?: TimestampInput;
}

export interface ReferralLinkUpdateParams {
  status: "active" | "inactive";
}

export interface ReferralLinkListParams {
  /** 1–100. Default 25. */
  limit?: number;
  cursor?: string;
}

// ─── Commercial terms & commissions ─────────────────────────────────────────────

export type ContractModel = "fixed_per_patient" | "percentage_revenue_share" | "hybrid" | "tiered_volume";

export interface CommercialTerms {
  object: "commercial_terms";
  contract: {
    contract_number: string | null;
    model: ContractModel;
    revenue_share_percent: number | null;
    base_fee_per_booking_kobo: number | null;
    /** Returned by the API but not yet in the published docs. */
    activation_bonus_kobo?: number | null;
    withholding_tax_percent: number | null;
    payment_terms_days: number | null;
    currency: "NGN";
    effective_from: Timestamp | null;
    /** `true` when no signed contract exists and the platform default share applies. */
    is_default: boolean;
  };
  /** Always zero in sandbox. Amounts in kobo. */
  earnings: {
    earned_kobo: number;
    pending_payout_kobo: number;
    paid_out_kobo: number;
    reversed_kobo: number;
    currency: "NGN";
  };
}

export type CommissionStatus = "pending" | "approved" | "paid" | "reversed" | "cancelled";

export interface Commission {
  object: "commission";
  id: string;
  referral_id: string | null;
  tracking_code: string | null;
  /** `payment` or `refund_adjustment`. */
  event_type: "payment" | "refund_adjustment";
  gross_amount_kobo: number;
  commission_amount_kobo: number;
  /** Commission after withholding tax. */
  net_payable_kobo: number;
  currency: "NGN";
  status: CommissionStatus;
  /** `YYYY-MM`. */
  billing_period: string | null;
  earned_at: Timestamp | null;
  paid_at: Timestamp | null;
}

export interface CommissionListParams {
  status?: CommissionStatus;
  /** `YYYY-MM`, e.g. `2026-10`. */
  billing_period?: string;
  /** 1–100. Default 25. */
  limit?: number;
  cursor?: string;
}

// ─── Eligibility (sandbox preview) ─────────────────────────────────────────────

export interface EligibilityCheckParams {
  /** 1–100 characters. In sandbox, any value containing `EXPIRED` is ineligible. */
  member_id: string;
  hmo_code?: string;
  /** 1–52. */
  requested_sessions?: number;
}

export interface EligibilityResult {
  object: "eligibility_check";
  /** Always `true` today: only the sandbox preview exists. Live keys get 501 `feature_not_available`. */
  simulated: boolean;
  eligible: boolean;
  member_id: string;
  approved_sessions: number;
  /** `policy_inactive` when not eligible. */
  reason: string | null;
}

// ─── Sandbox ───────────────────────────────────────────────────────────────────

export type SandboxAdvanceStatus = "contacted" | "booked" | "in_treatment" | "completed" | "not_suitable" | "cancelled" | "closed";

export interface TriggerWebhookParams {
  /** Any event type, or `ping`. */
  type: WebhookEventType;
  /** The `id` or `tracking_code` of one of your sandbox referrals. A sample referral is used when omitted. */
  referral_id?: string;
}

export interface WebhookTest {
  object: "webhook_test";
  event_id: string | null;
  type: WebhookEventType;
  status: "queued";
  /** Your configured sandbox endpoint. */
  endpoint: string;
}

// ─── Health ────────────────────────────────────────────────────────────────────

/** `GET /health`. `degraded` comes with HTTP 503; `health()` returns it instead of throwing. */
export interface Health {
  object: "health";
  status: "ok" | "degraded";
  time: Timestamp;
  /** API major version, `v1`. */
  version: string;
  /** How long the health check's own dependency probe took, in milliseconds. */
  latency_ms: number;
}

// ─── Webhook events ────────────────────────────────────────────────────────────

export type ReferralEventType =
  | "referral.created"
  | "referral.contacted"
  | "referral.provider_matched"
  | "referral.booked"
  | "referral.in_treatment"
  | "referral.completed"
  | "referral.not_suitable"
  | "referral.cancelled"
  | "referral.closed";

export type WebhookEventType = ReferralEventType | "ping";

interface EventEnvelope {
  /** `evt_…`. Stable across retries: deduplicate on it. */
  id: string;
  object: "event";
  /** Payload format version, currently `2026-10-01`. */
  api_version: string;
  created_at: Timestamp;
  environment: Environment;
}

export interface ReferralEventData {
  /** Status before this event. `null` for `referral.created` and test events. */
  previous_status: ReferralStatus | null;
  /** Increases by 1 for every event of the same referral (0 for test events). */
  sequence: number;
  /** Present (`true`) only on test events. */
  test?: true;
  referral: WebhookReferral;
}

export interface PingEventData {
  message: string;
  referral: WebhookReferral;
}

/** A referral event of one specific type. */
export type ReferralEvent<T extends ReferralEventType = ReferralEventType> = EventEnvelope & {
  type: T;
  data: ReferralEventData;
};

export type ReferralCreatedEvent = ReferralEvent<"referral.created">;
export type ReferralContactedEvent = ReferralEvent<"referral.contacted">;
export type ReferralProviderMatchedEvent = ReferralEvent<"referral.provider_matched">;
export type ReferralBookedEvent = ReferralEvent<"referral.booked">;
export type ReferralInTreatmentEvent = ReferralEvent<"referral.in_treatment">;
export type ReferralCompletedEvent = ReferralEvent<"referral.completed">;
export type ReferralNotSuitableEvent = ReferralEvent<"referral.not_suitable">;
export type ReferralCancelledEvent = ReferralEvent<"referral.cancelled">;
export type ReferralClosedEvent = ReferralEvent<"referral.closed">;

export type PingEvent = EventEnvelope & {
  type: "ping";
  data: PingEventData;
};

/** Every webhook event. Narrow on `event.type`. */
export type WebhookEvent =
  | ReferralCreatedEvent
  | ReferralContactedEvent
  | ReferralProviderMatchedEvent
  | ReferralBookedEvent
  | ReferralInTreatmentEvent
  | ReferralCompletedEvent
  | ReferralNotSuitableEvent
  | ReferralCancelledEvent
  | ReferralClosedEvent
  | PingEvent;

// ─── Errors ────────────────────────────────────────────────────────────────────

export type ErrorType =
  | "invalid_request_error"
  | "authentication_error"
  | "permission_error"
  | "not_found_error"
  | "conflict_error"
  | "rate_limit_error"
  | "api_error";

/** The documented error codes. New codes may be added; treat unknown codes by their HTTP status. */
export type ErrorCode =
  | "invalid_json"
  | "invalid_parameter"
  | "missing_api_key"
  | "invalid_api_key"
  | "missing_publishable_key"
  | "invalid_publishable_key"
  | "secret_key_in_browser"
  | "partner_inactive"
  | "production_access_required"
  | "sandbox_only"
  | "origin_not_allowed"
  | "referral_not_found"
  | "referral_link_not_found"
  | "resource_not_found"
  | "duplicate_partner_reference"
  | "idempotency_request_in_progress"
  | "webhook_endpoint_not_configured"
  | "link_inactive"
  | "validation_error"
  | "consent_required"
  | "patient_ineligible"
  | "idempotency_key_reused"
  | "invalid_status_transition"
  | "rate_limit_exceeded"
  | "internal_error"
  | "feature_not_available"
  | "service_unavailable";

/** The JSON error body: `{ "error": { … } }`. */
export interface ErrorBody {
  error: {
    type: ErrorType;
    code: ErrorCode | string;
    message: string;
    param?: string;
    request_id: string;
    doc_url: string;
    /** Only on `duplicate_partner_reference`. */
    existing?: { id: string; tracking_code: string };
  };
}
