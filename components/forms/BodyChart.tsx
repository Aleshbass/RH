'use client'

/**
 * A body chart: front and back outlines with tappable areas, for marking where it hurts (the
 * intake form's "Where is your pain?" and the clinic's record). The value is a list of area ids
 * like "front:knee_r"; bodyAreaLabels() turns them into words. Left and right are the patient's.
 */

type Shape =
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number }

type Area = { id: string; label: string; shape: Shape }

const both = (
  side: 'front' | 'back',
  key: string,
  label: string,
  right: Shape,
  mirror: (s: Shape) => Shape
): Area[] => [
  { id: `${side}:${key}_r`, label: `Right ${label}`, shape: right },
  { id: `${side}:${key}_l`, label: `Left ${label}`, shape: mirror(right) },
]

/** The patient faces you on the front view (their right is on your left) and faces away on the back. */
const mirrorX = (s: Shape): Shape => (s.kind === 'ellipse' ? { ...s, cx: 200 - s.cx } : { ...s, x: 200 - s.x - s.w })

const FRONT: Area[] = [
  { id: 'front:head', label: 'Head or face', shape: { kind: 'ellipse', cx: 100, cy: 34, rx: 22, ry: 26 } },
  { id: 'front:neck', label: 'Front of neck', shape: { kind: 'rect', x: 89, y: 60, w: 22, h: 16, r: 6 } },
  ...both('front', 'shoulder', 'shoulder', { kind: 'ellipse', cx: 62, cy: 88, rx: 16, ry: 12 }, mirrorX),
  { id: 'front:chest', label: 'Chest', shape: { kind: 'rect', x: 74, y: 80, w: 52, h: 40, r: 10 } },
  { id: 'front:abdomen', label: 'Stomach', shape: { kind: 'rect', x: 76, y: 122, w: 48, h: 40, r: 10 } },
  ...both('front', 'upper_arm', 'upper arm', { kind: 'rect', x: 42, y: 100, w: 16, h: 46, r: 8 }, mirrorX),
  ...both('front', 'elbow', 'elbow', { kind: 'ellipse', cx: 48, cy: 153, rx: 9, ry: 8 }, mirrorX),
  ...both('front', 'forearm', 'forearm', { kind: 'rect', x: 35, y: 162, w: 15, h: 40, r: 7 }, mirrorX),
  ...both('front', 'hand', 'wrist or hand', { kind: 'ellipse', cx: 40, cy: 216, rx: 10, ry: 14 }, mirrorX),
  { id: 'front:hips', label: 'Hips or groin', shape: { kind: 'rect', x: 72, y: 164, w: 56, h: 26, r: 10 } },
  ...both('front', 'thigh', 'thigh (front)', { kind: 'rect', x: 72, y: 192, w: 26, h: 70, r: 10 }, mirrorX),
  ...both('front', 'knee', 'knee', { kind: 'ellipse', cx: 85, cy: 272, rx: 12, ry: 10 }, mirrorX),
  ...both('front', 'shin', 'shin', { kind: 'rect', x: 76, y: 284, w: 19, h: 70, r: 8 }, mirrorX),
  ...both('front', 'foot', 'ankle or foot', { kind: 'ellipse', cx: 84, cy: 370, rx: 13, ry: 11 }, mirrorX),
]

