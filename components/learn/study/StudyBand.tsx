'use client'

/** Study on Learn's home for visitors: each tool shown in a short demo. */

import Link from 'next/link'
import { ArrowRight } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../shared'
import { SchoolsStrip } from './SchoolsStrip'
import { StudyShow } from './StudyShow'
import { STUDY_PATH } from './studyApi'

/** Visitors: what studying here feels like. */
export function StudyBand() {
  return (
    <section id="study" className="scroll-mt-20 bg-learn-page px-4 py-12 sm:px-6 lg:py-16">
      <div className="mx-auto max-w-7xl">
        <div className="max-w-2xl">
          <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>Your lecture notes, ready to revise</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-rh-ink/60">Upload your slides, paste your notes or record the class. In about a minute you have everything you need to study it.</p>
        </div>
        <div className="mt-8">
          <StudyShow />
        </div>
        <Link href={STUDY_PATH} className={cn(pillInk, 'mt-8 h-12 px-7 text-[15px]')}>
          Try an example set <ArrowRight className="h-4 w-4" />
        </Link>
        <SchoolsStrip className="mt-14" />
      </div>
    </section>
  )
}
