# Rehabify Care: data model (P1)

The tables live in `convex/schema/care.ts`, the access rules in `convex/helpers/careOrg.ts`, and the first functions in `convex/careOrgs.ts`. Tests are in `tests/convex/` (run them with `pnpm test:convex`).

## How the tables connect

```text
orgApplications (RH-APP) ──approve──▶ organisations (RH-O) ◀── orgMemberships ──▶ users (HMO staff)
                                         │   ▲                     orgInvites (hashed token, 7 days)
                                         │   └── enabledPathwayIds ──▶ pathways ──▶ pathwayVersions (frozen once published)
                                         │                                              │      ▲
                                         ├──▶ enrolees (roster) ──patientId──▶ users     │      └── clips ──▶ avatars
                                         │        ▲                                     │
                                         └──▶ accessLinks (hashed token: member | cohort | demo)
                                                  │
                                                  ▼
                                         careSessions (pinned to one pathwayVersion; hashed session token)
                                           ├──▶ careEvents (append-only, seq + clientEventId)
                                           ├──▶ careConsents
                                           ├──▶ careCases (RH-CASE) ──assignedClinicianId──▶ users (careClinicians flag)
                                           └──▶ carePlans ──▶ exercisePrograms
                                                   └──▶ careFollowUps (hashed link token)

careAuditLogs: every action and every staff read of clinical data
careCostLedger: HeyGen / ElevenLabs / Cloudflare Stream spend
```

## Rules built into the model

- **Identity.**
  - An HMO is an `organisations` row, never a `partners` row or a practice's `clinicHmos` row.
  - HMO roles (`hmo_admin` > `hmo_staff` > `hmo_viewer`) live on `orgMemberships`, so one person can be a patient and also work for an HMO.
  - The Rehabify roles:
    - A partnerships manager is an admin whose Admin access is limited to the Partners pages (`requireRole(ctx, "partnerships_manager", "module:fn")`).
    - A care clinician is an approved physio with an active `careClinicians` row.
- **IDs.** RH-O, RH-APP and RH-CASE refs, 6 digits from 100001, come from the existing generator (`convex/helpers/rehabifyIdFormat.ts`, `idCounters`). They are labels, never credentials.
- **Tokens.**
  - Invites, member links, member sessions and follow-up links store only a SHA-256 hash.
  - A token is looked up by its hash, and junk tokens are rejected before the lookup.
  - New tokens are made in actions (`newCareToken`), never in mutations.
- **Member sessions.** Member functions take the session token only, never a session ID (`getMemberSessionFromToken`), so one member can't reach another's session. A session pins the pathway version it started on.
- **Events.** `careEvents` is append-only. `appendCareEvent` numbers events per session, and a repeated `clientEventId` (a phone retrying) returns the first event and writes nothing.
- **Audit.** `logCareAudit` scrubs metadata: secrets, tokens, phone numbers, emails, answers, notes and dates of birth are hidden.
- **Kill switches.**
  - opsSettings `care_disabled` sends members to the safe static page.
  - opsSettings `care_safe_mode` sends every non-urgent outcome to a clinician.
  - Per organisation: `careEnabled`, `careSafeMode`, and go-live approval.
  - `getCareFlags` combines them all.
- **Privacy.**
  - Name and date of birth on enrolees are optional.
  - Clips carry no member data.
  - The HMO's emergency number is shown beside Rehabify's line, never instead of it.

## Functions so far

| Function | Who | What |
|---|---|---|
| `careOrgs.myOrganisations` | signed-in person | their active organisations and role |
| `careOrgs.getOrganisation` | org member | their organisation (refuses other orgs with one generic message) |
| `careOrgs.adminCareFlags` / `adminSetCareFlag` | admin | read or flip the global kill switches (audited twice: admin trail + care audit) |
| `careOrgs.adminSetCareClinician` | admin | let an approved physio work Care cases, or stop them |

Restricted admins can't call the admin functions until a page uses them and `scripts/admin-access/gen-function-pages.mjs` is re-run (P3).
