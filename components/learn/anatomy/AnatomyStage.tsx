'use client'

/**
 * One area of the 3D body: loads the model, colours it, and handles tapping, turning, peeling, spreading
 * and moving the camera. Loaded only in the browser (AnatomyExplorer.tsx uses next/dynamic).
 * It draws only when something changes, to spare phone batteries.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { ANATOMY_AREAS, ANATOMY_KINDS, EXTRA_ON, STRUCTURES, VEIN_COLOR, type AnatomyArea, type AnatomyRegion } from '@/lib/learn/anatomy'

export const baseUrl = (area: AnatomyArea) => `/models/anatomy/${area}-base.v1.glb`
/** Ligaments, nerves and some muscles, from Z-Anatomy (lib/learn/anatomy.ts) */
const extraUrl = (area: AnatomyArea) => `/models/anatomy/${area}-extra.v1.glb`

export type AnatomyView = 'front' | 'back' | 'outer' | 'inner' | 'left' | 'sole'
export type Tone = 'normal' | 'on' | 'faded' | 'right' | 'wrong' | 'hidden'

const VIEW: Record<AnatomyView, [number, number, number]> = {
  front: [0, 0.12, 1],
  back: [0, 0.12, -1],
  // The body's right side, and the outer side of a right limb, face -x
  outer: [-1, 0.12, 0.05],
  inner: [1, 0.12, 0.05],
  left: [1, 0.12, 0.05],
  sole: [0, -1, 0.25],
}
/** Kept clear for the buttons over the model (pixels) */
const TOP = 96
const BOTTOM = 60
/** Where each region sits (metres, the model's own space) how tall it is, and how wide if that matters more. */
type Place = { at: [number, number, number]; size: number; wide?: number }
const WHOLE: Record<AnatomyArea, Place> = {
  leg: { at: [-0.01, 0.585, 0], size: 1.19 },
  spine: { at: [0.08, 1.14, 0], size: 0.66, wide: 0.3 },
  shoulder: { at: [-0.03, 1.27, 0], size: 0.5, wide: 0.3 },
  arm: { at: [-0.17, 0.95, 0.03], size: 0.58, wide: 0.2 },
  head: { at: [0.06, 1.5, 0], size: 0.44, wide: 0.24 },
}
const REGION: Record<AnatomyRegion, Place> = {
  ribs: { at: [0.08, 1.25, 0.02], size: 0.43, wide: 0.29 },
  'low-back': { at: [0.08, 1.04, -0.02], size: 0.3, wide: 0.24 },
  belly: { at: [0.08, 1.05, 0.03], size: 0.38, wide: 0.28 },
  pelvis: { at: [0.08, 0.9, -0.01], size: 0.24, wide: 0.28 },
  shoulder: { at: [-0.07, 1.36, -0.01], size: 0.22, wide: 0.24 },
  'shoulder-blade': { at: [-0.02, 1.33, -0.05], size: 0.28, wide: 0.24 },
  chest: { at: [0, 1.29, 0.04], size: 0.3, wide: 0.24 },
  'upper-arm': { at: [-0.11, 1.24, -0.02], size: 0.38, wide: 0.2 },
  elbow: { at: [-0.14, 1.08, -0.01], size: 0.17, wide: 0.14 },
  forearm: { at: [-0.16, 1.0, 0.02], size: 0.34, wide: 0.18 },
  wrist: { at: [-0.17, 0.9, 0.04], size: 0.13, wide: 0.12 },
  hand: { at: [-0.19, 0.81, 0.07], size: 0.21, wide: 0.17 },
  neck: { at: [0.06, 1.44, -0.01], size: 0.25, wide: 0.22 },
  throat: { at: [0.07, 1.46, 0.02], size: 0.2, wide: 0.16 },
  face: { at: [0.08, 1.55, 0.05], size: 0.18, wide: 0.17 },
  skull: { at: [0.08, 1.61, 0], size: 0.23, wide: 0.2 },
  hip: { at: [0, 0.89, -0.02], size: 0.36 },
  thigh: { at: [-0.01, 0.66, 0], size: 0.52 },
  knee: { at: [0.01, 0.44, 0], size: 0.24 },
  leg: { at: [0, 0.27, -0.01], size: 0.44 },
  ankle: { at: [0.002, 0.065, 0.025], size: 0.21 },
  foot: { at: [-0.02, 0.04, 0.05], size: 0.28 },
}

