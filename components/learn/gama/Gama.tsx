'use client'

/**
 * Gama, Rehabify Learn's agama lizard: the one Nigerians see doing press-ups on the wall. Drawn in
 * code so the arms, eyes and tail move between poses, and there's nothing to download. Decorative:
 * whatever Gama is pointing at says the same thing in words.
 */

import { useEffect, useId, useState } from 'react'
import { motion, useReducedMotion, type TargetAndTransition, type Transition } from 'framer-motion'
import { cn } from '@/lib/utils'

export type GamaPose = 'hello' | 'point' | 'think' | 'cheer' | 'study' | 'listen' | 'talk' | 'oops' | 'pressups'

type P = [number, number]
/** An arm: shoulder, elbow, hand. */
type Arm = { elbow: P; hand: P; spread?: number }
type Face = { look: P; brow: [number, number]; mouth: 'smile' | 'open' | 'small' | 'wobble'; shut?: boolean }

const G = { body: '#1fc92b', light: '#62e06a', dark: '#0e9a1a', belly: '#e9f9c9', coral: '#ff7a45', coralDark: '#e85c27', ink: '#0b1312', white: '#ffffff', shade: '#dfe8e4' }

const L: P = [112, 232]
const R: P = [208, 232]
const POSES: Record<Exclude<GamaPose, 'pressups'>, { left: Arm; right: Arm; tilt: number; face: Face }> = {
  hello: { left: { elbow: [84, 268], hand: [104, 296] }, right: { elbow: [256, 222], hand: [270, 168], spread: 12 }, tilt: -4, face: { look: [2, 0], brow: [0, 0], mouth: 'open' } },
  point: { left: { elbow: [66, 236], hand: [24, 212], spread: -62 }, right: { elbow: [238, 266], hand: [216, 292] }, tilt: 5, face: { look: [-8, 1], brow: [0, -3], mouth: 'smile' } },
  think: { left: { elbow: [94, 284], hand: [150, 282], spread: 80 }, right: { elbow: [228, 262], hand: [196, 206], spread: -24 }, tilt: 7, face: { look: [7, -9], brow: [-4, 2], mouth: 'small' } },
  cheer: { left: { elbow: [62, 212], hand: [46, 158], spread: -14 }, right: { elbow: [258, 212], hand: [274, 158], spread: 14 }, tilt: 0, face: { look: [0, -2], brow: [-5, -5], mouth: 'open' } },
  study: { left: { elbow: [88, 276], hand: [122, 290], spread: 50 }, right: { elbow: [232, 276], hand: [198, 290], spread: -50 }, tilt: 0, face: { look: [0, 10], brow: [0, 0], mouth: 'smile' } },
  listen: { left: { elbow: [84, 270], hand: [106, 298] }, right: { elbow: [262, 218], hand: [252, 158], spread: -20 }, tilt: 9, face: { look: [5, 0], brow: [-3, -3], mouth: 'small' } },
  talk: { left: { elbow: [70, 258], hand: [52, 222], spread: -34 }, right: { elbow: [250, 258], hand: [268, 222], spread: 34 }, tilt: 0, face: { look: [0, 0], brow: [0, 0], mouth: 'open' } },
  oops: { left: { elbow: [82, 262], hand: [92, 300] }, right: { elbow: [252, 212], hand: [214, 176], spread: -46 }, tilt: -7, face: { look: [-3, 5], brow: [4, -2], mouth: 'wobble' } },
}

const armPath = (from: P, a: Arm) => `M${from[0]} ${from[1]} Q${a.elbow[0]} ${a.elbow[1]} ${a.hand[0]} ${a.hand[1]}`

/** A tail that gets thinner, from points along its middle. */
function taper(points: P[], from: number, to: number) {
  const left: P[] = []
  const right: P[] = []
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)]
    const b = points[Math.min(points.length - 1, i + 1)]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const w = from + ((to - from) * i) / (points.length - 1)
    const n: P = [(-(b[1] - a[1]) / len) * w, ((b[0] - a[0]) / len) * w]
    left.push([p[0] + n[0], p[1] + n[1]])
    right.unshift([p[0] - n[0], p[1] - n[1]])
  })
  return `M${[...left, ...right].map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}Z`
}
const bezier = (a: P, b: P, c: P, d: P, n = 26): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]) as P
  })
