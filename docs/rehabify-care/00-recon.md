# Rehabify Care: P0 recon

Checked against `origin/main` at `c4ee8b8e` (17 Dec 2026). All paths are relative to the repo root. Line numbers are approximate and will drift. Environment variables are named, never valued.

## Summary: what matters most

- **Some of this is half-built already.** HMO-related code already exists in three places:
  - `partners.type = "hmo"` (`convex/schema.ts:5678`)
  - practice-side HMO claims: `clinicHmos`, `hmoCovers`, `hmoAuthorisations`, `hmoClaimLines`, `hmoClaimBatches` in `convex/schema/clinicBusiness.ts`, with logic in `convex/clinicHmo.ts`
  - an HMO claim statement page for patients (`app/receipt/[token]/claim/page.tsx`)

  None of them is an HMO *organisation* with users. The plan has to say how a new `organisations` row relates to each.
- **There is no many-to-many org membership model.** `users.role` holds one value. Clinic membership is `users.clinicId`, so a person can belong to one clinic only. HMO staff need a membership table.
- **There is no OTP infrastructure.** No WhatsApp authentication template, no OTP table, no Convex rate limiter. SMS goes through Twilio (`convex/clinicSms.ts`), not Termii or Africa's Talking.
- **No video or avatar vendor is wired in.** Mux, HeyGen and D-ID appear nowhere. The closest hosting option today is the Learn pipeline: encrypted HLS on R2, encoded by a remote ffmpeg worker (`convex/learnVideo.ts`).
- **Several rules-based care precedents exist:**
  - self-guided programmes (pure rules, versioned sign-off)
  - Joy Wellbeing screening (most-serious-answer-wins)
  - the Learn simulation engine (pure TypeScript shared by Node tests, Convex and the browser, with immutable published versions)

  The Care engine should copy their patterns, not duplicate their red-flag lists.
- **There are no Convex function tests.** No vitest, jest or convex-test. Pure logic is tested with `tsx scripts/*.test.ts`. The org-isolation tests P1 asks for need a new harness.
- **Owner decisions the prompts contradict:**
  - The emergency wording is "call Rehabify on 0806 152 5811", not 112 (`lib/rehabifyContact.ts`).
  - The brand is green `#00cd0f` on ink, not teal.

  See "Where the build prompts differ from the repo" below.

## 1. Auth

- **Provider: Clerk.** `@clerk/nextjs`, `@clerk/backend` (`package.json`). Convex trusts a single issuer, `CLERK_JWT_ISSUER_DOMAIN` (`convex/auth.config.ts`).
- **Roles.** The source of truth is `users.role` (`convex/schema.ts:62-76`). It holds one of: `physiotherapist`, `clinic_owner`, `patient`, `family_member`, `doctor`, `admin`, `partner`, `clinic_staff`, `blog_editor`, `learn_instructor`. The type is `UserRole` (`convex/auth.ts:7`).
  - Clerk `publicMetadata.role` is written only for auto-created patients (`convex/actions/patientJoin.ts`).
  - Roles that only an admin can assign, and the rule that onboarded users can't change their own role: `convex/helpers/roleLock.ts`.
- **Convex helpers:**
  - `getAuthenticatedUser` blocks `adminSuspendedAt`. `ensureUserRole`. `ensureClinicOwner`. All in `convex/auth.ts`.
  - `getViewer`, `requireViewer`, `requireAdmin(ctx, "module:fn")`, `requirePartnerAccess` (`convex/helpers/partnerAccess.ts`).
  - `requireFullAdmin`, `adminPageGate` (`convex/helpers/adminAccess.ts`).
  - `requirePhysio`, `requireClinicCareAccess` (`convex/helpers/careAccess.ts`).
  - `resolveClinicMember`, `canUseArea`, `requireClinicWrite` (`convex/clinicTools.ts`).
  - `getPractice`, `practiceCan` (`convex/helpers/practiceScope.ts`).
  - `assertServerCaller` for Next-to-Convex calls with `CONVEX_SERVER_SECRET` (`convex/helpers/serverSecret.ts`).
- **Admin permissions are per page, not per named role.**
  - `adminAccess {userId, full, pages[]}` (`convex/schema.ts:~5448`). No row means full access.
  - The function-to-page map `convex/helpers/adminFunctionPages.ts` is **generated** by `scripts/admin-access/gen-function-pages.mjs`. Re-run it after adding admin pages or admin functions.
  - There is no `partnerships_manager` role today.
