# Rehabify Care, section 4: avatar, voice and script prompts (A1 to A6)

*Written 17 Dec 2026 to replace the missing section 4 of the build prompts.*

## Who does what, and when

- **The owner** runs A1 to A3 in HeyGen and ElevenLabs. Start them alongside P1 to P5, so the character exists before P7 and P8.
- **Claude** runs A4 after P6, once the pathway nodes exist. It runs A5 with P8 and A6 after the English pilot.

## Decisions these prompts follow

- **Joy is an AI guide and says so.** The first plan was a fictional, AI-generated face that doesn't look like a clinician.
  - **Owner override, 18 Dec 2026:** Joy's face is now Judy, a real presenter licensed through HeyGen, in nurse scrubs ("use black and African real-human presenters"). See 08-clips.md.
  - The intro's disclosure line stays: Joy is an AI guide, not a physiotherapist or a doctor, and a licensed physiotherapist is one tap away.
- **One Joy everywhere.** The avatar uses the same voice as Joy's WhatsApp voice notes: ElevenLabs "Adeola, Warm, Engaging and Soft" (`tMe86XfyOYDzkWDEk6AQ`).
  - Never use the rejected "Adeola, Warm & Soothing" voice (`t2zuPBtbBvwLINfk1lqx`).
- **Pipeline:** generic approved script → ElevenLabs audio → HeyGen lip-sync (audio in, video out) → Cloudflare Stream hosting.
  - HeyGen never voices Joy: it takes ElevenLabs audio through `audio_url` (v3 `POST /v3/videos`).
  - Reason (owner, 17 Dec): keep the Nigerian accent HeyGen's own voices may not have.
- **Scripts carry no member data.** No names, answers or conditions. Personalisation is on-screen text only.
- **Urgent outcomes have no video.** The urgent screen is static text and a call button.
- **Clinical wording needs sign-off.** Every clinical line is a draft until the clinical lead signs it off. Never invent clinical thresholds.

---

## A1. Create Joy's look (image)

**Tool:** HeyGen's AI avatar or photo generator, or any image generator whose terms allow commercial use of generated people.

**Prompt:**

```text
Portrait photo of a fictional Nigerian woman in her early thirties, warm and approachable, natural
smile with lips closed, looking straight at the camera. Smart-casual: a plain top in deep green
(#00cd0f accent), no logos, no text, no jewellery that moves. Natural short hair or neat braids
tied back so the face and mouth are fully visible. Soft, even daylight from the front; no harsh
shadows. Plain warm off-white background (#f4ede3). Head and shoulders, centred, vertical 9:16
framing with space above the head. Photorealistic, natural skin texture, no beauty filter.
She is NOT a doctor or nurse: no white coat, scrubs, stethoscope or hospital setting.
Do not base her on any real person, celebrity or public figure.
```

**Steps:**
1. Generate 4 to 6 options. Choose by looking at the mouth and teeth area first, because lip-sync magnifies any flaw there.
2. Reject any option that resembles a real person you recognise.
3. Save the chosen image and the exact prompt, the tool, the date and the seed (if shown) in one folder. P1's `avatars` row needs them:
   - `provenance: ai_generated_fictional`
   - the disclosure text from A4

---

## A2. Turn the image into a talking avatar (HeyGen)

**Steps:**
1. In HeyGen, create a **photo avatar** from the A1 image. Pick the look that keeps the head still and the shoulders square.
2. **Engine:** use the cheapest tier that passes the checks in step 4. Put it in env (`HEYGEN_ENGINE`) so it can be changed later. Never hard-code it.
3. **Test clip:** make one 15-second clip using the A3 audio of this line:

   > "Hello, I'm Joy, Rehabify's AI guide. I'm going to ask you a few short questions about your pain. You can stop or talk to a person at any time."
4. **Checks:**
   - the lips match the words, including "Rehabify" and "physiotherapist"
   - natural blinking, with no frozen stare
   - teeth and tongue look normal
   - no hand or shoulder glitches
   - the face stays in the top 60% of the frame, because the question sheet covers the bottom
   - it looks right at 360 × 640
5. Record the `providerAvatarId` and the engine.
6. **If no photo avatar passes,** use a HeyGen stock avatar with a commercial licence that meets A1's rules. Record its licence terms instead of a prompt.

---

## A3. Joy's voice (ElevenLabs)

**Voice:** Adeola `tMe86XfyOYDzkWDEk6AQ`. Output mp3 (`mp3_44100_128`); raw PCM at 44.1 kHz needs the Pro plan. Start at stability 0.5, similarity 0.75 and speed 1.0, then adjust by ear and record the final settings.

**Pronunciation test.** Read these lines once and listen for each word in bold:

```text
Welcome to Rehabify. A licensed physiotherapist can see you by video, at a clinic, or at home.
Some people feel sciatica, which is pain that travels down the leg. Your lower back is also called
the lumbar spine. Do you have any numbness? We work with clinics in Lagos, Abuja, Port Harcourt,
Ibadan, Enugu and Kano.
```

Words to check: **Rehabify** (REE-ha-bi-fy), **physiotherapist**, **sciatica**, **lumbar**, **numbness**, **Port Harcourt**, **Ibadan**, **Enugu**.

**Fixing mispronunciations:**
- Put each fix in `docs/rehabify-care/pronunciation.json`, as `{ "word": "...", "say": "...", "ipa": "..." }`.
- P8 applies it through the provider's pronunciation dictionary or phoneme tags when the provider supports them, and by respelling the word in the audio script otherwise.
- The on-screen captions always keep the real spelling.

