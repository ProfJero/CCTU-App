/**
 * cctu-api — Cloudflare Worker behind https://cctu.pages.dev/api/*
 * (the Pages project reaches it through a service binding named API).
 *
 * Routes
 *   GET  /api/health              liveness + config check (no secrets)
 *   POST /api/auth/student-login  sign in with Student ID + password
 *   POST /api/media/sign          signed Cloudinary upload parameters
 *   GET  /api/dev/usage           Cloudinary usage for the developer dashboard (super admin)
 */
import {
  type Env,
  type Role,
  DOC_FORMATS,
  IMAGE_FORMATS,
  UPLOAD_FOLDERS,
  bearer,
  clientIp,
  cloudinarySignature,
  corsHeaders,
  isValidPassword,
  isValidStudentId,
  json,
  readJson,
  roleAtLeast,
} from './lib'

const VERSION = '1.0.0'

async function limited(rl: Env['LOGIN_RL'], key: string) {
  if (!rl) return false
  try {
    const { success } = await rl.limit({ key })
    return !success
  } catch {
    return false
  }
}

/** Validate a Supabase access token by asking Supabase Auth, then read the caller's role. */
async function getCaller(env: Env, token: string): Promise<{ id: string; role: Role } | null> {
  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  })
  if (!userRes.ok) return null
  const user = (await userRes.json()) as { id?: string }
  if (!user.id) return null
  const roleRes = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/my_role`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  })
  const role = roleRes.ok ? ((await roleRes.json()) as Role | null) : null
  return { id: user.id, role: role ?? 'student' }
}

async function studentLogin(req: Request, env: Env) {
  if (await limited(env.LOGIN_RL, `login:${clientIp(req)}`)) {
    return json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' }, 429)
  }
  const body = await readJson<{ studentId?: unknown; password?: unknown }>(req)
  if (!body || !isValidStudentId(body.studentId) || !isValidPassword(body.password)) {
    return json({ error: 'Enter a valid Student ID and password.' }, 400)
  }
  const fail = () => json({ error: 'Invalid Student ID or password.' }, 401)

  const lookup = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/worker_login_email`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_student_id: body.studentId.trim(), p_key: env.WORKER_DB_KEY }),
  })
  if (!lookup.ok) return json({ error: 'Sign-in is temporarily unavailable.' }, 503)
  const email = (await lookup.json()) as string | null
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
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return json({ error: 'Media uploads are not configured yet. Ask the developer to add the Cloudinary secrets.' }, 503)
  }
  const token = bearer(req)
  if (!token) return json({ error: 'Sign in required' }, 401)
  const caller = await getCaller(env, token)
  if (!caller) return json({ error: 'Sign in required' }, 401)
  if (await limited(env.API_RL, `sign:${caller.id}`)) return json({ error: 'Too many uploads. Slow down a little.' }, 429)

  const body = await readJson<{ folder?: string; kind?: string }>(req)
  const folder = body?.folder ?? ''
  const kind = body?.kind === 'raw' ? 'raw' : 'image'
  const minRole = UPLOAD_FOLDERS[folder]
  if (!minRole) return json({ error: 'Unknown upload folder' }, 400)
  if (!roleAtLeast(caller.role, minRole)) return json({ error: 'Not allowed' }, 403)
  if (kind === 'raw' && !roleAtLeast(caller.role, 'admin')) return json({ error: 'Not allowed' }, 403)

  const timestamp = Math.floor(Date.now() / 1000)
  const params = {
    allowed_formats: kind === 'raw' ? DOC_FORMATS : IMAGE_FORMATS,
    folder: `cctu/${folder}/${caller.id.slice(0, 8)}`,
    timestamp,
  }
  const signature = await cloudinarySignature(params, env.CLOUDINARY_API_SECRET)
  return json({
    ...params,
    signature,
    api_key: env.CLOUDINARY_API_KEY,
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    resource_type: kind === 'raw' ? 'raw' : 'image',
    upload_url: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${kind === 'raw' ? 'raw' : 'image'}/upload`,
  })
}

async function devUsage(req: Request, env: Env) {
  const token = bearer(req)
  const caller = token ? await getCaller(env, token) : null
  if (!caller || caller.role !== 'super_admin') return json({ error: 'Not allowed' }, 403)
  const out: Record<string, unknown> = { worker_version: VERSION, cloudinary_configured: false }
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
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
    cloudinary_configured: !!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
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
        case 'GET /api/dev/usage':
          res = await devUsage(req, env)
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
}
