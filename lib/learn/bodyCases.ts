/**
 * Solve: patients to work out on the 3D body. Each one asks the learner to take the history, find
 * the painful part on the model, choose a test, name the problem and plan the care, then shows how
 * a physiotherapist gets there and what else it could have been.
 *
 * DRAFT CONTENT: hidden from students, area by area, until the clinical lead has checked it
 * (learnStudy.ts adminSetCasesLive). The patients are made up. Ids are stored with learners'
 * progress as `case:<id>`, so never rename one.
 */
import type { AnatomyArea, AnatomyRegion } from './anatomy'

/** back: what the patient says, what you find, or why not */
export type CaseChoice = { text: string; back: string; right?: true }
export type ChoiceStep = { kind: 'ask' | 'test' | 'decide' | 'treat'; prompt: string; choices: CaseChoice[] }
/** Tap the part on the model. accept: every structure that counts as right, the best one first */
export type FindStep = { kind: 'find'; prompt: string; accept: string[]; back: string }
export type CaseStep = ChoiceStep | FindStep
export type BodyCase = {
  id: string
  area: AnatomyArea
  /** Where the camera goes */
  region: AnatomyRegion
  /** The side to start from (front if left out) */
  view?: 'back' | 'outer'
  /** The answer: only shown once it's solved */
  name: string
  who: string
  /** What the list shows, which mustn't give the answer away */
  hint: string
  says: string
  steps: CaseStep[]
  learn: {
    what: string
    clues: string[]
    /** What else it could be, and what tells them apart */
    rivals: [string, string][]
    refer: string
    care: string[]
  }
  /** Lit on the model with the answer, and where "Problems here" shows it */
  parts: string[]
  /** Needs a doctor or hospital, not physiotherapy first */
  urgent?: true
}

export const STEP_LABEL: Record<CaseStep['kind'], string> = { ask: 'Ask', find: 'Find', test: 'Test', decide: 'Decide', treat: 'Plan' }
export const caseKey = (id: string) => `case:${id}`

const ask = (prompt: string, ...choices: CaseChoice[]): ChoiceStep => ({ kind: 'ask', prompt, choices })
const test = (prompt: string, ...choices: CaseChoice[]): ChoiceStep => ({ kind: 'test', prompt, choices })
const decide = (prompt: string, ...choices: CaseChoice[]): ChoiceStep => ({ kind: 'decide', prompt, choices })
const treat = (prompt: string, ...choices: CaseChoice[]): ChoiceStep => ({ kind: 'treat', prompt, choices })
const find = (prompt: string, accept: string[], back: string): FindStep => ({ kind: 'find', prompt, accept, back })
const yes = (text: string, back: string): CaseChoice => ({ text, back, right: true })
const no = (text: string, back: string): CaseChoice => ({ text, back })

