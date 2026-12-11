import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState, type FormEvent } from 'react'
import { ImagePicker } from '../components/ImagePicker'
import { Slideshow } from '../components/Slideshow'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { api } from '../lib/api'
import { img } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Banner, CardLink } from '../lib/types'
import { formatDate, hostOf, isSafeHttps, STUDENT_ID_HINT, STUDENT_ID_RE, timeAgo } from '../lib/utils'

// ------------------------------------------------------------ verification
interface QueueRow {
  id: string; full_name: string; email: string | null; student_id: string | null; pending_student_id: string | null
  department: string | null; level: string | null; verification_status: string; verification_note: string | null
  verification_requested_at: string | null; has_photo: boolean; created_at: string
  holder_id: string | null; holder_name: string | null; holder_email: string | null; holder_status: string | null
}
type QueueFilter = 'pending' | 'disputes' | 'rejected' | 'verified'

export function VerificationQueue() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [filter, setFilter] = useState<QueueFilter>('pending')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [photo, setPhoto] = useState<{ name: string; url: string | null } | null>(null)
  const [reject, setReject] = useState<QueueRow | null>(null)
  const [assign, setAssign] = useState<QueueRow | null>(null)
  const q = useQuery({
    queryKey: ['admin', 'verification', filter, search, page],
    staleTime: 30_000,
    queryFn: async () => unwrap(await supabase.rpc('admin_verification_queue', { p_filter: filter, p_search: search.trim() || null, p_limit: 25, p_offset: page * 25 })) as QueueRow[],
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] })

  async function approve(r: QueueRow) {
    if (!(await confirm(`Verify ${r.full_name}${r.student_id ? ` (${r.student_id})` : ''} as a CCTU student?`))) return
    try {
      unwrap(await supabase.rpc('admin_verify_student', { p_user: r.id, p_approve: true, p_note: null }))
      toast(`${r.full_name} is verified`)
      void refresh()
    } catch (e) { toast(friendlyError(e), true) }
  }
  async function showPhoto(r: QueueRow) {
    setPhoto({ name: r.full_name, url: null })
    try {
      const { url } = await api.verificationPhoto(r.id)
      setPhoto({ name: r.full_name, url })
    } catch (e) {
      setPhoto(null)
      toast(friendlyError(e), true)
    }
  }

  return (
    <>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <ChipRow<QueueFilter> value={filter} onChange={(v) => { setFilter(v); setPage(0) }} options={[{ value: 'pending', label: 'Waiting' }, { value: 'disputes', label: 'ID disputes' }, { value: 'rejected', label: 'Rejected' }, { value: 'verified', label: 'Verified' }]} />
        <div className="sm:ml-auto sm:w-72"><SearchBox value={search} onChange={(v) => { setSearch(v); setPage(0) }} placeholder="Name, student ID or email" /></div>
      </div>
      <p className="mb-3 text-[11px] text-outline">Students who confirm an @cctu.edu.gh email are verified automatically. Everyone you approve, reject or reassign is recorded in the audit log.</p>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon="verified_user" title={filter === 'disputes' ? 'No student ID disputes' : 'Nothing here'} />}
      <div className="space-y-3">
        {q.data?.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-primary">
                  {r.full_name}
                  <Badge tone={r.verification_status === 'verified' ? 'green' : r.verification_status === 'rejected' ? 'red' : 'grey'}>{r.verification_status}</Badge>
                </p>
                <p className="truncate text-[11px] text-on-surface-variant">{r.email} • ID {r.student_id ?? '—'}{r.department ? ` • ${r.department}` : ''}{r.level ? ` L${r.level}` : ''}</p>
                <p className="text-[10px] text-outline">Joined {formatDate(r.created_at)}{r.verification_requested_at ? ` • asked ${timeAgo(r.verification_requested_at)}` : ''}</p>
                {r.verification_note && <p className="mt-1 text-[11px] italic text-on-surface-variant">Note: {r.verification_note}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.has_photo && <button className="btn-outline !py-1.5 text-xs" onClick={() => showPhoto(r)}><Icon name="badge" className="text-sm" /> ID photo</button>}
                {r.verification_status !== 'verified' && <button className="btn-navy !py-1.5 text-xs" onClick={() => approve(r)}>Approve</button>}
                {r.verification_status !== 'rejected' && <button className="btn-ghost !py-1.5 text-xs text-error" onClick={() => setReject(r)}>{r.verification_status === 'verified' ? 'Revoke' : 'Reject'}</button>}
                <button className="btn-ghost !py-1.5 text-xs" onClick={() => setAssign(r)}>Set student ID</button>
              </div>
            </div>
            {r.pending_student_id && (
              <div className="mt-3 rounded-xl bg-error-container/50 p-3 text-xs text-[#93000a]">
                <b>ID dispute:</b> wants <span className="font-mono">{r.pending_student_id}</span>, which belongs to{' '}
                {r.holder_name ? <><b>{r.holder_name}</b> ({r.holder_email}, {r.holder_status})</> : 'no one now'}.
                <button className="btn-navy ml-2 mt-2 !py-1 text-[11px]" onClick={() => setAssign({ ...r, student_id: r.pending_student_id })}>Give the ID to {r.full_name.split(' ')[0]}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-between">
        <button className="btn-ghost text-xs" disabled={page === 0} onClick={() => setPage(page - 1)}>← Previous</button>
        <button className="btn-ghost text-xs" disabled={(q.data?.length ?? 0) < 25} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
      <Modal open={!!photo} onClose={() => setPhoto(null)} title={photo ? `ID photo: ${photo.name}` : undefined} wide>
        {photo?.url ? <img src={photo.url} alt={`Student ID photo of ${photo.name}`} className="mx-auto max-h-[70dvh] rounded-xl" referrerPolicy="no-referrer" /> : <div className="grid place-items-center py-10"><Spinner /></div>}
        <p className="mt-2 text-center text-[11px] text-outline">Private file. Don’t download or share it.</p>
      </Modal>
      {reject && <RejectDialog r={reject} onClose={() => setReject(null)} onDone={() => { setReject(null); void refresh() }} />}
      {assign && <AssignDialog r={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); void refresh() }} />}
      {dialog}
    </>
  )
}

