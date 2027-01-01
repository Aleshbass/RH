/** The small things that make studying feel alive: a tap you can feel, confetti, a card read out. */

/** A light tick on phones that have one (Android). */
export function tick(kind: 'light' | 'good' | 'miss' = 'light') {
  try {
    navigator.vibrate?.(kind === 'good' ? [12, 40, 18] : kind === 'miss' ? 28 : 8)
  } catch {
    // Not available
  }
}

/** Confetti in brand colours, once. Skipped for people who ask for less motion. */
export function celebrate(big = false) {
  void import('canvas-confetti')
    .then(({ default: confetti }) => {
      const base = { disableForReducedMotion: true, colors: ['#00cd0f', '#ffffff', '#fbe7b2', '#cfe6fa', '#0b1312'], ticks: 160 }
      void confetti({ ...base, particleCount: big ? 130 : 70, spread: 80, startVelocity: 42, origin: { y: 0.65 } })
      if (big) {
        window.setTimeout(() => void confetti({ ...base, particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } }), 180)
        window.setTimeout(() => void confetti({ ...base, particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } }), 320)
      }
    })
    .catch(() => undefined)
}

// A tiny silent WAV: playing it inside the tap lets the real recording start on iPhones
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
let player: HTMLAudioElement | null = null
let turn = 0

/**
 * Plays a recording that still has to be fetched. Call it inside the tap. Resolves when it ends, or
 * when something else starts; rejects if it can't be fetched or played.
 */
export async function playVoice(find: () => Promise<string>, onStart: () => void) {
  const mine = ++turn
  const el = (player ??= new Audio())
  el.onended = null
  el.src = SILENT
  void el.play().catch(() => undefined)
  const url = await find()
  if (mine !== turn) return
  el.src = url
  const over = new Promise<void>((done) => {
    el.onended = () => done()
    el.onpause = () => done()
  })
  await el.play()
  onStart()
  await over
}
export function stopVoice() {
  turn++
  player?.pause()
}

/** Learn's pastels, with ink text on them in light and dark mode. */
export const PASTEL = {
  mint: 'bg-[#cff5cc] text-[rgb(11_19_18)]',
  sky: 'bg-[#cfe6fa] text-[rgb(11_19_18)]',
  butter: 'bg-[#fbe7b2] text-[rgb(11_19_18)]',
  lilac: 'bg-[#e2dafb] text-[rgb(11_19_18)]',
  peach: 'bg-[#fbd9c6] text-[rgb(11_19_18)]',
} as const
export type Pastel = keyof typeof PASTEL
