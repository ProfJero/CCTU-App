import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ImagePicker } from '../components/ImagePicker'
import { InstallSheetItem } from '../components/InstallPrompt'
import { Avatar, Badge, Icon, PageHeader, Spinner, useConfirm, useToast } from '../components/ui'
import { avatarUrl, uploadMediaDetailed } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import { CARD_LINK_KINDS, type CardLink, type CardLinkKind, type MyCard } from '../lib/types'
import { academicYear, formatDate, hostOf, isSafeHttps, LEVELS, normalizeHttps, schoolName, SCHOOLS } from '../lib/utils'
import { linkLabel } from './Card'

export const CARD_ORIGIN = 'https://cctu.pages.dev'
const MAX_LINKS = 5

export default function ProfilePage() {
  const { profile, refreshProfile, signOut, isAdmin, isSuperAdmin } = useAuth()
  const toast = useToast()
  const [edit, setEdit] = useState(false)
  const { hash } = useLocation()
  useEffect(() => {
    if (!hash) return
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 150)
    return () => clearTimeout(t)
  }, [hash])
  if (!profile) return null

  async function setAvatar(url: string | null) {
    const { error } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', profile!.id)
    if (error) return toast(friendlyError(error), true)
    await refreshProfile()
    toast('Profile photo updated')
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader icon="badge" title="My Profile & SRC ID" subtitle="Your digital SRC membership card and account settings." />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <IdCard />
          <p className="text-center text-[11px] text-outline">Show this card at SRC events and offices. It is not a replacement for your official university ID.</p>
          <VerificationSection />
          <QrLinkSettings />
        </div>
        <div className="space-y-4">
          <section className="card p-5">
            <div className="flex items-center gap-4">
              <Avatar name={profile.full_name} url={profile.avatar_url} size={64} />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-extrabold text-primary">{profile.full_name}</h2>
                <p className="truncate text-xs text-on-surface-variant">{profile.email}</p>
                <div className="mt-1 flex gap-1">{profile.role !== 'student' && <Badge tone="gold">{profile.role.replace('_', ' ')}</Badge>}{profile.is_suspended && <Badge tone="red">suspended</Badge>}</div>
              </div>
            </div>
            <div className="mt-4"><ImagePicker folder="avatars" value={null} onChange={(u) => u && setAvatar(u)} label="Change profile photo" compact /></div>
            {profile.avatar_url && <button className="mt-2 text-xs text-error" onClick={() => setAvatar(null)}>Remove photo</button>}
            {!edit ? (
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {[['Student ID', profile.student_id], ['Phone', profile.phone], ['School', schoolName(profile.school)], ['Department', profile.department], ['Level', profile.level], ['Bio', profile.bio]].map(([k, v]) => (
                  <div key={k} className={k === 'Bio' || k === 'School' ? 'col-span-2' : ''}><dt className="text-[11px] uppercase text-outline">{k}</dt><dd className="font-medium">{v || '—'}</dd></div>
                ))}
              </dl>
            ) : <EditForm onDone={() => setEdit(false)} />}
            {!edit && <button className="btn-outline mt-4 w-full" onClick={() => setEdit(true)}><Icon name="edit" className="text-base" /> Edit profile</button>}
          </section>
          <section className="card divide-y divide-outline-variant/40">
            <Link to="/settings" className="flex items-center gap-3 p-4 text-sm font-semibold text-primary"><Icon name="settings" /> Settings: notifications, password, account</Link>
            {isAdmin && <Link to="/admin" className="flex items-center gap-3 p-4 text-sm font-semibold text-primary"><Icon name="admin_panel_settings" /> Admin panel</Link>}
            {isSuperAdmin && <Link to="/dev" className="flex items-center gap-3 p-4 text-sm font-semibold text-primary"><Icon name="monitoring" /> Developer dashboard</Link>}
            <Link to="/guidelines" className="flex items-center gap-3 p-4 text-sm"><Icon name="policy" /> Community guidelines & privacy</Link>
            <div className="p-3"><InstallSheetItem className="btn-ghost w-full justify-start !px-1 text-sm font-semibold text-primary" /></div>
            <button onClick={() => signOut()} className="flex w-full items-center gap-3 p-4 text-sm font-semibold text-error"><Icon name="logout" /> Sign out</button>
          </section>
        </div>
      </div>
    </div>
  )
}

