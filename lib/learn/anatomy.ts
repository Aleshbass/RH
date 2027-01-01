/**
 * Rehabify Learn 3D anatomy: the right hip, leg and foot (Dec 2026). What each structure is and why
 * a physiotherapist cares. The shapes are in public/models/anatomy (built by scripts/learn-anatomy);
 * a mesh in the model is named after its structure's id.
 *
 * DRAFT CONTENT: hidden from students until the clinical lead has checked it (learnStudy.ts
 * adminSetAnatomyLive). Ids are stored with learners' progress, so never rename one.
 *
 * Two packs:
 *  - base:  bones, muscles, tendons and vessels from BodyParts3D (CC BY 4.0: credit only), and our
 *           own patellar ligament.
 *  - extra: ligaments, menisci, leg nerves from Z-Anatomy (CC BY-SA 4.0). Its terms want an app that
 *    uses it to be shared on the same terms unless a paid licence is held, so the file is kept out of
 *    the repository and the pack is off unless NEXT_PUBLIC_ANATOMY_EXTRA_URL is set.
 */

export type AnatomyKind = 'bone' | 'muscle' | 'ligament' | 'cartilage' | 'nerve' | 'vessel'
export type AnatomyRegion = 'hip' | 'thigh' | 'knee' | 'leg' | 'ankle' | 'foot'
export type Structure = {
  id: string
  name: string
  kind: AnatomyKind
  /** Where to look (the camera and the filters) */
  region: AnatomyRegion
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

export const ANATOMY_REGIONS: { id: AnatomyRegion; label: string }[] = [
  { id: 'hip', label: 'Hip' },
  { id: 'thigh', label: 'Thigh' },
  { id: 'knee', label: 'Knee' },
  { id: 'leg', label: 'Leg' },
  { id: 'ankle', label: 'Ankle' },
  { id: 'foot', label: 'Foot' },
]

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

const bone = (id: string, name: string, region: AnatomyRegion, what: string, clinic: string): Structure => ({
  id, name, kind: 'bone', region, layer: 0, pack: 'base', facts: [['What it is', what]], clinic,
})
const muscle = (id: string, name: string, region: AnatomyRegion, layer: 1 | 2 | 3, from: string, to: string, action: string, nerve: string, clinic: string): Structure => ({
  id, name, kind: 'muscle', region, layer, pack: 'base', facts: [['From', from], ['To', to], ['Does', action], ['Nerve', nerve]], clinic,
})
const vessel = (id: string, name: string, region: AnatomyRegion, course: string, clinic: string): Structure => ({
  id, name, kind: 'vessel', region, layer: 2, pack: 'base', facts: [['Course', course]], clinic,
})
const ligament = (id: string, name: string, region: AnatomyRegion, from: string, to: string, stops: string, clinic: string, pack: Structure['pack'] = 'extra'): Structure => ({
  id, name, kind: 'ligament', region, layer: 3, pack, facts: [['From', from], ['To', to], ['Holds against', stops]], clinic,
})
const nerve = (id: string, name: string, region: AnatomyRegion, roots: string, course: string, supplies: string, clinic: string): Structure => ({
  id, name, kind: 'nerve', region, layer: 3, pack: 'extra', facts: [['Roots', roots], ['Course', course], ['Supplies', supplies]], clinic,
})

export const STRUCTURES: Structure[] = [
  // ── Bones ──
  bone('sacrum', 'Sacrum', 'hip', 'Five fused vertebrae that pass the weight of the spine to the hip bones.', 'Nodding movements at the sacroiliac joints are only a few degrees, so be careful about claims that it has "moved out of place".'),
  bone('hip-bone', 'Hip bone', 'hip', 'The ilium, ischium and pubis joined at the hip socket (acetabulum).', 'Find the ASIS at the front and the ischial tuberosity you sit on: both are landmarks for leg length and hamstring testing.'),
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
  muscle('piriformis', 'Piriformis', 'hip', 3, 'Front of the sacrum', 'Greater trochanter', 'Turns out the extended hip and abducts the flexed hip', 'Nerve to piriformis (S1–S2)', 'The sciatic nerve usually passes just below it. Rule out the lumbar spine before blaming this muscle for leg pain.'),
  muscle('obturator-internus', 'Obturator internus', 'hip', 3, 'Inner surface of the obturator membrane and nearby bone', 'Greater trochanter', 'Turns out the extended hip', 'Nerve to obturator internus (L5–S1)', 'One of the deep rotators that hold the head of the femur in its socket.'),
  muscle('obturator-externus', 'Obturator externus', 'hip', 3, 'Outer surface of the obturator membrane and nearby bone', 'Trochanteric fossa of the femur', 'Turns out the hip', 'Obturator (L3–L4)', 'Lies deep in the groin, so it is easy to miss as a cause of groin pain.'),
  muscle('gemelli', 'Gemellus superior and inferior', 'hip', 3, 'Ischial spine and ischial tuberosity', 'Greater trochanter, with obturator internus', 'Turn out the extended hip', 'Nerves to obturator internus and quadratus femoris', 'Work with obturator internus as one unit.'),
  muscle('quadratus-femoris', 'Quadratus femoris', 'hip', 3, 'Ischial tuberosity', 'Intertrochanteric crest of the femur', 'Turns out the hip', 'Nerve to quadratus femoris (L4–S1)', 'Can be pinched between the ischium and the lesser trochanter (ischiofemoral impingement), causing deep buttock pain.'),
  muscle('psoas-major', 'Psoas major', 'hip', 3, 'Sides of the lumbar vertebrae and discs (T12–L5)', 'Lesser trochanter, with iliacus', 'Flexes the hip', 'Front rami of L1–L3', 'Tightness shows as the thigh staying off the bed in the Thomas test.'),
  muscle('iliacus', 'Iliacus', 'hip', 3, 'Iliac fossa', 'Lesser trochanter, with psoas major', 'Flexes the hip', 'Femoral (L2–L3)', 'With psoas it swings the leg forward when walking.'),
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

export const ANATOMY_IDS: ReadonlySet<string> = new Set(STRUCTURES.map((s) => s.id))
export const structureById = (id: string | null | undefined) => STRUCTURES.find((s) => s.id === id) ?? null

/** Search by name, short name or region: every word typed must be there. */
export function searchStructures(list: readonly Structure[], text: string): Structure[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...list]
  const hay = (s: Structure) => `${s.name} ${s.region} ${s.kind} ${s.id === 'gastrocnemius' || s.id === 'soleus' ? 'calf' : ''}${['biceps-femoris', 'semitendinosus', 'semimembranosus'].includes(s.id) ? 'hamstring' : ''}${/^vastus|^rectus/.test(s.id) ? 'quadriceps quads' : ''}${s.id === 'iliotibial-tract' ? 'it band itb' : ''}`.toLowerCase()
  return list.filter((s) => words.every((w) => hay(s).includes(w)))
}

/** Whether a structure is still on at this peel step (0 = everything, 3 = bones only). */
export const shownAt = (s: Pick<Structure, 'layer' | 'kind'>, peel: number) => s.layer === 0 || s.layer > peel || (s.kind !== 'muscle' && peel < 3)

/** A card for one structure, from the same checked facts the 3D page shows. */
export function structureCard(s: Structure): { front: string; back: string } {
  const fact = (label: string) => s.facts.find(([k]) => k === label)?.[1]
  const does = fact('Does')
  if (does) return { front: `What does the ${lowerFirst(s.name)} do?`, back: `${does}\n\n${s.clinic}` }
  const holds = fact('Holds against')
  if (holds) return { front: `What does the ${lowerFirst(s.name)} hold against?`, back: `${holds}\n\n${s.clinic}` }
  const supplies = fact('Supplies')
  if (supplies) return { front: `What does the ${lowerFirst(s.name)} supply?`, back: `${supplies}\n\n${s.clinic}` }
  return { front: `Why does the ${lowerFirst(s.name)} matter in clinic?`, back: s.clinic }
}
/** "Tibialis anterior" mid-sentence: lower case, unless it starts with initials (ATFL). */
const lowerFirst = (name: string) => (/^[A-Z]{2}/.test(name) ? name : name[0].toLowerCase() + name.slice(1))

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
