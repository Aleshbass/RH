/**
 * Starter DRAFTS for Joy Wellbeing (Admin › Joy Wellbeing › Content, "Add starter drafts").
 * Nothing here reaches anyone until a clinician edits and signs it off. General everyday
 * information only: no diagnosis, no exercise prescription. Emergency wording follows the platform
 * rule ("call Rehabify on 0806 152 5811"), not 112.
 */

export type SeedContent = {
  seedKey: string;
  title: string;
  topic: string;
  body: string;
  tags?: string[];
  buttons?: { action: string; title: string; reply?: string }[];
};

const NOT_WELL =
  "Sorry you're not feeling great. If you have pain or an injury, tell me a little about it and I can help you see a physio. If you feel very unwell, call Rehabify on 0806 152 5811 or go to the nearest hospital.";

export const STARTER_CONTENT: SeedContent[] = [
  {
    seedKey: "checkin-v1", title: "Wellbeing check-in", topic: "checkin",
    body: "Quick check-in from Joy 💚 How are you feeling today, {name}?",
    buttons: [
      { action: "good", title: "Good", reply: "Great to hear! Keep moving 💚" },
      { action: "ok", title: "OK", reply: "Thanks for telling me. A short walk or a glass of water can help. I'm here if you need anything." },
      { action: "notgreat", title: "Not great", reply: NOT_WELL },
    ],
  },
  { seedKey: "sitting-breaks-v1", title: "Sitting breaks", topic: "sitting", tags: ["sitting"],
    body: "Sitting a lot today? Every 30 to 45 minutes, stand up, walk a few steps and roll your shoulders. Short breaks help your back and neck feel less stiff." },
  { seedKey: "screen-setup-v1", title: "Screen set-up", topic: "posture", tags: ["sitting", "posture"],
    body: "Screen tip: keep your screen at eye level and your feet flat on the floor. If your neck feels tight, gently turn your head left and right a few times." },
  { seedKey: "standing-work-v1", title: "Standing at work", topic: "movement", tags: ["standing"],
    body: "On your feet all day? Shift your weight from one leg to the other, and sit for a minute when you can. Comfortable, supportive shoes make a big difference." },
  { seedKey: "lifting-v1", title: "Lifting at work", topic: "movement", tags: ["manual"],
    body: "Lifting at work? Keep the load close to your body, bend at your knees and hips, and turn with your feet instead of twisting your back. Ask for help with heavy loads." },
  { seedKey: "walk-after-meal-v1", title: "Walk after a meal", topic: "movement",
    body: "A 10-minute walk after a meal is a simple way to move more. Can you fit one in today, {name}?" },
  { seedKey: "start-small-v1", title: "Start small", topic: "movement", tags: ["low"],
    body: "Starting small counts. Try taking the stairs once today, or a short walk around your home or street." },
  { seedKey: "warm-up-v1", title: "Warm up and cool down", topic: "movement", tags: ["active", "very_active"],
    body: "Staying active is great 💪 Warm up for about 5 minutes before exercise and cool down afterwards." },
  { seedKey: "water-through-day-v1", title: "Water through the day", topic: "hydration",
    body: "Drink water through the day, not only when you feel thirsty. Keep a bottle with you. Pale yellow urine is a good sign you're drinking enough." },
  { seedKey: "water-fruit-v1", title: "Water-rich food", topic: "hydration",
    body: "Hot weather makes you lose more water. Sip water regularly, and add water-rich fruit like watermelon or oranges to your day." },
  { seedKey: "sleep-routine-v1", title: "Sleep routine", topic: "sleep",
    body: "Better sleep tip: go to bed and wake up at about the same time each day, even at weekends." },
  { seedKey: "sleep-screens-v1", title: "Screens before bed", topic: "sleep",
    body: "Screens before bed can keep you awake. Try putting your phone away 30 minutes before you sleep." },
  { seedKey: "breathing-v1", title: "Slow breathing", topic: "stress",
    body: "Feeling tense? Breathe in slowly through your nose for 4 counts, then out through your mouth for 6. Repeat 5 times." },
  { seedKey: "heat-alert-v1", title: "Heat alert", topic: "heat", tags: ["alert"],
    body: "Heat alert for {city} today 🌡️ It may feel like {feels_like}°C. Drink water often, stay in the shade between 12 and 4pm, and wear light, loose clothes. Feeling dizzy, confused or very weak? Move somewhere cool, drink water, and call Rehabify on 0806 152 5811 or go to the nearest hospital if it doesn't pass quickly." },
  { seedKey: "heat-alert-outdoors-v1", title: "Heat alert: outdoor work", topic: "heat", tags: ["alert", "outdoors"],
    body: "Hot day ahead in {city} (feels like {feels_like}°C). Working outside? Take short breaks in the shade, drink water every 20 to 30 minutes and cover your head. Stop and rest if you feel dizzy or sick." },
  { seedKey: "heat-alert-commute-v1", title: "Heat alert: travelling", topic: "heat", tags: ["alert", "commuting"],
    body: "Hot day in {city} (feels like {feels_like}°C). Travelling today? Carry water, avoid long waits in direct sun where you can, and wear light clothes." },
  { seedKey: "rain-alert-v1", title: "Heavy rain", topic: "weather", tags: ["rain"],
    body: "Heavy rain is expected in {city} today. Take care on wet, slippery floors and roads, and don't walk through flood water." },
  { seedKey: "air-alert-v1", title: "Poor air / harmattan dust", topic: "weather", tags: ["air"],
    body: "The air in {city} is poor today (AQI {aqi}), often from harmattan dust. If you have asthma or a chest condition, spend less time outdoors, keep your inhaler close and drink plenty of water." },
  { seedKey: "briefing-v1", title: "Daily weather briefing", topic: "weather", tags: ["briefing"],
    body: "Good morning {name} ☀️ {city} today: {t_min} to {t_max}°C, feeling like up to {feels_like}°C, {rain_chance}% chance of rain. Remember to drink water through the day." },
];