export function useMyCard() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['my-card', profile?.id],
    enabled: !!profile,
    staleTime: 10 * 60_000,
    queryFn: async () => unwrap(await supabase.rpc('get_my_card')) as MyCard,
  })
}

/** The SRC card. Its QR opens https://cctu.pages.dev/c/<random code>; nothing personal is in the QR itself. */
function IdCard() {
  const { profile } = useAuth()
  const card = useMyCard()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const url = card.data ? `${CARD_ORIGIN}/c/${card.data.code}` : null
  const active = !!card.data?.active && !profile?.is_suspended
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    void import('qrcode').then((m) => m.toDataURL(url, { margin: 0, width: 220, errorCorrectionLevel: 'M', color: { dark: '#001e40', light: '#ffffff' } })).then((u) => { if (live) setQr(u) })
    return () => { live = false }
  }, [url])
  if (!profile) return null

  async function rotate() {
    if (!(await confirm('Make a new QR code? Your old card QR (including printed or screenshotted copies) will stop working.'))) return
    try {
      unwrap(await supabase.rpc('rotate_card_code'))
      await qc.invalidateQueries({ queryKey: ['my-card'] })
      toast('New QR code ready. The old one no longer works.')
    } catch (e) {
      toast(friendlyError(e), true)
    }
  }

  return (
    <div>
      <div className={clsx('relative mx-auto aspect-[1.586] w-full max-w-md overflow-hidden rounded-2xl bg-gradient-to-br from-primary-container via-primary to-[#001024] p-5 text-white shadow-xl transition', !active && 'grayscale')}>
        <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-secondary-container/15" />
        <div className="absolute -bottom-20 -left-10 h-48 w-48 rounded-full bg-white/5" />
        <div className="relative flex items-center gap-2">
          <img src="/images/logo.png" alt="" className="h-8 w-8 rounded-lg bg-white/10 p-1" />
          <div className="leading-tight"><p className="text-[10px] uppercase tracking-widest text-white/60">Cape Coast Technical University</p><p className="text-sm font-extrabold">SRC Membership Card</p></div>
          <span className="ml-auto rounded-md bg-secondary-container px-2 py-0.5 text-[10px] font-black text-primary">{academicYear().replace(/\/(\d\d)(\d\d)$/, '/$2')}</span>
        </div>
        <div className="relative mt-4 flex gap-4">
          <img src={avatarUrl(profile.full_name, profile.avatar_url, 96)} alt="" className="h-24 w-20 rounded-xl border-2 border-secondary-container object-cover" />
          <div className="min-w-0 flex-1 text-xs">
            <p className="truncate text-base font-extrabold">{profile.full_name}</p>
            <p className="mt-1 text-white/60">Student ID</p><p className="font-mono font-bold tracking-wider">{profile.student_id ?? '—'}</p>
            <p className="mt-1 truncate text-white/80">{profile.department ?? '—'}{profile.level ? ` • L${profile.level}` : ''}</p>
          </div>
          {active && qr ? <img src={qr} alt="SRC card QR code" className="h-20 w-20 self-end rounded-lg bg-white p-1" /> : <span className="grid h-20 w-20 place-items-center self-end rounded-lg bg-white/10"><Icon name={active ? 'qr_code' : 'lock'} className="text-2xl text-white/50" /></span>}
        </div>
        {!active && (
          <div className="absolute inset-0 grid place-items-center bg-primary/40 backdrop-blur-[1px]">
            <span className="rounded-full bg-white px-4 py-1.5 text-xs font-extrabold text-primary shadow">{profile.is_suspended ? 'Account suspended' : 'Pending verification'}</span>
          </div>
        )}
      </div>
      {active && url && (
        <div className="mx-auto mt-2 flex max-w-md flex-wrap items-center justify-center gap-2 text-xs">
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-2 !py-1"><Icon name="open_in_new" className="text-sm" /> Preview what people see</a>
          <button onClick={rotate} className="btn-ghost !px-2 !py-1"><Icon name="rotate" className="text-sm" /> Lost your card? New QR</button>
        </div>
      )}
      {dialog}
    </div>
  )
}

