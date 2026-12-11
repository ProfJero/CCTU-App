import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { ImagePicker } from '../../components/ImagePicker'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../../components/ui'
import { img } from '../../lib/media'
import { friendlyError, supabase, unwrap } from '../../lib/supabase'
import type { LostFoundItem } from '../../lib/types'
import { formatDate, isoDay, timeAgo } from '../../lib/utils'
import { ReportDialog } from './SocialHub'

const CATEGORIES = ['Electronics', 'Documents', 'Books', 'Clothing', 'Accessories', 'ID Cards', 'Other']
type Filter = 'all' | 'lost' | 'found' | 'resolved' | 'mine'

export default function LostFound() {
  const { profile } = useAuth()
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<'lost' | 'found' | null>(null)
  const [detail, setDetail] = useState<LostFoundItem | null>(null)
  const q = useQuery({
    queryKey: ['lost_found'],
    staleTime: 2 * 60_000,
    queryFn: async () => unwrap(await supabase.from('lost_found').select('*').order('created_at', { ascending: false }).limit(200)) as LostFoundItem[],
  })
  const items = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter((i) => {
      if (filter === 'lost' && (i.type !== 'lost' || i.status !== 'open')) return false
      if (filter === 'found' && (i.type !== 'found' || i.status !== 'open')) return false
      if (filter === 'resolved' && i.status !== 'resolved') return false
      if (filter === 'mine' && i.reporter_id !== profile?.id) return false
      if (filter === 'all' && i.status === 'resolved') return false
      return !s || `${i.title} ${i.description} ${i.location} ${i.category}`.toLowerCase().includes(s)
    })
  }, [q.data, filter, search, profile?.id])

  return (
    <div className="mx-auto max-w-3xl">
      <section className="relative mb-4 overflow-hidden rounded-2xl bg-gradient-to-br from-primary-container to-primary p-5 text-white">
        <div className="flex items-center gap-2"><Icon name="search" className="text-secondary-container" /><h2 className="text-xl font-extrabold">Lost &amp; Found</h2></div>
        <p className="mt-1 text-sm text-white/75">Report lost items or help others find what they’ve lost</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button onClick={() => setForm('lost')} className="btn bg-white text-primary"><Icon name="report" className="text-base" /> Report Lost</button>
          <button onClick={() => setForm('found')} className="btn-gold"><Icon name="check_circle" className="text-base" /> Report Found</button>
        </div>
      </section>
      <div className="mb-3"><SearchBox value={search} onChange={setSearch} placeholder="Search for items..." /></div>
      <div className="mb-3">
        <ChipRow<Filter> value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All Items' }, { value: 'lost', label: '📢 Lost' }, { value: 'found', label: '🔍 Found' }, { value: 'resolved', label: '✅ Resolved' }, { value: 'mine', label: 'My reports' }]} />
      </div>
      <p className="mb-3 text-xs text-on-surface-variant">Showing <strong>{items.length}</strong> item{items.length === 1 ? '' : 's'}</p>
      {q.isLoading && <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data && items.length === 0 && <EmptyState title="No items found" />}
      <div className="space-y-3">
        {items.map((i) => (
          <button key={i.id} onClick={() => setDetail(i)} className="card flex w-full gap-3 p-3 text-left transition hover:shadow-md">
            {i.image_url ? (
              <img src={img(i.image_url, 160)} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
            ) : (
              <div className={clsx('grid h-16 w-16 shrink-0 place-items-center rounded-xl', i.type === 'lost' ? 'bg-error-container text-error' : 'bg-green-100 text-green-700')}>
                <Icon name={i.type === 'lost' ? 'report' : 'check_circle'} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-bold text-primary">{i.title}</h3>
                {i.status === 'resolved' ? <Badge tone="green">Resolved</Badge> : <Badge tone={i.type === 'lost' ? 'red' : 'gold'}>{i.type}</Badge>}
              </div>
              <p className="text-[11px] text-on-surface-variant">{i.category} • {i.location}</p>
              <p className="mt-0.5 line-clamp-1 text-xs text-on-surface-variant">{i.description}</p>
              <p className="mt-0.5 text-[11px] text-outline">📅 {formatDate(i.item_date)} · posted {timeAgo(i.created_at)}</p>
            </div>
          </button>
        ))}
      </div>
      <ReportForm type={form} onClose={() => setForm(null)} />
      <Detail item={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

function Detail({ item, onClose }: { item: LostFoundItem | null; onClose: () => void }) {
  const { profile, isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [report, setReport] = useState(false)
  if (!item) return null
  const mine = item.reporter_id === profile?.id
  const update = async (patch: Partial<LostFoundItem>, msg: string) => {
    const { error } = await supabase.from('lost_found').update(patch).eq('id', item.id)
    if (error) return toast(friendlyError(error), true)
    toast(msg)
    void qc.invalidateQueries({ queryKey: ['lost_found'] })
    onClose()
  }
  const contactHref = item.contact ? (item.contact.includes('@') ? `mailto:${item.contact}` : `tel:${item.contact.replace(/\s/g, '')}`) : undefined
  return (
    <Modal open onClose={onClose} title={item.type === 'lost' ? 'Lost item' : 'Found item'}>
      {item.image_url && <img src={img(item.image_url, 800)} alt="" className="mb-3 max-h-72 w-full rounded-xl object-cover" />}
      <h3 className="text-xl font-bold text-primary">{item.title}</h3>
      <div className="mt-1 flex gap-2"><Badge>{item.category}</Badge>{item.status === 'resolved' && <Badge tone="green">Resolved</Badge>}</div>
      <p className="mt-3 whitespace-pre-line text-sm">{item.description}</p>
      <div className="mt-3 space-y-1 text-sm text-on-surface-variant">
        <p><Icon name="location_on" className="align-middle text-base" /> {item.location}</p>
        <p><Icon name="calendar_today" className="align-middle text-base" /> {formatDate(item.item_date)}</p>
        {item.contact && <p><Icon name="contact_mail" className="align-middle text-base" /> {item.contact}</p>}
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        {!mine && contactHref && item.status === 'open' && <a href={contactHref} className="btn-navy flex-1">{item.type === 'found' ? 'This is mine — contact' : 'I found it — contact'}</a>}
        {(mine || isAdmin) && item.status === 'open' && <button className="btn-gold flex-1" onClick={() => update({ status: 'resolved' }, 'Marked as resolved 🎉')}>Mark resolved</button>}
        {(mine || isAdmin) && (
          <button className="btn-outline" onClick={async () => {
            if (!(await confirm('Delete this report?'))) return
            const { error } = await supabase.from('lost_found').delete().eq('id', item.id)
            if (error) return toast(friendlyError(error), true)
            void qc.invalidateQueries({ queryKey: ['lost_found'] })
            onClose()
          }}><Icon name="delete" className="text-base" /></button>
        )}
        {isAdmin && <button className="btn-outline" onClick={() => update({ is_hidden: !item.is_hidden }, item.is_hidden ? 'Restored' : 'Hidden')}>{item.is_hidden ? 'Unhide' : 'Hide'}</button>}
        {!mine && <button className="btn-ghost text-xs" onClick={() => setReport(true)}><Icon name="flag" className="text-base" /> Report</button>}
      </div>
      <ReportDialog open={report} onClose={() => setReport(false)} targetType="lost_found" targetId={item.id} />
      {dialog}
    </Modal>
  )
}

function ReportForm({ type, onClose }: { type: 'lost' | 'found' | null; onClose: () => void }) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const empty = { title: '', category: '', description: '', location: '', item_date: isoDay(), contact: profile?.email ?? '' }
  const [f, setF] = useState(empty)
  const [image, setImage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('lost_found').insert({ ...f, type, image_url: image, contact: f.contact || null })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast(type === 'lost' ? '📢 Lost item reported' : '🔍 Found item reported — thank you!')
    setF(empty)
    setImage(null)
    void qc.invalidateQueries({ queryKey: ['lost_found'] })
    onClose()
  }
  return (
    <Modal open={!!type} onClose={onClose} title={type === 'lost' ? 'Report Lost Item' : 'Report Found Item'}>
      <form onSubmit={submit} className="space-y-3">
        <div><label className="label" htmlFor="lf-title">Item Name *</label><input id="lf-title" className="input" placeholder="e.g., Blue Backpack" required minLength={2} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div><label className="label" htmlFor="lf-cat">Category *</label>
          <select id="lf-cat" className="input" required value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Select Category</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select></div>
        <div><span className="label">Item Image</span><ImagePicker folder="lost_found" value={image} onChange={setImage} /></div>
        <div><label className="label" htmlFor="lf-desc">Description *</label><textarea id="lf-desc" className="input h-20" placeholder="Describe the item (colour, brand, unique features...)" required minLength={3} maxLength={1000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="lf-loc">Location *</label><input id="lf-loc" className="input" placeholder="e.g., CS Lab 1" required minLength={2} maxLength={160} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></div>
          <div><label className="label" htmlFor="lf-date">Date *</label><input id="lf-date" type="date" className="input" required max={isoDay()} value={f.item_date} onChange={(e) => setF({ ...f, item_date: e.target.value })} /></div>
        </div>
        <div><label className="label" htmlFor="lf-contact">Contact (email or phone)</label><input id="lf-contact" className="input" maxLength={254} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></div>
        <div className="flex gap-2 pt-1"><button type="button" className="btn-outline flex-1" onClick={onClose}>Cancel</button><button className="btn-gold flex-1" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Submit'}</button></div>
      </form>
    </Modal>
  )
}