/** A general activity-readiness screen (PAR-Q style). Draft for the clinical lead to edit and sign off. */
export const STARTER_SCREENING = {
  name: "Before you start a movement programme",
  questions: [
    { key: "heart", text: "Has a doctor ever told you that you have a heart condition or high blood pressure?",
      answers: [{ key: "yes", label: "Yes", rule: "refer" }, { key: "no", label: "No", rule: "pass" }] },
    { key: "chest", text: "Do you get chest pain at rest, in daily activities, or when you exercise?",
      answers: [{ key: "yes", label: "Yes", rule: "urgent" }, { key: "no", label: "No", rule: "pass" }] },
    { key: "dizzy", text: "In the last 12 months, have you lost your balance from dizziness or passed out?",
      answers: [{ key: "yes", label: "Yes", rule: "refer" }, { key: "no", label: "No", rule: "pass" }] },
    { key: "condition", text: "Do you have another long-term condition, like diabetes or a lung condition?",
      answers: [{ key: "yes", label: "Yes", rule: "restrict", tags: ["high_intensity"] }, { key: "no", label: "No", rule: "pass" }] },
    { key: "joint", text: "Do you have a bone, joint or muscle problem that gets worse when you're active?",
      answers: [{ key: "yes", label: "Yes", rule: "refer" }, { key: "no", label: "No", rule: "pass" }] },
    { key: "pregnant", text: "Are you pregnant, or did you give birth in the last 6 weeks?",
      answers: [{ key: "yes", label: "Yes", rule: "restrict", tags: ["pregnancy", "high_intensity"] }, { key: "no", label: "No", rule: "pass" }] },
    { key: "surgery", text: "Have you had surgery or a serious injury in the last 3 months?",
      answers: [{ key: "yes", label: "Yes", rule: "refer" }, { key: "no", label: "No", rule: "pass" }] },
  ],
};
