import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !key) {
  // Surfaced in the UI by the error boundary instead of a blank page
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY')
}

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  // Realtime is intentionally unused to stay well inside free-tier connection limits.
})

/** Turn Postgres / Supabase errors into short, friendly messages. */
export function friendlyError(err: unknown): string {
  const e = err as { message?: string; code?: string } | null
  const msg = e?.message ?? String(err ?? 'Something went wrong')
  if (e?.code === '23505' || /duplicate key/i.test(msg)) {
    if (/student_id/i.test(msg)) return 'That Student ID is already registered.'
    if (/poll_votes/i.test(msg)) return 'You have already voted in this poll.'
    return 'That already exists.'
  }
  if (/Database error saving new user/i.test(msg)) return 'That Student ID or email is already registered.'
  if (/row-level security|permission denied|42501|forbidden/i.test(msg)) return 'You are not allowed to do that.'
  if (/violates check constraint/i.test(msg)) return 'Some of the information is invalid or too long.'
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Network problem. Check your connection and try again.'
  if (/Invalid login credentials/i.test(msg)) return 'Invalid email or password.'
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email address first (check your inbox).'
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.'
  return msg.length > 160 ? msg.slice(0, 160) + '…' : msg
}

/** Throw on Supabase error, return data otherwise. */
export function unwrap<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw res.error
  return res.data
}