function RejectDialog({ r, onClose, onDone }: { r: QueueRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      unwrap(await supabase.rpc('admin_verify_student', { p_user: r.id, p_approve: false, p_note: note.trim() || null }))
      toast('Done. The student has been notified.')
      onDone()
    } catch (err) { toast(friendlyError(err), true) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Not verified: ${r.full_name}`}>
      <form onSubmit={submit}>
        <label htmlFor="rej-note" className="label">Reason the student will see</label>
        <textarea id="rej-note" className="input h-24" maxLength={300} required minLength={5} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The photo is blurry. Please upload a clear photo of the front of your ID." />
        <button className="btn-danger mt-3 w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Confirm'}</button>
      </form>
    </Modal>
  )
}

function AssignDialog({ r, onClose, onDone }: { r: QueueRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [sid, setSid] = useState(r.student_id ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!STUDENT_ID_RE.test(sid.trim())) return toast(`${STUDENT_ID_HINT}.`, true)
    setBusy(true)
    try {
      unwrap(await supabase.rpc('admin_assign_student_id', { p_user: r.id, p_student_id: sid.trim(), p_note: note.trim() || null }))
      toast('Student ID assigned. Any previous holder lost it and was notified.')
      onDone()
    } catch (err) { toast(friendlyError(err), true) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Student ID for ${r.full_name}`}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-on-surface-variant">If another account holds this ID, it is released from that account first. Check the ID photo before you do this.</p>
        <div><label htmlFor="as-sid" className="label">Student ID</label><input id="as-sid" className="input font-mono" inputMode="numeric" pattern="[0-9]{8,12}" required value={sid} onChange={(e) => setSid(e.target.value)} /></div>
        <div><label htmlFor="as-note" className="label">Note for the audit log</label><input id="as-note" className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked ID card in person" /></div>
        <button className="btn-navy w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Assign ID'}</button>
      </form>
    </Modal>
  )
}

