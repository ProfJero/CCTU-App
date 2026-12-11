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
}

export const IMAGE_FORMATS = 'jpg,jpeg,png,webp,gif,heic'
export const DOC_FORMATS = 'pdf,doc,docx,ppt,pptx,xls,xlsx,txt,zip'

const ROLE_RANK: Record<Role, number> = { student: 0, admin: 1, super_admin: 2 }
export const roleAtLeast = (role: Role | null | undefined, min: Role) =>
  !!role && ROLE_RANK[role] !== undefined && ROLE_RANK[role] >= ROLE_RANK[min]

/** Student IDs: letters, digits, slash and dash, 4-20 chars (mirrors the DB CHECK). */
export const isValidStudentId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9/-]{4,20}$/.test(v.trim())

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
