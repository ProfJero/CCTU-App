import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { ImagePicker } from '../../components/ImagePicker'
import { Avatar, Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../../components/ui'
import { img } from '../../lib/media'
import { friendlyError, supabase, unwrap } from '../../lib/supabase'
import type { Listing } from '../../lib/types'
import { cedis, timeAgo } from '../../lib/utils'
import { ReportDialog } from './SocialHub'

const CATS = ['Books', 'Electronics', 'Fashion', 'Hostel Items', 'Services', 'Food', 'Other']
const CONDITION: Record<string, string> = { new: 'New', like_new: 'Like new', used: 'Used' }

function contactLink(contact: string | null) {
  if (!contact) return undefined
  if (contact.includes('@')) return `mailto:${contact}`
  const digits = contact.replace(/[^\d+]/g, '')
  const intl = digits.startsWith('0') ? '233' + digits.slice(1) : digits.replace('+', '')
  return `https://wa.me/${intl}`
}

export default function Marketplace() {
  const { profile, isVerified } = useAuth()
  const [cat, setCat] = useState('all')
  const [search, setSearch] = useState('')
  const [selling, setSelling] = useState(false)
  const [open, setOpen] = useState<Listing | null>(null)
  const q = useQuery({
    queryKey: ['marketplace'],
    staleTime: 2 * 60_000,
    queryFn: async () =>
      unwrap(await supabase.from('marketplace').select('*, seller:profiles!marketplace_seller_profile_fk(id,full_name,avatar_url,role,department,level)').order('created_at', { ascending: false }).limit(200)) as Listing[],
  })
  const items = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter((l) => (cat === 'all' ? l.status === 'available' : cat === 'mine' ? l.seller_id === profile?.id : l.category === cat && l.status === 'available') && (!s || `${l.title} ${l.description}`.toLowerCase().includes(s)))
  }, [q.data, cat, search, profile?.id])

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1"><SearchBox value={search} onChange={setSearch} placeholder="Search textbooks, gadgets, services…" /></div>
        {isVerified
          ? <button className="btn-gold" onClick={() => setSelling(true)}><Icon name="sell" className="text-base" /> Sell something</button>
          : <Link to="/profile#verification" className="btn-outline text-xs"><Icon name="verified_user" className="text-base" /> Verify to sell</Link>}
      </div>
      <div className="mb-4"><ChipRow value={cat} onChange={setCat} options={[{ value: 'all', label: 'All' }, ...CATS.map((c) => ({ value: c, label: c })), { value: 'mine', label: 'My listings' }]} /></div>
      <p className="mb-3 rounded-xl bg-secondary-fixed/40 p-2.5 text-[11px] text-secondary"><Icon name="shield" className="mr-1 align-middle text-sm" />Meet in public places on campus and never pay before seeing an item. The SRC does not handle payments.</p>
      {q.isLoading && <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-56" />)}</div>}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data && items.length === 0 && <EmptyState icon="storefront" title="No listings here yet">List something you no longer need!</EmptyState>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {items.map((l) => (
          <button key={l.id} onClick={() => setOpen(l)} className="card overflow-hidden text-left transition hover:shadow-md">
            <div className="relative aspect-square bg-surface-container-low">
              {l.image_url ? <img src={img(l.image_url, 400)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Icon name="sell" className="absolute inset-0 m-auto h-fit w-fit text-5xl text-outline-variant" />}
              {l.status === 'sold' && <span className="absolute inset-0 grid place-items-center bg-black/50 text-lg font-black uppercase text-white">Sold</span>}
            </div>
            <div className="p-2.5">
              <p className="text-sm font-extrabold text-primary">{cedis(Number(l.price))}</p>
              <p className="line-clamp-1 text-xs font-semibold">{l.title}</p>
              <p className="text-[10px] text-outline">{CONDITION[l.condition]} · {timeAgo(l.created_at)}</p>
            </div>
          </button>
        ))}
      </div>
      <SellForm open={selling} onClose={() => setSelling(false)} />
      {open && <ListingDetail l={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ListingDetail({ l, onClose }: { l: Listing; onClose: () => void }) {
  const { profile, isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [report, setReport] = useState(false)
  const mine = l.seller_id === profile?.id
  const refresh = () => qc.invalidateQueries({ queryKey: ['marketplace'] })
  return (
    <Modal open onClose={onClose} title={l.title}>
      {l.image_url && <img src={img(l.image_url, 900)} alt="" className="mb-3 max-h-80 w-full rounded-xl object-cover" />}
      <p className="text-2xl font-extrabold text-primary">{cedis(Number(l.price))}</p>
      <div className="mt-1 flex gap-2"><Badge>{l.category}</Badge><Badge tone="grey">{CONDITION[l.condition]}</Badge>{l.status === 'sold' && <Badge tone="red">Sold</Badge>}</div>
      {l.description && <p className="mt-3 whitespace-pre-line text-sm">{l.description}</p>}
      <div className="mt-4 flex items-center gap-3 rounded-xl bg-surface-container-low p-3">
        <Avatar name={l.seller?.full_name} url={l.seller?.avatar_url} size={36} />
        <div><p className="text-sm font-bold text-primary">{l.seller?.full_name}</p><p className="text-[11px] text-on-surface-variant">{l.seller?.department}</p></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {!mine && l.status === 'available' && contactLink(l.contact) && <a className="btn-navy flex-1" href={contactLink(l.contact)} target="_blank" rel="noopener noreferrer"><Icon name="chat" className="text-base" /> Contact seller</a>}
        {mine && l.status === 'available' && (
          <button className="btn-gold flex-1" onClick={async () => {
            const { error } = await supabase.from('marketplace').update({ status: 'sold' }).eq('id', l.id)
            if (error) return toast(friendlyError(error), true)
            toast('Marked as sold'); void refresh(); onClose()
          }}>Mark as sold</button>
        )}
        {(mine || isAdmin) && (
          <button className="btn-outline" aria-label="Delete listing" onClick={async () => {
            if (!(await confirm('Delete this listing?'))) return
            const { error } = await supabase.from('marketplace').delete().eq('id', l.id)
            if (error) return toast(friendlyError(error), true)
            void refresh(); onClose()
          }}><Icon name="delete" className="text-base" /></button>
        )}
        {!mine && <button className="btn-ghost text-xs" onClick={() => setReport(true)}><Icon name="flag" className="text-base" /> Report</button>}
      </div>
      <ReportDialog open={report} onClose={() => setReport(false)} targetType="listing" targetId={l.id} />
      {dialog}
    </Modal>
  )
}

function SellForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const empty = { title: '', description: '', price: '', category: 'Books', condition: 'used', contact: profile?.phone ?? '' }
  const [f, setF] = useState(empty)
  const [image, setImage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const price = Number(f.price)
    if (!(price >= 0) || price >= 1_000_000) return toast('Enter a valid price', true)
    setBusy(true)
    const { error } = await supabase.from('marketplace').insert({ ...f, price, image_url: image, contact: f.contact || null })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Listing published')
    setF(empty); setImage(null)
    void qc.invalidateQueries({ queryKey: ['marketplace'] })
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Sell an item">
      <form onSubmit={submit} className="space-y-3">
        <ImagePicker folder="marketplace" value={image} onChange={setImage} label="Add a clear photo" />
        <div><label className="label" htmlFor="mk-title">Title *</label><input id="mk-title" className="input" required minLength={2} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="mk-price">Price (GH₵) *</label><input id="mk-price" type="number" min={0} step="0.01" inputMode="decimal" className="input" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
          <div><label className="label" htmlFor="mk-cond">Condition</label><select id="mk-cond" className="input" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>{Object.entries(CONDITION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        </div>
        <div><label className="label" htmlFor="mk-cat">Category</label><select id="mk-cat" className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div><label className="label" htmlFor="mk-desc">Description</label><textarea id="mk-desc" className="input h-20" maxLength={1000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div><label className="label" htmlFor="mk-contact">WhatsApp number or email *</label><input id="mk-contact" className="input" required maxLength={120} placeholder="024 000 0000" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Publish listing'}</button>
      </form>
    </Modal>
  )
}
