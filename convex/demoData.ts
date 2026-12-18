/**
 * The made-up world for sales demos (convex/demo.ts seeds it). Everyone here is fictional; no
 * name, licence number or HMO belongs to a real person or company. Avoid the words "demo" and
 * "test" in names: the admin test-account sweep looks for them (adminCleanup.ts).
 */

export type AccountKey = "owner" | "clinician" | "frontdesk" | "solo" | "patient" | "hmo";

// The HMO admin has no platform role: HMO staff are users with an organisation membership (careDemo.ts)
export const ACCOUNTS: { key: AccountKey; role?: "clinic_owner" | "physiotherapist" | "clinic_staff" | "patient"; first: string; last: string; label: string; what: string }[] = [
  { key: "owner", role: "clinic_owner", first: "Funmilayo", last: "Adeyemi", label: "Clinic owner", what: "Harbour Physio & Sports Clinic: diary, patients, billing, team, reports" },
  { key: "clinician", role: "physiotherapist", first: "Tunde", last: "Bakare", label: "Clinic physiotherapist", what: "A clinician at the clinic: today's visits, notes, programmes" },
  { key: "frontdesk", role: "clinic_staff", first: "Grace", last: "Okafor", label: "Front desk", what: "Bookings, payments and arrivals at the clinic" },
  { key: "solo", role: "physiotherapist", first: "Kemi", last: "Lawal", label: "Independent physiotherapist", what: "Her own practice: patients, booking page, billing, packages, HMO" },
  { key: "hmo", first: "Ngozi", last: "Okonkwo", label: "HMO admin", what: "Crestline Health HMO's Rehabify Care portal: members, links, pathways, analytics" },
  { key: "patient", role: "patient", first: "Chidi", last: "Nwosu", label: "Patient", what: "Kemi's patient: visits, exercise programme, check-ins, shared notes, invoices" },
];

export const CLINIC = {
  name: "Harbour Physio & Sports Clinic",
  city: "Lagos",
  address: "14 Admiralty Way, Lekki Phase 1, Lagos",
  number: "RH-CL-900001",
  priceList: [
    { name: "Initial assessment", priceNaira: 25000, durationMinutes: 60 },
    { name: "Follow-up session", priceNaira: 15000, durationMinutes: 45 },
    { name: "Home visit", priceNaira: 30000, durationMinutes: 60 },
  ],
};

export const SOLO_PRICES = { initial: 20000, followUp: 12000 };

/** A second clinician at the clinic, with no login. */
export const SECOND_CLINICIAN = { first: "Ifeoma", last: "Eze" };

export const STANDARD_HOURS = {
  monday: { isOpen: true, slots: [{ start: "08:00", end: "18:00" }] },
  tuesday: { isOpen: true, slots: [{ start: "08:00", end: "18:00" }] },
  wednesday: { isOpen: true, slots: [{ start: "08:00", end: "18:00" }] },
  thursday: { isOpen: true, slots: [{ start: "08:00", end: "18:00" }] },
  friday: { isOpen: true, slots: [{ start: "08:00", end: "18:00" }] },
  saturday: { isOpen: true, slots: [{ start: "10:00", end: "14:00" }] },
  sunday: { isOpen: false, slots: [] },
};

export type Condition = {
  label: string;
  /** exercises.conditions tag to pick library exercises with 3D animations */
  tag: string;
  diagnosis: string;
  goals: string;
  subjective: string;
  objective: string;
  treatment: string;
  plan: string;
  exercises: string[];
};

