/**
 * Solve: the 3D exercises that go with each patient (lib/learn/bodyCases.ts), in the order you'd
 * give them, and why. Slugs are the exercise library's (convex/exerciseLibraryContent.ts).
 *
 * DRAFT CONTENT like the patients themselves: students see it only once the clinical lead has opened
 * that area's patients. A patient who needs a doctor first has none, on purpose.
 */
export type CaseExercise = { slug: string; why: string }

const ex = (slug: string, why: string): CaseExercise => ({ slug, why })

export const CASE_EXERCISES: Record<string, CaseExercise[]> = {
  'ankle-sprain': [
    ex('ankle-circles', 'From the first days. Gentle movement, as far as is comfortable.'),
    ex('calf-raise', 'Next. Calf strength, on both feet, then on the sore one.'),
    ex('single-leg-balance', 'Balance training lowers the chance of another sprain.'),
  ],
  'acl-tear': [
    ex('static-quads', 'First. Wakes the quadriceps up while the knee is still swollen.'),
    ex('heel-slides', 'First. Brings the bend back.'),
    ex('mini-squat', 'Once the swelling is down. Leg strength through a small bend.'),
    ex('single-leg-balance', 'Later. Control on one leg, before any jumping or turning.'),
  ],
  'achilles-tendinopathy': [
    ex('calf-raise', 'Slow and heavy. Add weight as it gets easier.'),
    ex('eccentric-heel-drop', 'For pain in the middle of the tendon. If it’s at the heel bone, stay on flat ground.'),
  ],
  'sciatica-l5': [
    ex('knee-rolling', 'While it’s sore. Gentle movement for the lower back.'),
    ex('sciatic-nerve-glide', 'Only if it eases the leg. Stop if the tingling builds and stays.'),
    ex('bird-dog', 'Later. Builds back and hip strength.'),
  ],
  'low-back-pain': [
    ex('cat-camel', 'For a stiff back, a few times a day.'),
    ex('glute-bridge', 'Strength for the hips and back.'),
    ex('chair-squat', 'Practice for lifting. Add a little weight each week.'),
  ],
  'cuff-pain': [
    ex('static-external-rotation', 'First, if moving hurts. Loads the cuff without moving the arm.'),
    ex('band-row', 'Next. Shoulder blade strength.'),
    ex('scaption', 'Later. Strength towards overhead work, with more weight over time.'),
  ],
  'frozen-shoulder': [
    ex('pendulum', 'In the painful stage. Short and gentle.'),
    ex('assisted-external-rotation', 'In the stiff stage. Turning out is usually the stiffest movement.'),
    ex('assisted-abduction', 'In the stiff stage. Lifting out to the side.'),
  ],
  'shoulder-dislocation': [
    ex('shoulder-blade-setting', 'Early. Small and controlled, with the arm by the side.'),
    ex('static-external-rotation', 'Early cuff work, with the elbow tucked in.'),
    ex('band-row', 'Once he can move without guarding. Pulling strength comes before pushing overhead.'),
  ],
  'tennis-elbow': [
    ex('static-wrist-extension', 'First. Holds are kinder to a sore tendon.'),
    ex('eccentric-wrist-extension', 'Next. Slow lowering, heavier over the weeks.'),
  ],
  'carpal-tunnel': [
    ex('wrist-range-of-movement', 'Between spells of gripping or typing.'),
    ex('median-nerve-glide', 'May help a little beside the splint. Stop if the tingling builds.'),
  ],
  'neck-radiculopathy': [
    ex('chin-tuck-lying', 'Gentle work for the deep neck muscles.'),
    ex('median-nerve-glide', 'Only if it eases the arm. Stop if the tingling builds and stays.'),
    ex('band-row', 'Later. Shoulder blade strength.'),
  ],
  'cervicogenic-headache': [
    ex('chin-tuck-lying', 'The deep neck muscles, most days for six weeks.'),
    ex('shoulder-blade-setting', 'Easy to do at the desk.'),
    ex('band-row', 'Later. Shoulder blade strength.'),
  ],
}

export const caseExercises = (caseId: string): CaseExercise[] => CASE_EXERCISES[caseId] ?? []