- **Next.js routes.** `middleware.ts` only enforces sign-in (`auth.protect()` on `/dashboard(.*)` and the onboarding paths). It does no role checks; pages and Convex do those (for example `app/dashboard/admin/layout.tsx` with `lib/auth/serverViewer.ts`).
  - Host rewrites: `docs.`, `partners.`, `api.`, `learn.`, `status.`, `admin.`.
  - `/care` and `/hmo` are not protected, so they are public by default.
- **MFA.** Admin-only, Clerk 2FA. Enforced by `assertAdminTwoFactor` (`convex/helpers/adminTwoFactor.ts`) when the ops setting `admin_two_factor_required` is on; it is off by default (`convex/helpers/opsSettings.ts`). Sync route: `app/api/security/two-factor-sync/route.ts`. Nothing for non-admins.
- **Invite and token patterns to copy:**
  - Hashed tokens:
    - `teamInvites.codeHash` (`convex/teamAccess.ts`)
    - `exerciseShareLinks` at `/x/<token>`: SHA-256 token, 4-digit PIN with lockout, per-device session hash (`convex/helpers/exerciseAccess.ts`, `app/x/[code]/page.tsx`). This is the closest existing "link + second factor" flow.
  - Token helpers: `randomToken`, `sha256Hex`, `pinHash` (`convex/helpers/exerciseCrypto.ts`).
  - Older codes stored in plain text: `/j`, `/go`, care-circle invites, clinic staff invites. Don't copy these.
- **Patient phone + PIN sign-in.** `patientPinLogins` (`convex/schema.ts:~237`) with PBKDF2 hashing and lockouts. A correct PIN mints a Clerk sign-in ticket (`convex/patientJoin.ts`, `convex/actions/patientJoin.ts`).

## 2. Existing entities

- **users** (`convex/schema.ts:29-156`): `clerkId`, email, names, `phoneNumber` (`by_phone_number`), `role`, `clinicId`/`clinicRoleId`/`status`, `patientNumber` and `staffNumber`, `whatsappLinkedPhone`, `recordOnly`.
- **patientProfiles** (`convex/schema.ts:962-1004`): city, state, `mainComplaint`, `preferredFormat` (online/home_visit/clinic), `ageYears`.
- **physiotherapistProfiles** (`convex/schema.ts:833-959`):
  - licence: `licenseNumber`, `certificationBoard`, `licenseExpiryDate`, `listingPausedForLicence`
  - practice and pricing: `practiceMode`, `availabilitySchedule` (`v.any`), rates
  - location: `latitude`/`longitude`, `coveredZoneIds`
  - Joy matching fields: `joySpecialtyTags`, `joyServiceModes`, `joyServiceAreas`

  The MRTB register check is in `accountApprovalStatus.registerCheckedAt`; approvals are in `convex/accountApproval.ts`.
- **clinics** (`convex/schema.ts:769-830`): `clinicNumber`, `state`, `registrationNumber`, `patientSharing` (ids/names/full).
  - `clinicRoles {permissions[]}` (`convex/schema.ts:~3818`).
  - `clinicStaffInvitations` (`convex/schema.ts:~1204`).
  - `clinicDocuments` (`convex/schema.ts:~1571`).
- **appointments** (`convex/schema.ts:1660-1731`): status scheduled through no_show; `appointmentType` in-person/telehealth.
- **marketplaceBookings** (`convex/schema.ts:4044-4224`):
  - mode: `joyServiceMode` (home_visit/clinic/online)
  - status: `bookingStatus`, `paymentStatus`
  - links: `partnerId`, `referralId`, `employerId`, `prepaidCareId`

  Care mode is stored three different ways: appointments, bookings and AwaDoc.
- **Matching:**
  - website: `convex/marketplace/matching.ts` (`getMatchedPhysiotherapists`)
  - Joy: `convex/joyMatching.ts` (`matchCandidates`, `rankedJoyMatches`)
  - admin routing: `convex/adminReferrals.ts` (`assignReferralToClinic`, `assignPhysiotherapistToReferral`)
- **partners** (`convex/schema.ts:5671-5752`):
  - type: hmo, hospital, corporate, employer, doctor, and others
  - **one owner only** (`ownerClerkId`)
  - `approvalStatus` plus `productionStatus` (sandbox, then go-live)
  - files: a logo only

  Applications: `convex/partners.ts` `applyForPartner`. Review: `convex/adminPartnerships.ts`. Child tables key on the partner `code` string.
- **Referrals.** `inboundReferrals` (`convex/schema.ts:2475-2591`) has statuses, assignment, `billingMode` (including `hmo_direct_billing`, which no Convex logic acts on) and admin-only `clinicalNotes`.
  - Creation: `convex/helpers/partnerReferralCore.ts` (`createReferralCore`).
  - Every status change goes through `transitionReferral` (`convex/helpers/partnerEvents.ts`).