export const CONDITIONS: Record<string, Condition> = {
  lbp: {
    label: "Low back pain",
    tag: "lower_back_pain",
    diagnosis: "Non-specific mechanical low back pain, no red flags",
    goals: "Sit through a full workday without pain above 3/10; return to gym in 6 weeks",
    subjective: "Pain across the lower back for 5 weeks after lifting boxes at work. Worse after sitting over an hour, eases with walking. Sleeping fine. No leg symptoms.",
    objective: "Flexion limited to mid-shin with pain at end range. Extension full. Neuro screen clear. Tender over L4/5 paraspinals.",
    treatment: "Education on pain and staying active. Soft tissue release, lumbar mobilisations grade III. Started core and hip programme.",
    plan: "Progress loading next visit; review sitting set-up at work.",
    exercises: ["Cat-camel", "Glute bridge", "Bird dog", "Knee to chest stretch"],
  },
  kneeOa: {
    label: "Knee osteoarthritis",
    tag: "knee_osteoarthritis",
    diagnosis: "Right knee osteoarthritis with quadriceps weakness",
    goals: "Climb stairs at home without holding the rail; walk 30 minutes",
    subjective: "Right knee ache for 2 years, worse on stairs and after long walks. Morning stiffness about 20 minutes.",
    objective: "Mild effusion. Flexion 110°, extension -5°. Quads 4/5. Sit-to-stand x5 in 16 s.",
    treatment: "Strengthening programme, walking plan, advice on pacing and footwear.",
    plan: "Add step-ups; repeat sit-to-stand test in 3 weeks.",
    exercises: ["Sit to stand", "Straight leg raise", "Step-ups", "Heel slides"],
  },
  acl: {
    label: "ACL reconstruction rehab",
    tag: "post_surgery",
    diagnosis: "Left ACL reconstruction (hamstring graft), 10 weeks post-op",
    goals: "Jog pain-free by 4 months; return to 5-a-side football by 9 months",
    subjective: "Knee feels stable. Mild ache after long days. No giving way.",
    objective: "Full extension, flexion 130°. Single-leg squat with mild valgus. Quads lag 30% on the left.",
    treatment: "Progressive strength work, balance and control drills, gym programme reviewed.",
    plan: "Start straight-line running drills at 12 weeks if quads lag under 25%.",
    exercises: ["Wall squat", "Single leg balance", "Step-ups", "Bridge"],
  },
  shoulder: {
    label: "Frozen shoulder",
    tag: "shoulder_pain",
    diagnosis: "Left adhesive capsulitis, freezing phase",
    goals: "Reach the top shelf and fasten her bra without help",
    subjective: "Left shoulder pain and stiffness for 3 months, waking at night. Diabetic.",
    objective: "External rotation 20°, elevation 100°, internal rotation to buttock. Painful end range.",
    treatment: "Gentle mobilisations, pain advice, home range-of-movement programme.",
    plan: "Monitor night pain; discuss injection with GP if no change in 4 weeks.",
    exercises: ["Pendulum", "Table slides", "Wand external rotation", "Wall walk"],
  },
  stroke: {
    label: "Stroke rehabilitation",
    tag: "stroke",
    diagnosis: "Left-sided weakness after right MCA stroke, 4 months ago",
    goals: "Walk to the gate with a stick; get in and out of bed alone",
    subjective: "Walking indoors with a frame. Wife helps with transfers. Keen to get outside.",
    objective: "Left leg 3/5, arm 2/5. Berg balance 34/56. Walks 10 m with frame and supervision.",
    treatment: "Sit-to-stand practice, gait training with stick, family taught safe transfers.",
    plan: "Home visit weekly; increase walking distance by 5 m a week.",
    exercises: ["Sit to stand", "Standing weight shift", "Heel raises with support", "Seated marching"],
  },
  neck: {
    label: "Neck pain",
    tag: "neck_pain",
    diagnosis: "Mechanical neck pain with postural strain",
    goals: "Work at a laptop all day without headaches",
    subjective: "Neck and upper back pain for 6 weeks, headaches by the evening. Works from home on a laptop.",
    objective: "Rotation 60° both ways, painful end range. Upper trapezius tight. Neuro clear.",
    treatment: "Desk set-up advice, thoracic mobilisation, deep neck flexor training.",
    plan: "Add strengthening; review headaches diary.",
    exercises: ["Chin tucks", "Thoracic extension", "Shoulder blade squeeze", "Upper trapezius stretch"],
  },
  ankle: {
    label: "Ankle sprain",
    tag: "ankle_sprain",
    diagnosis: "Right lateral ankle sprain, grade II, 3 weeks ago",
    goals: "Return to 5-a-side football without the ankle giving way",
    subjective: "Rolled the ankle playing football. Swelling settling. Walks without pain now.",
    objective: "Mild swelling. Dorsiflexion reduced. Single-leg balance 12 s (left 40 s).",
    treatment: "Balance and calf strengthening, hopping progressions started.",
    plan: "Sport-specific drills next visit.",
    exercises: ["Single leg balance", "Calf raises", "Ankle alphabet", "Lateral hops"],
  },
  heel: {
    label: "Plantar fasciitis",
    tag: "plantar_fasciitis",
    diagnosis: "Left plantar heel pain (plantar fasciopathy)",
    goals: "Walk around the market without heel pain",
    subjective: "Sharp heel pain with first steps in the morning for 2 months. Stands all day at work.",
    objective: "Tender at medial heel. Tight calf. Pain on single-leg heel raise after 8 reps.",
    treatment: "Loading programme, footwear advice, calf stretching.",
    plan: "Progress heel raises; review in 2 weeks.",
    exercises: ["Calf raises", "Plantar fascia stretch", "Towel scrunches", "Calf stretch"],
  },
  elbow: {
    label: "Tennis elbow",
    tag: "elbow_pain",
    diagnosis: "Right lateral elbow tendinopathy",
    goals: "Carry shopping and type without elbow pain",
    subjective: "Outer elbow pain for 8 weeks; started with a lot of DIY. Hurts gripping.",
    objective: "Pain on resisted wrist extension. Grip 60% of the other side.",
    treatment: "Isometric then slow loading programme; activity changes discussed.",
    plan: "Progress to eccentric loading.",
    exercises: ["Wrist extension isometric", "Wrist extensor stretch", "Grip squeeze", "Forearm rotation"],
  },
  sciatica: {
    label: "Sciatica",
    tag: "sciatica",
    diagnosis: "Left L5 radicular pain, improving, no neurological deficit",
    goals: "Sit through a 2-hour meeting; sleep through the night",
    subjective: "Back and left leg pain to the calf for 4 weeks. Leg pain easing. No bladder or bowel change.",
    objective: "SLR left 50° reproduces calf pain. Power and reflexes normal.",
    treatment: "Education, nerve mobility, walking plan, positions of ease.",
    plan: "Gradual return to gym; review leg symptoms.",
    exercises: ["Nerve glide", "Prone press-up", "Walking", "Glute bridge"],
  },
  hip: {
    label: "Hip replacement rehab",
    tag: "post_surgery",
    diagnosis: "Right total hip replacement, 6 weeks post-op",
    goals: "Walk without a stick; get in and out of a car easily",
    subjective: "Walking with one stick. Sleeping better. Keen to drive again.",
    objective: "Hip flexion 90°, abduction 3+/5. Trendelenburg gait.",
    treatment: "Hip strengthening, gait re-training, stairs practised.",
    plan: "Wean off the stick indoors.",
    exercises: ["Side lying hip abduction", "Bridge", "Sit to stand", "Standing hip extension"],
  },
  pfp: {
    label: "Knee pain (runner's knee)",
    tag: "knee_pain",
    diagnosis: "Patellofemoral pain, right knee",
    goals: "Run 5 km without knee pain; squat at the gym",
    subjective: "Pain at the front of the knee after running and on stairs for 6 weeks.",
    objective: "Pain on single-leg squat. Weak hip abductors. Full range.",
    treatment: "Load management, hip and quads strengthening, running plan.",
    plan: "Return-to-run programme from next week.",
    exercises: ["Wall squat", "Side lying hip abduction", "Step-ups", "Clamshell"],
  },
  cuff: {
    label: "Rotator cuff tendinopathy",
    tag: "shoulder_pain",
    diagnosis: "Right rotator cuff related shoulder pain",
    goals: "Lift his toddler overhead; play tennis again",
    subjective: "Pain at the side of the shoulder lifting overhead for 3 months.",
    objective: "Painful arc 80-120°. External rotation strength 4/5 with pain.",
    treatment: "Isometrics, progressive cuff loading, posture advice.",
    plan: "Add overhead loading when pain under 3/10.",
    exercises: ["External rotation with band", "Wall walk", "Shoulder blade squeeze", "Sleeper stretch"],
  },
};

