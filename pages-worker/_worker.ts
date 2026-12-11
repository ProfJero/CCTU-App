/**
 * Pages "advanced mode" entry for cctu.pages.dev.
 * _routes.json limits this to /api/*, so static assets are served directly by
 * Pages (free, unmetered) and only API calls are forwarded to the separate
 * `cctu-api` Worker through the service binding `API`.
 */
interface PagesEnv {
  API: { fetch: (req: Request) => Promise<Response> }
  ASSETS: { fetch: (req: Request) => Promise<Response> }
}

export default {
  async fetch(req: Request, env: PagesEnv): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/api/')) {
      if (!env.API) return new Response(JSON.stringify({ error: 'API binding missing' }), { status: 502 })
      return env.API.fetch(req)
    }
    return env.ASSETS.fetch(req)
  },
}
