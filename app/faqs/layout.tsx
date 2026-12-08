import type { Metadata } from 'next';
import { NOINDEX_METADATA } from '@/lib/seo/utils';

// /faqs redirects to the help centre (/help), which is the page to index.
export const metadata: Metadata = NOINDEX_METADATA;

export default function FaqsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