- **Partner developer platform.** Routes under `app/api/v1/partners/*`; code in `lib/partner-api/*` (HMAC gateway, Upstash limits, Zod validation, changelog). `POST /v1/partners/eligibility` returns 501 on live keys (`app/api/v1/partners/eligibility/route.ts`).
- **partnershipInquiries** (`convex/schema.ts:~4966`): kinds partnership, demo, employer_pilot, wellness_check. Inserted by `convex/public.ts`.
- **Employers.** `employerAccounts` and `employerLedger` (`convex/schema/platformOps.ts:211-246`), logic in `convex/employers.ts`. A company code plus a balance; no members, no portal.
- **AwaDoc.** Tables `awadocTherapies`, `awadocVisits`, `awadocEventLog`, `awadocOutbox` (`convex/schema.ts:~4726-4908`). Code: `convex/awadoc.ts`, `convex/helpers/awadocCore.ts`, `app/api/awadoc/*`, `lib/awadoc/awadoc.ts`. Not a `partners` row.
- **Subscriptions:**
  - clinic plans: `clinicSubscriptions` (`convex/schema.ts:331-386`), `convex/clinicBilling.ts`
  - Individual Pro: `physioSubscriptions` (`convex/schema.ts:~5490`), `convex/physioPlans.ts`
  - patient Flex: `patientPlanEntitlements`
- **Care queue.** `careSignals` (`convex/schema.ts:590-652`) has kinds awaiting_physio, unpaid_checkout, joy_matching, browsing, no_physio, help_choosing, self_guided, wellbeing. Raised with `raiseCareSignal` (`convex/helpers/careSignals.ts`); queue logic in `convex/careQueue.ts`.
- **Episodes.** `careEpisodes` (`convex/schema.ts:2049-2111`).

## 3. Rehabify ID generator

- **Format:** `convex/helpers/rehabifyIdFormat.ts`. Kinds are patient, staff and clinic; `ID_START = 100001`, so the numeric part is 6 digits. The parse regex is `/^(RHCL|RHP|RHC)(\d{6,})$/`, with the longest prefix first. The file states that IDs are labels and never credentials.
- **Allocation:** `allocateRehabifyId`, `ensureUserNumbers`, `ensureClinicNumber` in `convex/helpers/rehabifyIds.ts`. A single counter row per kind in `idCounters` (`convex/schema.ts:253-256`; kinds patient, staff, clinic, receipt). It is transactional through Convex mutation retries.
- **Backfill:** a 30-minute cron runs `rehabifyIds.assignMissing` (`convex/crons.ts`, `convex/rehabifyIds.ts`).
- **To add a prefix:**
  1. Add the kind to `RehabifyIdKind`, `ID_PREFIX` and `PREFIX_TO_KIND`, keeping the regex longest-first.
  2. Add the literal to the `idCounters.kind` union.
  3. Add a number field and index on the new table, following `clinics.clinicNumber` / `by_clinic_number`.
  4. Add an `ensureXNumber` helper.
  5. Extend `assignMissing` and `auditDuplicates`.
- **Other ref schemes:** receipts `RH-RCT-n` (shares `idCounters`, `convex/helpers/receipts.ts`), `CLM-yyyymm-nnn` HMO claims (`convex/clinicHmo.ts`), `RHB-…` referral tracking codes (`convex/helpers/partnerShared.ts`).

## 4. Joy

- **Location.** Python FastAPI app in `joy/backend/app`, running on Railway (api, worker, reconcile services).
- **Outbound WhatsApp.** Meta Cloud API called directly with httpx (`joy/backend/app/queue/tasks.py`: `_post_message`, `send_whatsapp_text`).
  - Inside 24 hours it sends free text. Outside, it sends the message's approved template, or the generic `WHATSAPP_UPDATE_TEMPLATE`. The 24-hour window is tracked in Redis.
  - Template catalogue: `joy/backend/app/queue/templates.py`. Six UTILITY templates, English only. **No AUTHENTICATION template.**
- **Inbound.** `joy/backend/app/api/webhooks/whatsapp.py` verifies `X-Hub-Signature-256` and enqueues to Redis. The worker is `joy/backend/app/queue/worker.py`, with retries and a dead-letter queue.
- **LLM.** Joy uses OpenAI only (`joy/backend/app/config.py`; calls in `joy/backend/app/llm/gemini_client.py`, a legacy file name).
  - The website uses `convex/helpers/llm.ts`: OpenAI by default, Gemini optional via `LLM_PROVIDER`.
  - AI scribe: `convex/scribe.ts` plus OpenAI realtime transcription (`components/physio/notes/scribe/liveTranscriber.ts`).
  - Voice: ElevenLabs, with OpenAI TTS as fallback (`joy/backend/app/conversation/voice_reply.py`).
