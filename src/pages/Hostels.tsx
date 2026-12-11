import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Link } from 'react-router-dom'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, PageHeader, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { useFeature } from '../lib/hooks'
import { img } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Booking, Hostel } from '../lib/types'
import { cedis, formatDate } from '../lib/utils'

type Filter = 'all' | 'male' | 'female' | 'mixed' | 'near' | 'available'
const AVAIL: Record<Hostel['availability'], { label: string; tone: 'green' | 'gold' | 'red' }> = {
  available: { label: 'Available', tone: 'green' },
  filling_fast: { label: 'Filling fast', tone: 'gold' },
  fully_booked: { label: 'Fully booked', tone: 'red' },
}
const STATUS_TONE: Record<Booking['status'], 'green' | 'gold' | 'red' | 'grey' | 'navy'> = { pending: 'gold', approved: 'green', declined: 'red', cancelled: 'grey', waitlisted: 'navy' }

const price = (h: Hostel) => (h.price_max && h.price_max !== h.price_min ? `${cedis(h.price_min)} – ${cedis(h.price_max)}` : cedis(h.price_min))
const wa = (n: string) => `https://wa.me/${n.replace(/\D/g, '').replace(/^0/, '233')}`

export default function HostelsPage() {
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Hostel | null>(null)
  const [tab, setTab] = useState<'browse' | 'mine'>('browse')
  const q = useQuery({
    queryKey: ['hostels'],
    staleTime: 15 * 60_000,
    queryFn: async () => unwrap(await supabase.from('hostels').select('*').eq('published', true).order('featured', { ascending: false }).order('price_min')) as Hostel[],
  })
  const list = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter((h) => {
      if (['male', 'female', 'mixed'].includes(filter) && h.gender !== filter) return false
      if (filter === 'near' && !h.near_campus) return false
      if (filter === 'available' && h.availability === 'fully_booked') return false
      return !s || `${h.name} ${h.location} ${h.amenities.join(' ')}`.toLowerCase().includes(s)
    })
  }, [q.data, filter, search])
  const featured = q.data?.find((h) => h.featured)

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon="home_work" title="Find Your Hostel" subtitle="Accommodation options around campus. Compare prices, amenities and availability.">
        <div className="mt-4 flex gap-2">
          {(['browse', 'mine'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={clsx('rounded-xl px-4 py-2 text-xs font-bold', tab === t ? 'bg-secondary-container text-primary' : 'bg-white/10 text-white')}>{t === 'browse' ? 'Browse hostels' : 'My requests'}</button>
          ))}
        </div>
      </PageHeader>
      {tab === 'mine' ? <MyBookings /> : (
        <>
          <div className="mb-3"><SearchBox value={search} onChange={setSearch} placeholder="Search hostels, locations, amenities…" /></div>
          <div className="mb-4"><ChipRow<Filter> value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'mixed', label: 'Mixed' }, { value: 'near', label: 'Near campus' }, { value: 'available', label: 'Available' }]} /></div>
          {q.isLoading && <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>}
          {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
          {featured && filter === 'all' && !search && (
            <button onClick={() => setOpen(featured)} className="group relative mb-6 block w-full overflow-hidden rounded-2xl text-left shadow-lg">
              <HostelImage h={featured} width={1400} className="h-56 w-full object-cover transition duration-500 group-hover:scale-105 md:h-72" />
              <div className="absolute inset-0 bg-gradient-to-t from-primary via-primary/40 to-transparent" />
              <div className="absolute bottom-0 p-5 text-white">
                <Badge tone="gold">★ Featured</Badge>
                <h2 className="mt-2 text-2xl font-extrabold">{featured.name}</h2>
                <p className="text-sm text-white/80">{featured.location} • {featured.distance}</p>
                <p className="mt-1 text-lg font-black text-secondary-container">{price(featured)} <span className="text-xs font-normal text-white/70">/ year</span></p>
              </div>
            </button>
          )}
          {q.data && list.length === 0 && <EmptyState icon="home_work" title="No hostels match your filters" />}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {list.map((h) => (
              <button key={h.id} onClick={() => setOpen(h)} className="card overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="relative h-44 bg-surface-container-low">
                  <HostelImage h={h} width={700} className="h-full w-full object-cover" />
                  <span className="absolute left-3 top-3"><Badge tone={AVAIL[h.availability].tone}>{AVAIL[h.availability].label}</Badge></span>
                  <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold capitalize text-primary">{h.gender}</span>
                </div>
                <div className="p-4">
                  <h3 className="font-bold text-primary">{h.name}</h3>
                  <p className="text-xs text-on-surface-variant"><Icon name="location_on" className="align-middle text-sm" /> {h.location}{h.distance ? ` • ${h.distance}` : ''}</p>
                  {h.highlight && <p className="mt-1 text-xs text-secondary"><Icon name={h.highlight_icon ?? 'star'} className="align-middle text-sm" /> {h.highlight}</p>}
                  <div className="mt-2 flex flex-wrap gap-1">{h.amenities.slice(0, 4).map((a) => <span key={a} className="rounded-md bg-surface-container-low px-1.5 py-0.5 text-[10px]">{a}</span>)}</div>
                  <p className="mt-3 font-black text-primary">{price(h)} <span className="text-[11px] font-normal text-outline">/ year</span></p>
                </div>
              </button>
            ))}
          </div>
          <p className="mt-6 rounded-xl bg-surface-container-low p-3 text-[11px] text-on-surface-variant"><Icon name="info" className="mr-1 align-middle text-sm" />Prices are indicative and set by hostel managers. Always inspect a room and get a receipt before paying.</p>
        </>
      )}
      {open && <HostelDetail h={open} onClose={() => setOpen(null)} onBooked={() => { setOpen(null); setTab('mine') }} />}
    </div>
  )
}

