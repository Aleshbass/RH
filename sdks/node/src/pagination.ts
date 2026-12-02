import type { List, WithResponse } from "./types.js";

/** Upper bound for `autoPagingToArray`, to stop accidental unbounded downloads. */
const MAX_TO_ARRAY = 10_000;

export interface AutoPaging<T> extends AsyncIterable<T> {
  /**
   * Calls `onItem` for every item across all pages. Return `false` from `onItem` to stop early.
   */
  autoPagingEach(onItem: (item: T) => void | boolean | Promise<void | boolean>): Promise<void>;
  /** Collects items across pages into an array, up to `limit` items (at most 10,000). */
  autoPagingToArray(options: { limit: number }): Promise<T[]>;
}

/**
 * A list call. `await` it for one page, or iterate it with `for await` to walk every page:
 *
 * ```ts
 * const page = await client.referrals.list({ limit: 50 });
 * for await (const referral of client.referrals.list({ limit: 50 })) { … }
 * ```
 */
export type PagePromise<T> = Promise<WithResponse<List<T>>> & AutoPaging<T>;

type PageParams = { cursor?: string; [key: string]: unknown };

export function makePagePromise<T, P extends object>(
  fetchPage: (params: P) => Promise<WithResponse<List<T>>>,
  params: P
): PagePromise<T> {
  const first = fetchPage(params);
  // The first page is requested straight away. If the caller only iterates (or ignores the
  // result), make sure a failure can't surface as an unhandled rejection; awaiting still throws.
  first.catch(() => undefined);

  async function* iterate(): AsyncGenerator<T, void, undefined> {
    let page = await first;
    let previousCursor: string | undefined;
    for (;;) {
      for (const item of page.data) yield item;
      const cursor = page.next_cursor;
      // Single-page endpoints (sessions, providers) always return next_cursor: null.
      if (!page.has_more || !cursor || cursor === previousCursor) return;
      previousCursor = cursor;
      page = await fetchPage({ ...(params as PageParams), cursor } as P);
    }
  }

  const methods: AutoPaging<T> = {
    [Symbol.asyncIterator]: () => iterate(),
    async autoPagingEach(onItem) {
      for await (const item of iterate()) {
        if ((await onItem(item)) === false) return;
      }
    },
    async autoPagingToArray(options) {
      const limit = options?.limit;
      if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1) {
        throw new TypeError("autoPagingToArray requires a positive integer `limit`, e.g. { limit: 1000 }.");
      }
      if (limit > MAX_TO_ARRAY) {
        throw new TypeError(`autoPagingToArray supports at most ${MAX_TO_ARRAY} items. Use for await or autoPagingEach for more.`);
      }
      const items: T[] = [];
      for await (const item of iterate()) {
        items.push(item);
        if (items.length >= limit) break;
      }
      return items;
    },
  };
  return Object.assign(first, methods) as PagePromise<T>;
}
