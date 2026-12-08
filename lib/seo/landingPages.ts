/**
 * City and condition pages for search (owner, 4 Dec 2026: no pages for "physiotherapy in Lagos"
 * or "physio for back pain"). /physiotherapy-in/<city> and /conditions/<slug>.
 *
 * City pages say only what the data shows (who covers home visits there; video works anywhere).
 * Condition pages carry health wording, so like other clinical content they stay out of search
 * (noindex, not in the sitemap) until a clinician has reviewed the text below and
 * CONDITION_PAGES_SIGNED_OFF is set to true.
 */
export const CONDITION_PAGES_SIGNED_OFF = false;

export type CityPage = {
  slug: string;
  name: string;
  /** Matched against travel-zone cities, lower case ("abuja" matches "Abuja (FCT)") */
  match: string;
  state: string;
};

export const CITY_PAGES: CityPage[] = [
  { slug: "lagos", name: "Lagos", match: "lagos", state: "Lagos State" },
  { slug: "abuja", name: "Abuja", match: "abuja", state: "the FCT" },
  { slug: "port-harcourt", name: "Port Harcourt", match: "port harcourt", state: "Rivers State" },
  { slug: "ibadan", name: "Ibadan", match: "ibadan", state: "Oyo State" },
  { slug: "benin-city", name: "Benin City", match: "benin", state: "Edo State" },
  { slug: "enugu", name: "Enugu", match: "enugu", state: "Enugu State" },
  { slug: "kano", name: "Kano", match: "kano", state: "Kano State" },
  { slug: "abeokuta", name: "Abeokuta", match: "abeokuta", state: "Ogun State" },
];

export type ConditionPage = {
  slug: string;
  name: string;
  /** "physiotherapy for <phrase>" in titles */
  phrase: string;
  /** Searched in physios' specialisations and bios to show relevant physios */
  search: string;
  intro: string;
  helps: string[];
  urgent: string[];
};

