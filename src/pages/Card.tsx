import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Badge, Icon, Modal, Spinner, useToast } from '../components/ui'
import { api } from '../lib/api'
import { avatarUrl } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { CardLink, CardLookup } from '../lib/types'
import { academicYear, formatDate, hostOf, isSafeHttps, schoolName } from '../lib/utils'

const LINK_LABEL: Record<string, string> = {
  website: 'Website', portfolio: 'Portfolio', instagram: 'Instagram', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp', facebook: 'Facebook', youtube: 'YouTube', github: 'GitHub', snapchat: 'Snapchat', telegram: 'Telegram', other: 'Link',
}
export const linkLabel = (l: CardLink) => l.label?.trim() || LINK_LABEL[l.kind] || 'Link'

/** Every external link on a card goes through /out first (interstitial). */
export const outHref = (url: string) => `/out?to=${encodeURIComponent(url)}`

function waLink(raw: string) {
  const d = raw.replace(/[^\d+]/g, '')
  const intl = d.startsWith('0') ? '233' + d.slice(1) : d.replace('+', '')
  return `https://wa.me/${intl}`
}

function Frame({ children }: { children: ReactNode }) {
  useEffect(() => { document.title = 'SRC card · CCTU SRC' }, [])
  return (
    <div className="min-h-dvh bg-gradient-to-b from-primary-container to-primary px-4 py-8 text-on-surface">
      <div className="mx-auto max-w-sm">
        <Link to="/" className="mb-5 flex items-center justify-center gap-2 text-white">
          <img src="/images/logo.png" alt="" className="h-8 w-8 rounded-lg bg-white/10 p-1" />
          <span className="text-sm font-extrabold tracking-tight">CCTU SRC</span>
        </Link>
        {children}
        <p className="mt-6 text-center text-[11px] text-white/60">Cape Coast Technical University · Students’ Representative Council</p>
      </div>
    </div>
  )
}

/** /c/:code — what an SRC card's QR code opens. */
export default function CardPage() {
  const { code = '' } = useParams()
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const q = useQuery({
    queryKey: ['card', code, !!session],
    enabled: !loading,
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('card_lookup', { p_code: code })) as CardLookup,
  })
  const d = q.data
  // "One direct link" mode: public viewers go straight to the interstitial.
  const direct = d?.viewer === 'public' && d.mode === 'link' && !d.links_disabled && isSafeHttps(d.target_url) ? d.target_url : null
  useEffect(() => { if (direct) navigate(outHref(direct), { replace: true }) }, [direct, navigate])

  if (loading || q.isLoading || direct) return <Frame><div className="grid place-items-center py-20"><Spinner className="h-8 w-8 text-white" /></div></Frame>
  if (q.error) return <Frame><Notice icon="error" title="Couldn’t open this card">{friendlyError(q.error)}</Notice></Frame>
  if (!d || d.status === 'not_found') {
    return <Frame><Notice icon="search_off" title="Card not found">This QR code doesn’t belong to an SRC card, or the student has replaced it with a new one.</Notice></Frame>
  }
  if (d.viewer === 'staff') return <Frame><StaffView d={d} code={code} /></Frame>
  if (d.status === 'pending') {
    return <Frame><Notice icon="hourglass_empty" title="Pending verification">This SRC card isn’t active yet. The student hasn’t been verified by the SRC.</Notice></Frame>
  }
  return <Frame><PublicView d={d} code={code} /></Frame>
}

function Notice({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <div className="rounded-3xl bg-white p-6 text-center shadow-xl">
      <Icon name={icon} className="text-4xl text-outline" />
      <h1 className="mt-2 text-lg font-extrabold text-primary">{title}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{children}</p>
      <Link to="/" className="btn-navy mt-4 inline-flex">Open CCTU SRC</Link>
    </div>
  )
}

function Person({ d }: { d: CardLookup }) {
  return (
    <div className="text-center">
      <img src={avatarUrl(d.full_name, d.avatar_url, 160)} alt="" className="mx-auto h-28 w-28 rounded-full border-4 border-secondary-container object-cover shadow" />
      <h1 className="mt-3 text-xl font-extrabold text-primary">{d.full_name}</h1>
      <p className="text-sm text-on-surface-variant">{[d.department, d.level ? `Level ${d.level}` : null].filter(Boolean).join(' · ') || schoolName(d.school)}</p>
    </div>
  )
}