type Physio = "tunde" | "ifeoma" | "kemi";

export type DemoPatient = {
  first: string;
  last: string;
  gender: "male" | "female";
  age: number;
  condition: keyof typeof CONDITIONS;
  physio: Physio;
  /** Completed weekly visits before today */
  past: number;
  /** Days from today to the next visit (0 = today) and its hour (Lagos) */
  next: number;
  hour: number;
  mode?: "online" | "home";
  hmo?: boolean;
  pack?: boolean;
  unpaid?: boolean;
  review?: { rating: number; text: string };
  /** The patient account people log in as */
  login?: boolean;
};

export const PATIENTS: DemoPatient[] = [
  { first: "Adaeze", last: "Okonkwo", gender: "female", age: 34, condition: "lbp", physio: "tunde", past: 3, next: 0, hour: 9, review: { rating: 5, text: "Tunde explained everything clearly and my back is so much better." } },
  { first: "Bola", last: "Ogunleye", gender: "male", age: 52, condition: "kneeOa", physio: "tunde", past: 2, next: 0, hour: 11, hmo: true },
  { first: "Emeka", last: "Obi", gender: "male", age: 27, condition: "acl", physio: "tunde", past: 4, next: 0, hour: 14, pack: true, review: { rating: 5, text: "Great rehab after my surgery. Always on time and very encouraging." } },
  { first: "Halima", last: "Musa", gender: "female", age: 45, condition: "shoulder", physio: "tunde", past: 1, next: 2, hour: 10 },
  { first: "Segun", last: "Afolabi", gender: "male", age: 61, condition: "stroke", physio: "tunde", past: 3, next: 1, hour: 15, mode: "home", review: { rating: 4, text: "Coming to the house made a big difference for my father." } },
  { first: "Ngozi", last: "Okeke", gender: "female", age: 38, condition: "neck", physio: "ifeoma", past: 2, next: 0, hour: 10 },
  { first: "Yusuf", last: "Bello", gender: "male", age: 29, condition: "ankle", physio: "ifeoma", past: 2, next: 0, hour: 13, unpaid: true },
  { first: "Aisha", last: "Lawan", gender: "female", age: 41, condition: "heel", physio: "ifeoma", past: 1, next: 3, hour: 12, hmo: true },
  { first: "Femi", last: "Johnson", gender: "male", age: 33, condition: "elbow", physio: "ifeoma", past: 2, next: 4, hour: 16 },
  { first: "Chidi", last: "Nwosu", gender: "male", age: 31, condition: "pfp", physio: "kemi", past: 3, next: 0, hour: 16, mode: "online", login: true, review: { rating: 5, text: "Video sessions fit around work and the exercise videos are really clear." } },
  { first: "Tolu", last: "Adebayo", gender: "female", age: 30, condition: "sciatica", physio: "kemi", past: 3, next: 0, hour: 9, mode: "online", pack: true, review: { rating: 5, text: "Kemi is brilliant. My leg pain has nearly gone." } },
  { first: "Ibrahim", last: "Sani", gender: "male", age: 58, condition: "hip", physio: "kemi", past: 2, next: 0, hour: 12, mode: "home", review: { rating: 4, text: "Very professional and patient with me after my operation." } },
  { first: "Zainab", last: "Usman", gender: "female", age: 25, condition: "pfp", physio: "kemi", past: 1, next: 2, hour: 17, mode: "online", unpaid: true },
  { first: "Oluwaseun", last: "Ade", gender: "male", age: 47, condition: "cuff", physio: "kemi", past: 2, next: 5, hour: 11, hmo: true },
];

export const MESSAGES = [
  { fromPatient: true, text: "Hi Kemi, the step-ups felt fine this morning. Should I add more reps?" },
  { fromPatient: false, text: "Great to hear! Go up to 3 sets of 12 this week, and tell me if the knee aches the next day." },
  { fromPatient: true, text: "Will do, thanks. See you on the video call later." },
];