const TAIL = [...bezier([186, 300], [262, 336], [318, 318], [300, 262]), ...bezier([300, 262], [288, 226], [330, 214], [322, 248], 14).slice(1)]
const TAIL_D = taper(TAIL, 19, 3.5)
const TAIL_TIP = taper(TAIL.slice(24), 8.6, 3.5)

const HEAD = 'M160 40 C212 40 246 64 256 100 C264 130 250 150 228 166 C208 190 188 204 160 204 C132 204 112 190 92 166 C70 150 56 130 64 100 C74 64 108 40 160 40Z'

const SPRING: Transition = { type: 'spring', stiffness: 170, damping: 17 }

/** A hand with three soft fingers, turned to follow the arm. */
function Hand({ at, spread = 0, wave, skin }: { at: P; spread?: number; wave?: boolean; skin: string }) {
  return (
    <motion.g initial={false} animate={{ x: at[0], y: at[1] }} transition={SPRING}>
      <motion.g initial={false} animate={{ rotate: wave ? [spread, spread + 20, spread - 12, spread + 20, spread] : spread }} transition={wave ? { duration: 1.5, repeat: Infinity, repeatDelay: 0.9, ease: 'easeInOut' } : SPRING} style={{ originX: '0px', originY: '0px', transformBox: 'view-box' }}>
        {[-26, 0, 26].map((a) => (
          <g key={a} transform={`rotate(${a})`}>
            <rect x="-6" y="-27" width="12" height="27" rx="6" fill={skin} />
          </g>
        ))}
        <circle r="15" fill={skin} />
      </motion.g>
    </motion.g>
  )
}

function Eye({ x, look, shut, white }: { x: number; look: P; shut: boolean; white: string }) {
  return (
    <g>
      <motion.g initial={false} animate={{ scaleY: shut ? 0.06 : 1 }} transition={{ duration: 0.09 }} style={{ originX: `${x}px`, originY: '118px', transformBox: 'view-box' }}>
        <ellipse cx={x} cy="116" rx="27" ry="31" fill={white} />
        <motion.g initial={false} animate={{ x: look[0], y: look[1] }} transition={SPRING}>
          <ellipse cx={x} cy="118" rx="19" ry="23" fill={G.ink} />
          <circle cx={x - 6} cy="108" r="7.5" fill="#fff" />
          <circle cx={x + 7} cy="127" r="3.6" fill="#fff" opacity="0.85" />
        </motion.g>
      </motion.g>
      <motion.path initial={false} animate={{ opacity: shut ? 1 : 0 }} transition={shut ? { delay: 0.08, duration: 0 } : { duration: 0 }} d={`M${x - 20} 119q20 12 40 0`} stroke={G.ink} strokeWidth="5" strokeLinecap="round" fill="none" />
    </g>
  )
}

function Mouth({ kind, talking }: { kind: Face['mouth']; talking: boolean }) {
  if (kind === 'open')
    return (
      <motion.g animate={talking ? { scaleY: [1, 0.35, 0.9, 0.25, 1] } : { scaleY: 1 }} transition={talking ? { duration: 0.62, repeat: Infinity, ease: 'easeInOut' } : undefined} style={{ originX: '160px', originY: '160px', transformBox: 'view-box' }}>
        <path d="M130 159 Q160 166 190 159 Q186 191 160 191 Q134 191 130 159Z" fill="#7c1f1a" />
        <path d="M143 182 Q160 171 177 182 Q170 191 160 191 Q150 191 143 182Z" fill="#ff9a8a" />
      </motion.g>
    )
  const d = { smile: 'M130 161 Q160 185 190 161', small: 'M148 168 Q160 175 172 168', wobble: 'M140 172 Q150 163 160 170 T180 169' }[kind]
  return <path d={d} stroke={G.ink} strokeWidth="5.5" strokeLinecap="round" fill="none" />
}

