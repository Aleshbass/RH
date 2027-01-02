/**
 * Rehabify Learn 3D anatomy: the whole body in five areas (the leg Dec 2026, the rest
 * Jan 2027). What each structure is and why a physiotherapist cares. The shapes are in public/models/anatomy (built by scripts/learn-anatomy);
 * a mesh in the model is named after its structure's id.
 *
 * DRAFT CONTENT: each area is hidden from students until the clinical lead has checked it
 * (learnStudy.ts adminSetAnatomyLive). Ids are stored with learners' progress, so never rename one.
 *
 * Two packs:
 *  - base:  bones, muscles, tendons and vessels from BodyParts3D (CC BY 4.0: credit only), and our
 *           own patellar ligament.
 *  - extra: ligaments, nerves and the muscles BodyParts3D lacks (latissimus dorsi, multifidus, the deep
 *           abdominals, the jaw and small hand muscles) from Z-Anatomy (CC BY-SA 4.0: credit, and our
 *           changed files are shared on the same terms, see public/models/anatomy/LICENSE.txt). On since
 *           Jan 2027 by the owner's decision. Its authors sell a licence for apps that don't want
 *           share-alike; NEXT_PUBLIC_ANATOMY_EXTRA=off takes the pack out of the next build.
 */

export const EXTRA_ON = process.env.NEXT_PUBLIC_ANATOMY_EXTRA !== 'off'

export type AnatomyKind = 'bone' | 'muscle' | 'ligament' | 'cartilage' | 'nerve' | 'vessel'
export type AnatomyArea = 'leg' | 'spine' | 'shoulder' | 'arm' | 'head'
export type AnatomyRegion =
  | 'hip' | 'thigh' | 'knee' | 'leg' | 'ankle' | 'foot'
  | 'ribs' | 'low-back' | 'belly' | 'pelvis'
  | 'chest' | 'shoulder-blade' | 'shoulder' | 'upper-arm'
  | 'elbow' | 'forearm' | 'wrist' | 'hand'
  | 'neck' | 'throat' | 'face' | 'skull'
export type Structure = {
  id: string
  name: string
  kind: AnatomyKind
  /** Where to look (the camera and the filters) */
  region: AnatomyRegion
  /** Other regions it's also shown in (the humerus is in the shoulder and the elbow) */
  also?: AnatomyRegion[]
  /** Peeling order: 1 comes off first, 0 never comes off (bones) */
  layer: 0 | 1 | 2 | 3
  pack: 'base' | 'extra'
  /** Label and text, in the order shown */
  facts: [string, string][]
  /** Why it matters in clinic */
  clinic: string
}

export const ANATOMY_KINDS: { id: AnatomyKind; label: string; color: string }[] = [
  { id: 'bone', label: 'Bones', color: '#efe6d2' },
  { id: 'muscle', label: 'Muscles', color: '#b8574b' },
  { id: 'ligament', label: 'Ligaments and tendons', color: '#dfe3d6' },
  { id: 'cartilage', label: 'Cartilage', color: '#9fc3d6' },
  { id: 'nerve', label: 'Nerves', color: '#f0c63c' },
  { id: 'vessel', label: 'Blood vessels', color: '#c23b3b' },
]
export const VEIN_COLOR = '#4a6fa8'

/**
 * Regions whose names, notes, patients and exercises have been signed off, and by whom. On 1 Jan 2027 the
 * owner opened every part to students before that, so the rest say they're still being checked.
 */
export const SIGNED_OFF: readonly { region: AnatomyRegion; by: string; on: string }[] = [{ region: 'ankle', by: 'Paul Francis', on: '2027-01-02' }]
export const isChecked = (region: AnatomyRegion | 'all') => SIGNED_OFF.some((s) => s.region === region)
export const CHECKING = 'A physio is still checking this. Confirm anything you’ll rely on.'

/** The five models. `whole` is what peel 0 shows; `name` reads on in a sentence ("the …"). */
export const ANATOMY_AREAS: { id: AnatomyArea; label: string; name: string; regions: { id: AnatomyRegion; label: string }[] }[] = [
  { id: 'spine', label: 'Spine and pelvis', name: 'spine', regions: [{ id: 'ribs', label: 'Rib cage' }, { id: 'low-back', label: 'Low back' }, { id: 'belly', label: 'Abdomen' }, { id: 'pelvis', label: 'Pelvis' }] },
  { id: 'shoulder', label: 'Shoulder and arm', name: 'shoulder', regions: [{ id: 'shoulder', label: 'Shoulder' }, { id: 'shoulder-blade', label: 'Shoulder blade' }, { id: 'chest', label: 'Chest' }, { id: 'upper-arm', label: 'Upper arm' }] },
  { id: 'arm', label: 'Elbow, wrist and hand', name: 'forearm and hand', regions: [{ id: 'elbow', label: 'Elbow' }, { id: 'forearm', label: 'Forearm' }, { id: 'wrist', label: 'Wrist' }, { id: 'hand', label: 'Hand' }] },
  { id: 'head', label: 'Neck and head', name: 'neck and head', regions: [{ id: 'neck', label: 'Neck' }, { id: 'throat', label: 'Throat' }, { id: 'face', label: 'Face' }, { id: 'skull', label: 'Skull' }] },
  { id: 'leg', label: 'Hip, leg and foot', name: 'leg', regions: [{ id: 'hip', label: 'Hip' }, { id: 'thigh', label: 'Thigh' }, { id: 'knee', label: 'Knee' }, { id: 'leg', label: 'Leg' }, { id: 'ankle', label: 'Ankle' }, { id: 'foot', label: 'Foot' }] },
]
export const areaOfRegion = (region: AnatomyRegion): AnatomyArea => ANATOMY_AREAS.find((a) => a.regions.some((r) => r.id === region))!.id
export const isArea = (id: string | null | undefined): id is AnatomyArea => ANATOMY_AREAS.some((a) => a.id === id)
export const inRegion = (s: Structure, region: AnatomyRegion) => s.region === region || Boolean(s.also?.includes(region))
/** Every area a structure appears in, its own first. */
export const areasOf = (s: Structure): AnatomyArea[] => [...new Set([s.region, ...(s.also ?? [])].map(areaOfRegion))]
export const regionLabel = (id: AnatomyRegion) => ANATOMY_AREAS.flatMap((a) => a.regions).find((r) => r.id === id)!.label