let draco: DRACOLoader | null = null
const cache = new Map<string, Promise<THREE.Mesh[]>>()
function loadPack(url: string): Promise<THREE.Mesh[]> {
  let found = cache.get(url)
  if (!found) {
    draco ??= new DRACOLoader().setDecoderPath('/vendor/draco/').setDecoderConfig({ type: 'wasm' })
    found = new GLTFLoader().setDRACOLoader(draco).loadAsync(url).then((gltf) => {
      const out: THREE.Mesh[] = []
      gltf.scene.updateMatrixWorld(true)
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) out.push(o)
      })
      return out
    })
    // A failed load can be tried again
    found.catch(() => cache.delete(url))
    cache.set(url, found)
  }
  return found
}

/** The line down the middle of each area, by height: parts spread out from it. */
const AXIS: Record<AnatomyArea, (y: number) => [number, number]> = {
  leg: () => [-0.005, -0.005],
  spine: () => [0.08, 0],
  head: () => [0.08, 0],
  shoulder: () => [-0.04, -0.01],
  // The forearm runs out and forwards on its way down
  arm: (y) => [-0.14 - (1.08 - y) * 0.18, -0.03 + (1.08 - y) * 0.36],
}

type Part = { id: string; geometry: THREE.BufferGeometry; color: string; away: THREE.Vector3; centre: THREE.Vector3 }

/** The meshes that belong to a known structure, with the way each moves when they're spread. */
function partsOf(meshes: THREE.Mesh[], area: AnatomyArea): Part[] {
  const out: Part[] = []
  for (const mesh of meshes) {
    const s = STRUCTURES.find((x) => x.id === mesh.name || x.id === mesh.parent?.name)
    if (!s) continue
    const geometry = mesh.geometry as THREE.BufferGeometry
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const centre = geometry.boundingBox!.getCenter(new THREE.Vector3())
    // Out from the area's own line, a little further for the outer layers
    const [x, z] = AXIS[area](centre.y)
    const line = new THREE.Vector3(x, centre.y, z)
    const away = centre.clone().sub(line)
    away.y = area === 'leg' && centre.y < 0.1 ? -0.02 : 0
    away.multiplyScalar(s.layer === 0 ? 0.35 : 2.4 - s.layer * 0.35)
    const color = s.id.endsWith('vein') || s.id === 'inferior-vena-cava' ? VEIN_COLOR : s.id === 'achilles-tendon' || s.id === 'iliotibial-tract' || s.id.endsWith('interosseous-membrane') ? '#d8cdb6' : ANATOMY_KINDS.find((k) => k.id === s.kind)!.color
    out.push({ id: s.id, geometry, color, away, centre })
  }
  return out
}

const LIME = '#00cd0f'
const TONE: Partial<Record<Tone, string>> = { on: LIME, right: LIME, wrong: '#ff6b4a' }

function PartMesh({ part, tone, spread, onPick }: { part: Part; tone: Tone; spread: number; onPick: (id: string) => void }) {
  const faded = tone === 'faded'
  const material = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: THREE.DoubleSide }), [])
  useEffect(() => () => material.dispose(), [material])
  material.color.set(TONE[tone] ?? part.color)
  const wasFaded = material.transparent
  material.transparent = faded
  material.opacity = faded ? 0.13 : 1
  material.depthWrite = !faded
  if (wasFaded !== faded) material.needsUpdate = true
  return (
    <mesh
      geometry={part.geometry}
      material={material}
      visible={tone !== 'hidden'}
      renderOrder={faded ? 1 : 0}
      position={[part.away.x * spread, part.away.y * spread, part.away.z * spread]}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        // A drag to turn the model isn't a tap; and hidden or faded parts don't get in the way
        if (e.delta > 8 || tone === 'hidden' || faded) return
        e.stopPropagation()
        onPick(part.id)
      }}
    />
  )
}

