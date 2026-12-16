'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { CheckCircle, Circle, Loader2, Plus, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, Panel, fieldClass, inputClass, primaryButtonClass, softButtonClass, tableWrapClass } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { wellbeingRefs, type Mode, type SaveSettingsArgs, type WellbeingSettings } from './refs'
import { Field, MODE_INFO, errorText, hintClass } from './shared'

type RateRow = { country: string; marketing: string; utility: string; service: string }
type Form = {
  mode: Mode
  phones: string
  maxPaidPerWeek: string
  maxPerWeek: string
  monthlyBudgetUsd: string
  quietStart: string
  quietEnd: string
  holdoutPct: string
  templates: { tip: string; alert: string; invite: string; reengage: string }
  templateLanguage: string
  rates: RateRow[]
  heat: string
  rain: string
  aqi: string
  autoPauseOnQuality: boolean
}

const MODES: Mode[] = ['off', 'test', 'live']

function formFrom(s: WellbeingSettings): Form {
  const countries = Object.keys(s.rateCard).sort((a, b) => (a === 'default' ? 1 : b === 'default' ? -1 : a.localeCompare(b)))
  return {
    mode: s.mode,
    phones: s.testPhones.join('\n'),
    maxPaidPerWeek: String(s.maxPaidPerWeek),
    maxPerWeek: String(s.maxPerWeek),
    monthlyBudgetUsd: String(s.monthlyBudgetUsd),
    quietStart: s.quietStart,
    quietEnd: s.quietEnd,
    holdoutPct: String(s.holdoutPct),
    templates: { ...s.templates },
    templateLanguage: s.templateLanguage,
    rates: countries.map((c) => ({
      country: c,
      marketing: String(s.rateCard[c].marketing),
      utility: String(s.rateCard[c].utility),
      service: String(s.rateCard[c].service),
    })),
    heat: String(s.weather.heatIndexAlertC),
    rain: String(s.weather.rainMmAlert),
    aqi: String(s.weather.aqiAlert),
    autoPauseOnQuality: s.autoPauseOnQuality,
  }
}

/** The form as the server takes it, or the first thing that needs fixing. */
function argsFrom(f: Form): { args: SaveSettingsArgs } | { problem: string } {
  const num = (value: string, label: string) => {
    const n = Number(value)
    if (value.trim() === '' || !Number.isFinite(n) || n < 0) throw new Error(`${label} needs a number.`)
    return n
  }
  try {
    const rateCard: SaveSettingsArgs['rateCard'] = {}
    for (const r of f.rates) {
      const code = r.country.trim() === 'default' ? 'default' : r.country.trim().toUpperCase()
      if (!/^([A-Z]{2}|default)$/.test(code)) throw new Error('Rate card countries are 2-letter codes, like NG.')
      if (rateCard[code]) throw new Error(`${code} is in the rate card twice.`)
      rateCard[code] = { marketing: num(r.marketing, `${code} marketing`), utility: num(r.utility, `${code} utility`), service: num(r.service, `${code} service`) }
    }
    return {
      args: {
        mode: f.mode,
        testPhones: f.phones.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean),
        maxPaidPerWeek: num(f.maxPaidPerWeek, 'Paid messages a week'),
        maxPerWeek: num(f.maxPerWeek, 'Messages a week'),
        monthlyBudgetUsd: num(f.monthlyBudgetUsd, 'Monthly budget'),
        quietStart: f.quietStart,
        quietEnd: f.quietEnd,
        holdoutPct: num(f.holdoutPct, 'Comparison group'),
        templates: { tip: f.templates.tip.trim(), alert: f.templates.alert.trim(), invite: f.templates.invite.trim(), reengage: f.templates.reengage.trim() },
        templateLanguage: f.templateLanguage.trim() || 'en',
        rateCard,
        weather: { heatIndexAlertC: num(f.heat, 'Heat alert'), rainMmAlert: num(f.rain, 'Heavy rain alert'), aqiAlert: num(f.aqi, 'Poor air alert') },
        autoPauseOnQuality: f.autoPauseOnQuality,
      },
    }
  } catch (e) {
    return { problem: (e as Error).message }
  }
}

const TEMPLATES: { key: keyof Form['templates']; label: string; vars: string }[] = [
  { key: 'tip', label: 'Tip', vars: '{{1}} first name, {{2}} the topic or title' },
  { key: 'alert', label: 'Alert (heat, rain, air)', vars: '{{1}} first name, {{2}} the topic or title' },
  { key: 'invite', label: 'Invite', vars: '{{1}} first name' },
  { key: 'reengage', label: 'Come back', vars: '{{1}} first name' },
]

