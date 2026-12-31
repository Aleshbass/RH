/**
 * `query`, `mutation` and their internal versions for anything a clinician or a clinic uses. Same as
 * _generated/server, with each account's two spaces kept apart (helpers/physioSpace.ts). Use these,
 * not the plain ones, in any module that reads or writes patients' records for a physio or a clinic.
 */
import {
  internalMutation as plainInternalMutation,
  internalQuery as plainInternalQuery,
  mutation as plainMutation,
  query as plainQuery,
} from "../_generated/server";
import { guardSpaces } from "./physioSpace";

export { action, internalAction } from "../_generated/server";
export type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";

function guarded<B>(build: B): B {
  return ((definition: any) => {
    const handler = typeof definition === "function" ? definition : definition.handler;
    const run = async (ctx: any, ...args: any[]) => handler(await guardSpaces(ctx), ...args);
    return (build as any)(typeof definition === "function" ? run : { ...definition, handler: run });
  }) as B;
}

export const query = guarded(plainQuery);
export const mutation = guarded(plainMutation);
export const internalQuery = guarded(plainInternalQuery);
export const internalMutation = guarded(plainInternalMutation);