function Rig({ area, region, view, near, tight, focus, spread, nudge, label }: { tight: boolean; area: AnatomyArea; region: AnatomyRegion | 'all'; view: AnatomyView; near: Part | null; focus: Part | null; spread: number; nudge: number; label: React.RefObject<HTMLDivElement | null> }) {
  const { camera, gl, invalidate, size } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  const goal = useRef<{ target: THREE.Vector3; position: THREE.Vector3 } | null>(null)

  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.enableDamping = true
    c.dampingFactor = 0.12
    c.minDistance = 0.12
    c.maxDistance = 4
    c.zoomSpeed = 0.8
    const changed = () => invalidate()
    const took = () => (goal.current = null)
    c.addEventListener('change', changed)
    c.addEventListener('start', took)
    controls.current = c
    return () => {
      c.removeEventListener('change', changed)
      c.removeEventListener('start', took)
      c.dispose()
      controls.current = null
    }
  }, [camera, gl, invalidate])

  const moved = useRef(false)
  useEffect(() => {
    // One structure (a small one still keeps its neighbours in view), or the whole region
    const place: Place = near ? { at: near.centre.toArray(), size: Math.max(tight ? 0.085 : 0.13, near.geometry.boundingSphere!.radius * 2.6) } : region === 'all' ? WHOLE[area] : REGION[region]
    const target = new THREE.Vector3(...place.at)
    const lens = camera as THREE.PerspectiveCamera
    const half = Math.tan(THREE.MathUtils.degToRad(lens.fov / 2))
    // Bigger by the share of the screen the buttons take, then nudged into the clear part
    const clear = tight ? size.height * 0.85 : Math.max(120, size.height - TOP - BOTTOM)
    const tall = (place.size * (1 + spread * 0.25) * size.height) / clear
    // Fit the height, and the width on narrow phones
    const distance = Math.max(tall / 2 / half, (place.wide ? place.wide * 0.56 * (1 + spread * 0.25) : Math.min(place.size, 0.34) * 0.62) / (half * (size.width / size.height))) * 1.08
    if (view !== 'sole' && !tight) target.y += ((TOP - BOTTOM) / 2 / size.height) * 2 * half * distance
    const position = target.clone().add(new THREE.Vector3(...VIEW[view]).normalize().multiplyScalar(distance))
    if (!moved.current) {
      moved.current = true
      camera.position.copy(position)
      controls.current?.target.copy(target)
      controls.current?.update()
    } else goal.current = { target, position }
    invalidate()
    // Spreading alone doesn't take the camera away from where the learner put it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, region, view, near, tight, nudge, size.width, size.height, camera, invalidate])

  const spot = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const c = controls.current
    if (!c) return
    if (goal.current) {
      // Swing around the model: a straight line from front to back would go through it
      const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c.target))
      const to = new THREE.Spherical().setFromVector3(goal.current.position.clone().sub(goal.current.target))
      const turn = THREE.MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, Math.PI * 2) - Math.PI
      from.set(THREE.MathUtils.lerp(from.radius, to.radius, 0.16), THREE.MathUtils.lerp(from.phi, to.phi, 0.16), from.theta + turn * 0.16)
      c.target.lerp(goal.current.target, 0.16)
      camera.position.copy(c.target).add(new THREE.Vector3().setFromSpherical(from))
      if (camera.position.distanceTo(goal.current.position) < 0.004) goal.current = null
      invalidate()
    }
    c.update()
    const tag = label.current
    if (!tag) return
    if (!focus) {
      tag.style.opacity = '0'
      return
    }
    // Sit above the structure, not on it (long muscles would push it off, so at most 70px)
    const away = camera.position.distanceTo(focus.centre)
    const fov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2)
    const lift = Math.min(70, (focus.geometry.boundingSphere!.radius * size.height) / (2 * away * Math.tan(fov)))
    spot.copy(focus.centre).addScaledVector(focus.away, spread).project(camera)
    const x = THREE.MathUtils.clamp(((spot.x + 1) / 2) * size.width, 70, size.width - 70)
    const y = THREE.MathUtils.clamp(((1 - spot.y) / 2) * size.height - lift, 146, size.height - 24)
    tag.style.opacity = '1'
    tag.style.transform = `translate(-50%, calc(-100% - 6px)) translate(${x}px, ${y}px)`
  })
  useEffect(() => invalidate(), [focus, spread, invalidate])
  return null
}