- **Consent and opt-out.**
  - STOP, PAUSE and START work in any state (`joy/backend/app/conversation/turn_handler.py`), applied per stream (`joy/backend/app/queue/proactive.py` STREAMS: wellbeing, exercise).
  - Meta marketing opt-out code 131050 is handled.
  - Erasure: `joy/backend/app/ops/erase.py`.
  - `patientConsents` in Convex covers partner referrals only (`convex/schema.ts:~5841`).
- **Quiet hours.** Recovery rhythm sends between 10:00 and 21:00 Lagos time (`joy/backend/app/exercises/rhythm.py`). Push notifications default to quiet 22:00-07:00 (`convex/helpers/pushCategories.ts`). No quiet-hours gate on event-driven sends was found (unconfirmed).
- **Safety:**
  - deterministic crisis check (`safety/crisis.py`)
  - volunteered red flags (`safety/volunteered_red_flags.py`)
  - JSON clinical engine (`safety/clinical_engine_v1.json`, `safety/clinical_engine.py`)
  - emergency constant `CALL_REHABIFY` (`safety/contact.py`), mirrored on the website in `lib/rehabifyContact.ts`
- **Website and Joy.** Every call is HMAC-signed with a 300-second clock limit.
  - Convex to Joy events: `joyEventOutbox` (`convex/helpers/joyEvents.ts`, `convex/joySync.ts`, `convex/joyIntegration.ts`), received by `joy/backend/app/api/integrations/rh_events.py`.
  - Convex to Joy's internal API: `convex/joyChats.ts` (`JOY_INTERNAL_API_SECRET`).
  - Joy to Convex: `/joy-integration/*` and `/joy-read/*` (`convex/http.ts`, `convex/joyGateway.ts`).
  - Joy to Next: `app/api/v1/joy/*` (`lib/joy-integration/auth.ts`).
- **SMS and OTP.** Twilio only (`convex/clinicSms.ts`, `convex/homeVisitSafety.ts`, `convex/actions/patients/alternateInvites.ts`; env `TWILIO_*`). No OTP is sent anywhere.

## 5. Email

- **Helper.** `deliverEmail` (`lib/email/deliver.ts`) tries SES first and falls back to Resend. Never throws. `sendEmail` in `lib/email/emailService.ts` sits on top of it.
  - SES is called through the v2 API with SigV4 (`lib/email/ses.ts`; env `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY`, `SES_REGION`, `SES_FROM_EMAIL`).
  - Sender domain: physioaroundme.com.
- **Layout.** `renderEmail()` plus blocks (`lib/email/layout.ts`). One internalAction per email in `convex/actions/emails/*.ts`.
- **Joy** sends its own emails through Resend directly (`joy/backend/app/queue/tasks.py`).

## 6. File storage and media

- **Uploads.** Convex `generateUploadUrl` (`convex/files.ts`) lets signed-out guests upload images and PDFs. Type and size are checked in each save mutation, for example `convex/careers.ts` (PDF, 5 MB). Client hook: `lib/hooks/useFileUpload.ts`.
- **Private reads** go through `privateFileUrl` (`convex/helpers/fileLinks.ts`): signed links that live 1-2 hours, served by `/files/get`. Files over 18 MB fall back to Convex's permanent public link.
- **Cloudinary** (public, hard-coded URLs): `lib/marketingVideos.ts`.
- **R2.** `convex/helpers/r2.ts`. Learn uses AES-128 HLS at 480p and 720p, encoded by the remote worker at `LEARN_VIDEO_WORKER_URL`, with 10-minute playback tokens (`convex/learnVideo.ts`) and an hls.js player (`components/learn/video/ProtectedStream.tsx`).
- **ImageKit** (private, signed): `convex/helpers/imagekit.ts`.
- **Video calls:** Stream (`convex/stream.ts`, `components/video/*`).
- **ElevenLabs:** Joy voice, Learn sims (`convex/learnSimConsult.ts`), offline scripts in `scripts/exercise-3d/voice/`.

## 7. Admin dashboard

