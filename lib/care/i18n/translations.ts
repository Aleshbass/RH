/**
 * Rehabify Care in Nigerian languages (owner, 18 Dec 2026: Pidgin, Yorùbá, Igbo and Hausa, voiced
 * by YarnGPT). What members read and hear: each question, its answers, Joy's script, and the result
 * messages. Keyed by pathway id and node id, so the rules, ids and values never change with the
 * language: the engine only ever sees option ids.
 *
 * [NATIVE REVIEW] Drafted by Claude on 18 Dec 2026. Every text needs a native speaker's review, and
 * the clinical wording (red flags especially) a clinician's, before real members use them. Until
 * then the start page labels these languages "Preview". Missing keys fall back to English.
 */
import type { NodeView } from "../session/view";

export const CARE_LOCALES = [
  { code: "en", label: "English", native: "English" },
  { code: "pcm", label: "Pidgin", native: "Naijá (Pidgin)" },
  { code: "yo", label: "Yoruba", native: "Yorùbá" },
  { code: "ig", label: "Igbo", native: "Igbo" },
  { code: "ha", label: "Hausa", native: "Hausa" },
] as const;
export type CareLocale = (typeof CARE_LOCALES)[number]["code"];
export const TRANSLATED_LOCALES: CareLocale[] = ["pcm", "yo", "ig", "ha"];

export type NodeText = { prompt: string; script?: string; options?: Record<string, string> };
export type PathwayTranslation = {
  review: "needs_native_review" | "reviewed";
  nodes: Record<string, NodeText>;
  /** By outcome: AUTONOMOUS, CLINICIAN, URGENT_MEDICAL */
  messages: Record<"AUTONOMOUS" | "CLINICIAN" | "URGENT_MEDICAL", string>;
};

