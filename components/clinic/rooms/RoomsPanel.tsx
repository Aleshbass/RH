'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus } from '@/components/icons'
import { Panel, StatusBadge } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { Field, FormDrawer, inputClass, rowClass } from '@/components/clinic/formKit'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'

export type RoomRow = { _id: Id<'resources'>; name: string; description: string | null; active: boolean }

export const roomsApi = {
  listRooms: makeFunctionReference<'query', Record<string, never>, RoomRow[]>('clinicRooms:listRooms'),
  saveRoom: makeFunctionReference<
    'mutation',
    { roomId?: Id<'resources'>; name: string; description?: string; active?: boolean },
    { roomId: Id<'resources'> }
  >('clinicRooms:saveRoom'),
  roomsFreeAt: makeFunctionReference<
    'query',
    { start: number; end: number; exceptAppointmentId?: Id<'appointments'> },
    { _id: Id<'resources'>; name: string; free: boolean; busyUntil: number | null }[]
  >('clinicRooms:roomsFreeAt'),
  setVisitRoom: makeFunctionReference<'mutation', { appointmentId: Id<'appointments'>; roomId?: Id<'resources'> }, { success: boolean }>(
    'clinicRooms:setVisitRoom'
  ),
}

/** Clinic settings › Rooms: treatment rooms visits are booked into, so two never share a room. */
export function RoomsPanel() {
  const { requireFullAccess } = useClinicAccess()
  const rooms = useQuery(roomsApi.listRooms, {})
  const save = useMutation(roomsApi.saveRoom)
  const [editing, setEditing] = useState<RoomRow | 'new' | null>(null)
  const [form, setForm] = useState({ name: '', description: '', active: true })
  const [busy, setBusy] = useState(false)
  if (!rooms) return null

  const open = (room: RoomRow | 'new') =>
    requireFullAccess('Rooms', () => {
      setForm(room === 'new' ? { name: '', description: '', active: true } : { name: room.name, description: room.description ?? '', active: room.active })
      setEditing(room)
    })

  const submit = async () => {
    setBusy(true)
    try {
      await save({ roomId: editing && editing !== 'new' ? editing._id : undefined, name: form.name, description: form.description || undefined, active: form.active })
      playSound('success')
      toast.success('Room saved')
      setEditing(null)
    } catch (err) {
      toast.error(errorText(err, 'Could not save the room.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Panel
        title="Rooms"
        description="Your treatment rooms. Book visits into a room so two never share it at the same time."
        actions={
          <Button size="sm" variant="outline" onClick={() => open('new')}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add room
          </Button>
        }
      >
        {rooms.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No rooms yet. Add them if visits need a room (Room 1, Gym, Hydro pool…).</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {rooms.map((room) => (
              <li key={room._id}>
                <button type="button" onClick={() => open(room)} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-pt-ink">{room.name}</p>
                    {room.description && <p className="truncate text-xs text-pt-muted">{room.description}</p>}
                  </div>
                  {!room.active && <StatusBadge>Not in use</StatusBadge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <FormDrawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add a room' : 'Edit room'}
        submitLabel="Save"
        onSubmit={submit}
        busy={busy}
        disabled={!form.name.trim()}
      >
        <Field label="Name">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Room 2" className={inputClass} />
        </Field>
        <Field label="Note (optional)">
          <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Has the traction table" className={inputClass} />
        </Field>
        {editing !== 'new' && (
          <label className="flex items-center gap-2 text-sm text-pt-ink">
            <input type="checkbox" className="h-4 w-4 accent-pt-ink" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            In use
          </label>
        )}
      </FormDrawer>
    </>
  )
}