- **Nav.** One file, `components/admin/shell/adminNav.ts`, which also feeds the command palette and breadcrumbs. Groups: overview, physios, patients, clinics, marketplace, partners, finance, library, learn, blog, platform, developer.
- **Finance** holds Transactions, Bank transfers, Refunds, Marketplace revenue, Accounting, Revenue settings and Money routing. Payouts and Clinic fees sit outside it, and patients are shown by Rehabify ID.
- **Partners already exists.** "Partners & applications" is at `/dashboard/admin/partnerships` (`app/dashboard/admin/partnerships/page.tsx`), with tabs applications, golive, inquiries, bulk_payouts and revenue, plus the Employer billing, Employer outreach, Contracts and AwaDoc pages.
- **UI kit.** `components/admin/kit.tsx` and `components/admin/ui.tsx`. Reference page: `app/dashboard/admin/self-guided/page.tsx`.
- **Gating.** Client side: `adminPathAllowed` (`components/admin/shell/adminNav.ts`, `AdminShell.tsx`). Server side: `requireAdmin(ctx, "module:fn")`.

## 8. UI

- **Components.** shadcn/ui new-york (`components.json`, `components/ui/*`), plus framer-motion, sonner and recharts.
- **Tailwind v4.** Tokens live in `@theme` in `app/globals.css:117-161`; `tailwind.config.js` is not read.
  - Brand: `rh-lime #00cd0f` on `rh-ink #0b1312`, `rh-canvas #f4ede3`.
  - Portals use `--pt-*` tokens (`app/patient-portal.css`).
  - Teal survives only as legacy tokens and in a stale `.interface-design/system.md`.
- **Fonts.** Cal Sans and Matter, loaded in `app/layout.tsx`.
- **Icons.** `components/icons.tsx` (Font Awesome wrapped as SVG).
- **Forms.** react-hook-form + Zod in about 7 files (`components/admin/exercises/ExerciseForm.tsx`, `components/physio-register/PhysioRegisterWizard.tsx`). Most other forms use `useState`.
- **Shells:**
  - patient: `components/patient/shell/PatientShell.tsx`
  - physio: `components/physio/PhysioShell.tsx`
  - clinic: inline in `app/dashboard/clinic/layout.tsx`
  - partner portal: `app/partners/portal/layout.tsx`
  - admin: `components/admin/shell/AdminShell.tsx`
- **Public chrome.** Header `components/common/Header.tsx`, footer `components/landing/Footer.tsx`. Which routes get them is decided in `components/layout/ConditionalLayout.tsx`, which lists `/care-invite` but not `/care/`.
- **Page templates for `/organisations/hmos`:** `components/platform/employers/EmployersPage.tsx`, `components/platform/physio/PhysioPage.tsx`. `app/partnerships/page.tsx` already has an "HMOs & insurers" card.
- **SEO.** Sitemap `app/sitemap.ts`. Robots `app/robots.ts`, with `PRIVATE_PATHS` in `lib/seo/config.ts`.

## 9. Cookie consent, analytics, monitoring

- **Consent.** The `rh_consent` cookie, analytics category only (`lib/consent.ts`), recorded in Convex `cookieConsents` (`convex/cookieConsent.ts`). Banner: `components/consent/ConsentProvider.tsx`.
- **PostHog.** EU host, consent-gated, autocapture and recording off (`lib/analytics/posthog.ts`). `PRIVATE_PATHS` and the URL scrubber are in `lib/analytics/privacy.ts`.
- **Sentry.** `sentry.*.config.ts` and `instrumentation.ts`, scrubbed by `lib/sentryScrub.ts` (headers, emails, IPs, secret query params, `PATH_SECRETS` segments).
- **Convex logs.** No general redactor. Audit rows are scrubbed by `scrub()` in `convex/helpers/adminAudit.ts`.

## 10. Tests, CI, lint, env, dev

- **Tests:**
  - Playwright smoke tests run against production (`playwright.config.ts`, `tests/smoke.spec.ts`); offline suite in `tests/offline/`.
  - `node --test` suites: `tests/learn-*`, `tests/partner-api/*`.
  - `tsx` assert scripts: `scripts/*.test.ts`.
  - No vitest, jest or convex-test.
