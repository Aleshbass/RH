# Rehabify Care: the guided check (build prompt P7)

What a member sees after verifying their phone, at `/care/session`. The server decides every step. The browser plays Joy's clip, shows the question, sends the answer and shows what comes back.

## Pieces

| Where | What |
|---|---|
| `convex/careSession.ts` | `view`, `start`, `answer`, `undo`, `requestHuman`, `urgentHelp`, `track`, `urgentFacilities`. Runs the P6 engine on the server; state is rebuilt from the append-only `careEvents` log on every call. |
| `convex/careCasesAdmin.ts` + `/dashboard/admin/care-cases` | Admin › Care cases: urgent first, open a case (number + handover, audit-logged), mark contacted, close with what happened. The full clinician console is P9. |
| `lib/care/session/view.ts` | What the browser may see (labels only: never option values, tags, flags or rules), engine events from stored rows, answer and telemetry validation. |
| `lib/care/session/flow.ts` | The screen's state machine (clip loading → playing → question; fallbacks; offline queue). Pure and tested. |
| `components/care/session/*` | `CareSessionShell`, `GuidePlayer`, `AnswerControls`, `QuestionSheet` and panels, `HumanHelpModal`, `UrgentScreen`, `OutcomeScreen`. |
| `app/api/care/[action]/route.ts` | `GET check`, `GET facilities`, `POST check-start / answer / undo / help / urgent / telemetry` (session cookie, same-origin, rate limits). |

## Rules it keeps

- **The server decides.** An answer goes to `answer` with a `clientEventId`; a repeat is ignored, and a tap for an earlier question changes nothing. "Change my last answer" appends an `answer_retracted` event; nothing is edited.
- **Fail safe.** A pathway that can't be read, an age outside its range, or an invalid answer all go to a clinician. Safe mode turned on mid-check still applies.
- **Every outcome except the self-guided plan opens a clinician case** (`RH-CASE-…`) with the structured handover and alerts admins. Demos alert nobody. Alerts carry no names, numbers or answers.
- **"Talk to a person"** (bottom bar) opens a request (how, when, which number) that always reaches a clinician and pauses the check. It works before the check starts and after an outcome. An urgent outcome stays urgent.
- **"Urgent help"** (header) shows the urgent screen at once, from static text, even offline, then opens an urgent case (retried). The screen offers Rehabify's line (never 112), the HMO's emergency number if set, "nearest hospital", Lagos 767, and the HMO's facilities in a chosen state.
- **Without video the check still works.** If there's no clip, the clip fails, it doesn't start within 8 s, or text-only is chosen, Joy's words show as a text card with the same controls. Captions are on by default. Data saver caps quality at about 480p and turns preloading off; "sound and picture" plays audio over a still.
- **Sound.** One player is reused from the Start tap, so later clips may play with sound. If the browser still blocks, a big Play button shows.
- **Offline**, an answer is kept (session storage, with its event id) and sent when the connection returns.
- **Telemetry** (`ui_*` events) carries no health data: clip started/ended/error, stalls, fallbacks, play blocked, help clicked, urgent shown, data saver, offline queue.

## Clips

Until P8 makes real clips, questions have none, so the check runs as text cards. For development only, `CARE_PLACEHOLDER_PLAYBACK_URL` (an https HLS URL on the Convex deployment) gives demo sessions a stand-in clip with a PLACEHOLDER CLIP ribbon. Never set it on production.

## Tests

- `pnpm test:convex`: `tests/convex/care-session.test.ts` (outcomes, cases, undo, talk to a person, urgent help, demos, telemetry, Admin › Care cases) and `tests/care/session-flow.test.ts`.
- End to end, on a deployment with a pathway version: `CARE_E2E=1 PLAYWRIGHT_BASE_URL=https://physioaroundme.com pnpm exec playwright test tests/care-session.spec.ts`. It covers a 360×640 phone on a throttled connection, the offline queue, a failed clip, a clip that never starts, and urgent help with no connection. In CI, run the CI workflow by hand with "care_e2e" ticked. Seed the draft pathway first with `npx convex run carePathways:seedLowBackDraftInternal` (add `--prod` for production).

## Not done yet

- Real clips and the Clip Studio (P8). Pathway publishing will then also need every clip approved.
- Axe accessibility and screenshot tests, and a check of the 200 KB care-route JS budget.
- Languages other than English (the structure is there: `session.locale`, clips per locale).
