import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import { sanitizeBundles, type Env } from '../src/lib'

const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'a', WORKER_DB_KEY: 'k'.repeat(64), ALLOWED_ORIGINS: 'https://cctu.pages.dev' } as Env

describe('sanitizeBundles', () => {
  it('keeps only safe, priced bundles and the fields the app shows', () => {
    const out = sanitizeBundles({
      bundles: [
        { id: 'mtn-1gb', network: 'MTN', networkKey: 'MTN', size: '1GB', label: '1GB', sellPriceGhs: 4.8, displayOrder: 1, costPriceGhs: 3.9 },
        { id: 'bad id<script>', network: 'MTN', sellPriceGhs: 2 },
        { id: 'free', network: 'MTN', sellPriceGhs: 0 },
        { id: 'tc-2gb', network: 'Telecel', networkKey: 'TELECEL!', size: '2GB', sellPriceGhs: '9.999' },
        null,
      ],
      networks: ['MTN', 'Telecel'],
      checkoutEnabled: true,
      checkoutMessage: null,
    })
    expect(out.bundles.map((b) => b.id)).toEqual(['mtn-1gb', 'tc-2gb'])
    expect(out.bundles[0]).not.toHaveProperty('costPriceGhs')
    expect(out.bundles[1]).toMatchObject({ networkKey: 'TELECEL', price: 10, label: '2GB' })
    expect(out.networks).toEqual(['MTN', 'TELECEL'])
    expect(out.checkoutEnabled).toBe(true)
  })
  it('survives junk input', () => {
    expect(sanitizeBundles('nope')).toEqual({ bundles: [], networks: [], checkoutEnabled: true, checkoutMessage: null })
    expect(sanitizeBundles({ networks: ['Ghost'], bundles: [] }).networks).toEqual([])
    expect(sanitizeBundles({ checkoutEnabled: false, checkoutMessage: 'Paused' })).toMatchObject({ checkoutEnabled: false, checkoutMessage: 'Paused' })
  })
})

describe('GET /api/connect/bundles', () => {
  afterEach(() => vi.unstubAllGlobals())
  const cacheStore = new Map<string, Response>()
  const cache = { match: vi.fn(async (r: Request) => cacheStore.get(r.url)?.clone()), put: vi.fn(async (r: Request, res: Response) => void cacheStore.set(r.url, res)) }

  it('returns the sanitized list with a cache header and caches it', async () => {
    cacheStore.clear()
    vi.stubGlobal('caches', { default: cache })
    const f = vi.fn(async () => new Response(JSON.stringify({ bundles: [{ id: 'a1', network: 'MTN', sellPriceGhs: 5 }], networks: ['MTN'] })))
    vi.stubGlobal('fetch', f)
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/connect/bundles'), env)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('max-age=300')
    expect((await res.json()).bundles).toHaveLength(1)
    await worker.fetch(new Request('https://cctu.pages.dev/api/connect/bundles'), env)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('answers 502 when ProfJero Connect is down', async () => {
    cacheStore.clear()
    vi.stubGlobal('caches', { default: cache })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    const res = await worker.fetch(new Request('https://cctu.pages.dev/api/connect/bundles'), env)
    expect(res.status).toBe(502)
  })
})
