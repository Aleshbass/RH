'use client'

import { useEffect, useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatNaira } from '@/components/clinic/ui'

type VoucherCheck = { ok: true; discountNaira: number; label: string; code: string } | { ok: false; message: string }

const checkVoucherRef = makeFunctionReference<'query', { code: string; amountNaira: number }, VoucherCheck>('clinicPackages:checkVoucher')

/**
 * What a voucher code takes off an amount, checked as it's typed (after a short pause). The
 * server checks it again when the payment is saved.
 */
export function useVoucher(code: string, amountNaira: number) {
  const [typed, setTyped] = useState(code)
  useEffect(() => {
    const timer = setTimeout(() => setTyped(code.trim()), 400)
    return () => clearTimeout(timer)
  }, [code])
  const check = useQuery(checkVoucherRef, typed && amountNaira > 0 ? { code: typed, amountNaira } : 'skip')
  const settled = typed === code.trim()
  return {
    code: typed,
    checking: Boolean(code.trim()) && (!settled || check === undefined),
    result: settled && code.trim() ? check ?? null : null,
    discountNaira: settled && check?.ok ? check.discountNaira : 0,
  }
}

/** "Voucher code (optional)" with the discount or the reason it can't be used underneath. */
export function VoucherField({
  value,
  onChange,
  amountNaira,
  id = 'voucher',
}: {
  value: string
  onChange: (value: string) => void
  amountNaira: number
  id?: string
}) {
  const voucher = useVoucher(value, amountNaira)
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Voucher code (optional)</Label>
      <Input
        id={id}
        value={value}
        autoCapitalize="characters"
        placeholder="e.g. JAN10"
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/\s+/g, ''))}
      />
      {value.trim() &&
        (voucher.checking ? (
          <p className="text-xs text-pt-muted">Checking…</p>
        ) : voucher.result?.ok ? (
          <p className="text-xs text-pt-green-fg">
            {voucher.result.label}: −{formatNaira(voucher.result.discountNaira)}. They pay {formatNaira(Math.max(0, amountNaira - voucher.result.discountNaira))}.
          </p>
        ) : voucher.result ? (
          <p className="text-xs text-pt-amber-fg">{voucher.result.message}</p>
        ) : null)}
    </div>
  )
}
