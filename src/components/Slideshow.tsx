import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { img } from '../lib/media'
import { supabase, unwrap } from '../lib/supabase'
import type { Banner } from '../lib/types'
import { prefersReducedMotion } from '../lib/utils'
import { Icon } from './ui'

export const SLIDE_MS = 5000
const WIDTHS = [640, 1024, 1440]

/** Active, in-date banners (RLS hides the rest from students; admins see all, so filter here too). */
export function liveBanners(rows: Banner[], now = new Date()) {
  const t = now.toISOString()
  return rows
    .filter((b) => b.active && (!b.starts_at || b.starts_at <= t) && (!b.ends_at || b.ends_at > t))
    .sort((a, b) => a.sort_order - b.sort_order)
}

export function useBanners() {
  return useQuery({
    queryKey: ['banners'],
    staleTime: 10 * 60_000,
    queryFn: async () =>
      unwrap(await supabase.from('banners').select('id,title,subtitle,image_url,alt_text,link_url,cta_label,starts_at,ends_at,sort_order,active,created_at').order('sort_order').limit(20)) as Banner[],
  })
}

const isLocal = (url: string) => url.startsWith('/images/')

function SlideImage({ b, eager }: { b: Banner; eager: boolean }) {
  const [broken, setBroken] = useState(false)
  if (!b.image_url || broken) return null
  const local = isLocal(b.image_url)
  return (
    <img
      src={local ? b.image_url : img(b.image_url, 1024)}
      srcSet={local ? undefined : WIDTHS.map((w) => `${img(b.image_url, w)} ${w}w`).join(', ')}
      sizes="(min-width: 1280px) 1100px, 100vw"
      alt={b.alt_text ?? ''}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setBroken(true)}
      className={local ? 'h-28 w-28 shrink-0 object-contain drop-shadow-lg sm:h-36 sm:w-36' : 'absolute inset-0 h-full w-full object-cover'}
    />
  )
}

function SlideLink({ b, children, className }: { b: Banner; children: React.ReactNode; className: string }) {
  if (!b.link_url) return <div className={className}>{children}</div>
  if (b.link_url.startsWith('/')) return <Link to={b.link_url} className={className} tabIndex={-1}>{children}</Link>
  return <a href={`/out?to=${encodeURIComponent(b.link_url)}`} className={className} tabIndex={-1}>{children}</a>
}

function Slide({ b, eager, hidden }: { b: Banner; eager: boolean; hidden: boolean }) {
  const photo = !!b.image_url && !isLocal(b.image_url)
  return (
    <SlideLink b={b} className="relative flex h-full w-full shrink-0 items-center overflow-hidden bg-gradient-to-br from-primary-container via-primary to-[#001b3c]">
      <SlideImage b={b} eager={eager} />
      {photo && <div className="absolute inset-0 bg-gradient-to-t from-primary/90 via-primary/40 to-transparent sm:bg-gradient-to-r" />}
      <div className={clsx('relative z-10 flex w-full items-center gap-4 p-5 sm:gap-6 sm:p-8', photo ? 'self-end sm:self-center' : 'flex-row-reverse justify-between')} aria-hidden={hidden}>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold leading-tight text-white sm:text-2xl">{b.title}</h2>
          {b.subtitle && (
            <div className="mt-1.5 flex items-center gap-2">
              <span className="h-px w-6 bg-secondary-container/70" />
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-secondary-fixed-dim sm:text-xs">{b.subtitle}</p>
            </div>
          )}
          {b.link_url && b.cta_label && (
            <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-secondary-container px-3 py-1 text-xs font-bold text-primary">{b.cta_label}<Icon name="arrow_forward" className="text-xs" /></span>
          )}
        </div>
      </div>
    </SlideLink>
  )
}

/** Shown when no banner is active: never an empty box. */
export const FALLBACK_BANNER: Banner = {
  id: 'fallback', title: 'Your SRC, in your pocket', subtitle: 'Cape Coast Technical University · SRC', image_url: '/images/logo.png',
  alt_text: 'CCTU SRC logo', link_url: null, cta_label: null, starts_at: null, ends_at: null, sort_order: 0, active: true, created_at: '',
}

