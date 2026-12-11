import clsx from 'clsx'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { EmptyState, ErrorState, Icon, Modal, Skeleton, Spinner } from '../../components/ui'
import { communityRedirect, EXECUTIVES, LOST_FOUND, MARKET, SOCIAL } from '../../components/nav'
import { useFeature, useTable } from '../../lib/hooks'
import { img } from '../../lib/media'
import { track } from '../../lib/track'
import type { Executive } from '../../lib/types'
import { safeUrl } from '../../lib/utils'

export const SocialHub = lazy(() => import('./SocialHub'))
export const LostFound = lazy(() => import('./LostFound'))
export const Marketplace = lazy(() => import('./Marketplace'))

/** /community?tab=… (old links) -> /community/<tab>, keeping ?tag= and ?compose=. */
export function CommunityRedirect() {
  const { search } = useLocation()
  return <Navigate to={communityRedirect(search)} replace />
}

/** Layout for /community/*: a tab bar where every tab is a real route. */
export default function CommunityLayout() {
  const { pathname } = useLocation()
  useEffect(() => { track('page_community') }, [])
  // Only the Social Hub and Executives are tabs; Lost & Found and the
  // Marketplace open from More / the sidebar and get their own title instead.
  const tabs = [SOCIAL, EXECUTIVES]
  const solo = [LOST_FOUND, MARKET].find((t) => pathname.startsWith(t.to))
  return (
    <div className="mx-auto max-w-5xl">
      {solo ? (
        <div className="mb-5 flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-secondary-container"><Icon name={solo.icon} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-primary md:text-2xl">{solo.label}</h1>
            <p className="text-sm text-on-surface-variant">{solo.desc}</p>
          </div>
        </div>
      ) : <nav aria-label="Community" className="no-scrollbar mx-auto mb-5 flex max-w-2xl gap-1 overflow-x-auto rounded-xl bg-surface-container-low p-1">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) => clsx('flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold tracking-wide transition', isActive ? 'bg-white text-primary shadow' : 'text-on-surface-variant hover:text-primary')}
          >
            <Icon name={t.icon} className="text-sm" />
            {t.label}
          </NavLink>
        ))}
      </nav>}
      <Suspense fallback={<div className="grid place-items-center py-10"><Spinner /></div>}>
        <Outlet />
      </Suspense>
    </div>
  )
}

export function MarketplaceRoute() {
  const on = useFeature('marketplace')
  return on ? <Marketplace /> : <EmptyState icon="storefront" title="The Marketplace is switched off for now" />
}

export function Executives() {
  const q = useTable<Executive>('executives', { order: 'sort_order', filter: (x) => x.eq('active', true), staleMinutes: 30 })
  const [open, setOpen] = useState<Executive | null>(null)
  if (q.isLoading) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-80" />)}</div>
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />
  if (!q.data?.length) return <EmptyState icon="diversity_3" title="Executive profiles coming soon">The SRC will publish its executives here once their profiles are ready.</EmptyState>
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.data.map((l) => (
          <article key={l.id} className="group cursor-pointer overflow-hidden rounded-2xl border border-surface-container bg-white shadow-sm transition hover:shadow-md" onClick={() => setOpen(l)}>
            <div className="h-56 overflow-hidden bg-gradient-to-br from-primary-container to-primary lg:h-64">
              {l.image_url ? (
                <img src={img(l.image_url, 600)} alt={l.name} loading="lazy" className="h-full w-full object-cover object-[center_20%] transition duration-300 group-hover:scale-105" />
              ) : (
                <div className="grid h-full place-items-center" aria-hidden="true"><span className="text-6xl font-black tracking-wide text-white/40">{initials(l.name)}</span></div>
              )}
            </div>
            <div className="p-4">
              <h3 className="text-base font-bold text-primary">{l.name}</h3>
              <div className="mt-0.5 inline-block rounded-full bg-secondary-fixed px-2.5 py-0.5 text-[11px] font-bold text-secondary">{l.position}</div>
              <p className="mt-2 line-clamp-2 text-xs italic text-on-surface-variant">“{l.caption}”</p>
              <div className="mt-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
                {l.phone && <a href={`tel:${l.phone.replace(/\s/g, '')}`} className="btn-outline !px-3 !py-1.5 text-xs"><Icon name="call" className="text-sm" /> Call</a>}
                {l.email && <a href={`mailto:${l.email}`} className="btn-outline !px-3 !py-1.5 text-xs"><Icon name="mail" className="text-sm" /> Email</a>}
              </div>
            </div>
          </article>
        ))}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.position}>
        {open && (
          <div className="text-center">
            {open.image_url && <img src={img(open.image_url, 700)} alt={open.name} className="-mx-5 -mt-5 mb-4 h-64 w-[calc(100%+2.5rem)] max-w-none object-cover object-[center_20%]" />}
            <h3 className="text-2xl font-bold text-primary">{open.name}</h3>
            <div className="mt-3 rounded-xl bg-surface-container-low p-3 text-sm italic text-on-surface-variant">“{open.caption}”</div>
            <div className="mt-4 space-y-2 text-left text-sm">
              {open.department && <Row icon="business" text={`${open.department}${open.level ? ` (${open.level})` : ''}`} />}
              {open.office && <Row icon="location_on" text={open.office} />}
              {open.phone && <Row icon="call" text={open.phone} />}
              {open.email && <Row icon="mail" text={open.email} />}
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {safeUrl(open.whatsapp) && <a className="btn-outline !py-1.5 text-xs" href={safeUrl(open.whatsapp)} target="_blank" rel="noopener noreferrer"><Icon name="chat" className="text-sm" /> WhatsApp</a>}
              {safeUrl(open.instagram) && <a className="btn-outline !py-1.5 text-xs" href={safeUrl(open.instagram)} target="_blank" rel="noopener noreferrer">Instagram</a>}
              {safeUrl(open.twitter) && <a className="btn-outline !py-1.5 text-xs" href={safeUrl(open.twitter)} target="_blank" rel="noopener noreferrer">X / Twitter</a>}
              {safeUrl(open.linkedin) && <a className="btn-outline !py-1.5 text-xs" href={safeUrl(open.linkedin)} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
            </div>
            <div className="mt-5 flex gap-3">
              {open.phone && <a href={`tel:${open.phone.replace(/\s/g, '')}`} className="btn-navy flex-1">Call now</a>}
              {open.email && <a href={`mailto:${open.email}`} className="btn-outline flex-1">Email</a>}
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

const Row = ({ icon, text }: { icon: string; text: string }) => (
  <div className="flex items-center gap-3 rounded-xl bg-surface-container-low p-2.5">
    <Icon name={icon} className="text-primary" />
    <span>{text}</span>
  </div>
)
