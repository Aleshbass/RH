/**
 * Homepage SEO: canonical link + one JSON-LD graph (organisation, website, FAQ).
 *
 * The homepage is a client component, so it cannot export `metadata`; React 19 hoists the
 * <link rel="canonical"> below into <head>. The root layout deliberately sets no canonical
 * (a layout canonical is inherited by every page).
 */

import { SITE_CONFIG } from '@/lib/seo/config';
import { HOME_FAQS } from '@/lib/seo/homeFaqs';
import { JsonLd, faqPageNode, organizationNode, websiteNode } from './StructuredData';

// The homepage FAQ, word for word (lib/seo/homeFaqs.ts, shared with components/landing/FAQ.tsx)
const HOMEPAGE_FAQS = HOME_FAQS;

export function HomePageSEO() {
  return (
    <>
      <link rel="canonical" href={SITE_CONFIG.url} />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            organizationNode(),
            websiteNode(),
            {
              '@type': 'WebPage',
              '@id': `${SITE_CONFIG.url}/#webpage`,
              url: SITE_CONFIG.url,
              name: SITE_CONFIG.title,
              description: SITE_CONFIG.description,
              isPartOf: { '@id': `${SITE_CONFIG.url}/#website` },
              about: { '@id': `${SITE_CONFIG.url}/#organization` },
              inLanguage: 'en-NG',
            },
            { ...faqPageNode(HOMEPAGE_FAQS), '@id': `${SITE_CONFIG.url}/#faq` },
          ],
        }}
      />
    </>
  );
}
