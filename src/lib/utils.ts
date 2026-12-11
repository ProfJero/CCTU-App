export function timeAgo(date: string | Date): string {
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  if (s < 45) return 'just now'
  const units: [number, string][] = [[31536000, 'y'], [2592000, 'mo'], [604800, 'w'], [86400, 'd'], [3600, 'h'], [60, 'm']]
  for (const [sec, label] of units) {
    const v = Math.floor(s / sec)
    if (v >= 1) return `${v}${label} ago`
  }
  return 'just now'
}

export function formatDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!d) return ''
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00') : new Date(d)
  return date.toLocaleDateString('en-GB', opts)
}

/** YYYY-MM-DD in the user's local time zone */
export function isoDay(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function daysUntil(day: string): number {
  const today = new Date(isoDay() + 'T00:00:00').getTime()
  return Math.round((new Date(day + 'T00:00:00').getTime() - today) / 86400000)
}

export function dueLabel(day: string | null | undefined) {
  if (!day) return 'No deadline'
  const n = daysUntil(day)
  if (n < 0) return `Overdue by ${-n} day${n === -1 ? '' : 's'}`
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  return `Due in ${n} days`
}

export const cedis = (n: number) => `GH₵ ${n.toLocaleString('en-GH', { maximumFractionDigits: 2 })}`

export function greeting(d = new Date()) {
  const h = d.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export const firstName = (full?: string | null) => (full ?? '').trim().split(/\s+/)[0] || 'Student'

/** Only allow http(s)/mailto/tel/wa links coming from the database. */
export function safeUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url, window.location.origin)
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol) ? u.href : undefined
  } catch {
    return undefined
  }
}

// ----------------------------------------------------------------------------
// GPA (Ghana technical-university 4.0 scale; admins can change it in settings)
// ----------------------------------------------------------------------------
export interface GradeBand { grade: string; min: number; point: number }
export const DEFAULT_SCALE: GradeBand[] = [
  { grade: 'A', min: 80, point: 4.0 }, { grade: 'B+', min: 75, point: 3.5 }, { grade: 'B', min: 70, point: 3.0 },
  { grade: 'C+', min: 65, point: 2.5 }, { grade: 'C', min: 60, point: 2.0 }, { grade: 'D+', min: 55, point: 1.5 },
  { grade: 'D', min: 50, point: 1.0 }, { grade: 'F', min: 0, point: 0 },
]
export interface CourseEntry { credits: number; grade: string }

export function gradeFromScore(score: number, scale = DEFAULT_SCALE): GradeBand {
  const sorted = [...scale].sort((a, b) => b.min - a.min)
  return sorted.find((b) => score >= b.min) ?? sorted[sorted.length - 1]
}

export function computeGpa(courses: CourseEntry[], scale = DEFAULT_SCALE) {
  let credits = 0
  let points = 0
  for (const c of courses) {
    const band = scale.find((b) => b.grade === c.grade)
    if (!band || !(c.credits > 0)) continue
    credits += c.credits
    points += band.point * c.credits
  }
  return { credits, points, gpa: credits ? Math.round((points / credits) * 100) / 100 : 0 }
}

/** CGPA combining a previous record with the current semester */
export function computeCgpa(prevCgpa: number, prevCredits: number, current: { credits: number; points: number }) {
  const credits = prevCredits + current.credits
  if (!credits) return 0
  return Math.round(((prevCgpa * prevCredits + current.points) / credits) * 100) / 100
}

export function classification(cgpa: number) {
  if (cgpa >= 3.6) return 'First Class'
  if (cgpa >= 3.0) return 'Second Class (Upper)'
  if (cgpa >= 2.5) return 'Second Class (Lower)'
  if (cgpa >= 2.0) return 'Pass'
  return 'Below pass'
}

export const SCHOOLS: { key: string; name: string; departments: string[] }[] = [
  { key: 'applied_sciences', name: 'School of Applied Sciences & Technology', departments: ['Computer Science', 'Statistics', 'Cloud Computing'] },
  { key: 'applied_arts', name: 'School of Applied Arts', departments: ['Fashion Design & Textile Studies', 'Graphics & Multimedia', 'Tourism', 'Library and Information'] },
  { key: 'business', name: 'School of Business & Management Studies', departments: ['Accounting & Finance', 'Entrepreneurship & Agribusiness', 'Procurement & Supply Chain', 'Management & Administration', 'Marketing'] },
  { key: 'engineering', name: 'School of Engineering', departments: ['Electrical/Electronics/Automation', 'Renewable Energy', 'Civil Engineering', 'Mechanical/Agric'] },
  { key: 'built_environment', name: 'School of Built & Natural Environment', departments: ['Construction Management Tech.', 'Environmental Management'] },
]
export const schoolName = (key?: string | null) => SCHOOLS.find((s) => s.key === key)?.name ?? key ?? ''
export const LEVELS = ['100', '200', '300', '400']
export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

/** "Today", "Tomorrow", "In 5 days", "3 days ago" — for events rather than deadlines. */
export function whenLabel(day: string) {
  const n = daysUntil(day)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return n > 0 ? `In ${n} days` : `${-n} days ago`
}

// ------------------------------------------------------------------ student IDs
/** One format everywhere (sign-up form, login, Worker, database): 8–12 digits. */
export const STUDENT_ID_RE = /^[0-9]{8,12}$/
export const STUDENT_ID_PLACEHOLDER = 'e.g. 0521XXXXXX'
export const STUDENT_ID_HINT = 'Your student ID: 8 to 12 digits, numbers only'
export const normalizeStudentId = (v: string) => v.replace(/\s+/g, '').trim()

// ------------------------------------------------------------------ links (SRC card)
/** Mirrors private.is_safe_https() in the database: https only, real host name, no spaces/quotes. */
const SAFE_HTTPS_RE =
  /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}(:[0-9]{2,5})?([/?#][^\s<>"'`\\]*)?$/
export const isSafeHttps = (url: string | null | undefined): url is string =>
  !!url && url.length >= 12 && url.length <= 300 && SAFE_HTTPS_RE.test(url)

/** Turn "instagram.com/x" or "HTTPS://Site.com" into "https://instagram.com/x" (never upgrades other schemes). */
export function normalizeHttps(input: string): string {
  const v = input.trim()
  if (/^https:\/\//i.test(v)) return 'https://' + v.slice(8)
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return v // keep other schemes so validation rejects them
  return 'https://' + v.replace(/^\/+/, '')
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Academic year label: the year starts in August ("2026/2027"). */
export function academicYear(d = new Date()) {
  const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1
  return `${y}/${y + 1}`
}

/** Haptic tick on Android (ignored where unsupported, e.g. iOS). */
export function haptic(ms = 10) {
  try { navigator.vibrate?.(ms) } catch { /* not allowed */ }
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
