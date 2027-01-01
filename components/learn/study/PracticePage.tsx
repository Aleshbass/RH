'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { LEARN_SKILLS } from '@/lib/learn/skills'
import { PracticeRun } from './LessonStudyPanel'
import { NextUp } from './NextUp'
import { StudyFrame } from './StudyFrame'
import { STUDY_PATH } from './studyApi'

/** /study/practice?skill=: ten questions on one weak topic. */
export function PracticePage() {
  const skill = useSearchParams().get('skill') ?? ''
  const [seed, setSeed] = useState(() => Date.now())
  return (
    <StudyFrame back={STUDY_PATH} title={LEARN_SKILLS.find((s) => s.id === skill)?.label ?? 'Practice'} scroll>
      <PracticeRun key={seed} scope={{ skill }} seed={seed} onAgain={() => setSeed(Date.now())} after={<NextUp />} />
    </StudyFrame>
  )
}