export const ANATOMY_CREDIT = {
  base: {
    text: 'BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International',
    source: 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html',
    licence: 'https://creativecommons.org/licenses/by/4.0/',
  },
  extra: {
    text: 'Z-Anatomy, licensed under CC Attribution-ShareAlike 4.0 International',
    source: 'https://www.z-anatomy.com/',
    licence: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
} as const

const bone = (id: string, name: string, region: AnatomyRegion, what: string, clinic: string, also?: AnatomyRegion[]): Structure => ({
  id, name, kind: 'bone', region, also, layer: 0, pack: 'base', facts: [['What it is', what]], clinic,
})
const muscle = (id: string, name: string, region: AnatomyRegion, layer: 1 | 2 | 3, from: string, to: string, action: string, nerve: string, clinic: string, pack: Structure['pack'] = 'base', also?: AnatomyRegion[]): Structure => ({
  id, name, kind: 'muscle', region, also, layer, pack, facts: [['From', from], ['To', to], ['Does', action], ['Nerve', nerve]], clinic,
})
const vessel = (id: string, name: string, region: AnatomyRegion, course: string, clinic: string, also?: AnatomyRegion[]): Structure => ({
  id, name, kind: 'vessel', region, also, layer: 2, pack: 'base', facts: [['Course', course]], clinic,
})
const ligament = (id: string, name: string, region: AnatomyRegion, from: string, to: string, stops: string, clinic: string, pack: Structure['pack'] = 'extra'): Structure => ({
  id, name, kind: 'ligament', region, layer: 3, pack, facts: [['From', from], ['To', to], ['Holds against', stops]], clinic,
})
const nerve = (id: string, name: string, region: AnatomyRegion, roots: string, course: string, supplies: string, clinic: string, also?: AnatomyRegion[]): Structure => ({
  id, name, kind: 'nerve', region, also, layer: 3, pack: 'extra', facts: [['Roots', roots], ['Course', course], ['Supplies', supplies]], clinic,
})

/** Discs and the cartilages that hold a shape: they stay with the bones when the muscles come off. */
const disc = (id: string, name: string, region: AnatomyRegion, what: string, clinic: string, also?: AnatomyRegion[]): Structure => ({
  id, name, kind: 'cartilage', region, also, layer: 0, pack: 'base', facts: [['What it is', what]], clinic,
})

// ═════════════════════════════════════════════════════════════════════════════
// Hip, leg and foot
// ═════════════════════════════════════════════════════════════════════════════
const LEG: Structure[] = [
  // ── Bones ──
  bone('sacrum', 'Sacrum', 'hip', 'Five fused vertebrae that pass the weight of the spine to the hip bones.', 'Nodding movements at the sacroiliac joints are only a few degrees, so be careful about claims that it has "moved out of place".', ['pelvis']),
  bone('hip-bone', 'Hip bone', 'hip', 'The ilium, ischium and pubis joined at the hip socket (acetabulum).', 'Find the ASIS at the front and the ischial tuberosity you sit on: both are landmarks for leg length and hamstring testing.', ['pelvis']),
  bone('femur', 'Femur', 'thigh', 'The thigh bone: its head sits in the hip socket and its condyles rest on the tibia.', 'After a fall, a shortened, turned-out leg and no weight-bearing suggest a neck of femur fracture. Refer urgently.'),
  bone('patella', 'Patella', 'knee', 'The kneecap, a sesamoid bone inside the quadriceps tendon.', 'It lengthens the lever arm of the quadriceps. Being unable to raise the leg straight after an injury may mean a patella fracture or a torn extensor tendon.'),
  bone('tibia', 'Tibia', 'leg', 'The shin bone. It carries most of the body weight and its lower end forms the medial malleolus.', 'Pain in one exact spot on the shin that is worse with hopping raises suspicion of a stress fracture.'),
  bone('fibula', 'Fibula', 'leg', 'The slim outer leg bone. Its lower end is the lateral malleolus.', 'Ottawa ankle rule: tenderness along the back edge or tip of the lower 6 cm of the lateral malleolus, with pain in the malleolar zone, means an X-ray is needed.'),
  bone('talus', 'Talus', 'ankle', 'Sits between the malleoli and carries the leg on the foot. No muscle attaches to it.', 'Its blood supply is easily disturbed by a neck fracture, which can lead to avascular necrosis.'),
  bone('calcaneus', 'Calcaneus', 'ankle', 'The heel bone. The Achilles tendon pulls on its back surface.', 'Pain when you squeeze the heel from both sides suggests a calcaneal stress fracture rather than plantar heel pain.'),
  bone('navicular', 'Navicular', 'foot', 'The keystone of the inner arch, in front of the talus.', 'Ottawa foot rule: tenderness here with midfoot pain means an X-ray is needed. It is also a high-risk site for stress fracture in runners.'),
  bone('cuboid', 'Cuboid', 'foot', 'The outer midfoot bone, with a groove below for the fibularis longus tendon.', 'Outer midfoot pain after an inversion sprain can come from here, not only from the ankle ligaments.'),
  bone('cuneiform-medial', 'Medial cuneiform', 'foot', 'The largest cuneiform, behind the first metatarsal.', 'The Lisfranc ligament runs from here to the base of the second metatarsal. Bruising on the sole after a midfoot twist is a warning sign.'),
  bone('cuneiform-intermediate', 'Intermediate cuneiform', 'foot', 'The smallest cuneiform, behind the second metatarsal.', 'It is set back, so the base of the second metatarsal is locked in place and moves very little.'),
  bone('cuneiform-lateral', 'Lateral cuneiform', 'foot', 'Behind the third metatarsal, next to the cuboid.', 'Part of the transverse arch across the midfoot.'),
  bone('metatarsal-1', 'First metatarsal', 'foot', 'The short, thick metatarsal behind the big toe.', 'Its head carries a large share of push-off load. Pain and stiffness at the joint in front of it suggest hallux rigidus or gout.'),
  bone('metatarsal-2', 'Second metatarsal', 'foot', 'The longest metatarsal, held firmly at its base.', 'A common site for metatarsal stress fracture after a quick rise in running or marching.'),
  bone('metatarsal-3', 'Third metatarsal', 'foot', 'The middle metatarsal.', 'Pain between the third and fourth heads with tingling into the toes suggests a Morton’s neuroma.'),
  bone('metatarsal-4', 'Fourth metatarsal', 'foot', 'Next to the outer edge of the foot; its base meets the cuboid.', 'Check it as well as the fifth after an inversion injury.'),
  bone('metatarsal-5', 'Fifth metatarsal', 'foot', 'The outer metatarsal. Fibularis brevis attaches to the bump at its base.', 'Ottawa foot rule: tenderness at the base with midfoot pain means an X-ray is needed. An ankle sprain can pull a piece of bone off here.'),
  bone('phalanges', 'Toe bones (phalanges)', 'foot', 'Two in the big toe and three in each of the others.', 'In diabetes, check the skin over the tips and knuckles for pressure areas.'),

  // ── Hip muscles ──
  muscle('gluteus-maximus', 'Gluteus maximus', 'hip', 1, 'Back of the ilium, sacrum, coccyx and sacrotuberous ligament', 'Iliotibial tract and gluteal tuberosity of the femur', 'Extends and turns out the hip', 'Inferior gluteal (L5–S2)', 'Works hardest rising from a chair, climbing stairs and running, so train it in those tasks.'),
  muscle('gluteus-medius', 'Gluteus medius', 'hip', 2, 'Outer surface of the ilium', 'Greater trochanter', 'Abducts the hip and keeps the pelvis level on one leg', 'Superior gluteal (L4–S1)', 'Weakness lets the opposite side of the pelvis drop when standing on this leg (Trendelenburg sign). Its tendon is a common cause of lateral hip pain.'),
  muscle('gluteus-minimus', 'Gluteus minimus', 'hip', 3, 'Outer surface of the ilium, under gluteus medius', 'Front of the greater trochanter', 'Abducts and turns in the hip', 'Superior gluteal (L4–S1)', 'Often involved with gluteus medius in greater trochanteric pain. Avoid long stretches with the leg across the body early on.'),
  muscle('tensor-fasciae-latae', 'Tensor fasciae latae', 'hip', 1, 'Front of the iliac crest and ASIS', 'Iliotibial tract', 'Flexes, abducts and turns in the hip', 'Superior gluteal (L4–S1)', 'Can take over from gluteus medius in side-lying abduction if the hip drifts into flexion.'),
  muscle('piriformis', 'Piriformis', 'hip', 3, 'Front of the sacrum', 'Greater trochanter', 'Turns out the extended hip and abducts the flexed hip', 'Nerve to piriformis (S1–S2)', 'The sciatic nerve usually passes just below it. Rule out the lumbar spine before blaming this muscle for leg pain.', 'base', ['pelvis']),
  muscle('obturator-internus', 'Obturator internus', 'hip', 3, 'Inner surface of the obturator membrane and nearby bone', 'Greater trochanter', 'Turns out the extended hip', 'Nerve to obturator internus (L5–S1)', 'One of the deep rotators that hold the head of the femur in its socket.'),
  muscle('obturator-externus', 'Obturator externus', 'hip', 3, 'Outer surface of the obturator membrane and nearby bone', 'Trochanteric fossa of the femur', 'Turns out the hip', 'Obturator (L3–L4)', 'Lies deep in the groin, so it is easy to miss as a cause of groin pain.'),
  muscle('gemelli', 'Gemellus superior and inferior', 'hip', 3, 'Ischial spine and ischial tuberosity', 'Greater trochanter, with obturator internus', 'Turn out the extended hip', 'Nerves to obturator internus and quadratus femoris', 'Work with obturator internus as one unit.'),
  muscle('quadratus-femoris', 'Quadratus femoris', 'hip', 3, 'Ischial tuberosity', 'Intertrochanteric crest of the femur', 'Turns out the hip', 'Nerve to quadratus femoris (L4–S1)', 'Can be pinched between the ischium and the lesser trochanter (ischiofemoral impingement), causing deep buttock pain.'),
  muscle('psoas-major', 'Psoas major', 'hip', 3, 'Sides of the lumbar vertebrae and discs (T12–L5)', 'Lesser trochanter, with iliacus', 'Flexes the hip', 'Front rami of L1–L3', 'Tightness shows as the thigh staying off the bed in the Thomas test.', 'base', ['low-back']),
  muscle('iliacus', 'Iliacus', 'hip', 3, 'Iliac fossa', 'Lesser trochanter, with psoas major', 'Flexes the hip', 'Femoral (L2–L3)', 'With psoas it swings the leg forward when walking.', 'base', ['pelvis']),
  muscle('pectineus', 'Pectineus', 'hip', 2, 'Superior ramus of the pubis', 'Pectineal line of the femur', 'Flexes and adducts the hip', 'Femoral (L2–L3), sometimes obturator', 'Forms part of the floor of the femoral triangle.'),

  // ── Thigh ──
  muscle('sartorius', 'Sartorius', 'thigh', 1, 'ASIS', 'Upper inner tibia (pes anserinus)', 'Flexes, abducts and turns out the hip, and flexes the knee', 'Femoral (L2–L3)', 'The longest muscle in the body. With gracilis and semitendinosus it forms the pes anserinus, a source of inner knee pain.'),
  muscle('rectus-femoris', 'Rectus femoris', 'thigh', 1, 'Anterior inferior iliac spine and the rim of the hip socket', 'Patella, then the tibial tuberosity', 'Extends the knee and flexes the hip', 'Femoral (L2–L4)', 'The only quadriceps muscle that crosses the hip, so it is the one most often strained in sprinting and kicking.'),
  muscle('vastus-lateralis', 'Vastus lateralis', 'thigh', 2, 'Greater trochanter and outer linea aspera', 'Patella, then the tibial tuberosity', 'Extends the knee', 'Femoral (L2–L4)', 'The largest of the quadriceps and the common one to be bruised by a direct blow (dead leg).'),
  muscle('vastus-medialis', 'Vastus medialis', 'thigh', 2, 'Inner linea aspera and intertrochanteric line', 'Patella, then the tibial tuberosity', 'Extends the knee and steadies the patella', 'Femoral (L2–L4)', 'It wastes quickly after knee injury or swelling. General quadriceps loading works; it can’t be trained fully on its own.'),
  muscle('vastus-intermedius', 'Vastus intermedius', 'thigh', 3, 'Front and outer shaft of the femur', 'Patella, then the tibial tuberosity', 'Extends the knee', 'Femoral (L2–L4)', 'Lies against the bone, so it is involved when a deep thigh bruise turns to bone (myositis ossificans).'),
  muscle('biceps-femoris', 'Biceps femoris', 'thigh', 1, 'Ischial tuberosity (long head) and linea aspera (short head)', 'Head of the fibula', 'Flexes the knee and turns it out; the long head extends the hip', 'Tibial part of the sciatic (long head) and common fibular part (short head)', 'The long head is the hamstring most often strained in sprinting, usually late in the swing phase.'),
  muscle('semitendinosus', 'Semitendinosus', 'thigh', 1, 'Ischial tuberosity', 'Upper inner tibia (pes anserinus)', 'Flexes the knee and turns it in, and extends the hip', 'Tibial part of the sciatic (L5–S2)', 'Its tendon is often used as an ACL graft, so load knee flexion gradually afterwards.'),
  muscle('semimembranosus', 'Semimembranosus', 'thigh', 2, 'Ischial tuberosity', 'Back of the medial tibial condyle', 'Flexes the knee and turns it in, and extends the hip', 'Tibial part of the sciatic (L5–S2)', 'Often involved in slow-stretch injuries such as high kicks and splits, which can take longer to settle.'),
  muscle('gracilis', 'Gracilis', 'thigh', 1, 'Body and inferior ramus of the pubis', 'Upper inner tibia (pes anserinus)', 'Adducts the hip and flexes the knee', 'Obturator (L2–L3)', 'The only adductor that crosses the knee.'),
  muscle('adductor-longus', 'Adductor longus', 'thigh', 2, 'Body of the pubis', 'Middle of the linea aspera', 'Adducts the hip', 'Obturator (L2–L4)', 'The usual site of a groin strain in footballers. Pain on squeezing the legs together helps confirm it.'),
  muscle('adductor-brevis', 'Adductor brevis', 'thigh', 3, 'Body and inferior ramus of the pubis', 'Upper linea aspera', 'Adducts the hip', 'Obturator (L2–L4)', 'The branches of the obturator nerve pass in front of and behind it.'),
  muscle('adductor-magnus', 'Adductor magnus', 'thigh', 3, 'Ischiopubic ramus and ischial tuberosity', 'Linea aspera and the adductor tubercle', 'Adducts the hip; the back part extends it', 'Obturator, and the tibial part of the sciatic', 'Its back part works like a hamstring. The femoral vessels pass through a gap in it to reach the back of the knee.'),
  muscle('iliotibial-tract', 'Iliotibial tract', 'thigh', 1, 'Tensor fasciae latae and gluteus maximus', 'Outer upper tibia (Gerdy’s tubercle)', 'Steadies the outer hip and knee', 'None: it is a band of fascia', 'Pain over the outer knee about 30° into flexion, in a runner or cyclist, suggests iliotibial band syndrome. It hardly stretches, so work on load and hip strength.'),

  // ── Leg ──
  muscle('gastrocnemius', 'Gastrocnemius', 'leg', 1, 'Backs of both femoral condyles', 'Calcaneus, through the Achilles tendon', 'Points the foot down and helps flex the knee', 'Tibial (S1–S2)', 'A sudden "kick" in the calf suggests a strain of the medial head. Test it with the knee straight. Think of DVT when a calf is swollen and warm.'),
  muscle('soleus', 'Soleus', 'leg', 2, 'Back of the upper tibia and fibula', 'Calcaneus, through the Achilles tendon', 'Points the foot down', 'Tibial (S1–S2)', 'Test and train it with the knee bent. It carries most of the calf load in distance running.'),
  muscle('plantaris', 'Plantaris', 'leg', 2, 'Above the lateral femoral condyle', 'Calcaneus, beside the Achilles tendon', 'A weak helper to gastrocnemius', 'Tibial (S1–S2)', 'Small, with a long thin tendon. Some people don’t have one.'),
  muscle('popliteus', 'Popliteus', 'knee', 3, 'Lateral femoral condyle', 'Back of the upper tibia', 'Unlocks the straight knee', 'Tibial (L4–S1)', 'It turns the tibia in (or the femur out when standing) to start bending the knee.'),
  muscle('tibialis-anterior', 'Tibialis anterior', 'leg', 1, 'Outer tibia and interosseous membrane', 'Medial cuneiform and base of the first metatarsal', 'Lifts the foot and turns the sole in', 'Deep fibular (L4–L5)', 'Weakness causes foot drop. Check whether it is the common fibular nerve or the L4–L5 roots.'),
  muscle('tibialis-posterior', 'Tibialis posterior', 'leg', 3, 'Backs of the tibia and fibula and the membrane between them', 'Navicular tuberosity and the midfoot bones', 'Turns the sole in and supports the inner arch', 'Tibial (L4–L5)', 'If a person can’t do a single-leg heel raise and the heel doesn’t turn in, suspect a tibialis posterior tendon problem.'),
  muscle('fibularis-longus', 'Fibularis longus', 'leg', 1, 'Head and upper outer fibula', 'Under the foot to the medial cuneiform and first metatarsal', 'Turns the sole out and helps point the foot down', 'Superficial fibular (L5–S1)', 'Its quick reaction guards against inversion sprains, so train it with balance work after a sprain.'),
  muscle('fibularis-brevis', 'Fibularis brevis', 'leg', 2, 'Lower outer fibula', 'Base of the fifth metatarsal', 'Turns the sole out', 'Superficial fibular (L5–S1)', 'An inversion sprain can pull off a piece of the fifth metatarsal at its attachment. Always press there.'),
  muscle('fibularis-tertius', 'Fibularis tertius', 'leg', 2, 'Lower front of the fibula', 'Base of the fifth metatarsal', 'Lifts the foot and turns the sole out', 'Deep fibular (L5–S1)', 'Absent in some people.'),
  muscle('extensor-digitorum-longus', 'Extensor digitorum longus', 'leg', 1, 'Lateral tibial condyle and front of the fibula', 'Middle and end bones of toes 2 to 5', 'Lifts the toes and the foot', 'Deep fibular (L5–S1)', 'Its four tendons stand out on top of the foot when the toes are lifted.'),
  muscle('extensor-hallucis-longus', 'Extensor hallucis longus', 'leg', 2, 'Middle of the fibula and the interosseous membrane', 'End bone of the big toe', 'Lifts the big toe', 'Deep fibular (L5)', 'The key muscle for testing the L5 root: ask the person to lift the big toe against your finger.'),
  muscle('flexor-digitorum-longus', 'Flexor digitorum longus', 'leg', 3, 'Back of the tibia', 'End bones of toes 2 to 5', 'Curls the toes', 'Tibial (S2–S3)', 'Passes behind the medial malleolus through the tarsal tunnel.'),
  muscle('flexor-hallucis-longus', 'Flexor hallucis longus', 'leg', 3, 'Back of the fibula', 'End bone of the big toe', 'Curls the big toe and pushes off', 'Tibial (S2–S3)', 'Pain behind the inner ankle in a dancer on tiptoe often comes from this tendon.'),
  muscle('achilles-tendon', 'Achilles tendon', 'ankle', 2, 'Gastrocnemius and soleus', 'Back of the calcaneus', 'Passes the calf’s pull to the heel', 'None: it is a tendon', 'If squeezing the calf doesn’t move the foot (Thompson or Simmonds test), suspect a rupture and refer the same day.'),
  muscle('interosseous-membrane', 'Interosseous membrane', 'leg', 3, 'Inner border of the tibia', 'Inner border of the fibula', 'Binds the two bones and gives muscles a surface to pull on', 'None: it is a sheet of fibrous tissue', 'Part of the syndesmosis. A high ankle sprain can tear up into it.'),

  // ── Foot muscles ──
  muscle('extensor-hallucis-brevis', 'Extensor hallucis brevis', 'foot', 2, 'Top of the calcaneus', 'First bone of the big toe', 'Helps lift the big toe', 'Deep fibular (L5–S1)', 'Its swollen belly in front of the outer ankle is sometimes mistaken for a lump after a sprain.'),
  muscle('abductor-hallucis', 'Abductor hallucis', 'foot', 1, 'Inner calcaneus', 'Inner side of the first bone of the big toe', 'Moves the big toe away from the others and supports the arch', 'Medial plantar (S1–S3)', 'The main target of the short-foot exercise.'),
  muscle('flexor-digitorum-brevis', 'Flexor digitorum brevis', 'foot', 1, 'Underside of the calcaneus', 'Middle bones of toes 2 to 5', 'Curls the toes', 'Medial plantar (S1–S3)', 'Lies just above the plantar fascia, so it shares the load in heel pain.'),
  muscle('abductor-digiti-minimi', 'Abductor digiti minimi', 'foot', 1, 'Underside of the calcaneus', 'Little toe', 'Moves the little toe outwards', 'Lateral plantar (S1–S3)', 'Forms the soft outer edge of the foot.'),
  muscle('flexor-hallucis-brevis', 'Flexor hallucis brevis', 'foot', 3, 'Cuboid and lateral cuneiform', 'Both sides of the first bone of the big toe', 'Bends the big toe at its base', 'Medial plantar (S1–S2)', 'The two sesamoid bones sit in its tendons. Pain under the first metatarsal head can be sesamoiditis.'),
  muscle('adductor-hallucis', 'Adductor hallucis', 'foot', 3, 'Metatarsal bases (oblique head) and toe joints 3 to 5 (transverse head)', 'Outer side of the first bone of the big toe', 'Pulls the big toe towards the others', 'Lateral plantar (S2–S3)', 'Its pull adds to the deformity in hallux valgus (bunion).'),
  muscle('flexor-digiti-minimi', 'Flexor digiti minimi brevis', 'foot', 3, 'Base of the fifth metatarsal', 'First bone of the little toe', 'Bends the little toe', 'Lateral plantar (S2–S3)', 'One of the small muscles that steady the outer forefoot.'),
  muscle('lumbricals', 'Lumbricals', 'foot', 2, 'Tendons of flexor digitorum longus', 'Tops of toes 2 to 5', 'Bend the toes at the base and straighten the ends', 'Medial plantar (first) and lateral plantar (the rest)', 'Weakness, as in diabetic neuropathy, contributes to claw toes.'),
  muscle('plantar-interossei', 'Plantar interossei', 'foot', 3, 'Inner sides of metatarsals 3 to 5', 'First bones of the same toes', 'Pull the toes together', 'Lateral plantar (S2–S3)', 'Remember PAD: plantar interossei adduct.'),
  { ...ligament('long-plantar-ligament', 'Long plantar ligament', 'foot', 'Underside of the calcaneus', 'Cuboid and the metatarsal bases', 'Flattening of the outer arch', 'It turns the groove in the cuboid into a tunnel for the fibularis longus tendon.', 'base') },

  // ── Vessels ──
  vessel('femoral-artery', 'Femoral artery', 'thigh', 'Below the inguinal ligament, down the inner thigh, to the back of the knee.', 'Feel its pulse midway between the ASIS and the pubic symphysis.'),
  vessel('femoral-vein', 'Femoral vein', 'thigh', 'Runs with the femoral artery, on its inner side at the groin.', 'A clot here is a deep vein thrombosis, even though older books call it the superficial femoral vein.'),
  vessel('popliteal-artery', 'Popliteal artery', 'knee', 'Deep behind the knee, from the femoral artery to its tibial branches.', 'It can be torn in a knee dislocation. Check the foot pulses, and send the person as an emergency if you suspect one.'),
  vessel('popliteal-vein', 'Popliteal vein', 'knee', 'Behind the knee, just behind the artery.', 'A common site for DVT. Use the Wells score rather than Homans’ sign.'),
  vessel('anterior-tibial-artery', 'Anterior tibial artery', 'leg', 'Through the top of the interosseous membrane, then down the front of the leg.', 'Pain out of proportion, tense swelling and pain on stretching the toes suggest compartment syndrome: an emergency. Pulses can still be present.'),
  vessel('posterior-tibial-artery', 'Posterior tibial artery', 'leg', 'Down the back of the leg, then behind the medial malleolus.', 'Feel its pulse just behind the medial malleolus. Check it in anyone with diabetes or leg pain on walking.'),
  vessel('dorsalis-pedis-artery', 'Dorsalis pedis artery', 'foot', 'On top of the foot, beside the extensor hallucis longus tendon.', 'Absent in some healthy people, so check the posterior tibial pulse too.'),
  vessel('plantar-arteries', 'Plantar arteries', 'foot', 'Two branches of the posterior tibial artery and the arch they form in the sole.', 'Good flow here matters for healing foot ulcers.'),
  vessel('great-saphenous-vein', 'Great saphenous vein', 'leg', 'In front of the medial malleolus, up the inner leg and thigh, to the femoral vein.', 'The usual varicose vein, and often used as a heart bypass graft, so look for the scar.'),
  vessel('small-saphenous-vein', 'Small saphenous vein', 'leg', 'Behind the lateral malleolus and up the back of the calf to the popliteal vein.', 'Runs beside the sural nerve.'),

  // ── Extra pack: ankle ligaments ──
  ligament('atfl', 'Anterior talofibular ligament (ATFL)', 'ankle', 'Front of the lateral malleolus', 'Neck of the talus', 'The talus sliding forward, and inversion with the foot pointed down', 'The ligament most often injured in an ankle sprain. Test it with the anterior drawer, which is more reliable 4 to 5 days after the injury.'),
  ligament('cfl', 'Calcaneofibular ligament (CFL)', 'ankle', 'Tip of the lateral malleolus', 'Outer side of the calcaneus', 'Inversion with the ankle at a right angle or lifted', 'Usually injured after the ATFL in a worse sprain. Test it with the talar tilt.'),
  ligament('ptfl', 'Posterior talofibular ligament (PTFL)', 'ankle', 'Inner back of the lateral malleolus', 'Back of the talus', 'The talus moving backwards', 'The strongest of the three outer ligaments and rarely injured on its own.'),
  ligament('deltoid-ligament', 'Deltoid ligament', 'ankle', 'Medial malleolus', 'Talus, calcaneus and navicular', 'Eversion', 'It is strong, so an eversion injury often breaks a bone instead. Check the whole length of the fibula.'),
  ligament('aitfl', 'Anterior tibiofibular ligament (AITFL)', 'ankle', 'Front of the lower tibia', 'Front of the lower fibula', 'The tibia and fibula spreading apart', 'Injured in a high ankle sprain. Pain on turning the foot out, or on squeezing the calf, points to it, and recovery is slower.'),
  ligament('pitfl', 'Posterior tibiofibular ligament (PITFL)', 'ankle', 'Back of the lower tibia', 'Back of the lower fibula', 'The tibia and fibula spreading apart', 'The strongest of the syndesmosis ligaments.'),
  ligament('spring-ligament', 'Spring ligament', 'foot', 'Sustentaculum tali of the calcaneus', 'Navicular', 'The head of the talus dropping and the inner arch flattening', 'Works with tibialis posterior. Both can fail in an adult flat foot.'),
  // Knee
  ligament('acl', 'Anterior cruciate ligament (ACL)', 'knee', 'Front of the tibia, between the plateaus', 'Inner side of the lateral femoral condyle', 'The tibia sliding forward and turning in', 'A pop, swelling within a few hours and giving way after a twist or landing suggest a tear. The Lachman test is the most accurate one at the bedside.'),
  ligament('pcl', 'Posterior cruciate ligament (PCL)', 'knee', 'Back of the tibia, between the plateaus', 'Outer side of the medial femoral condyle', 'The tibia sliding backwards', 'Injured by a blow to the front of a bent knee, such as on a dashboard. Look for the tibia sagging back.'),
  ligament('mcl', 'Medial collateral ligament (MCL)', 'knee', 'Medial femoral epicondyle', 'Inner tibia, well below the joint line', 'The knee being pushed inwards (valgus)', 'Test it at 30° of flexion. If the knee also opens when straight, other ligaments may be torn. Most heal without surgery.'),
  ligament('lcl', 'Lateral collateral ligament (LCL)', 'knee', 'Lateral femoral epicondyle', 'Head of the fibula', 'The knee being pushed outwards (varus)', 'Feel it as a cord with the leg crossed in a figure four. It isn’t attached to the lateral meniscus.'),
  ligament('patellar-ligament', 'Patellar ligament', 'knee', 'Lower tip of the patella', 'Tibial tuberosity', 'It passes the pull of the quadriceps to the tibia', 'Pain at the lower tip of the patella with jumping suggests patellar tendinopathy (jumper’s knee). It responds to gradual loading.', 'base'),
  { ...ligament('medial-meniscus', 'Medial meniscus', 'knee', 'C-shaped, on the medial tibial plateau', 'Attached to the capsule and the MCL', 'It spreads load and helps steady the knee', 'Less mobile than the lateral one, so it tears more often. A knee that is locked and won’t straighten needs an urgent opinion.'), kind: 'cartilage', facts: [['Shape', 'A wide C on the medial tibial plateau, attached to the capsule and the MCL'], ['Does', 'Spreads load and helps steady the knee']] },
  { ...ligament('lateral-meniscus', 'Lateral meniscus', 'knee', '', '', '', 'More mobile than the medial one. It is often torn at the same time as the ACL.'), kind: 'cartilage', facts: [['Shape', 'Almost a full circle on the lateral tibial plateau'], ['Does', 'Spreads load and helps steady the knee']] },
  // Nerves
  nerve('sciatic-nerve', 'Sciatic nerve', 'thigh', 'L4–S3', 'Out of the pelvis below piriformis, down the back of the thigh, dividing above the knee', 'Hamstrings, and everything below the knee through its branches', 'Leg pain worse than back pain, with a positive straight leg raise, suggests nerve root irritation. Numbness around the saddle or bladder changes are an emergency.'),
  nerve('tibial-nerve', 'Tibial nerve', 'leg', 'L4–S3', 'Through the back of the knee and calf, then behind the medial malleolus', 'Calf muscles and the sole of the foot', 'Burning in the sole with tapping pain behind the medial malleolus suggests tarsal tunnel syndrome.'),
  nerve('common-fibular-nerve', 'Common fibular nerve', 'knee', 'L4–S2', 'Around the neck of the fibula, just under the skin', 'The muscles that lift the foot and turn the sole out, through its two branches', 'Easily pressed by a cast, leg crossing or bed rails. Foot drop with normal inversion points here rather than to L5.'),
  nerve('femoral-nerve', 'Femoral nerve', 'hip', 'L2–L4', 'Under the inguinal ligament, outside the femoral artery', 'Quadriceps and sartorius, and the skin of the front of the thigh', 'A weak knee extension and a reduced knee jerk point to this nerve or the L3–L4 roots.'),
]

// ═════════════════════════════════════════════════════════════════════════════
// Spine, ribs and pelvis
// ═════════════════════════════════════════════════════════════════════════════
const SPINE: Structure[] = [
  bone('thoracic-vertebrae', 'Thoracic vertebrae (T1–T12)', 'ribs', 'Twelve vertebrae, each carrying a pair of ribs. Their long spinous processes slope down.', 'Sudden mid-back pain after a minor fall in an older person, or in someone on long-term steroids, may be a vertebral fracture. Arrange imaging.', ['chest']),
  bone('rib-1', 'First rib', 'ribs', 'The short, flat top rib, under the clavicle.', 'The subclavian artery and the lower trunk of the brachial plexus cross it. Arm tingling with the arms raised can come from this space.', ['chest', 'neck']),
  bone('ribs-true', 'Ribs 2 to 7', 'ribs', 'Each joins the sternum through its own costal cartilage.', 'Pain on springing the chest after a blow suggests a rib fracture. Breathlessness with it needs urgent care: think of a collapsed lung.', ['chest']),
  bone('ribs-false', 'Ribs 8 to 10', 'ribs', 'Their cartilages join the one above instead of reaching the sternum.', 'The lower ribs cover the liver on the right and the spleen on the left, so a hard blow here can injure them.', ['chest']),
  bone('ribs-floating', 'Floating ribs (11 and 12)', 'ribs', 'Short ribs with no attachment at the front.', 'The kidneys lie near them. Flank pain with fever or blood in the urine is not a muscle problem: refer.', ['chest']),
  bone('manubrium', 'Manubrium', 'ribs', 'The top part of the sternum. It meets the clavicles and the first ribs.', 'The ridge where it meets the body (the sternal angle) marks the second rib, which is where you start counting.', ['chest', 'neck']),
  bone('sternum-body', 'Body of the sternum', 'ribs', 'The long middle part of the breastbone.', 'After heart surgery through the sternum, follow the surgeon’s precautions on lifting and pushing while it heals.', ['chest']),
  bone('xiphoid-process', 'Xiphoid process', 'ribs', 'The small tip at the bottom of the sternum.', 'People sometimes find it and worry about a lump. It is normal, but check any lump that is new or growing.', ['chest']),
  bone('vertebra-l1', 'L1 vertebra', 'low-back', 'The first lumbar vertebra. In most adults the spinal cord ends at about this level.', 'With T12, it is the most common place for an osteoporotic or compression fracture.'),
  bone('vertebra-l2', 'L2 vertebra', 'low-back', 'The second lumbar vertebra.', 'L2 is tested with hip flexion and with feeling over the front of the upper thigh.'),
  bone('vertebra-l3', 'L3 vertebra', 'low-back', 'The middle lumbar vertebra, at the top of the normal inward curve.', 'L3 is tested with knee extension and with feeling on the inner side of the knee area.'),
  bone('vertebra-l4', 'L4 vertebra', 'low-back', 'Roughly level with the tops of the iliac crests.', 'The line between the iliac crests gives you a starting point for counting levels. Treat it as a guide: it varies from person to person.'),
  bone('vertebra-l5', 'L5 vertebra', 'low-back', 'The lowest lumbar vertebra. It is wedge-shaped and sits on the sloping sacrum.', 'The usual level for a stress fracture of the pars. Think of it in a young bowler or gymnast with back pain on extension.'),
  disc('thoracic-discs', 'Thoracic discs', 'ribs', 'Thin discs between the thoracic vertebrae.', 'A disc problem here is uncommon, but it can press on the spinal cord. Unsteady walking or brisk reflexes need urgent referral.', ['chest']),
  disc('discs-l1-l4', 'Discs L1–L2 to L3–L4', 'low-back', 'A tough outer ring around a softer centre, between each pair of vertebrae.', 'Disc bulges are common on scans of people with no pain, so treat the person and not the picture.'),
  disc('disc-l4-l5', 'L4–L5 disc', 'low-back', 'The disc between the fourth and fifth lumbar vertebrae.', 'A herniation here usually presses on the L5 root: weak big toe extension and altered feeling on the top of the foot.'),
  disc('disc-l5-s1', 'L5–S1 disc', 'low-back', 'The lowest disc, between L5 and the sacrum.', 'A herniation here usually presses on the S1 root: weak single-leg heel raises, a reduced ankle jerk and altered feeling along the outer foot.'),
  disc('costal-cartilages', 'Costal cartilages', 'ribs', 'Bars of cartilage that join the upper seven ribs to the sternum.', 'Tenderness here can be costochondritis, but only after the heart and lungs have been considered.', ['chest']),

  muscle('external-oblique', 'External oblique', 'belly', 1, 'Outer surfaces of ribs 5 to 12', 'Linea alba, pubis and front of the iliac crest', 'Bends the trunk forward and sideways, and turns it to the opposite side', 'T7–T12', 'Works with the internal oblique of the other side to rotate the trunk, as in throwing.'),
  muscle('iliocostalis-lumborum', 'Iliocostalis lumborum', 'low-back', 2, 'Sacrum, iliac crest and thoracolumbar fascia', 'Angles of the lower ribs', 'Extends the spine and bends it to the same side', 'Back branches of the spinal nerves', 'The outermost of the erector spinae. It controls the trunk as you lower into a bend.'),
  muscle('iliocostalis-thoracis', 'Iliocostalis thoracis', 'ribs', 2, 'Angles of the lower six ribs', 'Angles of the upper six ribs', 'Extends the thoracic spine and bends it to the same side', 'Back branches of the spinal nerves', 'Its upper fibres are easily mistaken for the rhomboids when you palpate.'),
  muscle('longissimus-thoracis', 'Longissimus thoracis', 'low-back', 2, 'Sacrum, iliac crest and lumbar vertebrae', 'Transverse processes of the thoracic vertebrae and the ribs beside them', 'Extends the spine and bends it to the same side', 'Back branches of the spinal nerves', 'The largest of the erector spinae. Loaded hip hinges and back extensions train it well.'),
  muscle('spinalis-thoracis', 'Spinalis thoracis', 'ribs', 2, 'Spinous processes of T11 to L2', 'Spinous processes of the upper thoracic vertebrae', 'Extends the thoracic spine', 'Back branches of the spinal nerves', 'The innermost of the erector spinae, right beside the spinous processes.'),
  muscle('semispinalis-thoracis', 'Semispinalis thoracis', 'ribs', 3, 'Transverse processes of T6 to T10', 'Spinous processes of C6 to T4', 'Extends the upper back and turns it to the opposite side', 'Back branches of the spinal nerves', 'Lies under the erector spinae and helps hold the upper back upright.'),
  muscle('rotatores', 'Rotatores', 'low-back', 3, 'Transverse process of one vertebra', 'Base of the spinous process one or two levels above', 'Helps steady and turn neighbouring vertebrae', 'Back branches of the spinal nerves', 'Tiny muscles packed with position sensors, so they may matter more for feedback than for force.'),
  muscle('interspinales-lumborum', 'Interspinales lumborum', 'low-back', 3, 'Spinous process of one lumbar vertebra', 'Spinous process of the next', 'Help extend the lumbar spine', 'Back branches of the spinal nerves', 'Small pairs on each side of the interspinous ligament.'),
  muscle('intertransversarii-lumborum', 'Intertransversarii lumborum', 'low-back', 3, 'Transverse process of one lumbar vertebra', 'Transverse process of the next', 'Help bend the spine to the same side and steady it', 'Front and back branches of the spinal nerves', 'Too small to move the spine much alone. They probably help sense its position.'),
  muscle('serratus-posterior-superior', 'Serratus posterior superior', 'ribs', 2, 'Spinous processes of C7 to T3', 'Ribs 2 to 5', 'May lift the upper ribs', 'T2–T5', 'Lies under the rhomboids, so an ache here is hard to tell from theirs.'),
  muscle('serratus-posterior-inferior', 'Serratus posterior inferior', 'low-back', 2, 'Spinous processes of T11 to L2', 'Ribs 9 to 12', 'May draw the lower ribs down', 'T9–T12', 'A thin sheet under latissimus dorsi. It can ache after a twisting strain.'),
  muscle('levatores-costarum', 'Levatores costarum', 'ribs', 3, 'Transverse processes of C7 to T11', 'The rib below', 'Help lift the ribs', 'Back branches of the spinal nerves', 'Small fans beside the thoracic spine, close to the joints between ribs and vertebrae.'),
  muscle('external-intercostals', 'External intercostals', 'ribs', 2, 'Lower edge of a rib', 'Upper edge of the rib below', 'Lift the ribs when breathing in', 'Intercostal nerves', 'Overuse from a long bout of coughing makes breathing in sore. Ask how long the cough has lasted.'),
  muscle('internal-intercostals', 'Internal intercostals', 'ribs', 3, 'Floor of the groove under a rib', 'Upper edge of the rib below', 'Draw the ribs down when breathing out with force', 'Intercostal nerves', 'The nerve and vessels run in the groove under each rib, which is why shingles pain follows a rib.'),
  muscle('transversus-thoracis', 'Transversus thoracis', 'ribs', 3, 'Inside of the lower sternum', 'Inside of costal cartilages 2 to 6', 'Draws the cartilages down when breathing out', 'Intercostal nerves', 'Lies inside the chest wall, so it cannot be felt from outside.'),
  muscle('diaphragm', 'Diaphragm', 'ribs', 3, 'Xiphoid process, lower ribs and upper lumbar vertebrae', 'Central tendon', 'The main muscle of breathing in', 'Phrenic (C3–C5)', '“C3, 4, 5 keep the diaphragm alive”: a cord injury above C3 usually means the person cannot breathe unaided.'),
  muscle('levator-ani', 'Levator ani', 'pelvis', 3, 'Inside of the pubis and the side wall of the pelvis', 'Perineal body, coccyx and the line joining them', 'Supports the pelvic organs and helps control bladder and bowel', 'S3–S4 and the pudendal nerve', 'The heart of pelvic floor training. Teach a squeeze and lift without holding the breath, and a full let-go.'),
  muscle('coccygeus', 'Coccygeus', 'pelvis', 3, 'Ischial spine', 'Side of the lower sacrum and coccyx', 'Supports the pelvic floor and draws the coccyx forward', 'S4–S5', 'Can be tender in people with tailbone pain, especially after a fall or childbirth.'),
  vessel('aorta', 'Aorta (thoracic and abdominal)', 'belly', 'Runs down in front of the spine and divides into the common iliac arteries at about L4.', 'Back or flank pain with a pulsing mass in the abdomen in an older person may be an aneurysm. Call an ambulance.'),
  vessel('inferior-vena-cava', 'Inferior vena cava', 'belly', 'Runs up the right side of the spine, beside the aorta, to the heart.', 'In late pregnancy, lying flat can press on it and cause dizziness. Use side-lying or a wedge.'),

  // Z-Anatomy
  muscle('rectus-abdominis', 'Rectus abdominis', 'belly', 2, 'Pubic crest and symphysis', 'Costal cartilages 5 to 7 and the xiphoid process', 'Bends the trunk forward', 'T7–T12', 'A widened gap between the two sides (diastasis) is common after pregnancy. Check for doming when the head lifts.', 'extra'),
  muscle('internal-oblique', 'Internal oblique', 'belly', 2, 'Iliac crest, inguinal ligament and thoracolumbar fascia', 'Lower ribs and linea alba', 'Bends the trunk and turns it to the same side', 'T7–L1', 'Side strains in fast bowlers often involve this muscle on the non-bowling side.', 'extra'),
  muscle('transversus-abdominis', 'Transversus abdominis', 'belly', 3, 'Lower ribs, thoracolumbar fascia and iliac crest', 'Linea alba and pubis', 'Draws the abdominal wall in and supports the contents', 'T7–L1', 'Exercise helps back pain, but training this muscle alone has not been shown to beat other exercise.', 'extra'),
  muscle('quadratus-lumborum', 'Quadratus lumborum', 'low-back', 3, 'Iliac crest and iliolumbar ligament', 'Rib 12 and lumbar transverse processes', 'Bends the trunk to the side and steadies the last rib', 'T12–L4', 'Side planks load it well without much load on the spine.', 'extra'),
  muscle('multifidus', 'Multifidus', 'low-back', 3, 'Sacrum and transverse processes', 'Spinous processes two to four levels above', 'Extends and steadies the spine', 'Back branches of the spinal nerves', 'Often smaller and more fatty in people with long-term back pain. Progressive loading is the way to train it.', 'extra'),
  ligament('anterior-longitudinal-ligament', 'Anterior longitudinal ligament', 'low-back', 'Fronts of the vertebral bodies, from the neck', 'Front of the sacrum', 'Too much extension', 'Can be injured in whiplash as the neck is thrown backwards.'),
  ligament('posterior-longitudinal-ligament', 'Posterior longitudinal ligament', 'low-back', 'Backs of the vertebral bodies, inside the spinal canal', 'Sacrum', 'Too much flexion', 'It is narrow in the lumbar region, so discs tend to herniate to one side of it.'),
  ligament('ligamenta-flava', 'Ligamenta flava', 'low-back', 'Lamina of one vertebra', 'Lamina of the next', 'Too much flexion; stretchy, so they help you straighten up', 'They thicken with age and can narrow the canal. Leg pain when walking that eases on sitting or leaning forward suggests stenosis.'),
  ligament('interspinous-ligaments', 'Interspinous and supraspinous ligaments', 'low-back', 'Spinous process of one vertebra', 'Spinous process of the next', 'Too much flexion', 'Among the first ligaments to be strained in a forced forward bend.'),
  ligament('iliolumbar-ligament', 'Iliolumbar ligament', 'pelvis', 'Transverse process of L5', 'Iliac crest', 'L5 sliding forward on the sacrum', 'Helps keep L5 steady on its slope.'),
  ligament('sacrotuberous-ligament', 'Sacrotuberous ligament', 'pelvis', 'Sacrum and back of the ilium', 'Ischial tuberosity', 'The top of the sacrum tipping forward', 'Continuous with some hamstring fibres in many people.'),
  ligament('sacrospinous-ligament', 'Sacrospinous ligament', 'pelvis', 'Side of the sacrum and coccyx', 'Ischial spine', 'The top of the sacrum tipping forward', 'The pudendal nerve passes close to it, which matters in some pelvic pain.'),
  nerve('spinal-cord', 'Spinal cord', 'ribs', 'Gives off 31 pairs of spinal nerves', 'From the base of the skull to about L1 or L2', 'The trunk and limbs', 'Clumsy hands, unsteady walking and brisk reflexes suggest the cord is being pressed on. Refer urgently.'),
  nerve('cauda-equina', 'Cauda equina', 'low-back', 'Roots from L2 down', 'Runs down the canal below the end of the cord', 'The legs, bladder, bowel and saddle area', 'New bladder or bowel trouble, saddle numbness or weakness in both legs is an emergency. Send the person to hospital the same day.'),
]

// ═════════════════════════════════════════════════════════════════════════════
// Shoulder and upper arm
// ═════════════════════════════════════════════════════════════════════════════
const SHOULDER: Structure[] = [
  bone('clavicle', 'Clavicle', 'shoulder', 'The collarbone, the only bony link between the arm and the trunk.', 'Usually breaks in its middle third after a fall on the shoulder. Check feeling and pulses in the arm.', ['neck']),
  bone('scapula', 'Scapula', 'shoulder-blade', 'The shoulder blade. Its glenoid forms the shallow socket of the shoulder.', 'It should turn up as the arm is raised. An edge that sticks out can mean weakness of serratus anterior or trapezius.'),
  bone('humerus', 'Humerus', 'upper-arm', 'The upper arm bone, from the shoulder to the elbow.', 'The radial nerve winds round its shaft, so test wrist extension after any shaft fracture.', ['elbow']),

  muscle('trapezius', 'Trapezius', 'shoulder-blade', 1, 'Skull, nuchal ligament and spinous processes of C7 to T12', 'Clavicle, acromion and spine of the scapula', 'Lifts, draws back and turns up the scapula', 'Accessory (XI), with C3–C4', 'After neck surgery, trouble shrugging or raising the arm sideways may mean an accessory nerve injury.', 'base', ['ribs', 'neck']),
  muscle('deltoid', 'Deltoid', 'shoulder', 1, 'Clavicle, acromion and spine of the scapula', 'Deltoid tuberosity of the humerus', 'Abducts the arm; the front flexes it and the back extends it', 'Axillary (C5–C6)', 'After a dislocated shoulder, test deltoid and feeling over its lower half: both belong to the axillary nerve.'),
  muscle('pectoralis-major', 'Pectoralis major', 'chest', 1, 'Clavicle, sternum and upper costal cartilages', 'Outer lip of the groove for the biceps tendon', 'Adducts and turns in the arm; the upper part flexes it', 'Medial and lateral pectoral (C5–T1)', 'A tear usually happens on the way down in a bench press, with bruising and a lost fold at the front of the armpit.'),
  muscle('pectoralis-minor', 'Pectoralis minor', 'chest', 2, 'Ribs 3 to 5', 'Coracoid process of the scapula', 'Tips the scapula forward and down', 'Medial and lateral pectoral (C8–T1)', 'The nerves and vessels to the arm run beneath it. Tightness can hold the scapula tipped forward.'),
  muscle('subclavius', 'Subclavius', 'chest', 3, 'First rib', 'Under surface of the clavicle', 'Steadies the clavicle', 'Nerve to subclavius (C5–C6)', 'Cushions the vessels and nerves beneath when the clavicle breaks.'),
  muscle('serratus-anterior', 'Serratus anterior', 'chest', 2, 'Ribs 1 to 8 or 9', 'Inner edge of the scapula, on its front surface', 'Draws the scapula forward and turns it up', 'Long thoracic (C5–C7)', 'Weakness makes the scapula wing when pushing against a wall. Push-ups with an extra push at the top train it.'),
  muscle('levator-scapulae', 'Levator scapulae', 'shoulder-blade', 2, 'Transverse processes of C1 to C4', 'Upper inner edge of the scapula', 'Lifts the scapula and turns it down', 'C3–C4 and dorsal scapular (C5)', 'A usual sore spot with neck pain, at the top inner corner of the scapula.', 'base', ['neck']),
  muscle('rhomboid-major', 'Rhomboid major', 'shoulder-blade', 2, 'Spinous processes of T2 to T5', 'Inner edge of the scapula', 'Draws the scapula back', 'Dorsal scapular (C4–C5)', 'Pain between the shoulder blades is often referred from the neck, so examine the neck as well.', 'base', ['ribs']),
  muscle('rhomboid-minor', 'Rhomboid minor', 'shoulder-blade', 2, 'Spinous processes of C7 and T1', 'Inner edge of the scapula, at the root of its spine', 'Draws the scapula back', 'Dorsal scapular (C4–C5)', 'Works with rhomboid major in rowing movements.', 'base', ['ribs']),
  muscle('supraspinatus', 'Supraspinatus', 'shoulder-blade', 2, 'Hollow above the spine of the scapula', 'Top of the greater tubercle', 'Helps abduct the arm and centres the head of the humerus', 'Suprascapular (C5–C6)', 'The rotator cuff tendon that tears most often. Many people over 60 have a tear with no pain.'),
  muscle('infraspinatus', 'Infraspinatus', 'shoulder-blade', 2, 'Hollow below the spine of the scapula', 'Greater tubercle, behind supraspinatus', 'Turns out the arm', 'Suprascapular (C5–C6)', 'If the arm swings back in when you let go of it in full outward rotation (lag sign), suspect a large tear.'),
  muscle('teres-minor', 'Teres minor', 'shoulder-blade', 2, 'Outer edge of the scapula', 'Lowest part of the greater tubercle', 'Turns out the arm', 'Axillary (C5–C6)', 'With infraspinatus, it slows the arm after a throw.'),
  muscle('subscapularis', 'Subscapularis', 'shoulder-blade', 3, 'Front surface of the scapula', 'Lesser tubercle', 'Turns in the arm', 'Upper and lower subscapular (C5–C6)', 'The only rotator cuff muscle on the front. Test it with the lift-off or belly press.'),
  muscle('teres-major', 'Teres major', 'shoulder-blade', 2, 'Lower corner of the scapula', 'Inner lip of the groove for the biceps tendon', 'Extends, adducts and turns in the arm', 'Lower subscapular (C5–C6)', 'Helps latissimus dorsi. It is not part of the rotator cuff.'),
  muscle('biceps-brachii', 'Biceps brachii', 'upper-arm', 1, 'Long head: top of the glenoid. Short head: coracoid process', 'Radial tuberosity and the fascia of the forearm', 'Turns the palm up and bends the elbow', 'Musculocutaneous (C5–C6)', 'A new bulge low in the arm with little weakness suggests a torn long head. A tear at the elbow needs an early surgical opinion.', 'base', ['elbow']),
  muscle('coracobrachialis', 'Coracobrachialis', 'upper-arm', 3, 'Coracoid process', 'Middle of the inner humerus', 'Flexes and adducts the arm', 'Musculocutaneous (C5–C7)', 'The musculocutaneous nerve usually runs through it.'),
  muscle('brachialis', 'Brachialis', 'upper-arm', 3, 'Lower half of the front of the humerus', 'Coronoid process and tuberosity of the ulna', 'Bends the elbow in any forearm position', 'Musculocutaneous (C5–C6), part radial', 'The strongest elbow flexor. Heavy bruising here after an elbow injury can turn to bone, so avoid forced stretching.', 'base', ['elbow']),
  muscle('triceps-brachii', 'Triceps brachii', 'upper-arm', 1, 'Long head: below the glenoid. Other heads: back of the humerus', 'Olecranon of the ulna', 'Straightens the elbow', 'Radial (C6–C8)', 'Its reflex mainly tests C7, which is also the root most often affected in the neck.', 'base', ['elbow']),
  vessel('subclavian-artery', 'Subclavian artery (right)', 'chest', 'Arches over the first rib, behind the clavicle, and becomes the axillary artery.', 'It can be squeezed between the scalenes or under the clavicle. A cold, pale hand with arm use needs a vascular opinion.'),
  vessel('axillary-artery', 'Axillary artery', 'shoulder', 'Runs through the armpit, with the cords of the brachial plexus around it.', 'Poorly fitted crutches that press in the armpit can harm the vessels and nerves here. Weight goes through the hands.'),
  vessel('axillary-vein', 'Axillary vein', 'shoulder', 'Runs on the inner side of the axillary artery.', 'A suddenly swollen, blue, heavy arm may be a clot, sometimes after hard overhead effort. Refer the same day.'),
  vessel('brachial-artery', 'Brachial artery', 'upper-arm', 'Runs down the inner arm and divides at the elbow into the radial and ulnar arteries.', 'You listen over it when you take a blood pressure. Check the pulse after an elbow dislocation.', ['elbow']),
  vessel('cephalic-vein', 'Cephalic vein', 'upper-arm', 'Runs up the outer arm and dips in between deltoid and pectoralis major.', 'Often visible in lean people. It marks the gap between deltoid and pectoralis major.', ['forearm']),

  // Z-Anatomy
  muscle('latissimus-dorsi', 'Latissimus dorsi', 'shoulder-blade', 1, 'Spinous processes of T7 to L5, sacrum, iliac crest and lower ribs', 'Floor of the groove for the biceps tendon', 'Extends, adducts and turns in the arm', 'Thoracodorsal (C6–C8)', 'Key for pull-ups, crutch walking and wheelchair transfers. Tightness limits reaching overhead.', 'extra', ['low-back']),
  ligament('glenoid-labrum', 'Glenoid labrum', 'shoulder', 'Rim of the glenoid', 'Blends with the capsule and the long head of biceps', 'The head of the humerus slipping; it deepens the socket', 'A front dislocation often tears its lower front edge (Bankart lesion), which makes another dislocation more likely.'),
  ligament('coracoacromial-ligament', 'Coracoacromial ligament', 'shoulder', 'Coracoid process', 'Acromion', 'The head of the humerus riding up', 'Forms the roof over the rotator cuff with the acromion.'),
  ligament('acromioclavicular-ligament', 'Acromioclavicular ligament', 'shoulder', 'Acromion', 'Outer end of the clavicle', 'The clavicle sliding backwards on the acromion', 'Torn first when someone falls on the point of the shoulder. Pain on reaching across the body points here.'),
  ligament('coracoclavicular-ligament', 'Coracoclavicular ligament', 'shoulder', 'Coracoid process', 'Under surface of the clavicle', 'The clavicle riding up', 'If it tears as well, the end of the clavicle stands up in a visible step.'),
  ligament('coracohumeral-ligament', 'Coracohumeral ligament', 'shoulder', 'Coracoid process', 'Greater and lesser tubercles', 'The arm dropping and turning out', 'Thickens in frozen shoulder, where outward rotation is usually lost the most.'),
  ligament('glenohumeral-ligaments', 'Glenohumeral ligaments', 'shoulder', 'Front rim of the glenoid', 'Neck of the humerus', 'The head of the humerus slipping forwards', 'The lower one holds most when the arm is up and turned out, which is the apprehension test position.'),
  nerve('brachial-plexus', 'Brachial plexus', 'shoulder', 'C5–T1', 'Between the scalenes, over the first rib and into the armpit', 'The whole arm', 'A hard blow that forces the neck and shoulder apart can stretch it. Burning down one arm that does not clear needs assessment.', ['neck']),
  nerve('axillary-nerve', 'Axillary nerve', 'shoulder', 'C5–C6', 'Winds round the neck of the humerus', 'Deltoid and teres minor; skin over the lower deltoid', 'At risk in shoulder dislocation and in fractures of the neck of the humerus.'),
  nerve('suprascapular-nerve', 'Suprascapular nerve', 'shoulder-blade', 'C5–C6', 'Passes through the notch at the top of the scapula', 'Supraspinatus and infraspinatus', 'Painless wasting below the spine of the scapula in an overhead athlete can mean it is trapped.'),
  nerve('long-thoracic-nerve', 'Long thoracic nerve', 'chest', 'C5–C7', 'Runs down the side of the chest on serratus anterior', 'Serratus anterior', 'Injury causes winging of the scapula. Many recover over months.'),
  nerve('musculocutaneous-nerve', 'Musculocutaneous nerve', 'upper-arm', 'C5–C7', 'Passes through coracobrachialis, then between biceps and brachialis', 'Front of the arm; skin of the outer forearm', 'Loss weakens elbow bending and turning the palm up.'),
]

// ═════════════════════════════════════════════════════════════════════════════
// Elbow, wrist and hand
// ═════════════════════════════════════════════════════════════════════════════
const ARM: Structure[] = [
  bone('radius', 'Radius', 'forearm', 'The forearm bone on the thumb side. It turns around the ulna.', 'The usual break when someone falls on an outstretched hand. In an older person, ask about bone health and falls too.'),
  bone('ulna', 'Ulna', 'forearm', 'The forearm bone on the little finger side. Its olecranon is the point of the elbow.', 'If the elbow cannot be fully straightened after an injury, an X-ray is usually needed.'),
  bone('scaphoid', 'Scaphoid', 'wrist', 'The boat-shaped wrist bone below the thumb.', 'Tenderness in the hollow beside the thumb tendons after a fall: treat as a fracture even if the first X-ray is clear, as its blood supply is poor.'),
  bone('lunate', 'Lunate', 'wrist', 'The middle bone of the first row, resting on the radius.', 'The wrist bone that dislocates most often. It can press on the median nerve.'),
  bone('triquetrum', 'Triquetrum', 'wrist', 'On the little finger side of the first row, under the pisiform.', 'Pain on the back of the wrist after a fall may be a small chip fracture here.'),
  bone('pisiform', 'Pisiform', 'wrist', 'A pea-shaped bone inside the tendon of flexor carpi ulnaris.', 'With the hook of the hamate, it marks the tunnel where the ulnar nerve enters the hand.'),
  bone('trapezium', 'Trapezium', 'wrist', 'Carries the thumb on a saddle-shaped joint.', 'Pain at the base of the thumb when gripping or opening jars suggests arthritis here.'),
  bone('trapezoid', 'Trapezoid', 'wrist', 'A small wedge behind the second metacarpal.', 'Well protected, so it rarely breaks.'),
  bone('capitate', 'Capitate', 'wrist', 'The largest wrist bone, in the centre.', 'In line with the third metacarpal, and close to the centre of wrist movement.'),
  bone('hamate', 'Hamate', 'wrist', 'Has a hook you can feel in the heel of the hand.', 'The hook can break in golf, tennis or cricket. Ordinary X-rays often miss it.'),
  bone('metacarpal-1', 'First metacarpal', 'hand', 'The short, mobile metacarpal of the thumb.', 'A fracture into its base joint is unstable and needs a specialist opinion.'),
  bone('metacarpal-2', 'Second metacarpal', 'hand', 'Held firmly at its base, behind the index finger.', 'With the third, it forms the steady centre of the hand.'),
  bone('metacarpal-3', 'Third metacarpal', 'hand', 'Behind the middle finger.', 'Fingers spread away from and close towards this line.'),
  bone('metacarpal-4', 'Fourth metacarpal', 'hand', 'Behind the ring finger, and slightly mobile at its base.', 'When the fist closes, check that the finger does not cross its neighbour: that means a rotated fracture.'),
  bone('metacarpal-5', 'Fifth metacarpal', 'hand', 'Behind the little finger, and the most mobile after the thumb.', 'Its neck breaks when a clenched fist hits something hard (boxer’s fracture). A cut over the knuckle may be a tooth wound: refer.'),
  bone('thumb-phalanges', 'Thumb bones (phalanges)', 'hand', 'Two bones: proximal and distal.', 'The thumb carries a large share of hand function, so protect its movement after any injury.'),
  bone('finger-phalanges', 'Finger bones (phalanges)', 'hand', 'Three in each finger: proximal, middle and distal.', 'A fingertip that cannot be straightened after a knock is a mallet finger. It needs a splint worn without a break for weeks.'),

  muscle('brachioradialis', 'Brachioradialis', 'forearm', 1, 'Ridge above the lateral epicondyle', 'Lower end of the radius', 'Bends the elbow, best with the thumb up', 'Radial (C5–C6)', 'Its reflex tests C6. Ask for the elbow to bend with the thumb up and you will see it stand out.'),
  muscle('anconeus', 'Anconeus', 'elbow', 2, 'Lateral epicondyle', 'Outer side of the olecranon', 'Helps straighten and steady the elbow', 'Radial (C7–C8)', 'A small landmark when you look for swelling in the elbow joint.'),
  muscle('supinator', 'Supinator', 'forearm', 3, 'Lateral epicondyle and upper ulna', 'Outer side of the upper radius', 'Turns the palm up', 'Deep branch of radial (C6–C7)', 'The deep branch of the radial nerve passes through it and can be squeezed there.'),
  muscle('pronator-teres', 'Pronator teres', 'forearm', 1, 'Medial epicondyle and coronoid process', 'Middle of the outer radius', 'Turns the palm down and helps bend the elbow', 'Median (C6–C7)', 'The median nerve passes between its two heads and can be squeezed there.'),
  muscle('pronator-quadratus', 'Pronator quadratus', 'wrist', 3, 'Lower front of the ulna', 'Lower front of the radius', 'Turns the palm down', 'Anterior interosseous, from median (C8–T1)', 'Test it with the elbow bent, which takes pronator teres out of the movement.'),
  muscle('flexor-carpi-radialis', 'Flexor carpi radialis', 'forearm', 1, 'Medial epicondyle', 'Base of the second metacarpal', 'Bends the wrist and tilts it to the thumb side', 'Median (C6–C7)', 'Feel for the radial pulse just to the thumb side of its tendon.'),
  muscle('palmaris-longus', 'Palmaris longus', 'forearm', 1, 'Medial epicondyle', 'Palmar aponeurosis', 'Helps bend the wrist', 'Median (C7–C8)', 'Missing in some people with no loss of function, so surgeons often use it as a graft.'),
  muscle('flexor-carpi-ulnaris', 'Flexor carpi ulnaris', 'forearm', 1, 'Medial epicondyle and olecranon', 'Pisiform, hamate and fifth metacarpal', 'Bends the wrist and tilts it to the little finger side', 'Ulnar (C7–T1)', 'The ulnar nerve passes between its two heads at the elbow (cubital tunnel).'),
  muscle('flexor-digitorum-superficialis', 'Flexor digitorum superficialis', 'forearm', 2, 'Medial epicondyle, ulna and radius', 'Middle phalanges of the fingers', 'Bends the middle finger joints', 'Median (C8–T1)', 'Test one finger at a time while you hold the others straight.'),
  muscle('flexor-digitorum-profundus', 'Flexor digitorum profundus', 'forearm', 3, 'Front of the ulna and the membrane beside it', 'Distal phalanges of the fingers', 'Bends the fingertips', 'Anterior interosseous (index, middle) and ulnar (ring, little)', 'If a fingertip will not bend after a tackle or a grab, the tendon may have torn off. Refer within days.'),
  muscle('flexor-pollicis-longus', 'Flexor pollicis longus', 'forearm', 3, 'Front of the radius', 'Distal phalanx of the thumb', 'Bends the tip of the thumb', 'Anterior interosseous, from median (C7–C8)', 'Ask for an “OK” sign. If the tips go flat instead of round, suspect the anterior interosseous nerve.'),
  muscle('extensor-carpi-radialis-longus', 'Extensor carpi radialis longus', 'forearm', 1, 'Ridge above the lateral epicondyle', 'Base of the second metacarpal', 'Extends the wrist and tilts it to the thumb side', 'Radial (C6–C7)', 'Wrist extension tests C6. Its action also gives you a strong grip.'),
  muscle('extensor-carpi-radialis-brevis', 'Extensor carpi radialis brevis', 'forearm', 2, 'Lateral epicondyle', 'Base of the third metacarpal', 'Extends the wrist', 'Radial or its deep branch (C7–C8)', 'The tendon most often involved in tennis elbow. Load it gradually; rest alone is not enough.'),
  muscle('extensor-digitorum', 'Extensor digitorum', 'forearm', 1, 'Lateral epicondyle', 'Middle and distal phalanges of the fingers', 'Straightens the fingers', 'Posterior interosseous (C7–C8)', 'Pain on resisting a straight middle finger is another sign of tennis elbow.'),
  muscle('extensor-digiti-minimi', 'Extensor digiti minimi', 'forearm', 1, 'Lateral epicondyle', 'Little finger', 'Straightens the little finger', 'Posterior interosseous (C7–C8)', 'Lets you lift the little finger with the others bent.'),
  muscle('extensor-carpi-ulnaris', 'Extensor carpi ulnaris', 'forearm', 1, 'Lateral epicondyle and back of the ulna', 'Base of the fifth metacarpal', 'Extends the wrist and tilts it to the little finger side', 'Posterior interosseous (C7–C8)', 'Its tendon can snap out of its groove in racket sports, causing pain on the little finger side of the wrist.'),
  muscle('abductor-pollicis-longus', 'Abductor pollicis longus', 'forearm', 2, 'Backs of the ulna and radius', 'Base of the first metacarpal', 'Moves the thumb away from the hand', 'Posterior interosseous (C7–C8)', 'With extensor pollicis brevis, it is sore in De Quervain’s, which is common in parents of new babies.'),
  muscle('extensor-pollicis-brevis', 'Extensor pollicis brevis', 'forearm', 2, 'Back of the radius', 'Proximal phalanx of the thumb', 'Straightens the knuckle of the thumb', 'Posterior interosseous (C7–C8)', 'Forms the front edge of the snuffbox with abductor pollicis longus.'),
  muscle('extensor-pollicis-longus', 'Extensor pollicis longus', 'forearm', 2, 'Back of the ulna', 'Distal phalanx of the thumb', 'Straightens the tip of the thumb', 'Posterior interosseous (C7–C8)', 'It can snap weeks after a wrist fracture, even one that was not displaced. Check the thumb lifts off the table.'),
  muscle('extensor-indicis', 'Extensor indicis', 'forearm', 3, 'Back of the ulna', 'Index finger', 'Straightens the index finger alone', 'Posterior interosseous (C7–C8)', 'Lets you point with the other fingers bent.'),
  muscle('abductor-pollicis-brevis', 'Abductor pollicis brevis', 'hand', 1, 'Flexor retinaculum, scaphoid and trapezium', 'Proximal phalanx of the thumb', 'Lifts the thumb away from the palm', 'Median (C8–T1)', 'Wasting or weakness here in carpal tunnel syndrome means the nerve needs attention soon.'),
  muscle('flexor-pollicis-brevis', 'Flexor pollicis brevis', 'hand', 1, 'Flexor retinaculum and trapezium', 'Proximal phalanx of the thumb', 'Bends the knuckle of the thumb', 'Median, with part often ulnar (C8–T1)', 'Its nerve supply varies, so it is a poor test of one nerve.'),
  muscle('opponens-pollicis', 'Opponens pollicis', 'hand', 2, 'Flexor retinaculum and trapezium', 'Outer side of the first metacarpal', 'Brings the thumb across to meet the fingers', 'Median (C8–T1)', 'Loss of this movement affects buttons, writing and picking up coins.'),
  muscle('adductor-pollicis', 'Adductor pollicis', 'hand', 3, 'Capitate and the second and third metacarpals', 'Proximal phalanx of the thumb', 'Brings the thumb in to the palm', 'Deep branch of ulnar (C8–T1)', 'Ask for a sheet of paper to be gripped with a straight thumb. If the tip bends (Froment’s sign), suspect the ulnar nerve.'),
  muscle('abductor-digiti-minimi-hand', 'Abductor digiti minimi (hand)', 'hand', 1, 'Pisiform', 'Proximal phalanx of the little finger', 'Moves the little finger away from the others', 'Deep branch of ulnar (C8–T1)', 'A quick test of the ulnar nerve in the hand.'),
  muscle('flexor-digiti-minimi-hand', 'Flexor digiti minimi brevis (hand)', 'hand', 2, 'Hook of the hamate', 'Proximal phalanx of the little finger', 'Bends the knuckle of the little finger', 'Deep branch of ulnar (C8–T1)', 'Part of the pad on the little finger side of the palm.'),
  muscle('opponens-digiti-minimi', 'Opponens digiti minimi (hand)', 'hand', 3, 'Hook of the hamate', 'Inner side of the fifth metacarpal', 'Cups the palm', 'Deep branch of ulnar (C8–T1)', 'Helps the hand close around a round handle.'),
  ligament('forearm-interosseous-membrane', 'Interosseous membrane of the forearm', 'forearm', 'Inner edge of the radius', 'Outer edge of the ulna', 'The radius sliding up; it passes load from the radius to the ulna', 'With a broken radial head, check the wrist as well: this membrane may be torn.', 'base'),
  vessel('radial-artery', 'Radial artery', 'forearm', 'Runs down the thumb side of the forearm, across the snuffbox and into the palm.', 'The usual place to feel the pulse at the wrist. It also gives the scaphoid most of its blood.'),
  vessel('ulnar-artery', 'Ulnar artery', 'forearm', 'Runs down the little finger side and is the main supply to the surface arch of the palm.', 'Repeated pounding with the heel of the hand can damage it and leave cold, pale fingers.'),
  vessel('basilic-vein', 'Basilic vein', 'forearm', 'Runs up the inner side of the forearm and arm.', 'Joins the deep veins to form the axillary vein.'),

  // Z-Anatomy
  muscle('lumbricals-hand', 'Lumbricals of the hand', 'hand', 2, 'Tendons of flexor digitorum profundus', 'Extensor hoods of the fingers', 'Bend the knuckles while the fingers stay straight', 'Median (index, middle) and ulnar (ring, little)', 'Strengthen them with the “tabletop” position.', 'extra'),
  muscle('dorsal-interossei-hand', 'Dorsal interossei of the hand', 'hand', 3, 'Neighbouring sides of the metacarpals', 'Proximal phalanges and extensor hoods', 'Spread the fingers', 'Deep branch of ulnar (C8–T1)', 'Wasting shows first as a hollow between the thumb and index finger. Finger spread tests T1.', 'extra'),
  muscle('palmar-interossei', 'Palmar interossei', 'hand', 3, 'Palm side of the metacarpals', 'Proximal phalanges and extensor hoods', 'Close the fingers together', 'Deep branch of ulnar (C8–T1)', 'Test them by pulling a card from between two straight fingers.', 'extra'),
  ligament('ulnar-collateral-ligament', 'Ulnar collateral ligament of the elbow', 'elbow', 'Medial epicondyle', 'Coronoid process and olecranon', 'The elbow gapping on the inner side', 'Strained by repeated throwing. Test it with the elbow slightly bent.'),
  ligament('radial-collateral-ligament', 'Radial collateral ligament of the elbow', 'elbow', 'Lateral epicondyle', 'Anular ligament around the radius', 'The elbow gapping on the outer side', 'Often injured when the elbow dislocates.'),
  ligament('annular-ligament', 'Anular ligament of the radius', 'elbow', 'Front edge of the notch on the ulna', 'Back edge of the same notch', 'The head of the radius slipping away from the ulna', 'In a small child pulled by the hand, the radial head can slip partly out of it. The child holds the arm still and will not use it.'),
  ligament('flexor-retinaculum-wrist', 'Flexor retinaculum (carpal tunnel roof)', 'wrist', 'Scaphoid and trapezium', 'Pisiform and hamate', 'The flexor tendons bowing out', 'The median nerve runs beneath it. Night tingling in the thumb, index and middle fingers suggests carpal tunnel syndrome.'),
  ligament('extensor-retinaculum-wrist', 'Extensor retinaculum of the wrist', 'wrist', 'Lower radius', 'Triquetrum and pisiform', 'The extensor tendons lifting off the wrist', 'Holds the tendons in six compartments. De Quervain’s is in the first.'),
  ligament('tfcc-disc', 'Articular disc of the wrist (TFCC)', 'wrist', 'Edge of the lower radius', 'Base of the ulnar styloid', 'The lower radius and ulna drifting apart', 'Pain on the little finger side with turning or leaning on the hand can come from here.'),
  ligament('scapholunate-ligament', 'Scapholunate ligament', 'wrist', 'Scaphoid', 'Lunate', 'The two bones separating', 'The wrist ligament whose tear is most often missed. Wrist pain that lingers after a fall needs a specialist opinion.'),
  nerve('median-nerve', 'Median nerve', 'forearm', 'C6–T1', 'Front of the elbow, middle of the forearm, then the carpal tunnel', 'Most forearm flexors, the thumb pad muscles and feeling in the thumb, index and middle fingers', 'Pressed on most often in the carpal tunnel.', ['upper-arm']),
  nerve('ulnar-nerve', 'Ulnar nerve', 'elbow', 'C8–T1', 'Behind the medial epicondyle, then down the little finger side', 'Most small hand muscles and feeling in the little finger', 'The “funny bone” nerve. Long spells on a bent elbow can bring on tingling in the little finger.', ['upper-arm']),
  nerve('radial-nerve', 'Radial nerve', 'elbow', 'C5–T1', 'Winds round the back of the humerus to the front of the lateral epicondyle', 'Triceps, and through its deep branch the wrist and finger extensors', 'Damage causes wrist drop. It can follow a fracture of the humerus or falling asleep with the arm over a chair.', ['upper-arm']),
]

// ═════════════════════════════════════════════════════════════════════════════
// Neck and head
// ═════════════════════════════════════════════════════════════════════════════
const HEAD: Structure[] = [
  bone('frontal-bone', 'Frontal bone', 'skull', 'The forehead and the roofs of the eye sockets.', 'After a head injury, worsening headache, repeated vomiting, drowsiness or confusion needs emergency care.'),
  bone('parietal-bone', 'Parietal bones', 'skull', 'The pair forming the top and sides of the skull.', 'After a head injury, anyone taking blood thinners should be assessed in hospital even if they feel well.'),
  bone('temporal-bone', 'Temporal bones', 'skull', 'The sides of the skull around the ears, with the socket for the jaw.', 'Holds the balance organs, which is why BPPV is treated with head positions. Bruising behind the ear after injury suggests a skull fracture.'),
  bone('occipital-bone', 'Occipital bone', 'skull', 'The back and base of the skull. It rests on the atlas.', 'Headache that starts here and changes with neck movement may come from the upper neck.'),
  bone('sphenoid-bone', 'Sphenoid bone', 'skull', 'A butterfly-shaped bone across the base of the skull.', 'Gives attachment to the muscles that open and steady the jaw.'),
  bone('zygomatic-bone', 'Cheekbones (zygomatic bones)', 'face', 'The prominence of each cheek.', 'After a blow, double vision or a numb cheek suggests a fracture.'),
  bone('maxilla', 'Upper jaw (maxilla)', 'face', 'Holds the upper teeth and forms the floor of the eye sockets.', 'Sinus pain here can feel like toothache.'),
  bone('nasal-bone', 'Nasal bones', 'face', 'The bridge of the nose.', 'Clear fluid from the nose after a head injury may be spinal fluid. Send the person to hospital.'),
  bone('mandible', 'Lower jaw (mandible)', 'face', 'The only skull bone that moves freely.', 'Normal opening is about three of the person’s own fingers between the front teeth.'),
  bone('hyoid-bone', 'Hyoid bone', 'throat', 'A horseshoe-shaped bone that hangs in muscle and ligament.', 'It lifts on a swallow. Feel for it when you screen swallowing after a stroke, then refer to speech and language therapy.'),
  bone('atlas', 'Atlas (C1)', 'neck', 'A ring with no body, holding up the skull.', 'About half of neck flexion and extension happens between the skull and the upper neck.'),
  bone('axis', 'Axis (C2)', 'neck', 'Its peg (the dens) is the pivot the atlas turns on.', 'Rheumatoid arthritis can loosen this joint. Do not manipulate the neck of someone who has it.'),
  bone('cervical-vertebrae', 'Cervical vertebrae C3 to C6', 'neck', 'Small vertebrae with a hole on each side for the vertebral artery.', 'After trauma, use the Canadian C-spine rule to decide on imaging before you move the neck.'),
  bone('vertebra-c7', 'C7 vertebra', 'neck', 'Usually the first bump you feel at the base of the neck.', 'A landmark for counting levels, though T1 is the bigger bump in some people.'),
  disc('cervical-discs', 'Cervical discs', 'neck', 'Discs from C2–C3 to C7–T1.', 'C5–C6 and C6–C7 are affected most, giving C6 or C7 signs: thumb or middle finger tingling and biceps or triceps weakness.'),
  disc('thyroid-cartilage', 'Thyroid cartilage', 'throat', 'The shield at the front of the voice box (Adam’s apple).', 'Level with about C4 to C5. A hoarse voice for more than three weeks needs a medical check.'),
  disc('cricoid-cartilage', 'Cricoid cartilage', 'throat', 'A full ring below the thyroid cartilage.', 'Marks the level of C6, which helps when you palpate the neck.'),
  disc('trachea', 'Trachea', 'throat', 'The windpipe, held open by rings of cartilage.', 'It should sit in the midline. If it is pushed to one side and the person is breathless, call for emergency help.'),

  muscle('platysma', 'Platysma', 'neck', 1, 'Skin and fascia over the upper chest', 'Lower edge of the jaw and skin of the lower face', 'Tightens the skin of the neck', 'Facial (VII)', 'A thin sheet just under the skin, and the first thing you see tense in a grimace.'),
  muscle('sternocleidomastoid', 'Sternocleidomastoid', 'neck', 1, 'Manubrium and inner clavicle', 'Mastoid process', 'Tilts the head to the same side and turns the face to the other', 'Accessory (XI), with C2–C3', 'A baby with a tight one tilts to that side and looks to the other (torticollis). In adults it works hard when breathing is difficult.'),
  muscle('scalenus-anterior', 'Scalenus anterior', 'neck', 3, 'Transverse processes of C3 to C6', 'First rib', 'Bends the neck to the side and lifts the first rib', 'C4–C6', 'The brachial plexus and subclavian artery pass just behind it.'),
  muscle('scalenus-medius', 'Scalenus medius', 'neck', 3, 'Transverse processes of C2 to C7', 'First rib', 'Bends the neck to the side and lifts the first rib', 'C3–C8', 'The largest scalene, and the back wall of the gap for the brachial plexus.'),
  muscle('scalenus-posterior', 'Scalenus posterior', 'neck', 3, 'Transverse processes of C5 to C7', 'Second rib', 'Bends the neck to the side and lifts the second rib', 'C6–C8', 'The smallest and deepest of the three.'),
  muscle('longus-colli', 'Longus colli', 'neck', 3, 'Fronts of C3 to T3', 'Atlas and the fronts of C2 to C6', 'Flexes and steadies the neck', 'C2–C6', 'One of the deep neck flexors. Train it with a gentle chin nod, without the front muscles taking over.'),
  muscle('longus-capitis', 'Longus capitis', 'neck', 3, 'Transverse processes of C3 to C6', 'Base of the occipital bone', 'Nods the head', 'C1–C3', 'Works with longus colli in the craniocervical flexion test.'),
  muscle('splenius-capitis', 'Splenius capitis', 'neck', 2, 'Nuchal ligament and spinous processes of C7 to T3', 'Mastoid process and occipital bone', 'Extends the head and turns it to the same side', 'Back branches of the middle cervical nerves', 'Works with the opposite sternocleidomastoid to turn the head.'),
  muscle('splenius-cervicis', 'Splenius cervicis', 'neck', 2, 'Spinous processes of T3 to T6', 'Transverse processes of C1 to C3', 'Extends the neck and turns it to the same side', 'Back branches of the lower cervical nerves', 'Shares its upper attachment with levator scapulae.'),
  muscle('semispinalis-capitis', 'Semispinalis capitis', 'neck', 3, 'Transverse processes of C7 to T6 and joints of C4 to C6', 'Occipital bone', 'Extends the head', 'Back branches of the cervical nerves', 'The greater occipital nerve usually passes through it, which may matter in headache at the back of the head.'),
  muscle('semispinalis-cervicis', 'Semispinalis cervicis', 'neck', 3, 'Transverse processes of T1 to T6', 'Spinous processes of C2 to C5', 'Extends the neck', 'Back branches of the cervical nerves', 'A strong deep extensor that helps hold the head up over a desk.'),
  muscle('longissimus-capitis', 'Longissimus capitis', 'neck', 3, 'Transverse processes of the upper thoracic and lower cervical vertebrae', 'Mastoid process', 'Extends the head and turns it to the same side', 'Back branches of the cervical nerves', 'The top of the erector spinae column.'),
  muscle('rectus-capitis-posterior-major', 'Rectus capitis posterior major', 'neck', 3, 'Spinous process of the axis', 'Occipital bone', 'Extends the head and turns it to the same side', 'Suboccipital (C1)', 'One of four suboccipital muscles, rich in position sensors. They may play a part in dizziness after whiplash.'),
  muscle('rectus-capitis-posterior-minor', 'Rectus capitis posterior minor', 'neck', 3, 'Back of the atlas', 'Occipital bone', 'Helps extend the head', 'Suboccipital (C1)', 'Small, deep and close to the covering of the spinal cord.'),
  muscle('obliquus-capitis-inferior', 'Obliquus capitis inferior', 'neck', 3, 'Spinous process of the axis', 'Transverse process of the atlas', 'Turns the head to the same side', 'Suboccipital (C1)', 'The only suboccipital that does not reach the skull. The greater occipital nerve curls under it.'),
  muscle('obliquus-capitis-superior', 'Obliquus capitis superior', 'neck', 3, 'Transverse process of the atlas', 'Occipital bone', 'Extends the head and tilts it to the same side', 'Suboccipital (C1)', 'Forms one side of the suboccipital triangle, where the vertebral artery runs.'),
  muscle('digastric', 'Digastric', 'throat', 2, 'Mastoid groove and inside of the chin', 'A tendon held to the hyoid bone', 'Opens the jaw and lifts the hyoid', 'Front: mandibular nerve. Back: facial (VII)', 'Works each time you swallow or open the mouth against resistance.'),
  muscle('mylohyoid', 'Mylohyoid', 'throat', 2, 'Inside of the lower jaw', 'Hyoid bone and its partner in the midline', 'Lifts the floor of the mouth', 'Mandibular nerve', 'Starts the swallow by pushing the tongue up.'),
  muscle('stylohyoid', 'Stylohyoid', 'throat', 2, 'Styloid process', 'Hyoid bone', 'Draws the hyoid up and back', 'Facial (VII)', 'A slim strap beside the back of digastric.'),
  muscle('geniohyoid', 'Geniohyoid', 'throat', 3, 'Inside of the chin', 'Hyoid bone', 'Draws the hyoid up and forward', 'C1, with the hypoglossal nerve', 'Helps open the top of the gullet in a swallow. Chin-down exercises aim at it.'),
  muscle('sternohyoid', 'Sternohyoid', 'throat', 2, 'Manubrium and inner clavicle', 'Hyoid bone', 'Draws the hyoid down', 'C1–C3', 'One of the strap muscles at the front of the neck.'),
  muscle('omohyoid', 'Omohyoid', 'throat', 2, 'Top edge of the scapula', 'Hyoid bone', 'Draws the hyoid down', 'C1–C3', 'Has two bellies joined by a tendon, and crosses over the brachial plexus.'),
  muscle('sternothyroid', 'Sternothyroid', 'throat', 3, 'Back of the manubrium', 'Thyroid cartilage', 'Draws the voice box down', 'C1–C3', 'Lies on the thyroid gland, just beneath sternohyoid.'),
  muscle('thyrohyoid', 'Thyrohyoid', 'throat', 3, 'Thyroid cartilage', 'Hyoid bone', 'Brings the hyoid and voice box together', 'C1, with the hypoglossal nerve', 'Lifts the voice box in a swallow, which protects the airway.'),
  vessel('common-carotid-artery', 'Common carotid artery', 'neck', 'Runs up beside the windpipe and divides at about the top of the thyroid cartilage.', 'Never press on both sides at once. Firm pressure here can slow the heart.'),
  vessel('internal-carotid-artery', 'Internal carotid artery', 'neck', 'Runs from the fork of the common carotid into the skull to supply the brain.', 'New one-sided neck pain or headache unlike any before, with a drooping eyelid or a small pupil, may be a tear. Call an ambulance.'),
  vessel('vertebral-artery', 'Vertebral artery', 'neck', 'Climbs through the holes in C6 to C1, then into the skull.', 'Before treating the neck, ask about dizziness, double vision, slurred speech, drop attacks and trouble swallowing.'),
  vessel('internal-jugular-vein', 'Internal jugular vein', 'neck', 'Runs down beside the carotid artery, under sternocleidomastoid.', 'A full, raised vein in someone sitting up can be a sign of heart failure.'),

  // Z-Anatomy
  muscle('masseter', 'Masseter', 'face', 1, 'Cheekbone arch', 'Outer side of the angle of the jaw', 'Closes the jaw', 'Mandibular nerve', 'Tender in people who clench or grind their teeth. Ask about sleep and stress.', 'extra'),
  muscle('temporalis', 'Temporalis', 'skull', 1, 'Side of the skull', 'Coronoid process of the lower jaw', 'Closes the jaw and draws it back', 'Mandibular nerve', 'A common source of temple headache. In someone over 50 with a tender scalp or jaw pain on chewing, think of giant cell arteritis: refer the same day.', 'extra'),
  muscle('lateral-pterygoid', 'Lateral pterygoid', 'face', 3, 'Sphenoid bone', 'Neck of the jaw and the joint disc', 'Opens the jaw and draws it forward', 'Mandibular nerve', 'Spasm can limit opening and push the jaw to the other side.', 'extra'),
  muscle('medial-pterygoid', 'Medial pterygoid', 'face', 3, 'Sphenoid bone and upper jaw', 'Inner side of the angle of the jaw', 'Closes the jaw', 'Mandibular nerve', 'Mirrors masseter on the inside of the jaw.', 'extra'),
  muscle('orbicularis-oculi', 'Orbicularis oculi', 'face', 1, 'Rim of the eye socket', 'Skin around the eye', 'Closes the eye', 'Facial (VII)', 'If the eye will not close in facial palsy, it must be protected from drying.', 'extra'),
  muscle('orbicularis-oris', 'Orbicularis oris', 'face', 1, 'Muscles and skin around the mouth', 'Skin of the lips', 'Closes and purses the lips', 'Facial (VII)', 'Weakness lets food and drink escape from one corner.', 'extra'),
  ligament('tmj-disc', 'Disc of the jaw joint', 'face', 'Between the socket and the head of the lower jaw', 'Joint capsule and lateral pterygoid', 'Bone rubbing on bone; it slides forward as the mouth opens', 'A painless click is common and usually needs no treatment. A jaw that locks does.'),
  ligament('nuchal-ligament', 'Nuchal ligament', 'neck', 'Back of the skull', 'Spinous process of C7', 'The head dropping too far forward', 'Gives trapezius and splenius something to pull on.'),
  nerve('accessory-nerve', 'Accessory nerve (XI)', 'neck', 'C1–C5 part of the spinal cord', 'Crosses the side of the neck under the skin', 'Sternocleidomastoid and trapezius', 'Easily injured in neck surgery such as a lymph node biopsy.'),
  nerve('facial-nerve', 'Facial nerve (VII)', 'face', 'Brainstem', 'Leaves the skull below the ear and spreads through the parotid gland', 'The muscles of expression and taste at the front of the tongue', 'If the forehead is weak too, it is likely Bell’s palsy. If the forehead is spared, treat it as a stroke.'),
]

export const STRUCTURES: Structure[] = [...LEG, ...SPINE, ...SHOULDER, ...ARM, ...HEAD]

export const ANATOMY_IDS: ReadonlySet<string> = new Set(STRUCTURES.map((s) => s.id))
export const structureById = (id: string | null | undefined) => STRUCTURES.find((s) => s.id === id) ?? null

/** Search by name, short name or region: every word typed must be there. */
export function searchStructures(list: readonly Structure[], text: string): Structure[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...list]
  const hay = (s: Structure) => `${s.name} ${s.region} ${s.kind} ${s.id === 'gastrocnemius' || s.id === 'soleus' ? 'calf' : ''}${['biceps-femoris', 'semitendinosus', 'semimembranosus'].includes(s.id) ? 'hamstring' : ''}${/^vastus|^rectus-femoris/.test(s.id) ? 'quadriceps quads' : ''}${s.id === 'iliotibial-tract' ? 'it band itb' : ''}`.toLowerCase()
  return list.filter((s) => words.every((w) => hay(s).includes(w)))
}

