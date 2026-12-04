'use client'

import { useState } from 'react'
import { useConvex } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Download, Loader2 } from '@/components/icons'
import { downloadCsv } from '@/components/clinic/formKit'
import { useMyPractice } from '@/components/physio/PracticeAccess'
import { SettingsSection } from '@/components/physio/SettingsUI'

type Kind = 'patients' | 'visits' | 'notes' | 'invoices' | 'forms' | 'letters' | 'hmo' | 'packages'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const exportRef = makeFunctionReference<'query', { kind: Kind }, { rows: Record<string, string>[]; capped: boolean }>('physioExport:exportMyPractice')

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'patients', label: 'Patients' },
  { kind: 'visits', label: 'Visits' },
  { kind: 'notes', label: 'Clinical notes' },
  { kind: 'invoices', label: 'Invoices' },
  { kind: 'forms', label: 'Signed forms' },
  { kind: 'letters', label: 'Letters' },
  { kind: 'hmo', label: 'HMO bills' },
  { kind: 'packages', label: 'Packages' },
]

/**
 * Settings › Account & privacy: an independent physio downloads their own records as
 * spreadsheets (convex/physioExport.ts). Clinic members' records are their clinic's to export.
 */
export function ExportMyPractice() {
  const practice = useMyPractice()
  const convex = useConvex()
  const [busy, setBusy] = useState<Kind | null>(null)
  if (!practice || practice.kind !== 'solo') return null

  const download = async (kind: Kind, label: string) => {
    setBusy(kind)
    try {
      const { rows, capped } = await convex.query(exportRef, { kind })
      if (rows.length === 0) {
        toast.message(`No ${label.toLowerCase()} to download yet.`)
        return
      }
      const header = Object.keys(rows[0])
      downloadCsv(`rehabify-${kind}-${new Date().toISOString().slice(0, 10)}.csv`, header, rows.map((r) => header.map((h) => r[h] ?? '')))
      if (capped) toast.message('That’s the latest 5,000 rows. Contact us for a full copy.')
    } catch {
      toast.error('Could not prepare the download. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsSection title="Download your records">
    <div className="space-y-3">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        Your own patients’ records, as spreadsheets you can open in Excel or Google Sheets. Keep them safe: they hold health information.
      </p>
      <div className="flex flex-wrap gap-2">
        {KINDS.map(({ kind, label }) => (
          <Button key={kind} size="sm" variant="outline" disabled={busy !== null} onClick={() => void download(kind, label)}>
            {busy === kind ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            {label}
          </Button>
        ))}
      </div>
    </div>
    </SettingsSection>
  )
}
