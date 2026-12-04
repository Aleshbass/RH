'use client'

/* eslint-disable @next/next/no-img-element -- printed pages need plain <img>: next/image lazy-loads and may not be ready when the print dialog opens */
import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Printer } from '@/components/icons'
import { ReportPrintPortal } from '@/components/reports/ReportPrintPortal'
import { cn } from '@/lib/utils'

/** What a printed programme needs (ProgramForPlayer and the care team's view both have it). */
export type PrintableProgram = {
  title: string
  note: string | null
  goals: string[]
  senderName: string
  clinicName: string | null
  createdAt: number
  items: {
    kind: 'exercise' | 'education'
    name: string
    sets: number | null
    reps: number | null
    holdSeconds: number | null
    frequency: string | null
    note: string | null
    side: string | null
    exercise: { imageUrl: string | null; instructions: string[]; precautions: string[] } | null
  }[]
}

const dose = (item: PrintableProgram['items'][number]) =>
  [
    item.sets ? `${item.sets} set${item.sets === 1 ? '' : 's'}` : null,
    item.reps ? `${item.reps} reps` : null,
    item.holdSeconds ? `hold ${item.holdSeconds} s` : null,
    item.side ? `${item.side} side` : null,
    item.frequency,
  ]
    .filter(Boolean)
    .join(' · ')

/**
 * A home exercise programme on paper (or saved as a PDF): each exercise with its dose, steps and
 * picture, and a box per day to tick. For patients who prefer paper, and the physio's records.
 */
export function PrintProgramButton({
  program,
  patientName,
  className,
  label = 'Print',
}: {
  program: PrintableProgram
  patientName?: string | null
  className?: string
  label?: string
}) {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!printing) return
    // After the portal has rendered (and pictures had a moment to load)
    const timer = setTimeout(() => {
      window.print()
      setPrinting(false)
    }, 600)
    return () => clearTimeout(timer)
  }, [printing])

  const exercises = program.items.filter((i) => i.kind === 'exercise')
  const from = program.clinicName ? `${program.senderName}, ${program.clinicName}` : program.senderName

  return (
    <>
      <Button size="sm" variant="outline" className={cn('rounded-xl', className)} onClick={() => setPrinting(true)} disabled={printing}>
        <Printer className="mr-1.5 h-4 w-4" />
        {label}
      </Button>
      {printing && (
        <ReportPrintPortal>
          <div style={{ fontFamily: 'Arial, Helvetica, sans-serif', color: '#111', fontSize: 12 }}>
            <p style={{ fontSize: 11, color: '#555', margin: 0 }}>Home exercise programme · from {from}</p>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: '4px 0' }}>{program.title}</h1>
            <p style={{ margin: '0 0 10px', color: '#333' }}>
              {patientName ? `${patientName} · ` : ''}
              {format(program.createdAt, 'd MMMM yyyy')}
            </p>
            {program.goals.length > 0 && (
              <p style={{ margin: '0 0 6px' }}>
                <strong>Goals:</strong> {program.goals.join('; ')}
              </p>
            )}
            {program.note && <p style={{ margin: '0 0 12px', whiteSpace: 'pre-line' }}>{program.note}</p>}
            <ol style={{ paddingLeft: 0, listStyle: 'none', margin: 0 }}>
              {exercises.map((item, i) => (
                <li key={i} style={{ display: 'flex', gap: 12, padding: '10px 0', borderTop: '1px solid #ddd', breakInside: 'avoid' }}>
                  {item.exercise?.imageUrl && (
                    <img src={item.exercise.imageUrl} alt="" style={{ width: 110, height: 110, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>
                      {i + 1}. {item.name}
                    </p>
                    {dose(item) && <p style={{ margin: '2px 0 4px', fontWeight: 600 }}>{dose(item)}</p>}
                    {item.exercise && item.exercise.instructions.length > 0 && (
                      <ol style={{ margin: '2px 0', paddingLeft: 16 }}>
                        {item.exercise.instructions.map((step, s) => (
                          <li key={s}>{step}</li>
                        ))}
                      </ol>
                    )}
                    {item.note && <p style={{ margin: '4px 0 0', whiteSpace: 'pre-line' }}>Note: {item.note}</p>}
                    {item.exercise && item.exercise.precautions.length > 0 && (
                      <p style={{ margin: '4px 0 0', color: '#7a2e0e' }}>Take care: {item.exercise.precautions.join('; ')}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 14, breakInside: 'avoid' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', border: '1px solid #bbb', padding: 4 }}>Tick when done</th>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <th key={d} style={{ border: '1px solid #bbb', padding: 4, width: 44 }}>
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {exercises.map((item, i) => (
                  <tr key={i}>
                    <td style={{ border: '1px solid #bbb', padding: 4 }}>
                      {i + 1}. {item.name}
                    </td>
                    {Array.from({ length: 7 }, (_, d) => (
                      <td key={d} style={{ border: '1px solid #bbb' }} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: 12, color: '#555', fontSize: 11 }}>
              Stop and tell your physiotherapist if an exercise causes sharp pain, or pain that lasts more than a few hours afterwards. Emergency: call Rehabify on
              0806 152 5811.
            </p>
          </div>
        </ReportPrintPortal>
      )}
    </>
  )
}
