import { api } from './api'
import { supabase, unwrap } from './supabase'

export const PUSH_CATEGORIES = [
  { key: 'announcements', label: 'SRC announcements', hint: 'News and official notices from the SRC' },
  { key: 'events', label: 'Event reminders', hint: '24 hours before events you are “Going” to' },
  { key: 'voice', label: 'SRC Voice replies', hint: 'When the SRC responds to your submission' },
  { key: 'social', label: 'Comments & likes', hint: 'Activity on your Social Hub posts' },
  { key: 'market', label: 'Marketplace, Lost & Found and hostels', hint: 'Updates on your listings, reports and bookings' },
  { key: 'tasks', label: 'Task & deadline reminders', hint: 'The day before a task is due' },
] as const
export type PushCategory = (typeof PUSH_CATEGORIES)[number]['key']
export type NotifyPrefs = Partial<Record<PushCategory, boolean>>

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function keyToBytes(base64url: string) {
  const b = base64url.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b + '='.repeat((4 - (b.length % 4)) % 4))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const toB64url = (buf: ArrayBuffer | null) => {
  if (!buf) return ''
  let s = ''
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function currentSubscription() {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

/** Ask for permission (only ever from a button tap) and register this device. */
export async function enablePush(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  const { publicKey } = await api.pushKey()
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }))
  unwrap(
    await supabase.rpc('save_push_subscription', {
      p_endpoint: sub.endpoint,
      p_p256dh: toB64url(sub.getKey('p256dh')),
      p_auth: toB64url(sub.getKey('auth')),
      p_user_agent: navigator.userAgent.slice(0, 300),
    }),
  )
  return 'granted'
}

export async function disablePush() {
  const sub = await currentSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}