export function Slideshow({ slides: given, preview }: { slides?: Banner[]; preview?: boolean }) {
  const q = useBanners()
  const rows = given ?? liveBanners(q.data ?? [])
  const slides = rows.length ? rows : [FALLBACK_BANNER]
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [hiddenTab, setHiddenTab] = useState(() => typeof document !== 'undefined' && document.hidden)
  const [reduced] = useState(prefersReducedMotion)
  const drag = useRef<{ x: number; y: number; id: number } | null>(null)
  const [dx, setDx] = useState(0)
  const n = slides.length
  const i = Math.min(index, n - 1)

  const go = useCallback((to: number) => setIndex(((to % n) + n) % n), [n])

  useEffect(() => {
    const onVis = () => setHiddenTab(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const running = n > 1 && !paused && !userPaused && !hiddenTab && !reduced
  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => go(i + 1), SLIDE_MS)
    return () => clearTimeout(t)
  }, [running, i, go])

  if (q.isLoading && !given) return <div className="mb-6 aspect-[16/7] max-h-72 min-h-44 w-full animate-pulse rounded-2xl bg-surface-container sm:aspect-[16/5]" />

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1) }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1) }
  }
  const onDown = (e: PointerEvent) => {
    if (n < 2 || e.pointerType === 'mouse') return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    setPaused(true)
  }
  const onMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x
    if (Math.abs(x) > Math.abs(e.clientY - d.y)) setDx(x)
  }
  const onUp = () => {
    if (!drag.current) return
    if (dx < -40) go(i + 1)
    else if (dx > 40) go(i - 1)
    drag.current = null
    setDx(0)
    setPaused(false)
  }

  return (
    <section
      className="group relative mb-6 overflow-hidden rounded-2xl shadow-xl"
      aria-roledescription="carousel"
      aria-label={preview ? 'Banner preview' : 'Highlights'}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        className="relative aspect-[16/8] max-h-72 min-h-44 w-full touch-pan-y select-none sm:aspect-[16/5]"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div
          className={clsx('flex h-full', !reduced && !dx && 'slide-track')}
          style={{ transform: `translateX(calc(${-i * 100}% + ${dx}px))` }}
          aria-live={running ? 'off' : 'polite'}
        >
          {slides.map((b, k) => (
            <div key={b.id} className="h-full w-full shrink-0" role="group" aria-roledescription="slide" aria-label={`${k + 1} of ${n}: ${b.title}`} aria-hidden={k !== i}>
              <Slide b={b} eager={k === 0} hidden={k !== i} />
            </div>
          ))}
        </div>
      </div>
      {n > 1 && (
        <>
          <button aria-label="Previous slide" onClick={() => go(i - 1)} className="absolute left-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-primary opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100 md:grid">
            <Icon name="chevron_left" className="text-sm" />
          </button>
          <button aria-label="Next slide" onClick={() => go(i + 1)} className="absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-primary opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100 md:grid">
            <Icon name="chevron_right" className="text-sm" />
          </button>
          <div className="absolute bottom-2.5 right-3 z-20 flex items-center gap-1.5">
            {!reduced && (
              <button aria-label={userPaused ? 'Play slideshow' : 'Pause slideshow'} onClick={() => setUserPaused((p) => !p)} className="grid h-6 w-6 place-items-center rounded-full bg-black/25 text-white">
                <Icon name={userPaused ? 'play_arrow' : 'pause'} className="text-[10px]" />
              </button>
            )}
            {slides.map((b, k) => (
              <button key={b.id} aria-label={`Go to slide ${k + 1}`} aria-current={k === i} onClick={() => go(k)} className="grid h-6 place-items-center px-0.5">
                <span className={clsx('block h-1.5 rounded-full transition-all', k === i ? 'w-5 bg-secondary-container' : 'w-1.5 bg-white/60')} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
