import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/lib'

const baseEnv: Env = {
  SUPABASE_URL: 'https://sb.test',
  SUPABASE_ANON_KEY: 'anon-key',
  WORKER_DB_KEY: 'k'.repeat(64),
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: '123',
  CLOUDINARY_API_SECRET: 'shh',
  ALLOWED_ORIGINS: 'https://cctu.pages.dev',
}
const TOKEN = 'eyJ' + 'a'.repeat(60)

type RpcMock = Record<string, { status?: number; body: unknown }>
function mockSupabase(opts: { email?: string | null; tokenOk?: boolean; role?: string; userOk?: boolean; rpc?: RpcMock; cloudinaryOk?: boolean } = {}) {
  const calls: { url: string; body?: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, body: init?.body as string })
    if (url.endsWith('/rest/v1/rpc/worker_login_email')) return new Response(JSON.stringify(opts.email ?? null))
    if (url.includes('/auth/v1/token')) {
      return opts.tokenOk
        ? new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, user: { email: 'secret@x' } }))
        : new Response(JSON.stringify({ error_description: 'Invalid login credentials' }), { status: 400 })
    }
    if (url.endsWith('/auth/v1/user')) {
      return opts.userOk === false ? new Response('{}', { status: 401 }) : new Response(JSON.stringify({ id: 'user-1234-5678' }))
    }
    if (url.endsWith('/rest/v1/rpc/my_role')) return new Response(JSON.stringify(opts.role ?? 'student'))
    if (url.endsWith('/auth/v1/health')) return new Response('{}')
    const fn = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url)?.[1]
    if (fn && opts.rpc?.[fn]) return new Response(JSON.stringify(opts.rpc[fn].body), { status: opts.rpc[fn].status ?? 200 })
    if (url.startsWith('https://api.cloudinary.com/')) return new Response('{}', { status: opts.cloudinaryOk === false ? 500 : 200 })
    return new Response('not mocked', { status: 500 })
  }))
  return calls
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://cctu.pages.dev${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...headers },
  })

afterEach(() => vi.unstubAllGlobals())

describe('POST /api/auth/student-login', () => {
  it('rejects malformed input without touching Supabase', async () => {
    const calls = mockSupabase()
    const res = await worker.fetch(post('/api/auth/student-login', { studentId: "x'--", password: '1' }), baseEnv)
    expect(res.status).toBe(400)
    expect(calls.length).toBe(0)
  })
  it('returns a generic error for unknown student IDs (no enumeration)', async () => {
    mockSupabase({ email: null })
    const res = await worker.fetch(post('/api/auth/student-login', { studentId: '05210001', password: 'secret123' }), baseEnv)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Invalid Student ID or password.' })
  })
  it('returns the same generic error for a wrong password', async () => {
    mockSupabase({ email: 'a@cctu.edu.gh', tokenOk: false })
    const res = await worker.fetch(post('/api/auth/student-login', { studentId: '05210001', password: 'wrongpass' }), baseEnv)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Invalid Student ID or password.' })
  })
  it('returns only session tokens on success (never the email)', async () => {
    const calls = mockSupabase({ email: 'a@cctu.edu.gh', tokenOk: true })
    const res = await worker.fetch(post('/api/auth/student-login', { studentId: '05210001', password: 'secret123' }), baseEnv)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 })
    expect(JSON.stringify(body)).not.toContain('@')
    expect(calls[0].body).toContain(baseEnv.WORKER_DB_KEY) // key only goes to Supabase
  })
  it('honours the rate limiter', async () => {
    mockSupabase()
    const env = { ...baseEnv, LOGIN_RL: { limit: async () => ({ success: false }) } }
    const res = await worker.fetch(post('/api/auth/student-login', { studentId: '05210001', password: 'secret123' }), env)
    expect(res.status).toBe(429)
  })
})

