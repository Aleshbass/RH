'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Field, FormDrawer, selectClass } from '@/components/clinic/formKit'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { roomsApi } from './RoomsPanel'

/** A room select showing which rooms are free for a time (for the booking form). */
export function RoomSelect({
  start,
  end,
  value,
  onChange,
  exceptAppointmentId,
}: {
  start: number | null
  end: number | null
  value: string
  onChange: (roomId: string) => void
  exceptAppointmentId?: Id<'appointments'>
}) {
  const rooms = useQuery(roomsApi.roomsFreeAt, start && end && end > start ? { start, end, exceptAppointmentId } : 'skip')
  if (!rooms || rooms.length === 0) return null
  const chosen = rooms.find((r) => r._id === value)
  return (
    <Field label="Room (optional)" hint={chosen && !chosen.free ? `${chosen.name} is taken then. Pick another.` : undefined}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">No room</option>
        {rooms.map((r) => (
          <option key={r._id} value={r._id} disabled={!r.free}>
            {r.name}
            {r.free ? '' : r.busyUntil ? ` (taken until ${format(r.busyUntil, 'HH:mm')})` : ' (taken)'}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Change a booked visit's room. */
export function ChangeRoomDrawer({
  visit,
  onClose,
}: {
  visit: { appointmentId: Id<'appointments'>; start: number; end: number; currentRoomId: string | null; label: string } | null
  onClose: () => void
}) {
  const setRoom = useMutation(roomsApi.setVisitRoom)
  const [roomId, setRoomId] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<typeof visit>(null)
  if (visit !== last) {
    setLast(visit)
    setRoomId(visit?.currentRoomId ?? '')
  }
  const submit = async () => {
    if (!visit) return
    setBusy(true)
    try {
      await setRoom({ appointmentId: visit.appointmentId, roomId: (roomId || undefined) as Id<'resources'> | undefined })
      playSound('success')
      toast.success(roomId ? 'Room saved' : 'Room removed')
      onClose()
    } catch (err) {
      toast.error(errorText(err, 'Could not change the room.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDrawer open={visit !== null} onClose={onClose} title="Room" description={visit?.label} submitLabel="Save" onSubmit={submit} busy={busy}>
      {visit && <RoomSelect start={visit.start} end={visit.end} value={roomId} onChange={setRoomId} exceptAppointmentId={visit.appointmentId} />}
    </FormDrawer>
  )
}