const LOW_BACK: Record<Exclude<CareLocale, "en">, PathwayTranslation> = {
  pcm: {
    review: "needs_native_review",
    nodes: {
      intro: {
        prompt: "Hello, na me be Joy, Rehabify AI guide. I no be physiotherapist or doctor. If you need person, licensed Rehabify physiotherapist go take over.",
        script: "Hello, na me be Joy, Rehabify AI guide. I no be physiotherapist or doctor. If you need person, licensed Rehabify physiotherapist go take over. This check go take about ten minutes.",
      },
      red_flags: {
        prompt: "Any of these dey happen to you now? Tick all wey concern you.",
        script: "First, small safety questions. Abeg tick anything for the screen wey dey happen to you now. If none of dem, tick None of dem.",
        options: {
          rf_trauma: "Bad fall, accident or injury for the last few weeks",
          rf_cauda: "New wahala to hold your urine or toilet, or numbness around your private part or bottom",
          rf_weakness: "Weakness for both legs wey dey worse",
          rf_fever: "Fever, or your body no just dey well",
          rf_cancer: "You dey lose weight and you no know why, or you don get cancer before",
          rf_night: "Strong pain every night wey no dey calm down",
          rf_chest: "Chest pain or wahala to breathe",
          rf_calf: "Your leg calf swell and e dey pain you",
          none: "None of dem",
        },
      },
      pain_region: {
        prompt: "Where the pain dey?",
        script: "Thank you. Now, where the pain dey? Choose the picture or the words wey fit am pass.",
        options: { back_only: "Na only my lower back", back_buttock: "My lower back and my buttock or thigh", below_knee: "E dey go down my leg, pass my knee", elsewhere: "Another place" },
      },
      duration: {
        prompt: "How long you don get this pain?",
        script: "How long you don get this pain?",
        options: { lt6w: "E never reach 6 weeks", w6_12: "6 to 12 weeks", gt12w: "E pass 12 weeks" },
      },
      severity: {
        prompt: "From 0 to 10, how the pain bad reach today? 0 mean no pain, 10 mean the worst pain wey you fit imagine.",
        script: "From zero to ten, where zero mean no pain and ten mean the worst pain wey you fit imagine, how the pain bad reach today?",
      },
      function: {
        prompt: "How the pain dey affect your everyday life?",
        script: "How the pain dey affect your everyday life, like work, house work or sleep?",
        options: { fn_ok: "I fit do my normal things", fn_some: "I fit do most things, but e dey hard small", fn_unable: "I no fit do most of my normal things" },
      },
      leg_symptoms: {
        prompt: "You get any of these for one leg? Tick all wey concern you.",
        script: "You get any of these for one of your legs? Tick all wey concern you, or None of dem.",
        options: { leg_pins: "Pins and needles (like ant dey waka for your leg)", leg_numb: "Numbness", leg_weak: "Weakness for one leg", none: "None of dem" },
      },
      movement_bend: {
        prompt: "Stand up and bend forward small small, only as far as e dey comfortable. How e go?",
        script: "Next, one simple movement. Stand up and bend forward small small, only as far as e dey comfortable. If anything pain you sharp, stop. How e go?",
        options: { mv_easy: "I do am well, no wahala", mv_pain: "I do am, but e pain me", mv_cannot: "I no fit do am" },
      },
      followup_pain: {
        prompt: "How the pain bad reach today, from 0 to 10?",
        script: "Hello again. Na your check-in be this. From zero to ten, how the pain bad reach today?",
      },
      followup_flags: {
        prompt: "Since we last talk, any of these don start?",
        script: "Since we last talk, anything for the screen don start? Tick all wey concern you, or None of dem.",
        options: { fu_cauda: "Wahala to hold your urine or toilet, or numbness around your private part", fu_weakness: "New or worse weakness for your legs", none: "None of dem" },
      },
    },
    messages: {
      URGENT_MEDICAL: "Some of your answers mean say you need medical help now now. Call Rehabify for 0806 152 5811, or go the nearest hospital emergency. We don tell Rehabify clinician.",
      CLINICIAN: "Thank you. Rehabify physiotherapist suppose look this matter with you. Dem go contact you soon, normally within one working day.",
      AUTONOMOUS: "Thank you. Your answers show say you fit start guided exercise plan today. Joy go dey check on you to know how e dey go.",
    },
  },
  yo: {
    review: "needs_native_review",
    nodes: {
      intro: {
        prompt: "Ẹ n lẹ́ o, èmi ni Joy, olùtọ́sọ́nà AI ti Rehabify. Èmi kì í ṣe physiotherapist tàbí dókítà. Tí ẹ bá nílò ènìyàn, physiotherapist Rehabify tó ní ìwé àṣẹ yóò gbà á.",
        script: "Ẹ n lẹ́ o, èmi ni Joy, olùtọ́sọ́nà AI ti Rehabify. Èmi kì í ṣe physiotherapist tàbí dókítà. Tí ẹ bá nílò ènìyàn, physiotherapist Rehabify tó ní ìwé àṣẹ yóò gbà á. Àyẹ̀wò yìí máa gbà tó ìṣẹ́jú mẹ́wàá.",
      },
      red_flags: {
        prompt: "Ṣé èyíkéyìí nínú ìwọ̀nyí ń ṣẹlẹ̀ sí yín báyìí? Ẹ fi àmì sí gbogbo èyí tó kàn yín.",
        script: "Lákọ̀ọ́kọ́, àwọn ìbéèrè díẹ̀ nípa ààbò. Ẹ jọ̀wọ́, ẹ fi àmì sí ohunkóhun lójú ẹ̀rọ tó ń ṣẹlẹ̀ sí yín báyìí. Tí kò bá sí èyíkéyìí, ẹ fi àmì sí Kò sí èyíkéyìí.",
        options: {
          rf_trauma: "Ìṣubú burúkú, ìjàm̀bá tàbí ìpalára láàárín ọ̀sẹ̀ díẹ̀ sẹ́yìn",
          rf_cauda: "Ìṣòro tuntun láti mú ìtọ̀ tàbí ìgbẹ́ dúró, tàbí kíkú ara ní àyíká abẹ́ tàbí ìdí",
          rf_weakness: "Àìlágbára ní ẹsẹ̀ méjèèjì tó ń burú sí i",
          rf_fever: "Ibà, tàbí ara tí kò yá rárá",
          rf_cancer: "Ara tó ń rù láìsí ìdí, tàbí ẹ ti ní àrùn jẹjẹrẹ rí",
          rf_night: "Ìrora líle ní alẹ́ tí kò dáwọ́ dúró",
          rf_chest: "Ìrora àyà tàbí ìṣòro mímí",
          rf_calf: "Ọmọ ẹsẹ̀ tó wú tó sì ń dun",
          none: "Kò sí èyíkéyìí",
        },
      },
      pain_region: {
        prompt: "Níbo ni ìrora yín wà?",
        script: "Ẹ ṣé. Báyìí, níbo ni ìrora yín wà? Ẹ yan àwòrán tàbí ọ̀rọ̀ tó bá a mu jùlọ.",
        options: { back_only: "Ẹ̀yìn ìsàlẹ̀ nìkan", back_buttock: "Ẹ̀yìn ìsàlẹ̀ àti ìdí tàbí itan", below_knee: "Ó ń sọ̀kalẹ̀ lọ sí ẹsẹ̀, kọjá orúnkún", elsewhere: "Ibòmíràn" },
      },
      duration: {
        prompt: "Ó ti pẹ́ tó báwo tí ẹ ti ní ìrora yìí?",
        script: "Ó ti pẹ́ tó báwo tí ẹ ti ní ìrora yìí?",
        options: { lt6w: "Kò tó ọ̀sẹ̀ mẹ́fà", w6_12: "Ọ̀sẹ̀ mẹ́fà sí méjìlá", gt12w: "Ó ju ọ̀sẹ̀ méjìlá lọ" },
      },
      severity: {
        prompt: "Láti 0 sí 10, báwo ni ìrora yín ṣe le tó lónìí? 0 túmọ̀ sí pé kò sí ìrora, 10 ni ìrora tó burú jùlọ tí ẹ lè rò.",
        script: "Láti òdo sí mẹ́wàá, níbi tí òdo túmọ̀ sí pé kò sí ìrora, tí mẹ́wàá sì jẹ́ ìrora tó burú jùlọ tí ẹ lè rò, báwo ni ìrora yín ṣe le tó lónìí?",
      },
      function: {
        prompt: "Báwo ni ìrora náà ṣe ń kan ìgbésí ayé yín ojoojúmọ́?",
        script: "Báwo ni ìrora náà ṣe ń kan ìgbésí ayé yín ojoojúmọ́, bíi iṣẹ́, iṣẹ́ ilé tàbí oorun?",
        options: { fn_ok: "Mo lè ṣe àwọn nǹkan tí mo máa ń ṣe", fn_some: "Mo lè ṣe ọ̀pọ̀ nǹkan, ṣùgbọ́n ó ṣòro díẹ̀", fn_unable: "Èmi kò lè ṣe ọ̀pọ̀ nínú àwọn nǹkan tí mo máa ń ṣe" },
      },
      leg_symptoms: {
        prompt: "Ṣé ẹ ní èyíkéyìí nínú ìwọ̀nyí ní ẹsẹ̀ kan? Ẹ fi àmì sí gbogbo èyí tó kàn yín.",
        script: "Ṣé ẹ ní èyíkéyìí nínú ìwọ̀nyí ní ọ̀kan nínú ẹsẹ̀ yín? Ẹ fi àmì sí gbogbo èyí tó kàn yín, tàbí Kò sí èyíkéyìí.",
        options: { leg_pins: "Bí ẹni pé abẹ́rẹ́ ń gún ẹsẹ̀ (pins and needles)", leg_numb: "Kíkú ara", leg_weak: "Àìlágbára ní ẹsẹ̀ kan", none: "Kò sí èyíkéyìí" },
      },
      movement_bend: {
        prompt: "Ẹ dìde dúró, kí ẹ sì tẹ̀ síwájú díẹ̀díẹ̀, títí dé ibi tó bá rọrùn fún yín nìkan. Báwo ló ṣe lọ?",
        script: "Lẹ́yìn èyí, ìṣísẹ̀ kan tó rọrùn. Ẹ dìde dúró, kí ẹ sì tẹ̀ síwájú díẹ̀díẹ̀, títí dé ibi tó bá rọrùn fún yín nìkan. Tí ohunkóhun bá dun yín gidigidi, ẹ dúró. Báwo ló ṣe lọ?",
        options: { mv_easy: "Mo ṣe é láìsí ìṣòro", mv_pain: "Mo ṣe é, ṣùgbọ́n ó dun mí", mv_cannot: "Èmi kò lè ṣe é" },
      },
      followup_pain: {
        prompt: "Báwo ni ìrora yín ṣe le tó lónìí, láti 0 sí 10?",
        script: "Ẹ kú àbọ̀ o. Àyẹ̀wò yín nìyí. Láti òdo sí mẹ́wàá, báwo ni ìrora yín ṣe le tó lónìí?",
      },
      followup_flags: {
        prompt: "Láti ìgbà tí a ti sọ̀rọ̀ kẹ́yìn, ṣé èyíkéyìí nínú ìwọ̀nyí ti bẹ̀rẹ̀?",
        script: "Láti ìgbà tí a ti sọ̀rọ̀ kẹ́yìn, ṣé ohunkóhun lójú ẹ̀rọ ti bẹ̀rẹ̀? Ẹ fi àmì sí gbogbo èyí tó kàn yín, tàbí Kò sí èyíkéyìí.",
        options: { fu_cauda: "Ìṣòro láti mú ìtọ̀ tàbí ìgbẹ́ dúró, tàbí kíkú ara ní àyíká abẹ́", fu_weakness: "Àìlágbára tuntun tàbí tó burú sí i ní ẹsẹ̀ yín", none: "Kò sí èyíkéyìí" },
      },
    },
    messages: {
      URGENT_MEDICAL: "Àwọn ìdáhùn yín fihàn pé ẹ nílò ìtọ́jú báyìí báyìí. Ẹ pe Rehabify lórí 0806 152 5811, tàbí kí ẹ lọ sí ẹ̀ka pàjáwìrì ilé ìwòsàn tó súnmọ́ yín jùlọ. A ti sọ fún oníṣègùn Rehabify.",
      CLINICIAN: "Ẹ ṣé. Ó yẹ kí physiotherapist Rehabify wo èyí pẹ̀lú yín. Wọn yóò kàn sí yín láìpẹ́, nígbà púpọ̀ láàárín ọjọ́ iṣẹ́ kan.",
      AUTONOMOUS: "Ẹ ṣé. Àwọn ìdáhùn yín fihàn pé ẹ lè bẹ̀rẹ̀ ètò eré ìdárayá tí a tọ́ sọ́nà lónìí. Joy yóò máa béèrè bí ó ṣe ń lọ.",
    },
  },
  ig: {
    review: "needs_native_review",
    nodes: {
      intro: {
        prompt: "Ndeewo, abụ m Joy, onye nduzi AI nke Rehabify. Abụghị m physiotherapist ma ọ bụ dọkịta. Ọ bụrụ na ịchọrọ mmadụ, physiotherapist Rehabify nwere ikike ga-eweghara ya.",
        script: "Ndeewo, abụ m Joy, onye nduzi AI nke Rehabify. Abụghị m physiotherapist ma ọ bụ dọkịta. Ọ bụrụ na ịchọrọ mmadụ, physiotherapist Rehabify nwere ikike ga-eweghara ya. Nlele a ga-ewe ihe dịka nkeji iri.",
      },
      red_flags: {
        prompt: "Ọ dị nke ọ bụla n'ime ndị a na-eme gị ugbu a? Kaa akara n'ihe niile metụtara gị.",
        script: "Nke mbụ, ajụjụ ole na ole gbasara nchekwa. Biko kaa akara n'ihe ọ bụla dị na ihuenyo nke na-eme gị ugbu a. Ọ bụrụ na ọ dịghị nke ọ bụla, kaa akara na Ọ dịghị nke ọ bụla.",
        options: {
          rf_trauma: "Ọdịda ọjọọ, ihe mberede ma ọ bụ mmerụ ahụ n'izu ole na ole gara aga",
          rf_cauda: "Nsogbu ọhụrụ n'ijide mamịrị ma ọ bụ nsị, ma ọ bụ ịkpọnwụ ahụ gburugburu ebe nzuzo ma ọ bụ ike",
          rf_weakness: "Adịghị ike n'ụkwụ abụọ nke na-akawanye njọ",
          rf_fever: "Ahụ ọkụ, ma ọ bụ ahụ adịghị gị mma ma ọlị",
          rf_cancer: "Ibu ahụ na-ebelata n'enweghị ihe kpatara ya, ma ọ bụ ị nweela ọrịa kansa",
          rf_night: "Oke mgbu kwa abalị nke na-adịghị ebelata",
          rf_chest: "Mgbu obi ma ọ bụ nsogbu iku ume",
          rf_calf: "Azụ ụkwụ (calf) zara aza ma na-egbu mgbu",
          none: "Ọ dịghị nke ọ bụla",
        },
      },
      pain_region: {
        prompt: "Ebee ka mgbu gị dị?",
        script: "Daalụ. Ugbu a, ebee ka mgbu gị dị? Họrọ foto ma ọ bụ okwu kacha dabara.",
        options: { back_only: "Naanị n'azụ ala", back_buttock: "Azụ ala na ike ma ọ bụ apata ụkwụ", below_knee: "Ọ na-agbada n'ụkwụ, gafee ikpere", elsewhere: "Ebe ọzọ" },
      },
      duration: {
        prompt: "Ogologo oge ole ka ị nweela mgbu a?",
        script: "Ogologo oge ole ka ị nweela mgbu a?",
        options: { lt6w: "Erughị izu isii", w6_12: "Izu isii ruo izu iri na abụọ", gt12w: "Karịa izu iri na abụọ" },
      },
      severity: {
        prompt: "Site na 0 ruo 10, kedu ka mgbu gị siri ike taa? 0 pụtara na enweghị mgbu, 10 bụ mgbu kacha njọ ị nwere ike iche.",
        script: "Site na efu ruo iri, ebe efu pụtara na enweghị mgbu, iri bụrụ mgbu kacha njọ ị nwere ike iche, kedu ka mgbu gị siri ike taa?",
      },
      function: {
        prompt: "Kedu ka mgbu a si emetụta ndụ gị kwa ụbọchị?",
        script: "Kedu ka mgbu a si emetụta ndụ gị kwa ụbọchị, dịka ọrụ, ọrụ ụlọ ma ọ bụ ụra?",
        options: { fn_ok: "Enwere m ike ime ihe m na-emekarị", fn_some: "Enwere m ike ime ọtụtụ ihe, mana ọ na-esi ike ntakịrị", fn_unable: "Enweghị m ike ime ọtụtụ ihe m na-emekarị" },
      },
      leg_symptoms: {
        prompt: "Ị nwere nke ọ bụla n'ime ndị a n'otu ụkwụ? Kaa akara n'ihe niile metụtara gị.",
        script: "Ị nwere nke ọ bụla n'ime ndị a n'otu n'ime ụkwụ gị? Kaa akara n'ihe niile metụtara gị, ma ọ bụ Ọ dịghị nke ọ bụla.",
        options: { leg_pins: "Ọ dị ka agịga na-adụ gị (pins and needles)", leg_numb: "Ịkpọnwụ ahụ", leg_weak: "Adịghị ike n'otu ụkwụ", none: "Ọ dịghị nke ọ bụla" },
      },
      movement_bend: {
        prompt: "Bilie guzoro, ma hulata n'ihu nwayọọ, naanị ruo ebe ọ dị gị mma. Kedu ka ọ gara?",
        script: "Ọzọ, otu mmegharị dị mfe. Bilie guzoro, ma hulata n'ihu nwayọọ, naanị ruo ebe ọ dị gị mma. Ọ bụrụ na ihe ọ bụla egbuo gị mgbu nke ukwuu, kwụsị. Kedu ka ọ gara?",
        options: { mv_easy: "Emere m ya nke ọma", mv_pain: "Emere m ya, mana ọ gbuuru m mgbu", mv_cannot: "Enweghị m ike ime ya" },
      },
      followup_pain: {
        prompt: "Kedu ka mgbu gị siri ike taa, site na 0 ruo 10?",
        script: "Ndeewo ọzọ. Nke a bụ nlele gị. Site na efu ruo iri, kedu ka mgbu gị siri ike taa?",
      },
      followup_flags: {
        prompt: "Kemgbe anyị kparịtara ụka ikpeazụ, nke ọ bụla n'ime ndị a amalitela?",
        script: "Kemgbe anyị kparịtara ụka ikpeazụ, ihe ọ bụla dị na ihuenyo amalitela? Kaa akara n'ihe niile metụtara gị, ma ọ bụ Ọ dịghị nke ọ bụla.",
        options: { fu_cauda: "Nsogbu n'ijide mamịrị ma ọ bụ nsị, ma ọ bụ ịkpọnwụ ahụ gburugburu ebe nzuzo", fu_weakness: "Adịghị ike ọhụrụ ma ọ bụ nke kawanyere njọ n'ụkwụ gị", none: "Ọ dịghị nke ọ bụla" },
      },
    },
    messages: {
      URGENT_MEDICAL: "Ụfọdụ azịza gị pụtara na ịchọrọ enyemaka ahụike ugbu a. Kpọọ Rehabify na 0806 152 5811, ma ọ bụ gaa ngalaba mberede nke ụlọ ọgwụ kacha nso. A gwala onye ọkachamara Rehabify.",
      CLINICIAN: "Daalụ. Physiotherapist Rehabify kwesịrị ilere nke a anya na gị. Ha ga-akpọtụrụ gị n'oge na-adịghị anya, na-abụkarị n'ime otu ụbọchị ọrụ.",
      AUTONOMOUS: "Daalụ. Azịza gị gosiri na ị nwere ike ịmalite atụmatụ mmega ahụ a na-eduzi taa. Joy ga na-ajụ gị ka ọ na-aga.",
    },
  },
  ha: {
    review: "needs_native_review",
    nodes: {
      intro: {
        prompt: "Sannu, ni ce Joy, jagorar AI ta Rehabify. Ni ba physiotherapist ba ce, kuma ba likita ba ce. Idan kuna bukatar mutum, physiotherapist na Rehabify mai lasisi zai karɓa.",
        script: "Sannu, ni ce Joy, jagorar AI ta Rehabify. Ni ba physiotherapist ba ce, kuma ba likita ba ce. Idan kuna bukatar mutum, physiotherapist na Rehabify mai lasisi zai karɓa. Wannan binciken zai ɗauki kusan minti goma.",
      },
      red_flags: {
        prompt: "Ko ɗaya daga cikin waɗannan yana faruwa da ku yanzu? Ku zaɓi duk wanda ya shafe ku.",
        script: "Da farko, ƴan tambayoyi game da tsaro. Don Allah ku zaɓi duk abin da ke kan allo wanda yake faruwa da ku yanzu. Idan babu ko ɗaya, ku zaɓi Babu ko ɗaya.",
        options: {
          rf_trauma: "Mummunar faɗuwa, haɗari ko rauni a cikin ƴan makonnin da suka gabata",
          rf_cauda: "Sabuwar matsalar riƙe fitsari ko bayan gida, ko rashin jin jiki a kewayen mara ko duwawu",
          rf_weakness: "Raunin ƙafafu biyu da ke ƙara tsananta",
          rf_fever: "Zazzaɓi, ko rashin jin daɗin jiki gaba ɗaya",
          rf_cancer: "Ramewa da ba a san dalilinta ba, ko kun taɓa yin cutar daji",
          rf_night: "Ciwo mai tsanani a kowane dare da ba ya sauƙi",
          rf_chest: "Ciwon ƙirji ko wahalar numfashi",
          rf_calf: "Ƙwauri da ya kumbura yana ciwo",
          none: "Babu ko ɗaya",
        },
      },
      pain_region: {
        prompt: "Ina ciwon yake?",
        script: "Na gode. Yanzu, ina ciwon yake? Ku zaɓi hoto ko kalmomin da suka fi dacewa.",
        options: { back_only: "Ƙasan baya kawai", back_buttock: "Ƙasan baya da duwawu ko cinya", below_knee: "Yana sauka ƙafa, har ƙasa da gwiwa", elsewhere: "Wani wuri dabam" },
      },
      duration: {
        prompt: "Tun yaushe kuke da wannan ciwon?",
        script: "Tun yaushe kuke da wannan ciwon?",
        options: { lt6w: "Bai kai makonni shida ba", w6_12: "Makonni shida zuwa goma sha biyu", gt12w: "Fiye da makonni goma sha biyu" },
      },
      severity: {
        prompt: "Daga 0 zuwa 10, yaya tsananin ciwon yake yau? 0 yana nufin babu ciwo, 10 shi ne ciwo mafi muni da za ku iya tunani.",
        script: "Daga sifili zuwa goma, inda sifili yake nufin babu ciwo, goma kuma shi ne ciwo mafi muni da za ku iya tunani, yaya tsananin ciwon yake yau?",
      },
      function: {
        prompt: "Ta yaya ciwon yake shafar rayuwarku ta yau da kullum?",
        script: "Ta yaya ciwon yake shafar rayuwarku ta yau da kullum, kamar aiki, ayyukan gida ko barci?",
        options: { fn_ok: "Ina iya yin abubuwan da na saba", fn_some: "Ina iya yin yawancin abubuwa, amma da ɗan wahala", fn_unable: "Ba na iya yin yawancin abubuwan da na saba" },
      },
      leg_symptoms: {
        prompt: "Kuna da ɗaya daga cikin waɗannan a ƙafa ɗaya? Ku zaɓi duk wanda ya shafe ku.",
        script: "Kuna da ɗaya daga cikin waɗannan a ɗaya daga cikin ƙafafunku? Ku zaɓi duk wanda ya shafe ku, ko Babu ko ɗaya.",
        options: { leg_pins: "Jin kamar ana soka allura (pins and needles)", leg_numb: "Rashin jin jiki", leg_weak: "Raunin ƙafa ɗaya", none: "Babu ko ɗaya" },
      },
      movement_bend: {
        prompt: "Ku tashi tsaye ku sunkuya gaba a hankali, iya inda ya yi muku daɗi kawai. Yaya ya kasance?",
        script: "Na gaba, wani motsi mai sauƙi. Ku tashi tsaye ku sunkuya gaba a hankali, iya inda ya yi muku daɗi kawai. Idan wani abu ya yi zafi sosai, ku tsaya. Yaya ya kasance?",
        options: { mv_easy: "Na yi shi ba tare da wahala ba", mv_pain: "Na yi shi, amma ya yi min ciwo", mv_cannot: "Ban iya yin shi ba" },
      },
      followup_pain: {
        prompt: "Yaya tsananin ciwon yake yau, daga 0 zuwa 10?",
        script: "Sannu kuma. Wannan shi ne binciken ku. Daga sifili zuwa goma, yaya tsananin ciwon yake yau?",
      },
      followup_flags: {
        prompt: "Tun da muka yi magana ta ƙarshe, ko ɗaya daga cikin waɗannan ya fara?",
        script: "Tun da muka yi magana ta ƙarshe, ko wani abu a kan allo ya fara? Ku zaɓi duk wanda ya shafe ku, ko Babu ko ɗaya.",
        options: { fu_cauda: "Matsalar riƙe fitsari ko bayan gida, ko rashin jin jiki a kewayen mara", fu_weakness: "Sabon rauni ko ƙarin rauni a ƙafafunku", none: "Babu ko ɗaya" },
      },
    },
    messages: {
      URGENT_MEDICAL: "Wasu daga cikin amsoshinku suna nuna cewa kuna bukatar taimakon likita yanzu. Ku kira Rehabify a 0806 152 5811, ko ku je sashen gaggawa na asibiti mafi kusa. An sanar da ma'aikacin lafiya na Rehabify.",
      CLINICIAN: "Na gode. Ya kamata physiotherapist na Rehabify ya duba wannan tare da ku. Za su tuntuɓe ku nan ba da jimawa ba, yawanci cikin rana ɗaya ta aiki.",
      AUTONOMOUS: "Na gode. Amsoshinku sun nuna cewa za ku iya fara shirin motsa jiki mai jagora yau. Joy za ta riƙa tambayar ku yadda yake tafiya.",
    },
  },
};

