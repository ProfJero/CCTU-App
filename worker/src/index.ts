/**
 * cctu-api — Cloudflare Worker behind https://cctu.pages.dev/api/*
 * (the Pages project reaches it through a service binding named API).
 *
 * Routes
 *   GET  /api/health                 liveness + config check (no secrets)
 *   POST /api/auth/student-login     sign in with Student ID + password
 *   POST /api/media/sign             signed Cloudinary upload parameters
 *   GET  /api/verification/photo     signed link to a student's private ID photo (admins)
 *   POST /api/cards/report           report an SRC card (anyone; rate-limited per IP)
 *   POST /api/account/delete         delete my account and my uploads
 *   GET  /api/push/key               VAPID public key for PushManager.subscribe()
 *   POST /api/push/broadcast         send one page of an admin push broadcast
 *   GET  /api/dev/usage              Cloudinary usage for the developer dashboard (super admin)
 *   GET  /api/connect/bundles        ProfJero Connect data bundles (public price list, cached 5 min)
 *
 * Cron (every 2 minutes): deliver queued personal pushes from push_outbox.
 */
import {
  type Env,
  type Role,
  DOC_FORMATS,
  IMAGE_FORMATS,
  PERSONAL_FOLDERS,
  PRIVATE_FOLDERS,
  UPLOAD_FOLDERS,
  bearer,
  clientIp,
  cloudinarySignature,
  cloudinarySignedUrl,
  corsHeaders,
  isAppPath,
  isValidPassword,
  isValidStudentId,
  json,
  readJson,
  roleAtLeast,
  sanitizeBundles,
  sha256Hex,
} from './lib'
import { newBatch, sendPush, type PushOutcome, type VapidConfig } from './webpush'

const VERSION = '1.2.0'
const CONNECT_BUNDLES = 'https://profjero-sms-api-prod.amoakob947.workers.dev/public/data/bundles'
const PUSH_PAGE = 20 // well under the free plan's 50 subrequests and 10 ms CPU per invocation

async function limited(rl: Env['LOGIN_RL'], key: string) {
  if (!rl) return false
  try {
    const { success } = await rl.limit({ key })
    return !success
  } catch {
    return false
  }
}

const cloudinaryReady = (env: Env) => !!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET)
const vapid = (env: Env): VapidConfig | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'https://cctu.pages.dev' }
    : null

/** Call a Supabase RPC, either as the signed-in user (token) or anonymously. */
async function rpc<T>(env: Env, fn: string, args: Record<string, unknown>, token?: string): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token ?? env.SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  })
  const data = (await res.json().catch(() => null)) as T
  return { ok: res.ok, status: res.status, data }
}

const dbError = (data: unknown, fallback: string) => {
  const msg = (data as { message?: string } | null)?.message
  return msg && msg.length < 200 ? msg : fallback
}

/** Validate a Supabase access token by asking Supabase Auth, then read the caller's role. */
async function getCaller(env: Env, token: string): Promise<{ id: string; role: Role } | null> {
  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  })
  if (!userRes.ok) return null
  const user = (await userRes.json()) as { id?: string }
  if (!user.id) return null
  const role = await rpc<Role | null>(env, 'my_role', {}, token)
  return { id: user.id, role: (role.ok && role.data) || 'student' }
}

async function requireCaller(req: Request, env: Env) {
  const token = bearer(req)
  const caller = token ? await getCaller(env, token) : null
  return caller && token ? { ...caller, token } : null
}

async function studentLogin(req: Request, env: Env) {
  if (await limited(env.LOGIN_RL, `login:${clientIp(req)}`)) {
    return json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' }, 429)
  }
  const body = await readJson<{ studentId?: unknown; password?: unknown }>(req)
  if (!body || !isValidStudentId(body.studentId) || !isValidPassword(body.password)) {
    return json({ error: 'Enter a valid Student ID (8–12 digits) and password.' }, 400)
  }
  const fail = () => json({ error: 'Invalid Student ID or password.' }, 401)

  const lookup = await rpc<string | null>(env, 'worker_login_email', { p_student_id: body.studentId.trim(), p_key: env.WORKER_DB_KEY })
  if (!lookup.ok) return json({ error: 'Sign-in is temporarily unavailable.' }, 503)
  const email = lookup.data
  if (!email) return fail()

  const tok = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: body.password }),
  })
  const data = (await tok.json().catch(() => ({}))) as Record<string, unknown>
  if (!tok.ok) {
    const msg = String(data.error_description ?? data.msg ?? data.message ?? '')
    if (/confirm/i.test(msg)) return json({ error: 'Please confirm your email address first (check your inbox).' }, 403)
    return fail()
  }
  // Return only what supabase-js needs for setSession()
  return json({ access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in })
}

