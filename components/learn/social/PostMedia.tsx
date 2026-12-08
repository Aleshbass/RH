'use client'

/**
 * Pictures and videos on Learn posts (peer learning, Dec 2026): the composer's picker (up to four
 * pictures, shrunk to 1600 px WebP in the browser before upload, plus a YouTube link) and how a
 * thread shows them. Pictures go to Convex storage; videos are YouTube links shown in YouTube's
 * privacy-enhanced player, so Rehabify never hosts members' videos.
 */

import { useRef, useState } from 'react'
import Image from 'next/image'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { ImagePlus, Loader2, PlayCircle, X } from '@/components/icons'
import { cn } from '@/lib/utils'
import { communityApi, type PostImage } from './socialApi'

export const MAX_POST_IMAGES = 4

export type PickedImage = PostImage & { preview: string }

async function shrink(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t read that picture.'))), 'image/webp', 0.85)
  )
  return { blob, width: canvas.width, height: canvas.height }
}

/** The YouTube id in a link, or null (same rules as the server). */
export function youtubeId(link: string): string | null {
  const text = link.trim()
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text
  try {
    const url = new URL(text.startsWith('http') ? text : `https://${text}`)
    const host = url.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null = null
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0]
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

export function MediaPicker({
  images,
  onImages,
  youtube,
  onYoutube,
  confirmed,
  onConfirmed,
}: {
  images: PickedImage[]
  onImages: (images: PickedImage[]) => void
  youtube: string
  onYoutube: (link: string) => void
  confirmed: boolean
  onConfirmed: (value: boolean) => void
}) {
  const uploadUrl = useMutation(communityApi.imageUploadUrl)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const ytId = youtube.trim() ? youtubeId(youtube) : null

  const add = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_POST_IMAGES - images.length
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, room)
    if (list.length === 0) return
    setBusy(true)
    const added: PickedImage[] = []
    try {
      for (const file of list) {
        const { blob, width, height } = await shrink(file)
        const url = await uploadUrl({})
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob })
        if (!res.ok) throw new Error('upload')
        const { storageId } = (await res.json()) as { storageId: PostImage['storageId'] }
        added.push({ storageId, width, height, preview: URL.createObjectURL(blob) })
      }
    } catch {
      toast.error('A picture didn’t upload. Try again, or try a smaller one.')
    } finally {
      onImages([...images, ...added])
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {images.map((img, i) => (
          <div key={img.storageId} className="relative h-20 w-20 overflow-hidden rounded-2xl bg-rh-cream">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: preview */}
            <img src={img.preview} alt="" className="h-full w-full object-cover" />
            <button
              type="button"
              aria-label="Remove picture"
              onClick={() => onImages(images.filter((_, j) => j !== i))}
              className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        {images.length < MAX_POST_IMAGES && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-rh-ink/20 text-[11px] font-semibold text-rh-ink/55 hover:border-rh-ink/40 hover:text-rh-ink"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            Picture
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void add(e.target.files).finally(() => (e.target.value = ''))} />
      </div>
      {images.length > 0 && (
        <label className="flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-[13px] leading-5 text-amber-950">
          <input type="checkbox" checked={confirmed} onChange={(e) => onConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rh-ink" />
          These pictures show no patient, no scan or record with a name, and nothing else that could identify someone.
        </label>
      )}
      <div>
        <label className="flex h-11 items-center gap-2 rounded-full border border-rh-ink/10 bg-white px-4">
          <PlayCircle className="h-4 w-4 shrink-0 text-rh-ink/40" />
          <input
            value={youtube}
            onChange={(e) => onYoutube(e.target.value)}
            placeholder="YouTube link (optional)"
            className="min-w-0 flex-1 bg-transparent text-base text-rh-ink outline-none placeholder:text-rh-ink/35"
          />
        </label>
        {youtube.trim() && !ytId && <p className="mt-1 text-xs text-rose-600">That doesn’t look like a YouTube link.</p>}
      </div>
    </div>
  )
}

/** A thread's pictures (tap to open full size) and its YouTube video. */
export function PostMediaView({ images, youtubeId: video }: { images: { url: string; width: number | null; height: number | null }[]; youtubeId: string | null }) {
  const [open, setOpen] = useState<string | null>(null)
  if (images.length === 0 && !video) return null
  return (
    <div className="mt-4 space-y-3">
      {video && (
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-rh-ink">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${video}?rel=0`}
            title="YouTube video"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            loading="lazy"
            className="absolute inset-0 h-full w-full"
          />
        </div>
      )}
      {images.length > 0 && (
        <div className={cn('grid gap-2', images.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
          {images.map((img) => (
            <button
              key={img.url}
              type="button"
              onClick={() => setOpen(img.url)}
              className={cn('relative overflow-hidden rounded-2xl bg-rh-cream', images.length === 1 ? 'aspect-[4/3]' : 'aspect-square')}
            >
              <Image src={img.url} alt="" fill sizes="(min-width: 768px) 360px, 50vw" unoptimized className="object-cover" />
            </button>
          ))}
        </div>
      )}
      {open && (
        <button type="button" onClick={() => setOpen(null)} aria-label="Close picture" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- full-size view of a stored picture */}
          <img src={open} alt="" className="max-h-full max-w-full rounded-xl object-contain" />
        </button>
      )}
    </div>
  )
}
