/**
 * Festive themes: a ribbon (and a short shower of particles) shown across the app
 * when a celebration is due. Controlled from the Developer dashboard and stored in
 * app_settings.festive (public, cached with the other settings: no extra queries).
 */

export type ParticleKind = 'snow' | 'confetti' | 'hearts' | 'stars' | 'petals' | 'leaves' | 'none'

export interface FestiveTheme {
  id: string
  name: string
  message: string
  icon: string
  /** CSS gradient for the ribbon. */
  ribbon: string
  /** Text colour on the ribbon. */
  ink: string
  particles: ParticleKind
  colors: string[]
  /** Human description of when it runs. */
  when: string
  /** Fixed yearly window [month, day] inclusive, or a function of the year. Lunar holidays have neither. */
  window?: (year: number) => [Date, Date]
  /** Dates set by the developer each year (Eid follows the moon sighting). */
  manualDates?: boolean
}

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)

/** Western Easter Sunday (Anonymous Gregorian algorithm). */
export function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return d(year, month, day)
}

/** First Friday of December: Ghana's National Farmers' Day. */
export function farmersDay(year: number): Date {
  const first = d(year, 12, 1)
  return d(year, 12, 1 + ((5 - first.getDay() + 7) % 7))
}

const addDays = (x: Date, n: number) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n)

export const FESTIVE_THEMES: FestiveTheme[] = [
  {
    id: 'new_year', name: 'New Year', message: 'Happy New Year from your SRC! Wishing you a great year ahead.', icon: 'celebration',
    ribbon: 'linear-gradient(90deg,#001e40,#003366 45%,#7a5a00)', ink: '#ffffff', particles: 'confetti',
    colors: ['#fed65b', '#ffffff', '#9cc3ff', '#ffb4a9'], when: '31 Dec – 2 Jan',
    window: (y) => [d(y - 1, 12, 31), d(y, 1, 2)],
  },
  {
    id: 'valentine', name: 'Valentine’s Day', message: 'Happy Valentine’s Day! Spread kindness on campus today.', icon: 'solid_heart',
    ribbon: 'linear-gradient(90deg,#7a0f2e,#b3264a)', ink: '#ffffff', particles: 'hearts',
    colors: ['#ff8fab', '#ffc2d1', '#ffffff'], when: '13 – 14 Feb',
    window: (y) => [d(y, 2, 13), d(y, 2, 14)],
  },
  {
    id: 'independence', name: 'Independence Day', message: 'Happy Independence Day, Ghana! Freedom and Justice.', icon: 'solid_star',
    ribbon: 'linear-gradient(90deg,#ce1126 0 33%,#fcd116 33% 66%,#006b3f 66%)', ink: '#111111', particles: 'stars',
    colors: ['#ce1126', '#fcd116', '#006b3f', '#111111'], when: '5 – 7 Mar (6 March)',
    window: (y) => [d(y, 3, 5), d(y, 3, 7)],
  },
  {
    id: 'easter', name: 'Easter', message: 'Happy Easter from your SRC! Enjoy the break safely.', icon: 'egg',
    ribbon: 'linear-gradient(90deg,#4b2c83,#7b5ab8)', ink: '#ffffff', particles: 'petals',
    colors: ['#f6d1ff', '#ffe6a7', '#c8f0d4', '#ffffff'], when: 'Good Friday – Easter Monday',
    window: (y) => { const e = easterSunday(y); return [addDays(e, -2), addDays(e, 1)] },
  },
  {
    id: 'eid_fitr', name: 'Eid al-Fitr', message: 'Eid Mubarak! Wishing all our Muslim students a blessed Eid.', icon: 'crescent',
    ribbon: 'linear-gradient(90deg,#0b4f3c,#127a5a)', ink: '#ffffff', particles: 'stars',
    colors: ['#fed65b', '#ffffff', '#b8f0d8'], when: 'Dates you set each year', manualDates: true,
  },
  {
    id: 'eid_adha', name: 'Eid al-Adha', message: 'Eid Mubarak! Wishing all our Muslim students a blessed Eid.', icon: 'crescent',
    ribbon: 'linear-gradient(90deg,#0b4f3c,#127a5a)', ink: '#ffffff', particles: 'stars',
    colors: ['#fed65b', '#ffffff', '#b8f0d8'], when: 'Dates you set each year', manualDates: true,
  },
  {
    id: 'founders', name: 'Founders’ Day', message: 'Happy Founders’ Day! Honouring those who built our nation.', icon: 'star_flag',
    ribbon: 'linear-gradient(90deg,#ce1126 0 33%,#fcd116 33% 66%,#006b3f 66%)', ink: '#111111', particles: 'none',
    colors: ['#ce1126', '#fcd116', '#006b3f'], when: '4 Aug',
    window: (y) => [d(y, 8, 4), d(y, 8, 4)],
  },
  {
    id: 'farmers', name: 'Farmers’ Day', message: 'Happy National Farmers’ Day! Thank you to Ghana’s farmers and fishers.', icon: 'seedling',
    ribbon: 'linear-gradient(90deg,#1f5f2c,#4c8b2b)', ink: '#ffffff', particles: 'leaves',
    colors: ['#7cc36b', '#c9e7a1', '#fed65b'], when: 'First Friday of December',
    window: (y) => { const f = farmersDay(y); return [f, f] },
  },
  {
    id: 'christmas', name: 'Christmas', message: 'Merry Christmas from your SRC! Rest well and stay safe.', icon: 'tree',
    ribbon: 'linear-gradient(90deg,#0f5132,#a4161a)', ink: '#ffffff', particles: 'snow',
    colors: ['#9cc3ff', '#c9dcff', '#7aa7e6'], when: '20 – 26 Dec',
    window: (y) => [d(y, 12, 20), d(y, 12, 26)],
  },
]

