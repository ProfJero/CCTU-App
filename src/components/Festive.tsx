import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { activeTheme, FESTIVE_THEMES, festiveConfig, type FestiveTheme } from '../lib/festive'
import { useSettings } from '../lib/hooks'
import { isoDay, prefersReducedMotion } from '../lib/utils'
import { Icon } from './ui'

const HIDDEN_KEY = 'cctu.festiveHidden'
const SHOWER_KEY = 'cctu.festiveShower'
export const PREVIEW_EVENT = 'cctu:festive-preview'

/** Preview a theme on this device only (Developer dashboard). */
export const previewFestive = (id: string) => window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: id }))

const read = (s: Storage, k: string) => { try { return s.getItem(k) } catch { return null } }
const write = (s: Storage, k: string, v: string) => { try { s.setItem(k, v) } catch { /* private mode */ } }

export function FestiveLayer() {
  const settings = useSettings()
  const [preview, setPreview] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const live = useMemo(() => activeTheme(new Date(), settings.data?.festive), [settings.data?.festive])
  const theme: FestiveTheme | null = preview ? FESTIVE_THEMES.find((t) => t.id === preview) ?? null : live
  const cfg = festiveConfig(settings.data?.festive)
  const hideKey = theme ? `${theme.id}:${isoDay()}` : ''
  const [hidden, setHidden] = useState(() => read(localStorage, HIDDEN_KEY))

  useEffect(() => {
    const on = (e: Event) => { setPreview((e as CustomEvent<string>).detail); setHidden(null); setNonce((n) => n + 1) }
    window.addEventListener(PREVIEW_EVENT, on)
    return () => window.removeEventListener(PREVIEW_EVENT, on)
  }, [])

  // One shower per theme per session (always on preview), never with reduced motion.
  const shower = useMemo(() => {
    if (!theme || theme.particles === 'none' || (!preview && !cfg.particles) || prefersReducedMotion()) return false
    if (preview) return true
    if (read(sessionStorage, SHOWER_KEY) === theme.id) return false
    write(sessionStorage, SHOWER_KEY, theme.id)
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme?.id, preview, nonce, cfg.particles])

  if (!theme) return null
  const ribbonHidden = !preview && hidden === hideKey
  return (
    <>
      {!ribbonHidden && (
        <div className="festive-ribbon no-print relative overflow-hidden" style={{ background: theme.ribbon, color: theme.ink }} role="note" aria-label={`${theme.name} greeting`}>
          <div className="mx-auto flex max-w-6xl items-center gap-2.5 px-4 py-2 text-xs font-semibold sm:text-[13px]">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/20"><Icon name={theme.icon} className="text-xs" /></span>
            <p className="flex-1 leading-snug" style={theme.ink === '#111111' ? { textShadow: '0 1px 0 rgba(255,255,255,.35)' } : undefined}>
              {theme.message}{preview && <span className="ml-2 rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold uppercase text-white">Preview</span>}
            </p>
            <button
              type="button"
              aria-label={preview ? 'Close preview' : 'Hide greeting for today'}
              onClick={() => { if (preview) setPreview(null); else { write(localStorage, HIDDEN_KEY, hideKey); setHidden(hideKey) } }}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/15 transition hover:bg-white/30"
            >
              <Icon name="close" className="text-xs" />
            </button>
          </div>
        </div>
      )}
      {shower && <Shower key={`${theme.id}-${nonce}`} theme={theme} />}
    </>
  )
}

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
          style={{ left: `${b.left}%`, '--delay': `${b.delay}s`, '--dur': `${b.dur}s`, '--drift': `${b.drift}px`, '--spin': `${b.spin}deg`, '--alpha': theme.particles === 'snow' ? '.85' : '.95' } as CSSProperties}
        >
          <Particle kind={theme.particles} size={b.size} color={b.color} />
        </span>
      ))}
    </div>
  )
}

function Particle({ kind, size, color }: { kind: FestiveTheme['particles']; size: number; color: string }) {
  switch (kind) {
    case 'snow': return <span style={{ color, fontSize: size + 4 }} className="drop-shadow-sm"><Icon name="snowflake" /></span>
    case 'hearts': return <span style={{ color, fontSize: size + 4 }}><Icon name="solid_heart" /></span>
    case 'stars': return <span style={{ color, fontSize: size + 2 }} className="drop-shadow-sm"><Icon name="solid_star" /></span>
    case 'leaves': return <span style={{ color, fontSize: size + 4 }}><Icon name="seedling" /></span>
    case 'petals': return <span className="block rounded-[60%_0_60%_0]" style={{ width: size, height: size * 0.7, background: color, boxShadow: '0 1px 2px rgba(0,0,0,.08)' }} />
    default: return <span className="block rounded-[2px]" style={{ width: size * 0.6, height: size, background: color, boxShadow: '0 1px 2px rgba(0,0,0,.12)' }} />
  }
}
