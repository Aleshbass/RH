# CLAUDE.md

Guidance for Claude Code sessions in this repo.

## Every new feature gets a "New" tag (owner, 18 Dec 2026)

Anything new that people can see (a page, menu item, button, link or option) shows a "New" tag for 72 hours after it goes live, then the tag disappears by itself.

- Menu items: set `newSince` (ISO, UTC, when it went live). Supported on `AdminNavItem` (components/admin/shell/adminNav.ts) and the public header links (components/common/Header.tsx). For other menus, render the same tag.
- Anything else: put `<NewTag since="2026-12-18T00:00:00Z" />` (components/common/NewTag.tsx) next to it.
- Use the time it went live on production, not the commit time. Old dates need no clean-up (lib/newFeature.ts).

## Rehabify Care

Rehabify Care is the HMO-facing, video-guided, rules-based rehabilitation pathway.
- **Spec and status:** `docs/rehabify-care/`. Read `00-recon.md` first.
- **Build order:** prompts P0 to P13, run in that order. Open owner questions are listed at the end of `00-recon.md`.

### What it does

- An HMO applies and Rehabify admins approve it.
- The HMO gets an organisation account and a portal at `/hmo/*`.
- Members open a verified link at `/care/*` and meet Joy, an AI avatar guide that discloses it is an AI. They answer branching questions.
- A deterministic rules engine picks one outcome:
  - **AUTONOMOUS:** a care plan.
  - **CLINICIAN:** video, in-person or home care.
  - **URGENT:** medical escalation.
- Joy follows up on WhatsApp.

### Invariants (never break these)

1. **The engine decides the care level.** The rules engine decides. No LLM ever decides, scores or overrides an outcome.
2. **Fail safe.** Missing data, ambiguity, errors or unknown states route to CLINICIAN review, never to AUTONOMOUS.
3. **Red flags override everything.** The urgent screen is static text plus a call button and must not depend on video loading.
   - Emergency wording is never 112. It is "call Rehabify on 0806 152 5811" (`lib/rehabifyContact.ts`), plus "go to the nearest hospital" and "in Lagos, 767".
   - Also show the HMO's own number when one is configured.
4. **A human is always one tap away.** A "Talk to a clinician" control is visible on every member screen. Using it always creates a clinician case.
5. **No member health data goes to video or avatar vendors.** Clips are generic, pre-rendered and approved. Personalisation is on-screen text only.
6. **Pathway versions are frozen.** A published version is immutable and needs a recorded clinical sign-off. Sessions pin the version they started on.
7. **Everything is logged.**
   - Every state change is an append-only event.
   - Staff views of clinical data are audit-logged.
8. **HMOs see aggregates.** HMO users see aggregates and Rehabify IDs only, never answers, free text or names, unless the member consented.
9. **The server authorises.** Every Convex function authorises by role and org on the server. Never trust a client-supplied orgId, patientId or sessionId.
10. **Mobile first.** Mobile-first, low-bandwidth, WCAG 2.2 AA. The assessment must still work as text only if video fails.

### Owner decisions (17 Dec 2026; details in `00-recon.md`)

- **Organisations.** HMOs live in a new `organisations` table, separate from `partners` (type hmo) and from practices' own `clinicHmos`.
- **Roles.**
  - HMO roles live on membership rows.
  - A partnerships manager is an admin limited to the Partners pages.
  - A care clinician is an approved Rehabify physio flagged by an admin.
- **Video.** Clips are hosted on Cloudflare Stream and played with hls.js; no Mux. HeyGen provides lip-sync only. Joy's voice is always ElevenLabs Adeola (`tMe86XfyOYDzkWDEk6AQ`), the voice Joy already uses on WhatsApp; never a HeyGen voice. See `04-avatar-voice-scripts.md`.
- **Phone check.** "Verify with WhatsApp": the member sends a one-time code to Joy, as in `convex/joyConnect.ts`. Twilio SMS code as the fallback.
- **Clinical sign-off.** The clinical lead signs off pathways and golden tests.

### Conventions (repo-specific)

- **Where to build**
  - Build on a branch from `origin/main`, in a worktree. The local `main` in the main folder is often far behind.
  - Commit only your own files: other sessions edit this repo at the same time.
- **Deploying**
  - Deploy Convex prod before pushing, because Vercel deploys on push. Never run `npx convex deploy --verbose`; it prints secrets.
  - Deploy only when the owner says so.
