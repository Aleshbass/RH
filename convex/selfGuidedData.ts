/**
 * Self-guided programmes (owner, 8 Dec 2026: "build it since it was part of the important features
 * other health platforms had and we didn't"). A patient with mild, simple pain follows a 6-week
 * programme on their own: a safety check first, exercises from the 3D library that get harder
 * every 2 weeks, and a weekly check-in that sends them to a physio when pain goes up or doesn't
 * improve (selfGuided.ts, helpers/selfGuidedRules.ts).
 *
 * DRAFT CONTENT: a clinical lead (Mary) signs off each programme in Admin › Self-guided before any
 * patient can start it. Changing a programme's content means changing its `version`, which voids
 * the earlier sign-off so the new content is checked again.
 *
 * Exercises are named by their library slug (exerciseLibraryContent.ts), which is also the 3D clip.
 */

export type SelfGuidedKey = "low_back" | "knee" | "neck_shoulder";

export type SelfGuidedItem = {
  slug: string;
  sets: number;
  reps: number;
  holdSeconds?: number;
  frequency: string;
  /** Extra advice shown with the exercise */
  note?: string;
};

export type SelfGuidedPhase = {
  /** Weeks this phase covers, e.g. [1, 2] */
  weeks: [number, number];
  title: string;
  aim: string;
  items: SelfGuidedItem[];
  tips: string[];
};

export type SelfGuidedProgramme = {
  key: SelfGuidedKey;
  /** Bump when the content changes: a sign-off is for one version */
  version: string;
  title: string;
  /** One line for the patient's card */
  summary: string;
  /** Who it suits */
  forWho: string[];
  /** Questions on top of the general safety check; any "yes" means see a physio first */
  extraChecks: { id: string; text: string }[];
  phases: SelfGuidedPhase[];
};

export const SELF_GUIDED_WEEKS = 6;

/** The safety check everyone answers before starting. `urgent` ones mean hospital now. */
export const GENERAL_CHECKS: { id: string; text: string; urgent?: boolean }[] = [
  { id: "chest", text: "Chest pain, trouble breathing or fainting", urgent: true },
  { id: "neuro", text: "New weakness, numbness or trouble speaking", urgent: true },
  { id: "bladder", text: "Problems controlling your bladder or bowel, or numbness between your legs", urgent: true },
  { id: "severe", text: "Severe pain, or pain that is quickly getting worse" },
  { id: "systemic", text: "Weight loss you can't explain, fever or night sweats" },
  { id: "injury", text: "A recent fall, accident or major injury" },
  { id: "surgery", text: "An operation on this area in the last 3 months" },
  { id: "cancer", text: "Cancer now or in the past" },
];

/** How pain during exercise is read, shown on every programme */
export const PAIN_GUIDE = [
  { band: "0 to 3", meaning: "Fine. Carry on." },
  { band: "4 to 6", meaning: "Do fewer repetitions or a smaller movement until it settles." },
  { band: "7 or more", meaning: "Stop the exercises and tell us in your check-in. We'll help you book a physio." },
];

/** When the programme stops and a physio takes over (the same rules helpers/selfGuidedRules.ts applies) */
export const STOP_RULES = [
  "Any of the warning signs in the safety check: get help straight away.",
  "Pain of 7 out of 10 or more.",
  "Pain 2 points or more higher than when you started.",
  "Worse two weeks in a row.",
  "Pain still 3 out of 10 or more and no better after 3 weeks.",
];

/** Learning shared by all three programmes */
export const SELF_GUIDED_EDUCATION = [
  {
    title: "Hurt doesn't always mean harm",
    body: "Most aches and pains are not a sign of damage. Gentle movement helps tissues heal and keeps joints from stiffening. Some discomfort while exercising is normal.",
  },
  {
    title: "Little and often",
    body: "Short sessions spread through the day work better than one long session. Missing a day is fine: just carry on the next day.",
  },
  {
    title: "Rest less, move more",
    body: "Long bed rest slows recovery. Keep doing your normal day as much as you can, and pace the harder parts.",
  },
];

const BOTH_SIDES = "Do both sides.";

