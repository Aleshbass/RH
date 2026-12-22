/**
 * The Rehabify Care member screens' own words (buttons, labels, headings, the notice and consents)
 * in Pidgin, Yorùbá, Igbo and Hausa. Joy's questions and answers are in translations.ts.
 *
 * [NATIVE REVIEW] Drafted by Claude on 22 Dec 2026, like translations.ts: a native speaker reviews
 * every text, and counsel the notice and consents, before real members use them. A missing text
 * falls back to English. "Verify me: CODE" stays English: Joy reads it.
 */
type L = { en: string; pcm?: string; yo?: string; ig?: string; ha?: string };

export const UI = {
  // Frame
  urgentHelp: { en: "Urgent help", pcm: "Urgent help", yo: "Ìrànlọ́wọ́ pàjáwìrì", ig: "Enyemaka ngwa ngwa", ha: "Taimakon gaggawa" },
  talkToPerson: { en: "Talk to a person", pcm: "Talk to person", yo: "Bá ènìyàn sọ̀rọ̀", ig: "Gwa mmadụ okwu", ha: "Yi magana da mutum" },
  footerLine: {
    en: "Joy is an AI guide. A licensed physiotherapist is always one tap away.",
    pcm: "Joy na AI guide. Licensed physiotherapist dey near you anytime, just one tap.",
    yo: "Joy jẹ́ olùtọ́sọ́nà AI. Physiotherapist tó ní ìwé àṣẹ wà nítòsí nígbà gbogbo, títẹ̀ kan péré.",
    ig: "Joy bụ onye nduzi AI. Physiotherapist nwere ikike dị nso mgbe niile, naanị otu mpị.",
    ha: "Joy jagorar AI ce. Physiotherapist mai lasisi yana kusa koyaushe, taɓawa ɗaya kawai.",
  },
  demoBanner: { en: "Demo. Not medical advice.", pcm: "Demo. E no be medical advice.", yo: "Àpẹẹrẹ ni. Kì í ṣe ìmọ̀ràn ìṣègùn.", ig: "Ngosipụta. Ọ bụghị ndụmọdụ ahụike.", ha: "Gwaji ne. Ba shawarar likita ba ce." },

  // Landing
  startTitle: { en: "Start your rehabilitation check", pcm: "Start your rehab check", yo: "Bẹ̀rẹ̀ àyẹ̀wò ìmúbọ̀sípò yín", ig: "Malite nlele mweghachi gị", ha: "Fara binciken farfaɗowar ku" },
  startIntro: {
    en: "Hello, I'm Joy, an AI guide. With {org}, I'll ask you a few short questions so you get the right care. It takes about ten minutes.",
    pcm: "Hello, na me be Joy, AI guide. With {org}, I go ask you small short questions so you go get the correct care. E go take about ten minutes.",
    yo: "Ẹ n lẹ́ o, èmi ni Joy, olùtọ́sọ́nà AI. Pẹ̀lú {org}, màá bi yín ní ìbéèrè kúkúrú díẹ̀ kí ẹ lè rí ìtọ́jú tó tọ́. Ó máa gbà tó ìṣẹ́jú mẹ́wàá.",
    ig: "Ndeewo, abụ m Joy, onye nduzi AI. Site na {org}, a ga m ajụ gị ajụjụ ole na ole dị mkpirikpi ka ị nweta nlekọta kwesịrị ekwesị. Ọ ga-ewe ihe dịka nkeji iri.",
    ha: "Sannu, ni ce Joy, jagorar AI. Tare da {org}, zan yi muku ƴan gajerun tambayoyi don ku samu kulawar da ta dace. Zai ɗauki kusan minti goma.",
  },
  yourHmo: { en: "your HMO", pcm: "your HMO", yo: "HMO yín", ig: "HMO gị", ha: "HMO ɗinku" },
  welcomeBack: { en: "Welcome back", pcm: "Welcome back", yo: "Ẹ kú àbọ̀", ig: "Nnọọ ọzọ", ha: "Barka da dawowa" },
  resumeText: {
    en: "Confirm your phone number to carry on where you stopped.",
    pcm: "Confirm your phone number make you continue from where you stop.",
    yo: "Ẹ jẹ́rìí nọ́ńbà fóònù yín láti tẹ̀síwájú láti ibi tí ẹ dúró sí.",
    ig: "Kwenye nọmba ekwentị gị ka ị gaa n'ihu site ebe ị kwụsịrị.",
    ha: "Ku tabbatar da lambar wayarku don ku ci gaba daga inda kuka tsaya.",
  },
  language: { en: "Language", pcm: "Language", yo: "Èdè", ig: "Asụsụ", ha: "Harshe" },
  comingSoon: { en: "coming soon", pcm: "e dey come soon", yo: "ó ń bọ̀ láìpẹ́", ig: "na-abịa n'oge na-adịghị anya", ha: "nan ba da jimawa ba" },
  start: { en: "Start", pcm: "Start", yo: "Bẹ̀rẹ̀", ig: "Malite", ha: "Fara" },
  carryOn: { en: "Carry on", pcm: "Continue", yo: "Tẹ̀síwájú", ig: "Gaa n'ihu", ha: "Ci gaba" },

  // Notice and consents [LEGAL REVIEW]
  noticeTitle: { en: "Before you start", pcm: "Before you start", yo: "Kí ẹ tó bẹ̀rẹ̀", ig: "Tupu ị malite", ha: "Kafin ku fara" },
  notice1: {
    en: "Joy is an AI guide, not a clinician. She asks questions and shows you what to tap. She never diagnoses you or decides your care.",
    pcm: "Joy na AI guide, she no be clinician. She dey ask questions and show you wetin to tap. She no dey diagnose you or decide your care.",
    yo: "Joy jẹ́ olùtọ́sọ́nà AI, kì í ṣe oníṣègùn. Ó ń béèrè ìbéèrè, ó sì ń fi ohun tí ẹ máa tẹ̀ hàn yín. Kò ní ṣe ìwádìí àìsàn yín tàbí pinnu ìtọ́jú yín.",
    ig: "Joy bụ onye nduzi AI, ọ bụghị onye ọkachamara ahụike. Ọ na-ajụ ajụjụ ma gosi gị ihe ị ga-pị. Ọ naghị achọpụta ọrịa gị ma ọ bụ kpebie nlekọta gị.",
    ha: "Joy jagorar AI ce, ba ma'aikaciyar lafiya ba. Tana yin tambayoyi kuma tana nuna muku abin da za ku taɓa. Ba ta gano cuta ko yanke shawarar kulawarku.",
  },
  notice2: {
    en: "Your care level is decided by fixed rules that licensed physiotherapists wrote and signed off. You can ask for a person at any step.",
    pcm: "Na fixed rules wey licensed physiotherapists write and approve dey decide your care level. You fit ask for person anytime.",
    yo: "Àwọn òfin tí kò yí padà tí physiotherapist tó ní ìwé àṣẹ kọ, tí wọ́n sì fọwọ́ sí ló ń pinnu ìpele ìtọ́jú yín. Ẹ lè béèrè fún ènìyàn nígbàkígbà.",
    ig: "Iwu a kapịrị ọnụ nke ndị physiotherapist nwere ikike dere ma kwado na-ekpebi ọkwa nlekọta gị. Ị nwere ike ịrịọ mmadụ n'oge ọ bụla.",
    ha: "Ƙa'idodi masu tsayayye da physiotherapist masu lasisi suka rubuta kuma suka amince da su ne ke yanke matakin kulawarku. Kuna iya neman mutum a kowane mataki.",
  },
  notice3: {
    en: "We collect your answers, your phone number and the year you were born, to work out the right care for you and to follow up.",
    pcm: "We dey collect your answers, your phone number and the year wey you born, to know the correct care for you and to follow up.",
    yo: "A ń gba àwọn ìdáhùn yín, nọ́ńbà fóònù yín àti ọdún tí a bí yín, láti mọ ìtọ́jú tó tọ́ fún yín àti láti tẹ̀lé e.",
    ig: "Anyị na-anakọta azịza gị, nọmba ekwentị gị na afọ a mụrụ gị, iji chọpụta nlekọta kwesịrị gị na iso gị n'azụ.",
    ha: "Muna tattara amsoshinku, lambar wayarku da shekarar haihuwarku, don gano kulawar da ta dace da ku da kuma bibiya.",
  },
  notice4: {
    en: "Rehabify clinicians see your answers. Your HMO sees totals only, and your outcome only if you agree below.",
    pcm: "Rehabify clinicians go see your answers. Your HMO go see only total numbers, and your result only if you agree below.",
    yo: "Àwọn oníṣègùn Rehabify ló ń rí àwọn ìdáhùn yín. HMO yín ń rí àpapọ̀ nìkan, àti àbájáde yín tí ẹ bá gbà ní ìsàlẹ̀ nìkan.",
    ig: "Ndị ọkachamara Rehabify na-ahụ azịza gị. HMO gị na-ahụ naanị ngụkọta, na nsonaazụ gị naanị ma ọ bụrụ na ị kwere n'okpuru.",
    ha: "Ma'aikatan lafiya na Rehabify ne ke ganin amsoshinku. HMO ɗinku na ganin jimilla kawai, da sakamakonku kawai idan kun yarda a ƙasa.",
  },
  notice5: {
    en: "We keep your records as required for health records in Nigeria. You can ask for a copy, ask us to correct or delete them, or withdraw a consent at any time by messaging Rehabify.",
    pcm: "We dey keep your records as Nigeria health records law talk. You fit ask for copy, ask us to correct or delete am, or cancel your consent anytime if you message Rehabify.",
    yo: "A ń tọ́jú àkọsílẹ̀ yín gẹ́gẹ́ bí òfin àkọsílẹ̀ ìlera ní Nàìjíríà ṣe là á sílẹ̀. Ẹ lè béèrè ẹ̀dà rẹ̀, ní kí a ṣàtúnṣe rẹ̀ tàbí pa á rẹ́, tàbí fagilé ìfọwọ́sí nígbàkígbà nípa fífi ọ̀rọ̀ ránṣẹ́ sí Rehabify.",
    ig: "Anyị na-edebe ndekọ gị dịka iwu ndekọ ahụike na Naịjirịa si chọọ. Ị nwere ike ịrịọ maka otu nnomi, ịrịọ ka anyị dozie ma ọ bụ hichapụ ha, ma ọ bụ wepụ nkwenye n'oge ọ bụla site n'izitere Rehabify ozi.",
    ha: "Muna adana bayananku kamar yadda dokar bayanan lafiya a Najeriya ta tanada. Kuna iya neman kwafi, ku nemi mu gyara ko mu goge su, ko ku janye yarda a kowane lokaci ta hanyar aika saƙo ga Rehabify.",
  },
  notice6: {
    en: "If this is an emergency, call Rehabify on 0806 152 5811 or go to the nearest hospital now.",
    pcm: "If na emergency, call Rehabify for 0806 152 5811 or go the nearest hospital now now.",
    yo: "Tí ó bá jẹ́ pàjáwìrì, ẹ pe Rehabify lórí 0806 152 5811 tàbí kí ẹ lọ sí ilé ìwòsàn tó súnmọ́ yín jùlọ báyìí.",
    ig: "Ọ bụrụ na nke a bụ ihe mberede, kpọọ Rehabify na 0806 152 5811 ma ọ bụ gaa n'ụlọ ọgwụ kacha nso ugbu a.",
    ha: "Idan wannan gaggawa ne, ku kira Rehabify a 0806 152 5811 ko ku je asibiti mafi kusa yanzu.",
  },
  consent_health_data: {
    en: "I agree that Rehabify can use the health information I give for my care.",
    pcm: "I agree make Rehabify use the health information wey I give for my care.",
    yo: "Mo gbà kí Rehabify lo ìsọfúnni ìlera tí mo fún wọn fún ìtọ́jú mi.",
    ig: "Ekwere m ka Rehabify jiri ozi ahụike m nyere maka nlekọta m.",
    ha: "Na yarda Rehabify ta yi amfani da bayanan lafiya da na bayar don kulawata.",
  },
  consent_share_with_clinician: {
    en: "I agree that a Rehabify clinician can see my answers and contact me.",
    pcm: "I agree make Rehabify clinician see my answers and contact me.",
    yo: "Mo gbà kí oníṣègùn Rehabify rí àwọn ìdáhùn mi kí ó sì kàn sí mi.",
    ig: "Ekwere m ka onye ọkachamara Rehabify hụ azịza m ma kpọtụrụ m.",
    ha: "Na yarda ma'aikacin lafiya na Rehabify ya ga amsoshina kuma ya tuntuɓe ni.",
  },
  consent_share_outcome_with_hmo: {
    en: "Share a short summary of my outcome with my HMO (optional).",
    pcm: "Share small summary of my result with my HMO (optional).",
    yo: "Ẹ pín àkópọ̀ kúkúrú àbájáde mi pẹ̀lú HMO mi (kò pọn dandan).",
    ig: "Kesaa nchịkọta dị mkpirikpi nke nsonaazụ m na HMO m (nhọrọ).",
    ha: "A raba taƙaitaccen bayanin sakamakona da HMO ɗina (ba dole ba).",
  },
  consent_whatsapp_followup: {
    en: "Joy can check in with me on WhatsApp about my recovery (optional).",
    pcm: "Joy fit check on me for WhatsApp about how I dey recover (optional).",
    yo: "Joy lè béèrè nípa ìmúbọ̀sípò mi lórí WhatsApp (kò pọn dandan).",
    ig: "Joy nwere ike ịjụ m maka mgbake m na WhatsApp (nhọrọ).",
    ha: "Joy za ta iya tambaye ni game da farfaɗowata a WhatsApp (ba dole ba).",
  },
  required: { en: "(required)", pcm: "(you must tick am)", yo: "(ó pọn dandan)", ig: "(ọ dị mkpa)", ha: "(dole ne)" },
  yearBorn: { en: "What year were you born?", pcm: "Which year you born?", yo: "Ọdún wo ni a bí yín?", ig: "Afọ ole ka a mụrụ gị?", ha: "A wace shekara aka haife ku?" },
  yearExample: { en: "e.g. 1985", pcm: "like 1985", yo: "bí 1985", ig: "dịka 1985", ha: "misali 1985" },
  continue: { en: "Continue", pcm: "Continue", yo: "Tẹ̀síwájú", ig: "Gaa n'ihu", ha: "Ci gaba" },

  // Phone check
  verifyTitle: { en: "Confirm your phone number", pcm: "Confirm your phone number", yo: "Ẹ jẹ́rìí nọ́ńbà fóònù yín", ig: "Kwenye nọmba ekwentị gị", ha: "Ku tabbatar da lambar wayarku" },
  verifyLead: { en: "We'll confirm it's you on {phone}.", pcm: "We go confirm say na you, for {phone}.", yo: "A máa jẹ́rìí pé ẹ̀yin ni, lórí {phone}.", ig: "Anyị ga-akwado na ọ bụ gị, na {phone}.", ha: "Za mu tabbatar cewa ku ne, a {phone}." },
  verifyWhatsApp: { en: "Verify with WhatsApp", pcm: "Verify with WhatsApp", yo: "Jẹ́rìí pẹ̀lú WhatsApp", ig: "Kwenye site na WhatsApp", ha: "Tabbatar ta WhatsApp" },
  sendText: { en: "Send me a text instead", pcm: "Send me SMS instead", yo: "Fi àtẹ̀jíṣẹ́ ránṣẹ́ sí mi dípò rẹ̀", ig: "Zitere m ozi ederede kama", ha: "A aiko min saƙon tes maimakon haka" },
  waInstructions: {
    en: "WhatsApp should have opened with a message to Joy. Press send, then come back here. This page moves on by itself.",
    pcm: "WhatsApp suppose don open with message to Joy. Press send, then come back here. This page go move by itself.",
    yo: "WhatsApp yẹ kí ó ti ṣí pẹ̀lú ọ̀rọ̀ sí Joy. Ẹ tẹ send, lẹ́yìn náà ẹ padà síbí. Ojú-ìwé yìí máa tẹ̀síwájú fúnra rẹ̀.",
    ig: "WhatsApp kwesịrị imepe na ozi nye Joy. Pịa zipu, wee laghachi ebe a. Ibe a ga-aga n'ihu n'onwe ya.",
    ha: "Ya kamata WhatsApp ta buɗe da saƙo zuwa ga Joy. Ku danna aika, sannan ku dawo nan. Wannan shafin zai ci gaba da kansa.",
  },
  openWhatsAppAgain: { en: "Open WhatsApp again", pcm: "Open WhatsApp again", yo: "Ṣí WhatsApp lẹ́ẹ̀kan sí i", ig: "Mepee WhatsApp ọzọ", ha: "Sake buɗe WhatsApp" },
  waitingMessage: { en: "Waiting for your message…", pcm: "We dey wait for your message…", yo: "À ń dúró de ọ̀rọ̀ yín…", ig: "Anyị na-echere ozi gị…", ha: "Muna jiran saƙonku…" },
  useTextInstead: { en: "Use a text message instead", pcm: "Use SMS instead", yo: "Lo àtẹ̀jíṣẹ́ dípò rẹ̀", ig: "Jiri ozi ederede kama", ha: "Yi amfani da saƙon tes maimakon haka" },

  // The check
  allSet: { en: "You're all set", pcm: "You don ready", yo: "Ẹ ti ṣetán", ig: "Ị dịla njikere", ha: "Kun shirya" },
  allSetLead: {
    en: "Joy will guide you through short questions. Captions are on, and you can switch to text only at any time.",
    pcm: "Joy go guide you through short questions. Captions dey on, and you fit change to text only anytime.",
    yo: "Joy máa tọ́ yín sọ́nà nínú àwọn ìbéèrè kúkúrú. Àkọlé wà ní títan, ẹ sì lè yí padà sí ọ̀rọ̀ nìkan nígbàkígbà.",
    ig: "Joy ga-eduzi gị site n'ajụjụ ndị dị mkpirikpi. Ndepụta okwu gbanyere, ị nwekwara ike ịgbanwe gaa na naanị ederede n'oge ọ bụla.",
    ha: "Joy za ta jagorance ku cikin gajerun tambayoyi. Rubutun kalmomi yana kunne, kuma kuna iya canzawa zuwa rubutu kawai a kowane lokaci.",
  },
  startMyCheck: { en: "Start my check", pcm: "Start my check", yo: "Bẹ̀rẹ̀ àyẹ̀wò mi", ig: "Malite nlele m", ha: "Fara binciken nawa" },
  showQuestionNow: { en: "Show the question now", pcm: "Show the question now", yo: "Fi ìbéèrè hàn báyìí", ig: "Gosi ajụjụ ugbu a", ha: "Nuna tambayar yanzu" },
  joyGuide: { en: "Joy · AI guide", pcm: "Joy · AI guide", yo: "Joy · Olùtọ́sọ́nà AI", ig: "Joy · Onye nduzi AI", ha: "Joy · Jagorar AI" },
  changeLastAnswer: { en: "Change my last answer", pcm: "Change my last answer", yo: "Yí ìdáhùn mi tó kẹ́yìn padà", ig: "Gbanwee azịza m ikpeazụ", ha: "Canza amsata ta ƙarshe" },
  checkEnded: { en: "This check has ended", pcm: "This check don end", yo: "Àyẹ̀wò yìí ti parí", ig: "Nlele a agwụla", ha: "Wannan binciken ya ƙare" },
  checkEndedLead: { en: "Open the link from your HMO again to carry on.", pcm: "Open the link wey your HMO send again to continue.", yo: "Ẹ ṣí ìjápọ̀ láti HMO yín lẹ́ẹ̀kan sí i láti tẹ̀síwájú.", ig: "Mepee njikọ si HMO gị ọzọ ka ị gaa n'ihu.", ha: "Ku sake buɗe hanyar haɗin daga HMO ɗinku don ci gaba." },
  tickAtLeastOne: { en: "Tick at least one", pcm: "Tick at least one", yo: "Fi àmì sí ọ̀kan ó kéré tán", ig: "Kaa akara ma ọ dịkarịa ala otu", ha: "Zaɓi aƙalla ɗaya" },
  chooseNumber: { en: "Choose a number", pcm: "Choose one number", yo: "Yan nọ́ńbà kan", ig: "Họrọ otu nọmba", ha: "Zaɓi lamba" },
  iAgree: { en: "I agree", pcm: "I agree", yo: "Mo gbà", ig: "Ekwere m", ha: "Na yarda" },
  yes: { en: "Yes", pcm: "Yes", yo: "Bẹ́ẹ̀ni", ig: "Ee", ha: "Ee" },
  no: { en: "No", pcm: "No", yo: "Rárá", ig: "Mba", ha: "A'a" },
  step: { en: "Step {n} of {total}", pcm: "Step {n} of {total}", yo: "Ìgbésẹ̀ {n} nínú {total}", ig: "Nzọụkwụ {n} n'ime {total}", ha: "Mataki {n} cikin {total}" },
  stage_safety: { en: "Safety questions", pcm: "Safety questions", yo: "Ìbéèrè ààbò", ig: "Ajụjụ nchekwa", ha: "Tambayoyin tsaro" },
  stage_pain: { en: "About your pain", pcm: "About your pain", yo: "Nípa ìrora yín", ig: "Gbasara mgbu gị", ha: "Game da ciwonku" },
  stage_movement: { en: "A simple movement", pcm: "One simple movement", yo: "Ìṣísẹ̀ kan tó rọrùn", ig: "Otu mmegharị dị mfe", ha: "Motsi mai sauƙi" },
  stage_result: { en: "Your result", pcm: "Your result", yo: "Àbájáde yín", ig: "Nsonaazụ gị", ha: "Sakamakonku" },

  // Results
  yourPlan: { en: "Your exercise plan", pcm: "Your exercise plan", yo: "Ètò eré ìdárayá yín", ig: "Atụmatụ mmega ahụ gị", ha: "Shirin motsa jikinku" },
  openMyPlan: { en: "Open my plan", pcm: "Open my plan", yo: "Ṣí ètò mi", ig: "Mepee atụmatụ m", ha: "Buɗe shirina" },
  forWeeks: { en: "For {n} weeks", pcm: "For {n} weeks", yo: "Fún ọ̀sẹ̀ {n}", ig: "Maka izu {n}", ha: "Na makonni {n}" },
  physioWillLook: { en: "A physiotherapist will look at this with you", pcm: "Physiotherapist go look this matter with you", yo: "Physiotherapist kan yóò wo èyí pẹ̀lú yín", ig: "Physiotherapist ga-elere nke a anya na gị", ha: "Physiotherapist zai duba wannan tare da ku" },
  physioWillContact: { en: "A physiotherapist will contact you", pcm: "Physiotherapist go contact you", yo: "Physiotherapist kan yóò kàn sí yín", ig: "Physiotherapist ga-akpọtụrụ gị", ha: "Physiotherapist zai tuntuɓe ku" },
  requestCancelled: { en: "Your request is cancelled", pcm: "Your request don cancel", yo: "A ti fagilé ìbéèrè yín", ig: "Ewepụla arịrịọ gị", ha: "An soke buƙatarku" },
  yourReference: { en: "Your reference is", pcm: "Your reference na", yo: "Nọ́ńbà ìtọ́kasí yín ni", ig: "Nọmba ntụaka gị bụ", ha: "Lambar shaidarku ita ce" },
  callRehabify: { en: "Call Rehabify on 0806 152 5811", pcm: "Call Rehabify for 0806 152 5811", yo: "Pe Rehabify lórí 0806 152 5811", ig: "Kpọọ Rehabify na 0806 152 5811", ha: "Kira Rehabify a 0806 152 5811" },
  addNote: { en: "Add a note for the physiotherapist", pcm: "Add note for the physiotherapist", yo: "Fi àkọsílẹ̀ kan sílẹ̀ fún physiotherapist", ig: "Tinye ndetu maka physiotherapist", ha: "Ƙara bayani ga physiotherapist" },
  cancelRequest: { en: "Cancel my request", pcm: "Cancel my request", yo: "Fagilé ìbéèrè mi", ig: "Kagbuo arịrịọ m", ha: "Soke buƙatata" },
  stepReceived: { en: "We have your request", pcm: "We don get your request", yo: "A ti gba ìbéèrè yín", ig: "Anyị enwetala arịrịọ gị", ha: "Mun karɓi buƙatarku" },
  stepAccepted: { en: "A physiotherapist has your case", pcm: "Physiotherapist don take your case", yo: "Physiotherapist kan ti gba ọ̀rọ̀ yín", ig: "Physiotherapist ewerela okwu gị", ha: "Physiotherapist ya karɓi batunku" },
  stepContacted: { en: "They've contacted you", pcm: "Dem don contact you", yo: "Wọ́n ti kàn sí yín", ig: "Ha akpọtụrụla gị", ha: "Sun tuntuɓe ku" },
  stepScheduled: { en: "Your appointment is booked", pcm: "Your appointment don book", yo: "A ti ṣètò ìpàdé yín", ig: "Edebela oge ọhụhụ gị", ha: "An tsara ganawarku" },
  getHelpNow: { en: "Get medical help now", pcm: "Get medical help now now", yo: "Ẹ wá ìrànlọ́wọ́ ìṣègùn báyìí", ig: "Nweta enyemaka ahụike ugbu a", ha: "Ku nemi taimakon likita yanzu" },
  // More of the check, the result, the urgent screen and "Talk to a person"
  watchJoyAgain: { en: "Watch Joy again", pcm: "Watch Joy again", yo: "Wo Joy lẹ́ẹ̀kan sí i", ig: "Lelee Joy ọzọ", ha: "Sake kallon Joy" },
  transcript: { en: "Transcript", pcm: "Transcript", yo: "Àkọsílẹ̀ ọ̀rọ̀", ig: "Ederede okwu", ha: "Rubutun magana" },
  videoFailed: { en: "The video didn't load. Try it again", pcm: "The video no load. Try am again", yo: "Fídíò náà kò ṣí. Ẹ tún gbìyànjú", ig: "Vidiyo ahụ ebughị. Nwalee ọzọ", ha: "Bidiyon bai buɗe ba. Sake gwadawa" },
  continueWith: { en: "Continue with {n}", pcm: "Continue with {n}", yo: "Tẹ̀síwájú pẹ̀lú {n}", ig: "Gaa n'ihu na {n}", ha: "Ci gaba da {n}" },
  chooseRange: { en: "Choose a number from {min} to {max}", pcm: "Choose number from {min} to {max}", yo: "Yan nọ́ńbà láti {min} dé {max}", ig: "Họrọ nọmba site na {min} ruo {max}", ha: "Zaɓi lamba daga {min} zuwa {max}" },
  scaleNone: { en: "{n} = none", pcm: "{n} = nothing", yo: "{n} = kò sí", ig: "{n} = ọ dịghị", ha: "{n} = babu" },
  scaleWorst: { en: "{n} = the worst", pcm: "{n} = the worst", yo: "{n} = èyí tó burú jùlọ", ig: "{n} = nke kacha njọ", ha: "{n} = mafi muni" },
  numberRange: { en: "A number from {min} to {max}", pcm: "Number from {min} to {max}", yo: "Nọ́ńbà láti {min} dé {max}", ig: "Nọmba site na {min} ruo {max}", ha: "Lamba daga {min} zuwa {max}" },
  aNumber: { en: "A number", pcm: "Number", yo: "Nọ́ńbà kan", ig: "Otu nọmba", ha: "Lamba" },
  planCheckins: {
    en: "Joy will check in on WhatsApp on day 2, 7 and 14. Your plan shows each exercise, with a 3D demonstration where we have one.",
    pcm: "Joy go check on you for WhatsApp for day 2, 7 and 14. Your plan dey show each exercise, with 3D demonstration where we get am.",
    yo: "Joy máa béèrè nípa yín lórí WhatsApp ní ọjọ́ 2, 7 àti 14. Ètò yín ń fi eré ìdárayá kọ̀ọ̀kan hàn, pẹ̀lú àfihàn 3D níbi tí a bá ní i.",
    ig: "Joy ga-ajụ maka gị na WhatsApp n'ụbọchị 2, 7 na 14. Atụmatụ gị na-egosi mmega ahụ ọ bụla, ya na ngosipụta 3D ebe anyị nwere ya.",
    ha: "Joy za ta tambaye ku a WhatsApp a rana ta 2, 7 da 14. Shirinku yana nuna kowane motsa jiki, tare da nunin 3D inda muke da shi.",
  },
  planDemoCheckins: {
    en: "In a real check, the plan opens here and Joy checks in on WhatsApp on day 2, 7 and 14.",
    pcm: "For real check, the plan go open here and Joy go check on you for WhatsApp for day 2, 7 and 14.",
    yo: "Nínú àyẹ̀wò gidi, ètò náà máa ṣí síbí, Joy sì máa béèrè nípa yín lórí WhatsApp ní ọjọ́ 2, 7 àti 14.",
    ig: "N'ezigbo nlele, atụmatụ ahụ ga-emepe ebe a, Joy ga-ajụkwa maka gị na WhatsApp n'ụbọchị 2, 7 na 14.",
    ha: "A cikin bincike na gaske, shirin zai buɗe a nan kuma Joy za ta tambaye ku a WhatsApp a rana ta 2, 7 da 14.",
  },
  stopSharpPain: {
    en: 'Stop any exercise that causes sharp pain. If anything gets worse, tap "Talk to a person".',
    pcm: 'Stop any exercise wey dey cause sharp pain. If anything worse, tap "Talk to person".',
    yo: 'Ẹ dá eré ìdárayá èyíkéyìí tó bá ń fa ìrora mímú dúró. Tí nǹkan kan bá burú sí i, ẹ tẹ "Bá ènìyàn sọ̀rọ̀".',
    ig: 'Kwụsị mmega ahụ ọ bụla na-akpata mgbu dị nkọ. Ọ bụrụ na ihe ọ bụla ka njọ, pịa "Gwa mmadụ okwu".',
    ha: 'Ku daina duk wani motsa jiki da ke haifar da ciwo mai tsanani. Idan wani abu ya ƙara muni, ku taɓa "Yi magana da mutum".',
  },
  pausedCheck: {
    en: "We've paused your check. A licensed Rehabify physiotherapist will contact you.",
    pcm: "We don pause your check. Licensed Rehabify physiotherapist go contact you.",
    yo: "A ti dá àyẹ̀wò yín dúró. Physiotherapist Rehabify tó ní ìwé àṣẹ yóò kàn sí yín.",
    ig: "Anyị akwụsịtụla nlele gị. Physiotherapist Rehabify nwere ikike ga-akpọtụrụ gị.",
    ha: "Mun dakatar da binciken ku. Physiotherapist na Rehabify mai lasisi zai tuntuɓe ku.",
  },
  expectHear: { en: "Expect to hear from them {when}.", pcm: "Dem go reach you {when}.", yo: "Ẹ retí láti gbọ́ láti ọ̀dọ̀ wọn {when}.", ig: "Tụrụ anya ịnụ n'aka ha {when}.", ha: "Ku sa ran jin daga gare su {when}." },
  todayBy: { en: "today by {time}", pcm: "today before {time}", yo: "lónìí ní {time}", ig: "taa tupu {time}", ha: "yau kafin {time}" },
  dayBy: { en: "by {day}, {time}", pcm: "before {day}, {time}", yo: "ní {day}, {time}", ig: "tupu {day}, {time}", ha: "kafin {day}, {time}" },
  ch_whatsapp_call: { en: "By a WhatsApp call", pcm: "Through WhatsApp call", yo: "Nípasẹ̀ ìpè WhatsApp", ig: "Site na oku WhatsApp", ha: "Ta kiran WhatsApp" },
  ch_video: { en: "By a video call", pcm: "Through video call", yo: "Nípasẹ̀ ìpè fídíò", ig: "Site na oku vidiyo", ha: "Ta kiran bidiyo" },
  ch_in_person: { en: "By a visit to a clinic", pcm: "Through visit to clinic", yo: "Nípasẹ̀ àbẹ̀wò sí ilé ìwòsàn", ig: "Site na nleta n'ụlọ ọgwụ", ha: "Ta ziyarar asibiti" },
  ch_home: { en: "By a home visit", pcm: "Through home visit", yo: "Nípasẹ̀ àbẹ̀wò sí ilé", ig: "Site na nleta n'ụlọ", ha: "Ta ziyarar gida" },
  ch_phone: { en: "By phone", pcm: "Through phone", yo: "Nípasẹ̀ fóònù", ig: "Site na ekwentị", ha: "Ta waya" },
  tm_morning: { en: "in the morning", pcm: "for morning", yo: "ní òwúrọ̀", ig: "n'ụtụtụ", ha: "da safe" },
  tm_afternoon: { en: "in the afternoon", pcm: "for afternoon", yo: "ní ọ̀sán", ig: "n'ehihie", ha: "da rana" },
  tm_evening: { en: "in the evening", pcm: "for evening", yo: "ní ìrọ̀lẹ́", ig: "na mgbede", ha: "da yamma" },
  tm_any: { en: "at any time", pcm: "anytime", yo: "nígbàkígbà", ig: "n'oge ọ bụla", ha: "a kowane lokaci" },
  stepDoneSr: { en: " (done)", pcm: " (e don do)", yo: " (ó ti ṣe)", ig: " (emechara)", ha: " (an gama)" },
  stepNotYetSr: { en: " (not yet)", pcm: " (e never do)", yo: " (kò tíì ṣe)", ig: " (ọ bụbeghị)", ha: " (ba tukuna)" },
  demoNoContact: { en: "Demo: no one will contact you.", pcm: "Demo: nobody go contact you.", yo: "Àpẹẹrẹ: ẹnikẹ́ni kò ní kàn sí yín.", ig: "Ngosipụta: ọ dịghị onye ga-akpọtụrụ gị.", ha: "Gwaji: babu wanda zai tuntuɓe ku." },
  cancelledDone: {
    en: "Your request is cancelled. If you need help later, open your link again or message Joy.",
    pcm: "Your request don cancel. If you need help later, open your link again or message Joy.",
    yo: "A ti fagilé ìbéèrè yín. Tí ẹ bá nílò ìrànlọ́wọ́ lẹ́yìn náà, ẹ ṣí ìjápọ̀ yín lẹ́ẹ̀kan sí i tàbí kí ẹ fi ọ̀rọ̀ ránṣẹ́ sí Joy.",
    ig: "Ewepụla arịrịọ gị. Ọ bụrụ na ị chọọ enyemaka ma emechaa, mepee njikọ gị ọzọ ma ọ bụ zitere Joy ozi.",
    ha: "An soke buƙatarku. Idan kuna buƙatar taimako daga baya, ku sake buɗe hanyar haɗinku ko ku aika wa Joy saƙo.",
  },
  noteDone: { en: "Thanks. Your note is with the physiotherapist.", pcm: "Thank you. Your note don reach the physiotherapist.", yo: "Ẹ ṣé. Àkọsílẹ̀ yín ti dé ọ̀dọ̀ physiotherapist.", ig: "Daalụ. Ndetu gị dị n'aka physiotherapist.", ha: "Na gode. Bayaninku ya isa ga physiotherapist." },
  yourNote: { en: "Your note", pcm: "Your note", yo: "Àkọsílẹ̀ yín", ig: "Ndetu gị", ha: "Bayaninku" },
  whyCancel: { en: "Why are you cancelling? (optional)", pcm: "Why you wan cancel? (optional)", yo: "Kí ló dé tí ẹ fi ń fagilé? (kò pọn dandan)", ig: "Gịnị mere ị na-akagbu? (nhọrọ)", ha: "Me yasa kuke sokewa? (ba dole ba)" },
  back: { en: "Back", pcm: "Go back", yo: "Padà sẹ́yìn", ig: "Laghachi", ha: "Koma baya" },
  sendNote: { en: "Send note", pcm: "Send note", yo: "Fi àkọsílẹ̀ ránṣẹ́", ig: "Zipu ndetu", ha: "Aika bayani" },
  cancelRequestBtn: { en: "Cancel request", pcm: "Cancel request", yo: "Fagilé ìbéèrè", ig: "Kagbuo arịrịọ", ha: "Soke buƙata" },
  orHospital: {
    en: "Or go to the nearest hospital emergency department straight away. In Lagos, you can also call",
    pcm: "Or go the nearest hospital emergency department sharp sharp. For Lagos, you fit also call",
    yo: "Tàbí kí ẹ lọ sí ẹ̀ka pàjáwìrì ilé ìwòsàn tó súnmọ́ yín jùlọ lẹ́sẹ̀kẹsẹ̀. Ní Èkó, ẹ tún lè pe",
    ig: "Ma ọ bụ gaa na ngalaba mberede nke ụlọ ọgwụ kacha nso ozugbo. Na Lagos, ị nwekwara ike ịkpọ",
    ha: "Ko ku je sashen gaggawa na asibiti mafi kusa nan take. A Legas, kuna iya kiran",
  },
  orgEmergency: { en: "Call {org}'s emergency line: {phone}", pcm: "Call {org} emergency line: {phone}", yo: "Pe nọ́ńbà pàjáwìrì {org}: {phone}", ig: "Kpọọ ahịrị mberede {org}: {phone}", ha: "Kira layin gaggawa na {org}: {phone}" },
  urgentDemo: {
    en: "Demo: in a real check, a Rehabify clinician would be told now. No one is told in a demo.",
    pcm: "Demo: for real check, Rehabify clinician go hear am now. Nobody dey hear am for demo.",
    yo: "Àpẹẹrẹ: nínú àyẹ̀wò gidi, a máa sọ fún oníṣègùn Rehabify báyìí. A kò sọ fún ẹnikẹ́ni nínú àpẹẹrẹ.",
    ig: "Ngosipụta: n'ezigbo nlele, a ga-agwa onye ọkachamara Rehabify ugbu a. A naghị agwa onye ọ bụla na ngosipụta.",
    ha: "Gwaji: a cikin bincike na gaske, za a sanar da ma'aikacin lafiya na Rehabify yanzu. Ba a sanar da kowa a gwaji ba.",
  },
  urgentTold: { en: "A Rehabify clinician has been told.", pcm: "We don tell Rehabify clinician.", yo: "A ti sọ fún oníṣègùn Rehabify.", ig: "A gwala onye ọkachamara Rehabify.", ha: "An sanar da ma'aikacin lafiya na Rehabify." },
  urgentTelling: {
    en: "We're telling a Rehabify clinician now. Don't wait for them: call or go to a hospital if you need to.",
    pcm: "We dey tell Rehabify clinician now. No wait for dem: call or go hospital if you need am.",
    yo: "À ń sọ fún oníṣègùn Rehabify báyìí. Ẹ má ṣe dúró dè wọ́n: ẹ pe tàbí kí ẹ lọ sí ilé ìwòsàn tí ẹ bá nílò.",
    ig: "Anyị na-agwa onye ọkachamara Rehabify ugbu a. Echela ha: kpọọ ma ọ bụ gaa n'ụlọ ọgwụ ma ọ bụrụ na ọ dị mkpa.",
    ha: "Muna sanar da ma'aikacin lafiya na Rehabify yanzu. Kada ku jira su: ku kira ko ku je asibiti idan kuna buƙata.",
  },
  findHospital: { en: "Find a hospital in {org}'s network", pcm: "Find hospital for {org} network", yo: "Wá ilé ìwòsàn nínú nẹ́tíwọ̀ọ̀kì {org}", ig: "Chọta ụlọ ọgwụ na netwọk {org}", ha: "Nemo asibiti a cibiyar {org}" },
  chooseState: { en: "Choose your state", pcm: "Choose your state", yo: "Yan ìpínlẹ̀ yín", ig: "Họrọ steeti gị", ha: "Zaɓi jiharku" },
  noFacilities: {
    en: "No facilities listed for this state. Go to the nearest hospital.",
    pcm: "No hospital dey the list for this state. Go the nearest hospital.",
    yo: "Kò sí ilé ìwòsàn kankan nínú àkójọ fún ìpínlẹ̀ yìí. Ẹ lọ sí ilé ìwòsàn tó súnmọ́ yín jùlọ.",
    ig: "Enweghị ụlọ ọgwụ edepụtara maka steeti a. Gaa n'ụlọ ọgwụ kacha nso.",
    ha: "Babu asibitin da aka jera don wannan jiha. Ku je asibiti mafi kusa.",
  },
  callNumber: { en: "Call {phone}", pcm: "Call {phone}", yo: "Pe {phone}", ig: "Kpọọ {phone}", ha: "Kira {phone}" },
  helpTitle: { en: "Talk to a physiotherapist", pcm: "Talk to physiotherapist", yo: "Bá physiotherapist sọ̀rọ̀", ig: "Gwa physiotherapist okwu", ha: "Yi magana da physiotherapist" },
  helpLead: {
    en: "A licensed Rehabify physiotherapist will contact you, usually within one working day. Your check pauses until then.",
    pcm: "Licensed Rehabify physiotherapist go contact you, normally inside one working day. Your check go pause till then.",
    yo: "Physiotherapist Rehabify tó ní ìwé àṣẹ yóò kàn sí yín, nígbà gbogbo láàárín ọjọ́ iṣẹ́ kan. Àyẹ̀wò yín yóò dúró títí di ìgbà náà.",
    ig: "Physiotherapist Rehabify nwere ikike ga-akpọtụrụ gị, na-abụkarị n'ime otu ụbọchị ọrụ. Nlele gị ga-akwụsịtụ ruo mgbe ahụ.",
    ha: "Physiotherapist na Rehabify mai lasisi zai tuntuɓe ku, yawanci cikin rana ɗaya ta aiki. Binciken ku zai tsaya har zuwa lokacin.",
  },
  howTalk: { en: "How would you like to talk?", pcm: "How you wan talk?", yo: "Báwo ni ẹ ṣe fẹ́ sọ̀rọ̀?", ig: "Kedu ka ị chọrọ isi kparịta?", ha: "Ta yaya kuke so ku yi magana?" },
  hc_whatsapp_call: { en: "WhatsApp call", pcm: "WhatsApp call", yo: "Ìpè WhatsApp", ig: "Oku WhatsApp", ha: "Kiran WhatsApp" },
  hc_video: { en: "Video call", pcm: "Video call", yo: "Ìpè fídíò", ig: "Oku vidiyo", ha: "Kiran bidiyo" },
  hc_in_person: { en: "At a clinic", pcm: "For clinic", yo: "Ní ilé ìwòsàn", ig: "N'ụlọ ọgwụ", ha: "A asibiti" },
  hc_home: { en: "Home visit", pcm: "Home visit", yo: "Àbẹ̀wò sí ilé", ig: "Nleta n'ụlọ", ha: "Ziyarar gida" },
  bestTime: { en: "Best time to reach you", pcm: "Best time to reach you", yo: "Àkókò tó dára jùlọ láti kàn sí yín", ig: "Oge kacha mma iji kpọtụrụ gị", ha: "Lokaci mafi dacewa don tuntuɓar ku" },
  bt_morning: { en: "Morning", pcm: "Morning", yo: "Òwúrọ̀", ig: "Ụtụtụ", ha: "Safe" },
  bt_afternoon: { en: "Afternoon", pcm: "Afternoon", yo: "Ọ̀sán", ig: "Ehihie", ha: "Rana" },
  bt_evening: { en: "Evening", pcm: "Evening", yo: "Ìrọ̀lẹ́", ig: "Mgbede", ha: "Yamma" },
  bt_any: { en: "Any time", pcm: "Anytime", yo: "Nígbàkígbà", ig: "Oge ọ bụla", ha: "Kowane lokaci" },
  yourNumber: { en: "Your number", pcm: "Your number", yo: "Nọ́ńbà yín", ig: "Nọmba gị", ha: "Lambarku" },
  useHmoNumber: { en: "We'll use the number on your HMO record: {phone}", pcm: "We go use the number wey dey your HMO record: {phone}", yo: "A máa lo nọ́ńbà tó wà nínú àkọsílẹ̀ HMO yín: {phone}", ig: "Anyị ga-eji nọmba dị na ndekọ HMO gị: {phone}", ha: "Za mu yi amfani da lambar da ke cikin bayanan HMO ɗinku: {phone}" },
  useOtherNumber: { en: "Use a different number", pcm: "Use another number", yo: "Lo nọ́ńbà mìíràn", ig: "Jiri nọmba ọzọ", ha: "Yi amfani da wata lamba" },
  askContact: { en: "Ask a physiotherapist to contact me", pcm: "Make physiotherapist contact me", yo: "Ní kí physiotherapist kàn sí mi", ig: "Rịọ ka physiotherapist kpọtụrụ m", ha: "A ce physiotherapist ya tuntuɓe ni" },
} satisfies Record<string, L>;

export type UiKey = keyof typeof UI;

/** A screen text in the member's language (English when there's no translation). */
export function t(locale: string | null | undefined, key: UiKey, vars?: Record<string, string | number>): string {
  const entry = UI[key] as L;
  let text = (locale && locale !== "en" ? (entry as Record<string, string | undefined>)[locale] : undefined) ?? entry.en;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, String(v));
  return text;
}

const STAGE_KEYS: Record<string, UiKey> = {
  "Safety questions": "stage_safety",
  "About your pain": "stage_pain",
  "A simple movement": "stage_movement",
  "Your result": "stage_result",
};
/** The progress label (lib/care/session/view.ts progressFor) in the member's language. */
export function stageLabel(locale: string | null | undefined, english: string): string {
  const key = STAGE_KEYS[english];
  return key ? t(locale, key) : english;
}
