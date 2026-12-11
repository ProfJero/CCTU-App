// Pure helpers for the cctu-api Worker (unit-tested in worker/test).

export interface Env {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  WORKER_DB_KEY: string // shared secret; its SHA-256 lives in private.config
  CLOUDINARY_CLOUD_NAME?: string
  CLOUDINARY_API_KEY?: string
  CLOUDINARY_API_SECRET?: string
  ALLOWED_ORIGINS?: string // comma separated
  LOGIN_RL?: RateLimit
  API_RL?: RateLimit
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string // mailto: or https: contact for push services
}

export interface RateLimit {
  limit(opts: { key: string }): Promise<{ success: boolean }>
}

export type Role = 'student' | 'admin' | 'super_admin'

/** Folders a signed upload may target, and the minimum role needed. */
export const UPLOAD_FOLDERS: Record<string, Role> = {
  avatars: 'student',
  posts: 'student',
  lost_found: 'student',
  marketplace: 'student',
  news: 'admin',
  events: 'admin',
  executives: 'admin',
  hostels: 'admin',
  clubs: 'admin',
  documents: 'admin',
  resources: 'admin',
  banners: 'admin',
  verification: 'student', // student ID photos: stored as private (authenticated) assets
}

/** Upload folders whose files must never be publicly reachable. */
export const PRIVATE_FOLDERS = new Set(['verification'])

/** Folders that hold a student's own uploads (removed when the account is deleted). */
export const PERSONAL_FOLDERS = ['avatars', 'posts', 'lost_found', 'marketplace']

export const IMAGE_FORMATS = 'jpg,jpeg,png,webp,gif,heic'
export const DOC_FORMATS = 'pdf,doc,docx,ppt,pptx,xls,xlsx,txt,zip'

const ROLE_RANK: Record<Role, number> = { student: 0, admin: 1, super_admin: 2 }
export const roleAtLeast = (role: Role | null | undefined, min: Role) =>
  !!role && ROLE_RANK[role] !== undefined && ROLE_RANK[role] >= ROLE_RANK[min]

/** Student IDs: 8-12 digits (mirrors the DB CHECK and the sign-up form). */
export const STUDENT_ID_RE = /^[0-9]{8,12}$/
export const isValidStudentId = (v: unknown): v is string => typeof v === 'string' && STUDENT_ID_RE.test(v.trim())

export const isValidPassword = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 6 && v.length <= 128

async function sha1Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Cloudinary signature: sort params alphabetically, join as k=v with &,
 * append the API secret, SHA-1 hex. (file, api_key, resource_type, cloud_name excluded)
 */
export async function cloudinarySignature(params: Record<string, string | number>, secret: string) {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== '' && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&')
  return sha1Hex(toSign + secret)
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function b64url(bytes: Uint8Array) {
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Signed delivery URL for a private ("authenticated") Cloudinary image:
 * s--<first 8 chars of url-safe base64 SHA-1(transformation/public_id.format + secret)>--
 */
export async function cloudinarySignedUrl(cloud: string, secret: string, publicId: string, format: string, transformation = 'c_limit,w_1200') {
  const toSign = `${transformation}/${publicId}.${format}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(toSign + secret)))
  const sig = b64url(digest).slice(0, 8)
  return `https://res.cloudinary.com/${cloud}/image/authenticated/s--${sig}--/${toSign}`
}

/** Internal app path or https URL, for push links. */
export const isAppPath = (v: unknown): v is string => typeof v === 'string' && /^\/(?!\/)[A-Za-z0-9/_?=&.#-]{0,190}$/.test(v)

export function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const h: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'authorization,content-type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin
  return h
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extra },
  })
}

/** Read a JSON body with a hard size cap. */
export async function readJson<T>(req: Request, maxBytes = 4096): Promise<T | null> {
  const len = Number(req.headers.get('content-length') ?? '0')
  if (len > maxBytes) return null
  const text = await req.text()
  if (text.length > maxBytes) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

export const bearer = (req: Request) => {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(h)
  return m ? m[1] : null
}

export const clientIp = (req: Request) =>
  req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'

export interface Bundle { id: string; network: string; networkKey: string; size: string; label: string; price: number; order: number }
export interface BundleList { bundles: Bundle[]; networks: string[]; checkoutEnabled: boolean; checkoutMessage: string | null }

const str = (v: unknown, max = 60) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')

/** Keep only the fields the app shows from ProfJero Connect's public price list. */
export function sanitizeBundles(raw: unknown): BundleList {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const list = Array.isArray(o.bundles) ? o.bundles.slice(0, 200) : []
  const bundles: Bundle[] = []
  for (const b of list) {
    if (!b || typeof b !== 'object') continue
    const r = b as Record<string, unknown>
    const id = str(r.id, 80)
    const network = str(r.network, 30)
    const price = Number(r.sellPriceGhs)
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !network || !Number.isFinite(price) || price <= 0 || price > 10000) continue
    const networkKey = str(r.networkKey, 30).replace(/[^A-Za-z0-9_-]/g, '') || network.replace(/[^A-Za-z0-9_-]/g, '')
    bundles.push({ id, network, networkKey, size: str(r.size, 30), label: str(r.label, 80) || str(r.size, 30), price: Math.round(price * 100) / 100, order: Number(r.displayOrder) || 0 })
  }
  bundles.sort((a, b) => a.networkKey.localeCompare(b.networkKey) || a.order - b.order || a.price - b.price)
  const keys = new Set(bundles.map((b) => b.networkKey))
  const listed = Array.isArray(o.networks) ? o.networks.map((n) => str(n, 30)).filter((n) => keys.has(n)) : []
  const networks = [...new Set([...listed, ...keys])]
  return { bundles, networks, checkoutEnabled: o.checkoutEnabled !== false, checkoutMessage: str(o.checkoutMessage, 300) || null }
}