/** Photo when there is one; otherwise a branded tile with the hostel's initials (never an empty box). */
function HostelImage({ h, width, className }: { h: Hostel; width: number; className: string }) {
  const [broken, setBroken] = useState(false)
  if (h.image_url && !broken) return <img src={img(h.image_url, width)} alt="" loading="lazy" onError={() => setBroken(true)} className={className} />
  const initials = h.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <div className={clsx(className, 'grid place-items-center bg-gradient-to-br from-primary-container to-primary')} aria-hidden="true">
      <span className="text-4xl font-black tracking-wide text-white/40">{initials || 'H'}</span>
    </div>
  )
}

function HostelDetail({ h, onClose, onBooked }: { h: Hostel; onClose: () => void; onBooked: () => void }) {
  const { profile, isVerified } = useAuth()
  const bookingOn = useFeature('hostel_booking')
  const qc = useQueryClient()
  const toast = useToast()
  const [form, setForm] = useState(false)
  const [f, setF] = useState({ room_type: '', phone: profile?.phone ?? '', message: '' })
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('hostel_bookings').insert({ hostel_id: h.id, room_type: f.room_type || null, phone: f.phone, message: f.message || null })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Request sent! The SRC welfare team will follow up.')
    void qc.invalidateQueries({ queryKey: ['my-bookings'] })
    onBooked()
  }
  return (
    <Modal open onClose={onClose} title={h.name} wide>
      <HostelImage h={h} width={1000} className="mb-4 h-56 w-full rounded-xl object-cover" />
      <div className="flex flex-wrap gap-2"><Badge tone={AVAIL[h.availability].tone}>{AVAIL[h.availability].label}</Badge><Badge tone="grey">{h.gender}</Badge>{h.near_campus && <Badge>Near campus</Badge>}</div>
      <p className="mt-3 text-2xl font-black text-primary">{price(h)} <span className="text-xs font-normal text-outline">/ academic year</span></p>
      <p className="mt-1 text-sm text-on-surface-variant"><Icon name="location_on" className="align-middle text-base" /> {h.location}{h.distance ? ` • ${h.distance}` : ''}</p>
      {h.description && <p className="mt-3 whitespace-pre-line text-sm">{h.description}</p>}
      {h.amenities.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-bold text-primary">Amenities</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">{h.amenities.map((a) => <span key={a} className="chip !cursor-default">{a}</span>)}</div>
        </>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {h.contact_phone && <a className="btn-outline" href={`tel:${h.contact_phone}`}><Icon name="call" className="text-base" /> Call</a>}
        {h.contact_whatsapp && <a className="btn-outline" href={wa(h.contact_whatsapp)} target="_blank" rel="noopener noreferrer"><Icon name="chat" className="text-base" /> WhatsApp</a>}
        {bookingOn && !isVerified && <p className="w-full text-xs text-on-surface-variant">Only verified students can request rooms. <Link to="/profile#verification" className="font-bold text-primary underline">Get verified</Link></p>}
        {bookingOn && isVerified && h.availability !== 'fully_booked' && !form && <button className="btn-gold flex-1" onClick={() => setForm(true)}>Request a room</button>}
        {h.availability === 'fully_booked' && bookingOn && isVerified && !form && <button className="btn-outline flex-1" onClick={() => setForm(true)}>Join waitlist</button>}
      </div>
      {form && (
        <form onSubmit={submit} className="mt-4 space-y-3 rounded-xl bg-surface-container-low p-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <div><label className="label" htmlFor="b-room">Room type</label>
              <select id="b-room" className="input" value={f.room_type} onChange={(e) => setF({ ...f, room_type: e.target.value })}>
                <option value="">Any</option>{['1 in a room', '2 in a room', '3 in a room', '4 in a room', 'Self-contained'].map((r) => <option key={r}>{r}</option>)}
              </select></div>
            <div><label className="label" htmlFor="b-phone">Phone *</label><input id="b-phone" className="input" required pattern="[0-9+ ]{9,16}" title="Phone number" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          </div>
          <div><label className="label" htmlFor="b-msg">Message</label><textarea id="b-msg" className="input h-16" maxLength={500} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
          <button className="btn-navy w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Send request'}</button>
          <p className="text-[10px] text-outline">This is a request, not a payment. You can send up to 5 per day.</p>
        </form>
      )}
    </Modal>
  )
}

