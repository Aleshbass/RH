'use client'

/**
 * Clip Studio preview: Joy's clip at phone shape (9:16) with the same timed captions members see,
 * so the reviewer checks words, lip-sync, captions and framing together. Native controls (admin).
 */
import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { cueAt, type Cue } from '@/lib/care/clips/captions'

type HlsLike = { destroy: () => void }

export function ClipPreview({ playbackUrl, thumbnailUrl, cues, placeholder }: { playbackUrl: string; thumbnailUrl: string | null; cues: Cue[]; placeholder: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [cue, setCue] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const el = video.current
    if (!el) return
    let hls: HlsLike | null = null
    let cancelled = false
    setFailed(false)
    // hls.js wherever Media Source exists (newer Chrome and Edge claim HLS but refuse some streams);
    // Safari on iPhone has no MediaSource and plays HLS itself
    const nativeHls = !!el.canPlayType('application/vnd.apple.mpegurl')
    if (!playbackUrl.endsWith('.m3u8') || (nativeHls && typeof window.MediaSource === 'undefined')) {
      el.src = playbackUrl
    } else {
      import('hls.js/light')
        .then(({ default: Hls }) => {
          if (cancelled) return
          if (!Hls.isSupported()) {
            if (nativeHls) el.src = playbackUrl
            else setFailed(true)
            return
          }
          const instance = new Hls()
          hls = instance
          instance.on(Hls.Events.ERROR, (_e, data) => data.fatal && setFailed(true))
          instance.loadSource(playbackUrl)
          instance.attachMedia(el)
        })
        .catch(() => setFailed(true))
    }
    let raf = 0
    const tick = () => {
      setCue(cueAt(cues, el.currentTime)?.t ?? null)
      if (!el.paused && !el.ended) raf = requestAnimationFrame(tick)
    }
    const onPlay = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(tick)
    }
    el.addEventListener('playing', onPlay)
    el.addEventListener('seeked', tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      el.removeEventListener('playing', onPlay)
      el.removeEventListener('seeked', tick)
      hls?.destroy()
      el.removeAttribute('src')
      el.load()
    }
  }, [playbackUrl, cues])

  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-2xl bg-rh-ink">
      {thumbnailUrl && failed && <Image src={thumbnailUrl} alt="" fill unoptimized className="object-cover opacity-60" />}
      <video ref={video} controls playsInline preload="metadata" poster={thumbnailUrl ?? undefined} className="absolute inset-0 h-full w-full object-cover" />
      {placeholder && <p className="absolute left-0 right-0 top-2 mx-auto w-max rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-rh-ink">PLACEHOLDER CLIP</p>}
      {cue && <p className="pointer-events-none absolute inset-x-2 bottom-14 rounded-lg bg-black/75 px-2 py-1 text-center text-xs font-semibold text-white">{cue}</p>}
      {failed && <p className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded-lg bg-black/70 p-2 text-center text-xs text-white">This clip won&apos;t play here.</p>}
    </div>
  )
}
