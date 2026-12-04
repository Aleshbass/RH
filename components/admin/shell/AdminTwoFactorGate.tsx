'use client'

/* eslint-disable @next/next/no-img-element -- a generated QR data URL, not a remote image */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { useUser } from '@clerk/nextjs'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loader2, ShieldCheck } from '@/components/icons'

type Status = { isAdmin: boolean; twoFactorEnabled: boolean; checkedAt: number | null; twoFactorRequired: boolean; idleMinutes: number } | null

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
export const securityStatusRef = makeFunctionReference<'query', Record<string, never>, Status>('adminSecurity:myStatus')

/** Tells our server to re-check two-step sign-in with Clerk (records it for the admin checks). */
export async function syncTwoFactor() {
  try {
    await fetch('/api/security/two-factor-sync', { method: 'POST' })
  } catch {
    // Checked again next time the console opens
  }
}

/** Set up an authenticator app (Clerk TOTP): scan, type the code, keep the backup codes. */
export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const { user } = useUser()
  const [qr, setQr] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [backup, setBackup] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)

  const start = async () => {
    if (!user) return
    setBusy(true)
    try {
      const totp = await user.createTOTP()
      setSecret(totp.secret ?? null)
      if (totp.uri) {
        const QR = await import('qrcode')
        setQr(await QR.toDataURL(totp.uri, { margin: 1, width: 200 }))
      }
    } catch {
      toast.error('Could not start set-up. Refresh and try again.')
    } finally {
      setBusy(false)
    }
  }

  const verify = async () => {
    if (!user) return
    setBusy(true)
    try {
      await user.verifyTOTP({ code: code.trim() })
      const codes = await user.createBackupCode().catch(() => null)
      await syncTwoFactor()
      setBackup(codes?.codes ?? [])
      toast.success('Two-step sign-in is on')
    } catch {
      toast.error('That code didn’t work. Check the time on your phone and try the newest code.')
    } finally {
      setBusy(false)
    }
  }

  if (backup) {
    return (
      <div className="space-y-4">
        <p className="text-sm">Keep these backup codes somewhere safe. Each one signs you in once if you lose your phone.</p>
        {backup.length > 0 && (
          <ul className="grid grid-cols-2 gap-2 rounded-xl bg-neutral-50 p-3 font-mono text-sm dark:bg-white/[0.04]">
            {backup.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
        <Button onClick={onDone}>Continue</Button>
      </div>
    )
  }
  if (!qr && !secret) {
    return (
      <Button onClick={() => void start()} disabled={busy || !user}>
        {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
        Set up with an authenticator app
      </Button>
    )
  }
  return (
    <div className="space-y-4">
      <p className="text-sm">Scan this with Google Authenticator, Microsoft Authenticator or 1Password, then type the 6-digit code it shows.</p>
      {qr && <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-xl bg-white p-2" />}
      {secret && <p className="break-all font-mono text-xs text-neutral-500">Or enter this key: {secret}</p>}
      <div className="flex gap-2">
        <Input inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="max-w-[10rem]" />
        <Button onClick={() => void verify()} disabled={busy || code.length !== 6}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Turn on
        </Button>
      </div>
    </div>
  )
}

/**
 * The admin console checks two-step sign-in when it opens. While it's required (Admin › Admin
 * access) and the admin hasn't turned it on, they set it up here before anything else loads.
 */
export function AdminTwoFactorGate({ children }: { children: ReactNode }) {
  const status = useQuery(securityStatusRef, {})
  const [synced, setSynced] = useState(false)
  const sync = useCallback(async () => {
    await syncTwoFactor()
    setSynced(true)
  }, [])
  useEffect(() => {
    void sync()
  }, [sync])

  if (status === undefined || (!synced && status?.twoFactorRequired && !status.twoFactorEnabled)) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-neutral-400" />
      </div>
    )
  }
  if (status && status.isAdmin && status.twoFactorRequired && !status.twoFactorEnabled) {
    return (
      <div className="mx-auto max-w-lg space-y-5 px-5 py-16">
        <ShieldCheck className="h-8 w-8" />
        <h1 className="text-2xl font-semibold tracking-tight">Turn on two-step sign-in</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Admins see patients’ records and money, so Rehabify asks for a code from your phone as well as your password. It takes a minute.
        </p>
        <TwoFactorSetup onDone={() => void sync()} />
      </div>
    )
  }
  return <>{children}</>
}
