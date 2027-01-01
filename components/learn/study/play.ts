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

export const canReadAloud = () => typeof window !== 'undefined' && 'speechSynthesis' in window

/** Reads text in the phone's own voice. Calling it again stops the last one. */
export function readAloud(text: string) {
  if (!canReadAloud()) return
  window.speechSynthesis.cancel()
  const line = new SpeechSynthesisUtterance(text)
  line.lang = 'en-GB'
  line.rate = 0.98
  window.speechSynthesis.speak(line)
}
export const stopReading = () => canReadAloud() && window.speechSynthesis.cancel()

/** Learn's pastels, with ink text on them in light and dark mode. */
export const PASTEL = {
  mint: 'bg-[#cff5cc] text-[rgb(11_19_18)]',
  sky: 'bg-[#cfe6fa] text-[rgb(11_19_18)]',
  butter: 'bg-[#fbe7b2] text-[rgb(11_19_18)]',
  lilac: 'bg-[#e2dafb] text-[rgb(11_19_18)]',
  peach: 'bg-[#fbd9c6] text-[rgb(11_19_18)]',
} as const
export type Pastel = keyof typeof PASTEL