/** By pathway id (PathwayDefinition.meta.id) */
export const PATHWAY_TRANSLATIONS: Record<string, Partial<Record<Exclude<CareLocale, "en">, PathwayTranslation>>> = {
  "msk-low-back-pain-v0": LOW_BACK,
};

export function translationFor(pathwayId: string, locale: string): PathwayTranslation | null {
  if (locale === "en") return null;
  return PATHWAY_TRANSLATIONS[pathwayId]?.[locale as Exclude<CareLocale, "en">] ?? null;
}

/** Whether a locale has texts for this pathway (otherwise English is shown). */
export function hasTranslation(pathwayId: string, locale: string) {
  return !!translationFor(pathwayId, locale);
}

/** A question as the member sees it, in their language (option ids never change). */
export function localizeNodeView(view: NodeView, pathwayId: string, locale: string): NodeView {
  const t = translationFor(pathwayId, locale)?.nodes[view.id];
  if (!t) return view;
  return {
    ...view,
    prompt: t.prompt,
    script: t.script ?? view.script,
    options: view.options.map((o) => ({ ...o, label: t.options?.[o.id] ?? o.label })),
  };
}

/** What Joy says in a clip for this question and language, or null (no clip in that language). */
export function scriptFor(pathwayId: string, locale: string, nodeId: string, english: string | undefined): string | null {
  if (locale === "en") return english ?? null;
  return translationFor(pathwayId, locale)?.nodes[nodeId]?.script ?? null;
}

/** The result message in the member's language, or null (use the English one). */
export function outcomeMessage(pathwayId: string, locale: string, level: "AUTONOMOUS" | "CLINICIAN" | "URGENT_MEDICAL"): string | null {
  return translationFor(pathwayId, locale)?.messages[level] ?? null;
}
