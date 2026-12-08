/**
 * The help centre (/help). Answers follow the published policies; when a policy changes, change
 * the answer here too:
 * - cancellations, refunds, charges: Payment Policy 3.6, 4.2-4.6, 5.1 (lib/legal/paymentPolicy.ts)
 * - confirmation: Payment Policy summary; emergencies: Terms 3.5 (lib/legal/termsOfService.ts)
 * Every question here is shown on the page and in its FAQ structured data.
 */
import { REHABIFY_PHONE } from '@/lib/redFlags'

export type HelpLink = { href: string; label: string }
export type HelpQuestion = { id: string; question: string; answer: string; link?: HelpLink }
export type HelpTopic = { id: string; title: string; questions: HelpQuestion[] }

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'booking',
    title: 'Booking and visits',
    questions: [
      {
        id: 'how-to-book',
        question: 'How do I book a physiotherapist?',
        answer:
          'Choose a service, pick a physiotherapist and a time, and pay. Or tell Joy on WhatsApp what is wrong, and Joy will help you choose and book.',
        link: { href: '/get-care', label: 'Book physiotherapy' },
      },
      {
        id: 'referral',
        question: 'Do I need a referral or a diagnosis?',
        answer:
          'No. You can start on your own. If a doctor has referred you, or you have scans or reports, share them with your physiotherapist in Records.',
      },
      {
        id: 'first-visit',
        question: 'What happens at the first visit?',
        answer:
          'Your physiotherapist asks about the problem and your health, looks at how you move, explains what they find and agrees a plan with you, usually including exercises to do at home.',
      },
      {
        id: 'video-or-home',
        question: 'Should I choose a video session or a home visit?',
        answer:
          'Video works from anywhere and suits many muscle and joint problems. Home visits are available in the areas we cover; choose your area when you book to see the travel charge. If you need to be seen in person, your physiotherapist will tell you.',
      },
      {
        id: 'confirmed',
        question: 'When is my booking confirmed?',
        answer: 'When your payment is verified and the physiotherapist accepts the booking.',
      },
      {
        id: 'family',
        question: 'Can I book for a family member?',
        answer: 'Yes. You can book for someone else, and add the people you look after in Care circle in your account.',
      },
      {
        id: 'change-physio',
        question: 'Can I change my physiotherapist?',
        answer: 'Yes. Tell Joy or contact us, and we will help you find another physiotherapist.',
        link: { href: '/contact', label: 'Contact us' },
      },
    ],
  },
  {
    id: 'payments',
    title: 'Payments and refunds',
    questions: [
      {
        id: 'cost',
        question: 'How much does it cost?',
        answer: 'Every Rehabify physiotherapist charges the same standard price for each service. You see the full price, including any travel charge, before you pay.',
        link: { href: '/pricing', label: 'See prices' },
      },
      {
        id: 'pay-later',
        question: 'Can I pay later?',
        answer: 'You can apply for MediLoan to spread the cost of your care.',
        link: { href: '/pay-later', label: 'About paying later' },
      },
      {
        id: 'cancel',
        question: 'How do I cancel or reschedule?',
        answer: 'In your account, by telling Joy, or by contacting us. The time we receive your request is the time that counts.',
      },
      {
        id: 'cancel-refund',
        question: 'Do I get a refund if I cancel?',
        answer:
          '24 hours or more before the visit: a full refund or a free reschedule. Between 2 and 24 hours before: one free reschedule within 14 days, or 50% of the session fee back. Less than 2 hours before, or if you miss it: no refund of the session fee. For home visits, the travel charge is refunded in full if the physiotherapist has not set off. If you cancel late because of a medical emergency, hospital admission, bereavement or another serious event, tell us within 72 hours.',
        link: { href: '/payment-policy', label: 'Payment Policy' },
      },
      {
        id: 'physio-cancels',
        question: 'What if my physiotherapist cancels or does not come?',
        answer: 'You choose another physiotherapist or time, or get a full refund including any travel charge.',
      },
      {
        id: 'refund-time',
        question: 'How long does a refund take?',
        answer:
          'We decide within 3 business days of having everything we need, and send approved refunds within 2 business days. Your bank normally credits the money 5 to 10 business days after that, to the card or account you paid with.',
      },
      {
        id: 'receipts',
        question: 'Where are my receipts?',
        answer: 'In your account under Invoices: every paid booking has a receipt you can open and download.',
      },
      {
        id: 'hmo-claim',
        question: 'Can I claim my visit back from my HMO?',
        answer:
          'Pay as normal, then open your receipt and choose Get a claim statement. Add your HMO name and enrollee number, print it or save it as a PDF, and send it with the receipt to your HMO. Your HMO decides what it pays back.',
      },
      {
        id: 'charged-twice',
        question: 'I was charged twice, or the wrong amount',
        answer: 'Tell us within 30 days. Once we have checked it, we refund the extra in full within 5 business days.',
        link: { href: '/contact', label: 'Contact us' },
      },
    ],
  },
  {
    id: 'care',
    title: 'Your care',
    questions: [
      {
        id: 'notes',
        question: 'Can I see my visit notes?',
        answer:
          'When your physiotherapist shares notes from a visit, they appear in your account under Records, in From your physio. Your whole record is also in Settings, Download your data.',
      },
      {
        id: 'unhappy',
        question: 'I am unhappy with a session. What can I do?',
        answer:
          'Tell us within 7 days of the visit. We look into it and reply within 10 business days. If the service was not delivered as described, we refund all or part of the fee or offer a free session with another physiotherapist.',
        link: { href: '/contact', label: 'Contact us' },
      },
      {
        id: 'joy',
        question: 'Is Joy my clinician?',
        answer: "No. Joy is Rehabify's WhatsApp assistant: Joy helps you start, book and stay on track. Your care is planned and led by a licensed physiotherapist.",
      },
    ],
  },
  {
    id: 'safety',
    title: 'Safety',
    questions: [
      {
        id: 'emergency',
        question: 'What should I do in an emergency?',
        answer: `Rehabify is not an emergency service. Go to the nearest hospital emergency department, or call Rehabify on ${REHABIFY_PHONE}. Do not wait for a reply from Joy or your physiotherapist.`,
      },
      {
        id: 'who-is-coming',
        question: 'How do I know who is coming to my home?',
        answer: "Before a home visit you see your physiotherapist's name, photo and licence number, and a 4-digit door code. Check the code at the door before you let them in.",
      },
    ],
  },
  {
    id: 'account',
    title: 'Your account and data',
    questions: [
      {
        id: 'download',
        question: 'How do I get a copy of my data?',
        answer: 'In your account, Settings, Download your data: a file with your profile, visits, visit notes, treatment plans, bookings, exercise programmes, invoices and payments.',
      },
      {
        id: 'who-sees',
        question: 'Who can see my record?',
        answer: 'The physiotherapists caring for you and, at a clinic, the clinic team. Settings shows everyone who opened your record in the last 6 months.',
        link: { href: '/privacy-policy', label: 'Privacy Policy' },
      },
      {
        id: 'delete',
        question: 'How do I delete my account?',
        answer: 'In your account, Settings, Delete your account. Visit notes, invoices and payments are kept for the time the law requires, under the name "Deleted user". Everything else is erased.',
      },
    ],
  },
  {
    id: 'professionals',
    title: 'For physiotherapists and clinics',
    questions: [
      {
        id: 'join-physio',
        question: 'How do I join as a physiotherapist?',
        answer: 'Apply online with your details and your practising licence. We check every application before you can see patients.',
        link: { href: '/physio-register', label: 'Apply to join' },
      },
      {
        id: 'clinic',
        question: 'I run a clinic. Can I use Rehabify?',
        answer: 'Yes. Clinics run their diary, records, billing and team on Rehabify, and can have a public page where patients request visits.',
        link: { href: '/platform/clinics', label: 'Rehabify for clinics' },
      },
    ],
  },
]
