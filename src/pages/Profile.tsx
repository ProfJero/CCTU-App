import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ImagePicker } from '../components/ImagePicker'
import { Avatar, Badge, Icon, PageHeader, Spinner, useToast } from '../components/ui'
import { avatarUrl } from '../lib/media'
import { friendlyError, supabase } from '../lib/supabase'
import { LEVELS, schoolName, SCHOOLS } from '../lib/utils'

export default function ProfilePage() {
  const { profile, refreshProfile, signOut, isAdmin, isSuperAdmin } = useAuth()
  const toast = useToast()
  const [edit, setEdit] = useState(false)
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
          <PasswordForm />
          <section className="card divide-y divide-outline-variant/40">
            {isAdmin && <Link to="/admin" className="flex items-center gap-3 p-4 text-sm font-semibold text-primary"><Icon name="admin_panel_settings" /> Admin panel</Link>}
            {isSuperAdmin && <Link to="/dev" className="flex items-center gap-3 p-4 text-sm font-semibold text-primary"><Icon name="monitoring" /> Developer dashboard</Link>}
            <Link to="/guidelines" className="flex items-center gap-3 p-4 text-sm"><Icon name="policy" /> Community guidelines & privacy</Link>
            <button onClick={() => signOut()} className="flex w-full items-center gap-3 p-4 text-sm font-semibold text-error"><Icon name="logout" /> Sign out</button>
          </section>
        </div>
      </div>
    </div>
  )
}

function IdCard() {
  const { profile } = useAuth()
  const year = new Date().getMonth() >= 7 ? new Date().getFullYear() : new Date().getFullYear() - 1
  const payload = `CCTU-SRC|${profile?.student_id ?? ''}|${profile?.full_name ?? ''}|${year}/${year + 1}`
  // QR is generated in the browser so student details never leave the device.
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void import('qrcode').then((m) => m.toDataURL(payload, { margin: 0, width: 180, color: { dark: '#001e40', light: '#ffffff' } })).then((u) => { if (live) setQr(u) })
    return () => { live = false }
  }, [payload])
  if (!profile) return null
  return (
    <div className="relative mx-auto aspect-[1.586] w-full max-w-md overflow-hidden rounded-2xl bg-gradient-to-br from-primary-container via-primary to-[#001024] p-5 text-white shadow-xl">
      <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-secondary-container/15" />
      <div className="absolute -bottom-20 -left-10 h-48 w-48 rounded-full bg-white/5" />
      <div className="relative flex items-center gap-2">
        <img src="/images/logo.png" alt="" className="h-8 w-8 rounded-lg bg-white/10 p-1" />
        <div className="leading-tight"><p className="text-[10px] uppercase tracking-widest text-white/60">Cape Coast Technical University</p><p className="text-sm font-extrabold">SRC Membership Card</p></div>
        <span className="ml-auto rounded-md bg-secondary-container px-2 py-0.5 text-[10px] font-black text-primary">{year}/{String(year + 1).slice(2)}</span>
      </div>
      <div className="relative mt-4 flex gap-4">
        <img src={avatarUrl(profile.full_name, profile.avatar_url, 96)} alt="" className="h-24 w-20 rounded-xl border-2 border-secondary-container object-cover" />
        <div className="min-w-0 flex-1 text-xs">
          <p className="truncate text-base font-extrabold">{profile.full_name}</p>
          <p className="mt-1 text-white/60">Student ID</p><p className="font-mono font-bold tracking-wider">{profile.student_id ?? '—'}</p>
          <p className="mt-1 truncate text-white/80">{profile.department ?? '—'}{profile.level ? ` • L${profile.level}` : ''}</p>
        </div>
        {qr ? <img src={qr} alt="Membership QR code" className="h-20 w-20 self-end rounded-lg bg-white p-1" /> : <span className="h-20 w-20 self-end rounded-lg bg-white/10" />}
      </div>
    </div>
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

function PasswordForm() {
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
      <input className="input" type="password" aria-label="New password" placeholder="New password (min 8 characters)" autoComplete="new-password" required minLength={8} maxLength={128} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
      <input className="input" type="password" aria-label="Confirm new password" placeholder="Confirm new password" autoComplete="new-password" required value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
      <button className="btn-navy w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Update password'}</button>
    </form>
  )
}