function MyBookings() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const q = useQuery({
    queryKey: ['my-bookings'],
    staleTime: 2 * 60_000,
    queryFn: async () => unwrap(await supabase.from('hostel_bookings').select('*, hostel:hostels(name)').order('created_at', { ascending: false }).limit(50)) as Booking[],
  })
  async function cancel(b: Booking) {
    if (!(await confirm('Cancel this request?'))) return
    const { error } = await supabase.from('hostel_bookings').update({ status: 'cancelled' }).eq('id', b.id)
    if (error) return toast(friendlyError(error), true)
    void qc.invalidateQueries({ queryKey: ['my-bookings'] })
  }
  if (q.isLoading) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />
  if (!q.data?.length) return <EmptyState icon="bed" title="No hostel requests yet">Browse hostels and tap “Request a room”.</EmptyState>
  return (
    <div className="space-y-3">
      {q.data.map((b) => (
        <div key={b.id} className="card flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-primary">{b.hostel?.name ?? 'Hostel'}</h3>
            <p className="text-xs text-on-surface-variant">{b.room_type ?? 'Any room'} • sent {formatDate(b.created_at)}</p>
            {b.admin_note && <p className="mt-1 rounded-lg bg-surface-container-low p-2 text-xs"><b>SRC:</b> {b.admin_note}</p>}
          </div>
          <Badge tone={STATUS_TONE[b.status]}>{b.status}</Badge>
          {['pending', 'waitlisted'].includes(b.status) && <button className="btn-ghost text-xs text-error" onClick={() => cancel(b)}>Cancel</button>}
        </div>
      ))}
      {dialog}
    </div>
  )
}
