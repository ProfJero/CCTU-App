import { supabase } from './supabase'

/**
 * Privacy-friendly, free-tier-friendly analytics: one counter increment per
 * metric per browser session (no per-user tracking, no raw event rows).
 */
const seen = new Set<string>()

export function track(metric: string) {
  if (seen.has(metric)) return
  seen.add(metric)
  try {
    const key = `cctu_t_${metric}`
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, '1')
  } catch {
    /* private mode */
  }
  void supabase.rpc('track', { p_metric: metric }).then(() => undefined, () => undefined)
}

let errorsSent = 0
/** Report an unexpected client error to the developer dashboard (max 5 per page load). */
export function reportError(error: unknown, context?: string) {
  if (errorsSent >= 5 || import.meta.env.MODE === 'test') return
  errorsSent++
  const e = error instanceof Error ? error : new Error(String(error))
  void supabase
    .rpc('log_client_error', {
      p_message: (context ? `[${context}] ` : '') + e.message,
      p_stack: e.stack?.slice(0, 2000) ?? null,
      p_url: window.location.pathname,
      p_ua: navigator.userAgent.slice(0, 300),
    })
    .then(() => undefined, () => undefined)
}

export function installGlobalErrorHandlers() {
  window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message, 'window'))
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'promise'))
}
