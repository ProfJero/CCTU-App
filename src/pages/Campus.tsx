/** Smaller campus pages: Clubs, SRC Documents, Campus Directory, Guidelines, 404. */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, PageHeader, SearchBox, Skeleton, useToast } from '../components/ui'
import { useTable } from '../lib/hooks'
import { img } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Club, Contact, DocumentItem } from '../lib/types'
import { formatDate, safeUrl } from '../lib/utils'

// ------------------------------------------------------------------ clubs
export function ClubsPage() {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [cat, setCat] = useState('all')
  const clubs = useTable<Club>('clubs', { order: 'name', staleMinutes: 15, filter: (q) => q.eq('active', true) })
  const mine = useQuery({
    queryKey: ['my-clubs'],
    enabled: !!profile,
    staleTime: 5 * 60_000,
    queryFn: async () => new Set((unwrap(await supabase.from('club_members').select('club_id').eq('user_id', profile!.id)) as { club_id: string }[]).map((r) => r.club_id)),
  })
  const cats = [...new Set((clubs.data ?? []).map((c) => c.category))]
  const list = (clubs.data ?? []).filter((c) => cat === 'all' || (cat === 'mine' ? mine.data?.has(c.id) : c.category === cat))
  async function toggle(c: Club) {
    const joined = mine.data?.has(c.id)
    const { error } = joined ? await supabase.from('club_members').delete().eq('club_id', c.id).eq('user_id', profile!.id) : await supabase.from('club_members').insert({ club_id: c.id })
    if (error) return toast(friendlyError(error), true)
    toast(joined ? `You left ${c.name}` : `Welcome to ${c.name}! 🎉`)
    void qc.invalidateQueries({ queryKey: ['my-clubs'] })
    void qc.invalidateQueries({ queryKey: ['clubs'] })
  }
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="groups" title="Clubs & Societies" subtitle="Find your people. Join a club to get updates and meet students who share your interests." />
      <div className="mb-4"><ChipRow value={cat} onChange={setCat} options={[{ value: 'all', label: 'All' }, { value: 'mine', label: 'My clubs' }, ...cats.map((c) => ({ value: c, label: c }))]} /></div>
      {clubs.isLoading && <div className="grid gap-4 md:grid-cols-2">{[1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>}
      {clubs.error && <ErrorState error={clubs.error} retry={() => clubs.refetch()} />}
      {clubs.data && list.length === 0 && <EmptyState icon="groups" title="No clubs here yet" />}
      <div className="grid gap-4 md:grid-cols-2">
        {list.map((c) => {
          const joined = mine.data?.has(c.id)
          return (
            <article key={c.id} className="card flex gap-4 p-4">
              {c.image_url ? <img src={img(c.image_url, 200)} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-2xl object-cover" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-primary-container text-3xl font-black text-secondary-container">{c.name[0]}</span>}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2"><h3 className="font-bold text-primary">{c.name}</h3><Badge tone="grey">{c.category}</Badge></div>
                <p className="mt-1 line-clamp-3 text-xs text-on-surface-variant">{c.description}</p>
                {c.meeting_info && <p className="mt-1 text-[11px] text-secondary"><Icon name="schedule" className="align-middle text-sm" /> {c.meeting_info}</p>}
                <div className="mt-2 flex items-center gap-3">
                  <button onClick={() => toggle(c)} className={joined ? 'btn-outline !py-1 text-xs' : 'btn-gold !py-1 text-xs'}>{joined ? 'Leave' : 'Join'}</button>
                  <span className="text-[11px] text-outline">{c.member_count} member{c.member_count === 1 ? '' : 's'}</span>
                  {c.contact && <span className="truncate text-[11px] text-outline">{c.contact}</span>}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

// -------------------------------------------------------------- documents
const DOC_CATS = [
  { value: 'all', label: 'All' }, { value: 'constitution', label: 'Constitution' }, { value: 'forms', label: 'Forms' },
  { value: 'policies', label: 'Policies' }, { value: 'minutes', label: 'Minutes' }, { value: 'reports', label: 'Reports' },
]
export function DocumentsPage() {
  const docs = useTable<DocumentItem>('documents', { order: 'doc_date', ascending: false, staleMinutes: 30, filter: (x) => x.eq('published', true) })
  const [cat, setCat] = useState('all')
  const [search, setSearch] = useState('')
  const list = useMemo(() => (docs.data ?? []).filter((d) => (cat === 'all' || d.category === cat) && `${d.title} ${d.description}`.toLowerCase().includes(search.trim().toLowerCase())), [docs.data, cat, search])
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="description" title="SRC Documents" subtitle="The SRC constitution, official forms, policies and meeting minutes — open to every student." />
      <div className="mb-3"><SearchBox value={search} onChange={setSearch} placeholder="Search documents…" /></div>
      <div className="mb-4"><ChipRow value={cat} onChange={setCat} options={DOC_CATS} /></div>
      {docs.isLoading && <Skeleton className="h-48" />}
      {docs.error && <ErrorState error={docs.error} retry={() => docs.refetch()} />}
      {docs.data && list.length === 0 && <EmptyState icon="folder_open" title="No documents found" />}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((d) => {
          const href = safeUrl(d.file_url)
          return (
            <article key={d.id} className="card flex gap-3 p-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary-container/10 text-primary"><Icon name={d.icon || 'description'} /></span>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-primary">{d.title}</h3>
                <p className="line-clamp-2 text-xs text-on-surface-variant">{d.description}</p>
                <p className="mt-1 text-[11px] text-outline">{d.file_type?.toUpperCase()}{d.file_size ? ` • ${d.file_size}` : ''}{d.doc_date ? ` • ${formatDate(d.doc_date)}` : ''}</p>
              </div>
              {href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${d.title}`} className="btn-navy !self-center !px-3 !py-2"><Icon name="download" className="text-base" /></a> : <span className="self-center text-[10px] italic text-outline">Soon</span>}
            </article>
          )
        })}
      </div>
    </div>
  )
}

// -------------------------------------------------------------- directory
export function DirectoryPage() {
  const contacts = useTable<Contact>('campus_contacts', { order: 'sort_order', staleMinutes: 60 })
  const [search, setSearch] = useState('')
  const groups = useMemo(() => {
    const s = search.trim().toLowerCase()
    const m = new Map<string, Contact[]>()
    for (const c of contacts.data ?? []) {
      if (s && !`${c.name} ${c.category} ${c.location}`.toLowerCase().includes(s)) continue
      m.set(c.category, [...(m.get(c.category) ?? []), c])
    }
    return [...m.entries()].sort(([a], [b]) => (a === 'Emergency' ? -1 : b === 'Emergency' ? 1 : a.localeCompare(b)))
  }, [contacts.data, search])
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader icon="contact_phone" title="Campus Directory" subtitle="Emergency numbers, offices and student services — one tap to call." />
      <div className="mb-4"><SearchBox value={search} onChange={setSearch} placeholder="Search offices and services…" /></div>
      {contacts.isLoading && <Skeleton className="h-48" />}
      {contacts.error && <ErrorState error={contacts.error} retry={() => contacts.refetch()} />}
      {contacts.data && groups.length === 0 && <EmptyState title="No contacts found" />}
      <div className="space-y-5">
        {groups.map(([cat, items]) => (
          <section key={cat}>
            <h2 className={`mb-2 text-xs font-bold uppercase tracking-wider ${cat === 'Emergency' ? 'text-error' : 'text-outline'}`}>{cat}</h2>
            <div className="card divide-y divide-outline-variant/40">
              {items.map((c) => (
                <div key={c.id} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-primary">{c.name}</p>
                    <p className="text-[11px] text-on-surface-variant">{[c.location, c.hours].filter(Boolean).join(' • ') || (c.phone ?? c.email ?? 'Contact details coming soon')}</p>
                  </div>
                  {c.email && <a href={`mailto:${c.email}`} aria-label={`Email ${c.name}`} className="grid h-10 w-10 place-items-center rounded-full bg-surface-container-low text-primary"><Icon name="mail" className="text-lg" /></a>}
                  {c.phone && <a href={`tel:${c.phone.replace(/\s/g, '')}`} aria-label={`Call ${c.name}`} className={`grid h-10 w-10 place-items-center rounded-full ${cat === 'Emergency' ? 'bg-error text-white' : 'bg-primary text-white'}`}><Icon name="call" className="text-lg" /></a>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------- guidelines
export function GuidelinesPage() {
  const rules = [
    ['handshake', 'Be respectful', 'No harassment, hate speech, bullying, threats or discrimination of any kind.'],
    ['verified', 'Be honest', 'Do not impersonate the SRC, staff or other students. Do not share fake news or scams.'],
    ['lock', 'Protect privacy', 'Never post someone else’s personal details, photos or documents without consent.'],
    ['sell', 'Trade safely', 'Marketplace deals are between students. Meet on campus and never pay before seeing an item.'],
    ['flag', 'Report problems', 'Use “Report” on any post, comment, listing or item that breaks these rules. Moderators review every report.'],
    ['gavel', 'Consequences', 'Content that breaks the rules is removed. Repeated or serious violations lead to suspension and may be referred to the university.'],
  ]
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-0">
      <PageHeader icon="policy" title="Community Guidelines & Privacy" subtitle="The CCTU SRC app is a safe, student-first space. By using it you agree to these rules." />
      <div className="grid gap-3 sm:grid-cols-2">
        {rules.map(([icon, title, body]) => (
          <div key={title} className="card p-4"><Icon name={icon} className="text-secondary" /><h3 className="mt-1 font-bold text-primary">{title}</h3><p className="text-sm text-on-surface-variant">{body}</p></div>
        ))}
      </div>
      <section id="privacy" className="card mt-5 scroll-mt-20 space-y-2 p-5 text-sm text-on-surface-variant">
        <h2 className="font-bold text-primary">Privacy notice: how we handle your data</h2>
        <p>We store only what the app needs: your name, student ID, email, programme details and what you choose to post. Passwords are handled by our authentication provider (Supabase) and are never visible to the SRC.</p>
        <p><b>Verification.</b> If you verify with a photo of your student ID, the photo is stored as a private file on our media provider (Cloudinary). Only SRC admins can view it, through a link the app creates for them, to check that you are a CCTU student.</p>
        <p><b>Your SRC card.</b> Your card’s QR code opens a public page with your photo, name, department and level, plus any links you add. It never shows your student ID, email or phone unless you switch phone or WhatsApp on. Signed-in SRC admins who scan it also see your student ID and verification status. You can make a new QR code at any time; the old one stops working.</p>
        <p><b>Anonymous SRC Voice.</b> Anonymous submissions are hidden from SRC admins in the app. They are still linked to your account in the database so that you can follow replies. Database administrators could technically see that link.</p>
        <p><b>Notifications.</b> If you turn on push notifications, we store your browser’s push address so we can reach you. Turn them off, or sign out on that device, to remove it.</p>
        <p>Your GPA calculator entries never leave your device. Images you upload are stored on Cloudinary.</p>
        <p><b>Deleting your account.</b> In Settings → Delete my account you can delete your account yourself. We delete your profile, posts, comments, likes, poll votes, listings, Lost &amp; Found reports, content reports, tasks, event RSVPs, club memberships, hostel requests, SRC card, notifications and push subscriptions, and the images you uploaded (including any ID photo). SRC Voice submissions are deleted too, together with their replies. Admin audit records stay, but no longer point to you, as do activity counts that hold no personal details. Copies in backups are removed within the provider’s backup window (up to 7 days).</p>
      </section>
      <p className="mt-4 text-center text-sm"><Link to="/" className="font-bold text-primary">← Back to the app</Link></p>
    </div>
  )
}

export function NotFoundPage() {
  const { session } = useAuth()
  useEffect(() => { document.title = 'Page not found · CCTU SRC' }, [])
  return (
    <div className="grid min-h-[60vh] place-items-center p-6 text-center">
      <div>
        <p className="text-7xl font-black text-primary/10">404</p>
        <h1 className="text-xl font-extrabold text-primary">Page not found</h1>
        <p className="mt-1 text-sm text-on-surface-variant">The page you’re looking for doesn’t exist or has moved.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link to="/home" className="btn-navy inline-flex">Go home</Link>
          ) : (
            <>
              <Link to="/login" className="btn-navy inline-flex">Sign in</Link>
              <Link to="/register" className="btn-outline inline-flex">Create an account</Link>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
