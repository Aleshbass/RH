'use client'

import type { ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Loader2 } from '@/components/icons'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/clinic/drawerDialog'
import { primaryButtonClass } from '@/components/clinic/ui'
import { cn } from '@/lib/utils'

/**
 * Small pieces the clinic's newer forms share (HMO claims, packages, staff pay, forms…), built
 * from the same parts as Billing and Inventory: drawer dialogs, small labels, pt-* fields.
 */

export const inputClass = 'h-10 text-sm'
export const selectClass = 'h-10 w-full rounded-md border border-pt-line bg-pt-surface px-3 text-sm text-pt-ink'

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-xs font-medium text-pt-ink">{label}</Label>
      {children}
      {hint && <p className="text-xs text-pt-muted">{hint}</p>}
    </div>
  )
}

/** A form in the clinic's drawer: title, fields, then Back and the one main action. */
export function FormDrawer({
  open,
  onClose,
  title,
  description,
  children,
  submitLabel,
  onSubmit,
  busy,
  disabled,
  wide,
  extraFooter,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children: ReactNode
  submitLabel?: string
  onSubmit?: () => void
  busy?: boolean
  disabled?: boolean
  wide?: boolean
  extraFooter?: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className={wide ? 'sm:max-w-xl' : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        {(onSubmit || extraFooter) && (
          <DialogFooter className="gap-2 sm:gap-0">
            {extraFooter}
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Back
            </Button>
            {onSubmit && submitLabel && (
              <Button className={primaryButtonClass} onClick={onSubmit} disabled={busy || disabled}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {submitLabel}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** "Are you sure?" in the same drawer, for actions that change money or records. */
export function ConfirmDrawer({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  onConfirm,
  busy,
  destructive,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  confirmLabel: string
  onConfirm: () => void
  busy?: boolean
  destructive?: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Back
          </Button>
          <Button variant={destructive ? 'destructive' : 'default'} className={destructive ? undefined : primaryButtonClass} onClick={onConfirm} disabled={busy}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A row of a list inside a Panel, as on Billing and Inventory. */
export const rowClass = 'flex items-start gap-3 px-5 py-3 sm:items-center sm:px-6'

/** Download rows as a CSV file the clinic can open in Excel or send to an HMO. */
export function downloadCsv(fileName: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    const text = value === null || value === undefined ? '' : String(value)
    // Excel would run a cell starting with = + - @ as a formula
    const safe = typeof value === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  const csv = [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')
  // The BOM makes Excel read ₦ and accents correctly
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
