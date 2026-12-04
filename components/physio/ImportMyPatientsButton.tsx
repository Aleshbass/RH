'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Upload } from '@/components/icons'
import { ImportPatientsDrawer } from '@/components/clinic/patients/ImportPatientsDrawer'
import { PracticeAccess, useMyPractice } from '@/components/physio/PracticeAccess'

/**
 * Patients › Import for an independent physio: their existing patients from a spreadsheet (CSV),
 * the same import clinics use (convex/clinicImport.ts). Clinic members import in the clinic portal.
 */
export function ImportMyPatientsButton() {
  const practice = useMyPractice()
  const [open, setOpen] = useState(false)
  if (!practice || practice.kind !== 'solo') return null
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload className="mr-2 h-4 w-4" />
        Import
      </Button>
      {open && (
        <PracticeAccess>
          <ImportPatientsDrawer open={open} onClose={() => setOpen(false)} />
        </PracticeAccess>
      )}
    </>
  )
}
