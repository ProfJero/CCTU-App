import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useSettings } from '../lib/hooks'
import { supabase, unwrap } from '../lib/supabase'
import type { Notification } from '../lib/types'
import { haptic, timeAgo } from '../lib/utils'
import { FestiveGarland, FestiveLayer, FestiveLogoAccent, FestiveProvider, useFestive } from './Festive'
import { InstallPrompt, InstallSheetItem } from './InstallPrompt'
import { GROUPS, isActivePath, MARKET, PRIMARY, SOCIAL, STAFF, type NavItem } from './nav'
import { Avatar, Icon, Spinner } from './ui'

export function Logo({ small }: { small?: boolean }) {
  return (
    <Link to="/home" className="flex items-center gap-2.5" aria-label="CCTU SRC home">
      <span className="relative">
        <span className={clsx('grid place-items-center overflow-hidden rounded-xl bg-primary-container shadow', small ? 'h-9 w-9' : 'h-10 w-10')}>
          <img src="/images/logo.png" alt="" className="h-full w-full object-contain p-1.5" />
        </span>
        <FestiveLogoAccent small={small} />
      </span>
      <span className="text-base font-extrabold tracking-tight text-primary md:text-lg">CCTU SRC</span>
    </Link>
  )
}

function NotificationBell() {
  const { profile, refreshProfile } = useAuth()
  const [open, setOpen] = useState(false)
  const qc = useQueryClient()
  const navigate = useNavigate()

  const count = useQuery({
    queryKey: ['notif-count'],
    enabled: !!profile,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000, // only while the tab is visible
    queryFn: async () => unwrap(await supabase.rpc('unread_notification_count')) as number,
  })
  const list = useQuery({
    queryKey: ['notifications'],
    enabled: open,
    staleTime: 60_000,
    queryFn: async () =>
      unwrap(await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(25)) as Notification[],
  })
  const markSeen = useMutation({
    mutationFn: async () => {
      if (!profile) return
      unwrap(await supabase.from('profiles').update({ notifications_seen_at: new Date().toISOString() }).eq('id', profile.id))
    },
    onSuccess: () => {
      qc.setQueryData(['notif-count'], 0)
      void refreshProfile()
    },
  })

  const seenAt = profile?.notifications_seen_at
  const unread = count.data ?? 0
  return (
    <div className="relative">
      <button
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
        onClick={() => setOpen((o) => !o)}
        className="relative grid h-10 w-10 place-items-center rounded-full text-primary hover:bg-surface-container-low"
      >
        <Icon name="notifications" fill={unread > 0} />
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-error px-1 text-[9px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-3 top-16 z-50 max-h-[70dvh] overflow-hidden rounded-2xl border border-surface-container bg-white shadow-2xl animate-rise sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96">
            <div className="flex items-center justify-between border-b border-surface-container px-4 py-3">
              <h3 className="font-bold text-primary">Notifications</h3>
              <button className="text-xs font-semibold text-primary disabled:opacity-40" disabled={!unread} onClick={() => markSeen.mutate()}>
                Mark all as read
              </button>
            </div>
            <div className="max-h-[calc(70dvh-52px)] overflow-y-auto">
              {list.isLoading && <div className="grid place-items-center py-8"><Spinner /></div>}
              {list.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-on-surface-variant">You’re all caught up 🎉</p>}
              {list.data?.map((n) => {
                const isNew = seenAt && n.created_at > seenAt
                return (
                  <button
                    key={n.id}
                    onClick={() => {
                      setOpen(false)
                      if (n.link?.startsWith('/')) navigate(n.link)
                    }}
                    className={clsx('flex w-full gap-3 border-b border-surface-container-low px-4 py-3 text-left hover:bg-surface-container-low', isNew && 'bg-primary-fixed/30')}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-container text-primary">
                      <Icon name={n.icon || 'notifications'} className="text-lg" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-primary">{n.title}</span>
                      {n.body && <span className="line-clamp-2 block text-xs text-on-surface-variant">{n.body}</span>}
                      <span className="mt-0.5 block text-[10px] text-outline">{timeAgo(n.created_at)}</span>
                    </span>
                    {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-secondary-container" />}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Warm the Social Hub chunk and its first page while the finger is still on the link. */
let socialWarm = false
export function prefetchSocial(qc: ReturnType<typeof useQueryClient>) {
  if (socialWarm) return
  socialWarm = true
  void import('../pages/community/SocialHub').then((m) => m.prefetchFeed(qc)).catch(() => { socialWarm = false })
}

function useStaffItems(): NavItem[] {
  const { isAdmin, isSuperAdmin } = useAuth()
  return [...(isAdmin ? [STAFF.admin] : []), ...(isSuperAdmin ? [STAFF.dev] : [])]
}

/** Phones: a bottom sheet. Tablets: a panel above the bar. Grouped, with a line on each item. */
function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signOut } = useAuth()
  const staff = useStaffItems()
  const qc = useQueryClient()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    panel.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  const groups = [...GROUPS, ...(staff.length ? [{ id: 'staff', title: 'Management', items: staff }] : [])]
  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/40 sm:items-end sm:justify-end sm:bg-black/20 lg:hidden" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="More"
        onClick={(e) => e.stopPropagation()}
        className="sheet-up max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none sm:mb-24 sm:mr-4 sm:w-[26rem] sm:rounded-3xl sm:shadow-2xl"
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-outline-variant sm:hidden" />
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-primary">More</h2>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-outline hover:bg-surface-container-low"><Icon name="close" className="text-lg" /></button>
        </div>
        {groups.map((g) => (
          <section key={g.id} className="mt-3">
            <h3 className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-widest text-outline">{g.title}</h3>
            <div className="grid grid-cols-1 gap-1.5 min-[380px]:grid-cols-2">
              {g.items.map((i) => (
                <Link
                  key={i.to}
                  to={i.to}
                  onClick={() => { haptic(); onClose() }}
                  onPointerEnter={i.to === SOCIAL.to ? () => prefetchSocial(qc) : undefined}
                  className="press flex items-center gap-3 rounded-2xl bg-surface-container-low p-2.5 hover:bg-surface-container"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-primary shadow-sm"><Icon name={i.icon} className="text-lg" /></span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold leading-tight text-primary">{i.label}</span>
                    <span className="block truncate text-[11px] leading-tight text-on-surface-variant">{i.desc}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
        <div className="mt-4 grid gap-2 min-[380px]:grid-cols-2">
          <InstallSheetItem onDone={onClose} />
          <button onClick={() => { onClose(); void signOut() }} className="btn-outline w-full">
            <Icon name="logout" className="text-base" /> Sign out
          </button>
        </div>
      </div>
    </div>
  )
}

/** Floating pill bar for phones and tablets. The navy pill slides to the active item. */
function PhoneNav({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const { pathname } = useLocation()
  const qc = useQueryClient()
  const primaryIndex = PRIMARY.findIndex((i) => isActivePath(pathname, i.to) || (i.to === SOCIAL.to && pathname.startsWith('/community')))
  const index = moreOpen ? PRIMARY.length : primaryIndex >= 0 ? primaryIndex : PRIMARY.length
  const slots = PRIMARY.length + 1
  return (
    <nav
      aria-label="Main"
      className="no-print fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-[1.75rem] border border-white/60 bg-white/85 p-1.5 shadow-[0_8px_30px_rgba(0,30,64,0.18)] backdrop-blur-lg lg:hidden"
    >
      <div className="relative grid h-14" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}>
        <span
          aria-hidden="true"
          className="nav-pill absolute inset-y-0 left-0 rounded-[1.4rem] bg-primary-container shadow-md"
          style={{ width: `${100 / slots}%`, transform: `translateX(${index * 100}%)` }}
        />
        {PRIMARY.map((i, n) => {
          const active = n === index
          return (
            <Link
              key={i.to}
              to={i.to}
              onClick={() => haptic()}
              onTouchStart={i.to === SOCIAL.to ? () => prefetchSocial(qc) : undefined}
              aria-current={active ? 'page' : undefined}
              className={clsx('press relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-[1.4rem] transition-colors duration-200', active ? 'text-white' : 'text-on-surface-variant')}
            >
              <Icon key={active ? 'on' : 'off'} name={i.icon} fill={active} className={clsx('text-[1.35rem]', active && 'icon-pop text-secondary-container')} />
              <span className="text-[10px] font-bold tracking-tight">{i.label}</span>
            </Link>
          )
        })}
        <button
          onClick={() => { haptic(); onMore() }}
          aria-label="More"
          aria-expanded={moreOpen}
          className={clsx('press relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-[1.4rem] transition-colors duration-200', index === PRIMARY.length ? 'text-white' : 'text-on-surface-variant')}
        >
          <Icon key={index === PRIMARY.length ? 'on' : 'off'} name="apps" className={clsx('text-[1.35rem]', index === PRIMARY.length && 'icon-pop text-secondary-container')} />
          <span className="text-[10px] font-bold tracking-tight">More</span>
        </button>
      </div>
    </nav>
  )
}

const COLLAPSE_KEY = 'cctu.sidebarCollapsed'
function readCollapsed(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '{}') } catch { return {} }
}

/** Keeps an absolutely positioned indicator under the active link inside `container`. */
function useSlidingIndicator(container: RefObject<HTMLElement | null>, deps: unknown[]) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = container.current?.querySelector<HTMLElement>('[aria-current="page"]')
    setBox(el ? { top: el.offsetTop, height: el.offsetHeight } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return box
}

function Sidebar() {
  const { profile, signOut } = useAuth()
  const { pathname } = useLocation()
  const staff = useStaffItems()
  const qc = useQueryClient()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const navRef = useRef<HTMLElement>(null)
  const festive = useFestive()
  const festiveGarland = !!festive?.theme && festive.theme.garland !== 'none'
  const box = useSlidingIndicator(navRef, [pathname, collapsed, staff.length])
  const toggle = (id: string) => setCollapsed((c) => {
    const next = { ...c, [id]: !c[id] }
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next)) } catch { /* private mode */ }
    return next
  })
  const main: NavItem[] = [PRIMARY[0], SOCIAL, MARKET, PRIMARY[2], PRIMARY[3]]
  const seen = new Set(main.map((i) => i.to))
  const groups = [
    ...GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !seen.has(i.to)) })),
    ...(staff.length ? [{ id: 'staff', title: 'Management', items: staff }] : []),
  ]
  const link = (i: NavItem) => {
    const active = isActivePath(pathname, i.to)
    return (
      <Link
        key={i.to}
        to={i.to}
        aria-current={active ? 'page' : undefined}
        onPointerEnter={i.to === SOCIAL.to ? () => prefetchSocial(qc) : undefined}
        className={clsx('relative z-10 flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-colors duration-200', active ? 'text-white' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-primary')}
      >
        <Icon name={i.icon} fill={active} className={clsx('text-lg', active && 'text-secondary-container')} />
        {i.label}
      </Link>
    )
  }
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-surface-container bg-white px-4 py-5 lg:flex">
      <FestiveGarland count={5} className="absolute inset-x-0 top-[62px]" />
      <Logo />
      <nav ref={navRef} className={clsx('relative flex-1 space-y-0.5 overflow-y-auto pr-1', festiveGarland ? 'mt-9' : 'mt-6')} aria-label="Main">
        {box && <span aria-hidden="true" className="side-indicator absolute left-0 right-1 top-0 rounded-xl bg-primary-container shadow-sm" style={{ transform: `translateY(${box.top}px)`, height: box.height }} />}
        {main.map(link)}
        {groups.map((g) => (
          <div key={g.id} className="pt-3">
            <button
              onClick={() => toggle(g.id)}
              aria-expanded={!collapsed[g.id]}
              className="flex w-full items-center justify-between rounded-lg px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-outline hover:text-primary"
            >
              {g.title}
              <Icon name={collapsed[g.id] ? 'expand_more' : 'expand_less'} className="text-xs" />
            </button>
            {!collapsed[g.id] && <div className="mt-0.5 space-y-0.5">{g.items.map(link)}</div>}
          </div>
        ))}
      </nav>
      <div className="mt-4 flex items-center gap-3 rounded-2xl bg-surface-container-low p-3">
        <Avatar name={profile?.full_name} url={profile?.avatar_url} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-primary">{profile?.full_name}</p>
          <p className="truncate text-[11px] text-on-surface-variant">{profile?.student_id ?? profile?.email}</p>
        </div>
        <button aria-label="Sign out" title="Sign out" onClick={() => void signOut()} className="grid h-8 w-8 place-items-center rounded-full text-outline hover:bg-white hover:text-error">
          <Icon name="logout" className="text-lg" />
        </button>
      </div>
    </aside>
  )
}

/** Unverified students can browse; this explains what verification unlocks and where to do it. */
function VerificationBanner() {
  const { profile, isVerified } = useAuth()
  const { pathname } = useLocation()
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem('cctu.verifyBannerHidden') === '1' } catch { return false }
  })
  if (!profile || isVerified || hidden || pathname === '/profile') return null
  const rejected = profile.verification_status === 'rejected'
  const pending = !!profile.verification_requested_at && !rejected
  return (
    <div className="border-b border-secondary-container/40 bg-secondary-fixed/50 px-4 py-2.5 text-xs text-on-secondary-container">
      <div className="mx-auto flex max-w-6xl items-start gap-2">
        <Icon name={rejected ? 'error' : 'verified_user'} className="mt-0.5 text-base" />
        <p className="flex-1">
          {rejected
            ? <>Your verification was not approved{profile.verification_note ? `: ${profile.verification_note}` : '.'} </>
            : pending
              ? <>Your verification is with the SRC. You can browse while you wait. </>
              : <>Verify your student account to post, comment, sell, book hostels and use your SRC card. Sign up with your @cctu.edu.gh email for instant verification, or upload your student ID. </>}
          <Link to="/profile#verification" className="font-bold underline">{pending ? 'View status' : 'Get verified'}</Link>
        </p>
        <button
          aria-label="Hide for now"
          onClick={() => { setHidden(true); try { sessionStorage.setItem('cctu.verifyBannerHidden', '1') } catch { /* ignore */ } }}
          className="grid h-6 w-6 place-items-center rounded-full hover:bg-white/50"
        >
          <Icon name="close" className="text-sm" />
        </button>
      </div>
    </div>
  )
}

export function AppShell() {
  const { profile } = useAuth()
  const settings = useSettings()
  const [more, setMore] = useState(false)
  const { pathname, hash } = useLocation()
  useEffect(() => setMore(false), [pathname])
  // #section links (e.g. /toolkit#tasks, /profile#verification): scroll once the lazy page has rendered
  useEffect(() => {
    if (!hash) return
    let tries = 0
    const t = setInterval(() => {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)))
      if (el || ++tries > 20) {
        clearInterval(t)
        el?.scrollIntoView({ block: 'start' })
      }
    }, 100)
    return () => clearInterval(t)
  }, [pathname, hash])

  const maintenance = settings.data?.maintenance
  return (
    <FestiveProvider>
    <div className="min-h-dvh lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow">Skip to content</a>
      <Sidebar />

      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-surface-container bg-white/90 px-4 backdrop-blur md:h-16 md:px-6">
        <div className="lg:hidden"><Logo small /></div>
        <div className="hidden text-sm font-semibold text-on-surface-variant lg:block">Cape Coast Technical University · Students’ Representative Council</div>
        <FestiveGarland className="absolute inset-x-0 top-full" />
        <div className="flex items-center gap-1">
          <NotificationBell />
          <Link to="/profile" aria-label="My profile" className="ml-1 lg:hidden">
            <Avatar name={profile?.full_name} url={profile?.avatar_url} size={32} />
          </Link>
        </div>
      </header>

      <FestiveLayer />
      {maintenance?.enabled && (
        <div className="bg-secondary-fixed px-4 py-2 text-center text-xs font-semibold text-secondary">
          <Icon name="construction" className="mr-1 align-middle text-base" />{maintenance.message}
        </div>
      )}
      {profile?.is_suspended && (
        <div className="bg-error-container px-4 py-2 text-center text-xs font-semibold text-[#93000a]">
          Your account is suspended. You can browse, but posting is disabled. Contact the SRC Secretariat.
        </div>
      )}
      {!profile?.is_suspended && <VerificationBanner />}

      {/* Bottom padding keeps the floating bar and the + button clear of the last card. */}
      <main id="main" className="mx-auto max-w-6xl px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-5 md:px-6 md:pt-6 lg:pb-12">
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      </main>

      <PhoneNav onMore={() => setMore((m) => !m)} moreOpen={more} />
      <MoreSheet open={more} onClose={() => setMore(false)} />
      <InstallPrompt />
    </div>
    </FestiveProvider>
  )
}