- **Low-RAM machine (8 GB)**
  - Run one heavy job at a time.
  - Type-check changed files only; never run a full `tsc` or `next build` alongside other work.
  - No local GPU or ffmpeg. All media work goes through provider APIs or the remote worker.
- **Schema**
  - New tables go in `convex/schema/care.ts` (and `convex/schema/orgs.ts` if needed), not in `convex/schema.ts`.
  - Index every lookup.
  - Keep the number of new Convex modules small: the generated `api` type is at TypeScript's depth limit (TS2589).
- **IDs**
  - Add prefixes through `convex/helpers/rehabifyIdFormat.ts`, `convex/helpers/rehabifyIds.ts` and the `idCounters.kind` union. Keep the parse regex longest prefix first.
  - IDs are labels, never credentials.
- **Auth**
  - Use the existing helpers: `requireAdmin(ctx, "module:fn")` (`convex/helpers/partnerAccess.ts`), `getAuthenticatedUser` (`convex/auth.ts`).
  - Re-run `scripts/admin-access/gen-function-pages.mjs` after adding admin pages or functions.
  - HMO roles live on org membership rows, not on `users.role`.
- **Tokens and OTPs**
  - Use 32 random bytes and store only the SHA-256 (`convex/helpers/exerciseCrypto.ts`). Compare in constant time.
  - Throttle in Convex tables: the Next rate limiter does not cover Convex calls.
  - Never store plaintext codes.
- **Private files**
  - Read them through `privateFileUrl` (`convex/helpers/fileLinks.ts`), never `ctx.storage.getUrl`.
  - Check type and size in the save mutation.
- **Validation:** `v` validators for Convex arguments. Zod for Next routes and for the pathway definition JSON.
- **Email:** `deliverEmail` (`lib/email/deliver.ts`) with `renderEmail` (`lib/email/layout.ts`). One internalAction per email in `convex/actions/emails/`.
- **WhatsApp**
  - Convex queues an event in `joyEventOutbox`. Joy sends it with an approved template.
  - New templates need Meta approval, and the owner submits them.
  - Respect STOP streams (`joy/backend/app/queue/proactive.py`) and quiet hours.
- **Flags and kill switches:** opsSettings keys (`convex/helpers/opsSettings.ts`) plus per-org fields.
- **Clinical content**
  - Clinical content stays a draft until the clinical lead signs it off. Never invent clinical thresholds: mark them `TODO_CLINICIAN`.
  - Reuse `lib/redFlags.ts` and the exercise library (`convex/exerciseLibraryContent.ts`). Don't create another red-flag list.
- **Privacy**
  - Never log health data, tokens or phone numbers.
  - Add new secret routes (`/care`, `/hmo/accept-invite`) to `lib/sentryScrub.ts` `PATH_SECRETS`, `lib/analytics/privacy.ts` `PRIVATE_PATHS` and `lib/seo/config.ts` `PRIVATE_PATHS`.
  - Give those routes `no-store`, `no-referrer` and noindex headers, as `/x` has.
- **Finance:** HMO billing goes under Admin › Finance; payouts and clinic fees stay where they are. Finance and analytics views show IDs, not names.
- **UI**
  - Brand green `#00cd0f` on ink, with no teal and no glows. Use `components/icons.tsx`, `next/image` and the admin kit `components/admin/ui.tsx`.
  - Plain English, Nigerian spelling (organisation, enrolee).
- **Tests**
  - Write pure logic as `tsx` tests in `scripts/*.test.ts` or `node --test` files, and add them to `test:unit` so CI runs them.
  - Convex function tests (access rules, org isolation, tokens) go in `tests/convex/*.test.ts`, using vitest + convex-test with the shared seeding in `tests/convex/setup.ts`. Run `pnpm test:convex`; CI runs it too.
  - convex-test is pinned to 0.0.41 because the repo is on convex 1.31. Upgrade the two together.
  - The engine follows the `lib/learn/simulation/engine.ts` pattern: pure, no I/O, time injected.

### Working style

- Start in plan mode. Explore, give a short plan, then wait for the go-ahead.
- Make small commits and write tests with the code.
- If something conflicts with the repo, stop and ask.
- End every task with:
  - what changed (files)
  - how to run and test it
  - open questions
  - anything you were unsure about
