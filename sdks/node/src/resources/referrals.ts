import type { PagePromise } from "../pagination.js";
import type { Referral, ReferralCreateParams, ReferralListParams, RequestOptions, WithResponse } from "../types.js";
import { Resource, segment } from "./base.js";

/** `/partners/referrals` */
export class Referrals extends Resource {
  /**
   * Creates a referral (`POST /partners/referrals`). Returns it with status `received`.
   * An `Idempotency-Key` is generated for you and reused if the request is retried;
   * pass `{ idempotencyKey }` to use your own (store it with your pending record).
   */
  create(params: ReferralCreateParams, options?: RequestOptions): Promise<WithResponse<Referral>> {
    return this.requestJson<Referral>({ method: "POST", path: "/partners/referrals", body: params }, options);
  }

  /**
   * Retrieves a referral by its `id`, `tracking_code` or your `partner_reference`
   * (`GET /partners/referrals/{id}`).
   */
  async retrieve(id: string, options?: RequestOptions): Promise<WithResponse<Referral>> {
    return this.requestJson<Referral>({ method: "GET", path: `/partners/referrals/${segment(id, "id")}` }, options);
  }

  /**
   * Lists referrals, newest first (`GET /partners/referrals`). `await` it for one page, or
   * use `for await (const referral of client.referrals.list())` to walk every page.
   */
  list(params?: ReferralListParams, options?: RequestOptions): PagePromise<Referral> {
    return this.paginate<Referral, ReferralListParams>("/partners/referrals", params, options);
  }
}