- **Scripts** (`package.json`): `test:unit` runs only three files (search-filters, self-guided, wellbeing). Also `test:money`, `test:api`, `typecheck`, `typecheck:convex`, `lint`, `dev`, `dev:all`.
- **CI** (`.github/workflows/ci.yml`): typecheck, Convex typecheck, lint, `test:api`, `test:money` and `test:unit`, then Playwright smoke tests after a Vercel production deploy. Joy has its own `joy.yml` (pytest).
- **TypeScript and lint.** Strict on (`tsconfig.json`, `convex/tsconfig.json`). ESLint flat config (`eslint.config.mjs`), with `ignoreDuringBuilds` set. `convex/clerk.ts` is `@ts-nocheck`.
- **Env.** `.env.example` lists Vercel variables at the top and Convex variables commented below.
- **Validation and limits.** Zod is used in Next routes; Convex uses `v` validators. The rate limiter is `lib/rate-limiter.ts` (Upstash, Next routes only). Convex uses custom counter tables instead. The only captcha is Clerk's, on sign-up.
- **Security headers** (`next.config.mjs` `headers()`): HSTS (no preload), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a **report-only** CSP. `/x/:path*` gets `no-store` and noindex, a pattern to copy for `/care`.
- **Dev.** `start-dev.ps1`, `pnpm dev:all`.
- **Machine limits.** The owner's laptop has 8 GB of RAM: one heavy job at a time, type-check per file, and avoid full `tsc` or `next build` alongside other work.

## 11. Exercise library

- **Table.** `exercises` (`convex/schema.ts:1884-1977`): clinical text, `animationSlug`, `sided`, `animationStatus` (draft/approved, clinician sign-off), `ownMedia`.
- **3D content.**
  - Source: `convex/exerciseLibraryContent.ts` (`LIBRARY`, `clipIdFor`).
  - Generated catalogue `convex/exerciseLibraryCatalog.ts`. Never hand-edit it.
  - Assets: encrypted files in `public/exercise-library/<version>/`. Pipeline: `scripts/exercise-3d/README.md`.
- **Access.** Keys come only from `requestViewerGrant` (`convex/exerciseLibrary.ts`). It allows staff, a patient viewing their own programme, or a PIN-link session; everything is rate-limited and logged. Signed-out visitors get only `DEMO_CLIPS`. Viewer: `components/exercise3d/ExerciseViewer.tsx`.
- **Programmes.** `exercisePrograms` (`convex/schema.ts:6319-6372`) requires `patientId` and `createdBy` as user ids. Logs go to `exerciseProgramLogs` (pain 0-10), with logic in `convex/exercisePrograms.ts`.
  - A pain score of 7 or more alerts the clinician.
  - `createdBy === patientId` already means "self-guided" (`convex/helpers/selfGuided.ts`).
- **Camera coach.** `components/guided-session/*`, `lib/motion/poseTracker.ts`.

## 12. Existing rules-based care code

- **Self-guided programmes:**
  - content: `convex/selfGuidedData.ts` (3 programmes, `GENERAL_CHECKS`, `STOP_RULES`)
  - pure rules: `convex/helpers/selfGuidedRules.ts`, tested by `scripts/self-guided.test.ts`
  - orchestration: `convex/selfGuided.ts`
  - tables: `selfGuidedEnrolments`, `selfGuidedCheckIns` (`convex/schema/platformOps.ts`)
  - sign-off: per programme version in opsSettings `self_guided`

  Hard-coded and for signed-in patients only. This is the base for autonomous care plans, but not the engine.
- **Questionnaires and outcomes.** Pure scoring in `lib/questionnaires/scoring.ts`. `outcomeChecks` (`convex/schema/outcomes.ts`). Both require a `physiotherapistId`.
- **Red flags exist in six places:**
  - `lib/redFlags.ts`
  - `convex/findHelp.ts`
  - `GENERAL_CHECKS` in `convex/selfGuidedData.ts`
  - the `libraryRedFlags` table
  - the Wellbeing forms
  - Joy's `joy/backend/app/safety/clinical_engine_v1.json`
- **Joy Wellbeing.** Pure screening rules where the most serious answer wins (`lib/wellbeing/screening.ts`, tested by `scripts/wellbeing.test.ts`). Versioned sign-off columns in `convex/schema/wellbeing.ts`.
- **Learn simulations.** A pure engine with no imports (`lib/learn/simulation/engine.ts`), case JSON in git (`content/sim-cases/`), immutable versions in `learnSimVersions` (`convex/schema/learnSims.ts`), tests in `tests/learn-simulation/engine.test.mjs`. This is the best packaging template for the Care engine.
- **Pelvic health.** There is no pelvic-health pilot or pathway code; only exercise slugs.
- **SOAP notes:**
  - `sessionLogs` (`convex/schema.ts:1785-1849`) **requires `appointmentId`**
  - editor: `components/physio/notes/ClinicalNoteEditor.tsx`; drafts: `components/physio/notes/draftStore.ts`
  - scribe: `convex/scribe.ts`, `ScribeContext` in `convex/helpers/scribeDraft.ts`
  - precedent for a structured handover: Joy's `joyIntakes`, shown through `convex/joyHandoff.ts` and `components/physio/workspace/JoyHandoffPanel.tsx`

