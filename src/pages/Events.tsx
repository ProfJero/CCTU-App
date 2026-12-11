import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, PageHeader, Skeleton, useToast } from '../components/ui'
import { img } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { EventItem } from '../lib/types'
import { formatDate, isoDay, whenLabel } from '../lib/utils'
import { download, EVENT_COLORS, eventsToIcs, useAcademicEvents } from './toolkit/shared'

export default function EventsPage() {
  const { profile } = useAuth()
  const ev = useAcademicEvents()
  const [type, setType] = useState('all')
  const [past, setPast] = useState(false)
  const [open, setOpen] = useState<EventItem | null>(null)
  const rsvps = useQuery({
    queryKey: ['my-rsvps'],
    enabled: !!profile,
    staleTime: 5 * 60_000,
    queryFn: async () => new Set((unwrap(await supabase.from('event_rsvps').select('event_id').eq('user_id', profile!.id)) as { event_id: string }[]).map((r) => r.event_id)),
  })
  const types = [...new Set((ev.data ?? []).map((e) => e.type))]
  const list = useMemo(() => (ev.data ?? []).filter((e) => (type === 'all' || (type === 'going' ? rsvps.data?.has(e.id) : e.type === type)) && (past ? (e.ends_on ?? e.starts_on) < isoDay() : (e.ends_on ?? e.starts_on) >= isoDay())), [ev.data, type, past, rsvps.data])

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="event" title="Events & Calendar" subtitle="SRC programmes, academic dates and campus happenings. RSVP and add them to your phone’s calendar.">
        <button className="mt-4 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20" onClick={() => download('cctu-events.ics', eventsToIcs(list), 'text/calendar')} disabled={!list.length}>
          <Icon name="calendar_add_on" className="align-middle text-base" /> Add these to my calendar
        </button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1"><ChipRow value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, { value: 'going', label: '✓ Going' }, ...types.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))]} /></div>
        <button className={clsx('chip', past && 'chip-active')} onClick={() => setPast(!past)}>Past</button>
      </div>
      {ev.isLoading && <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {ev.error && <ErrorState error={ev.error} retry={() => ev.refetch()} />}
      {ev.data && list.length === 0 && <EmptyState icon="event_busy" title="No events here" />}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((e) => {
          const d = new Date(e.starts_on + 'T00:00:00')
          return (
            <button key={e.id} onClick={() => setOpen(e)} className="card flex gap-3 p-3 text-left transition hover:shadow-md">
              {e.image_url ? <img src={img(e.image_url, 200)} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-xl object-cover" /> : (
                <span className={clsx('grid h-20 w-20 shrink-0 place-items-center rounded-xl text-center', EVENT_COLORS[e.type] ?? 'bg-primary-container text-white')}>
                  <span><span className="block text-xs font-bold uppercase">{d.toLocaleString('en', { month: 'short' })}</span><span className="text-2xl font-black">{d.getDate()}</span></span>
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2"><span className="font-bold text-primary">{e.title}</span>{rsvps.data?.has(e.id) && <Badge tone="green">Going</Badge>}</span>
                <span className="block text-xs text-on-surface-variant">{formatDate(e.starts_on, { weekday: 'short', day: 'numeric', month: 'short' })}{e.ends_on && e.ends_on !== e.starts_on ? ` – ${formatDate(e.ends_on, { day: 'numeric', month: 'short' })}` : ''}{e.start_time ? ` • ${e.start_time.slice(0, 5)}` : ''}</span>
                {e.location && <span className="block text-xs text-on-surface-variant">{e.location}</span>}
                <span className="mt-1 flex items-center gap-2 text-[10px] font-bold uppercase text-outline"><span>{e.type}</span>{!past && <span>• {whenLabel(e.starts_on)}</span>}{e.rsvp_enabled && <span>• {e.rsvp_count} going</span>}</span>
              </span>
            </button>
          )
        })}
      </div>
      {open && <EventDetail e={open} going={!!rsvps.data?.has(open.id)} onClose={() => setOpen(null)} />}
    </div>
  )
}

function EventDetail({ e, going, onClose }: { e: EventItem; going: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const full = e.capacity != null && e.rsvp_count >= e.capacity
  async function toggle() {
    setBusy(true)
    const { error } = going ? await supabase.from('event_rsvps').delete().eq('event_id', e.id) : await supabase.from('event_rsvps').insert({ event_id: e.id })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast(going ? 'RSVP cancelled' : 'You’re going! 🎉')
    void qc.invalidateQueries({ queryKey: ['my-rsvps'] })
    void qc.invalidateQueries({ queryKey: ['events'] })
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={e.title}>
      {e.image_url && <img src={img(e.image_url, 900)} alt="" className="mb-3 max-h-64 w-full rounded-xl object-cover" />}
      <div className="space-y-1 text-sm">
        <p><Icon name="calendar_today" className="mr-1 align-middle text-base text-primary" />{formatDate(e.starts_on, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{e.ends_on && e.ends_on !== e.starts_on ? ` – ${formatDate(e.ends_on, { day: 'numeric', month: 'long' })}` : ''}</p>
        {e.start_time && <p><Icon name="schedule" className="mr-1 align-middle text-base text-primary" />{e.start_time.slice(0, 5)}</p>}
        {e.location && <p><Icon name="location_on" className="mr-1 align-middle text-base text-primary" />{e.location}</p>}
      </div>
      {e.description && <p className="mt-3 whitespace-pre-line text-sm text-on-surface-variant">{e.description}</p>}
      <div className="mt-5 flex gap-2">
        <button className="btn-outline" onClick={() => download(`${e.title.slice(0, 40).replace(/\W+/g, '-')}.ics`, eventsToIcs([e]), 'text/calendar')}><Icon name="calendar_add_on" className="text-base" /> Add to calendar</button>
        {e.rsvp_enabled && (e.ends_on ?? e.starts_on) >= isoDay() && (
          <button className={going ? 'btn-outline flex-1' : 'btn-gold flex-1'} disabled={busy || (!going && full)} onClick={toggle}>
            {going ? 'Cancel RSVP' : full ? 'Event is full' : `RSVP${e.capacity ? ` (${e.capacity - e.rsvp_count} spots left)` : ''}`}
          </button>
        )}
      </div>
    </Modal>
  )
}
