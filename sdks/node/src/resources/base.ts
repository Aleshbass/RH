import { withResponse, type HttpClient, type QueryValue, type RequestSpec } from "../http.js";
import { makePagePromise, type PagePromise } from "../pagination.js";
import type { List, RequestOptions, WithResponse } from "../types.js";

/** Encodes one path segment (ids, tracking codes and partner references). */
export function segment(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string.`);
  }
  return encodeURIComponent(value.trim());
}

/** Turns a params object into query values, dropping undefined/null. */
export function toQuery(params: object | undefined): Record<string, QueryValue> {
  const query: Record<string, QueryValue> = {};
  if (!params) return query;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    query[key] = value as QueryValue;
  }
  return query;
}

export abstract class Resource {
  constructor(protected readonly http: HttpClient) {}

  protected async requestJson<T extends object>(spec: RequestSpec, options?: RequestOptions): Promise<WithResponse<T>> {
    const result = await this.http.request(spec, options);
    return withResponse(result.json as T, result.meta);
  }

  protected paginate<T, P extends object>(path: string, params: P | undefined, options?: RequestOptions): PagePromise<T> {
    return makePagePromise<T, P>(
      (pageParams) => this.requestJson<List<T>>({ method: "GET", path, query: toQuery(pageParams) }, options),
      (params ?? {}) as P
    );
  }
}