## Risks and gaps

**HMO organisations and org-scoped roles**
- Three HMO concepts already exist: `partners` type hmo, practice `clinicHmos`, and Joy's insurance alert. A fourth must be clearly related to them, or reporting and billing will drift.
- `users.role` holds one value, so adding an `hmo_*` role clashes with people who are also patients or physios. A membership table avoids that.
- `convex/schema.ts` is about 7,100 lines; new tables belong in `convex/schema/<area>.ts`. Every new admin function needs `gen-function-pages.mjs` re-run. Wipe, export and demo code must learn the new tables (`convex/adminClinicWipe.ts`, `convex/demo.ts`).
- The generated Convex `api` type is at TypeScript's depth limit (TS2589). Keep new modules few, and use `makeFunctionReference` where needed.

**Tokenised member access**
- Member pages sit outside the signed-in area, so every Convex function behind `/care` must re-validate the token or session itself (as `resolveShareSession` does).
- The Next rate limiter does not protect Convex functions called from the browser. OTP and token throttles must live in Convex tables.
- `/care` and `/hmo/accept-invite` must be added to:
  - `lib/sentryScrub.ts` `PATH_SECRETS`
  - `lib/analytics/privacy.ts` `PRIVATE_PATHS`
  - `lib/seo/config.ts` `PRIVATE_PATHS`
  - `components/layout/ConditionalLayout.tsx`

  They also need their own `no-store`, `no-referrer` and noindex headers, like `/x`.
- Anonymous members need a `users` row so that programmes, logs and episodes work, because those all key on user ids. Precedents: record-only users, `patientPinLogins`.

**OTP**
- WhatsApp OTPs need a Meta AUTHENTICATION-category template, which the owner submits. Utility templates may not carry codes.
- SMS fallback can use the existing Twilio integration. Nigerian DND and sender-ID registration are unhandled.

**Rules engine**
- Don't add a seventh red-flag list. Pathway JSON is authored and signed off in the new format, and golden tests cross-check it against `lib/redFlags.ts` and Joy's engine.
- Pick one sign-off style. Recommendation: immutable published snapshots, as Learn sims do.

**Video hosting**
- Hosting is Cloudflare Stream (decision 4). It runs on the existing Cloudflare account, so the one new vendor and sub-processor is HeyGen.
- Generic, approved clips carry no member data, so public playback is acceptable.
- No local ffmpeg is needed: Stream ingests from a URL and does the encoding.
- Stream already receives patient names for calls (`convex/stream.ts`). That belongs in the P12 sub-processor list.

**Testing**
- No harness runs Convex functions against a database. Cross-org and IDOR tests need `convex-test` plus vitest (new dev dependencies) or must be written against pure helpers.
- Playwright exists only as production smoke tests.

## Where the build prompts differ from the repo (edit before running)