const CHECKLIST = [
  'The four templates are approved at Meta in the MARKETING category, and their names are filled in above.',
  'Meta business verification is done.',
  'A clinician has signed off the content, the screening questions and the programmes.',
  'A weather key is set on Convex (OPENWEATHER_API_KEY or OPENMETEO_API_KEY).',
  'The Privacy Policy covers Joy Wellbeing.',
  'Test mode has been tried on a real phone: opt in, a tip, a check-in, pause, STOP.',
]

/** Settings: the switch, limits, budget, quiet hours, Meta templates, rate card and weather alerts. */
export function SettingsTab() {
  const data = useQuery(wellbeingRefs.adminSettings, {})
  const save = useMutation(wellbeingRefs.adminSaveSettings)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmLive, setConfirmLive] = useState(false)

  useEffect(() => {
    if (data && form === null) setForm(formFrom(data.settings))
  }, [data, form])

  if (!data || !form) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-48 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((cur) => (cur ? { ...cur, [key]: value } : cur))
  const setRate = (i: number, key: keyof RateRow, value: string) => set('rates', form.rates.map((r, j) => (j === i ? { ...r, [key]: value } : r)))
  const goingLive = form.mode === 'live' && data.settings.mode !== 'live'

  const persist = async () => {
    const built = argsFrom(form)
    if ('problem' in built) {
      toast.error(built.problem)
      throw new Error(built.problem)
    }
    setSaving(true)
    try {
      await save(built.args)
      setForm(formFrom({ ...data.settings, ...built.args }))
      toast.success(built.args.mode === 'live' && goingLive ? 'Saved. Joy Wellbeing is Live.' : 'Saved')
    } catch (e) {
      toast.error(errorText(e))
      throw e
    } finally {
      setSaving(false)
    }
  }

  const onSave = () => {
    if (goingLive) setConfirmLive(true)
    else void persist().catch(() => undefined)
  }

  return (
    <div className="space-y-6">
      <Panel title="Mode" description="Changes apply from the next run (every 15 minutes).">
        <div className="space-y-4 p-5 pt-3">
          <div className="flex flex-wrap gap-2">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set('mode', m)}
                className={cn(
                  'max-w-xs rounded-xl border px-4 py-2 text-left text-sm transition',
                  form.mode === m ? 'border-rh-ink bg-rh-lime font-semibold text-rh-ink' : 'border-black/10 hover:bg-black/[0.03] dark:border-white/10 dark:hover:bg-white/[0.05]'
                )}
              >
                <span className="block">{MODE_INFO[m].label}</span>
                <span className="block text-xs font-normal opacity-70">{MODE_INFO[m].line}</span>
              </button>
            ))}
          </div>
          <Field label="Test numbers" hint="One per line, with the country code, e.g. 2348012345678. In Test mode only these get Joy Wellbeing. Up to 50.">
            <Textarea rows={3} value={form.phones} onChange={(e) => set('phones', e.target.value)} placeholder="2348012345678" className={inputClass} />
          </Field>
          <p className={hintClass}>People agree to wording version {data.consentVersion} when they opt in.</p>
        </div>
      </Panel>

      <Panel title="Limits and budget" description="Free messages go first (inside WhatsApp’s 24-hour window). Paid templates only when needed.">
        <div className="grid gap-4 p-5 pt-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Paid messages a week, per person" hint="0 to 7. Owner’s limit: 3.">
            <Input type="number" min={0} max={7} value={form.maxPaidPerWeek} onChange={(e) => set('maxPaidPerWeek', e.target.value)} className={inputClass} />
          </Field>
          <Field label="All messages a week, per person" hint="1 to 14, free and paid. Never more than one a day.">
            <Input type="number" min={1} max={14} value={form.maxPerWeek} onChange={(e) => set('maxPerWeek', e.target.value)} className={inputClass} />
          </Field>
          <Field label="Monthly budget (US$)" hint="Paid messages stop for the rest of the month once estimated spend reaches this.">
            <Input type="number" min={0} step="0.01" value={form.monthlyBudgetUsd} onChange={(e) => set('monthlyBudgetUsd', e.target.value)} className={inputClass} />
          </Field>
          <Field label="Messages from" hint="Their local time">
            <input type="time" className={fieldClass} value={form.quietStart} onChange={(e) => set('quietStart', e.target.value)} />
          </Field>
          <Field label="Messages until" hint="Nothing goes out outside these hours.">
            <input type="time" className={fieldClass} value={form.quietEnd} onChange={(e) => set('quietEnd', e.target.value)} />
          </Field>
          <Field label="Comparison group (%)" hint="0 to 30. This share of new people gets no routine tips, so we can measure the difference. Alerts and replies still work.">
            <Input type="number" min={0} max={30} value={form.holdoutPct} onChange={(e) => set('holdoutPct', e.target.value)} className={inputClass} />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Meta templates"
        description="Paid messages outside the 24-hour window use these approved MARKETING templates. Leave a name empty and that kind only goes out free."
      >
        <div className="space-y-4 p-5 pt-3">
          <div className="grid gap-4 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <Field key={t.key} label={t.label} hint={`Variables: ${t.vars}`}>
                <Input
                  value={form.templates[t.key]}
                  onChange={(e) => set('templates', { ...form.templates, [t.key]: e.target.value })}
                  placeholder="template_name"
                  className={inputClass}
                />
              </Field>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            <Field label="Template language">
              <Input value={form.templateLanguage} onChange={(e) => set('templateLanguage', e.target.value)} placeholder="en" maxLength={8} className={inputClass} />
            </Field>
            <p className="self-end pb-1 text-xs text-neutral-500">
              Each template needs two quick-reply buttons: “Show me” and “Pause tips”. “Show me” opens the message in the free window; “Pause tips” pauses them.
            </p>
          </div>
        </div>
      </Panel>

      <Panel title="Rate card" description="US$ per message by country, from Meta’s rate card. “default” covers every other country. Used for cost and the budget.">
        <div className={tableWrapClass}>
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="px-5 py-2">Country</th>
                <th className="px-3 py-2">Marketing</th>
                <th className="px-3 py-2">Utility</th>
                <th className="px-3 py-2">Service</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {form.rates.map((r, i) => {
                const isDefault = r.country === 'default'
                return (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-5 py-2">
                      {isDefault ? (
                        <span className="font-medium text-rh-ink dark:text-white">default</span>
                      ) : (
                        <Input value={r.country} onChange={(e) => setRate(i, 'country', e.target.value.toUpperCase().slice(0, 2))} placeholder="NG" className={cn(inputClass, 'h-9 w-20')} />
                      )}
                    </td>
                    {(['marketing', 'utility', 'service'] as const).map((k) => (
                      <td key={k} className="px-3 py-2">
                        <Input type="number" min={0} step="0.0001" value={r[k]} onChange={(e) => setRate(i, k, e.target.value)} className={cn(inputClass, 'h-9 w-28')} />
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right">
                      {!isDefault && (
                        <button type="button" title="Remove" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-400/10" onClick={() => set('rates', form.rates.filter((_, j) => j !== i))}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3">
          <Button
            size="sm"
            variant="ghost"
            className="rounded-xl"
            onClick={() => set('rates', [...form.rates.filter((r) => r.country !== 'default'), { country: '', marketing: '0', utility: '0', service: '0' }, ...form.rates.filter((r) => r.country === 'default')])}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add country
          </Button>
        </div>
      </Panel>

      <Panel title="Weather alerts" description="At most one alert a day. The wording comes from signed-off Heat and Weather items in the Content library.">
        <div className="space-y-4 p-5 pt-3">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Heat alert when it feels like (°C)" hint="Or hotter">
              <Input type="number" value={form.heat} onChange={(e) => set('heat', e.target.value)} className={inputClass} />
            </Field>
            <Field label="Heavy rain alert at (mm in a day)" hint="Or more">
              <Input type="number" value={form.rain} onChange={(e) => set('rain', e.target.value)} className={inputClass} />
            </Field>
            <Field label="Poor air alert at (AQI)" hint="Or worse, e.g. harmattan dust">
              <Input type="number" value={form.aqi} onChange={(e) => set('aqi', e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-rh-ink dark:text-white">Pause campaigns if our WhatsApp quality drops</p>
              <p className="text-xs text-neutral-500">When Meta lowers the number’s quality rating, running campaigns pause by themselves.</p>
            </div>
            <Switch checked={form.autoPauseOnQuality} onCheckedChange={(on) => set('autoPauseOnQuality', on)} aria-label="Pause campaigns if quality drops" />
          </div>
        </div>
      </Panel>

      <div className="flex flex-wrap gap-2">
        <Button className={primaryButtonClass} disabled={saving} onClick={onSave}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save settings
        </Button>
        <Button variant="outline" className={softButtonClass} disabled={saving} onClick={() => setForm(formFrom(data.settings))}>
          Undo changes
        </Button>
      </div>

      <Panel title="Before going Live" description="Check each of these first.">
        <ul className="space-y-2 p-5 pt-3">
          {CHECKLIST.map((item, i) => {
            const done = i === 0 && TEMPLATES.every((t) => data.settings.templates[t.key])
            return (
              <li key={item} className="flex items-start gap-2 text-sm text-rh-ink dark:text-neutral-200">
                {done ? (
                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#047857] dark:text-rh-lime" />
                ) : (
                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
                )}
                {item}
              </li>
            )
          })}
        </ul>
      </Panel>

      <ConfirmDialog
        open={confirmLive}
        onOpenChange={setConfirmLive}
        title="Turn on Live?"
        description="Every direct Rehabify user who opts in on WhatsApp starts getting messages, and paid templates are charged up to the monthly budget. Clinic and independent physio patients never get it. Make sure everything under “Before going Live” is done."
        confirmLabel="Go Live"
        onConfirm={persist}
      />
    </div>
  )
}