describe('POST /api/media/sign', () => {
  it('requires a bearer token', async () => {
    mockSupabase()
    const res = await worker.fetch(post('/api/media/sign', { folder: 'posts' }), baseEnv)
    expect(res.status).toBe(401)
  })
  it('rejects invalid sessions', async () => {
    mockSupabase({ userOk: false })
    const res = await worker.fetch(post('/api/media/sign', { folder: 'posts' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(res.status).toBe(401)
  })
  it('lets students sign post uploads, scoped to their own folder', async () => {
    mockSupabase({ role: 'student' })
    const res = await worker.fetch(post('/api/media/sign', { folder: 'posts' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(res.status).toBe(200)
    const b = (await res.json()) as Record<string, string>
    expect(b.folder).toBe('cctu/posts/user-1234-5678')
    expect(b.signature).toMatch(/^[0-9a-f]{40}$/)
    expect(JSON.stringify(b)).not.toContain('shh') // secret never leaves the worker
  })
  it('blocks students from admin folders and raw documents', async () => {
    mockSupabase({ role: 'student' })
    const a = await worker.fetch(post('/api/media/sign', { folder: 'documents' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(a.status).toBe(403)
    const b = await worker.fetch(post('/api/media/sign', { folder: 'posts', kind: 'raw' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(b.status).toBe(403)
  })
  it('lets admins sign document uploads', async () => {
    mockSupabase({ role: 'admin' })
    const res = await worker.fetch(post('/api/media/sign', { folder: 'documents', kind: 'raw' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(res.status).toBe(200)
    expect(((await res.json()) as Record<string, string>).resource_type).toBe('raw')
  })
  it('rejects unknown folders (path traversal)', async () => {
    mockSupabase({ role: 'super_admin' })
    const res = await worker.fetch(post('/api/media/sign', { folder: '../secrets' }, { authorization: `Bearer ${TOKEN}` }), baseEnv)
    expect(res.status).toBe(400)
  })
  it('reports when Cloudinary is not configured', async () => {
    mockSupabase()
    const env = { ...baseEnv, CLOUDINARY_API_SECRET: undefined }
    const res = await worker.fetch(post('/api/media/sign', { folder: 'posts' }, { authorization: `Bearer ${TOKEN}` }), env)
    expect(res.status).toBe(503)
  })
})

describe('misc routes', () => {
  it('health reports config without leaking secrets', async () => {
    mockSupabase()
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/health'), baseEnv)
    const body = await res.text()
    expect(res.status).toBe(200)
    expect(body).not.toContain('shh')
    expect(body).not.toContain(baseEnv.WORKER_DB_KEY)
  })
  it('dev usage is super-admin only', async () => {
    mockSupabase({ role: 'admin' })
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/dev/usage', { headers: { authorization: `Bearer ${TOKEN}` } }), baseEnv)
    expect(res.status).toBe(403)
  })
  it('unknown routes 404 and CORS is restricted', async () => {
    mockSupabase()
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/nope', { headers: { origin: 'https://evil.example' } }), baseEnv)
    expect(res.status).toBe(404)
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })
})

const auth = { authorization: `Bearer ${TOKEN}` }

describe('private verification photos', () => {
  it('lets students sign uploads only as private (authenticated) assets', async () => {
    mockSupabase({ role: 'student' })
    const res = await worker.fetch(post('/api/media/sign', { folder: 'verification' }, auth), baseEnv)
    const b = (await res.json()) as { type: string; fields: Record<string, string> }
    expect(res.status).toBe(200)
    expect(b.type).toBe('authenticated')
    expect(b.fields.type).toBe('authenticated') // signed together with the other params
  })
  it('only admins can open an ID photo', async () => {
    mockSupabase({ role: 'student' })
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/verification/photo?user=00000000-0000-0000-0000-000000000001', { headers: auth }), baseEnv)
    expect(res.status).toBe(403)
  })
  it('admins get a signed, private delivery link', async () => {
    mockSupabase({ role: 'admin', rpc: { admin_verification_photo: { body: [{ public_id: 'cctu/verification/u/a1', format: 'jpg' }] } } })
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/verification/photo?user=00000000-0000-0000-0000-000000000001', { headers: auth }), baseEnv)
    expect(res.status).toBe(200)
    expect(((await res.json()) as { url: string }).url).toContain('/image/authenticated/s--')
  })
})

describe('POST /api/cards/report', () => {
  it('validates input before reaching the database', async () => {
    const calls = mockSupabase()
    const res = await worker.fetch(post('/api/cards/report', { code: 'short', reason: 'x' }), baseEnv)
    expect(res.status).toBe(400)
    expect(calls.length).toBe(0)
  })
  it('accepts anonymous reports and never sends the raw IP to the database', async () => {
    const calls = mockSupabase({ rpc: { worker_report_card: { body: 'ok' } } })
    const req = new Request('https://cctu.pages.dev/api/cards/report', {
      method: 'POST', body: JSON.stringify({ code: 'A'.repeat(24), reason: 'Fake card' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    })
    const res = await worker.fetch(req, baseEnv)
    expect(res.status).toBe(200)
    expect(calls.some((c) => c.body?.includes('203.0.113.9'))).toBe(false)
  })
  it('is rate limited per IP', async () => {
    mockSupabase()
    const env = { ...baseEnv, API_RL: { limit: async () => ({ success: false }) } }
    const res = await worker.fetch(post('/api/cards/report', { code: 'A'.repeat(24), reason: 'Fake card' }), env)
    expect(res.status).toBe(429)
  })
})

describe('POST /api/account/delete', () => {
  it('requires sign-in and an explicit confirmation', async () => {
    mockSupabase()
    expect((await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }), baseEnv)).status).toBe(401)
    expect((await worker.fetch(post('/api/account/delete', { confirm: 'yes' }, auth), baseEnv)).status).toBe(400)
  })
  it('removes Cloudinary uploads under the user folder, then the account', async () => {
    const calls = mockSupabase({ rpc: { delete_my_account: { body: null } } })
    const res = await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, auth), baseEnv)
    expect(res.status).toBe(200)
    const cloud = calls.filter((c) => c.url.startsWith('https://api.cloudinary.com/'))
    expect(cloud.length).toBe(5)
    expect(cloud.every((c) => decodeURIComponent(c.url).includes('/user-1234-5678/'))).toBe(true)
    expect(calls[calls.length - 1].url).toContain('/rpc/delete_my_account')
  })
  it('does not delete the account when Cloudinary clean-up fails', async () => {
    const calls = mockSupabase({ cloudinaryOk: false })
    const res = await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, auth), baseEnv)
    expect(res.status).toBe(502)
    expect(calls.some((c) => c.url.includes('delete_my_account'))).toBe(false)
  })
})

describe('push', () => {
  it('reports when VAPID keys are missing', async () => {
    mockSupabase()
    expect((await worker.fetch(new Request('https://cctu.pages.dev/api/push/key'), baseEnv)).status).toBe(503)
  })
  it('serves the public key only', async () => {
    mockSupabase()
    const env = { ...baseEnv, VAPID_PUBLIC_KEY: 'pub-key', VAPID_PRIVATE_KEY: 'priv-key' }
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/push/key'), env)
    const text = await res.text()
    expect(text).toContain('pub-key')
    expect(text).not.toContain('priv-key')
  })
  it('broadcasts are admin only and links must stay inside the app', async () => {
    const env = { ...baseEnv, VAPID_PUBLIC_KEY: 'pub-key', VAPID_PRIVATE_KEY: 'priv-key' }
    mockSupabase({ role: 'student' })
    expect((await worker.fetch(post('/api/push/broadcast', { title: 'Hi' }, auth), env)).status).toBe(403)
    mockSupabase({ role: 'admin' })
    expect((await worker.fetch(post('/api/push/broadcast', { title: 'Hi', link: 'https://evil.com' }, auth), env)).status).toBe(400)
  })
  it('surfaces the database rate limit on broadcasts', async () => {
    const env = { ...baseEnv, VAPID_PUBLIC_KEY: 'pub-key', VAPID_PRIVATE_KEY: 'priv-key' }
    mockSupabase({ role: 'admin', rpc: { admin_start_push_broadcast: { status: 400, body: { message: 'Push limit reached: at most 5 broadcasts per hour.' } } } })
    const res = await worker.fetch(post('/api/push/broadcast', { title: 'Hi there' }, auth), env)
    expect(res.status).toBe(429)
    expect(((await res.json()) as { error: string }).error).toContain('Push limit')
  })
})