// ----------------------------------------------------------------- banners
type BannerForm = Omit<Banner, 'id' | 'created_at'> & { id?: string }
const emptyBanner = (order: number): BannerForm => ({ title: '', subtitle: '', image_url: null, alt_text: '', link_url: '', cta_label: '', starts_at: null, ends_at: null, sort_order: order, active: true })
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null)
export const validBannerLink = (v: string) => !v || (/^\/[A-Za-z0-9/_\-?=&#.%]*$/.test(v) && !v.startsWith('//')) || isSafeHttps(v)

export function BannersManager() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [editing, setEditing] = useState<BannerForm | null>(null)
  const q = useQuery({
    queryKey: ['admin', 'banners'],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('banners').select('*').order('sort_order').order('created_at')) as Banner[],
  })
  const rows = q.data ?? []
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin', 'banners'] }); void qc.invalidateQueries({ queryKey: ['banners'] }) }
  async function run(p: PromiseLike<{ error: unknown }>, ok?: string) {
    const { error } = await p
    if (error) return toast(friendlyError(error), true)
    if (ok) toast(ok)
    refresh()
  }
  async function move(i: number, dir: -1 | 1) {
    const a = rows[i]
    const b = rows[i + dir]
    if (!a || !b) return
    // renumber the whole list so ties can't block a move
    const order = rows.map((r) => r.id)
    order.splice(i, 1)
    order.splice(i + dir, 0, a.id)
    const results = await Promise.all(order.map((id, k) => supabase.from('banners').update({ sort_order: k + 1 }).eq('id', id)))
    const err = results.find((r) => r.error)?.error
    if (err) toast(friendlyError(err), true)
    refresh()
  }
  const status = (b: Banner) => {
    const now = new Date().toISOString()
    if (!b.active) return <Badge tone="grey">off</Badge>
    if (b.starts_at && b.starts_at > now) return <Badge tone="gold">scheduled</Badge>
    if (b.ends_at && b.ends_at <= now) return <Badge tone="grey">ended</Badge>
    return <Badge tone="green">live</Badge>
  }
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <p className="text-xs text-on-surface-variant">Slides on everyone’s Home page, in this order. Each one shows for 5 seconds.</p>
        <button className="btn-gold" onClick={() => setEditing(emptyBanner((rows.at(-1)?.sort_order ?? 0) + 1))}><Icon name="add" className="text-base" /> New slide</button>
      </div>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data && rows.length === 0 && <EmptyState icon="slideshow" title="No slides">Home shows a branded CCTU SRC banner until you add one.</EmptyState>}
      <div className="card divide-y divide-outline-variant/40">
        {rows.map((b, i) => (
          <div key={b.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="flex flex-col">
              <button className="btn-ghost !p-1" aria-label={`Move ${b.title} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="arrow_up" className="text-sm" /></button>
              <button className="btn-ghost !p-1" aria-label={`Move ${b.title} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><Icon name="arrow_down" className="text-sm" /></button>
            </div>
            {b.image_url ? <img src={img(b.image_url, 160)} alt="" onError={(e) => { const t = e.currentTarget; if (!t.dataset.fallback) { t.dataset.fallback = '1'; t.src = '/images/logo.png'; t.classList.replace('object-cover', 'object-contain') } }} className="h-12 w-20 shrink-0 rounded-lg bg-primary-container object-cover" /> : <span className="grid h-12 w-20 shrink-0 place-items-center rounded-lg bg-primary-container text-white/50"><Icon name="slideshow" /></span>}
            <div className="min-w-0 flex-1 basis-40">
              <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-primary"><span className="line-clamp-2">{b.title}</span> {status(b)}</p>
              <p className="truncate text-[11px] text-on-surface-variant">
                {b.starts_at || b.ends_at ? `${b.starts_at ? formatDate(b.starts_at) : 'now'} → ${b.ends_at ? formatDate(b.ends_at) : 'no end'}` : 'Always'}
                {b.link_url ? ` • links to ${b.link_url.startsWith('/') ? b.link_url : hostOf(b.link_url)}` : ''}
              </p>
            </div>
            <div className="ml-auto flex items-center">
            <button className="btn-ghost !px-2" aria-label={b.active ? `Turn off ${b.title}` : `Turn on ${b.title}`} onClick={() => run(supabase.from('banners').update({ active: !b.active }).eq('id', b.id), b.active ? 'Slide turned off' : 'Slide turned on')}><Icon name="power" className={clsx('text-lg', b.active ? 'text-green-700' : 'text-outline')} /></button>
            <button className="btn-ghost !px-2" aria-label={`Edit ${b.title}`} onClick={() => setEditing({ ...b })}><Icon name="edit" className="text-lg" /></button>
            <button className="btn-ghost !px-2 text-error" aria-label={`Delete ${b.title}`} onClick={async () => { if (await confirm(`Delete the slide “${b.title}”?`)) void run(supabase.from('banners').delete().eq('id', b.id), 'Slide deleted') }}><Icon name="delete" className="text-lg" /></button>
            </div>
          </div>
        ))}
      </div>
      {editing && <BannerEditor b={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh() }} />}
      {dialog}
    </div>
  )
}

