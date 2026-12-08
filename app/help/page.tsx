import type { Metadata } from 'next'
import { JsonLd, breadcrumbNode, faqPageNode } from '@/components/seo/StructuredData'
import { HelpCentre } from '@/components/help/HelpCentre'
import { HELP_TOPICS } from '@/lib/help/helpTopics'
import { SITE_CONFIG } from '@/lib/seo/config'
import { pageMetadata } from '@/lib/seo/utils'

export const metadata: Metadata = pageMetadata({
  title: 'Help centre',
  description: 'Answers about booking, payments and refunds, your care, safety and your data on Rehabify Health.',
  path: '/help',
})

/** The help centre (lib/help/helpTopics.ts). /faqs leads here. */
export default function HelpPage() {
  const all = HELP_TOPICS.flatMap((t) => t.questions)
  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            { ...faqPageNode(all), '@id': `${SITE_CONFIG.url}/help#faq` },
            breadcrumbNode([
              { name: 'Home', url: SITE_CONFIG.url },
              { name: 'Help centre', url: `${SITE_CONFIG.url}/help` },
            ]),
          ],
        }}
      />
      <div className="mx-auto max-w-4xl px-4 pb-20 pt-28 sm:px-6 md:pt-36">
        <h1 className="text-4xl font-semibold tracking-tight md:text-6xl">How can we help?</h1>
        <p className="mt-4 max-w-xl text-lg text-rh-ink/70">Answers about booking, payments, your care and your account.</p>
        <HelpCentre topics={HELP_TOPICS} />
      </div>
    </div>
  )
}
