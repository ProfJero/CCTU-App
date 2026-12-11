import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Avatar, Badge, EmptyState, ErrorState, Icon, Skeleton } from '../components/ui'
import { useSettings } from '../lib/hooks'
import { img } from '../lib/media'
import { supabase, unwrap } from '../lib/supabase'
import { track } from '../lib/track'
import type { EventItem, News, Task } from '../lib/types'
import { dueLabel, firstName, formatDate, greeting, isoDay, safeUrl } from '../lib/utils'

export function useNews(limit = 8) {
  return useQuery({
    queryKey: ['news', limit],
    staleTime: 5 * 60_000,
    queryFn: async () =>
      unwrap(
        await supabase.from('news').select('id,title,body,category,image_url,pinned,published,created_at').eq('published', true)
          .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(limit),
      ) as News[],
  })
}

function NewsCarousel() {
  const news = useNews()
  const track_ = useRef<HTMLDivElement>(null)
  const [idx, setIdx] = useState(0)
  const items = news.data ?? []

  useEffect(() => {
    if (items.length < 2) return
    const t = setInterval(() => scrollTo((i) => (i + 1) % items.length), 6000)
    return () => clearInterval(t)
  })
  function scrollTo(next: (i: number) => number) {
    const el = track_.current
    if (!el) return
    const i = next(idx)
    const card = el.children[i] as HTMLElement | undefined
    if (card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: 'smooth' })
    setIdx(i)
  }

  return (
    <section className="mb-7" aria-label="Campus news">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="section-title">Campus News</h2>
        <div className="flex items-center gap-1">
          <button aria-label="Previous news" className="grid h-8 w-8 place-items-center rounded-full text-outline hover:bg-surface-container-low hover:text-primary" onClick={() => scrollTo((i) => (i - 1 + items.length) % items.length)}>
            <Icon name="chevron_left" />
          </button>
          <button aria-label="Next news" className="grid h-8 w-8 place-items-center rounded-full text-outline hover:bg-surface-container-low hover:text-primary" onClick={() => scrollTo((i) => (i + 1) % items.length)}>
            <Icon name="chevron_right" />
          </button>
        </div>
      </div>
      {news.isLoading && <div className="flex gap-3"><Skeleton className="aspect-[16/9] w-[85%] md:w-[380px]" /><Skeleton className="hidden aspect-[16/9] w-[380px] md:block" /></div>}
      {news.error && <ErrorState error={news.error} retry={() => news.refetch()} />}
      {news.data && items.length === 0 && <EmptyState icon="campaign" title="No news yet">Announcements from the SRC will appear here.</EmptyState>}
      <div
        ref={track_}
        onScroll={(e) => {
          const el = e.currentTarget
          const w = (el.children[0] as HTMLElement | undefined)?.offsetWidth ?? 1
          setIdx(Math.round(el.scrollLeft / w))
        }}
        className="no-scrollbar -mx-2 flex snap-x snap-mandatory overflow-x-auto"
      >
        {items.map((n) => (
          <Link key={n.id} to={`/news/${n.id}`} className="group w-[85%] shrink-0 snap-start px-2 md:w-[380px]">
            <div className="relative aspect-[16/9] overflow-hidden rounded-2xl bg-primary-container shadow-md transition hover:shadow-lg">
              {n.image_url ? (
                <img src={img(n.image_url, 760)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
              ) : (
                <Icon name="campaign" className="absolute right-4 top-4 text-7xl text-white/10" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-primary/90 via-primary/30 to-transparent" />
              <div className="absolute left-3 top-3 flex gap-1">
                <span className="rounded-full bg-secondary-container px-2.5 py-1 text-[10px] font-black uppercase text-primary">{n.category}</span>
                {n.pinned && <span className="rounded-full bg-white/90 px-2 py-1 text-[10px] font-black uppercase text-primary"><Icon name="push_pin" className="align-middle text-[12px]" /></span>}
              </div>
              <p className="absolute bottom-3 left-3 right-3 text-body-lg font-bold leading-tight text-white">{n.title}</p>
            </div>
          </Link>
        ))}
      </div>
      {items.length > 1 && (
        <div className="mt-4 flex justify-center gap-2">
          {items.map((n, i) => (
            <button key={n.id} aria-label={`Go to news ${i + 1}`} onClick={() => scrollTo(() => i)} className={clsx('h-2 rounded-full transition-all', i === idx ? 'w-5 bg-primary-container' : 'w-2 bg-outline/40')} />
          ))}
        </div>
      )}
    </section>
  )
}

function QuickActions() {
  const settings = useSettings()
  const portal = safeUrl(settings.data?.student_portal_url) ?? 'https://sip.cctu.edu.gh/'
  const actions = [
    { to: '/community?tab=social', icon: 'forum', title: 'Social Hub', sub: 'Community Feed' },
    { to: '/toolkit', icon: 'terminal', title: 'Toolkit', sub: 'GPA & Schedule' },
    { to: '/hostels', icon: 'home_work', title: 'Hostels', sub: 'Booking & Info' },
    { to: '/documents', icon: 'description', title: 'SRC Docs', sub: 'Policies & Forms' },
    { to: '/events', icon: 'event', title: 'Events', sub: 'RSVP & Calendar' },
    { to: '/voice', icon: 'support_agent', title: 'SRC Voice', sub: 'Raise a concern' },
    { to: '/toolkit/gpa', icon: 'calculate', title: 'GPA Calc', sub: 'Plan your CGPA' },
    { to: '/community?tab=lostfound', icon: 'search', title: 'Lost & Found', sub: 'Report items' },
  ]
  return (
    <section className="mb-7">
      <h2 className="section-title mb-3">Quick Actions</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:gap-4">
        <a href={portal} target="_blank" rel="noopener noreferrer" className="group relative col-span-full block overflow-hidden rounded-2xl bg-primary-container p-4 transition hover:bg-primary">
          <div className="relative z-10 flex items-center gap-4">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-secondary-container">
              <Icon name="school" fill className="text-[28px] text-primary" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white md:text-lg">Student Portal</h3>
              <p className="text-xs text-on-primary-container">Grades, courses, fees</p>
            </div>
          </div>
          <Icon name="arrow_outward" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-5xl text-white/20 transition group-hover:scale-110" />
        </a>
        {actions.map((a) => (
          <Link key={a.to} to={a.to} className="block rounded-2xl border border-outline-variant/70 bg-surface-container-low p-3 text-center transition hover:border-primary/30 hover:bg-surface-container">
            <div className="mx-auto mb-1 grid h-10 w-10 place-items-center rounded-xl bg-white">
              <Icon name={a.icon} fill className="text-primary" />
            </div>
            <span className="text-sm font-bold text-primary">{a.title}</span>
            <p className="text-[10px] text-on-surface-variant">{a.sub}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}

function StayOnTrack() {
  const navigate = useNavigate()
  const tasks = useQuery({
    queryKey: ['tasks'],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('tasks').select('*').order('completed').order('deadline', { nullsFirst: false }).limit(100)) as Task[],
  })
  const events = useQuery({
    queryKey: ['events', 'upcoming'],
    staleTime: 10 * 60_000,
    queryFn: async () => unwrap(await supabase.from('events').select('*').gte('starts_on', isoDay()).order('starts_on').limit(3)) as EventItem[],
  })
  const openTasks = (tasks.data ?? []).filter((t) => !t.completed).slice(0, 3)
  const rows = [
    ...openTasks.map((t) => ({ key: 't' + t.id, bar: t.priority === 'high' ? 'bg-error' : 'bg-secondary-container', title: t.title, icon: 'event', meta: `${dueLabel(t.deadline)}${t.course ? ' • ' + t.course : ''}`, to: '/toolkit' })),
    ...(events.data ?? []).map((e) => ({ key: 'e' + e.id, bar: 'bg-primary-container', title: e.title, icon: 'schedule', meta: `${formatDate(e.starts_on, { weekday: 'short', day: 'numeric', month: 'short' })}${e.location ? ' • ' + e.location : ''}`, to: '/events' })),
  ]
  return (
    <section className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="section-title">Stay on Track</h2>
        <Link to="/toolkit" className="text-xs font-bold uppercase tracking-wider text-primary hover:text-secondary">View All</Link>
      </div>
      <div className="overflow-hidden rounded-2xl border border-outline-variant/70 bg-white shadow-sm">
        {(tasks.isLoading || events.isLoading) && <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
        {!tasks.isLoading && !events.isLoading && rows.length === 0 && (
          <div className="p-6 text-center text-sm text-on-surface-variant">Nothing due. <button className="font-bold text-primary" onClick={() => navigate('/toolkit')}>Add a task</button></div>
        )}
        <div className="divide-y divide-outline-variant/30">
          {rows.map((r) => (
            <Link key={r.key} to={r.to} className="group flex items-center gap-4 p-4 transition hover:bg-surface-container-low">
              <div className={clsx('h-10 w-1.5 rounded-full', r.bar)} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-primary md:text-base">{r.title}</p>
                <div className="flex items-center gap-1 text-xs text-on-surface-variant"><Icon name={r.icon} className="text-[14px]" /><span className="truncate">{r.meta}</span></div>
              </div>
              <Icon name="chevron_right" className="text-outline transition group-hover:translate-x-1" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function HomePage() {
  const { profile } = useAuth()
  const settings = useSettings()
  const banner = settings.data?.banner
  const navigate = useNavigate()
  useEffect(() => { track('page_home') }, [])
  return (
    <>
      {banner?.enabled && (
        <section className="relative mb-6 flex flex-col items-start gap-4 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-primary-container via-primary to-[#001b3c] p-5 shadow-xl sm:flex-row sm:items-center">
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 p-2 backdrop-blur-sm">
            <img src="/images/logo.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="flex-1">
            <h2 className="mb-1 text-lg font-bold leading-tight text-white md:text-xl">{banner.title}</h2>
            <div className="flex items-center gap-2">
              <span className="h-px w-6 bg-secondary-container/60" />
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-secondary-fixed-dim md:text-xs">{banner.subtitle}</p>
            </div>
          </div>
          <Icon name="celebration" className="pointer-events-none absolute -bottom-5 -right-5 hidden text-[100px] text-white/10 sm:block" />
        </section>
      )}

      <section className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-0.5 text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="text-headline-lg font-extrabold leading-tight text-primary">{greeting()}, {firstName(profile?.full_name)}</h1>
        </div>
        <Link to="/profile" className="relative shrink-0" aria-label="My profile">
          <div className="rounded-2xl bg-gradient-to-tr from-secondary-container to-primary-container p-0.5">
            <Avatar name={profile?.full_name} url={profile?.avatar_url} size={52} className="!rounded-[14px] border-2 border-white" />
          </div>
          <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-green-500" />
        </Link>
      </section>

      {profile && (!profile.department || !profile.level) && (
        <Link to="/onboarding" className="mb-6 flex items-center gap-3 rounded-2xl border border-secondary-container/50 bg-secondary-fixed/40 p-3 text-sm">
          <Icon name="tips_and_updates" className="text-secondary" />
          <span className="flex-1 text-primary">Add your department and level to see <b>your timetable</b> on the Toolkit.</span>
          <Icon name="chevron_right" className="text-secondary" />
        </Link>
      )}

      <NewsCarousel />
      <QuickActions />
      <StayOnTrack />

      <button aria-label="Create a post" onClick={() => navigate('/community?tab=social&compose=1')} className="fixed bottom-20 right-5 z-40 grid h-12 w-12 place-items-center rounded-2xl bg-secondary-container text-primary shadow-lg transition hover:shadow-xl active:scale-95 lg:bottom-8 lg:h-14 lg:w-14">
        <Icon name="add" className="text-2xl font-bold lg:text-3xl" />
      </button>
    </>
  )
}

export function NewsDetailPage() {
  const { id } = useParams()
  const q = useQuery({
    queryKey: ['news-item', id],
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await supabase.from('news').select('*').eq('id', id!).maybeSingle()) as News | null,
  })
  const more = useNews(5)
  if (q.isLoading) return <Skeleton className="h-72" />
  if (q.error) return <ErrorState error={q.error} />
  if (!q.data) return <EmptyState title="This announcement no longer exists" />
  const n = q.data
  return (
    <article className="mx-auto max-w-3xl">
      <Link to="/home" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-primary"><Icon name="arrow_back" className="text-base" /> Back</Link>
      {n.image_url && <img src={img(n.image_url, 1200)} alt="" className="mb-4 aspect-[16/9] w-full rounded-2xl object-cover shadow" />}
      <div className="mb-2 flex items-center gap-2"><Badge tone="gold">{n.category}</Badge><span className="text-xs text-outline">{formatDate(n.created_at)}</span></div>
      <h1 className="text-headline-xl font-extrabold text-primary">{n.title}</h1>
      <div className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-on-surface">{n.body}</div>
      <div className="mt-8">
        <h2 className="section-title mb-2">More news</h2>
        <div className="space-y-2">
          {more.data?.filter((m) => m.id !== n.id).map((m) => (
            <Link key={m.id} to={`/news/${m.id}`} className="card flex items-center gap-3 p-3 hover:bg-surface-container-low">
              <Icon name="article" className="text-primary" />
              <span className="flex-1 text-sm font-semibold text-primary">{m.title}</span>
              <span className="text-[11px] text-outline">{formatDate(m.created_at, { day: 'numeric', month: 'short' })}</span>
            </Link>
          ))}
        </div>
      </div>
    </article>
  )
}