/** Whether a structure is still on at this peel step (0 = everything, 3 = bones only). */
export const shownAt = (s: Pick<Structure, 'layer' | 'kind'>, peel: number) => s.layer === 0 || s.layer > peel || (s.kind !== 'muscle' && peel < 3)

/** A card for one structure, from the same checked facts the 3D page shows. */
export function structureCard(s: Structure): { front: string; back: string } {
  const fact = (label: string) => s.facts.find(([k]) => k === label)?.[1]
  const many = PLURAL.test(s.name)
  const does_ = many ? 'do' : 'does'
  const it = `${s.name.startsWith('Ribs ') ? '' : 'the '}${lowerFirst(s.name)}`
  const does = fact('Does')
  if (does) return { front: `What ${does_} ${it} do?`, back: `${does}\n\n${s.clinic}` }
  const holds = fact('Holds against')
  if (holds) return { front: `What ${does_} ${it} hold against?`, back: `${holds}\n\n${s.clinic}` }
  const supplies = fact('Supplies')
  if (supplies) return { front: `What ${does_} ${it} supply?`, back: `${supplies}\n\n${s.clinic}` }
  return { front: `Why ${does_} ${it} matter in clinic?`, back: s.clinic }
}
/** Names that take "do", not "does" (most names ending in s are one muscle: biceps, rectus). */
const PLURAL = /^(Ribs|Floating ribs|Discs)|\b(vertebrae|discs|cartilages|bones|phalanges|cuneiforms|rotatores|levatores|interspinales|intertransversarii|intercostals|interossei|lumbricals|ligaments|flava)\b/i
/** "Tibialis anterior" mid-sentence: lower case, unless it starts with initials or a name (ATFL, C7). */
const lowerFirst = (name: string) => (/^([A-Z][A-Z0-9]|Achilles)/.test(name) ? name : name[0].toLowerCase() + name.slice(1))

export type Round = { target: Structure; choices: Structure[] }
/**
 * A game round: what to find, and four names to choose from. Wrong names come from the same kind
 * and as near as possible, so they're worth telling apart. Weak ones come first.
 */
export function makeRound(list: readonly Structure[], known: Record<string, string>, last: readonly string[], random: () => number): Round | null {
  const pool = list.filter((s) => !last.includes(s.id))
  if (pool.length === 0 || list.length < 4) return null
  const weight = (s: Structure) => ({ learning: 4, familiar: 2, mastered: 1 })[known[s.id] ?? ''] ?? 3
  let at = random() * pool.reduce((sum, s) => sum + weight(s), 0)
  const target = pool.find((s) => (at -= weight(s)) < 0) ?? pool[pool.length - 1]
  const near = (s: Structure) => (s.kind === target.kind ? 2 : 0) + (s.region === target.region ? 1 : 0) + random() * 0.9
  const wrong = list
    .filter((s) => s.id !== target.id)
    .map((s) => ({ s, n: near(s) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((x) => x.s)
  const choices = [target, ...wrong]
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[choices[i], choices[j]] = [choices[j], choices[i]]
  }
  return { target, choices }
}
