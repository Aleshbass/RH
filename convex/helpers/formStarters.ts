/**
 * Ready-made patient forms a clinic can start from (clinicForms.addStarterForms). Plain English,
 * short questions. The consent wording is a starting point: each clinic reviews and edits it
 * (the form editor says so); it isn't legal advice.
 */

type Field = {
  id: string;
  type: "short_text" | "long_text" | "yes_no" | "choice" | "multi_choice" | "date" | "number" | "scale" | "body_map";
  label: string;
  help?: string;
  required: boolean;
  options?: string[];
  purpose?: "referral_source" | "red_flags" | "recommend";
};

export type StarterForm = {
  key: string;
  title: string;
  kind: "intake" | "consent" | "other";
  intro?: string;
  fields: Field[];
  consentText?: string;
  requireSignature: boolean;
  autoSend: boolean;
};

/** "None of these" in a red-flag question means no red flags. */
export const NONE_OF_THESE = "None of these";

/** `solo`: an independent physio's own practice, named after them (helpers/practiceScope.ts). */
export const FORM_STARTERS = (clinicName: string, solo = false): StarterForm[] => [
  {
    key: "intake",
    title: "New patient form",
    kind: "intake",
    intro: `Please fill this in before your first visit to ${clinicName}. It takes about 5 minutes and helps your physiotherapist prepare.`,
    requireSignature: false,
    autoSend: true,
    fields: [
      { id: "complaint", type: "long_text", label: "What brings you to physiotherapy?", required: true },
      { id: "where", type: "body_map", label: "Where is your pain or problem?", help: "Tap every area that hurts.", required: false },
      { id: "pain", type: "scale", label: "How bad is it today?", help: "0 is no pain, 10 is the worst you can imagine.", required: true },
      {
        id: "how_long",
        type: "choice",
        label: "How long have you had it?",
        required: true,
        options: ["Less than 2 weeks", "2 to 6 weeks", "6 weeks to 3 months", "More than 3 months"],
      },
      { id: "injury", type: "yes_no", label: "Did it start after an injury, fall or accident?", required: true },
      {
        id: "conditions",
        type: "multi_choice",
        label: "Do you have any of these?",
        required: true,
        options: ["Diabetes", "High blood pressure", "Heart problem", "Asthma", "Arthritis", "Osteoporosis", "Cancer, now or before", "Pregnant", NONE_OF_THESE],
      },
      {
        id: "red_flags",
        type: "multi_choice",
        label: "In the last few weeks, have you had any of these?",
        required: true,
        purpose: "red_flags",
        options: [
          "Weight loss you can't explain",
          "Fever or night sweats",
          "Trouble passing urine or controlling your bladder or bowels",
          "Numbness around your private parts or buttocks",
          "Weakness in your arms or legs that is getting worse",
          "Pain that is worse at night and doesn't ease when you rest",
          NONE_OF_THESE,
        ],
      },
      { id: "medicines", type: "long_text", label: "Medicines you take now", required: false },
      { id: "allergies", type: "short_text", label: "Allergies", required: false },
      { id: "surgery", type: "long_text", label: "Operations you've had before", required: false },
      { id: "goal", type: "long_text", label: "What would you like to be able to do again?", required: false },
      { id: "emergency_name", type: "short_text", label: "Emergency contact: name", required: true },
      { id: "emergency_phone", type: "short_text", label: "Emergency contact: phone", required: true },
      {
        id: "heard",
        type: "choice",
        label: "How did you hear about us?",
        required: false,
        purpose: "referral_source",
        options: ["Doctor or hospital", "Friend or family", "Google", "Instagram or other social media", "My HMO", "Walked past", "Other"],
      },
    ],
  },
  {
    key: "treatment_consent",
    title: "Consent to assessment and treatment",
    kind: "consent",
    requireSignature: true,
    autoSend: true,
    consentText: [
      solo ? `I agree to be assessed and treated by ${clinicName}, physiotherapist.` : `I agree to be assessed and treated by the physiotherapists of ${clinicName}.`,
      "The physiotherapist will explain what they find and the treatment they suggest, including its benefits, its risks and other options. Assessment can include touching the area being examined and watching how I move, so I may be asked to wear shorts or loose clothing.",
      "Treatment can include exercise, hands-on treatment, taping, electrotherapy and advice. Some soreness for a day or two is normal. Serious side effects are rare, and the physiotherapist will tell me about any that apply to the treatment they suggest.",
      "I can ask questions at any time, ask for a chaperone, and say no to or stop any part of my assessment or treatment.",
      solo
        ? "I have told my physiotherapist about my health, medicines and any changes, and I will tell them if anything changes."
        : "I have told the clinic about my health, medicines and any changes, and I will tell them if anything changes.",
    ].join("\n\n"),
    fields: [{ id: "chaperone", type: "yes_no", label: "Would you like a chaperone during your sessions?", required: false }],
  },
  {
    key: "data_consent",
    title: "How we keep your health information",
    kind: "consent",
    requireSignature: true,
    autoSend: true,
    consentText: [
      `${clinicName} keeps a record of your care: your details, assessment, treatment notes, exercise programmes and payments. We use it to treat you, run ${solo ? "the practice" : "the clinic"} and meet our legal duties, as the Nigeria Data Protection Act 2023 allows.`,
      "Your record is kept on Rehabify Health, the secure system we use. Rehabify keeps it for us and does not use it for anything else.",
      "We share your information only with the people treating you, and with others (such as your doctor or your HMO) only when it is needed for your care or payment, or the law requires it.",
      "We may contact you by phone, SMS, email or WhatsApp about your visits and care.",
      `You can ask to see your record, have mistakes corrected, or have it deleted when we no longer need to keep it. ${solo ? "Just ask your physiotherapist." : "Ask at the front desk."}`,
    ].join("\n\n"),
    fields: [],
  },
  {
    key: "feedback",
    title: "How was your care?",
    kind: "other",
    intro: `Two minutes to tell ${clinicName} how we did. It helps us get better.`,
    requireSignature: false,
    autoSend: false,
    fields: [
      {
        id: "recommend",
        type: "scale",
        label: "How likely are you to recommend us to a friend or family member?",
        help: "0 is not at all, 10 is extremely likely.",
        required: true,
        purpose: "recommend",
      },
      { id: "better", type: "long_text", label: "What could we do better?", required: false },
      { id: "praise", type: "long_text", label: "Anything you'd like to tell your physiotherapist?", required: false },
    ],
  },
  {
    key: "photo_consent",
    title: "Photos and videos of your progress",
    kind: "consent",
    requireSignature: true,
    autoSend: false,
    consentText: [
      `${clinicName} may take photos or videos of how you move, to plan your treatment and track your progress.`,
      "They are kept in your record and only seen by the people treating you. We never use them for anything else, such as advertising, without asking you again.",
      "You can say no, or change your mind later, and it won't affect your care.",
    ].join("\n\n"),
    fields: [
      {
        id: "photo_choice",
        type: "choice",
        label: "Your choice",
        required: true,
        options: ["Yes, photos and videos for my care", "Photos only", "No photos or videos"],
      },
    ],
  },
];