/** DRAFT wording for clinical review (see CONDITION_PAGES_SIGNED_OFF). Plain, general, no promises. */
export const CONDITION_PAGES: ConditionPage[] = [
  {
    slug: "back-pain",
    name: "Back pain",
    phrase: "back pain",
    search: "back",
    intro:
      "Most back pain isn't caused by serious damage, and many people improve with the right movement and advice. A physiotherapist assesses what is driving your pain and builds a plan with you to move, work and sleep more comfortably.",
    helps: [
      "An assessment of your back, how you move and what makes it better or worse",
      "Exercises to restore movement and strength, matched to you",
      "Advice on work, lifting, sleep and staying active",
      "A plan to manage flare-ups and lower the chance of it coming back",
    ],
    urgent: [
      "Loss of bladder or bowel control, or numbness around the groin or bottom",
      "Weakness in one or both legs that is getting worse",
      "Back pain with fever, unexplained weight loss, or a history of cancer",
      "Back pain after a major fall or accident",
    ],
  },
  {
    slug: "neck-pain",
    name: "Neck pain",
    phrase: "neck pain",
    search: "neck",
    intro:
      "Neck pain is common, often linked to posture, stress or long hours at a desk or phone. A physiotherapist looks at your neck, shoulders and daily routine, and gives you a plan to ease pain and move freely.",
    helps: [
      "An assessment of your neck, upper back and shoulders",
      "Exercises for movement, strength and posture",
      "Advice on desk set-up, phone use and sleep",
      "Hands-on treatment where it helps",
    ],
    urgent: [
      "Neck pain after a fall, road accident or blow to the head",
      "New weakness, numbness or clumsiness in your arms or legs",
      "Severe headache with a stiff neck and fever",
      "Dizziness, double vision, or trouble speaking or swallowing",
    ],
  },
  {
    slug: "knee-pain",
    name: "Knee pain",
    phrase: "knee pain",
    search: "knee",
    intro:
      "Knee pain can come from an injury, wear and tear, or a change in activity. A physiotherapist finds out what is irritating your knee and helps you get back to walking, stairs, work and sport.",
    helps: [
      "An assessment of your knee, hips, feet and how you walk",
      "Strengthening exercises for the muscles that support the knee",
      "A step-by-step return to the activities you need",
      "Advice on activity, weight-bearing and supports",
    ],
    urgent: [
      "You can't put weight on your leg after an injury",
      "A hot, red, swollen knee with fever",
      "Calf pain and swelling, especially after surgery or a long journey",
      "The knee locks and won't straighten",
    ],
  },
  {
    slug: "shoulder-pain",
    name: "Shoulder pain",
    phrase: "shoulder pain",
    search: "shoulder",
    intro:
      "Shoulder pain can make dressing, sleeping and reaching hard. A physiotherapist works out which part of the shoulder is involved and gives you exercises and advice to restore movement and strength.",
    helps: [
      "An assessment of your shoulder, neck and upper back",
      "Exercises to restore movement and strength",
      "Advice on sleeping positions and daily tasks",
      "A gradual return to work, lifting or sport",
    ],
    urgent: [
      "Shoulder or arm pain with chest pain, breathlessness or sweating",
      "You can't lift your arm at all after a fall or injury",
      "A visibly out-of-place shoulder",
      "A hot, swollen shoulder with fever",
    ],
  },
  {
    slug: "sports-injuries",
    name: "Sports injuries",
    phrase: "sports injuries",
    search: "sport",
    intro:
      "Sprains, strains and overuse injuries are part of being active. A physiotherapist helps you recover and return to your sport safely, with a plan that builds back strength, control and confidence.",
    helps: [
      "An assessment of the injury and what led to it",
      "A staged rehabilitation plan back to training",
      "Strength, balance and movement work for your sport",
      "Advice on load, recovery and preventing it happening again",
    ],
    urgent: [
      "A suspected broken bone or dislocated joint",
      "A head injury, or any confusion or vomiting after a knock",
      "You can't bear weight or move the joint at all",
      "Numbness, coldness or colour change below the injury",
    ],
  },
  {
    slug: "stroke-rehabilitation",
    name: "Stroke rehabilitation",
    phrase: "stroke rehabilitation",
    search: "stroke",
    intro:
      "After a stroke, physiotherapy helps with movement, balance, walking and everyday tasks. A physiotherapist works with you and your family on goals that matter to you, at home or by video.",
    helps: [
      "An assessment of movement, balance and daily activities",
      "Exercises for strength, coordination and walking",
      "Advice for family and carers on safe movement at home",
      "Regular reviews as you progress",
    ],
    urgent: [
      "New signs of a stroke: face drooping, arm or leg weakness, or slurred speech. Go to hospital immediately",
      "A fall with a head injury",
      "Sudden severe headache",
      "New chest pain or breathlessness",
    ],
  },
  {
    slug: "after-surgery",
    name: "Rehabilitation after surgery",
    phrase: "rehabilitation after surgery",
    search: "surgery",
    intro:
      "After an operation such as a joint replacement or a repaired fracture, physiotherapy helps you regain movement and strength and return to daily life. Your physiotherapist follows your surgeon's instructions.",
    helps: [
      "A plan that follows your surgeon's guidance",
      "Exercises to restore movement and strength safely",
      "Help with walking, stairs and walking aids",
      "Advice on getting back to work and daily activities",
    ],
    urgent: [
      "Calf pain and swelling, or sudden breathlessness",
      "A wound that is red, hot, leaking or smells, or a fever",
      "Pain that is suddenly much worse",
      "A fall onto the operated area",
    ],
  },
  {
    slug: "arthritis",
    name: "Arthritis and joint pain",
    phrase: "arthritis and joint pain",
    search: "arthritis",
    intro:
      "Living with arthritis often means stiff, painful joints. Physiotherapy helps you stay active, build strength around the joints and find ways to manage pain day to day.",
    helps: [
      "An assessment of your joints and daily activities",
      "Exercises for strength, movement and fitness",
      "Advice on pacing, activity and flare-ups",
      "Help with walking aids and home adjustments where needed",
    ],
    urgent: [
      "A single hot, red, very swollen joint, especially with fever",
      "Sudden severe pain after a fall",
      "New numbness or weakness",
      "Joint pain with unexplained weight loss or night sweats",
    ],
  },
  {
    slug: "sciatica",
    name: "Sciatica",
    phrase: "sciatica",
    search: "sciatica",
    intro:
      "Sciatica is pain that travels from the lower back into the leg, sometimes with tingling or numbness. Many people improve over time with the right advice and exercise, and a physiotherapist guides you through it.",
    helps: [
      "An assessment of your back, nerves and leg",
      "Exercises and positions that ease leg pain",
      "Advice on staying active, sitting and sleeping",
      "A plan to build back strength and confidence",
    ],
    urgent: [
      "Loss of bladder or bowel control, or numbness around the groin or bottom",
      "Weakness in your leg or foot that is getting worse",
      "Sciatica in both legs",
      "Pain with fever or unexplained weight loss",
    ],
  },
  {
    slug: "ankle-sprain",
    name: "Ankle sprains",
    phrase: "ankle sprains",
    search: "ankle",
    intro:
      "A sprained ankle is one of the most common injuries. Physiotherapy helps it heal well and lowers the chance of spraining it again, with exercises for strength and balance.",
    helps: [
      "An assessment of the ankle and how you walk",
      "Exercises for movement, strength and balance",
      "A gradual return to walking, work and sport",
      "Advice on supports and footwear",
    ],
    urgent: [
      "You can't take four steps on it",
      "Tenderness over the ankle or foot bones",
      "A misshapen ankle or foot",
      "Numbness, or a cold or pale foot",
    ],
  },
];

export const cityPage = (slug: string) => CITY_PAGES.find((c) => c.slug === slug) ?? null;
export const conditionPage = (slug: string) => CONDITION_PAGES.find((c) => c.slug === slug) ?? null;