// From behind, the patient's right is on your right
const BACK: Area[] = [
  { id: 'back:head', label: 'Back of head', shape: { kind: 'ellipse', cx: 100, cy: 34, rx: 22, ry: 26 } },
  { id: 'back:neck', label: 'Neck', shape: { kind: 'rect', x: 89, y: 60, w: 22, h: 16, r: 6 } },
  ...both('back', 'shoulder', 'shoulder (back)', { kind: 'ellipse', cx: 138, cy: 88, rx: 16, ry: 12 }, mirrorX),
  { id: 'back:upper_back', label: 'Upper back', shape: { kind: 'rect', x: 74, y: 80, w: 52, h: 40, r: 10 } },
  { id: 'back:lower_back', label: 'Lower back', shape: { kind: 'rect', x: 76, y: 122, w: 48, h: 40, r: 10 } },
  ...both('back', 'upper_arm', 'upper arm (back)', { kind: 'rect', x: 142, y: 100, w: 16, h: 46, r: 8 }, mirrorX),
  ...both('back', 'elbow', 'elbow (back)', { kind: 'ellipse', cx: 152, cy: 153, rx: 9, ry: 8 }, mirrorX),
  ...both('back', 'forearm', 'forearm (back)', { kind: 'rect', x: 150, y: 162, w: 15, h: 40, r: 7 }, mirrorX),
  ...both('back', 'hand', 'back of hand', { kind: 'ellipse', cx: 160, cy: 216, rx: 10, ry: 14 }, mirrorX),
  { id: 'back:buttocks', label: 'Buttocks', shape: { kind: 'rect', x: 72, y: 164, w: 56, h: 26, r: 10 } },
  ...both('back', 'thigh', 'thigh (back)', { kind: 'rect', x: 102, y: 192, w: 26, h: 70, r: 10 }, mirrorX),
  ...both('back', 'knee', 'back of knee', { kind: 'ellipse', cx: 115, cy: 272, rx: 12, ry: 10 }, mirrorX),
  ...both('back', 'calf', 'calf', { kind: 'rect', x: 105, y: 284, w: 19, h: 70, r: 8 }, mirrorX),
  ...both('back', 'heel', 'heel or Achilles', { kind: 'ellipse', cx: 116, cy: 370, rx: 13, ry: 11 }, mirrorX),
]

const LABELS = new Map([...FRONT, ...BACK].map((a) => [a.id, a.label]))

/** Area ids from their labels (as written into a note), so a chart can be shown again. */
export function bodyAreaIds(labels: string[]): string[] {
  const byLabel = new Map([...FRONT, ...BACK].map((a) => [a.label.toLowerCase(), a.id]))
  return labels.map((l) => byLabel.get(l.toLowerCase())).filter((id): id is string => Boolean(id))
}

export function bodyAreaLabels(ids: string[]): string[] {
  return ids.map((id) => LABELS.get(id)).filter((label): label is string => Boolean(label))
}

function ShapeEl({ shape, ...rest }: { shape: Shape } & React.SVGProps<SVGElement>) {
  if (shape.kind === 'ellipse') return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...(rest as React.SVGProps<SVGEllipseElement>)} />
  return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.r ?? 6} {...(rest as React.SVGProps<SVGRectElement>)} />
}

function View({ title, areas, value, onToggle }: { title: string; areas: Area[]; value: Set<string>; onToggle?: (id: string) => void }) {
  return (
    <figure className="flex flex-col items-center">
      <svg viewBox="0 0 200 390" className="h-auto w-full max-w-[180px]" role="group" aria-label={title}>
        {areas.map((area) => {
          const on = value.has(area.id)
          return (
            <ShapeEl
              key={area.id}
              shape={area.shape}
              fill={on ? '#e5484d' : '#e6dfd3'}
              stroke="#ffffff"
              strokeWidth={2}
              className={onToggle ? 'cursor-pointer transition-colors hover:opacity-80' : undefined}
              onClick={onToggle ? () => onToggle(area.id) : undefined}
              role={onToggle ? 'checkbox' : undefined}
              aria-checked={onToggle ? on : undefined}
              aria-label={area.label}
              tabIndex={onToggle ? 0 : undefined}
              onKeyDown={
                onToggle
                  ? (e: React.KeyboardEvent) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onToggle(area.id)
                      }
                    }
                  : undefined
              }
            >
              <title>{area.label}</title>
            </ShapeEl>
          )
        })}
      </svg>
      <figcaption className="mt-1 text-xs opacity-60">{title}</figcaption>
    </figure>
  )
}

export function BodyChart({ value, onChange, className }: { value: string[]; onChange?: (next: string[]) => void; className?: string }) {
  const set = new Set(value)
  const toggle = onChange
    ? (id: string) => {
        const next = new Set(set)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        onChange([...next])
      }
    : undefined
  const labels = bodyAreaLabels(value)
  return (
    <div className={className}>
      <div className="grid grid-cols-2 gap-4">
        <View title="Front" areas={FRONT} value={set} onToggle={toggle} />
        <View title="Back" areas={BACK} value={set} onToggle={toggle} />
      </div>
      {labels.length > 0 && <p className="mt-2 text-sm">{labels.join(', ')}</p>}
    </div>
  )
}
