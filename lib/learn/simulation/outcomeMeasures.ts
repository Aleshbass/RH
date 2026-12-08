/**
 * Outcome measures a learner can choose in a talking simulation (Dec 2026). `onRehabify`: the
 * measures physios can send and score on Rehabify today (lib/questionnaires/instruments.ts), so
 * students meet the same tools they'll use in practice. Ids are stored in cases: never rename one.
 */

export type OutcomeMeasure = {
  id: string
  name: string
  short: string
  group: 'Any condition' | 'Lower limb' | 'Spine' | 'Upper limb' | 'Balance and mobility' | 'Psychological'
  what: string
  onRehabify?: boolean
}

export const OUTCOME_MEASURES: OutcomeMeasure[] = [
  { id: 'psfs', name: 'Patient-Specific Functional Scale', short: 'PSFS', group: 'Any condition', what: 'The patient names 3–5 activities they struggle with and rates each 0–10', onRehabify: true },
  { id: 'nprs', name: 'Numeric Pain Rating Scale', short: 'NPRS', group: 'Any condition', what: 'Pain 0–10 now, at best and at worst', onRehabify: true },
  { id: 'grc', name: 'Global Rating of Change', short: 'GROC', group: 'Any condition', what: 'How much better or worse since treatment started', onRehabify: false },
  { id: 'eq5d', name: 'EQ-5D-5L', short: 'EQ-5D', group: 'Any condition', what: 'General health-related quality of life', onRehabify: false },
  { id: 'lefs', name: 'Lower Extremity Functional Scale', short: 'LEFS', group: 'Lower limb', what: '20 everyday and sport activities for any leg problem', onRehabify: true },
  { id: 'faam', name: 'Foot and Ankle Ability Measure', short: 'FAAM', group: 'Lower limb', what: 'Daily living and sport subscales for foot and ankle problems' },
  { id: 'koos', name: 'Knee injury and Osteoarthritis Outcome Score', short: 'KOOS', group: 'Lower limb', what: 'Knee pain, symptoms, function, sport and quality of life' },
  { id: 'oks', name: 'Oxford Knee Score', short: 'OKS', group: 'Lower limb', what: 'Knee pain and function, often used around knee replacement' },
  { id: 'ohs', name: 'Oxford Hip Score', short: 'OHS', group: 'Lower limb', what: 'Hip pain and function, often used around hip replacement' },
  { id: 'visa-a', name: 'VISA-A', short: 'VISA-A', group: 'Lower limb', what: 'Achilles tendinopathy severity' },
  { id: 'sts30', name: '30-second sit-to-stand', short: '30s STS', group: 'Lower limb', what: 'Stands from a chair in 30 seconds: leg strength and function' },
  { id: 'odi', name: 'Oswestry Disability Index', short: 'ODI', group: 'Spine', what: 'How low back pain limits daily life' },
  { id: 'rmdq', name: 'Roland-Morris Disability Questionnaire', short: 'RMDQ', group: 'Spine', what: '24 yes/no items on low back pain disability' },
  { id: 'startback', name: 'STarT Back Tool', short: 'STarT Back', group: 'Spine', what: 'Risk of a poor outcome with low back pain (low, medium, high)' },
  { id: 'ndi', name: 'Neck Disability Index', short: 'NDI', group: 'Spine', what: 'How neck pain limits daily life' },
  { id: 'spadi', name: 'Shoulder Pain and Disability Index', short: 'SPADI', group: 'Upper limb', what: 'Shoulder pain and disability', onRehabify: true },
  { id: 'quickdash', name: 'QuickDASH', short: 'QuickDASH', group: 'Upper limb', what: 'Function for any arm, shoulder or hand problem' },
  { id: 'tug', name: 'Timed Up and Go', short: 'TUG', group: 'Balance and mobility', what: 'Stand, walk 3 m, turn and sit: mobility and falls risk' },
  { id: 'berg', name: 'Berg Balance Scale', short: 'Berg', group: 'Balance and mobility', what: '14 balance tasks, mainly older adults and neurology' },
  { id: '6mwt', name: 'Six-minute walk test', short: '6MWT', group: 'Balance and mobility', what: 'Distance walked in 6 minutes: endurance' },
  { id: 'tsk', name: 'Tampa Scale of Kinesiophobia', short: 'TSK', group: 'Psychological', what: 'Fear of movement and re-injury' },
  { id: 'phq9', name: 'PHQ-9', short: 'PHQ-9', group: 'Psychological', what: 'Screens for depression' },
]

export const OUTCOME_BY_ID = new Map(OUTCOME_MEASURES.map((m) => [m.id, m]))
export const OUTCOME_GROUPS = [...new Set(OUTCOME_MEASURES.map((m) => m.group))]