export const BODY_CASES: BodyCase[] = [
  // ── Hip, leg and foot ──────────────────────────────────────────────────────
  {
    id: 'ankle-sprain',
    area: 'leg',
    region: 'ankle',
    view: 'outer',
    name: 'Lateral ankle sprain',
    who: 'Tunde, 22, university striker',
    hint: 'Rolled an ankle in yesterday’s match',
    says: 'I landed on a defender’s foot and my ankle rolled in. I felt a pop, and it swelled up on the outside.',
    steps: [
      ask(
        'What do you ask first?',
        yes('Could you walk four steps right after, and now?', '“My teammates carried me off. This morning I can take a few steps with a limp.” Four steps now, even limping, makes a fracture less likely. You still press the bones.'),
        no('Were you wearing new boots?', '“No, old ones.” Worth knowing for prevention, but it doesn’t tell you whether something is broken.'),
        no('Do you stretch before games?', '“Sometimes.” It won’t change what you do today.')
      ),
      find('The bones aren’t tender. Tap the ligament most likely to be hurt.', ['atfl'], 'The ATFL is tight when the foot points down and rolls in, so it usually goes first.'),
      test(
        'Which test, done gently, checks that ligament?',
        yes('Anterior drawer of the ankle', 'More give than the other side, with a soft end and some pain. It’s clearer again after four or five days, when the swelling has gone down.'),
        no('Calf squeeze (Thompson) test', 'The foot moves normally. This one is for a torn Achilles tendon.'),
        no('Straight leg raise', 'No leg pain. This one is for an irritated nerve root in the back.')
      ),
      decide(
        'What is it?',
        yes('A sprain of the outer ankle ligaments', 'The roll inwards, the sore spot and the drawer test all agree, and the bones are clear.'),
        no('A broken outer ankle bone', 'He can take four steps and the bones aren’t tender, so a fracture is unlikely.'),
        no('A high ankle sprain', 'That usually follows the foot twisting outwards, with pain above the ankle joint.')
      ),
      treat(
        'What’s the plan?',
        yes('Walk as pain allows, wear a brace, train strength and balance', 'Moving early brings people back sooner, and balance training lowers the chance of another sprain.'),
        no('A plaster cast for six weeks', 'Long immobilisation leaves most sprains stiff and weak.'),
        no('Rest until there is no pain at all', 'Too much rest slows recovery. Some discomfort while loading is fine.')
      ),
    ],
    learn: {
      what: 'The foot rolls in and the ligaments on the outside stretch or tear, the ATFL first and the CFL next.',
      clues: ['A clear roll inwards', 'Swelling and tenderness just in front of the outer ankle bone', 'Can take four steps', 'No tenderness over the bones in the Ottawa ankle rules'],
      rivals: [
        ['Fracture', 'Tender along the back edge or tip of either ankle bone, the navicular or the base of the fifth metatarsal, or can’t take four steps'],
        ['High ankle sprain', 'The foot twisted outwards, pain above the joint, and squeezing the calf bones hurts at the ankle'],
        ['Achilles rupture', 'A pop at the back of the heel and no foot movement on calf squeeze'],
      ],
      refer: 'Send for an X-ray if any Ottawa rule is positive. Refer if the foot is numb, cold or out of shape.',
      care: ['First days: compression, raise it, gentle movement, weight as pain allows', 'Next: calf and outer-leg strengthening, single-leg balance', 'Later: hopping, cutting and jumping before going back to sport', 'Brace or tape for sport while it recovers'],
    },
    parts: ['atfl', 'cfl', 'fibularis-longus', 'fibularis-brevis', 'talus'],
  },
  {
    id: 'acl-tear',
    area: 'leg',
    region: 'knee',
    name: 'Torn anterior cruciate ligament',
    who: 'Amaka, 19, plays basketball',
    hint: 'Knee gave way on landing',
    says: 'I landed, turned, and my knee went. I heard a pop. Now it gives way when I change direction.',
    steps: [
      ask(
        'Which question helps most?',
        yes('How quickly did the knee swell?', '“It was huge within an hour.” Fast swelling means bleeding in the joint. The ACL is a common cause.'),
        no('Does it click when you squat?', '“A bit.” Many healthy knees click, so this doesn’t help you.'),
        no('Which leg do you kick with?', '“My right.” It won’t tell you what’s injured.')
      ),
      find('Tap the ligament that stops the shin bone sliding forwards.', ['acl'], 'The ACL runs from the back of the femur to the front of the tibia. It also resists twisting.'),
      test(
        'Which test is the best one for it?',
        yes('Lachman test', 'With the knee slightly bent, the shin slides forward with no firm stop. Compare it with the other knee.'),
        no('Patellar grind test', 'Uncomfortable in many healthy knees, and it says nothing about the ACL.'),
        no('Valgus stress test', 'Firm on both sides. This one checks the MCL on the inner side.')
      ),
      decide(
        'What is it?',
        yes('A torn ACL', 'A twist on landing, a pop, fast swelling, giving way and a soft Lachman.'),
        no('Pain from around the kneecap', 'That builds up slowly and doesn’t swell within an hour.'),
        no('An inner knee ligament sprain only', 'The inner side is firm on testing.')
      ),
      treat(
        'What do you do next?',
        yes('Refer to confirm it, and start rehab now', 'An MRI and a knee specialist confirm the tear and look for meniscus damage. Rehab starts either way.'),
        no('Tell her she must have surgery', 'Many do well with rehab alone. It depends on her sport, how stable it feels and her own choice.'),
        no('Back to training in two weeks with a strap', 'A knee that gives way risks more damage to the meniscus.')
      ),
    ],
    learn: {
      what: 'The ligament in the middle of the knee tears, usually without contact, when landing, stopping or turning.',
      clues: ['A pop or the knee giving way', 'Big swelling within a few hours', 'Unstable when turning', 'Soft, longer slide on the Lachman test'],
      rivals: [
        ['Meniscus tear', 'Swells more slowly, sore on the joint line, may catch or lock'],
        ['Kneecap dislocation', 'Also swells fast. The kneecap was seen or felt to move out, and its inner edge is sore'],
        ['PCL tear', 'A blow to the front of the shin, and the shin sags backwards'],
      ],
      refer: 'Send for an X-ray if they can’t take four steps or bend to 90 degrees, or the kneecap or top of the fibula is tender. A locked knee, or a foot that is cold or numb, needs urgent care.',
      care: ['First: bring the swelling down, get the knee fully straight, wake up the quadriceps', 'Next: heavy leg strengthening and single-leg control', 'Later: jumping, landing and turning drills', 'Return to sport on strength and hop tests, not only time. After surgery that is usually nine months or more'],
    },
    parts: ['acl', 'femur', 'tibia', 'vastus-medialis', 'biceps-femoris'],
  },
  {
    id: 'achilles-tendinopathy',
    area: 'leg',
    region: 'ankle',
    view: 'back',
    name: 'Achilles tendinopathy',
    who: 'Kunle, 41, has taken up running',
    hint: 'Sore above the heel for two months',
    says: 'The back of my ankle is stiff when I get out of bed. It warms up on a run, then hurts again that evening.',
    steps: [
      ask(
        'What do you ask?',
        yes('What changed in your running before it began?', '“I went from 10 to 30 kilometres a week.” A tendon usually complains after a jump in load.'),
        no('Can you point to where it swelled straight away?', '“It never really swelled.” There was no single injury, which fits something building up.'),
        no('Do you sleep on your front?', '“No.” It won’t help you here.')
      ),
      find('Tap the part that’s sore when you pinch it.', ['achilles-tendon'], 'It’s tender and a little thick two to six centimetres above the heel.'),
      test(
        'Which test loads it safely?',
        yes('Single-leg heel raises', 'He manages 12, with pain in the tendon. The other side does 25.'),
        no('Anterior drawer of the ankle', 'Firm and painless. It tests a ligament, not the tendon.'),
        no('Pivot shift of the knee', 'The knee isn’t the problem.')
      ),
      decide(
        'What is it?',
        yes('Achilles tendinopathy', 'Morning stiffness, a warm-up effect, a jump in training and a tender, thick tendon.'),
        no('An Achilles rupture', 'He couldn’t do a single-leg heel raise, and he would remember a sudden snap.'),
        no('Plantar heel pain', 'That hurts under the heel, not above it.')
      ),
      treat(
        'What’s the plan?',
        yes('Cut the running back and build up heavy calf loading', 'Tendons get better with gradual load. Expect about 12 weeks or longer, and say so at the start.'),
        no('Complete rest for three months', 'The pain may settle, but the tendon gets weaker and it often comes back.'),
        no('Massage only, and carry on at 30 kilometres', 'It can ease the pain for a while, but the load is still too much.')
      ),
    ],
    learn: {
      what: 'The tendon is given more load than it’s ready for and becomes painful and thicker. It isn’t mainly inflamed.',
      clues: ['Stiff in the morning', 'Eases as it warms up, worse later', 'A recent jump in load', 'Pain on pinching the tendon and on heel raises'],
      rivals: [
        ['Achilles rupture', 'Sudden snap, weak push-off, and the foot doesn’t move on calf squeeze'],
        ['Pain at the heel bone itself', 'Sore right on the bone. Avoid loading in a deep stretch at first'],
        ['Inflammatory arthritis', 'Both heels, long morning stiffness, back stiffness, psoriasis or red eyes'],
      ],
      refer: 'A suspected rupture needs urgent referral. Ask about fluoroquinolone antibiotics such as ciprofloxacin, which raise the risk of tendon problems.',
      care: ['Keep him moving: change the running, don’t ban it', 'Slow, heavy calf raises with the knee straight and bent', 'Mild pain while loading is fine if it has settled by the next morning', 'Add hops, then bring the distance back in small steps'],
    },
    parts: ['achilles-tendon', 'gastrocnemius', 'soleus', 'calcaneus'],
  },
  {
    id: 'calf-dvt',
    area: 'leg',
    region: 'leg',
    view: 'back',
    name: 'Possible deep vein thrombosis (DVT)',
    who: 'Mrs Bello, 58, had a knee replacement three weeks ago',
    hint: 'A “pulled calf” with no injury',
    says: 'I think I’ve pulled my calf. It’s tight, warm and swollen, but I don’t remember doing anything.',
    urgent: true,
    steps: [
      ask(
        'What do you ask straight away?',
        yes('Any chest pain, or shortness of breath?', '“No, neither.” Good. A yes would be an emergency, because a clot can travel to the lungs.'),
        no('Have you been stretching it?', '“A little.” This isn’t the question that keeps her safe.'),
        no('What shoes do you wear?', '“Sandals.” It can wait.')
      ),
      find('Tap the large vein behind the knee that drains the calf.', ['popliteal-vein'], 'Blood from the deep calf veins drains into the popliteal vein. A clot here is more likely to travel.'),
      test(
        'What do you do in the clinic?',
        yes('Measure both calves and work out a Wells score', 'Her calf is 4 cm bigger. With recent surgery and soreness along the deep veins, a DVT is likely.'),
        no('Homans’ sign', 'It’s too unreliable to rule a clot in or out.'),
        no('Count her heel raises', 'You don’t load a leg that may have a clot.')
      ),
      decide(
        'What do you suspect?',
        yes('A DVT', 'No injury, recent surgery, and one calf that is warm and clearly bigger.'),
        no('A calf strain', 'A strain has a moment it happened, and usually hurts when she pushes off.'),
        no('Normal swelling after surgery', 'You can’t assume that with one calf 4 cm bigger. It has to be checked.')
      ),
      treat(
        'What’s the plan?',
        yes('Send her for a scan today, with a letter', 'She needs same-day medical assessment. Don’t massage or exercise the leg first.'),
        no('Massage it and review in a week', 'Dangerous. Massage is unsafe with a possible clot, and a week is too long.'),
        no('Compression stockings and rest at home', 'This delays the treatment she needs.')
      ),
    ],
    learn: {
      what: 'A clot in a deep vein of the leg. Part of it can break off and block an artery in the lungs, which can kill.',
      clues: ['No injury', 'One leg swollen, warm and sore', 'Recent surgery, a long journey, bed rest, cancer, pregnancy or oestrogen tablets', 'Calf 3 cm or more bigger than the other'],
      rivals: [
        ['Calf strain', 'Sudden pain while moving, one sore spot, hurts to push off'],
        ['Burst Baker’s cyst', 'Known knee swelling, then sudden calf pain. It can look the same, so it still needs a scan'],
        ['Cellulitis', 'Red, hot, spreading skin and often a fever. This needs a doctor as well'],
      ],
      refer: 'Same-day medical assessment. Chest pain, breathlessness, coughing blood or collapse is an emergency.',
      care: ['No massage, no stretching, no exercise test', 'Write down the calf sizes and the Wells score', 'Call ahead and send a letter with her', 'Rehab starts again once she’s treated and the doctor agrees'],
    },
    parts: ['popliteal-vein', 'gastrocnemius', 'soleus'],
  },

  // ── Spine and pelvis ───────────────────────────────────────────────────────
  {
    id: 'sciatica-l5',
    area: 'spine',
    region: 'low-back',
    view: 'back',
    name: 'Sciatica from the L5 nerve root',
    who: 'Ibrahim, 38, drives a delivery van',
    hint: 'Back pain that shoots down the leg',
    says: 'My back went three weeks ago. Now the leg is worse than the back. It shoots down to the top of my foot.',
    steps: [
      ask(
        'Which question can’t you leave out?',
        yes('Any change in your bladder, bowels, or feeling when you wipe?', '“No, all normal.” You ask this every time, because pressure on the cauda equina needs surgery fast.'),
        no('How old is your mattress?', '“Five years.” It won’t change your plan.'),
        no('Is your pain worse when it rains?', '“I haven’t noticed.” Not useful here.')
      ),
      find('The pain runs to the top of the foot, which is L5. Tap the disc most likely to be involved.', ['disc-l4-l5'], 'A bulge at L4/5 usually catches the L5 root on its way down. A bulge at L5/S1 usually catches S1.'),
      test(
        'Which tests show that the nerve is involved?',
        yes('Straight leg raise, and strength, feeling and reflexes', 'Leg pain at 40 degrees. The big toe lifts weakly and feeling is less on top of the foot. That fits L5.'),
        no('Measure how far he bends forward', 'Limited, as in most back pain. It doesn’t show which nerve.'),
        no('Press each vertebra to find one out of place', 'Pressing can find soreness, but not a bone “out of place” or an irritated nerve.')
      ),
      decide(
        'What is it?',
        yes('An irritated L5 nerve root', 'Leg worse than back, L5 pain, weakness and numbness, and a positive leg raise.'),
        no('A hamstring strain', 'That wouldn’t reach the top of the foot or weaken the big toe.'),
        no('A worn hip', 'Hip pain is mostly felt in the groin, and the hip moves freely here.')
      ),
      treat(
        'What’s the plan?',
        yes('Explain it, keep him active, and recheck his strength', 'Most people improve over weeks to a few months. You watch for weakness getting worse.'),
        no('Bed rest until the leg pain goes', 'Bed rest makes recovery slower.'),
        no('An MRI for everyone on day one', 'Scan when it would change the plan: weakness getting worse, red flags, or no progress.')
      ),
    ],
    learn: {
      what: 'A bulging disc, and the inflammation around it, irritates a nerve root. The pain follows that nerve down the leg.',
      clues: ['Leg pain worse than back pain', 'Travels below the knee in a line', 'Pins and needles, numbness or weakness in the same area', 'Straight leg raise brings on the leg pain'],
      rivals: [
        ['Cauda equina syndrome', 'Numb around the saddle, trouble passing urine, both legs. An emergency'],
        ['Spinal stenosis', 'Older, legs ache on walking, eased by sitting or leaning forward'],
        ['Pain referred from the back', 'A dull ache, usually above the knee, with normal strength and feeling'],
      ],
      refer: 'Send to hospital today for bladder, bowel or saddle changes. Refer urgently for a foot that drops or weakness that is getting worse.',
      care: ['Explain that most discs settle without surgery', 'Find positions and movements that ease the leg', 'Walk a little and often, then build up strength', 'Pain relief through the doctor or pharmacist', 'Retest strength, feeling and reflexes at every visit'],
    },
    parts: ['disc-l4-l5', 'vertebra-l5', 'vertebra-l4', 'cauda-equina'],
  },
  {
    id: 'cauda-equina',
    area: 'spine',
    region: 'low-back',
    view: 'back',
    name: 'Possible cauda equina syndrome',
    who: 'Ngozi, 44, teacher',
    hint: 'Back pain, and now both legs',
    says: 'I’ve had back pain for years, but since yesterday both legs tingle and I can’t tell when I need to pee.',
    urgent: true,
    steps: [
      ask(
        'What do you ask next?',
        yes('Is it numb between your legs or around your bottom?', '“Yes, it feels strange when I wipe.” Saddle numbness with bladder change is a red flag.'),
        no('Which exercises helped last time?', '“Bending backwards.” Exercise isn’t today’s problem.'),
        no('How do you lift at work?', '“I don’t lift much.” It can wait. She can’t.')
      ),
      find('Tap the bundle of nerves that’s in danger.', ['cauda-equina'], 'These roots carry feeling from the saddle area and control the bladder, bowel and legs.'),
      test(
        'What do you check, quickly?',
        yes('Leg strength, reflexes and feeling, including the saddle', 'Both ankles are weak and light touch is reduced in the saddle area. Ask first, explain, and offer a chaperone.'),
        no('A full posture assessment', 'This costs time she doesn’t have.'),
        no('Repeated bending to see if it eases', 'Don’t load a spine when you suspect this.')
      ),
      decide(
        'What do you suspect?',
        yes('Cauda equina syndrome', 'Both legs, saddle numbness and bladder change. Any one of these is enough to act on.'),
        no('Her usual back pain flaring up', 'Her usual pain never changed her bladder.'),
        no('A urine infection', 'That wouldn’t make the saddle numb or the legs weak.')
      ),
      treat(
        'What do you do?',
        yes('Send her to hospital now for an emergency MRI', 'Hours matter. Early surgery gives the best chance of keeping bladder, bowel and sexual function.'),
        no('Book an MRI for next week', 'The damage could be permanent by then.'),
        no('Manual therapy, and a review tomorrow', 'Dangerous. Never treat this in clinic.')
      ),
    ],
    learn: {
      what: 'Something, usually a large disc bulge, presses on the nerve roots at the bottom of the spine. Left alone it can permanently damage the bladder, bowel and legs.',
      clues: ['Numb or strange feeling around the saddle', 'Can’t feel, start or hold urine', 'Loss of bowel control', 'Pain, tingling or weakness in both legs', 'Change in sexual function'],
      rivals: [
        ['Sciatica', 'One leg, with normal bladder, bowel and saddle'],
        ['Bladder trouble from pain or medicines', 'Possible, but only an MRI can settle it'],
        ['Pressure on the spinal cord higher up', 'Stiff legs, brisk reflexes, unsteady walking. This is also urgent'],
      ],
      refer: 'Emergency hospital assessment the same day, even if you aren’t sure. Phone ahead, send a letter, and don’t let her drive herself.',
      care: ['Write down when each symptom began', 'Tell her plainly why it can’t wait', 'Give everyone with sciatica these warning signs in writing', 'Rehab comes after the hospital'],
    },
    parts: ['cauda-equina', 'disc-l4-l5', 'disc-l5-s1', 'sacrum'],
  },
  {
    id: 'low-back-pain',
    area: 'spine',
    region: 'low-back',
    view: 'back',
    name: 'Non-specific low back pain',
    who: 'Blessing, 33, works at a market stall',
    hint: 'Back locked up after lifting',
    says: 'I lifted a bag of rice four days ago and my back locked. It hurts across the bottom. I’m scared something has slipped.',
    steps: [
      ask(
        'What do you ask first?',
        yes('Any leg weakness or numbness, fever, weight loss, cancer, or bladder change?', '“No, none of that.” Nothing points to a serious cause, so you can reassure her honestly.'),
        no('Who told you it had slipped?', '“My neighbour.” Good to come back to, after you know she’s safe.'),
        no('Would you like a scan?', '“If you think so.” Offering a scan first can add to the worry.')
      ),
      find('Tap the deep muscle beside the spine that helps steady each level.', ['multifidus', 'rotatores', 'interspinales-lumborum', 'intertransversarii-lumborum'], 'Multifidus is often sore and guarding in back pain. In most people you can’t prove that one single part is the cause.'),
      test(
        'What do you check?',
        yes('How she moves, and a quick check of her leg nerves', 'Bending is stiff and sore. Strength, feeling and reflexes are normal and the leg raise is clear.'),
        no('Leg length with a tape', 'Small differences are common and rarely explain back pain.'),
        no('An X-ray to see what slipped', 'Discs don’t slip, and they don’t show on an X-ray.')
      ),
      decide(
        'What is it?',
        yes('Non-specific low back pain', 'No red flags, no nerve signs, and it changes with movement. Most back pain is like this.'),
        no('A slipped disc pressing on a nerve', 'There’s no leg pain and the nerve tests are normal.'),
        no('A spinal fracture', 'She’s young, with no big injury and no risk of weak bones.')
      ),
      treat(
        'What’s the plan?',
        yes('Reassure her, keep her moving, build up lifting again', 'Most people are much better within six weeks. Staying active helps, and the back gets stronger with use.'),
        no('Tell her never to lift again', 'This builds fear and weakness, and lifting is her living.'),
        no('Bed rest and a corset for a month', 'Both tend to slow recovery.')
      ),
    ],
    learn: {
      what: 'Pain from the joints, discs and muscles of the back together, with no serious cause and no nerve damage. It’s common and usually settles.',
      clues: ['Pain between the ribs and the buttock crease', 'Changes with position and movement', 'Normal strength, feeling and reflexes', 'No red flags'],
      rivals: [
        ['Sciatica', 'Leg pain worse than back pain, with nerve signs'],
        ['Fracture', 'Older, on long-term steroids, known weak bones or a fall, with one sore bone'],
        ['Inflammatory back pain', 'Began before 45, worse at rest and at night, long morning stiffness, better with exercise'],
        ['Kidney problem', 'Flank pain with fever or blood in the urine, not changed by movement'],
      ],
      refer: 'Refer for red flags: fever, a history of cancer, weight loss, big injury, weakness getting worse, or bladder and bowel change.',
      care: ['Explain it without frightening words', 'Keep working, with lighter loads for now', 'Exercise she’ll keep up: walking, strengthening or both', 'Practise lifting, a little heavier each week', 'Ask about sleep, mood and worry, which affect recovery'],
    },
    parts: ['multifidus', 'longissimus-thoracis', 'iliocostalis-lumborum', 'vertebra-l4', 'vertebra-l5', 'quadratus-lumborum'],
  },

  // ── Shoulder and arm ───────────────────────────────────────────────────────
  {
    id: 'cuff-pain',
    area: 'shoulder',
    region: 'shoulder',
    view: 'back',
    name: 'Rotator cuff related shoulder pain',
    who: 'Musa, 47, painter',
    hint: 'Pain reaching overhead',
    says: 'It hurts on the outside of my arm when I paint a ceiling, and when I lie on that side.',
    steps: [
      ask(
        'What do you ask?',
        yes('Did it start after an injury, or build up?', '“It built up after a big job.” No fall or sudden loss of strength, so a large new tear is less likely.'),
        no('Which brand of roller do you use?', '“The long one.” Not the first thing to know.'),
        no('Can you crack your shoulder?', '“Sometimes.” Clicks without pain don’t mean much.')
      ),
      find('Tap the cuff muscle that helps start lifting the arm.', ['supraspinatus'], 'Its tendon runs over the top of the joint and is the one most often involved. Pain is usually felt down the outer arm.'),
      test(
        'Which finding fits best?',
        yes('Pain on resisted lifting and outward turning, with full passive movement', 'He’s sore lifting between about 60 and 120 degrees. When you move the arm for him, it goes all the way.'),
        no('Passive outward turning that’s stuck', 'It moves freely. If it were stuck, you’d think of a frozen shoulder.'),
        no('One impingement test that hurts', 'These tests hurt in many shoulder problems. On their own they can’t name the structure.')
      ),
      decide(
        'What is it?',
        yes('Rotator cuff related pain', 'Load brought it on, resisted tests hurt, and passive movement is full.'),
        no('A frozen shoulder', 'That loses passive movement, outward turning most of all.'),
        no('A dislocation', 'No injury, and the shoulder looks normal.')
      ),
      treat(
        'What’s the plan?',
        yes('Change the overhead work for now, and strengthen over 12 weeks', 'Exercise does about as well as surgery for most people with this.'),
        no('A scan to see if it’s torn, before anything else', 'Small tears are common in shoulders that don’t hurt. Start rehab, and scan if it would change the plan.'),
        no('A sling for a month', 'He’d get stiff and weak.')
      ),
    ],
    learn: {
      what: 'The tendons that steady and turn the shoulder are sore from more load than they’re ready for.',
      clues: ['Pain on the outer upper arm', 'Worse overhead and lying on it', 'Painful or weak on resisted tests', 'Full movement when you move it for them'],
      rivals: [
        ['Frozen shoulder', 'Passive outward turning clearly limited'],
        ['Large cuff tear', 'Sudden loss of strength after a fall, can’t lift or hold the arm'],
        ['Pain from the neck', 'Neck movement changes it, with tingling below the elbow'],
      ],
      refer: 'Refer quickly for sudden weakness after an injury. Left shoulder or arm pain with effort, sweating or breathlessness can be the heart: treat it as an emergency.',
      care: ['Explain that hurt doesn’t mean harm', 'Break up overhead work and use a step', 'Strengthen the cuff and shoulder blade muscles, heavier over time', 'Practise the overhead job itself before full days', 'Review at 6 and 12 weeks'],
    },
    parts: ['supraspinatus', 'infraspinatus', 'subscapularis', 'teres-minor', 'coracoacromial-ligament'],
  },
  {
    id: 'frozen-shoulder',
    area: 'shoulder',
    region: 'shoulder',
    name: 'Frozen shoulder',
    who: 'Mrs Okafor, 54, has diabetes',
    hint: 'Can’t fasten her bra or reach a shelf',
    says: 'It began as an ache at night. Four months on, my arm just won’t go round my back or out to the side.',
    steps: [
      ask(
        'What matters most here?',
        yes('Do you have diabetes or thyroid trouble?', '“Diabetes, for ten years.” Both make a frozen shoulder more likely, and diabetes can make it slower to recover.'),
        no('Do you play tennis?', '“Never.” This one comes on without sport.'),
        no('Did you sleep on it last night?', '“I can’t.” Night pain is common, but the answer won’t separate the causes.')
      ),
      find('Tap the ligaments that thicken and tighten in this problem.', ['glenohumeral-ligaments', 'coracohumeral-ligament'], 'The capsule, its ligaments and the coracohumeral ligament tighten, so the joint can’t turn outwards.'),
      test(
        'Which test settles it?',
        yes('Passive outward turning, elbow by the side', 'It stops at 10 degrees. The other side reaches 60. It’s stuck even when she relaxes.'),
        no('Grip strength', 'Normal. The hand isn’t the problem.'),
        no('Resisted elbow bend', 'Strong and painless, so the biceps isn’t the cause.')
      ),
      decide(
        'What is it?',
        yes('A frozen shoulder', 'Passive and active movement are both lost, outward turning the most.'),
        no('Rotator cuff related pain', 'The cuff can hurt and be weak, but passive movement would be nearly full.'),
        no('A trapped nerve in the neck', 'No tingling, and neck movement doesn’t change it.')
      ),
      treat(
        'What’s the plan?',
        yes('Explain the course, keep gentle movement, talk about an injection', 'A steroid injection can ease early pain. It can raise blood sugar for days, so her doctor should know.'),
        no('Force it through the pain every day', 'Hard stretching while it’s very painful can make it worse.'),
        no('Tell her it will be gone in two weeks', 'It often takes one to three years. Be honest and she can plan.')
      ),
    ],
    learn: {
      what: 'The joint capsule becomes inflamed, then thick and tight. Pain leads at first, then stiffness, then it slowly loosens.',
      clues: ['Usually between 40 and 65', 'Diabetes or thyroid disease', 'Came on slowly, painful at night', 'Passive outward turning lost by half or more'],
      rivals: [
        ['Shoulder arthritis', 'Also stiff. Usually older, with grinding, and it shows on an X-ray'],
        ['Cuff related pain', 'Full passive movement'],
        ['Dislocation that was missed', 'Stuck after a fall or a fit. Needs an X-ray'],
      ],
      refer: 'An X-ray helps rule out arthritis and a locked dislocation. Refer if there’s fever, a lump, cancer in the past, or no progress.',
      care: ['Painful stage: pain relief, short gentle movement, consider an injection', 'Stiff stage: longer stretches, joint mobilisation, strength in the range she has', 'Keep the arm in daily use', 'Work with her doctor on the diabetes'],
    },
    parts: ['glenohumeral-ligaments', 'coracohumeral-ligament', 'subscapularis', 'humerus', 'scapula'],
  },
  {
    id: 'shoulder-dislocation',
    area: 'shoulder',
    region: 'shoulder',
    name: 'Shoulder dislocation with an axillary nerve injury',
    who: 'Emeka, 24, rugby player',
    hint: 'Shoulder put back in last week',
    says: 'My shoulder came out the front in a tackle. The hospital put it back. Now I can’t lift my arm sideways.',
    steps: [
      ask(
        'What do you ask?',
        yes('Is any skin on the arm numb?', '“A patch on the outside, near the top.” That patch is supplied by the axillary nerve.'),
        no('Who won the match?', '“We did.” Nice to know.'),
        no('Do you crack your knuckles?', '“No.” Not relevant.')
      ),
      find('Tap the nerve that wraps round the neck of the humerus.', ['axillary-nerve'], 'It lies just below the joint, so it can be stretched when the shoulder comes out forwards and down.'),
      test(
        'Which check tells you most?',
        yes('Feel the deltoid tighten as he pushes sideways, and test the skin patch', 'Very little deltoid contraction, and reduced feeling over the outer upper arm.'),
        no('Push the arm into the throwing position', 'This is how it came out. Don’t provoke it a week later.'),
        no('Tap the elbow for tingling', 'That checks the ulnar nerve.')
      ),
      decide(
        'What is it?',
        yes('A dislocation that has hurt the axillary nerve', 'Weak deltoid and the numb patch after the shoulder came out forwards.'),
        no('Only soreness from the tackle', 'Soreness doesn’t make the skin numb.'),
        no('A frozen shoulder', 'It’s far too early, and it wouldn’t cause numbness.')
      ),
      treat(
        'What’s the plan?',
        yes('Tell the medical team, protect it, then rebuild strength', 'Most of these nerves recover over weeks to months. Nerve tests are usually considered if there’s no change after a few weeks.'),
        no('Back to contact when the pain goes', 'Young players in contact sport have a high chance of it coming out again.'),
        no('Six months in a sling', 'A short time is enough. Longer causes stiffness and doesn’t prevent another one.')
      ),
    ],
    learn: {
      what: 'The head of the humerus is forced out, nearly always forwards. The labrum often tears and the axillary nerve can be stretched.',
      clues: ['Arm forced up, out and back', 'Shoulder looked square', 'Numb patch over the outer upper arm', 'Weak or quiet deltoid'],
      rivals: [
        ['Large cuff tear', 'Can’t lift the arm, but the deltoid tightens and the skin feels normal. More common after 40'],
        ['Fracture', 'Bruising and bony tenderness. X-rays before and after it’s put back'],
        ['Collarbone joint injury', 'A fall on the point of the shoulder, with a bump on top'],
      ],
      refer: 'A shoulder that is still out needs the emergency department; don’t try to put it back. A cold hand or a lost pulse is an emergency. Young contact athletes should see a shoulder surgeon.',
      care: ['Short time in a sling, moving the elbow, wrist and hand', 'Gentle movement, keeping away from arm out and back at first', 'Cuff, deltoid and shoulder blade strength, then push and pull', 'Falling and tackling practice last', 'Retest the nerve at each visit'],
    },
    parts: ['axillary-nerve', 'glenoid-labrum', 'deltoid', 'humerus', 'glenohumeral-ligaments'],
  },

  // ── Elbow, wrist and hand ──────────────────────────────────────────────────
  {
    id: 'tennis-elbow',
    area: 'arm',
    region: 'elbow',
    view: 'outer',
    name: 'Tennis elbow',
    who: 'Funke, 45, hairdresser',
    hint: 'Hurts to lift a kettle',
    says: 'The outside of my elbow burns when I hold the dryer or lift a kettle. I’ve never played tennis!',
    steps: [
      ask(
        'What do you ask?',
        yes('Any neck pain, or tingling in your hand?', '“No, just the elbow.” That makes the neck or a nerve less likely.'),
        no('Is your elbow double-jointed?', '“I don’t think so.” It doesn’t move you forward.'),
        no('Do you take vitamins?', '“No.” It won’t change the plan.')
      ),
      find('Tap the muscle whose tendon is most often the cause.', ['extensor-carpi-radialis-brevis'], 'It steadies the wrist every time you grip, and starts at the bony point on the outside of the elbow.'),
      test(
        'Which test brings on her pain?',
        yes('Hold the wrist up against your hand, elbow straight', 'Sharp pain at the outer elbow. Gripping hurts as well.'),
        no('Hold the wrist down against your hand', 'Painless. That tests the inner side, for golfer’s elbow.'),
        no('Bend the wrists together for a minute (Phalen)', 'No tingling. That one is for carpal tunnel syndrome.')
      ),
      decide(
        'What is it?',
        yes('Tennis elbow (lateral elbow tendinopathy)', 'Repeated gripping, one sore spot, and pain on resisted wrist lifting.'),
        no('Golfer’s elbow', 'That’s on the inner side.'),
        no('Elbow arthritis', 'Her elbow moves fully, with no locking or swelling.')
      ),
      treat(
        'What’s the plan?',
        yes('Lighten the gripping and load the forearm gradually', 'Most people are better within a year, and exercise with good advice helps.'),
        no('A steroid injection first', 'It eases pain for weeks, but people tend to do worse at a year.'),
        no('Stop work completely', 'She can change how she grips, and take breaks.')
      ),
    ],
    learn: {
      what: 'The tendon that holds the wrist up during gripping becomes painful, mostly from repeated work, not tennis.',
      clues: ['Between 35 and 55', 'Repeated gripping or twisting', 'Sore just at or below the outer elbow point', 'Weak, painful grip'],
      rivals: [
        ['Pain from the neck', 'Neck movement changes it, tingling in the arm'],
        ['Radial nerve trapped in the forearm', 'Sore a few centimetres further down, aches at night'],
        ['Joint problem in the elbow', 'Locking, swelling or lost movement'],
      ],
      refer: 'Refer if the elbow locks, is hot and swollen, there was a fall, or there’s no change after six to twelve months of good care.',
      care: ['Lift with the palm up, and use a lighter dryer', 'Wrist loading: holds first, then slow lifts, heavier over weeks', 'A forearm strap can help at work', 'Shoulder strength if it’s weak', 'Tell her it can take months'],
    },
    parts: ['extensor-carpi-radialis-brevis', 'extensor-digitorum', 'supinator', 'radial-nerve'],
  },
  {
    id: 'carpal-tunnel',
    area: 'arm',
    region: 'wrist',
    name: 'Carpal tunnel syndrome',
    who: 'Halima, 31, seven months pregnant',
    hint: 'Wakes up with a numb hand',
    says: 'My hand wakes me at night, all pins and needles. I shake it and it gets better. I keep dropping things.',
    steps: [
      ask(
        'Which question narrows it down?',
        yes('Which fingers tingle?', '“Thumb, index, middle and half the ring finger.” That’s the median nerve. The little finger is spared.'),
        no('Are you left-handed?', '“Right.” Useful later, but it won’t name the nerve.'),
        no('Do you sleep with a fan on?', '“Yes.” It doesn’t matter here.')
      ),
      find('Tap the nerve that’s being squeezed.', ['median-nerve'], 'It shares a tight tunnel at the wrist with nine tendons. Swelling in pregnancy leaves it less room.'),
      test(
        'Which tests fit?',
        yes('Phalen’s test and pressing over the tunnel, then thumb strength', 'Tingling within 30 seconds. Lifting the thumb away from the palm is strong, and the base of the thumb isn’t wasted.'),
        no('Tap behind the inner elbow', 'Nothing. This is for the ulnar nerve.'),
        no('Turn the thumb into the fist and bend the wrist', 'That tests the thumb tendons, for De Quervain’s.')
      ),
      decide(
        'What is it?',
        yes('Carpal tunnel syndrome', 'Night tingling in the median fingers, eased by shaking, with a positive Phalen’s test.'),
        no('A trapped C6 nerve in the neck', 'Neck movement doesn’t change it, and the arm is strong.'),
        no('A trapped ulnar nerve', 'That affects the little finger.')
      ),
      treat(
        'What’s the plan?',
        yes('A splint at night, wrist straight, and review', 'It keeps the tunnel at its widest. Many cases in pregnancy settle after the birth.'),
        no('Surgery this week', 'Kept for constant numbness, thumb wasting, or when other care has failed.'),
        no('Strong wrist curls every night', 'Repeated bending under load can squeeze the nerve more.')
      ),
    ],
    learn: {
      what: 'The median nerve is squeezed as it passes under the flexor retinaculum at the wrist.',
      clues: ['Thumb, index, middle and half the ring finger', 'Wakes at night, eased by shaking', 'The palm often feels normal, because its branch passes over the tunnel', 'Positive Phalen’s or compression test'],
      rivals: [
        ['C6 or C7 nerve root', 'Neck and arm pain, changed by neck movement, weak arm or changed reflex'],
        ['Ulnar nerve', 'Little finger and half the ring finger'],
        ['Diabetic nerve damage', 'Both feet first, then the hands'],
      ],
      refer: 'Refer if numbness is constant, the thumb is weak, or the muscle at its base is wasting. In pregnancy, sudden swelling of the face and hands with headache or seeing spots needs urgent care, as it can be pre-eclampsia.',
      care: ['Night splint for at least six weeks', 'Break up long gripping or bent-wrist work', 'A steroid injection is an option through the doctor', 'Surgery works well when it’s severe', 'Check for diabetes and thyroid trouble if she isn’t pregnant'],
    },
    parts: ['median-nerve', 'flexor-retinaculum-wrist', 'abductor-pollicis-brevis', 'flexor-digitorum-superficialis'],
  },
  {
    id: 'scaphoid-fracture',
    area: 'arm',
    region: 'wrist',
    name: 'Possible scaphoid fracture',
    who: 'David, 20, fell off a motorbike',
    hint: 'A “sprained wrist” that isn’t settling',
    says: 'I put my hand out when I fell. They said it’s a sprain, but after a week it still hurts near my thumb.',
    urgent: true,
    steps: [
      ask(
        'What do you ask?',
        yes('How did your hand land, and did you have an X-ray?', '“Palm down, hand bent back. No X-ray.” That’s the classic way to break this bone.'),
        no('Do you type a lot?', '“A bit.” Typing didn’t cause this.'),
        no('Have you tried a hot pack?', '“Yes, it helped.” Relief doesn’t rule out a break.')
      ),
      find('Tap the bone under the hollow at the base of the thumb.', ['scaphoid'], 'This is the scaphoid, in the floor of the anatomical snuffbox. It’s the wrist bone broken most often.'),
      test(
        'How do you check it?',
        yes('Press the snuffbox and the scaphoid bump in the palm, and push along the thumb', 'All three hurt. Together they make a fracture more likely.'),
        no('A full-strength grip test', 'It will hurt whatever the cause, and you’d load a possible fracture.'),
        no('Stretch the wrist right back', 'This could move the broken ends.')
      ),
      decide(
        'What do you suspect?',
        yes('A broken scaphoid, until proven otherwise', 'The fall and the sore snuffbox are enough to act on.'),
        no('A simple wrist sprain', 'This is the mistake that leads to a bone that never heals.'),
        no('De Quervain’s', 'That builds up from thumb use, not one fall.')
      ),
      treat(
        'What’s the plan?',
        yes('Splint the wrist and send him for imaging today', 'Early X-rays can miss it. If they’re clear but he’s still sore, he needs an MRI, a CT or a repeat X-ray in 10 to 14 days.'),
        no('Strengthening, and a review in six weeks', 'Delay raises the risk that it won’t heal.'),
        no('Reassure him, as he can move it', 'Many people with this fracture can still move the wrist.')
      ),
    ],
    learn: {
      what: 'A fall on an outstretched hand cracks the scaphoid. Its blood supply comes in from the far end, so the near end can die if it’s missed.',
      clues: ['Fall on an outstretched hand', 'Sore in the snuffbox', 'Sore on the palm side bump', 'Pain on pushing along the thumb'],
      rivals: [
        ['Broken radius', 'Sore above the wrist, may look bent'],
        ['Torn scapholunate ligament', 'Sore in the middle of the back of the wrist, clicks'],
        ['De Quervain’s', 'Slow start, sore tendons on the thumb side'],
      ],
      refer: 'Same-day imaging and a splint. A hand that is numb, cold or out of shape is an emergency.',
      care: ['Don’t test strength or stretch it', 'Keep the fingers, elbow and shoulder moving', 'After the cast or surgery, and once healing is confirmed: movement, then grip, then weight through the hand', 'Ask about the rest of the fall: head, neck and shoulder'],
    },
    parts: ['scaphoid', 'lunate', 'scapholunate-ligament', 'radius', 'extensor-pollicis-longus'],
  },

  // ── Neck and head ──────────────────────────────────────────────────────────
  {
    id: 'neck-radiculopathy',
    area: 'head',
    region: 'neck',
    view: 'back',
    name: 'Trapped nerve in the neck (C7)',
    who: 'Seyi, 46, accountant',
    hint: 'Neck pain that runs to the middle finger',
    says: 'The pain goes from my neck down the back of my arm. My middle finger tingles. Putting my hand on my head helps.',
    steps: [
      ask(
        'Which question keeps him safe?',
        yes('Any clumsy hands, unsteady walking, or bladder change?', '“No.” That makes pressure on the spinal cord less likely. Ask it with every neck and arm pain.'),
        no('How many pillows do you use?', '“Two.” It can help with comfort later.'),
        no('Do you grind your teeth?', '“Maybe.” Not the priority.')
      ),
      find('The middle finger points to C7, which leaves between C6 and C7. Tap what lies between the vertebrae there.', ['cervical-discs'], 'A disc bulge or bony narrowing at C6/7 usually catches the C7 root. In the neck, each root leaves above its own vertebra.'),
      test(
        'Which set of tests fits?',
        yes('Spurling’s, gentle traction, an arm nerve test, and strength and reflexes', 'Spurling’s brings on the arm pain and traction eases it. Triceps is weak and its reflex is reduced. That’s C7.'),
        no('Shoulder impingement tests', 'They don’t bring on his pain.'),
        no('Measure the curve of his neck', 'The curve varies a lot in people without pain.')
      ),
      decide(
        'What is it?',
        yes('An irritated C7 nerve root', 'The line of pain, weak triceps, reduced reflex and the neck tests all agree.'),
        no('Carpal tunnel syndrome', 'It wouldn’t weaken triceps or begin in the neck.'),
        no('Tennis elbow', 'That’s a local pain with no tingling.')
      ),
      treat(
        'What’s the plan?',
        yes('Explain it, ease it, exercise the neck and arm, recheck strength', 'Most people improve within a few months without surgery.'),
        no('A stiff collar for three months', 'Long use weakens the neck. A few days at most, if it really helps.'),
        no('A fast neck manipulation today', 'Not with nerve signs like these.')
      ),
    ],
    learn: {
      what: 'A disc or bony narrowing irritates a nerve root as it leaves the neck, so the pain and tingling follow that nerve down the arm.',
      clues: ['Arm pain as bad as or worse than the neck', 'Tingling in a clear line: C6 thumb, C7 middle finger, C8 little finger', 'Eased with the hand on the head', 'Spurling’s positive, and weakness or a reduced reflex in the same root'],
      rivals: [
        ['Pressure on the spinal cord', 'Clumsy hands, unsteady legs, brisk reflexes. Urgent'],
        ['Carpal tunnel syndrome', 'Worse at night, wrist tests positive, neck clear'],
        ['Tumour at the top of the lung', 'A smoker, deep shoulder pain, wasted hand muscles, a drooping eyelid'],
      ],
      refer: 'Urgent referral for cord signs, weakness that’s severe or getting worse. Arm pain with chest tightness, sweating or breathlessness may be the heart: emergency.',
      care: ['Explain the good outlook', 'Positions of ease, and short breaks from the desk', 'Neck and shoulder blade strengthening', 'Gentle traction or mobilisation can help some people', 'Retest strength and reflexes at each visit'],
    },
    parts: ['cervical-discs', 'vertebra-c7', 'cervical-vertebrae', 'scalenus-medius'],
  },
  {
    id: 'cervicogenic-headache',
    area: 'head',
    region: 'neck',
    view: 'back',
    name: 'Headache from the neck',
    who: 'Kemi, 35, seamstress',
    hint: 'One-sided headache after long days',
    says: 'The headache starts at the back of my neck on the right and comes round to my eye. Sewing all day sets it off.',
    steps: [
      ask(
        'What do you ask first?',
        yes('Was it ever sudden and severe, or with fever, weakness, or trouble seeing or speaking?', '“No, never.” You rule out a dangerous headache before you look at the neck.'),
        no('Do you wear a hat?', '“No.” Not helpful.'),
        no('Does your mother get headaches?', '“Yes, migraines.” Worth noting, but not first.')
      ),
      find('Her neck hardly turns to the right when it’s fully bent forward. Tap the bone that turns on the axis.', ['atlas'], 'About half of neck turning happens between the atlas and the axis. Nerves from C1 to C3 share a pathway with the face, so pain can be felt near the eye.'),
      test(
        'Which test checks that level?',
        yes('The flexion–rotation test', 'Chin to chest, then turn. She gets 20 degrees to the right and 44 to the left.'),
        no('Jaw opening width', 'Normal and painless.'),
        no('Straight leg raise', 'That’s for the low back.')
      ),
      decide(
        'What is it?',
        yes('A headache coming from the neck', 'One side, starts in the neck, neck positions bring it on, and the upper neck is stiff.'),
        no('Migraine', 'Migraine often throbs, with feeling sick and avoiding light. Some people have both.'),
        no('Tension headache', 'That’s usually both sides, like a band, and neck movement doesn’t set it off.')
      ),
      treat(
        'What’s the plan?',
        yes('Neck exercises with hands-on treatment, and a better sewing set-up', 'Strengthening the deep neck and shoulder blade muscles, with mobilisation, has the best support.'),
        no('Painkillers every day', 'Taking them on many days a month can cause headaches of their own.'),
        no('A brain scan for everyone', 'With no red flags and a normal nerve check, it’s rarely useful.')
      ),
    ],
    learn: {
      what: 'Stiff, sore joints and muscles in the top of the neck are felt as pain in the head.',
      clues: ['Starts in the neck, stays on one side', 'Set off by neck positions or pressure', 'Less neck movement', 'More than 10 degrees lost on the flexion–rotation test'],
      rivals: [
        ['Migraine', 'Throbs, with sickness, light and sound sensitivity. Lasts 4 to 72 hours'],
        ['Tension headache', 'Both sides, pressing, mild to moderate'],
        ['Giant cell arteritis', 'Over 50, sore scalp, jaw pain on chewing. Can blind, so send them today'],
        ['A torn neck artery', 'New, unusual neck pain or headache with dizziness, double vision or a droopy eyelid. Emergency'],
      ],
      refer: 'Emergency for a sudden worst-ever headache, fever with a stiff neck, weakness, confusion, or a headache after a head injury. Very high blood pressure with a headache also needs urgent care.',
      care: ['Check blood pressure before treating the neck', 'Deep neck flexor and shoulder blade exercises, most days for six weeks', 'Mobilise the upper neck if she’s happy with that', 'Raise the work, and stand up every 30 minutes', 'A headache diary'],
    },
    parts: ['atlas', 'axis', 'obliquus-capitis-inferior', 'rectus-capitis-posterior-major', 'semispinalis-capitis', 'longus-colli'],
  },
  {
    id: 'cervical-myelopathy',
    area: 'head',
    region: 'neck',
    name: 'Possible pressure on the spinal cord in the neck',
    who: 'Mr Adeyemi, 66, retired',
    hint: 'Clumsy hands and a stiff neck',
    says: 'My neck is a little stiff, but it’s my hands. I can’t do up my buttons, and I feel unsteady when I walk.',
    urgent: true,
    steps: [
      ask(
        'What do you ask?',
        yes('When did it start, is it getting worse, and any change in your bladder?', '“About three months, and it’s worse. I rush to the toilet now.” It’s getting worse, and that matters.'),
        no('Do you have arthritis in your fingers?', '“A little.” It could explain sore hands, but not unsteady legs.'),
        no('Do you sleep well?', '“Not really.” It doesn’t explain this.')
      ),
      find('The cord runs in the tunnel behind the bones of the neck. Tap the part where wear narrows it.', ['cervical-vertebrae', 'cervical-discs', 'vertebra-c7'], 'Worn discs and bony growth narrow the canal, so the cord inside has less room.'),
      test(
        'What do you check?',
        yes('Reflexes, Hoffmann’s, Babinski, and heel-to-toe walking', 'Brisk knee reflexes, Hoffmann’s positive on both sides, and he can’t walk heel to toe.'),
        no('How far he can turn his neck', 'Stiff, like most people his age. It tells you nothing about the cord.'),
        no('Grip strength alone', 'A little weak. You need the legs and reflexes to see the whole picture.')
      ),
      decide(
        'What do you suspect?',
        yes('Pressure on the spinal cord (cervical myelopathy)', 'Clumsy hands and unsteady legs together, with brisk reflexes, point to the cord.'),
        no('Normal ageing', 'This is the reason it’s missed, often for years.'),
        no('Carpal tunnel in both hands', 'It can’t make the legs unsteady or the reflexes brisk.')
      ),
      treat(
        'What’s the plan?',
        yes('Urgent referral for an MRI and a spinal surgeon', 'Surgery usually aims to stop it getting worse, so the earlier he’s seen the better.'),
        no('Neck traction and manipulation', 'Unsafe when the cord may be under pressure.'),
        no('Balance exercises, and a review in three months', 'He’d lose function he may not get back.')
      ),
    ],
    learn: {
      what: 'Wear in the neck narrows the canal and presses on the spinal cord. It’s often painless, so it’s easy to miss.',
      clues: ['Clumsy hands: buttons, keys, writing', 'Unsteady or stiff walking', 'Brisk reflexes, Hoffmann’s or Babinski’s sign', 'Bladder urgency', 'Usually over 50'],
      rivals: [
        ['Trapped nerve in the neck', 'One arm, reduced reflex, normal legs'],
        ['Stroke', 'Sudden, one side, face or speech affected. Emergency'],
        ['Parkinson’s disease', 'Resting tremor and slow movement, without brisk reflexes'],
        ['Low vitamin B12', 'Numb feet and unsteadiness. A blood test finds it'],
      ],
      refer: 'Urgent. Same day if the weakness came on fast, he’s falling, or the bladder or bowels are affected.',
      care: ['No manipulation or traction', 'Write down the reflexes, walking and hand tests', 'Make the home safer against falls while he waits', 'Strength, balance and hand work after the surgeon’s plan'],
    },
    parts: ['cervical-vertebrae', 'cervical-discs', 'vertebra-c7'],
  },
]

