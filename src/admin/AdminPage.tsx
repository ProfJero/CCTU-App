import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Modal, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { api } from '../lib/api'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Booking, Feedback, Role } from '../lib/types'
import { formatDate, timeAgo } from '../lib/utils'
import { FEEDBACK_TONE } from '../pages/Voice'
import { ConsoleLayout, type ConsoleGroup } from '../components/Console'
import { COLLECTIONS } from './config'
import { CrudManager } from './CrudManager'
import { BannersManager, CardReports, VerificationQueue } from './Extras'

const OPS = [
  { key: 'overview', label: 'Overview', icon: 'space_dashboard' },
  { key: 'verification', label: 'Verification', icon: 'verified_user', count: 'pending_verification' },
  { key: 'feedback', label: 'SRC Voice inbox', icon: 'inbox', count: 'open_feedback' },
  { key: 'bookings', label: 'Hostel requests', icon: 'bed', count: 'pending_bookings' },
  { key: 'reports', label: 'Moderation', icon: 'flag', count: 'open_reports' },
  { key: 'cards', label: 'Card reports', icon: 'qr_code' },
  { key: 'banners', label: 'Home slides', icon: 'slideshow' },
  { key: 'users', label: 'Users & roles', icon: 'manage_accounts' },
  { key: 'broadcast', label: 'Broadcast', icon: 'campaign' },
  { key: 'audit', label: 'Audit log', icon: 'history' },
]

const useOverview = () => useQuery({ queryKey: ['admin', 'overview'], staleTime: 60_000, queryFn: async () => unwrap(await supabase.rpc('admin_overview')) as Record<string, number> })