function BannerEditor({ b, onClose, onSaved }: { b: BannerForm; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState(b)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof BannerForm>(k: K, v: BannerForm[K]) => setF((x) => ({ ...x, [k]: v }))
  const linkOk = validBannerLink(f.link_url ?? '')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!linkOk) return toast('Link must be an app path like /events or a full https:// address', true)
    if (f.starts_at && f.ends_at && f.ends_at <= f.starts_at) return toast('The end must be after the start', true)
    if (f.image_url && !f.alt_text?.trim()) return toast('Describe the image for screen readers (alt text)', true)
    setBusy(true)
    const row = {
      title: f.title.trim(), subtitle: f.subtitle?.trim() || null, image_url: f.image_url, alt_text: f.alt_text?.trim() || null,
      link_url: f.link_url?.trim() || null, cta_label: f.cta_label?.trim() || null, starts_at: f.starts_at, ends_at: f.ends_at,
      sort_order: f.sort_order, active: f.active,
    }
    const { error } = f.id ? await supabase.from('banners').update(row).eq('id', f.id) : await supabase.from('banners').insert(row)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Slide saved')
    onSaved()
  }
  const preview: Banner = { ...f, id: f.id ?? 'preview', created_at: '', subtitle: f.subtitle || null, alt_text: f.alt_text || null, link_url: f.link_url || null, cta_label: f.cta_label || null, title: f.title || 'Slide title' }
  return (
    <Modal open onClose={onClose} title={f.id ? 'Edit slide' : 'New slide'} wide>
      <div className="mb-4"><p className="label">Preview</p><Slideshow slides={[preview]} preview /></div>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor="bn-title" className="label">Title *</label><input id="bn-title" className="input" required minLength={2} maxLength={120} value={f.title} onChange={(e) => set('title', e.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor="bn-sub" className="label">Subtitle</label><input id="bn-sub" className="input" maxLength={160} value={f.subtitle ?? ''} onChange={(e) => set('subtitle', e.target.value)} /></div>
        <div className="sm:col-span-2">
          <span className="label">Image (wide photos work best, about 1600 × 500)</span>
          <ImagePicker folder="banners" value={f.image_url} onChange={(u) => set('image_url', u)} />
          {f.image_url && <button type="button" className="mt-1 text-xs text-error" onClick={() => set('image_url', null)}>Remove image</button>}
        </div>
        <div className="sm:col-span-2"><label htmlFor="bn-alt" className="label">Image description (alt text)</label><input id="bn-alt" className="input" maxLength={200} value={f.alt_text ?? ''} onChange={(e) => set('alt_text', e.target.value)} placeholder="e.g. Students at the 2026 SRC week opening" /></div>
        <div><label htmlFor="bn-link" className="label">Link (optional)</label><input id="bn-link" className="input" maxLength={300} value={f.link_url ?? ''} onChange={(e) => set('link_url', e.target.value)} placeholder="/events or https://…" aria-invalid={!linkOk} />{!linkOk && <p className="mt-1 text-[11px] text-error">Use an app path (/events) or https:// address</p>}</div>
        <div><label htmlFor="bn-cta" className="label">Button text</label><input id="bn-cta" className="input" maxLength={30} value={f.cta_label ?? ''} onChange={(e) => set('cta_label', e.target.value)} placeholder="e.g. Learn more" /></div>
        <div><label htmlFor="bn-start" className="label">Show from</label><input id="bn-start" type="datetime-local" className="input" value={toLocal(f.starts_at)} onChange={(e) => set('starts_at', fromLocal(e.target.value))} /></div>
        <div><label htmlFor="bn-end" className="label">Show until</label><input id="bn-end" type="datetime-local" className="input" value={toLocal(f.ends_at)} onChange={(e) => set('ends_at', fromLocal(e.target.value))} /></div>
        <label htmlFor="bn-active" className="flex items-center gap-2 text-sm sm:col-span-2"><input id="bn-active" type="checkbox" className="h-4 w-4 accent-primary" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active</label>
        <div className="flex gap-2 sm:col-span-2"><button type="button" className="btn-outline flex-1" onClick={onClose}>Cancel</button><button className="btn-navy flex-1" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save slide'}</button></div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------ card reports
interface CardReport { id: string; card_user_id: string; full_name: string; student_id: string | null; reason: string; status: string; links_disabled: boolean; links: CardLink[]; target_url: string | null; mode: string; created_at: string }

export function CardReports() {
  const qc = useQueryClient()
  const toast = useToast()
  const [status, setStatus] = useState('open')
  const q = useQuery({
    queryKey: ['admin', 'card-reports', status],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('admin_list_card_reports', { p_status: status, p_limit: 50 })) as CardReport[],
  })
  const [off, setOff] = useState<CardReport | null>(null)
  const [reason, setReason] = useState('')
  async function setLinks(r: CardReport, disabled: boolean, why: string | null = null) {
    try {
      unwrap(await supabase.rpc('admin_set_card_links', { p_user: r.card_user_id, p_disabled: disabled, p_reason: why }))
      toast(disabled ? 'Links switched off' : 'Links switched back on')
      setOff(null)
      void qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) { toast(friendlyError(e), true) }
  }
  async function dismiss(r: CardReport) {
    const { error } = await supabase.from('card_reports').update({ status: 'dismissed' }).eq('id', r.id)
    if (error) return toast(friendlyError(error), true)
    void qc.invalidateQueries({ queryKey: ['admin'] })
  }
  return (
    <>
      <div className="mb-4"><ChipRow value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'actioned', label: 'Actioned' }, { value: 'dismissed', label: 'Dismissed' }]} /></div>
      {q.isLoading && <Skeleton className="h-32" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon="qr_code" title="No card reports" />}
      <div className="space-y-3">
        {q.data?.map((r) => (
          <div key={r.id} className="card p-4">
            <p className="text-[11px] font-bold uppercase text-error">SRC card • reported {timeAgo(r.created_at)}</p>
            <p className="text-sm font-semibold text-primary">{r.full_name} <span className="font-mono text-xs text-outline">{r.student_id}</span> {r.links_disabled && <Badge tone="red">links off</Badge>}</p>
            <p className="text-sm"><b>Reason:</b> {r.reason}</p>
            <ul className="mt-2 space-y-1 rounded-xl bg-surface-container-low p-3 text-xs">
              {r.mode === 'link' && r.target_url && <li><b>Direct link:</b> <span className="break-all">{r.target_url}</span></li>}
              {(r.links ?? []).map((l) => <li key={l.url} className="break-all"><Icon name={l.kind} className="mr-1 text-xs" />{l.url}</li>)}
              {!r.target_url && !(r.links ?? []).length && <li className="text-outline">No links on this card</li>}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.links_disabled
                ? <button className="btn-outline !py-1.5 text-xs" onClick={() => setLinks(r, false)}>Switch links back on</button>
                : <button className="btn-danger !py-1.5 text-xs" onClick={() => { setReason(r.reason); setOff(r) }}>Switch off links</button>}
              {r.status === 'open' && <button className="btn-outline !py-1.5 text-xs" onClick={() => dismiss(r)}>Dismiss</button>}
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!off} onClose={() => setOff(null)} title="Switch off card links">
        {off && (
          <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); if (reason.trim().length >= 3) void setLinks(off, true, reason.trim()) }}>
            <p className="text-sm text-on-surface-variant">People who scan <b className="text-primary">{off.full_name}</b>’s card will no longer be sent to their links.</p>
            <div>
              <label className="label" htmlFor="card-off-reason">Reason (the student will see this)</label>
              <textarea id="card-off-reason" className="input h-20" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setOff(null)}>Cancel</button>
              <button className="btn-danger">Switch off links</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
