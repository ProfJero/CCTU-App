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

export const api = {
  health: () => call<Record<string, unknown>>('/health'),
  studentLogin: (studentId: string, password: string) =>
    call<{ access_token: string; refresh_token: string }>('/auth/student-login', {
      method: 'POST',
      body: JSON.stringify({ studentId, password }),
    }),
  signUpload: (folder: string, kind: 'image' | 'raw' = 'image') =>
    call<{
      signature: string; timestamp: number; api_key: string; folder: string
      allowed_formats: string; upload_url: string; cloud_name: string
    }>('/media/sign', { method: 'POST', body: JSON.stringify({ folder, kind }) }, true),
  devUsage: () => call<Record<string, any>>('/dev/usage', {}, true),
}