| Prompt | Says | Repo / owner rule | Suggested edit |
|---|---|---|---|
| Context, P2, P4, P7, P9 | "Call 112", `emergencyNumber` default 112 | Owner, 17 Nov: 112 doesn't work in Nigeria. Use "call Rehabify on 0806 152 5811", "go to the nearest hospital", "in Lagos you can also call 767" (`lib/rehabifyContact.ts`) | Use the Rehabify line by default; show the HMO's own number as well when it is configured |
| P0 item 8, P7 | Teal brand, "Rehabify teal" | Green `#00cd0f` on ink, no glows (`app/globals.css`) | Green accent, or the org's brand colour |
| Context, P1 | "Validate all inputs with Zod" | Convex args use `v` validators; Zod only in Next routes | `v` for Convex args; Zod for Next routes and pathway JSON |
| P1 | Roles `hmo_admin`/`hmo_staff`/`hmo_viewer`, `partnerships_manager`, `care_clinician` | One `users.role`; admin limits are per page (`adminAccess`) | HMO roles live on membership rows; partnerships manager = admin with Partners pages ticked; care clinician = approved physio plus an admin-set flag row |
| P1 | `partnerApplications` table | "Partner applications" already means `partners` rows (`convex/adminPartnerships.ts`) | Name it `orgApplications` |
| P1 | `featureFlags` table | Flags live in opsSettings (`convex/helpers/opsSettings.ts`) | Use opsSettings keys plus per-org fields |
| P1 | IDs `RH-O-#####` (5 digits) | The generator uses 6 digits from 100001 | 6 digits for all new prefixes |
| P1, P2, P4, P13 | Unit and E2E tests | No convex-test or vitest; Playwright only against production | Add vitest + convex-test for Care modules; local Playwright runs are heavy on 8 GB |
| P2 | Turnstile captcha | Not set up (needs keys) | Honeypot plus Convex counters now; Turnstile once keys exist |
| P3 | New admin "Partnerships" section | "Partners & applications" already exists at `/dashboard/admin/partnerships` | Add an "HMO partners" page under the Partners group |
| P3 | 5-minute signed document URLs | `privateFileUrl` links last 1-2 h | Add a short-TTL option to `privateFileUrl` |
| P4 | MFA for hmo_admin | Only admins have Clerk 2FA enforcement | Reuse the Clerk 2FA sync pattern for org admins |
| P5 | OTP by WhatsApp template or Termii / Africa's Talking SMS | Twilio is integrated; a "send a code to Joy" pattern exists (`convex/joyConnect.ts`) | "Verify with WhatsApp" (the member sends a code to Joy), with Twilio SMS fallback (decision 5) |
| P7, P8 | Mux (`@mux/mux-player-react`, Mux webhooks, `MUX_*` env) | Cloudflare account exists; Learn uses hls.js | Cloudflare Stream plus hls.js (decision 4) |
| P9 | "Prefill SOAP note" | `sessionLogs` requires `appointmentId` | Prefill through `draftStore` / `ScribeContext` when the visit is booked |
| P10 | Joy follow-ups | Convex → `joyEventOutbox` → Joy event plus template; STOP is per stream (`proactive.py`) | New event type, new templates for Meta approval, new STOP stream |
| Section 0 | "Avatar prompts A1 to A6 in section 4" | Not in the document received | Written in `04-avatar-voice-scripts.md` |

## Owner decisions (17 Dec 2026)

These override the build prompts wherever they differ.

1. **Emergency wording.** Use the Rehabify line everywhere in Care, never 112: "call Rehabify on 0806 152 5811", "go to the nearest hospital", and in Lagos, 767 (`lib/rehabifyContact.ts`). Also show an HMO's own emergency number when one is configured.
2. **What an HMO is.** A new `organisations` table, separate from `partners` (type hmo) and from practices' own `clinicHmos`. Links between them can come later.
3. **Who HMO staff are.**
   - HMO roles (`hmo_admin`, `hmo_staff`, `hmo_viewer`) live on membership rows, not on `users.role`.
   - A partnerships manager is an admin whose Admin access is limited to the Partners pages.
   - A care clinician is an approved Rehabify physio that an admin flags.
4. **Video hosting: Cloudflare Stream instead of Mux.**
   - It uses the existing Cloudflare account and needs no new vendor. It handles upload from a URL, encoding, adaptive HLS, thumbnails and signed URLs; generated captions and webhooks are to confirm in the docs during P8.
   - Pricing: $5 per 1,000 minutes stored, $1 per 1,000 minutes watched.
   - The player is the repo's existing hls.js (as in `components/learn/video/ProtectedStream.tsx`) or Stream's own player. Not `@mux/mux-player-react`.
   - HeyGen stays the avatar vendor, driven by ElevenLabs audio in Joy's existing voice (see `04-avatar-voice-scripts.md`).
   - Env: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_API_TOKEN`, `CLOUDFLARE_STREAM_WEBHOOK_SECRET` in place of the `MUX_*` vars. The owner turns Stream on in the Cloudflare dashboard.
5. **Phone verification: "Verify with WhatsApp".** This needs nothing from Meta.
   - The page shows a button (a QR code on desktop) that opens WhatsApp with a one-time code already typed to Joy, for example "Verify me: K7P3XQ".
   - The member taps send. Joy checks that the sending number matches the roster phone (or becomes the verified phone, for cohort links) and confirms the session.
   - It reuses the "send a code to Joy" pattern from `convex/joyConnect.ts` and opens Joy's free 24-hour reply window for follow-ups.
   - Fallback: a 6-digit SMS code through the existing Twilio integration. The prompts' WhatsApp authentication template isn't needed.
6. **Clinical sign-off.** The clinical lead who signs off self-guided programmes also signs off pathways and golden tests.
7. **Section 4** (avatar, voice and script prompts A1-A6) was missing and is written in `04-avatar-voice-scripts.md`.
8. **Repo visibility.** The owner said to push these docs anyway (the repo is public). Keep secrets and exploit detail out of committed docs. P12's threat model needs the same care.
9. **Testing.** vitest + convex-test may be added in P1 if the org-isolation tests need them, which they do: no other harness runs Convex functions against a database.