function Front({ pose, still }: { pose: Exclude<GamaPose, 'pressups'>; still: boolean }) {
  const id = useId().replace(/:/g, '')
  const { left, right, tilt, face } = POSES[pose]
  const [blink, setBlink] = useState(false)
  useEffect(() => {
    if (still) return
    let t = 0
    const next = () => {
      t = window.setTimeout(() => {
        setBlink(true)
        t = window.setTimeout(() => {
          setBlink(false)
          next()
        }, 130)
      }, 2200 + Math.random() * 2600)
    }
    next()
    return () => window.clearTimeout(t)
  }, [still])
  const skin = `url(#${id}skin)`
  const loop = (values: number[], duration: number): { animate: TargetAndTransition; transition?: Transition } => (still ? { animate: {} } : { animate: { rotate: values }, transition: { duration, repeat: Infinity, ease: 'easeInOut' } })
  const arm = (from: P, a: Arm) => (
    <>
      <motion.path initial={false} animate={{ d: armPath(from, a) }} transition={SPRING} stroke={G.dark} strokeWidth="25" strokeLinecap="round" fill="none" />
      <motion.path initial={false} animate={{ d: armPath(from, a) }} transition={SPRING} stroke={G.body} strokeWidth="21" strokeLinecap="round" fill="none" />
    </>
  )
  return (
    <motion.g initial={false} animate={still ? {} : { y: pose === 'cheer' ? [0, -14, 0] : [0, -3, 0] }} transition={{ duration: pose === 'cheer' ? 0.62 : 2.8, repeat: Infinity, ease: 'easeInOut' }}>
      <defs>
        <radialGradient id={`${id}skin`} cx="0.38" cy="0.25" r="0.85">
          <stop offset="0" stopColor={G.light} />
          <stop offset="0.55" stopColor={G.body} />
          <stop offset="1" stopColor={G.dark} />
        </radialGradient>
        <linearGradient id={`${id}coral`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff9a5c" />
          <stop offset="1" stopColor={G.coralDark} />
        </linearGradient>
        <radialGradient id={`${id}white`} cx="0.45" cy="0.3" r="0.9">
          <stop offset="0.5" stopColor={G.white} />
          <stop offset="1" stopColor={G.shade} />
        </radialGradient>
        <linearGradient id={`${id}cap`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8f4f" />
          <stop offset="0.2" stopColor="#ff8f4f" stopOpacity="0.9" />
          <stop offset="0.46" stopColor="#ffb347" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}coat`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0.4" stopColor={G.white} />
          <stop offset="1" stopColor={G.shade} />
        </linearGradient>
      </defs>

      <motion.g {...loop([0, 5, 0, -3, 0], 3.6)} style={{ originX: '190px', originY: '300px', transformBox: 'view-box' }}>
        <path d={TAIL_D} fill={skin} />
        {[7, 12, 17].map((i) => (
          <path key={i} d={taper(TAIL.slice(i, i + 3), 18.4 - i * 0.39, 17.6 - i * 0.39)} fill={G.dark} opacity="0.55" />
        ))}
        <path d={TAIL_TIP} fill={`url(#${id}coral)`} />
        <circle cx="322" cy="248" r="3.5" fill={G.coralDark} />
      </motion.g>

      {/* Legs and feet */}
      {[132, 188].map((x, i) => (
        <g key={x}>
          <path d={`M${x} 300 L${x + (i ? 4 : -4)} 342`} stroke={G.dark} strokeWidth="34" strokeLinecap="round" />
          <path d={`M${x} 300 L${x + (i ? 4 : -4)} 340`} stroke={G.body} strokeWidth="29" strokeLinecap="round" />
          {[-15, 0, 15].map((o) => (
            <ellipse key={o} cx={x + (i ? 8 : -8) + o} cy="354" rx="10.5" ry="8.5" fill={o === 0 ? G.light : G.body} />
          ))}
        </g>
      ))}

      {/* Clinic top */}
      <path d="M160 196 C196 196 216 210 220 236 C226 268 224 296 214 318 C196 328 124 328 106 318 C96 296 94 268 100 236 C104 210 124 196 160 196Z" fill={`url(#${id}coat)`} stroke={G.shade} strokeWidth="2.5" />
      <path d="M134 200 L160 238 L186 200 Q160 190 134 200Z" fill={G.belly} />
      <path d="M134 199 L160 239 L186 199" stroke={G.dark} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <path d="M106 314 C124 325 196 325 214 314" stroke={G.dark} strokeWidth="6" strokeLinecap="round" fill="none" />
      <rect x="179" y="258" width="26" height="24" rx="5" fill="none" stroke={G.shade} strokeWidth="3.5" />
      <rect x="186" y="250" width="5" height="17" rx="2.5" fill={G.coral} />

      <motion.g initial={false} animate={{ rotate: tilt }} transition={SPRING} style={{ originX: '160px', originY: '190px', transformBox: 'view-box' }}>
        {/* The crest agamas raise */}
        {[
          [98, 62, -34, 0.8],
          [126, 47, -17, 1],
          [160, 41, 0, 1.18],
          [194, 47, 17, 1],
          [222, 62, 34, 0.8],
        ].map(([x, y, r, s]) => (
          <path key={x} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} d="M-15 12 Q-9 -10 0 -27 Q9 -10 15 12Z" fill={`url(#${id}coral)`} />
        ))}
        {/* Cheeks out wide and a narrow chin: a lizard's head, not a frog's */}
        <path d={HEAD} fill={skin} />
        <path d={HEAD} fill={`url(#${id}cap)`} />
        <path d="M160 138 C188 138 212 148 214 162 C206 188 186 200 160 200 C134 200 114 188 106 162 C108 148 132 138 160 138Z" fill={G.belly} />
        <ellipse cx="151" cy="147" rx="2.8" ry="3.6" fill={G.dark} />
        <ellipse cx="169" cy="147" rx="2.8" ry="3.6" fill={G.dark} />
        {/* Scales */}
        {[
          [146, 62, 6],
          [162, 74, 7.5],
          [178, 61, 5.5],
          [75, 128, 4.5],
          [84, 141, 3.6],
          [245, 128, 4.5],
          [236, 141, 3.6],
        ].map(([x, y, r]) => (
          <circle key={`${x}${y}`} cx={x} cy={y} r={r} fill={y < 100 ? G.coralDark : G.dark} opacity={y < 100 ? 0.45 : 0.28} />
        ))}
        <Eye x={114} look={face.look} shut={blink || Boolean(face.shut)} white={`url(#${id}white)`} />
        <Eye x={206} look={face.look} shut={blink || Boolean(face.shut)} white={`url(#${id}white)`} />
        <motion.path initial={false} animate={{ d: `M94 ${76 + face.brow[0]} Q112 ${66 + face.brow[0]} 132 ${76 + face.brow[1]}` }} stroke="#a8481c" strokeWidth="6.5" strokeLinecap="round" fill="none" />
        <motion.path initial={false} animate={{ d: `M188 ${76 + face.brow[1]} Q208 ${66 + face.brow[0]} 226 ${76 + face.brow[0]}` }} stroke="#a8481c" strokeWidth="6.5" strokeLinecap="round" fill="none" />
        <ellipse cx="92" cy="156" rx="13" ry="8" fill={G.coral} opacity="0.5" />
        <ellipse cx="228" cy="156" rx="13" ry="8" fill={G.coral} opacity="0.5" />
        <Mouth kind={face.mouth} talking={pose === 'talk' && !still} />
      </motion.g>

      {pose === 'study' && (
        <g>
          <path d="M160 268 Q128 252 96 262 L96 318 Q128 308 160 324Z" fill={G.coral} />
          <path d="M160 268 Q192 252 224 262 L224 318 Q192 308 160 324Z" fill={G.coralDark} />
          <path d="M160 268 V324" stroke="#b9431a" strokeWidth="4" />
          <path d="M112 280 Q130 276 146 284 M174 284 Q190 276 208 280" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.8" />
        </g>
      )}
      {arm(L, left)}
      {arm(R, right)}
      {/* Sleeves over the shoulders */}
      <circle cx="113" cy="229" r="17" fill={G.white} />
      <circle cx="207" cy="229" r="17" fill="#f4f8f6" />
      <Hand at={left.hand} spread={left.spread ?? 180} skin={G.body} />
      <Hand at={right.hand} spread={right.spread ?? 180} skin={G.body} wave={pose === 'hello' && !still} />
    </motion.g>
  )
}

/** Side on, doing what agamas do. */
function PressUps({ still }: { still: boolean }) {
  const id = useId().replace(/:/g, '')
  const go: Transition = { duration: 1.15, repeat: Infinity, ease: 'easeInOut' }
  const move = <T,>(a: T, b: T) => (still ? a : [a, b, a])
  const tail = bezier([92, 268], [40, 262], [18, 214], [40, 184])
  return (
    <g>
      <defs>
        <radialGradient id={`${id}skin`} cx="0.4" cy="0.2" r="0.9">
          <stop offset="0" stopColor={G.light} />
          <stop offset="0.55" stopColor={G.body} />
          <stop offset="1" stopColor={G.dark} />
        </radialGradient>
        <linearGradient id={`${id}coral`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff9a5c" />
          <stop offset="1" stopColor={G.coralDark} />
        </linearGradient>
      </defs>
      <defs>
        <linearGradient id={`${id}cap`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8f4f" />
          <stop offset="0.2" stopColor="#ff8f4f" stopOpacity="0.9" />
          <stop offset="0.5" stopColor="#ffb347" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="18" y="326" width="290" height="14" rx="7" fill={G.coral} />
      {/* Turns about the feet; the arm bends to match */}
      <motion.path initial={false} animate={{ d: move('M214 246 Q214 288 218 320', 'M214 274 Q186 292 218 320') }} transition={go} stroke={G.dark} strokeWidth="25" strokeLinecap="round" fill="none" />
      <motion.g initial={false} animate={{ rotate: move(0, 11) }} transition={go} style={{ originX: '60px', originY: '318px', transformBox: 'view-box' }}>
        <path d={taper(tail, 17, 3.5)} fill={`url(#${id}skin)`} />
        <path d={taper(tail.slice(18), 7.4, 3.5)} fill={`url(#${id}coral)`} />
        <path d="M104 276 Q72 290 60 312" stroke={G.body} strokeWidth="27" strokeLinecap="round" fill="none" />
        <ellipse cx="66" cy="318" rx="19" ry="9" fill={G.light} />
        <path d="M204 232 Q222 208 226 176" stroke={G.body} strokeWidth="42" strokeLinecap="round" fill="none" />
        <path d="M214 236 Q236 212 242 190" stroke={G.belly} strokeWidth="16" strokeLinecap="round" fill="none" />
        <path d="M88 262 C100 232 168 206 214 212 C242 220 240 262 214 272 C170 290 110 302 92 288 C82 280 84 272 88 262Z" fill="#fff" />
        <path d="M94 288 C120 296 178 284 214 271" stroke={G.dark} strokeWidth="6" strokeLinecap="round" fill="none" />
        {[
          [186, 128, -62, 0.8],
          [202, 106, -38, 1],
          [226, 92, -14, 1.1],
          [252, 92, 8, 0.9],
        ].map(([x, y, r, s]) => (
          <path key={x} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} d="M-14 12 Q-9 -8 0 -25 Q9 -8 14 12Z" fill={`url(#${id}coral)`} />
        ))}
        <path d="M232 92 C270 90 288 116 296 142 C318 152 318 180 296 190 C274 206 232 212 206 198 C178 184 174 148 186 122 C196 102 212 93 232 92Z" fill={`url(#${id}skin)`} />
        <path d="M232 92 C270 90 288 116 296 142 C318 152 318 180 296 190 C274 206 232 212 206 198 C178 184 174 148 186 122 C196 102 212 93 232 92Z" fill={`url(#${id}cap)`} />
        <path d="M252 168 C272 156 300 156 308 166 C310 182 298 190 284 196 C262 204 236 206 226 196 C228 184 238 174 252 168Z" fill={G.belly} />
        <ellipse cx="248" cy="138" rx="23" ry="27" fill="#fff" />
        <ellipse cx="255" cy="140" rx="16" ry="20" fill={G.ink} />
        <circle cx="250" cy="131" r="6.5" fill="#fff" />
        <path d="M228 106 Q246 94 264 106" stroke="#a8481c" strokeWidth="6" strokeLinecap="round" fill="none" />
        <circle cx="299" cy="160" r="3" fill={G.dark} />
        <path d="M306 176 Q286 190 262 182" stroke={G.ink} strokeWidth="5" strokeLinecap="round" fill="none" />
        <ellipse cx="226" cy="178" rx="12" ry="7.5" fill={G.coral} opacity="0.5" />
        <circle cx="205" cy="170" r="4.5" fill={G.dark} opacity="0.3" />
        <circle cx="200" cy="154" r="3.6" fill={G.dark} opacity="0.3" />
      </motion.g>
      <motion.path initial={false} animate={{ d: move('M204 246 Q202 288 206 320', 'M204 276 Q170 292 206 320') }} transition={go} stroke={G.body} strokeWidth="24" strokeLinecap="round" fill="none" />
      <motion.circle initial={false} animate={{ cy: move(242, 272) }} transition={go} cx="204" r="18" fill="#fff" />
      {[204, 216, 228].map((x) => (
        <ellipse key={x} cx={x} cy="322" rx="9" ry="7" fill={G.light} />
      ))}
    </g>
  )
}

export function Gama({ pose = 'hello', className }: { pose?: GamaPose; className?: string }) {
  const still = Boolean(useReducedMotion())
  return (
    <svg viewBox={pose === 'pressups' ? '0 50 340 300' : '0 0 340 370'} aria-hidden className={cn('h-40 w-auto overflow-visible', className)}>
      {pose === 'pressups' ? <PressUps still={still} /> : <Front pose={pose} still={still} />}
    </svg>
  )
}