function PublicView({ d, code }: { d: CardLookup; code: string }) {
  const [report, setReport] = useState(false)
  const links = (d.links ?? []).filter((l) => isSafeHttps(l.url))
  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl">
      <Person d={d} />
      <div className="mt-2 flex justify-center"><Badge tone="green"><Icon name="verified" className="mr-1 text-xs" />Verified CCTU student</Badge></div>
      {d.links_disabled && <p className="mt-4 rounded-xl bg-surface-container-low p-3 text-center text-xs text-on-surface-variant">This student’s links are switched off.</p>}
      {(links.length > 0 || d.phone || d.whatsapp) && (
        <div className="mt-5 space-y-2">
          {links.map((l) => (
            <a key={l.url} href={outHref(l.url)} className="press flex items-center gap-3 rounded-2xl border border-surface-container bg-surface-container-low px-4 py-3 hover:bg-surface-container">
              <Icon name={l.kind} className="text-xl text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-primary">{linkLabel(l)}</span>
                <span className="block truncate text-[11px] text-on-surface-variant">{hostOf(l.url)}</span>
              </span>
              <Icon name="open_in_new" className="text-sm text-outline" />
            </a>
          ))}
          {d.whatsapp && (
            <a href={outHref(waLink(d.whatsapp))} className="press flex items-center gap-3 rounded-2xl border border-surface-container bg-surface-container-low px-4 py-3">
              <Icon name="whatsapp" className="text-xl text-primary" /><span className="text-sm font-bold text-primary">WhatsApp</span>
            </a>
          )}
          {d.phone && (
            <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`} className="press flex items-center gap-3 rounded-2xl border border-surface-container bg-surface-container-low px-4 py-3">
              <Icon name="call" className="text-xl text-primary" /><span className="text-sm font-bold text-primary">{d.phone}</span>
            </a>
          )}
        </div>
      )}
      <button onClick={() => setReport(true)} className="mx-auto mt-5 flex items-center gap-1 text-xs text-outline hover:text-error"><Icon name="flag" className="text-xs" /> Report this card</button>
      <ReportCard open={report} onClose={() => setReport(false)} code={code} />
    </div>
  )
}

/** Signed-in admins / super admins always get this view when they scan a card. */
function StaffView({ d, code }: { d: CardLookup; code: string }) {
  const ok = d.card_active
  const vs = d.verification_status ?? 'unverified'
  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl">
      <p className="mb-3 text-center text-[10px] font-bold uppercase tracking-widest text-secondary">Verification view · staff only</p>
      <Person d={d} />
      <div className={`mt-4 rounded-2xl p-3 text-center text-sm font-extrabold ${ok ? 'bg-green-100 text-green-800' : 'bg-error-container text-[#93000a]'}`}>
        <Icon name={ok ? 'check_circle' : 'block'} className="mr-1 align-[-3px] text-base" />
        {ok ? 'Card active' : 'Card NOT active'}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Field k="Student ID" v={d.student_id ?? 'Not set'} mono />
        <Field k="Verification" v={vs === 'verified' ? `Verified${d.verified_at ? ` · ${formatDate(d.verified_at)}` : ''}` : vs === 'rejected' ? 'Rejected' : 'Not verified'} />
        <Field k="Academic year" v={academicYear()} />
        <Field k="Role" v={(d.role ?? 'student').replace('_', ' ')} />
        <Field k="School" v={schoolName(d.school) || '—'} wide />
        {d.suspended && <Field k="Account" v="Suspended" wide />}
        {d.links_disabled && <Field k="Links" v="Disabled by an admin" wide />}
        {d.member_since && <Field k="Member since" v={formatDate(d.member_since)} wide />}
      </dl>
      <Link to="/admin?tab=verification" className="btn-outline mt-5 w-full">Open verification queue</Link>
      <p className="mt-3 break-all text-center font-mono text-[10px] text-outline">{code}</p>
    </div>
  )
}

const Field = ({ k, v, mono, wide }: { k: string; v: string; mono?: boolean; wide?: boolean }) => (
  <div className={wide ? 'col-span-2' : ''}>
    <dt className="text-[11px] uppercase text-outline">{k}</dt>
    <dd className={`font-semibold capitalize text-primary ${mono ? 'font-mono normal-case tracking-wider' : ''}`}>{v}</dd>
  </div>
)

function ReportCard({ open, onClose, code }: { open: boolean; onClose: () => void; code: string }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose} title="Report this card">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await api.reportCard(code, reason.trim())
            toast('Thanks. The SRC will review this card.')
            setReason('')
            onClose()
          } catch (err) {
            toast(friendlyError(err), true)
          } finally {
            setBusy(false)
          }
        }}
      >
        <label htmlFor="card-report-reason" className="label">What’s wrong?</label>
        <textarea id="card-report-reason" className="input h-24" required minLength={5} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. A link goes to a scam site, or this isn’t the real person" />
        <button className="btn-navy mt-3 w-full" disabled={busy || reason.trim().length < 5}>{busy ? <Spinner className="h-4 w-4" /> : 'Send report'}</button>
      </form>
    </Modal>
  )
}

/** /out?to=https://… — "You're leaving CCTU SRC" before any external redirect. */
export function LeavePage() {
  const [params] = useSearchParams()
  const to = params.get('to') ?? ''
  const safe = isSafeHttps(to)
  useEffect(() => { document.title = 'Leaving CCTU SRC' }, [])
  return (
    <Frame>
      <div className="rounded-3xl bg-white p-6 text-center shadow-xl">
        <Icon name={safe ? 'open_in_new' : 'warning'} className="text-4xl text-secondary" />
        {safe ? (
          <>
            <h1 className="mt-2 text-lg font-extrabold text-primary">You’re leaving CCTU SRC for {hostOf(to)}</h1>
            <p className="mt-1 break-all text-xs text-on-surface-variant">{to}</p>
            <p className="mt-3 text-xs text-on-surface-variant">This link was added by a student. The SRC doesn’t check outside sites, so never enter your CCTU password there.</p>
            <a href={to} rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="btn-navy mt-4 w-full">Continue to {hostOf(to)}</a>
            <button onClick={() => history.length > 1 ? history.back() : location.assign('/')} className="btn-outline mt-2 w-full">Go back</button>
          </>
        ) : (
          <>
            <h1 className="mt-2 text-lg font-extrabold text-primary">This link can’t be opened</h1>
            <p className="mt-1 text-sm text-on-surface-variant">Only secure (https) web links are allowed.</p>
            <Link to="/" className="btn-navy mt-4 inline-flex">Open CCTU SRC</Link>
          </>
        )}
      </div>
    </Frame>
  )
}