async function signUpload(req: Request, env: Env) {
  if (!cloudinaryReady(env)) {
    return json({ error: 'Media uploads are not configured yet. Ask the developer to add the Cloudinary secrets.' }, 503)
  }
  const caller = await requireCaller(req, env)
  if (!caller) return json({ error: 'Sign in required' }, 401)
  if (await limited(env.API_RL, `sign:${caller.id}`)) return json({ error: 'Too many uploads. Slow down a little.' }, 429)

  const body = await readJson<{ folder?: string; kind?: string }>(req)
  const folder = body?.folder ?? ''
  const kind = body?.kind === 'raw' ? 'raw' : 'image'
  const minRole = UPLOAD_FOLDERS[folder]
  if (!minRole) return json({ error: 'Unknown upload folder' }, 400)
  if (!roleAtLeast(caller.role, minRole)) return json({ error: 'Not allowed' }, 403)
  if (kind === 'raw' && !roleAtLeast(caller.role, 'admin')) return json({ error: 'Not allowed' }, 403)
  const isPrivate = PRIVATE_FOLDERS.has(folder)
  if (isPrivate && kind === 'raw') return json({ error: 'Not allowed' }, 403)

  const timestamp = Math.floor(Date.now() / 1000)
  // Full user id in the path: uploads can be found (and deleted) per person.
  const params: Record<string, string | number> = {
    allowed_formats: kind === 'raw' ? DOC_FORMATS : IMAGE_FORMATS,
    folder: `cctu/${folder}/${caller.id}`,
    timestamp,
  }
  if (isPrivate) params.type = 'authenticated'
  const signature = await cloudinarySignature(params, env.CLOUDINARY_API_SECRET!)
  return json({
    ...params,
    fields: { ...params, signature, api_key: env.CLOUDINARY_API_KEY },
    signature,
    api_key: env.CLOUDINARY_API_KEY,
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    resource_type: kind,
    upload_url: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${kind}/upload`,
  })
}

/** Admins only: a signed link to a student's private ID photo (never stored or listed publicly). */
async function verificationPhoto(req: Request, env: Env, url: URL) {
  const caller = await requireCaller(req, env)
  if (!caller || !roleAtLeast(caller.role, 'admin')) return json({ error: 'Not allowed' }, 403)
  if (!cloudinaryReady(env)) return json({ error: 'Media is not configured' }, 503)
  const user = url.searchParams.get('user') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(user)) return json({ error: 'Invalid user' }, 400)
  const r = await rpc<{ public_id: string; format: string }[]>(env, 'admin_verification_photo', { p_user: user }, caller.token)
  if (!r.ok) return json({ error: 'Not allowed' }, 403)
  const row = r.data?.[0]
  if (!row) return json({ error: 'No photo uploaded' }, 404)
  return json({ url: await cloudinarySignedUrl(env.CLOUDINARY_CLOUD_NAME!, env.CLOUDINARY_API_SECRET!, row.public_id, row.format) })
}

async function reportCard(req: Request, env: Env) {
  const ip = clientIp(req)
  if (await limited(env.API_RL, `card-report:${ip}`)) return json({ error: 'Too many reports. Please wait a minute.' }, 429)
  const body = await readJson<{ code?: unknown; reason?: unknown }>(req)
  const code = typeof body?.code === 'string' ? body.code : ''
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(code) || reason.length < 3 || reason.length > 300) {
    return json({ error: 'Please describe the problem (3–300 characters).' }, 400)
  }
  const token = bearer(req)
  const caller = token ? await getCaller(env, token) : null
  // keyed hash: lets us stop repeat reports from one source without storing IPs
  const source = (await sha256Hex(`${caller?.id ?? ip}|${env.WORKER_DB_KEY}`)).slice(0, 40)
  const r = await rpc<string>(env, 'worker_report_card', {
    p_key: env.WORKER_DB_KEY, p_code: code, p_reason: reason, p_source: source, p_reporter: caller?.id ?? null,
  })
  if (!r.ok) return json({ error: 'Could not send the report. Please try again.' }, 502)
  if (r.data === 'not_found') return json({ error: 'Card not found' }, 404)
  return json({ ok: true })
}

async function deleteCloudinaryPrefix(env: Env, resourceType: 'image' | 'raw', type: 'upload' | 'authenticated', prefix: string) {
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/resources/${resourceType}/${type}?prefix=${encodeURIComponent(prefix)}`,
    { method: 'DELETE', headers: { Authorization: 'Basic ' + btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`) } },
  )
  return res.ok || res.status === 404
}

async function deleteAccount(req: Request, env: Env) {
  const caller = await requireCaller(req, env)
  if (!caller) return json({ error: 'Sign in required' }, 401)
  if (await limited(env.API_RL, `delete:${caller.id}`)) return json({ error: 'Please wait a moment and try again.' }, 429)
  const body = await readJson<{ confirm?: unknown }>(req)
  if (body?.confirm !== 'DELETE') return json({ error: 'Type DELETE to confirm' }, 400)

  // 1) the person's own uploads on Cloudinary
  if (cloudinaryReady(env)) {
    const jobs = [
      ...PERSONAL_FOLDERS.map((f) => deleteCloudinaryPrefix(env, 'image', 'upload', `cctu/${f}/${caller.id}/`)),
      deleteCloudinaryPrefix(env, 'image', 'authenticated', `cctu/verification/${caller.id}/`),
    ]
    const results = await Promise.all(jobs)
    if (results.some((ok) => !ok)) return json({ error: 'Could not remove your photos right now. Nothing was deleted; please try again.' }, 502)
  }
  // 2) the account and everything that belongs to it (cascades in the database)
  const r = await rpc<null>(env, 'delete_my_account', { p_confirm: 'DELETE' }, caller.token)
  if (!r.ok) return json({ error: dbError(r.data, 'Could not delete the account') }, r.status === 400 ? 400 : 409)
  return json({ ok: true })
}

function pushPayload(title: string, body: string, link: string | null, tag?: string) {
  return { title, body, link: link && isAppPath(link) ? link : '/home', tag, icon: '/images/icon-192.png', badge: '/images/badge-72.png' }
}

async function pushKey(env: Env) {
  const v = vapid(env)
  if (!v) return json({ error: 'Push notifications are not configured yet.' }, 503)
  return json({ publicKey: v.publicKey }, 200, { 'Cache-Control': 'public, max-age=3600' })
}

interface Target { id: string; endpoint: string; p256dh: string; auth: string }

/** Sends one page of an admin broadcast; the admin page calls it until `done`. */
async function pushBroadcast(req: Request, env: Env) {
  const v = vapid(env)
  if (!v) return json({ error: 'Push notifications are not configured yet.' }, 503)
  const caller = await requireCaller(req, env)
  if (!caller || !roleAtLeast(caller.role, 'admin')) return json({ error: 'Not allowed' }, 403)
  if (await limited(env.API_RL, `push:${caller.id}`)) return json({ error: 'Too many requests. Please wait a minute.' }, 429)
  const body = await readJson<{ title?: unknown; body?: unknown; link?: unknown; broadcast?: unknown; after?: unknown }>(req)
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : ''
  const text = typeof body?.body === 'string' ? body.body.trim().slice(0, 300) : ''
  const link = typeof body?.link === 'string' && body.link ? body.link : null
  if (title.length < 2) return json({ error: 'A title is required' }, 400)
  if (link && !isAppPath(link)) return json({ error: 'Link must be a path inside the app, like /events' }, 400)

  let broadcast = typeof body?.broadcast === 'number' ? body.broadcast : null
  if (broadcast === null) {
    const start = await rpc<number>(env, 'admin_start_push_broadcast', { p_title: title, p_body: text, p_link: link }, caller.token)
    if (!start.ok) return json({ error: dbError(start.data, 'Could not start the broadcast') }, 429)
    broadcast = start.data
  }
  const after = typeof body?.after === 'string' && /^[0-9a-f-]{36}$/.test(body.after) ? body.after : null
  const page = await rpc<Target[]>(env, 'admin_push_targets', { p_broadcast: broadcast, p_after: after, p_limit: PUSH_PAGE }, caller.token)
  if (!page.ok) return json({ error: dbError(page.data, 'Could not load subscribers') }, 403)
  const targets = page.data ?? []

  const batch = newBatch()
  const message = pushPayload(title, text, link, `broadcast-${broadcast}`)
  const outcomes: PushOutcome[] = []
  for (const t of targets) outcomes.push(await sendPush(t, message, v, batch))
  const ok = targets.filter((_, i) => outcomes[i] === 'ok').map((t) => t.endpoint)
  const gone = targets.filter((_, i) => outcomes[i] === 'gone').map((t) => t.endpoint)
  const failed = outcomes.filter((o) => o === 'error').length
  if (targets.length) {
    await rpc(env, 'admin_push_progress', { p_broadcast: broadcast, p_sent: ok.length, p_failed: failed, p_gone: gone, p_ok: ok }, caller.token)
  }
  return json({
    broadcast,
    sent: ok.length,
    failed,
    removed: gone.length,
    next: targets.length === PUSH_PAGE ? targets[targets.length - 1].id : null,
    done: targets.length < PUSH_PAGE,
  })
}

interface Queued { outbox_id: number; endpoint: string; p256dh: string; auth: string; title: string; body: string; link: string | null; category: string }

/** Cron: deliver queued personal pushes (comments, replies, reminders...). */
export async function deliverOutbox(env: Env) {
  const v = vapid(env)
  if (!v || !env.WORKER_DB_KEY) return { sent: 0 }
  const claim = await rpc<Queued[]>(env, 'worker_claim_push', { p_key: env.WORKER_DB_KEY, p_max: PUSH_PAGE })
  if (!claim.ok || !claim.data?.length) return { sent: 0 }
  const batch = newBatch()
  const rows = claim.data
  const outcomes: PushOutcome[] = []
  for (const r of rows) outcomes.push(await sendPush(r, pushPayload(r.title, r.body, r.link, `${r.category}-${r.outbox_id}`), v, batch))
  const ok = rows.filter((_, i) => outcomes[i] === 'ok').map((r) => r.endpoint)
  const gone = rows.filter((_, i) => outcomes[i] === 'gone').map((r) => r.endpoint)
  await rpc(env, 'worker_push_result', { p_key: env.WORKER_DB_KEY, p_ok: ok, p_gone: gone })
  return { sent: ok.length, removed: gone.length }
}

async function devUsage(req: Request, env: Env) {
  const caller = await requireCaller(req, env)
  if (!caller || caller.role !== 'super_admin') return json({ error: 'Not allowed' }, 403)
  const out: Record<string, unknown> = { worker_version: VERSION, cloudinary_configured: false, push_configured: !!vapid(env) }
  if (cloudinaryReady(env)) {
    out.cloudinary_configured = true
    const res = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/usage`, {
      headers: { Authorization: 'Basic ' + btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`) },
    })
    if (res.ok) {
      const u = (await res.json()) as Record<string, any>
      out.cloudinary = {
        plan: u.plan,
        credits: u.credits,
        storage: u.storage,
        bandwidth: u.bandwidth,
        transformations: u.transformations,
        resources: u.resources,
        last_updated: u.last_updated,
      }
    } else {
      out.cloudinary_error = `Cloudinary responded ${res.status}`
    }
  }
  return json(out)
}

async function connectBundles() {
  const cache = (caches as unknown as { default: Cache }).default
  const key = new Request('https://cctu-cache.internal/connect/bundles')
  const hit = await cache.match(key)
  if (hit) return new Response(hit.body, hit)
  let upstream: unknown
  try {
    const r = await fetch(CONNECT_BUNDLES, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
    if (!r.ok) return json({ error: 'Bundles are unavailable right now' }, 502)
    upstream = await r.json()
  } catch {
    return json({ error: 'Bundles are unavailable right now' }, 502)
  }
  const res = json(sanitizeBundles(upstream), 200, { 'Cache-Control': 'public, max-age=300' })
  await cache.put(key, res.clone())
  return res
}

async function health(env: Env) {
  const started = Date.now()
  let supabase = 'down'
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/health`, { headers: { apikey: env.SUPABASE_ANON_KEY } })
    supabase = r.ok ? 'ok' : `status ${r.status}`
  } catch {
    supabase = 'unreachable'
  }
  return json({
    ok: supabase === 'ok',
    version: VERSION,
    supabase,
    supabase_latency_ms: Date.now() - started,
    cloudinary_configured: cloudinaryReady(env),
    push_configured: !!vapid(env),
    rate_limiting: !!env.LOGIN_RL,
    time: new Date().toISOString(),
  })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const cors = corsHeaders(req.headers.get('origin'), env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    let res: Response
    try {
      const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`
      switch (route) {
        case 'GET /api/health':
          res = await health(env)
          break
        case 'POST /api/auth/student-login':
          res = await studentLogin(req, env)
          break
        case 'POST /api/media/sign':
          res = await signUpload(req, env)
          break
        case 'GET /api/verification/photo':
          res = await verificationPhoto(req, env, url)
          break
        case 'POST /api/cards/report':
          res = await reportCard(req, env)
          break
        case 'POST /api/account/delete':
          res = await deleteAccount(req, env)
          break
        case 'GET /api/push/key':
          res = await pushKey(env)
          break
        case 'POST /api/push/broadcast':
          res = await pushBroadcast(req, env)
          break
        case 'GET /api/dev/usage':
          res = await devUsage(req, env)
          break
        case 'GET /api/connect/bundles':
          res = await connectBundles()
          break
        default:
          res = json({ error: 'Not found' }, 404)
      }
    } catch (err) {
      console.error('unhandled', err)
      res = json({ error: 'Something went wrong' }, 500)
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
    return res
  },

  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(deliverOutbox(env).catch((e) => console.error('push cron', e)))
  },
}