function Redraw({ on }: { on: unknown }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [on, invalidate])
  return null
}

export default function AnatomyStage({
  area,
  tones,
  region,
  view,
  spread,
  nudge,
  nearId,
  tight = false,
  focusId,
  focusLabel,
  onPick,
  onReady,
}: {
  area: AnatomyArea
  tones: Record<string, Tone>
  region: AnatomyRegion | 'all'
  view: AnatomyView
  spread: number
  /** Changes when the camera should go back to its place */
  nudge: number
  /** Move the camera in on this structure instead of the region */
  nearId: string | null
  /** A small panel with no buttons over it: the part fills it */
  tight?: boolean
  focusId: string | null
  focusLabel: string | null
  onPick: (id: string | null) => void
  /** The structures that loaded (the page lists only these) */
  onReady: (ids: string[]) => void
}) {
  const [parts, setParts] = useState<Part[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const label = useRef<HTMLDivElement>(null)
  const ready = useRef(onReady)
  ready.current = onReady

  useEffect(() => {
    let alive = true
    setFailed(false)
    loadPack(baseUrl(area))
      .then(async (base) => {
        // The extra pack is a bonus: the model still works without it
        const extra = EXTRA_ON ? await loadPack(extraUrl(area)).catch(() => []) : []
        if (!alive) return
        const list = partsOf([...base, ...extra], area)
        setParts(list)
        ready.current(list.map((p) => p.id))
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [area, attempt])

  const focus = parts.find((p) => p.id === focusId) ?? null
  const near = parts.find((p) => p.id === nearId) ?? null
  return (
    <div className="absolute inset-0 overflow-hidden">
      <Canvas frameloop="demand" dpr={[1, 2]} camera={{ fov: 28, near: 0.02, far: 12 }} onPointerMissed={(e) => e.type === 'click' && onPick(null)} style={{ touchAction: 'none' }}>
        <hemisphereLight args={['#ffffff', '#4b5a58', 1.5]} />
        <directionalLight position={[-1.5, 2.5, 3]} intensity={1.9} />
        <directionalLight position={[2, 1, -3]} intensity={1.1} />
        {parts.map((p) => (
          <PartMesh key={p.id} part={p} tone={tones[p.id] ?? 'normal'} spread={spread} onPick={onPick} />
        ))}
        <Rig area={area} region={region} view={view} near={near} tight={tight} focus={focus} spread={spread} nudge={nudge} label={label} />
        <Redraw on={tones} />
        <Redraw on={parts} />
      </Canvas>
      <div
        ref={label}
        aria-hidden
        className="pointer-events-none absolute left-0 top-0 max-w-[13rem] whitespace-normal rounded-full bg-white px-3.5 py-1.5 text-center text-sm font-semibold leading-5 text-[rgb(11_19_18)] opacity-0"
      >
        {focusLabel}
      </div>
      {failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center text-white">
          <p className="max-w-xs text-[15px] leading-6">The model didn’t load. Check your connection.</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="h-12 rounded-full bg-white px-6 text-sm font-semibold text-[rgb(11_19_18)]">
            Try again
          </button>
        </div>
      ) : (
        parts.length === 0 && <p className="absolute inset-x-0 top-[40%] text-center text-sm text-white/60">Loading the {ANATOMY_AREAS.find((a) => a.id === area)!.name} (about half a megabyte)</p>
      )}
    </div>
  )
}
