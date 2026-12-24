/**
 * Media for /organisations/hmos. Everything is hosted on Cloudinary under marketing/hmo-page and
 * played as uploaded (web-ready H.264), so the page spends no transformation credits.
 *
 * - Step clips: phone recordings of the real member journey on our demo HMO ("Crestline Health",
 *   made-up data), cut from the 22 Dec 2026 HMO film recordings. Silent loops, 8–21 s each.
 * - Joy clips: Joy's real introduction in each language (720p, with sound), copied from the
 *   approved Rehabify Care clips. Captions are the clips' own timed cues.
 * - Portal: the HMO portal (members and links, analytics) on the demo HMO, sample data only.
 */

const CLD = "https://res.cloudinary.com/dubeogufg";

export type Cue = { s: number; e: number; t: string };

export type JoyClip = {
  locale: string;
  label: string;
  /** Joy's first words in that language, shown under the card */
  hello: string;
  /** "live" is offered to members today; "review" is a draft waiting on native-speaker review */
  status: "live" | "review";
  video: string;
  poster: string;
  cues: Cue[];
};

export const JOY_CLIPS: JoyClip[] = [
  {
    locale: "en",
    label: "English",
    hello: "Hello, I'm Joy",
    status: "live",
    video: "https://res.cloudinary.com/dubeogufg/video/upload/v1798072310/marketing/hmo-page/joy-en.mp4",
    poster: "https://res.cloudinary.com/dubeogufg/image/upload/v1798072305/marketing/hmo-page/joy-en.jpg",
    cues: [
      { s: 0, e: 4.05, t: "Hello, I'm Joy, Rehabify's AI guide." },
      { s: 4.66, e: 7.43, t: "I'm not a physiotherapist or a doctor." },
      { s: 7.43, e: 8.93, t: "If you need a person," },
      { s: 8.93, e: 12.79, t: "a licensed Rehabify physiotherapist will take over." },
      { s: 13.4, e: 15.88, t: "This check takes about ten minutes." },
    ],
  },
  {
    locale: "pcm",
    label: "Pidgin",
    hello: "Hello, na me be Joy",
    status: "review",
    video: "https://res.cloudinary.com/dubeogufg/video/upload/v1798072350/marketing/hmo-page/joy-pcm.mp4",
    poster: "https://res.cloudinary.com/dubeogufg/image/upload/v1798072339/marketing/hmo-page/joy-pcm.jpg",
    cues: [
      { s: 0, e: 2.27, t: "Hello, na me be Joy," },
      { s: 2.27, e: 3.62, t: "Rehabify AI guide." },
      { s: 3.62, e: 6.34, t: "I no be physiotherapist or doctor." },
      { s: 6.34, e: 8.15, t: "If you need person," },
      { s: 8.15, e: 10.87, t: "licensed Rehabify physiotherapist go take over." },
      { s: 10.87, e: 14.04, t: "This check go take about ten minutes." },
    ],
  },
  {
    locale: "yo",
    label: "Yoruba",
    hello: "Ẹ n lẹ́ o",
    status: "review",
    video: "https://res.cloudinary.com/dubeogufg/video/upload/v1798072362/marketing/hmo-page/joy-yo.mp4",
    poster: "https://res.cloudinary.com/dubeogufg/image/upload/v1798072351/marketing/hmo-page/joy-yo.jpg",
    cues: [
      { s: 0, e: 1.8, t: "Ẹ n lẹ́ o," },
      { s: 1.8, e: 4.94, t: "èmi ni Joy, olùtọ́sọ́nà AI ti Rehabify." },
      { s: 4.94, e: 8.08, t: "Èmi kì í ṣe physiotherapist tàbí dókítà." },
      { s: 8.08, e: 10.32, t: "Tí ẹ bá nílò ènìyàn," },
      { s: 10.32, e: 14.36, t: "physiotherapist Rehabify tó ní ìwé àṣẹ yóò gbà á." },
      { s: 14.36, e: 17.5, t: "Àyẹ̀wò yìí máa gbà tó ìṣẹ́jú mẹ́wàá." },
    ],
  },
  {
    locale: "ig",
    label: "Igbo",
    hello: "Ndeewo, abụ m Joy",
    status: "review",
    video: "https://res.cloudinary.com/dubeogufg/video/upload/v1798072337/marketing/hmo-page/joy-ig.mp4",
    poster: "https://res.cloudinary.com/dubeogufg/image/upload/v1798072323/marketing/hmo-page/joy-ig.jpg",
    cues: [
      { s: 0, e: 2.11, t: "Ndeewo, abụ m Joy," },
      { s: 2.11, e: 4.75, t: "onye nduzi AI nke Rehabify." },
      { s: 4.75, e: 8.45, t: "Abụghị m physiotherapist ma ọ bụ dọkịta." },
      { s: 8.45, e: 11.09, t: "Ọ bụrụ na ịchọrọ mmadụ," },
      { s: 11.09, e: 14.26, t: "physiotherapist Rehabify nwere ikike ga-eweghara ya." },
      { s: 14.26, e: 17.96, t: "Nlele a ga-ewe ihe dịka nkeji iri." },
    ],
  },
  {
    locale: "ha",
    label: "Hausa",
    hello: "Sannu, ni ce Joy",
    status: "review",
    video: "https://res.cloudinary.com/dubeogufg/video/upload/v1798072320/marketing/hmo-page/joy-ha.mp4",
    poster: "https://res.cloudinary.com/dubeogufg/image/upload/v1798072312/marketing/hmo-page/joy-ha.jpg",
    cues: [
      { s: 0, e: 1.91, t: "Sannu, ni ce Joy," },
      { s: 1.91, e: 3.82, t: "jagorar AI ta Rehabify." },
      { s: 3.82, e: 6.2, t: "Ni ba physiotherapist ba ce," },
      { s: 6.2, e: 8.59, t: "kuma ba likita ba ce." },
      { s: 8.59, e: 10.49, t: "Idan kuna bukatar mutum," },
      { s: 10.49, e: 13.83, t: "physiotherapist na Rehabify mai lasisi zai karɓa." },
      { s: 13.83, e: 17.17, t: "Wannan binciken zai ɗauki kusan minti goma." },
    ],
  },
];