export const SELF_GUIDED_PROGRAMMES: SelfGuidedProgramme[] = [
  {
    key: "low_back",
    version: "2026-12-08",
    title: "Lower back pain",
    summary: "Six weeks to ease stiffness, build core and hip strength, and get back to normal activity.",
    forWho: [
      "Aches or stiffness in the lower back",
      "Pain that changes with movement or position",
      "Started on its own or after a strain, not a fall",
    ],
    extraChecks: [
      { id: "back_leg", text: "Pins and needles, numbness or weakness in a leg" },
      { id: "back_night", text: "Constant pain at night that doesn't ease when you change position" },
      { id: "back_steroids", text: "You take steroid tablets every day" },
    ],
    phases: [
      {
        weeks: [1, 2],
        title: "Calm and move",
        aim: "Ease stiffness and get the back moving gently.",
        items: [
          { slug: "knee-rolling", sets: 1, reps: 10, frequency: "Twice a day" },
          { slug: "pelvic-rocking", sets: 1, reps: 10, frequency: "Twice a day" },
          { slug: "cat-camel", sets: 1, reps: 10, frequency: "Twice a day" },
          { slug: "childs-pose", sets: 1, reps: 3, holdSeconds: 20, frequency: "Once a day" },
          { slug: "glute-bridge", sets: 2, reps: 8, frequency: "Once a day" },
        ],
        tips: [
          "Keep moving: a few short walks a day are better than lying down.",
          "Heat on the back for 15 minutes can ease stiffness before the exercises.",
        ],
      },
      {
        weeks: [3, 4],
        title: "Build strength",
        aim: "Strengthen the muscles that support your back.",
        items: [
          { slug: "cat-camel", sets: 1, reps: 10, frequency: "Once a day" },
          { slug: "glute-bridge", sets: 3, reps: 10, holdSeconds: 3, frequency: "Once a day" },
          { slug: "bird-dog", sets: 2, reps: 8, holdSeconds: 3, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "clamshell", sets: 2, reps: 12, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "sitting-pelvic-rocking", sets: 1, reps: 10, frequency: "3 times a day", note: "Good for breaks when you sit a lot." },
        ],
        tips: [
          "Walk a little further each week, for example 10 minutes up to 20.",
          "Get up and move every 30 to 45 minutes when you sit for long.",
        ],
      },
      {
        weeks: [5, 6],
        title: "Back to normal life",
        aim: "Strength for lifting, bending and longer days.",
        items: [
          { slug: "bird-dog", sets: 3, reps: 10, holdSeconds: 5, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "glute-bridge", sets: 3, reps: 12, holdSeconds: 5, frequency: "Once a day" },
          { slug: "side-lying-hip-lift", sets: 3, reps: 10, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "sit-to-stand", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "mini-squat", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "childs-pose", sets: 1, reps: 3, holdSeconds: 30, frequency: "Once a day" },
        ],
        tips: [
          "When you lift, bend at the hips and knees and keep the load close to you.",
          "After the six weeks, keep doing these exercises three times a week.",
        ],
      },
    ],
  },
  {
    key: "knee",
    version: "2026-12-08",
    title: "Knee pain",
    summary: "Six weeks to settle the knee, strengthen the thigh and hip, and walk and climb stairs with confidence.",
    forWho: [
      "Ache at the front or around the knee",
      "Stiffness after sitting, or pain on stairs and squatting",
      "Wear and tear (arthritis) already diagnosed by a clinician",
    ],
    extraChecks: [
      { id: "knee_hot", text: "Your knee is hot, red or very swollen" },
      { id: "knee_weight", text: "You can't put weight on the leg" },
      { id: "knee_locks", text: "Your knee locks, or gives way often" },
    ],
    phases: [
      {
        weeks: [1, 2],
        title: "Settle and switch on",
        aim: "Calm the knee and wake up the thigh muscles.",
        items: [
          { slug: "static-quads", sets: 1, reps: 10, holdSeconds: 5, frequency: "3 times a day", note: "Do the sore leg. Both is fine too." },
          { slug: "heel-slides", sets: 2, reps: 10, frequency: "3 times a day" },
          { slug: "straight-leg-raise", sets: 2, reps: 10, frequency: "Twice a day" },
          { slug: "seated-knee-extension", sets: 2, reps: 10, frequency: "Twice a day" },
          { slug: "calf-raise", sets: 2, reps: 10, frequency: "Once a day" },
        ],
        tips: [
          "Stay active: walk on flat ground in shorter bouts.",
          "Ice or heat for 15 minutes can ease pain after activity.",
        ],
      },
      {
        weeks: [3, 4],
        title: "Build strength",
        aim: "Stronger thighs and hips take load off the knee.",
        items: [
          { slug: "sit-to-stand", sets: 3, reps: 10, frequency: "Once a day", note: "Use a higher chair if it's hard." },
          { slug: "mini-squat", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "straight-leg-raise", sets: 3, reps: 12, frequency: "Once a day" },
          { slug: "glute-bridge", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "single-leg-balance", sets: 1, reps: 3, holdSeconds: 30, frequency: "Once a day", note: BOTH_SIDES },
        ],
        tips: [
          "On stairs: up with the good leg first, down with the sore leg first.",
          "Pain up to 3 out of 10 while exercising is fine if it has settled by the next morning.",
        ],
      },
      {
        weeks: [5, 6],
        title: "Load and balance",
        aim: "Strength and balance for stairs, walking and getting up from the floor.",
        items: [
          { slug: "forward-step-up", sets: 3, reps: 10, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "wall-squat", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "sit-to-stand", sets: 3, reps: 12, frequency: "Once a day" },
          { slug: "single-leg-balance", sets: 1, reps: 3, holdSeconds: 45, frequency: "Once a day", note: BOTH_SIDES },
          { slug: "calf-raise", sets: 3, reps: 15, frequency: "Once a day" },
        ],
        tips: [
          "A healthy weight takes a lot of load off your knees.",
          "After the six weeks, keep doing these exercises two or three times a week.",
        ],
      },
    ],
  },
  {
    key: "neck_shoulder",
    version: "2026-12-08",
    title: "Neck and shoulder pain",
    summary: "Six weeks to ease neck and shoulder tension, improve posture and build upper-back strength.",
    forWho: [
      "Stiff or achy neck, often from desk work or phone use",
      "Tight shoulders or upper back",
      "Headaches that come from a tight neck",
    ],
    extraChecks: [
      { id: "neck_arm", text: "Pins and needles, numbness or weakness in an arm or hand" },
      { id: "neck_dizzy", text: "Dizziness, double vision or trouble swallowing when you move your neck" },
      { id: "neck_lift", text: "You can't lift your arm at all" },
    ],
    phases: [
      {
        weeks: [1, 2],
        title: "Ease and move",
        aim: "Loosen the neck and shoulders and stop them stiffening.",
        items: [
          { slug: "chin-tuck", sets: 1, reps: 10, holdSeconds: 5, frequency: "3 times a day" },
          { slug: "neck-side-bending", sets: 1, reps: 10, holdSeconds: 5, frequency: "3 times a day" },
          { slug: "upper-trap-stretch", sets: 1, reps: 3, holdSeconds: 30, frequency: "Twice a day", note: BOTH_SIDES },
          { slug: "shoulder-blade-setting", sets: 1, reps: 10, holdSeconds: 10, frequency: "3 times a day" },
          { slug: "pendulum", sets: 1, reps: 15, frequency: "Twice a day", note: BOTH_SIDES },
        ],
        tips: [
          "Change position every 30 minutes at a desk or on your phone.",
          "Hold your phone up at eye level instead of looking down.",
        ],
      },
      {
        weeks: [3, 4],
        title: "Posture strength",
        aim: "Open up the chest and strengthen the muscles between the shoulder blades.",
        items: [
          { slug: "chin-tuck", sets: 2, reps: 10, holdSeconds: 5, frequency: "Twice a day" },
          { slug: "shoulder-blade-setting", sets: 1, reps: 10, holdSeconds: 10, frequency: "Twice a day" },
          { slug: "wall-angels", sets: 2, reps: 10, frequency: "Once a day" },
          { slug: "doorway-chest-stretch", sets: 1, reps: 5, holdSeconds: 20, frequency: "Twice a day" },
          { slug: "open-book", sets: 1, reps: 10, frequency: "Once a day", note: BOTH_SIDES },
        ],
        tips: [
          "Set your screen so the top is at eye level.",
          "Sleep on one pillow that keeps your neck level with your body.",
        ],
      },
      {
        weeks: [5, 6],
        title: "Strength for daily life",
        aim: "Upper-back and shoulder strength so the pain stays away.",
        items: [
          { slug: "band-row", sets: 3, reps: 15, frequency: "Once a day", note: "No band? Pull on a towel tied to a door handle." },
          { slug: "scaption", sets: 3, reps: 10, frequency: "Once a day", note: "Hold a water bottle in each hand if it's easy." },
          { slug: "wall-angels", sets: 3, reps: 10, frequency: "Once a day" },
          { slug: "neck-band-push-back", sets: 3, reps: 10, holdSeconds: 5, frequency: "Once a day" },
          { slug: "chin-tuck", sets: 2, reps: 10, holdSeconds: 5, frequency: "Once a day" },
        ],
        tips: [
          "Keep taking movement breaks through the working day.",
          "After the six weeks, keep doing these exercises three times a week.",
        ],
      },
    ],
  },
];

export function programmeByKey(key: string): SelfGuidedProgramme | null {
  return SELF_GUIDED_PROGRAMMES.find((p) => p.key === key) ?? null;
}

/** The phase (1, 2 or 3) whose weeks include this week. */
export function phaseForWeek(programme: SelfGuidedProgramme, week: number): number {
  const index = programme.phases.findIndex((p) => week >= p.weeks[0] && week <= p.weeks[1]);
  return index === -1 ? programme.phases.length : index + 1;
}
