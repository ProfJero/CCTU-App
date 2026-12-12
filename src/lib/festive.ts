/**
 * Festive themes: a ribbon (and a short shower of particles) shown across the app
 * when a celebration is due. Controlled from the Developer dashboard and stored in
 * app_settings.festive (public, cached with the other settings: no extra queries).
 */

export type ParticleKind = 'snow' | 'confetti' | 'hearts' | 'stars' | 'petals' | 'leaves' | 'none'
/** What sits on the corner of the logo. */
export type LogoAccent = 'santa_hat' | 'party_hat' | 'flag' | 'heart' | 'crescent' | 'leaf' | 'egg' | 'none'
/** What hangs along the top edge of the app. */
export type GarlandKind = 'lights' | 'gold_lights' | 'bunting' | 'hearts' | 'stars' | 'none'

export interface FestiveTheme {
  id: string
  name: string
  /** Big line on the greeting banner. */
  title: string
  message: string
  accent: LogoAccent
  garland: GarlandKind
  /** Colours of the bulbs / flags in the garland. */
  garlandColors: string[]
  /** Thin decorative stripe along the bottom of the banner. */
  stripe: string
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
    id: 'new_year', name: 'New Year', title: 'Happy New Year!', accent: 'party_hat', garland: 'gold_lights', garlandColors: ['#fed65b', '#fff4c2', '#ffffff', '#f2b705'], stripe: 'linear-gradient(90deg,#b8860b,#fed65b,#fff4c2,#fed65b,#b8860b)', message: 'Wishing you a great year ahead, from your SRC.', icon: 'celebration',
    ribbon: 'linear-gradient(100deg,#001e40,#003366 50%,#5c4400)', ink: '#ffffff', particles: 'confetti',
    colors: ['#fed65b', '#ffffff', '#9cc3ff', '#ffb4a9'], when: '31 Dec – 2 Jan',
    window: (y) => [d(y - 1, 12, 31), d(y, 1, 2)],
  },
  {
    id: 'valentine', name: 'Valentine’s Day', title: 'Happy Valentine’s Day', accent: 'heart', garland: 'hearts', garlandColors: ['#ff4d6d', '#ff8fab', '#ffffff', '#c9184a'], stripe: 'linear-gradient(90deg,#ff8fab,#ffffff,#ff8fab)', message: 'Spread kindness on campus today.', icon: 'solid_heart',
    ribbon: 'linear-gradient(100deg,#5e0b24,#9d1b42 55%,#c9184a)', ink: '#ffffff', particles: 'hearts',
    colors: ['#ff8fab', '#ffc2d1', '#ffffff'], when: '13 – 14 Feb',
    window: (y) => [d(y, 2, 13), d(y, 2, 14)],
  },
  {
    id: 'independence', name: 'Independence Day', title: 'Happy Independence Day, Ghana!', accent: 'flag', garland: 'bunting', garlandColors: ['#ce1126', '#fcd116', '#006b3f'], stripe: 'linear-gradient(90deg,#ce1126 0 33.3%,#fcd116 33.3% 66.6%,#006b3f 66.6%)', message: 'Freedom and Justice. Celebrating our nation with you.', icon: 'solid_star',
    ribbon: 'linear-gradient(100deg,#003d24,#006b3f 55%,#0b5a38)', ink: '#ffffff', particles: 'stars',
    colors: ['#ce1126', '#fcd116', '#006b3f', '#111111'], when: '5 – 7 Mar (6 March)',
    window: (y) => [d(y, 3, 5), d(y, 3, 7)],
  },
  {
    id: 'easter', name: 'Easter', title: 'Happy Easter', accent: 'egg', garland: 'bunting', garlandColors: ['#f6d1ff', '#ffe6a7', '#c8f0d4', '#bde0fe'], stripe: 'linear-gradient(90deg,#f6d1ff,#ffe6a7,#c8f0d4,#bde0fe)', message: 'Enjoy the break safely, from your SRC.', icon: 'egg',
    ribbon: 'linear-gradient(100deg,#3a2066,#5b3a9c 55%,#7b5ab8)', ink: '#ffffff', particles: 'petals',
    colors: ['#f6d1ff', '#ffe6a7', '#c8f0d4', '#ffffff'], when: 'Good Friday – Easter Monday',
    window: (y) => { const e = easterSunday(y); return [addDays(e, -2), addDays(e, 1)] },
  },
  {
    id: 'eid_fitr', name: 'Eid al-Fitr', title: 'Eid Mubarak', accent: 'crescent', garland: 'stars', garlandColors: ['#fed65b', '#fff4c2', '#f2b705'], stripe: 'linear-gradient(90deg,#b8860b,#fed65b,#b8860b)', message: 'Wishing all our Muslim students a blessed Eid.', icon: 'crescent',
    ribbon: 'linear-gradient(100deg,#08372a,#0b4f3c 55%,#127a5a)', ink: '#ffffff', particles: 'stars',
    colors: ['#fed65b', '#ffffff', '#b8f0d8'], when: 'Dates you set each year', manualDates: true,
  },
  {
    id: 'eid_adha', name: 'Eid al-Adha', title: 'Eid Mubarak', accent: 'crescent', garland: 'stars', garlandColors: ['#fed65b', '#fff4c2', '#f2b705'], stripe: 'linear-gradient(90deg,#b8860b,#fed65b,#b8860b)', message: 'Wishing all our Muslim students a blessed Eid.', icon: 'crescent',
    ribbon: 'linear-gradient(100deg,#08372a,#0b4f3c 55%,#127a5a)', ink: '#ffffff', particles: 'stars',
    colors: ['#fed65b', '#ffffff', '#b8f0d8'], when: 'Dates you set each year', manualDates: true,
  },
  {
    id: 'founders', name: 'Founders’ Day', title: 'Happy Founders’ Day', accent: 'flag', garland: 'bunting', garlandColors: ['#ce1126', '#fcd116', '#006b3f'], stripe: 'linear-gradient(90deg,#ce1126 0 33.3%,#fcd116 33.3% 66.6%,#006b3f 66.6%)', message: 'Honouring those who built our nation.', icon: 'star_flag',
    ribbon: 'linear-gradient(100deg,#003d24,#006b3f 55%,#0b5a38)', ink: '#ffffff', particles: 'none',
    colors: ['#ce1126', '#fcd116', '#006b3f'], when: '4 Aug',
    window: (y) => [d(y, 8, 4), d(y, 8, 4)],
  },
  {
    id: 'farmers', name: 'Farmers’ Day', title: 'Happy National Farmers’ Day', accent: 'leaf', garland: 'bunting', garlandColors: ['#4c8b2b', '#fed65b', '#7cc36b'], stripe: 'linear-gradient(90deg,#4c8b2b,#fed65b,#4c8b2b)', message: 'Thank you to Ghana’s farmers and fishers.', icon: 'seedling',
    ribbon: 'linear-gradient(100deg,#174a22,#2c6e2f 55%,#4c8b2b)', ink: '#ffffff', particles: 'leaves',
    colors: ['#7cc36b', '#c9e7a1', '#fed65b'], when: 'First Friday of December',
    window: (y) => { const f = farmersDay(y); return [f, f] },
  },
  {
    id: 'christmas', name: 'Christmas', title: 'Merry Christmas!', accent: 'santa_hat', garland: 'lights', garlandColors: ['#ff3b3b', '#ffd23f', '#2ee59d', '#4cc9f0', '#ff7af6'], stripe: 'repeating-linear-gradient(135deg,#c8102e 0 10px,#ffffff 10px 20px)', message: 'Rest well and stay safe. Season’s greetings from your SRC.', icon: 'tree',
    ribbon: 'linear-gradient(100deg,#0b3d2a,#0f5132 45%,#8f1d21)', ink: '#ffffff', particles: 'snow',
    colors: ['#ffffff', '#e6f0ff', '#c9dcff'], when: '20 – 26 Dec',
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
  /** Developer-set dates, ISO yyyy-mm-dd: required for Eid, optional for the rest (they replace the usual dates until they pass). */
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

const todayOf = (now: Date) => dayOnly(now)

/** Valid developer-set dates for a theme (any theme may have them), or null. */
export function customRange(t: FestiveTheme, cfg: FestiveConfig): [Date, Date] | null {
  const r = cfg.dates[t.id]
  if (!r || typeof r.start !== 'string' || typeof r.end !== 'string') return null
  const a = parseDay(r.start), b = parseDay(r.end)
  return a && b && b >= a ? [a, b] : null
}

/**
 * The window that applies to `now`. Custom dates win until they have passed;
 * after that a theme goes back to its usual yearly dates.
 */
export function themeWindow(t: FestiveTheme, now: Date, cfg: FestiveConfig): [Date, Date] | null {
  const custom = customRange(t, cfg)
  if (t.manualDates) return custom
  if (custom && dayOnly(custom[1]) >= todayOf(now)) return custom
  if (!t.window) return null
  const today = todayOf(now)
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
  const custom = customRange(t, cfg)
  if (custom && dayOnly(custom[1]) >= todayOf(now)) return custom[0]
  if (t.manualDates || !t.window) return null
  for (const y of [now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2]) {
    const [a, b] = t.window(y)
    if (dayOnly(b) >= todayOf(now)) return a
  }
  return null
}

/** The themes that will switch on next, soonest first (for the dashboard). */
export function upcoming(now: Date, cfg: FestiveConfig, limit = 3) {
  return FESTIVE_THEMES
    .filter((t) => !cfg.disabled.includes(t.id))
    .map((t) => ({ theme: t, start: nextStart(t, now, cfg), window: themeWindow(t, now, cfg) }))
    .filter((x): x is { theme: FestiveTheme; start: Date; window: [Date, Date] } => !!x.start && !!x.window && dayOnly(x.start) > todayOf(now))
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .slice(0, limit)
}
