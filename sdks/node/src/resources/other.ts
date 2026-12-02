import { withResponse } from "../http.js";
import type { PagePromise } from "../pagination.js";
import type {
  CommercialTerms,
  Commission,
  CommissionListParams,
  EligibilityCheckParams,
  EligibilityResult,
  Provider,
  ProviderListParams,
  Referral,
  ReferralLink,
  ReferralLinkCreateParams,
  ReferralLinkListParams,
  ReferralLinkUpdateParams,
  Report,
  ReportPdf,
  RequestOptions,
  SandboxAdvanceStatus,
  Session,
  SessionListParams,
  TriggerWebhookParams,
  WebhookTest,
  WithResponse,
} from "../types.js";
import { Resource, segment } from "./base.js";

/** `/partners/sessions` */
export class Sessions extends Resource {
  /**
   * Lists sessions for your referrals, newest first (`GET /partners/sessions`). Single page:
   * `next_cursor` is always `null`. If `has_more` is `true`, narrow the filters.
   */
  list(params?: SessionListParams, options?: RequestOptions): PagePromise<Session> {
    return this.paginate<Session, SessionListParams>("/partners/sessions", params, options);
  }
}

function filenameFrom(disposition: string | undefined): string | null {
  if (!disposition) return null;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return match ? decodeURIComponent(match[1]) : null;
}

/** `/partners/reports` */
export class Reports extends Resource {
  /** Retrieves the progress report for a referral (`GET /partners/reports/{id}`). */
  async retrieve(id: string, options?: RequestOptions): Promise<WithResponse<Report>> {
    return this.requestJson<Report>({ method: "GET", path: `/partners/reports/${segment(id, "id")}` }, options);
  }

  /**
   * Downloads the progress report as a PDF (`GET /partners/reports/{id}/pdf`).
   * Resolves to a `Buffer` you can write to disk or stream to your own users.
   */
  async pdf(id: string, options?: RequestOptions): Promise<ReportPdf> {
    const result = await this.http.request(
      { method: "GET", path: `/partners/reports/${segment(id, "id")}/pdf`, responseType: "buffer" },
      options
    );
    const buffer = withResponse(result.buffer as Buffer, result.meta);
    Object.defineProperty(buffer, "filename", {
      value: filenameFrom(result.headers["content-disposition"]),
      enumerable: false,
      configurable: true,
      writable: false,
    });
    return buffer as ReportPdf;
  }
}

/** `/partners/providers` */
export class Providers extends Resource {
  /** Lists approved physiotherapists accepting patients (`GET /partners/providers`). Single page. */
  list(params?: ProviderListParams, options?: RequestOptions): PagePromise<Provider> {
    return this.paginate<Provider, ProviderListParams>("/partners/providers", params, options);
  }

  /**
   * Same filters and results as `list()`, served by `GET /partners/providers/search`.
   *
   * @deprecated The API deprecated this alias on 2 December 2026 (removal no earlier than
   * 1 December 2027). Use `providers.list()`, which takes the same parameters.
   */
  search(params?: ProviderListParams, options?: RequestOptions): PagePromise<Provider> {
    return this.paginate<Provider, ProviderListParams>("/partners/providers/search", params, options);
  }
}

/** `/partners/referral-links` */
export class ReferralLinks extends Resource {
  /** Creates a no-code referral link in your key's environment (`POST /partners/referral-links`). */
  create(params: ReferralLinkCreateParams = {}, options?: RequestOptions): Promise<WithResponse<ReferralLink>> {
    return this.requestJson<ReferralLink>({ method: "POST", path: "/partners/referral-links", body: params }, options);
  }

  /** Lists your referral links with their stats (`GET /partners/referral-links`). Cursor-paginated. */
  list(params?: ReferralLinkListParams, options?: RequestOptions): PagePromise<ReferralLink> {
    return this.paginate<ReferralLink, ReferralLinkListParams>("/partners/referral-links", params, options);
  }

  /** Activates or deactivates a link (`PATCH /partners/referral-links/{id}`). */
  async update(id: string, params: ReferralLinkUpdateParams, options?: RequestOptions): Promise<WithResponse<ReferralLink>> {
    return this.requestJson<ReferralLink>(
      { method: "PATCH", path: `/partners/referral-links/${segment(id, "id")}`, body: params },
      options
    );
  }
}

/** `/partners/commercial` */
export class Commercial extends Resource {
  /** Your contract terms and earnings summary (`GET /partners/commercial`). */
  retrieve(options?: RequestOptions): Promise<WithResponse<CommercialTerms>> {
    return this.requestJson<CommercialTerms>({ method: "GET", path: "/partners/commercial" }, options);
  }
}

/** `/partners/commissions` */
export class Commissions extends Resource {
  /** Your commission ledger, newest first (`GET /partners/commissions`). Live only; empty in sandbox. */
  list(params?: CommissionListParams, options?: RequestOptions): PagePromise<Commission> {
    return this.paginate<Commission, CommissionListParams>("/partners/commissions", params, options);
  }
}

/** `/partners/eligibility` */
export class Eligibility extends Resource {
  /**
   * Checks HMO eligibility (`POST /partners/eligibility`). Sandbox returns a simulated
   * preview; live keys currently get `APIError` with code `feature_not_available` (501).
   */
  check(params: EligibilityCheckParams, options?: RequestOptions): Promise<WithResponse<EligibilityResult>> {
    return this.requestJson<EligibilityResult>({ method: "POST", path: "/partners/eligibility", body: params }, options);
  }
}

/** `/sandbox/*` (sandbox `sk_test_` keys only; live keys get `PermissionError` `sandbox_only`). */
export class Sandbox extends Resource {
  /**
   * Moves a sandbox referral forward and fires the matching webhooks
   * (`POST /sandbox/referrals/{id}/advance`).
   */
  async advanceReferral(id: string, status: SandboxAdvanceStatus, options?: RequestOptions): Promise<WithResponse<Referral>> {
    return this.requestJson<Referral>(
      { method: "POST", path: `/sandbox/referrals/${segment(id, "id")}/advance`, body: { status } },
      options
    );
  }

  /** Sends a signed test event to your sandbox webhook endpoint (`POST /sandbox/trigger-webhook`). */
  triggerWebhook(params: TriggerWebhookParams, options?: RequestOptions): Promise<WithResponse<WebhookTest>> {
    return this.requestJson<WebhookTest>({ method: "POST", path: "/sandbox/trigger-webhook", body: params }, options);
  }
}