export interface FestiveConfig {
  /** Turn themes on automatically when their dates come round. */
  auto: boolean
  /** Theme ids that should never turn on by themselves. */
  disabled: string[]
  /** A theme shown to everyone right now, whatever the date (or null). */
  force: string | null
  /** Show the falling particles (the ribbon always shows). */
  particles: boolean
  /** Developer-set dates for lunar holidays, ISO yyyy-mm-dd. */
  dates: Record<string, { start: string; end: string }>
}

export const DEFAULT_FESTIVE: FestiveConfig = { auto: true, disabled: [], force: null, particles: true, dates: {} }

export function festiveConfig(raw: unknown): FestiveConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<FestiveConfig>
  return {
    auto: r.auto !== false,
    disabled: Array.isArray(r.disabled) ? r.disabled.filter((x) => typeof x === 'string') : [],
    force: typeof r.force === 'string' && FESTIVE_THEMES.some((t) => t.id === r.force) ? r.force : null,
    particles: r.particles !== false,
    dates: r.dates && typeof r.dates === 'object' ? r.dates : {},
  }
}

const dayOnly = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
const parseDay = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m ? d(+m[1], +m[2], +m[3]) : null
}

/** The theme's window that contains `now` (checks last, this and next year for windows that cross New Year). */
export function themeWindow(t: FestiveTheme, now: Date, cfg: FestiveConfig): [Date, Date] | null {
  if (t.manualDates) {
    const r = cfg.dates[t.id]
    const a = r && parseDay(r.start), b = r && parseDay(r.end)
    return a && b && b >= a ? [a, b] : null
  }
  if (!t.window) return null
  const today = dayOnly(now)
  for (const y of [now.getFullYear(), now.getFullYear() + 1]) {
    const [a, b] = t.window(y)
    if (today >= dayOnly(a) && today <= dayOnly(b)) return [a, b]
  }
  return t.window(now.getFullYear())
}

export function isDue(t: FestiveTheme, now: Date, cfg: FestiveConfig): boolean {
  const w = themeWindow(t, now, cfg)
  if (!w) return false
  const today = dayOnly(now)
  return today >= dayOnly(w[0]) && today <= dayOnly(w[1])
}

/** Which theme (if any) should show right now. */
export function activeTheme(now: Date, raw: unknown): FestiveTheme | null {
  const cfg = festiveConfig(raw)
  if (cfg.force) return FESTIVE_THEMES.find((t) => t.id === cfg.force) ?? null
  if (!cfg.auto) return null
  return FESTIVE_THEMES.find((t) => !cfg.disabled.includes(t.id) && isDue(t, now, cfg)) ?? null
}

/** Next date a theme will start (for the dashboard list). */
export function nextStart(t: FestiveTheme, now: Date, cfg: FestiveConfig): Date | null {
  if (t.manualDates) {
    const w = themeWindow(t, now, cfg)
    return w && dayOnly(w[1]) >= dayOnly(now) ? w[0] : null
  }
  if (!t.window) return null
  for (const y of [now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2]) {
    const [a, b] = t.window(y)
    if (dayOnly(b) >= dayOnly(now)) return a
  }
  return null
}