export default function AdminPage() {
  const { isSuperAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const overview = useOverview()
  const tab = params.get('tab') ?? 'overview'
  const collection = COLLECTIONS.find((c) => c.table === tab)
  const groups: ConsoleGroup[] = [
    { title: 'Operations', items: OPS.map((o) => ({ key: o.key, label: o.label, icon: o.icon, badge: o.count ? overview.data?.[o.count] : null })) },
    { title: 'Content', items: COLLECTIONS.map((c) => ({ key: c.table, label: c.label, icon: c.icon })) },
  ]
  const known = groups.some((g) => g.items.some((i) => i.key === tab))
  return (
    <ConsoleLayout
      label="SRC administration"
      title="Admin Panel"
      subtitle="Manage content, respond to students and keep the community safe."
      icon="admin_panel_settings"
      groups={groups}
      active={known ? tab : 'overview'}
      onSelect={(k) => setParams({ tab: k })}
      actions={isSuperAdmin ? <Link to="/dev" className="btn-outline !py-2 text-xs"><Icon name="monitoring" className="text-sm" /> Developer</Link> : undefined}
    >
      {collection ? <CrudManager key={collection.table} c={collection} />
        : tab === 'verification' ? <VerificationQueue />
        : tab === 'cards' ? <CardReports />
        : tab === 'banners' ? <BannersManager />
        : tab === 'feedback' ? <FeedbackInbox />
        : tab === 'bookings' ? <BookingRequests />
        : tab === 'reports' ? <Reports />
        : tab === 'users' ? <Users />
        : tab === 'broadcast' ? <Broadcast />
        : tab === 'audit' ? <Audit />
        : <Overview go={(k) => setParams({ tab: k })} />}
    </ConsoleLayout>
  )
}

// ---------------------------------------------------------------- overview
function Overview({ go }: { go: (k: string) => void }) {
  const q = useOverview()
  const attention = [
    { k: 'pending_verification', label: 'Waiting for verification', icon: 'verified_user', to: 'verification' },
    { k: 'id_disputes', label: 'Student ID disputes', icon: 'badge', to: 'verification' },
    { k: 'open_feedback', label: 'Open SRC Voice issues', icon: 'inbox', to: 'feedback' },
    { k: 'pending_bookings', label: 'Pending hostel requests', icon: 'bed', to: 'bookings' },
    { k: 'open_reports', label: 'Open reports', icon: 'flag', to: 'reports' },
  ]
  const community = [
    { k: 'students', label: 'Registered students', icon: 'school', to: 'users' },
    { k: 'new_this_week', label: 'New this week', icon: 'person_add', to: 'users' },
    { k: 'posts_today', label: 'Posts today', icon: 'forum', to: '' },
    { k: 'open_lost_found', label: 'Open lost & found', icon: 'search', to: '' },
  ]
  if (q.isLoading) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-28" />)}</div>
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />
  const waiting = attention.reduce((a, t) => a + (q.data?.[t.k] ?? 0), 0)
  return (
    <div className="space-y-6">
      <div className={clsx('flex items-center gap-3 rounded-2xl border p-4', waiting ? 'border-secondary-container/70 bg-secondary-fixed/40' : 'border-[#15803d]/25 bg-[#15803d]/5')}>
        <span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', waiting ? 'bg-secondary-container text-primary' : 'bg-[#15803d] text-white')}><Icon name={waiting ? 'notifications_active' : 'check'} /></span>
        <div>
          <p className="font-bold text-primary">{waiting ? `${waiting.toLocaleString()} item${waiting === 1 ? '' : 's'} need${waiting === 1 ? 's' : ''} attention` : 'All caught up'}</p>
          <p className="text-xs text-on-surface-variant">{waiting ? 'Start with verification and SRC Voice: students are waiting on those.' : 'No pending verifications, requests or reports.'}</p>
        </div>
      </div>
      <StatGroup title="Needs attention" tiles={attention} data={q.data} go={go} alert />
      <StatGroup title="Community" tiles={community} data={q.data} go={go} />
    </div>
  )
}

function StatGroup({ title, tiles, data, go, alert }: { title: string; tiles: { k: string; label: string; icon: string; to: string }[]; data?: Record<string, number>; go: (k: string) => void; alert?: boolean }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-outline">{title}</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((t) => {
          const n = data?.[t.k] ?? 0
          const hot = alert && n > 0
          const Tag = t.to ? 'button' : 'div'
          return (
            <Tag key={t.k} {...(t.to ? { type: 'button' as const, onClick: () => go(t.to) } : {})} className={clsx('group relative flex flex-col rounded-2xl border bg-white p-4 text-left shadow-sm transition', t.to && 'hover:-translate-y-0.5 hover:shadow-md', hot ? 'border-secondary-container' : 'border-outline-variant/50')}>
              <span className={clsx('grid h-9 w-9 place-items-center rounded-xl', hot ? 'bg-secondary-container text-primary' : 'bg-surface-container-low text-primary')}><Icon name={t.icon} className="text-base" /></span>
              <span className="mt-3 text-[28px] font-black leading-none tabular-nums text-primary">{n.toLocaleString()}</span>
              <span className="mt-1 text-xs leading-snug text-on-surface-variant">{t.label}</span>
              {t.to && <Icon name="arrow_forward" className="absolute right-3 top-4 text-xs text-outline opacity-0 transition group-hover:opacity-100" />}
            </Tag>
          )
        })}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- feedback
type AdminFeedback = Feedback & { sender_name: string | null; sender_student_id: string | null }
function FeedbackInbox() {
  const [status, setStatus] = useState('open')
  const q = useQuery({
    queryKey: ['admin', 'feedback', status],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('admin_list_feedback', { p_status: status === 'all' ? null : status, p_limit: 50, p_offset: 0 })) as AdminFeedback[],
  })
  return (
    <>
      <div className="mb-4"><ChipRow value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'in_review', label: 'In review' }, { value: 'resolved', label: 'Resolved' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} /></div>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon="inbox" title="Inbox zero 🎉" />}
      <div className="space-y-3">{q.data?.map((f) => <FeedbackItem key={f.id} f={f} />)}</div>
    </>
  )
}