const byId = new Map(BODY_CASES.map((c) => [c.id, c]))
export const caseById = (id: string | null | undefined): BodyCase | null => (id && byId.get(id)) || null
export const casesIn = (area: AnatomyArea) => BODY_CASES.filter((c) => c.area === area)
/** The first patient in each area is free; any plan opens the rest. */
export const isFreeCase = (id: string) => BODY_CASES.find((c) => c.area === caseById(id)?.area)?.id === id
/** The problems a structure is part of, in the area being looked at. */
export const casesOf = (structureId: string, area: AnatomyArea) => BODY_CASES.filter((c) => c.area === area && c.parts.includes(structureId))
export const stepRight = (step: CaseStep, answer: string) => (step.kind === 'find' ? step.accept.includes(answer) : Boolean(step.choices.find((c) => c.text === answer)?.right))
/** Everything about a patient, for the tutor. */
export const caseText = (c: BodyCase) =>
  [
    `Patient: ${c.who}. "${c.says}"`,
    `Answer: ${c.name}. ${c.learn.what}`,
    ...c.steps.map((s) => (s.kind === 'find' ? `${s.prompt} ${s.back}` : `${s.prompt} ${s.choices.map((x) => `${x.right ? 'RIGHT' : 'Not this'}: ${x.text}: ${x.back}`).join(' | ')}`)),
    `How you know: ${c.learn.clues.join('; ')}`,
    `What else: ${c.learn.rivals.map(([n, t]) => `${n}: ${t}`).join('; ')}`,
    `Refer: ${c.learn.refer}`,
    `Care: ${c.learn.care.join('; ')}`,
  ].join('\n')
/** The part a step points at, which may not have loaded (the extra pack can be off). */
export const findTarget = (step: FindStep, loaded: string[]) => step.accept.find((id) => loaded.includes(id)) ?? null