export const JOY_ENGLISH = JOY_CLIPS[0];

export type StepClipKey = "verify" | "safety" | "joy" | "decision" | "followup";

export const STEP_CLIPS: Record<StepClipKey, { video: string; poster: string }> = {
  verify: {
    video: `${CLD}/video/upload/v1798072167/marketing/hmo-page/step-verify.mp4`,
    poster: `${CLD}/image/upload/v1798072161/marketing/hmo-page/step-verify.jpg`,
  },
  safety: {
    video: `${CLD}/video/upload/v1798072159/marketing/hmo-page/step-safety.mp4`,
    poster: `${CLD}/image/upload/v1798072156/marketing/hmo-page/step-safety.jpg`,
  },
  joy: {
    video: `${CLD}/video/upload/v1798072154/marketing/hmo-page/step-joy.mp4`,
    poster: `${CLD}/image/upload/v1798072152/marketing/hmo-page/step-joy.jpg`,
  },
  decision: {
    video: `${CLD}/video/upload/v1798072146/marketing/hmo-page/step-decision.mp4`,
    poster: `${CLD}/image/upload/v1798072144/marketing/hmo-page/step-decision.jpg`,
  },
  followup: {
    video: `${CLD}/video/upload/v1798072150/marketing/hmo-page/step-followup.mp4`,
    poster: `${CLD}/image/upload/v1798072147/marketing/hmo-page/step-followup.jpg`,
  },
};

export const PORTAL_CLIP = {
  video: `${CLD}/video/upload/v1798073037/marketing/hmo-page/hmo-portal.mp4`,
  poster: `${CLD}/image/upload/v1798073032/marketing/hmo-page/hmo-portal.jpg`,
};


/** Hero: a Rehabify physiotherapist assessing a member's knee (frame from the patient film), 1920 x 1080 */
export const HERO_IMAGE = `${CLD}/image/upload/v1798077336/marketing/hmo-page/hero-clinic.jpg`;
/** "A person is one tap away": a care coordinator on the phone (frame from the clinics film), 1160 x 1080 */
export const CARE_TEAM_IMAGE = `${CLD}/image/upload/v1798077333/marketing/hmo-page/care-team.jpg`;

const card = (name: string, v: string) => `${CLD}/image/upload/${v}/marketing/hmo-page/card-${name}.jpg`;

/** One card in the "See it on their phone" strip: a real screen from the journey, or Joy speaking a language */
export type StoryCard =
  | { kind: "screen"; key: string; label: string; poster: string; video: string; start: number }
  | { kind: "joy"; key: string; label: string; clip: JoyClip };

const joy = (locale: string) => JOY_CLIPS.find((c) => c.locale === locale)!;

export const STORY_CARDS: StoryCard[] = [
  { kind: "joy", key: "joy-en", label: "Joy, in English", clip: joy("en") },
  { kind: "screen", key: "verify", label: "Verify on WhatsApp", poster: card("verify", "v1798077331"), video: STEP_CLIPS.verify.video, start: 4.5 },
  { kind: "screen", key: "redflags", label: "Red flags first", poster: card("redflags", "v1798077328"), video: STEP_CLIPS.safety.video, start: 2.5 },
  { kind: "joy", key: "joy-pcm", label: "Joy, in Pidgin", clip: joy("pcm") },
  { kind: "screen", key: "urgent", label: "Urgent help, straight away", poster: card("urgent", "v1798077330"), video: STEP_CLIPS.safety.video, start: 6.2 },
  { kind: "screen", key: "plan", label: "A plan the same day", poster: card("plan", "v1798077327"), video: STEP_CLIPS.decision.video, start: 0 },
  { kind: "joy", key: "joy-yo", label: "Joy, in Yoruba", clip: joy("yo") },
  { kind: "screen", key: "exercise3d", label: "Exercises in 3D", poster: card("exercise3d", "v1798077324"), video: STEP_CLIPS.followup.video, start: 8 },
  { kind: "screen", key: "physio", label: "Or a physiotherapist", poster: card("physio", "v1798077325"), video: STEP_CLIPS.decision.video, start: 4.9 },
  { kind: "joy", key: "joy-ig", label: "Joy, in Igbo", clip: joy("ig") },
  { kind: "screen", key: "checkin", label: "Joy checks in", poster: card("checkin", "v1798077322"), video: STEP_CLIPS.followup.video, start: 10.5 },
  { kind: "joy", key: "joy-ha", label: "Joy, in Hausa", clip: joy("ha") },
];
