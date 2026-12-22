/**
 * What Joy may say when a Rehabify Care member messages her on WhatsApp (build prompt P10, "Joy chat
 * safety"). No LLM decides: fixed rules, in this order.
 *
 * 1. Urgent words (bladder or bowel control, groin numbness, both legs weak, chest pain, can't
 *    breathe) get the urgent reply and an urgent case.
 * 2. Anything about symptoms, medicines or treatment gets "I'll ask a physiotherapist" and a case.
 * 3. A question that matches an approved FAQ (the plan, check-ins, stopping messages, cost, privacy)
 *    gets that answer, word for word.
 * 4. Anything else fails safe: "I'll ask a physiotherapist" and a case.
 *
 * Joy never changes a plan. The member's words go to the case for the physiotherapist.
 */
export type JoyChatTopic =
  | "urgent"
  | "clinical"
  | "talk_to_person"
  | "faq_plan"
  | "faq_checkins"
  | "faq_stop"
  | "faq_missed"
  | "faq_cost"
  | "faq_privacy"
  | "thanks"
  | "resend_link"
  | "unknown";

export type JoyChatDecision = { topic: JoyChatTopic; reply: string; openCase: "urgent" | "high" | null };

const REHABIFY_LINE = "0806 152 5811";

const URGENT: RegExp[] = [
  /\b(can'?t|cannot|unable to|no fit)\b.{0,20}\b(control|hold)\b.{0,20}\b(urine|pee|wee|bladder|bowel|stool|poo|toilet)/i,
  /\b(bladder|bowel)\b.{0,30}\b(control|problem|leak|accident)/i,
  /\bnumb\w*\b.{0,30}\b(groin|private|bottom|saddle|genital)/i,
  /\b(both|two)\b.{0,15}\blegs?\b.{0,30}\b(weak|numb|can'?t move|giving way)/i,
  /\bchest pain\b|\bcan'?t breathe\b|\btrouble breathing\b|\bshort(ness)? of breath\b|\bno fit breathe\b/i,
  /\bpassed out\b|\bfaint(ed)?\b|\bunconscious\b|\bsevere bleeding\b/i,
];

// Symptoms, medicines, treatment, injuries (English, Pidgin, and common Yorùbá, Igbo, Hausa words)
const CLINICAL =
  /\b(pain|pains|painful|hurt|hurts|hurting|ache|aching|sore|swell|swollen|swelling|numb|numbness|tingl\w*|pins and needles|weak|weakness|stiff|fever|bleed\w*|injur\w*|fell|fall|fallen|accident|worse|worsen\w*|medic\w*|drug|drugs|tablet|tablets|pill|pills|injection|dose|panadol|ibuprofen|diclofenac|paracetamol|cream|x-?ray|scan|mri|diagnos\w*|treat\w*|doctor|hospital|surgery|operation|pregnan\w*|crack\w*|dislocat\w*|e dey pain|body dey pain|dey hurt|ìrora|irora|dun mi|mgbu|na-egbu|ciwo|ciwon|zafi)\b/i;

const PERSON = /\b(talk|speak|chat)\b.{0,20}\b(person|human|someone|somebody|physio\w*|doctor|clinician|nurse)\b|\bcall me\b|\bphone me\b|\breal person\b|\bphysiotherapist\b/i;

const FAQS: { topic: JoyChatTopic; test: RegExp; reply: string }[] = [
  {
    topic: "faq_stop",
    test: /\b(stop|unsubscribe|no more|don'?t (message|text)|leave me)\b/i,
    reply: "To stop my check-in messages, reply STOP. Your exercise plan stays at your link, and you can open it any time.",
  },
  {
    topic: "faq_missed",
    test: /\b(miss(ed)?|forgot|forget|skip(ped)?)\b.{0,30}\b(days?|yesterday|today|exercises?|sessions?|check-?ins?)\b|\bdidn'?t do\b/i,
    reply: "That's fine. Just carry on today: open your plan, do what feels comfortable and tick each exercise you do.",
  },
  {
    topic: "faq_checkins",
    test: /\b(check-?ins?|when will you|next message|how often|day 2|day 7|day 14|follow-?up)\b/i,
    reply: "I check in on WhatsApp on day 2, 7 and 14 of your plan, with a link to answer 2 or 3 quick questions. It takes about a minute.",
  },
  {
    topic: "faq_plan",
    test: /\b(plan|exercises?|programme|program|link|open|video|demo|3d|tick|log|how many|reps?|sets?|how long|times a day)\b/i,
    reply: "Your plan is at the link I sent you. It shows each exercise with how many to do, a 3D demonstration where we have one, a tick for each one you do, and today's pain. If you can't find the link, reply LINK and I'll ask the team to resend it.",
  },
  {
    topic: "faq_cost",
    test: /\b(cost|pay|paid|price|charge|fee|free|money|naira|₦)\b/i,
    reply: "Rehabify Care comes with your HMO plan: you don't pay Rehabify for your exercise plan or my check-ins.",
  },
  {
    topic: "faq_privacy",
    test: /\b(privacy|private|data|who (can )?see|share|hmo see)\b/i,
    reply: "Your answers go to Rehabify's clinical team. Your HMO only sees totals, never your answers, unless you agreed to share your result with them.",
  },
  {
    topic: "thanks",
    test: /^\s*(thanks?|thank you|thank u|ok(ay)?|alright|noted|great|e se|ẹ ṣé|daalu|daalụ|na gode|nagode|👍|🙏)[\s.!]*$/i,
    reply: "You're welcome. I'm here if you need anything about your plan.",
  },
];

export const ASK_CLINICIAN_REPLY =
  "Thank you for telling me. I'm not able to answer health questions, so I've asked a Rehabify physiotherapist to look at this. They'll contact you, usually within one working day. If it gets worse or it's urgent, call Rehabify on " +
  REHABIFY_LINE +
  " or go to the nearest hospital.";
export const URGENT_REPLY =
  "This needs medical help now. Please call Rehabify on " +
  REHABIFY_LINE +
  ", or go to the nearest hospital emergency department straight away. Stop the exercises. A Rehabify clinician has been told.";
export const PERSON_REPLY = "Of course. I've asked a Rehabify physiotherapist to contact you, usually within one working day.";

export const RESEND_LINK_REPLY = "I'll send you a fresh link to your plan in a moment.";

export function decideJoyReply(text: string): JoyChatDecision {
  const t = (text ?? "").trim().slice(0, 1000);
  if (/^\s*(link|my link|send (me )?(the |my )?link|resend( link)?)\s*[.!]?\s*$/i.test(t)) return { topic: "resend_link", reply: RESEND_LINK_REPLY, openCase: null };
  if (URGENT.some((r) => r.test(t))) return { topic: "urgent", reply: URGENT_REPLY, openCase: "urgent" };
  if (CLINICAL.test(t)) return { topic: "clinical", reply: ASK_CLINICIAN_REPLY, openCase: "high" };
  if (PERSON.test(t)) return { topic: "talk_to_person", reply: PERSON_REPLY, openCase: "high" };
  for (const f of FAQS) if (f.test.test(t)) return { topic: f.topic, reply: f.reply, openCase: null };
  return { topic: "unknown", reply: ASK_CLINICIAN_REPLY, openCase: "high" };
}
