/**
 * @rehabify/node — the official Node.js SDK for the Rehabify Partner API (v1).
 *
 * ESM:      import Rehabify from "@rehabify/node";
 * CommonJS: const { Rehabify } = require("@rehabify/node");
 */
import { Rehabify } from "./client.js";

export { Rehabify };
export default Rehabify;

export type { AppInfo, RehabifyConfig } from "./client.js";
export {
  APIConnectionError,
  APIError,
  APITimeoutError,
  AuthenticationError,
  ConfigurationError,
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  RateLimitError,
  RehabifyError,
  SignatureVerificationError,
} from "./errors.js";
export type { RehabifyErrorInit } from "./errors.js";
export type { FetchFunction, FetchInit, FetchResponse, RequestEvent, ResponseEvent } from "./http.js";
export type { AutoPaging, PagePromise } from "./pagination.js";
export { webhooks } from "./webhooks.js";
export type { WebhookPayload, WebhookSecret, Webhooks } from "./webhooks.js";
export { API_VERSION, DEFAULT_BASE_URL, VERSION } from "./version.js";
export type {
  Environment,
  Timestamp,
  TimestampInput,
  Metadata,
  ResponseMeta,
  WithResponse,
  List,
  RequestOptions,
  ReferralStatus,
  PreferredLanguage,
  Priority,
  CareMode,
  ContactChannel,
  BillingMode,
  ReferralSource,
  ReferralPatient,
  ReferralClinical,
  ReferralCare,
  ReferralProvider,
  ReferralSessionSummary,
  ReferralLinks,
  WebhookReferral,
  Referral,
  ReferralCreateParams,
  ReferralListParams,
  SessionStatus,
  SessionMode,
  Session,
  SessionListParams,
  MilestoneKey,
  MilestoneStatus,
  ReportMilestone,
  Report,
  ReportPdf,
  ProviderMode,
  Provider,
  ProviderListParams,
  ReferralLinkStatus,
  ReferralLink,
  ReferralLinkCreateParams,
  ReferralLinkUpdateParams,
  ReferralLinkListParams,
  ContractModel,
  CommercialTerms,
  CommissionStatus,
  Commission,
  CommissionListParams,
  EligibilityCheckParams,
  EligibilityResult,
  SandboxAdvanceStatus,
  TriggerWebhookParams,
  WebhookTest,
  Health,
  ReferralEventType,
  WebhookEventType,
  ReferralEventData,
  PingEventData,
  ReferralEvent,
  ReferralCreatedEvent,
  ReferralContactedEvent,
  ReferralProviderMatchedEvent,
  ReferralBookedEvent,
  ReferralInTreatmentEvent,
  ReferralCompletedEvent,
  ReferralNotSuitableEvent,
  ReferralCancelledEvent,
  ReferralClosedEvent,
  PingEvent,
  WebhookEvent,
  ErrorType,
  ErrorCode,
  ErrorBody,
} from "./types.js";
