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

function mockSupabase(opts: { email?: string | null; tokenOk?: boolean; role?: string; userOk?: boolean } = {}) {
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
    expect(b.folder).toBe('cctu/posts/user-123')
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
