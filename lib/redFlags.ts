/**
 * The red-flag check the website asks before care, in Joy's words and order
 * (joy/backend/app/triage/self_referral.py RED_FLAG_ITEMS). convex/findHelp.ts keeps the same ids.
 * Any of these means urgent medical care first, then physiotherapy once a doctor says it's safe.
 */
export const RED_FLAGS = [
  { id: '1', label: 'Chest pain, trouble breathing, or fainting' },
  { id: '2', label: 'New weakness, numbness, or trouble speaking' },
  { id: '3', label: 'Loss of bladder or bowel control' },
  { id: '4', label: 'Severe or rapidly worsening pain' },
  { id: '5', label: 'Unexplained weight loss, fever, or night sweats' },
  { id: '6', label: 'Recent major injury or accident' },
] as const

export const REHABIFY_PHONE = '0806 152 5811'
