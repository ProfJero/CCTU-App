import { useSyncExternalStore } from 'react'

// "Install the app" support. The browser's beforeinstallprompt event is caught
// as early as possible (this module is imported from main.tsx) so the Install
// button can trigger the native prompt later.
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
let version = 0
const emit = () => {
  version++
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    try { localStorage.setItem(INSTALLED_KEY, '1') } catch { /* private mode */ }
    emit()
  })
}

const INSTALLED_KEY = 'cctu.installed'
const DISMISSED_KEY = 'cctu.installDismissedAt'
export const DISMISS_DAYS = 14

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** iOS 16.4+ supports Web Push, but only for apps added to the Home Screen. */
export const needsInstallForPush = () => isIOS() && !isStandalone()

export function dismissedRecently(now = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY) ?? 0)
    return at > 0 && now - at < DISMISS_DAYS * 86_400_000
  } catch {
    return false
  }
}

export function rememberDismissal(now = Date.now()) {
  try { localStorage.setItem(DISMISSED_KEY, String(now)) } catch { /* private mode */ }
}

export function useInstall() {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version,
    () => version,
  )
  const installed = isStandalone()
  return {
    installed,
    canPrompt: !!deferred && !installed,
    ios: isIOS() && !installed,
    /** Show the native install prompt (Android / Chrome / Edge). */
    async prompt() {
      if (!deferred) return 'unavailable' as const
      const e = deferred
      await e.prompt()
      const { outcome } = await e.userChoice
      deferred = null
      emit()
      return outcome
    },
  }
}
