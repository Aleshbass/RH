import { permanentRedirect } from 'next/navigation'

/** Old FAQ link: the help centre has every question. */
export default function FAQsPage() {
  permanentRedirect('/help')
}
