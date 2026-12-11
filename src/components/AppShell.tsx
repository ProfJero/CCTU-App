import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useSettings } from '../lib/hooks'
import { supabase, unwrap } from '../lib/supabase'
import type { Notification } from '../lib/types'
import { timeAgo } from '../lib/utils'
import { Avatar, Icon, Spinner } from './ui'

const PRIMARY = [
  { to: '/home', label: 'Home', icon: 'dashboard' },
  { to: '/community', label: 'Community', icon: 'forum' },
  { to: '/toolkit', label: 'Toolkit', icon: 'terminal' },
  { to: '/hostels', label: 'Hostels', icon: 'home_work' },
]
const SECONDARY = [
  { to: '/events', label: 'Events', icon: 'event' },
  { to: '/clubs', label: 'Clubs & Societies', icon: 'groups' },
  { to: '/documents', label: 'SRC Docs', icon: 'description' },
  { to: '/voice', label: 'SRC Voice', icon: 'support_agent' },
  { to: '/directory', label: 'Campus Directory', icon: 'contact_phone' },
  { to: '/profile', label: 'My Profile & ID', icon: 'badge' },
]

export function Logo({ small }: { small?: boolean }) {
  return (
    <Link to="/home" className="flex items-center gap-2.5" aria-label="CCTU SRC home">
      <span className={clsx('grid place-items-center overflow-hidden rounded-xl bg-primary-container shadow', small ? 'h-9 w-9' : 'h-10 w-10')}>
        <img src="/images/logo.png" alt="" className="h-full w-full object-contain p-1.5" />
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

function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { isAdmin, isSuperAdmin, signOut } = useAuth()
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/50 lg:hidden" onClick={onClose}>
      <div className="w-full rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-rise" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-outline-variant" />
        <div className="grid grid-cols-3 gap-2">
          {[...SECONDARY, ...(isAdmin ? [{ to: '/admin', label: 'Admin', icon: 'admin_panel_settings' }] : []), ...(isSuperAdmin ? [{ to: '/dev', label: 'Developer', icon: 'monitoring' }] : [])].map((i) => (
            <Link key={i.to} to={i.to} onClick={onClose} className="flex flex-col items-center gap-1 rounded-2xl bg-surface-container-low p-3 text-center">
              <Icon name={i.icon} fill className="text-primary" />
              <span className="text-[11px] font-semibold leading-tight text-primary">{i.label}</span>
            </Link>
          ))}
        </div>
        <button onClick={() => { onClose(); void signOut() }} className="btn-outline mt-3 w-full">
          <Icon name="logout" className="text-base" /> Sign out
        </button>
      </div>
    </div>
  )
}

export function AppShell() {
  const { profile, isAdmin, isSuperAdmin, signOut } = useAuth()
  const settings = useSettings()
  const [more, setMore] = useState(false)

  const maintenance = settings.data?.maintenance
  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-surface-container bg-white px-4 py-5 lg:flex">
        <Logo />
        <nav className="mt-8 flex-1 space-y-1 overflow-y-auto" aria-label="Main">
          {[...PRIMARY, ...SECONDARY].map((i) => (
            <NavLink key={i.to} to={i.to} className={({ isActive }) => clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition', isActive ? 'bg-primary-container text-white' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-primary')}>
              {({ isActive }) => (<><Icon name={i.icon} fill={isActive} className="text-xl" />{i.label}</>)}
            </NavLink>
          ))}
          {(isAdmin || isSuperAdmin) && <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-outline">Management</div>}
          {isAdmin && (
            <NavLink to="/admin" className={({ isActive }) => clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold', isActive ? 'bg-secondary-container text-primary' : 'text-on-surface-variant hover:bg-surface-container-low')}>
              <Icon name="admin_panel_settings" className="text-xl" /> Admin panel
            </NavLink>
          )}
          {isSuperAdmin && (
            <NavLink to="/dev" className={({ isActive }) => clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold', isActive ? 'bg-secondary-container text-primary' : 'text-on-surface-variant hover:bg-surface-container-low')}>
              <Icon name="monitoring" className="text-xl" /> Developer
            </NavLink>
          )}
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

      {/* Top app bar */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-surface-container bg-white/95 px-4 backdrop-blur md:h-16 md:px-6">
        <div className="lg:hidden"><Logo small /></div>
        <div className="hidden text-sm font-semibold text-on-surface-variant lg:block">Cape Coast Technical University · Students’ Representative Council</div>
        <div className="flex items-center gap-1">
          <NotificationBell />
          <Link to="/profile" aria-label="My profile" className="ml-1 lg:hidden">
            <Avatar name={profile?.full_name} url={profile?.avatar_url} size={32} />
          </Link>
        </div>
      </header>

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

      <main className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:px-6 md:pt-6 lg:pb-12">
        <Outlet />
      </main>

      {/* Bottom navigation (mobile & tablet) */}
      <nav aria-label="Main" className="no-print fixed bottom-0 left-0 z-50 flex h-16 w-full items-stretch justify-around border-t border-outline-variant bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_rgba(0,0,0,0.03)] backdrop-blur-md lg:hidden">
        {PRIMARY.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => clsx('flex flex-1 flex-col items-center justify-center transition-colors', isActive ? 'text-primary' : 'text-on-surface-variant')}>
            {({ isActive }) => (
              <>
                <Icon name={i.icon} fill={isActive} />
                <span className="text-[10px] font-bold uppercase tracking-tight">{i.label}</span>
                <span className={clsx('mt-0.5 h-1 w-1 rounded-full', isActive ? 'bg-secondary-fixed-dim' : 'bg-transparent')} />
              </>
            )}
          </NavLink>
        ))}
        <button onClick={() => setMore(true)} className="flex flex-1 flex-col items-center justify-center text-on-surface-variant" aria-label="More">
          <Icon name="apps" />
          <span className="text-[10px] font-bold uppercase tracking-tight">More</span>
          <span className="mt-0.5 h-1 w-1" />
        </button>
      </nav>
      <MoreSheet open={more} onClose={() => setMore(false)} />
    </div>
  )
}