**Budget:**
- The Creator plan gives 121,000 characters a month.
- One pathway is about 40 clips of up to 40 words, roughly 10,000 characters per language.
- Regenerating clips is cheap, so fix the script rather than accepting a bad take.

**Privacy:** only approved generic scripts are sent to ElevenLabs and HeyGen. Nothing typed by or about a member ever is.

---

## A4. Write the clip scripts (prompt for Claude)

Run this after P6, against the pathway definition. Paste the prompt with the node list.

```text
You are writing spoken scripts for Joy, Rehabify's AI guide, for the pathway definition below.
For each node that has an avatar clip, return JSON:
{ "nodeId", "script", "onScreenPrompt", "wordCount", "needsClinicalSignoff": true|false }.

Rules (the P8 script linter enforces the same ones):
- 40 words or fewer. One idea. At most one question, and it must be the last sentence.
- The on-screen prompt says the same thing as the script, so a muted viewer loses nothing.
- Plain, warm Nigerian English, at roughly an 11-year-old's reading level. Short sentences. Use
  "you", not "the patient". British spelling.
- Spell numbers out for speech ("zero to ten", not "0-10"). The on-screen prompt can use digits.
- Never say: diagnose, "you have", guarantee, cure, "I am a physiotherapist", "I'm a doctor",
  or anything that sounds like a promise of an outcome.
- Never include names, answers, conditions, org names or placeholders like {name}. Personalisation
  happens in on-screen text only.
- Never invent clinical content. If a node's clinical wording is not in the definition, write
  TODO_CLINICIAN instead of guessing, and set needsClinicalSignoff to true.
- Any line that describes symptoms, red flags, exercises, or what an outcome means clinically gets
  needsClinicalSignoff: true.
- The intro clip must include the AI disclosure line, word for word.
- Results: there is NO clip for the urgent outcome (that screen is static text). The clinician
  and autonomous result clips are generic; the specific explanation is on-screen text from the engine.
```

**AI disclosure line** (intro clip, word for word; [LEGAL REVIEW]):

> "I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over."

**Starter scripts for the generic nodes.** These are not clinical, but still go through the A5 review.

| Node | Script |
|---|---|
| intro | "Hello, I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over. This check takes about ten minutes." |
| how_it_works | "I'll ask short questions and show you what to tap. There are no wrong answers. You can stop, go back, or talk to a person at any time." |
| safety_intro | "First, a few safety questions. Please answer honestly. They help us make sure you get the right care straight away." |
| scale_intro | "Now, on a scale of zero to ten, where zero is no pain and ten is the worst pain you can imagine, how bad is your pain today?" |
| movement_intro | "Next, a simple movement. Only do what feels comfortable. If anything hurts sharply, stop and tap 'I had to stop'." |
| result_clinician | "Thank you. Based on your answers, a Rehabify physiotherapist should look at this with you. Your next steps are on the screen." |
| result_autonomous | "Thank you. Your answers show you can start a guided exercise plan today. Your plan and safety advice are on the screen." |
| followup_intro | "Hello again. This is your check-in. It takes about two minutes. How has your pain been since we last spoke?" |

The red-flag questions, thresholds, exercise lines and outcome meanings are all TODO_CLINICIAN, written by the clinical lead.

---

## A5. Review a clip before approval (Clip Studio checklist)

The reviewer ticks every line in Clip Studio (P8). For clinical clips, the clinical lead approves.

1. The words spoken match the approved script exactly, and the captions match both.
2. The lip-sync holds, especially on "Rehabify", "physiotherapist" and numbers.
3. Pronunciation follows `pronunciation.json`.
4. No clinical content goes beyond the signed-off wording.
5. The intro clip has the disclosure line, word for word.
6. The tone is calm and kind, with no salesy energy.
7. It runs under about 15 seconds.
8. The face stays in the top 60% at 9:16, with nothing important hidden under the question sheet.
9. The clip makes sense with the sound off, because the on-screen prompt carries the meaning.
10. There is no member data anywhere: not in the audio, the captions or the provider metadata.

Rejecting a clip requires a reason, such as wrong words, lip-sync, pronunciation, clinical wording or framing. Fixing it means editing the script, which creates a new hash and a new clip.

---

## A6. Other languages (after the English pilot)

| Language | Voice | Notes |
|---|---|---|
| Nigerian Pidgin | Adeola (English model) | Ask a native speaker to write it. Don't translate word for word. |
| Yoruba | Adeola on `eleven_v4` | Needs a native-speaker review of the tones. |
| Hausa | Adeola on `eleven_v4` (v3 also works) | Needs a native-speaker review. |
| Igbo | No ElevenLabs model | Show text only (captions plus on-screen prompts), or record a consented human voice actor later. |

**Workflow for each language:**
1. Claude drafts from the approved English, following A4's rules.
2. A native speaker reviews it.
3. The clinical lead signs off every line marked `needsClinicalSignoff`.
4. Each language gets its own clip hash and its own captions in that language.
5. Each language is published as part of a new pathway version.

Never mix languages within one clip.

---

## Costs to expect (check current prices before each batch)

- **Cloudflare Stream:**
  - $5 per 1,000 minutes stored (prepaid) and $1 per 1,000 minutes watched.
  - One language of one pathway is about 10 minutes of clips, so storage is negligible.
  - 1,000 members watching about 5 minutes each comes to about $5.
- **HeyGen:** the biggest cost, billed by generated minute or credits on the chosen engine tier. P8 shows an estimate before every batch and enforces `VIDEO_MONTHLY_BUDGET_USD`.
- **ElevenLabs:** inside the current Creator plan for one or two languages.
