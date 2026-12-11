import { supabase } from './supabase'

const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')

async function call<T>(path: string, init: RequestInit = {}, auth = false): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (auth) {
    const { data } = await supabase.auth.getSession()
    if (data.session) headers.set('Authorization', `Bearer ${data.session.access_token}`)
  }
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`)
  return body as T
}

import type { BundleList } from './connect'

export const api = {
  connectBundles: () => call<BundleList>('/connect/bundles'),
  health: () => call<Record<string, unknown>>('/health'),
  studentLogin: (studentId: string, password: string) =>
    call<{ access_token: string; refresh_token: string }>('/auth/student-login', {
      method: 'POST',
      body: JSON.stringify({ studentId, password }),
    }),
  signUpload: (folder: string, kind: 'image' | 'raw' = 'image') =>
    call<{
      signature: string; timestamp: number; api_key: string; folder: string
      allowed_formats: string; upload_url: string; cloud_name: string; type?: string
      fields: Record<string, string | number>
    }>('/media/sign', { method: 'POST', body: JSON.stringify({ folder, kind }) }, true),
  devUsage: () => call<Record<string, any>>('/dev/usage', {}, true),
  verificationPhoto: (userId: string) => call<{ url: string }>(`/verification/photo?user=${encodeURIComponent(userId)}`, {}, true),
  reportCard: (code: string, reason: string) =>
    call<{ ok: true }>('/cards/report', { method: 'POST', body: JSON.stringify({ code, reason }) }, true),
  deleteAccount: () => call<{ ok: true }>('/account/delete', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }) }, true),
  pushKey: () => call<{ publicKey: string }>('/push/key'),
  pushBroadcast: (body: { title: string; body: string; link: string | null; broadcast?: number; after?: string | null }) =>
    call<{ broadcast: number; sent: number; failed: number; removed: number; next: string | null; done: boolean }>(
      '/push/broadcast', { method: 'POST', body: JSON.stringify(body) }, true),
}