function FeedbackItem({ f }: { f: AdminFeedback }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [reply, setReply] = useState(f.admin_response ?? '')
  const [status, setStatus] = useState(f.status)
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('feedback').update({ status, admin_response: reply.trim() || null }).eq('id', f.id)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Response saved — the student has been notified')
    void qc.invalidateQueries({ queryKey: ['admin'] })
  }
  return (
    <form onSubmit={save} className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase text-secondary">{f.category} • {timeAgo(f.created_at)}</p>
          <h3 className="font-bold text-primary">{f.subject}</h3>
          <p className="text-[11px] text-on-surface-variant">{f.anonymous ? '🕶 Anonymous student' : `${f.sender_name ?? 'Unknown'} (${f.sender_student_id ?? '—'})`}</p>
        </div>
        <Badge tone={FEEDBACK_TONE[f.status]}>{f.status.replace('_', ' ')}</Badge>
      </div>
      <p className="mt-2 whitespace-pre-line text-sm">{f.message}</p>
      <textarea className="input mt-3 h-20" placeholder="Write a response the student will see…" maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Response" />
      <div className="mt-2 flex flex-wrap gap-2">
        <select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value as Feedback['status'])} aria-label="Status">
          {['open', 'in_review', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <button className="btn-navy" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- bookings
interface AdminBooking {
  id: string; hostel_id: string; hostel_name: string | null; user_id: string; full_name: string | null; student_id: string | null
  room_type: string | null; message: string | null; phone: string | null; status: Booking['status']; admin_note: string | null; created_at: string
}
const BOOKING_TONE: Record<Booking['status'], 'green' | 'red' | 'gold' | 'grey'> = { approved: 'green', declined: 'red', pending: 'gold', waitlisted: 'gold', cancelled: 'grey' }
const ACTION_COPY: Record<'approved' | 'waitlisted' | 'declined', { title: string; button: string; hint: string }> = {
  approved: { title: 'Approve request', button: 'Approve', hint: 'e.g. room number, when to pay and who to see on arrival' },
  waitlisted: { title: 'Move to waitlist', button: 'Waitlist', hint: 'e.g. expected date a room may free up' },
  declined: { title: 'Decline request', button: 'Decline', hint: 'e.g. the hostel is full for this semester' },
}

function BookingRequests() {
  const qc = useQueryClient()
  const toast = useToast()
  const [status, setStatus] = useState('pending')
  const [acting, setActing] = useState<{ b: AdminBooking; s: 'approved' | 'waitlisted' | 'declined' } | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const q = useQuery({
    queryKey: ['admin', 'bookings', status],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('admin_list_bookings', { p_status: status, p_limit: 100 })) as AdminBooking[],
  })
  function open(b: AdminBooking, s: 'approved' | 'waitlisted' | 'declined') { setNote(b.admin_note ?? ''); setActing({ b, s }) }
  async function confirmAction(e: FormEvent) {
    e.preventDefault()
    if (!acting) return
    setBusy(true)
    const { error } = await supabase.from('hostel_bookings').update({ status: acting.s, admin_note: note.trim() || null }).eq('id', acting.b.id)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast(`Request ${acting.s}. The student has been notified.`)
    setActing(null)
    void qc.invalidateQueries({ queryKey: ['admin'] })
  }
  return (
    <>
      <div className="mb-4"><ChipRow value={status} onChange={setStatus} options={['pending', 'waitlisted', 'approved', 'declined', 'cancelled', 'all'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} /></div>
      {q.isLoading && <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon="bed" title={status === 'all' ? 'No hostel requests yet' : `No ${status} requests`}>Requests students send from the Hostels page appear here.</EmptyState>}
      <div className="space-y-3">
        {q.data?.map((b) => (
          <article key={b.id} className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-bold text-primary">{b.hostel_name ?? 'Hostel removed'}</h3>
                <p className="mt-0.5 text-sm text-on-surface-variant">{b.full_name ?? 'Deleted account'} <span className="text-outline">• {b.student_id ?? 'no student ID'}</span></p>
              </div>
              <Badge tone={BOOKING_TONE[b.status]}>{b.status}</Badge>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
              <div><dt className="text-outline">Room</dt><dd className="font-semibold">{b.room_type ?? 'Any room'}</dd></div>
              <div><dt className="text-outline">Phone</dt><dd className="font-semibold">{b.phone ? <a className="text-primary underline-offset-2 hover:underline" href={`tel:${b.phone}`}>{b.phone}</a> : '—'}</dd></div>
              <div><dt className="text-outline">Sent</dt><dd className="font-semibold">{formatDate(b.created_at)}</dd></div>
            </dl>
            {b.message && <p className="mt-3 rounded-xl bg-surface-container-low p-3 text-sm">“{b.message}”</p>}
            {b.admin_note && <p className="mt-2 text-xs text-on-surface-variant"><b>Note to student:</b> {b.admin_note}</p>}
            {['pending', 'waitlisted'].includes(b.status) && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-outline-variant/40 pt-3">
                <button type="button" className="btn-navy !py-2 text-xs" onClick={() => open(b, 'approved')}><Icon name="check" className="text-xs" /> Approve</button>
                {b.status === 'pending' && <button type="button" className="btn-outline !py-2 text-xs" onClick={() => open(b, 'waitlisted')}>Waitlist</button>}
                <button type="button" className="btn-ghost !py-2 text-xs text-error" onClick={() => open(b, 'declined')}>Decline</button>
              </div>
            )}
          </article>
        ))}
      </div>
      <Modal open={!!acting} onClose={() => setActing(null)} title={acting ? ACTION_COPY[acting.s].title : ''}>
        {acting && (
          <form onSubmit={confirmAction} className="space-y-3 p-5">
            <p className="text-sm text-on-surface-variant"><b className="text-primary">{acting.b.full_name ?? 'Student'}</b> • {acting.b.hostel_name}</p>
            <div>
              <label className="label" htmlFor="booking-note">Note to the student (optional)</label>
              <textarea id="booking-note" className="input h-24" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={ACTION_COPY[acting.s].hint} />
              <p className="mt-1 text-[11px] text-outline">The student gets a notification with this note.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setActing(null)}>Cancel</button>
              <button className={acting.s === 'declined' ? 'btn-outline !border-error !text-error' : 'btn-navy'} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : ACTION_COPY[acting.s].button}</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}

// ----------------------------------------------------------------- reports
interface Report { id: string; reporter_id: string; target_type: 'post' | 'comment' | 'lost_found' | 'listing'; target_id: string; reason: string; status: string; created_at: string }
const TARGET_TABLE = { post: 'posts', comment: 'comments', lost_found: 'lost_found', listing: 'marketplace' } as const

function Reports() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [status, setStatus] = useState('open')
  const q = useQuery({
    queryKey: ['admin', 'reports', status],
    staleTime: 60_000,
    queryFn: async () => {
      const reports = unwrap(await supabase.from('reports').select('*').eq('status', status).order('created_at', { ascending: false }).limit(50)) as Report[]
      // Fetch the reported content in one query per type.
      const targets: Record<string, Record<string, any>> = {}
      for (const type of Object.keys(TARGET_TABLE) as Report['target_type'][]) {
        const ids = [...new Set(reports.filter((r) => r.target_type === type).map((r) => r.target_id))]
        if (!ids.length) continue
        const rows = unwrap(await supabase.from(TARGET_TABLE[type]).select('*').in('id', ids)) as Record<string, any>[]
        for (const row of rows) targets[row.id] = row
      }
      return { reports, targets }
    },
  })
  async function resolve(r: Report, action: 'hide' | 'delete' | 'dismiss') {
    const table = TARGET_TABLE[r.target_type]
    if (action === 'delete' && !(await confirm('Permanently delete this content?'))) return
    if (action !== 'dismiss') {
      const res = action === 'hide' ? await supabase.from(table).update({ is_hidden: true }).eq('id', r.target_id) : await supabase.from(table).delete().eq('id', r.target_id)
      if (res.error) return toast(friendlyError(res.error), true)
    }
    // Close every open report about the same item.
    const { error } = await supabase.from('reports').update({ status: action === 'dismiss' ? 'dismissed' : 'actioned' }).eq('target_id', r.target_id).eq('status', 'open')
    if (error) return toast(friendlyError(error), true)
    toast(action === 'dismiss' ? 'Report dismissed' : 'Content removed')
    void qc.invalidateQueries({ queryKey: ['admin'] })
    void qc.invalidateQueries({ queryKey: ['feed'] })
  }
  return (
    <>
      <div className="mb-4"><ChipRow value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'actioned', label: 'Actioned' }, { value: 'dismissed', label: 'Dismissed' }]} /></div>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.reports.length === 0 && <EmptyState icon="verified_user" title="No reports" />}
      <div className="space-y-3">
        {q.data?.reports.map((r) => {
          const t = q.data.targets[r.target_id]
          return (
            <div key={r.id} className="card p-4">
              <p className="text-[11px] font-bold uppercase text-error">{r.target_type.replace('_', ' ')} • reported {timeAgo(r.created_at)}</p>
              <p className="text-sm"><b>Reason:</b> {r.reason}</p>
              <div className="mt-2 rounded-xl bg-surface-container-low p-3 text-sm">
                {t ? <>{t.title && <p className="font-bold">{t.title}</p>}<p className="line-clamp-4 whitespace-pre-line">{t.content ?? t.description}</p>{t.is_hidden && <Badge tone="grey">hidden</Badge>}</> : <i className="text-outline">Content already deleted</i>}
                {r.target_type === 'post' && t && <Link to={`/post/${t.id}`} className="mt-1 inline-block text-xs font-bold text-primary">Open post →</Link>}
              </div>
              {r.status === 'open' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {t && r.target_type !== 'comment' && <button className="btn-navy !py-1.5 text-xs" onClick={() => resolve(r, 'hide')}>Hide</button>}
                  {t && <button className="btn-danger !py-1.5 text-xs" onClick={() => resolve(r, 'delete')}>Delete</button>}
                  <button className="btn-outline !py-1.5 text-xs" onClick={() => resolve(r, 'dismiss')}>Dismiss</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {dialog}
    </>
  )
}

// ------------------------------------------------------------------- users
interface AdminUser { id: string; full_name: string; student_id: string | null; email: string | null; phone: string | null; department: string | null; level: string | null; role: Role; is_suspended: boolean; created_at: string; last_sign_in_at: string | null }
function Users() {
  const { profile, isSuperAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const q = useQuery({
    queryKey: ['admin', 'users', search, page],
    staleTime: 30_000,
    queryFn: async () => unwrap(await supabase.rpc('admin_list_users', { p_search: search.trim() || null, p_limit: 25, p_offset: page * 25 })) as AdminUser[],
  })
  async function setRole(u: AdminUser, role: Role) {
    if (!(await confirm(`Make ${u.full_name} a ${role.replace('_', ' ')}?`))) return
    const { error } = await supabase.rpc('admin_set_role', { p_user: u.id, p_role: role })
    if (error) return toast(friendlyError(error), true)
    toast('Role updated')
    void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
  }
  async function suspend(u: AdminUser) {
    if (!(await confirm(u.is_suspended ? `Restore ${u.full_name}?` : `Suspend ${u.full_name}? They will be able to read but not post.`))) return
    const { error } = await supabase.rpc('admin_set_suspended', { p_user: u.id, p_suspended: !u.is_suspended })
    if (error) return toast(friendlyError(error), true)
    toast(u.is_suspended ? 'User restored' : 'User suspended')
    void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
  }
  return (
    <>
      <div className="mb-4"><SearchBox value={search} onChange={(v) => { setSearch(v); setPage(0) }} placeholder="Search name, student ID or email…" /></div>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState title="No users found" />}
      <div className="card divide-y divide-outline-variant/40">
        {q.data?.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-primary">{u.full_name}{u.role !== 'student' && <Badge tone="gold">{u.role.replace('_', ' ')}</Badge>}{u.is_suspended && <Badge tone="red">suspended</Badge>}</p>
              <p className="truncate text-[11px] text-on-surface-variant">{u.student_id ?? '—'} • {u.email} • {u.department ?? 'no dept'}{u.level ? ` L${u.level}` : ''}</p>
              <p className="text-[10px] text-outline">Joined {formatDate(u.created_at)} • last seen {u.last_sign_in_at ? timeAgo(u.last_sign_in_at) : 'never'}</p>
            </div>
            {u.id !== profile?.id && (
              <div className="flex flex-wrap gap-1">
                {isSuperAdmin && (
                  <select className="input !w-auto !py-1 text-xs" value={u.role} onChange={(e) => setRole(u, e.target.value as Role)} aria-label={`Role for ${u.full_name}`}>
                    <option value="student">student</option><option value="admin">admin</option><option value="super_admin">super admin</option>
                  </select>
                )}
                {(isSuperAdmin || u.role === 'student') && <button className={u.is_suspended ? 'btn-outline !py-1 text-xs' : 'btn-ghost !py-1 text-xs text-error'} onClick={() => suspend(u)}>{u.is_suspended ? 'Restore' : 'Suspend'}</button>}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-between">
        <button className="btn-ghost text-xs" disabled={page === 0} onClick={() => setPage(page - 1)}>← Previous</button>
        <button className="btn-ghost text-xs" disabled={(q.data?.length ?? 0) < 25} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
      {!isSuperAdmin && <p className="mt-3 text-[11px] text-outline">Only super admins can change roles or suspend admins.</p>}
      {dialog}
    </>
  )
}

// --------------------------------------------------------------- broadcast
function Broadcast() {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({ title: '', body: '', link: '', icon: 'campaign' })
  const [busy, setBusy] = useState(false)
  const [push, setPush] = useState(false)
  const [progress, setProgress] = useState<{ sent: number; failed: number; done: boolean } | null>(null)
  const recent = useQuery({
    queryKey: ['admin', 'broadcasts'],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('notifications').select('*').is('user_id', null).order('created_at', { ascending: false }).limit(20)) as { id: string; title: string; body: string; created_at: string }[],
  })
  async function send(e: FormEvent) {
    e.preventDefault()
    if (f.link && !f.link.startsWith('/')) return toast('Links must be in-app paths like /events', true)
    setBusy(true)
    // One row with user_id = null reaches every student (no per-user fan-out = tiny DB footprint).
    const { error } = await supabase.from('notifications').insert({ title: f.title, body: f.body, link: f.link || null, icon: f.icon, user_id: null })
    if (error) { setBusy(false); return toast(friendlyError(error), true) }
    if (push) {
      // The Worker sends one small page per call (free-plan limits); keep calling until done.
      try {
        let total = { sent: 0, failed: 0, done: false }
        setProgress(total)
        let broadcast: number | undefined
        let after: string | null = null
        for (let guard = 0; guard < 500; guard++) {
          const r = await api.pushBroadcast({ title: f.title, body: f.body, link: f.link || null, broadcast, after })
          broadcast = r.broadcast
          after = r.next
          total = { sent: total.sent + r.sent, failed: total.failed + r.failed, done: r.done }
          setProgress(total)
          if (r.done) break
        }
        toast(`In-app notice posted. Push sent to ${total.sent} device${total.sent === 1 ? '' : 's'}.`)
      } catch (err) {
        toast(`In-app notice posted, but push failed: ${friendlyError(err)}`, true)
      }
    } else toast('Broadcast sent to all students')
    setBusy(false)
    setF({ title: '', body: '', link: '', icon: 'campaign' })
    void qc.invalidateQueries({ queryKey: ['admin', 'broadcasts'] })
  }
  async function remove(id: string) {
    const { error } = await supabase.from('notifications').delete().eq('id', id)
    if (error) return toast(friendlyError(error), true)
    void qc.invalidateQueries({ queryKey: ['admin', 'broadcasts'] })
  }
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <form onSubmit={send} className="card space-y-3 p-5">
        <div><label className="label" htmlFor="bc-title">Title *</label><input id="bc-title" className="input" required minLength={2} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div><label className="label" htmlFor="bc-body">Message</label><textarea id="bc-body" className="input h-24" maxLength={500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="bc-link">Link (optional)</label><input id="bc-link" className="input" placeholder="/events" maxLength={200} value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></div>
          <div><label className="label" htmlFor="bc-icon">Icon</label><select id="bc-icon" className="input" value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })}>{['campaign', 'warning', 'event', 'school', 'celebration', 'info', 'how_to_vote'].map((i) => <option key={i}>{i}</option>)}</select></div>
        </div>
        <label htmlFor="bc-push" className="flex items-start gap-2 rounded-xl bg-surface-container-low p-3 text-sm">
          <input id="bc-push" type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={push} onChange={(e) => setPush(e.target.checked)} />
          <span><b>Also send as a push notification</b><br /><span className="text-xs text-on-surface-variant">Goes to students who turned on “SRC announcements”. Limited to 5 per hour, and recorded in the audit log.</span></span>
        </label>
        {push && (
          <div aria-label="Push preview" className="rounded-2xl bg-[#1f1f1f] p-3 text-white shadow-inner">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-white/50">Preview</p>
            <div className="flex gap-3 rounded-xl bg-white/10 p-3">
              <img src="/images/icon-192.png" alt="" className="h-9 w-9 rounded-lg" />
              <div className="min-w-0"><p className="truncate text-sm font-semibold">{f.title || 'Title'}</p><p className="line-clamp-2 text-xs text-white/75">{f.body || 'Your message'}</p><p className="mt-0.5 text-[10px] text-white/40">CCTU SRC • cctu.pages.dev{f.link || ''}</p></div>
            </div>
          </div>
        )}
        {progress && <p className="text-xs text-on-surface-variant" role="status">{progress.done ? 'Finished' : 'Sending…'} {progress.sent} delivered{progress.failed ? `, ${progress.failed} failed` : ''}</p>}
        <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : push ? 'Send to everyone + push' : 'Send to everyone'}</button>
        <p className="text-[11px] text-outline">Publishing a news article also notifies everyone automatically.</p>
      </form>
      <div>
        <h3 className="mb-2 text-sm font-bold text-primary">Recent broadcasts</h3>
        <div className="card divide-y divide-outline-variant/40">
          {recent.data?.map((n) => (
            <div key={n.id} className="flex items-start gap-2 p-3">
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{n.title}</p><p className="line-clamp-2 text-xs text-on-surface-variant">{n.body}</p><p className="text-[10px] text-outline">{timeAgo(n.created_at)}</p></div>
              <button className="text-outline hover:text-error" aria-label="Delete broadcast" onClick={() => remove(n.id)}><Icon name="delete" className="text-lg" /></button>
            </div>
          ))}
          {recent.data?.length === 0 && <p className="p-4 text-sm text-outline">None yet</p>}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------- audit
function Audit() {
  const q = useQuery({
    queryKey: ['admin', 'audit'],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(100)) as { id: number; actor_id: string | null; action: string; target_table: string | null; target_id: string | null; details: any; created_at: string }[],
  })
  if (q.isLoading) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />
  if (!q.data?.length) return <EmptyState icon="history" title="No admin activity yet" />
  return (
    <div className="overflow-hidden rounded-2xl border border-outline-variant/50 bg-white shadow-sm">
      <table className="hidden w-full text-left text-xs md:table">
        <thead><tr className="border-b border-outline-variant bg-surface-container-low/60 text-[10px] uppercase tracking-wider text-outline"><th className="p-3">When</th><th className="p-3">Action</th><th className="p-3">Table</th><th className="p-3">Details</th></tr></thead>
        <tbody>
          {q.data.map((a) => (
            <tr key={a.id} className="border-b border-outline-variant/30 align-top last:border-0">
              <td className="whitespace-nowrap p-3 text-on-surface-variant">{timeAgo(a.created_at)}</td>
              <td className="p-3 font-bold text-primary">{a.action}</td>
              <td className="p-3 font-mono text-[11px]">{a.target_table}</td>
              <td className="max-w-md truncate p-3 font-mono text-[10px] text-on-surface-variant" title={JSON.stringify(a.details)}>{a.details?.title ?? a.details?.name ?? JSON.stringify(a.details)?.slice(0, 120)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-outline-variant/40 md:hidden">
        {q.data.map((a) => (
          <li key={a.id} className="p-3 text-xs">
            <div className="flex items-baseline justify-between gap-2"><b className="text-primary">{a.action}</b><span className="shrink-0 text-outline">{timeAgo(a.created_at)}</span></div>
            {a.target_table && <p className="font-mono text-[11px] text-on-surface-variant">{a.target_table}</p>}
            <p className="mt-0.5 break-all font-mono text-[10px] text-outline">{a.details?.title ?? a.details?.name ?? JSON.stringify(a.details)?.slice(0, 120)}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
