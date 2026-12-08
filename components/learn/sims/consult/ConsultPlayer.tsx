'use client'

/**
 * A "talk to the patient" attempt, stage by stage: the conversation (history), the examination and
 * plan (the tap player, as in the classic game), explaining the plan (conversation again), the note,
 * then the debrief. The server's attempt says which stage it's in.
 */

import { useEffect, useState } from 'react'
import type { SimAttempt } from '../simApi'
import { ScoredPlayer } from '../v2/ScoredPlayer'
import { ConsultChat } from './ConsultChat'
import { ConsultNote } from './ConsultNote'
import { ConsultProgramme } from './ConsultProgramme'
import { ConsultOutcomes } from './ConsultOutcomes'
import { StageIntro, VisitStepBar, visitSteps, type VisitStage } from './ConsultUi'

const noop = () => undefined

export function ConsultPlayer({ attempt, onDone }: { attempt: SimAttempt; onDone: () => void }) {
  const info = attempt.consult
  const finished = attempt.status === 'finished'
  const walkedOut = Boolean(info?.walkedOut)

  // Handing in the note closes the visit: straight to the debrief (a walk-out lingers in the chat)
  useEffect(() => {
    if (finished && !walkedOut) onDone()
  }, [finished, walkedOut, onDone])

  // Each step opens with a short card saying what to do (once per step and attempt, even after a reload)
  const stage = info && info.stage !== 'done' ? (info.stage as VisitStage) : null
  const seenKey = `rh:sim-intro:${attempt.attemptId}`
  const [seen, setSeen] = useState<string[] | null>(null)
  useEffect(() => {
    try {
      setSeen(JSON.parse(sessionStorage.getItem(seenKey) ?? '[]') as string[])
    } catch {
      setSeen([])
    }
  }, [seenKey])
  const markSeen = () => {
    if (!stage) return
    const next = [...(seen ?? []), stage]
    setSeen(next)
    try {
      sessionStorage.setItem(seenKey, JSON.stringify(next))
    } catch {
      // the card just shows again after a reload
    }
  }

  if (!info) return null
  if (finished) return walkedOut ? <ConsultChat attempt={attempt} info={info} onDone={onDone} /> : null
  const steps = visitSteps(info.programme, info.outcomes)
  const intro =
    stage && seen && !seen.includes(stage) ? (
      <StageIntro
        stage={stage}
        step={steps.findIndex((s) => s.stage === stage) + 1}
        of={steps.length}
        first={info.patientFirstName}
        sex={attempt.case.patient.sex}
        relative={info.explainWith?.name ?? null}
        onStart={markSeen}
      />
    ) : null
  let screen
  if (info.stage === 'case') screen = <ScoredPlayer attempt={attempt} onDone={noop} steps={<VisitStepBar stage="case" hasProgramme={info.programme} hasOutcomes={info.outcomes} />} />
  else if (info.stage === 'programme') screen = <ConsultProgramme attempt={attempt} />
  else if (info.stage === 'outcomes') screen = <ConsultOutcomes attempt={attempt} />
  else if (info.stage === 'note') screen = <ConsultNote attempt={attempt} />
  else screen = <ConsultChat key={info.stage} attempt={attempt} info={info} onDone={onDone} />
  return (
    <>
      {screen}
      {intro}
    </>
  )
}