/** Verification status, ID-photo upload and student-ID dispute notice. */
function VerificationSection() {
  const { profile, refreshProfile, isVerified } = useAuth()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  if (!profile) return null
  const staff = profile.role !== 'student'
  if (isVerified && !profile.pending_student_id) {
    return (
      <section id="verification" className="card flex scroll-mt-20 items-center gap-3 p-4">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-green-100 text-green-700"><Icon name="verified" /></span>
        <div className="text-sm">
          <p className="font-bold text-primary">{staff ? 'Staff account' : 'Verified student'}</p>
          <p className="text-xs text-on-surface-variant">{staff ? 'Admins don’t need verification.' : profile.verified_at ? `Verified on ${formatDate(profile.verified_at)}` : 'Your SRC card is active.'}</p>
        </div>
      </section>
    )
  }
  async function onFile(f: File | undefined) {
    if (!f) return
    setBusy(true)
    try {
      const up = await uploadMediaDetailed(f, 'verification')
      unwrap(await supabase.rpc('request_verification', { p_photo_public_id: up.public_id, p_photo_format: up.format }))
      await refreshProfile()
      toast('Sent. The SRC will review your ID photo.')
    } catch (e) {
      toast(friendlyError(e), true)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const rejected = profile.verification_status === 'rejected'
  const submitted = !!profile.verification_requested_at && !rejected
  return (
    <section id="verification" className="card scroll-mt-20 p-5">
      <h2 className="section-title"><Icon name="verified_user" /> Get verified</h2>
      {profile.pending_student_id && (
        <p className="mt-2 rounded-xl bg-error-container/60 p-3 text-xs text-[#93000a]">
          Student ID <b className="font-mono">{profile.pending_student_id}</b> is already registered to another account. The SRC will check and move it to the right account. Uploading a photo of your student ID helps them do this quickly.
        </p>
      )}
      {rejected && <p className="mt-2 rounded-xl bg-error-container/60 p-3 text-xs text-[#93000a]">Your last request was not approved{profile.verification_note ? `: ${profile.verification_note}` : '.'} You can send a clearer photo.</p>}
      {submitted ? (
        <p className="mt-2 text-sm text-on-surface-variant">
          <Icon name="hourglass_empty" className="mr-1 align-[-2px] text-sm text-secondary" />
          Submitted {formatDate(profile.verification_requested_at)}. The SRC usually reviews requests within a few days. You’ll get a notification.
        </p>
      ) : (
        <p className="mt-2 text-sm text-on-surface-variant">
          Verified students can post, comment, sell, book hostels and use their SRC card. If you signed up with your <b>@cctu.edu.gh</b> email, you’re verified as soon as you confirm it. Otherwise, upload a clear photo of the front of your CCTU student ID card.
        </p>
      )}
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Student ID photo" />
      <button className="btn-navy mt-3 w-full" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner className="h-4 w-4" /> : <><Icon name="upload" className="text-base" /> {submitted ? 'Replace ID photo' : 'Upload student ID photo'}</>}
      </button>
      <p className="mt-2 text-[11px] text-outline">Your ID photo is stored privately. Only SRC admins can view it, to verify you.</p>
    </section>
  )
}

/** Profile → My QR link: what scanning the card opens. */
function QrLinkSettings() {
  const card = useMyCard()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState<'page' | 'link'>('page')
  const [target, setTarget] = useState('')
  const [links, setLinks] = useState<CardLink[]>([])
  const [showPhone, setShowPhone] = useState(false)
  const [showWa, setShowWa] = useState(false)
  const [wa, setWa] = useState('')
  const [busy, setBusy] = useState(false)
  const loaded = useRef(false)
  useEffect(() => {
    const c = card.data
    if (!c || loaded.current) return
    loaded.current = true
    setMode(c.mode); setTarget(c.target_url ?? ''); setLinks(c.links ?? []); setShowPhone(c.show_phone); setShowWa(c.show_whatsapp); setWa(c.whatsapp ?? '')
  }, [card.data])
  if (!card.data) return card.isLoading ? null : null
  if (!card.data.active) return null

  const bad = links.some((l) => !isSafeHttps(l.url)) || (mode === 'link' && !isSafeHttps(target))
  async function save(e: FormEvent) {
    e.preventDefault()
    if (bad) return toast('Every link must be a secure https:// web address', true)
    setBusy(true)
    try {
      unwrap(await supabase.from('student_cards').update({
        mode, target_url: mode === 'link' ? target : null,
        links: links.map((l) => ({ kind: l.kind, url: l.url, ...(l.label?.trim() ? { label: l.label.trim().slice(0, 40) } : {}) })),
        show_phone: showPhone, show_whatsapp: showWa, whatsapp: wa.trim() || null,
      }).eq('user_id', card.data!.user_id))
      await qc.invalidateQueries({ queryKey: ['my-card'] })
      toast('QR link saved')
    } catch (err) {
      toast(friendlyError(err), true)
    } finally {
      setBusy(false)
    }
  }
  const update = (i: number, patch: Partial<CardLink>) => setLinks(links.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <form id="qr-link" onSubmit={save} className="card scroll-mt-20 space-y-4 p-5">
      <h2 className="section-title"><Icon name="qr_code" /> My QR link</h2>
      {card.data.links_disabled && <p className="rounded-xl bg-error-container/60 p-3 text-xs text-[#93000a]">An admin switched your card’s links off{card.data.disabled_reason ? `: ${card.data.disabled_reason}` : '.'} Your card still works; people just won’t see your links.</p>}
      <fieldset>
        <legend className="label">When someone scans my card, open…</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {([['page', 'My card page', 'Photo, name, department, level and up to 5 links'], ['link', 'One direct link', 'Straight to your website or a social profile']] as const).map(([v, t, d]) => (
            <label key={v} className={clsx('cursor-pointer rounded-xl border p-3 text-sm', mode === v ? 'border-primary bg-primary-fixed/30' : 'border-outline-variant')}>
              <input type="radio" name="qr-mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mr-2 accent-primary" />
              <b className="text-primary">{t}</b>
              <span className="mt-0.5 block text-[11px] text-on-surface-variant">{d}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {mode === 'link' && (
        <div>
          <label htmlFor="qr-target" className="label">Direct link</label>
          <input id="qr-target" className="input" inputMode="url" placeholder="https://yourbusiness.com" maxLength={300} value={target} onChange={(e) => setTarget(e.target.value)} onBlur={() => target && setTarget(normalizeHttps(target))} aria-invalid={!!target && !isSafeHttps(target)} />
          {target && !isSafeHttps(target) && <p className="mt-1 text-[11px] text-error">Use a full https:// address, like https://example.com</p>}
          <p className="mt-1 text-[11px] text-outline">People see a “You’re leaving CCTU SRC for {target && isSafeHttps(target) ? hostOf(target) : 'example.com'}” page first.</p>
        </div>
      )}
      <div>
        <p className="label">Links on my card page ({links.length}/{MAX_LINKS})</p>
        <div className="space-y-2">
          {links.map((l, i) => (
            <div key={i} className="rounded-xl bg-surface-container-low p-2">
              <div className="flex gap-2">
                <label className="sr-only" htmlFor={`ln-kind-${i}`}>Link type</label>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-primary"><Icon name={l.kind} className="text-lg" /></span>
                <select id={`ln-kind-${i}`} className="input !w-36 !py-2" value={l.kind} onChange={(e) => update(i, { kind: e.target.value as CardLinkKind })}>
                  {CARD_LINK_KINDS.map((k) => <option key={k} value={k}>{linkLabel({ kind: k, url: '' })}</option>)}
                </select>
                <button type="button" aria-label={`Remove ${linkLabel(l)} link`} onClick={() => setLinks(links.filter((_, j) => j !== i))} className="ml-auto grid h-10 w-10 place-items-center rounded-lg text-outline hover:text-error"><Icon name="delete" className="text-base" /></button>
              </div>
              <label className="sr-only" htmlFor={`ln-url-${i}`}>Link address</label>
              <input id={`ln-url-${i}`} className="input mt-2 !py-2" inputMode="url" placeholder="https://instagram.com/yourname" maxLength={300} value={l.url} onChange={(e) => update(i, { url: e.target.value })} onBlur={() => l.url && update(i, { url: normalizeHttps(l.url) })} aria-invalid={!!l.url && !isSafeHttps(l.url)} />
              {l.url && !isSafeHttps(l.url) && <p className="mt-1 text-[11px] text-error">Use a full https:// address</p>}
              {l.kind === 'other' && <><label className="sr-only" htmlFor={`ln-label-${i}`}>Button text</label><input id={`ln-label-${i}`} className="input mt-2 !py-2" placeholder="Button text (optional)" maxLength={40} value={l.label ?? ''} onChange={(e) => update(i, { label: e.target.value })} /></>}
            </div>
          ))}
          {links.length < MAX_LINKS && <button type="button" className="btn-outline w-full !py-2 text-xs" onClick={() => setLinks([...links, { kind: 'instagram', url: '' }])}><Icon name="add" className="text-sm" /> Add a link</button>}
        </div>
      </div>
      <fieldset className="space-y-2 text-sm">
        <legend className="label">Contact on my card page (off by default)</legend>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={showPhone} onChange={(e) => setShowPhone(e.target.checked)} /> Show my phone number{profile?.phone ? ` (${profile.phone})` : ' (add one in Edit profile)'}</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={showWa} onChange={(e) => setShowWa(e.target.checked)} /> Show a WhatsApp button</label>
        {showWa && (
          <div><label htmlFor="qr-wa" className="label">WhatsApp number (leave empty to use your phone)</label><input id="qr-wa" className="input" inputMode="tel" pattern="[0-9+ ]{9,16}" maxLength={16} value={wa} onChange={(e) => setWa(e.target.value)} placeholder="e.g. 024XXXXXXX" /></div>
        )}
      </fieldset>
      <p className="text-[11px] text-outline">Your student ID and email are never shown on the public page.</p>
      <button className="btn-navy w-full" disabled={busy || bad}>{busy ? <Spinner className="h-4 w-4" /> : 'Save QR link'}</button>
    </form>
  )
}

function EditForm({ onDone }: { onDone: () => void }) {
  const { profile, refreshProfile } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({ full_name: profile!.full_name, phone: profile!.phone ?? '', school: profile!.school ?? '', department: profile!.department ?? '', level: profile!.level ?? '', bio: profile!.bio ?? '' })
  const [busy, setBusy] = useState(false)
  const depts = SCHOOLS.find((s) => s.key === f.school)?.departments ?? []
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('profiles').update({ ...f, phone: f.phone || null, bio: f.bio || null, school: f.school || null, department: f.department || null, level: f.level || null }).eq('id', profile!.id)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    await refreshProfile()
    toast('Profile saved')
    onDone()
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <div><label className="label" htmlFor="p-name">Full name</label><input id="p-name" className="input" required minLength={3} maxLength={80} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
      <div><label className="label" htmlFor="p-phone">Phone</label><input id="p-phone" className="input" pattern="[0-9+ ]{9,16}" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
      <div><label className="label" htmlFor="p-school">School</label>
        <select id="p-school" className="input" value={f.school} onChange={(e) => setF({ ...f, school: e.target.value, department: '' })}><option value="">—</option>{SCHOOLS.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select></div>
      <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
        <div><label className="label" htmlFor="p-dept">Department</label><select id="p-dept" className="input" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}><option value="">—</option>{depts.map((d) => <option key={d}>{d}</option>)}</select></div>
        <div><label className="label" htmlFor="p-level">Level</label><select id="p-level" className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">—</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></div>
      </div>
      <div><label className="label" htmlFor="p-bio">Bio</label><textarea id="p-bio" className="input h-16" maxLength={280} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></div>
      <div className="flex gap-2"><button type="button" className="btn-outline flex-1" onClick={onDone}>Cancel</button><button className="btn-navy flex-1" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button></div>
    </form>
  )
}

export function PasswordForm() {
  const toast = useToast()
  const [pw, setPw] = useState({ a: '', b: '' })
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pw.a !== pw.b) return toast('Passwords do not match', true)
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw.a })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    setPw({ a: '', b: '' })
    toast('Password changed')
  }
  return (
    <form onSubmit={submit} className="card space-y-3 p-5">
      <h2 className="section-title"><Icon name="lock" /> Change password</h2>
      <div><label htmlFor="pw-new" className="label">New password</label><input id="pw-new" className="input" type="password" placeholder="At least 8 characters" autoComplete="new-password" required minLength={8} maxLength={128} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></div>
      <div><label htmlFor="pw-confirm" className="label">Confirm new password</label><input id="pw-confirm" className="input" type="password" autoComplete="new-password" required value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></div>
      <button className="btn-navy w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Update password'}</button>
    </form>
  )
}
