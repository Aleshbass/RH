'use client'

/**
 * /study/new: bring your own notes. Paste them, upload slides or photos, or record. Word, PowerPoint
 * and text files are read on the phone; PDFs and photos are read by the AI and not kept.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAction, useMutation } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Camera, Check, FileText, Loader2, Mic, NotebookPen, Square, Upload, X } from '@/components/icons'
import { studyError as errorMessage } from '../plans/plansApi'
import { officeText } from '@/lib/learn/officeText'
import { formatStamp } from '@/lib/learn/exams'
import { OWN_SET } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { canPushToTalk, PushToTalk } from '../sims/consult/pushToTalk'
import { PASTEL, tick, type Pastel } from './play'
import { StudyFrame } from './StudyFrame'
import { setPath, setsApi, STUDY_PATH } from './studyApi'

type By = 'upload' | 'paste' | 'record'
export const WAYS: { id: By; label: string; hint: string; icon: typeof Upload; tone: Pastel }[] = [
  { id: 'upload', label: 'Upload', hint: 'Slides, PDF, photos', icon: Upload, tone: 'mint' },
  { id: 'paste', label: 'Paste', hint: 'Notes or a chapter', icon: NotebookPen, tone: 'sky' },
  { id: 'record', label: 'Record', hint: 'A lecture, or you', icon: Mic, tone: 'butter' },
]
type FileRow = { key: string; name: string; state: 'reading' | 'ready' | 'failed'; text: string; note?: string }

const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0)

export function MakeSet() {
  const params = useSearchParams()
  const router = useRouter()
  const reduce = useReducedMotion()
  const asked = params.get('by')
  const [by, setBy] = useState<By>(asked === 'paste' || asked === 'record' ? asked : 'upload')
  const [pasted, setPasted] = useState('')
  const [files, setFiles] = useState<FileRow[]>([])
  const [heard, setHeard] = useState('')
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const create = useMutation(setsApi.create)

  const fromFiles = files.filter((f) => f.state === 'ready').map((f) => f.text).join('\n\n')
  const text = by === 'paste' ? pasted : by === 'upload' ? fromFiles : heard
  const reading = by === 'upload' && files.some((f) => f.state === 'reading')
  const ready = text.trim().length >= OWN_SET.minChars && !reading && !recording

  const make = async () => {
    setBusy(true)
    tick('good')
    try {
      const id = await create({ text: text.slice(0, OWN_SET.maxChars), from: by === 'paste' ? 'paste' : by === 'upload' ? 'file' : 'voice' })
      router.push(setPath(id, params.get('then')))
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t save. Try again.'))
      setBusy(false)
    }
  }

  return (
    <StudyFrame back={STUDY_PATH} title="Your own notes" scroll>
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col">
        <h2 className={cn('text-[36px] leading-[1.08] tracking-tight text-rh-ink sm:text-[46px]', displayFont)}>What are you studying?</h2>
        <div className="mt-5 grid grid-cols-3 gap-2" role="tablist" aria-label="How to add it">
          {WAYS.map(({ id, label, icon: Icon, tone }) => (
            <motion.button
              key={id}
              type="button"
              role="tab"
              aria-selected={by === id}
              disabled={recording && id !== by}
              whileTap={reduce ? undefined : { scale: 0.94 }}
              onClick={() => {
                tick()
                setBy(id)
              }}
              className={cn('flex h-24 flex-col items-start justify-between rounded-3xl p-3.5 text-[15px] font-semibold transition disabled:opacity-40', by === id ? PASTEL[tone] : 'learn-raise bg-white text-rh-ink/60 shadow-soft')}
            >
              <Icon className="h-5 w-5" /> {label}
            </motion.button>
          ))}
        </div>
        <div className="mt-4 flex flex-1 flex-col">
          {by === 'paste' && (
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              autoFocus
              aria-label="Your notes"
              maxLength={OWN_SET.maxChars}
              placeholder="Paste your lecture notes, a chapter or anything you need to know"
              className="min-h-64 w-full flex-1 resize-none rounded-[2rem] learn-raise bg-white p-6 text-base leading-7 text-rh-ink shadow-soft outline-none placeholder:text-rh-ink/40 focus:ring-2 focus:ring-rh-lime"
            />
          )}
          {by === 'upload' && <Files files={files} setFiles={setFiles} />}
          {by === 'record' && <Recorder heard={heard} setHeard={setHeard} recording={recording} setRecording={setRecording} />}
        </div>
        <div className="sticky bottom-0 mt-4 bg-learn-page pt-2">
          <button type="button" disabled={!ready || busy} onClick={() => void make()} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-base font-semibold text-[rgb(11_19_18)] transition active:scale-[0.98] disabled:bg-rh-ink/10 disabled:text-rh-ink/40">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Make my study set {!busy && <ArrowRight className="h-4 w-4" />}
          </button>
          <p className="mt-2.5 text-center text-xs leading-5 text-rh-ink/50">
            {text.trim() && !ready && !reading && !recording ? 'A few more sentences and it’s ready. ' : text.trim() ? `${wordCount(text).toLocaleString('en')} words. ` : ''}
            Only you can see it. Leave out anything about a real patient.
          </p>
        </div>
      </div>
    </StudyFrame>
  )
}

/** Shrinks a photo so it sends quickly on mobile data and still reads clearly. */
async function smallPhoto(file: File): Promise<ArrayBuffer> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, 1800 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
  if (!blob) throw new Error('photo')
  return await blob.arrayBuffer()
}

