import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { activeTheme, FESTIVE_THEMES, festiveConfig, type FestiveConfig, type FestiveTheme, type LogoAccent } from '../lib/festive'
import { useSettings } from '../lib/hooks'
import { isoDay, prefersReducedMotion } from '../lib/utils'
import { Icon } from './ui'

const HIDDEN_KEY = 'cctu.festiveHidden'
const SHOWER_KEY = 'cctu.festiveShower'
export const PREVIEW_EVENT = 'cctu:festive-preview'
/** How often an open app re-checks the date, so a theme turns on (and off) by itself at midnight. */
const RECHECK_MS = 5 * 60_000

/** Preview a theme on this device only (Developer dashboard). Pass null to stop. */
export const previewFestive = (id: string | null) => window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: id }))

const read = (s: Storage, k: string) => { try { return s.getItem(k) } catch { return null } }
const write = (s: Storage, k: string, v: string) => { try { s.setItem(k, v) } catch { /* private mode */ } }

interface FestiveState { theme: FestiveTheme | null; preview: boolean; cfg: FestiveConfig; stopPreview: () => void; nonce: number }
const Ctx = createContext<FestiveState | null>(null)
export const useFestive = () => useContext(Ctx)

/** Works out which theme is showing (calendar, "show now" or a local preview) for everything inside the app shell. */
export function FestiveProvider({ children }: { children: ReactNode }) {
  const settings = useSettings()
  const [preview, setPreview] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const id = window.setInterval(tick, RECHECK_MS)
    const onVisible = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  useEffect(() => {
    const on = (e: Event) => { setPreview((e as CustomEvent<string | null>).detail); setNonce((n) => n + 1) }
    window.addEventListener(PREVIEW_EVENT, on)
    return () => window.removeEventListener(PREVIEW_EVENT, on)
  }, [])
  const raw = settings.data?.festive
  const day = isoDay(new Date(now)) // recompute once per day, not every tick
  const value = useMemo<FestiveState>(() => {
    const cfg = festiveConfig(raw)
    const live = activeTheme(new Date(), raw)
    const theme = preview ? FESTIVE_THEMES.find((t) => t.id === preview) ?? null : live
    return { theme, preview: !!preview, cfg, stopPreview: () => setPreview(null), nonce }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, preview, nonce, day])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// ---------------------------------------------------------------- greeting banner + shower
export function FestiveLayer() {
  const f = useFestive()
  const theme = f?.theme ?? null
  const hideKey = theme ? `${theme.id}:${isoDay()}` : ''
  const [hidden, setHidden] = useState(() => read(localStorage, HIDDEN_KEY))
  useEffect(() => { if (f?.preview) setHidden(null) }, [f?.preview, f?.nonce])

  // One shower per theme per session (always on preview), never with reduced motion.
  const shower = useMemo(() => {
    if (!theme || !f || theme.particles === 'none' || (!f.preview && !f.cfg.particles) || prefersReducedMotion()) return false
    if (f.preview) return true
    if (read(sessionStorage, SHOWER_KEY) === theme.id) return false
    write(sessionStorage, SHOWER_KEY, theme.id)
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme?.id, f?.preview, f?.nonce, f?.cfg.particles])

  if (!theme || !f) return null
  const bannerHidden = !f.preview && hidden === hideKey
  return (
    <>
      {!bannerHidden && (
        <div className="festive-banner no-print relative overflow-hidden" style={{ background: theme.ribbon, color: theme.ink }} role="note" aria-label={`${theme.name} greeting`}>
          <div aria-hidden="true" className="festive-sheen pointer-events-none absolute inset-0" />
          <BannerArt theme={theme} />
          <div className="relative mx-auto flex max-w-6xl items-center gap-3 px-4 pb-3.5 pt-6 md:px-6 md:pt-7">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/15 shadow-inner ring-1 ring-white/30 backdrop-blur-sm"><Icon name={theme.icon} /></span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold leading-tight tracking-tight md:text-base">
                {theme.title}
                {f.preview && <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Preview</span>}
              </p>
              <p className="mt-0.5 text-xs leading-snug opacity-90 md:text-[13px]">{theme.message}</p>
            </div>
            <button
              type="button"
              aria-label={f.preview ? 'Close preview' : 'Hide greeting for today'}
              onClick={() => { if (f.preview) f.stopPreview(); else { write(localStorage, HIDDEN_KEY, hideKey); setHidden(hideKey) } }}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/15 ring-1 ring-white/20 transition hover:bg-white/30"
            >
              <Icon name="close" className="text-xs" />
            </button>
          </div>
          <div aria-hidden="true" className="h-1.5 w-full" style={{ background: theme.stripe }} />
        </div>
      )}
      {shower && <Shower key={`${theme.id}-${f.nonce}`} theme={theme} />}
    </>
  )
}

/** Soft, theme-coloured shapes on the right of the banner. */
function BannerArt({ theme }: { theme: FestiveTheme }) {
  const c = theme.garlandColors
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute right-12 top-0 h-full w-48 opacity-20 md:right-16 md:w-72" viewBox="0 0 320 90" preserveAspectRatio="xMaxYMid slice">
      {Array.from({ length: 9 }, (_, i) => (
        <circle key={i} cx={40 + i * 34} cy={20 + ((i * 37) % 60)} r={4 + (i % 3) * 3} fill={c[i % c.length]} />
      ))}
      <circle cx="285" cy="45" r="38" fill="none" stroke="#ffffff" strokeOpacity=".5" strokeWidth="1.5" />
      <circle cx="285" cy="45" r="26" fill="none" stroke="#ffffff" strokeOpacity=".35" strokeWidth="1" />
    </svg>
  )
}

