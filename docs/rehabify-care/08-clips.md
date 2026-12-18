# Rehabify Care: Joy's clips and Clip Studio (build prompt P8)

Every pathway question with a script gets a short video of Joy saying it. Clips are generic: the same for every member, made once, approved by a person, and never carrying member data.

## Joy

- **Face:** HeyGen studio avatar **Judy, "Nurse Front"** (`Judy_Nurse_Front_public`), in nurse scrubs, on the Avatar III engine.
  - Judy is a real presenter who licensed her likeness to HeyGen for API use, so Joy's provenance is `real_person_with_consent`.
  - The owner chose her on 18 Dec 2026, after the first look (Khady, an AI photo avatar) "didn't look Nigerian" and didn't suit a medical setting.
  - Joy still says in the intro that she's an AI guide, not a physiotherapist or a doctor (`AI_DISCLOSURE_LINE`).
  - Clip Studio's "Record Joy's avatar" (or "Switch Joy to …") stores this, and nothing can be made without it. The look lives in `JOY_LOOK` in `lib/care/clips/vendors.ts`.
- **Voice:** ElevenLabs **Adeola "Warm, Engaging and Soft"** (`tMe86XfyOYDzkWDEk6AQ`, Nigerian). This is the same voice as Joy's WhatsApp voice notes.
  - HeyGen never voices Joy. It lip-syncs our audio.
  - Model `eleven_multilingual_v2`, stability 0.5, similarity 0.75, speed 1.0.
- **Frame:** 9:16 at 1080p with `fit: "cover"`: Judy from the waist up, her face in the top quarter. Without `cover`, HeyGen letterboxes a landscape look with white bars.

## How a clip is made

| Step | Where | What happens |
|---|---|---|
| Ask | Clip Studio, `careClips.adminGenerate` | Lint check, then a hash. The same hash means the existing clip is reused for free. Budget and estimate checks run, a ledger estimate is written, and the job is queued. |
| Voice | `careClipsNode.processClip` | ElevenLabs speaks the script, with respellings from `lib/care/clips/pronunciation.ts`. Character timings become timed captions. Speech-to-text checks the audio said the script word for word (95% of words or more). A failed check gets a second take, and if that fails too it stops before paying HeyGen. |
| Render | HeyGen v3 `POST /v3/videos` | Our audio and Judy's look, rendered at 9:16 with cover and 1080p. The request has an idempotency key. |
| Host | **Cloudinary** (default, free plan) or Cloudflare Stream | Once HeyGen finishes, the cost is recorded. Then the host fetches the MP4; only `*.heygen.ai` and `*.heygen.com` over https are allowed. **Cloudinary** (owner, 18 Dec 2026, to avoid paying for Stream for now) does a signed upload from the URL and builds adaptive HLS (`sp_auto`: 1080p, 720p, 540p, 360p and 270p), ready in about a minute. **Stream** copies the video in and also gets a WebVTT caption track. `VIDEO_HOST` picks the host for new clips; each clip finishes on the host it started on. |
| Review | Clip Studio | The clip is watched at phone size with its captions. Approving needs a named reviewer and every A5 check ticked. Rejecting needs a reason. |
| Publish | Care pathways | A version can't publish until every scripted question has an approved clip for its current script. |

**Speeding up checks:**
- A poller (`care-clips-poll`) checks every 2 minutes.
- Webhooks make it quicker:
  - `POST /care/heygen-webhook`: header `signature`, an HMAC of the raw body.
  - `POST /care/stream-webhook`: header `Webhook-Signature`, `time=…,sig1=…`, refused after 5 minutes.
- Unsigned calls are refused.

**When something fails:**
- Passing problems (timeouts, 5xx, 429) are retried after 2, 4, 8 and 16 minutes, then the clip fails with a plain reason.
- If HeyGen rendered but the host failed (for example, no Stream storage), **Try again** resumes hosting without paying HeyGen again.
- **New take** makes a fresh render of a rejected clip.

## What members see

- Members get approved clips only. Demos also show finished clips that are still waiting for review.
- The player (`GuidePlayer`) shows **timed captions**: the phrase Joy is saying now, updated every frame. Captions are on by default.
- With no clip, or a failed clip, the text card still works (P7).

## Settings (Convex env)

| Name | Default | What |
|---|---|---|
| `VIDEO_PROVIDER` | `mock` | `heygen` makes real clips. `mock` makes stand-in clips (development) with no outside calls. They can't be approved. |
| `HEYGEN_API_KEY`, `ELEVENLABS_API_KEY` | none | Vendor keys. |
| `VIDEO_HOST` | `cloudinary` | `cloudinary` (free plan) or `stream`, which needs Stream storage bought. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | none | Cloudinary hosting (cloud `dubeogufg`). |
| `CLOUDFLARE_STREAM_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_CUSTOMER_DOMAIN` | none | Stream hosting. |
| `HEYGEN_ENGINE` | `avatar_iii` (Judy's) | Any engine the look supports: `avatar_iv`, `avatar_v`, `heygen-avatar-6`, `heygen-avatar-6-turbo` or `avatar_iii`. |
| `HEYGEN_USD_PER_SECOND` | by engine: `0.0165` for Avatar III, `0.038` otherwise | Measured 18 Dec 2026: a 15.35-second Avatar IV clip cost $0.58; the ten low back clips with Judy on Avatar III cost about $1.70 in all. |
| `VIDEO_MONTHLY_BUDGET_USD` | `20` | Generation stops at this monthly cap. Batches over $5 need the estimate confirmed. |
| `HEYGEN_WEBHOOK_SECRET`, `CLOUDFLARE_STREAM_WEBHOOK_SECRET` | none | Webhook signing secrets. Without them, webhooks are refused and the poller does the work. |
| `CLOUDFLARE_STREAM_ALLOWED_ORIGINS` | none | Optional. Restricts where clips can play. |

## Costs

| Item | Cost |
|---|---|
| HeyGen | About **$0.038 a second**, so about $2.28 a minute. The seed low-back pathway (10 clips) is about **$3.90**. |
| ElevenLabs | Inside the Creator plan (about 1,500 characters per pathway). Speech-to-text costs a few cents. |
| Cloudinary (in use) | Free plan: 25 credits a month across storage, bandwidth and transformations. One pathway is about 10 short clips; members watching at 720p use about 3 MB per clip. Mux free was considered: it stores only 10 videos, so it was ruled out. |
| Cloudflare Stream (later) | $5 per 1,000 minutes stored (prepaid) and $1 per 1,000 minutes watched. **The $0 plan has no storage.** |

## Tests

- `tests/care/clips.test.ts` covers the pure parts:
  - linter rules
  - captions and WebVTT
  - the speech check
  - the pronunciation list
  - both webhook signatures
  - the HeyGen-only source allowlist
  - the hash
  - the estimate
  - recorded vendor replies
- `tests/convex/care-clips.test.ts` covers the pipeline against a fake ElevenLabs, HeyGen and Stream:
  - the full path to approval
  - reuse at no cost
  - superseding a changed script
  - wrong words stopping before HeyGen
  - retries and the 5-try limit
  - the source allowlist
  - resuming free after the host was full
  - a render failure followed by a new take
  - the confirm and budget checks
  - avatar provenance
  - stand-in clips
  - both webhooks

## Not done yet

- Only one video provider (HeyGen). A second one, such as D-ID, would slot in beside the HeyGen calls in `lib/care/clips/vendors.ts` if it's ever needed.
- No outcome clips ("Thank you, a physiotherapist will…"). The outcome screens use the engine's text.
- Other languages (A6).