function Files({ files, setFiles }: { files: FileRow[]; setFiles: React.Dispatch<React.SetStateAction<FileRow[]>> }) {
  const read = useAction(setsApi.readFile)
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const textOf = async (file: File): Promise<string> => {
    const name = file.name.toLowerCase()
    if (/\.(docx|pptx)$/.test(name)) return await officeText(new Uint8Array(await file.arrayBuffer()))
    if (/\.(txt|md)$/.test(name) || file.type === 'text/plain') return await file.text()
    if (/\.(doc|ppt)$/.test(name)) throw new Error('That’s an older Office file. Save it as a PDF, then add it.')
    if (file.type.startsWith('image/')) return (await read({ bytes: await smallPhoto(file), type: 'image/jpeg', name: file.name })).text
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) return (await read({ bytes: await file.arrayBuffer(), type: 'application/pdf', name: file.name })).text
    throw new Error('We can’t read that kind of file. Try a PDF, a photo, Word or PowerPoint.')
  }
  const add = async (list: FileList | File[] | null) => {
    const picked = [...(list ?? [])].slice(0, 8)
    // One at a time: kinder to a slow connection
    const rows = picked.map((file, i) => ({ file, key: `${Date.now()}-${i}` }))
    setFiles((f) => [...f, ...rows.map(({ file, key }) => ({ key, name: file.name, state: 'reading' as const, text: '' }))])
    for (const { file, key } of rows) {
      const done = (patch: Partial<FileRow>) => setFiles((f) => f.map((r) => (r.key === key ? { ...r, ...patch } : r)))
      try {
        if (file.size > 40 * 1024 * 1024 || (file.name.toLowerCase().endsWith('.pdf') && file.size > OWN_SET.maxFileBytes)) throw new Error('Too big. Keep each PDF under 8 MB.')
        const text = (await textOf(file)).trim()
        done(text.length > 20 ? { state: 'ready', text } : { state: 'failed', note: 'We couldn’t find words in this one.' })
      } catch (err) {
        done({ state: 'failed', note: errorMessage(err, err instanceof Error && err.message.length > 12 ? err.message : 'We couldn’t read this one. Try again.') })
      }
    }
  }
  const take = (e: React.ChangeEvent<HTMLInputElement>) => {
    void add([...(e.target.files ?? [])])
    e.target.value = ''
  }
  return (
    <div className="flex flex-1 flex-col gap-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void add(e.dataTransfer.files)
        }}
        className={cn('flex min-h-44 w-full flex-1 flex-col items-center justify-center rounded-[2rem] border-2 border-dashed p-6 text-center transition', over ? 'border-rh-lime bg-[#cff5cc]/40' : 'border-rh-ink/20 learn-raise bg-white')}
      >
        <span className={cn('flex h-16 w-16 items-center justify-center rounded-3xl', PASTEL.mint)}>
          <Upload className="h-6 w-6" />
        </span>
        <span className="mt-4 text-lg font-semibold text-rh-ink">Choose your files</span>
        <span className="mt-1 text-sm leading-5 text-rh-ink/55">PDF, PowerPoint, Word or photos of your notes</span>
      </button>
      <button type="button" onClick={() => camera.current?.click()} className="flex h-14 items-center justify-center gap-2 rounded-full learn-raise bg-white text-[15px] font-semibold text-rh-ink shadow-soft transition active:scale-[0.98] sm:hidden">
        <Camera className="h-4 w-4" /> Take a photo of a page
      </button>
      <input ref={input} type="file" multiple accept=".pdf,.docx,.pptx,.doc,.ppt,.txt,.md,image/*" onChange={take} className="hidden" aria-hidden tabIndex={-1} />
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={take} className="hidden" aria-hidden tabIndex={-1} />
      <ul className="space-y-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {files.map((f) => (
            <motion.li key={f.key} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} className="flex items-center gap-3 rounded-3xl learn-raise bg-white p-3 shadow-soft">
              <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', f.state === 'ready' ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : f.state === 'failed' ? PASTEL.peach : PASTEL.sky)}>
                {f.state === 'reading' ? <Loader2 className="h-4 w-4 animate-spin" /> : f.state === 'ready' ? <Check className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-rh-ink">{f.name}</span>
                <span className="block text-sm leading-5 text-rh-ink/55">{f.state === 'reading' ? 'Reading it' : f.state === 'ready' ? `${wordCount(f.text).toLocaleString('en')} words` : f.note}</span>
              </span>
              <button type="button" onClick={() => setFiles((l) => l.filter((x) => x.key !== f.key))} aria-label={`Remove ${f.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-rh-ink/50 hover:bg-rh-ink/[0.06]">
                <X className="h-4 w-4" />
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  )
}

function Recorder({ heard, setHeard, recording, setRecording }: { heard: string; setHeard: React.Dispatch<React.SetStateAction<string>>; recording: boolean; setRecording: (on: boolean) => void }) {
  const hear = useAction(setsApi.hear)
  const reduce = useReducedMotion()
  const mic = useRef<PushToTalk | null>(null)
  const alive = useRef(true)
  const latest = useRef(heard)
  latest.current = heard
  const [level, setLevel] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [waiting, setWaiting] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const line = useRef(Promise.resolve())
  const foot = useRef<HTMLDivElement>(null)

  // Stretches are sent one after another, so the words come back in order
  const send = useCallback(
    (audio: ArrayBuffer | null) => {
      if (!audio) return
      setWaiting((n) => n + 1)
      line.current = line.current.then(async () => {
        try {
          let text = ''
          try {
            text = (await hear({ audio, before: latest.current.slice(-200) })).text
          } catch (err) {
            // Once more, unless the server said why not
            if (err && typeof err === 'object' && 'data' in err) throw err
            text = (await hear({ audio, before: latest.current.slice(-200) })).text
          }
          if (alive.current && text) setHeard((h) => (h ? `${h} ${text}` : text))
        } catch (err) {
          if (alive.current) setNote(errorMessage(err, 'We missed a stretch of that. Check your connection.'))
        } finally {
          if (alive.current) setWaiting((n) => n - 1)
        }
      })
    },
    [hear, setHeard]
  )
  const stop = useCallback(async () => {
    const recorder = mic.current
    mic.current = null
    setLevel(0)
    const rest = await recorder?.stop()
    if (!alive.current) return
    send(rest ?? null)
    setRecording(false)
  }, [send, setRecording])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      mic.current?.cancel()
    }
  }, [])
  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => {
      setSeconds((s) => s + 1)
      if ((mic.current?.seconds ?? 0) >= OWN_SET.clipSeconds) send(mic.current?.take() ?? null)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [recording, send])
  useEffect(() => {
    if (recording && seconds >= OWN_SET.recordMinutes * 60) void stop()
  }, [recording, seconds, stop])
  // In braces: newer browsers return a promise from this, which React would try to run as a clean-up
  useEffect(() => {
    foot.current?.scrollIntoView({ block: 'nearest' })
  }, [heard])

  const start = async () => {
    setNote(null)
    if (!canPushToTalk()) {
      setNote('This browser can’t record. Try Chrome or Safari, or paste your notes.')
      return
    }
    const recorder = new PushToTalk()
    mic.current = recorder
    tick('good')
    setRecording(true)
    try {
      await recorder.start(setLevel, undefined, 0)
    } catch {
      recorder.cancel()
      mic.current = null
      if (!alive.current) return
      setRecording(false)
      setNote('The microphone is off for this site. Turn it on in your browser settings, or paste your notes.')
    }
  }

  return (
    <div className={cn('flex flex-1 flex-col items-center rounded-[2rem] p-6 text-center transition-colors duration-500', recording ? 'learn-fixed-dark bg-[rgb(11_19_18)] text-white' : PASTEL.butter)}>
      <button type="button" onClick={() => void (recording ? stop() : start())} aria-label={recording ? 'Stop recording' : 'Start recording'} className="relative mt-3 flex h-36 w-36 items-center justify-center outline-none">
        {recording && !reduce && (
          <>
            <span aria-hidden className="absolute inset-0 rounded-full bg-rh-lime/15 transition-transform duration-150" style={{ transform: `scale(${1 + level * 0.9})` }} />
            <span aria-hidden className="absolute inset-3 rounded-full bg-rh-lime/25 transition-transform duration-100" style={{ transform: `scale(${1 + level * 0.5})` }} />
          </>
        )}
        <span className={cn('relative flex h-24 w-24 items-center justify-center rounded-full transition active:scale-90', recording ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'learn-fixed-dark bg-[rgb(11_19_18)] text-white')}>{recording ? <Square className="h-7 w-7" /> : <Mic className="h-8 w-8" />}</span>
      </button>
      <p className={cn('mt-3 text-[34px] tabular-nums leading-none tracking-tight', displayFont)}>{formatStamp(seconds)}</p>
      <p className="mt-2 text-[15px] opacity-70">{recording ? 'Listening. Tap to stop' : heard ? 'Tap to add more' : `Tap and talk, or record a lecture (up to ${OWN_SET.recordMinutes} minutes)`}</p>
      {(heard || waiting > 0) && (
        <div className={cn('mt-5 max-h-56 w-full overflow-y-auto rounded-3xl p-4 text-left text-[15px] leading-6', recording ? 'bg-white/10' : 'bg-white/60')} aria-live="polite">
          {heard} {waiting > 0 && <span className="opacity-60">Writing it down…</span>}
          <div ref={foot} />
        </div>
      )}
      {note && (
        <p role="alert" className="mt-4 text-sm font-medium">
          {note}
        </p>
      )}
    </div>
  )
}