// ---------------------------------------------------------------- hanging garland
const SEG = 56 // px per scallop of wire

/** Lights, bunting, hearts or stars strung along an edge. `count` scallops; the parent clips the overflow. */
export function FestiveGarland({ count = 40, className = '' }: { count?: number; className?: string }) {
  const f = useFestive()
  const theme = f?.theme
  if (!theme || theme.garland === 'none') return null
  const colors = theme.garlandColors
  const wire = theme.garland === 'lights' ? '#1f3d2b' : theme.garland === 'gold_lights' || theme.garland === 'stars' ? '#8a6d1f' : 'rgba(0,33,71,.45)'
  return (
    <div aria-hidden="true" className={`festive-garland pointer-events-none flex overflow-hidden ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <svg key={i} width={SEG} height="30" viewBox={`0 0 ${SEG} 30`} className="shrink-0 overflow-visible">
          <path d={`M0 2 Q${SEG / 2} 14 ${SEG} 2`} fill="none" stroke={wire} strokeWidth="1.4" strokeLinecap="round" />
          {[14, 42].map((x, j) => {
            const n = i * 2 + j
            const color = colors[n % colors.length]
            return <Hanging key={j} kind={theme.garland} x={x} y={6.5} color={color} delay={(n * 0.37) % 2.4} />
          })}
        </svg>
      ))}
    </div>
  )
}

function Hanging({ kind, x, y, color, delay }: { kind: FestiveTheme['garland']; x: number; y: number; color: string; delay: number }) {
  const style = { '--c': color, '--d': `${delay}s` } as CSSProperties
  switch (kind) {
    case 'bunting':
      return <path d={`M${x - 7} ${y - 1} L${x + 7} ${y - 1} L${x} ${y + 12} Z`} fill={color} stroke="rgba(0,0,0,.12)" strokeWidth=".6" />
    case 'hearts':
      return (
        <g className="festive-bulb" style={style}>
          <line x1={x} y1={y} x2={x} y2={y + 3} stroke="#9d1b42" strokeWidth=".8" />
          <path transform={`translate(${x - 5} ${y + 3}) scale(.42)`} d="M12 21s-7.5-4.6-10-9.3C.4 8.4 2 4.5 5.7 4.1 8 3.8 10 5 12 7.3 14 5 16 3.8 18.3 4.1 22 4.5 23.6 8.4 22 11.7 19.5 16.4 12 21 12 21z" fill={color} />
        </g>
      )
    case 'stars':
      return (
        <g className="festive-bulb" style={style}>
          <line x1={x} y1={y} x2={x} y2={y + 4} stroke="#8a6d1f" strokeWidth=".8" />
          <path transform={`translate(${x - 5.5} ${y + 3.5}) scale(.46)`} d="M12 2l2.9 6.9 7.1.6-5.4 4.7 1.7 7-6.3-3.9-6.3 3.9 1.7-7L2 9.5l7.1-.6z" fill={color} />
        </g>
      )
    default: // lights and gold_lights
      return (
        <g>
          <rect x={x - 2.2} y={y - 0.5} width="4.4" height="3.6" rx="1" fill="#3b3b3b" />
          <ellipse className="festive-bulb" style={style} cx={x} cy={y + 7.5} rx="3.3" ry="4.8" fill={color} />
          <ellipse cx={x - 1} cy={y + 6} rx=".9" ry="1.6" fill="#ffffff" opacity=".7" />
        </g>
      )
  }
}

// ---------------------------------------------------------------- logo accent
/** A small decoration on the logo: a Santa hat at Christmas, a party hat at New Year, a flag on 6 March… */
export function FestiveLogoAccent({ small }: { small?: boolean }) {
  const theme = useFestive()?.theme
  if (!theme || theme.accent === 'none') return null
  return <LogoAccentArt accent={theme.accent} small={small} />
}

export function LogoAccentArt({ accent, small }: { accent: LogoAccent; small?: boolean }) {
  const hat = small ? 'h-[24px] w-[28px] -left-[8px] -top-[9px]' : 'h-[30px] w-[34px] -left-[10px] -top-[14px]'
  switch (accent) {
    case 'santa_hat':
      return (
        <svg aria-hidden="true" viewBox="0 0 48 42" className={`festive-accent pointer-events-none absolute -rotate-[18deg] drop-shadow ${hat}`}>
          <path d="M5 31 C8 16 19 5 31 5 C39 5 45 11 44 20 C42 15 38 13 34 15 C27 19 24 25 23 31 Z" fill="#d62839" />
          <path d="M23 31 C24 25 27 19 34 15 C38 13 42 15 44 20 C40 17 36 18 33 21 C29 25 28 28 27 31 Z" fill="#a4161a" />
          <rect x="2" y="27.5" width="28" height="9.5" rx="4.75" fill="#ffffff" />
          <rect x="2" y="27.5" width="28" height="9.5" rx="4.75" fill="none" stroke="#e3e8ef" strokeWidth="1" />
          <circle cx="43.5" cy="22" r="5" fill="#ffffff" stroke="#e3e8ef" strokeWidth="1" />
        </svg>
      )
    case 'party_hat':
      return (
        <svg aria-hidden="true" viewBox="0 0 40 44" className={`festive-accent pointer-events-none absolute -rotate-[20deg] drop-shadow ${hat}`}>
          <path d="M20 5 L34 38 L6 38 Z" fill="#fed65b" stroke="#b8860b" strokeWidth="1" strokeLinejoin="round" />
          <path d="M14.5 18 L25.5 18 L27.6 23 L12.4 23 Z M10.3 28 L29.7 28 L31.8 33 L8.2 33 Z" fill="#003366" />
          <rect x="4" y="36" width="32" height="4.5" rx="2.25" fill="#d62839" />
          <circle cx="20" cy="5" r="4.5" fill="#ffffff" stroke="#e3e8ef" strokeWidth="1" />
        </svg>
      )
    case 'flag':
      return (
        <svg aria-hidden="true" viewBox="0 0 40 40" className={`festive-accent pointer-events-none absolute -right-[10px] drop-shadow ${small ? '-top-[7px] h-[22px] w-[22px]' : '-top-[12px] h-[26px] w-[26px]'}`}>
          <rect x="7" y="3" width="2.2" height="34" rx="1.1" fill="#5b4a2e" />
          <rect x="9" y="5" width="27" height="6.3" fill="#ce1126" />
          <rect x="9" y="11.3" width="27" height="6.3" fill="#fcd116" />
          <rect x="9" y="17.6" width="27" height="6.3" fill="#006b3f" />
          <path d="M22.5 11.6l1.1 2.4 2.6.2-2 1.7.6 2.5-2.3-1.4-2.3 1.4.6-2.5-2-1.7 2.6-.2z" fill="#111111" />
        </svg>
      )
    default: {
      const map: Record<string, { icon: string; color: string }> = {
        heart: { icon: 'solid_heart', color: '#d6336c' },
        crescent: { icon: 'crescent', color: '#0b4f3c' },
        leaf: { icon: 'seedling', color: '#2c6e2f' },
        egg: { icon: 'egg', color: '#5b3a9c' },
      }
      const m = map[accent]
      if (!m) return null
      return (
        <span aria-hidden="true" className="festive-accent pointer-events-none absolute -right-1.5 -top-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-white text-[9px] shadow ring-1 ring-black/5" style={{ color: m.color }}>
          <Icon name={m.icon} />
        </span>
      )
    }
  }
}

// ---------------------------------------------------------------- falling shower
function Shower({ theme }: { theme: FestiveTheme }) {
  const [done, setDone] = useState(false)
  const bits = useMemo(() => Array.from({ length: 22 }, (_, i) => ({
    left: (i * 37 + 11) % 100,
    delay: (i % 8) * 0.55 + (i % 3) * 0.2,
    dur: 7 + (i % 5) * 0.9,
    size: 8 + (i % 4) * 3,
    drift: ((i % 7) - 3) * 18,
    spin: (i % 2 ? 1 : -1) * (120 + (i % 5) * 60),
    color: theme.colors[i % theme.colors.length],
  })), [theme])
  useEffect(() => { const t = setTimeout(() => setDone(true), 13_000); return () => clearTimeout(t) }, [])
  if (done) return null
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[800] overflow-hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="festive-particle"
          style={{ left: `${b.left}%`, '--delay': `${b.delay}s`, '--dur': `${b.dur}s`, '--drift': `${b.drift}px`, '--spin': `${b.spin}deg`, '--alpha': theme.particles === 'snow' ? '.9' : '.95' } as CSSProperties}
        >
          <Particle kind={theme.particles} size={b.size} color={b.color} />
        </span>
      ))}
    </div>
  )
}

function Particle({ kind, size, color }: { kind: FestiveTheme['particles']; size: number; color: string }) {
  switch (kind) {
    case 'snow': return <span style={{ color, fontSize: size + 4, filter: 'drop-shadow(0 0 2px rgba(0,51,102,.45))' }}><Icon name="snowflake" /></span>
    case 'hearts': return <span style={{ color, fontSize: size + 4 }}><Icon name="solid_heart" /></span>
    case 'stars': return <span style={{ color, fontSize: size + 2 }} className="drop-shadow-sm"><Icon name="solid_star" /></span>
    case 'leaves': return <span style={{ color, fontSize: size + 4 }}><Icon name="seedling" /></span>
    case 'petals': return <span className="block rounded-[60%_0_60%_0]" style={{ width: size, height: size * 0.7, background: color, boxShadow: '0 1px 2px rgba(0,0,0,.08)' }} />
    default: return <span className="block rounded-[2px]" style={{ width: size * 0.6, height: size, background: color, boxShadow: '0 1px 2px rgba(0,0,0,.12)' }} />
  }
}
