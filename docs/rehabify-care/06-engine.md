# Rehabify Care: the rules engine (P6)

This guide is for the clinical lead and anyone authoring a care pathway. A pathway is a JSON document: questions, the order they come in, and the rules that choose the level of care. The engine runs it the same way every time. No AI ever decides, scores or overrides a member's outcome.

- **Code:** `lib/care/engine/`
  - `schema.ts` defines the format.
  - `engine.ts` runs it.
  - `validate.ts` holds the checks and the checksum.
- **Seed pathway:** `lib/care/pathways/mskLowBackPainV0.ts`. It is a draft: **not for real members**.
- **Admin page:** Admin › Patients & Care › **Care pathways**.

## The three outcomes

| Level | What the member gets |
|---|---|
| `URGENT_MEDICAL` | A static urgent screen ("call Rehabify on 0806 152 5811 or go to the nearest hospital"). A clinician is alerted. Nothing else follows. |
| `CLINICIAN` | A Rehabify physiotherapist: by video, in person or at home. |
| `AUTONOMOUS` | A self-guided exercise plan from a template, with Joy check-ins. |

## Safety rules a pathway can't switch off

1. **Urgent answers stop the check.** An answer option tagged `"urgent"` ends the check in `URGENT_MEDICAL` straight away.
2. **The most severe rule wins.** When several rules match, the most severe level wins (urgent, then clinician, then self-guided). Ties go to the lowest `priority` number.
3. **Uncertainty means a clinician.** Each of these sends the member to `CLINICIAN`, with a reason code:
   - no rule matching at the final decision
   - a required answer missing
   - an unknown question or an invalid answer
   - a loop that goes past its limit
   - a dead end
   - any error
4. **People get people.** A member asking for a person always gets a clinician, in the way they chose. An urgent outcome stays urgent.
5. **Age outside the range means a clinician.** Members outside the pathway's age range go to `CLINICIAN`.
6. **Safe mode.** When safe mode is on (Admin › Care switches, `care_safe_mode`), every non-urgent outcome goes to a clinician.
7. **Every outcome is traceable.** Each outcome carries its reason codes, the rule ids, the pathway checksum and a fixed member message.

There is one more: a self-guided outcome with no matching care plan template becomes `CLINICIAN`.

## Writing a pathway

### `meta`

- `id`, `slug`, `title`, `version` (like `1.0.0`)
- `minAge`, `maxAge`, `intendedUse`, `exclusions`
- `clinicalOwner`: who owns the clinical content
- `startNodeId`: the first question

### `nodes`

Each node is one question.

- `kind` is one of `single_select`, `multi_select`, `yes_no`, `scale`, `number`, `body_region`, `movement_check`, `info`, `consent`.
- `prompt` is the on-screen text.
- `script` is what Joy says in the video: 40 words or fewer, the same meaning as the prompt.
- `options` each have an `id`, a `label` and a `value`. They can also carry:
  - `tags`, such as `"urgent"` for a red flag, or `"neuro"` to count leg symptoms
  - `setsFlags`, which name flags for rules to check
- Scales need `min` and `max`.

### `transitions`

These set where each question leads: `{ "from": "duration", "rules": [{ "when": <expression>, "to": "severity" }], "default": "severity" }`.

- `to` is either a node id or `"decision:<id>"`.
- A loop is only allowed with `maxIterations` set.

### `decisionPoints`

- **A gate** (`"final": false`) can stop the check with an urgent or clinician outcome. When nothing matches, the member carries on to `continueTo`. Red-flag screening is a gate.
- **The final point** (`"final": true`) decides. `requires` lists the answers that must exist before it can.
- **Rules** take the form `{ id, priority, when, outcome: { level, mode, reasonCodes, memberMessageId } }`.

### `carePlanTemplates`

- Exercises are named by exercise library slug, with `sets`, `reps`, `holdSec` and `frequencyPerDay`.
- Each template also has `weeks`, `reviewDay` and `followUps` (the day and the check-in question).

### `followUpRules`

Each rule covers deterioration, no improvement, missed check-ins or a new red flag. They are used by Joy's check-ins (P10).

### `messages`

These are the member-facing texts each rule points to, approved by a clinician.

### Expressions

`when` conditions are small JSON trees, never code.

```json
{ "op": "and", "args": [
  { "op": "in", "left": { "answer": "pain_region" }, "values": ["back_only", "back_buttock"] },
  { "op": "gte", "left": { "answer": "severity" }, "right": { "const": 7 } },
  { "op": "eq", "left": { "count": "neuro" }, "right": { "const": 0 } },
  { "op": "not", "arg": { "op": "hasFlag", "flag": "RF_CAUDA" } }
]}
```

| Kind | Operators and values |
|---|---|
| Comparisons | `eq`, `neq`, `gt`, `gte`, `lt`, `lte` |
| Membership | `in` |
| Logic | `and`, `or`, `not` |
| Values | `{answer: nodeId}` (the chosen option's `value`), `{count: tag}`, `{const: …}`, `{age: true}` |
| Checks | `hasFlag`, `isMissing` |

- A missing answer never matches a comparison; use `isMissing` to check for one.
- For a multi-select, `eq` matches when any chosen option matches.

## Testing a pathway

### Golden cases

Golden cases live in `tests/golden/<pathway>.csv`, one row per case.

- Each row gives the answers and the expected level, mode and reason codes.
- Add a row for every situation you want guaranteed. CI fails if the engine disagrees.

### Property tests

`tests/care/engine.test.ts` also runs these checks:

- 10,000 random answer sequences never crash and always end.
- Any sequence with an urgent answer ends in `URGENT_MEDICAL`.
- The same answers always give the same outcome.
- Replaying the event log rebuilds the state exactly.

To run them: `pnpm test:convex`, or `npx vitest run tests/care` for these tests only.

## Publishing

1. **Edit the draft.** Use Admin › Care pathways, or the JSON in the repo. Every check runs on save:
   - every question is reachable from the start
   - no dead ends, and loops only with a limit
   - every red-flag option is caught by an urgent rule
   - every combination of answers reaches a rule
   - scripts are 40 words or fewer, with no `{placeholders}`
   - exercises exist in the library
2. **Clear the markers.** Replace every `TODO_CLINICIAN` marker. Publishing is refused while any remain.
3. **Sign off.** The reviewing physiotherapist records their name, licensing body (MRTB), licence number and the date.
4. **Publish.** This freezes the version with a SHA-256 checksum of its definition. Sessions pin the version they started on, and outcomes carry the checksum. Changes after that need a new version (**Make a new version**) and a new sign-off. Publishing a new version retires the old one.

From P8, every video clip for the version must also be approved in Clip Studio before it can be published.

## The seed pathway (`msk-low-back-pain-v0`)

The seed is a skeleton that proves the engine, and every clinical choice in it is a `TODO_CLINICIAN` placeholder:

- red-flag wording, and which flags are urgent rather than same-day
- the rules, including the placeholder severity threshold of 8
- the age range
- the care plan doses (copied from the draft self-guided low back programme)
- every member message

The clinical lead replaces these, adds golden cases, and then signs off.
