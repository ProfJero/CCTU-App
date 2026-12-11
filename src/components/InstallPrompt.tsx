import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { dismissedRecently, rememberDismissal, useInstall } from '../lib/pwa'
import { track } from '../lib/track'
import { Icon, Modal } from './ui'

const VIEWS_KEY = 'cctu.pageViews'
/** Counted by the router (App.tsx) for this browser session. */
export function countPageView() {
  try { sessionStorage.setItem(VIEWS_KEY, String(pageViews() + 1)) } catch { /* private mode */ }
  window.dispatchEvent(new Event('cctu:navigate'))
}
function pageViews() {
  try { return Number(sessionStorage.getItem(VIEWS_KEY) ?? 0) } catch { return 0 }
}
const SHOW_AFTER_VIEWS = 2
const SHOW_AFTER_MS = 30_000
const NEW_ACCOUNT_MS = 10 * 60_000

/** Branded "install the app" card: native prompt on Android/Chrome/Edge, a guide on iPhone/iPad. */
export function InstallPrompt() {
  const { profile } = useAuth()
  const { canPrompt, ios, installed, prompt } = useInstall()
  const [ready, setReady] = useState(false)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    const check = () => { if (pageViews() >= SHOW_AFTER_VIEWS) setReady(true) }
    check()
    const t = setTimeout(() => setReady(true), SHOW_AFTER_MS)
    window.addEventListener('cctu:navigate', check)
    return () => { clearTimeout(t); window.removeEventListener('cctu:navigate', check) }
  }, [])

  const brandNew = !!profile && Date.now() - new Date(profile.created_at).getTime() < NEW_ACCOUNT_MS
  if (installed || closed || !ready || brandNew || (!canPrompt && !ios) || dismissedRecently()) return null

  const dismiss = () => { rememberDismissal(); setClosed(true) }
  return (
    <div role="dialog" aria-label="Install the CCTU SRC app" className="no-print fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[55] mx-auto max-w-md rounded-3xl border border-primary/10 bg-white p-4 shadow-2xl animate-rise lg:bottom-6 lg:left-auto lg:right-6">
      <div className="flex gap-3">
        <img src="/images/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-2xl bg-primary-container p-1" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-primary">Get the CCTU SRC app</p>
          {ios ? (
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Tap <Icon name="ios_share" className="mx-0.5 align-[-2px] text-sm text-primary" /> <b>Share</b>, then <b>Add to Home Screen</b>. It opens full screen and can send you notifications.
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-on-surface-variant">Open it from your home screen, use it offline and get notifications. It takes no storage space to speak of.</p>
          )}
        </div>
        <button onClick={dismiss} aria-label="Not now" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-outline hover:bg-surface-container-low"><Icon name="close" className="text-base" /></button>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={dismiss} className="btn-outline !py-2 text-xs">Not now</button>
        {!ios && (
          <button
            className="btn-navy !py-2 text-xs"
            onClick={async () => {
              const r = await prompt()
              track(r === 'accepted' ? 'install' : 'install_dismissed')
              if (r !== 'accepted') dismiss()
              else setClosed(true)
            }}
          >
            <Icon name="install" className="text-sm" /> Install
          </button>
        )}
      </div>
    </div>
  )
}

/** "Install app" entry that is always available (More sheet, Profile, Settings). */
export function InstallSheetItem({ onDone, className = 'btn-outline w-full' }: { onDone?: () => void; className?: string }) {
  const { canPrompt, ios, installed, prompt } = useInstall()
  const [guide, setGuide] = useState(false)
  if (installed) return null
  return (
    <>
      <button
        className={className}
        onClick={async () => {
          if (canPrompt) {
            await prompt()
            onDone?.()
          } else setGuide(true)
        }}
      >
        <Icon name="install" className="text-base" /> Install app
      </button>
      <Modal open={guide} onClose={() => setGuide(false)} title="Install the app">
        <InstallGuide ios={ios} />
      </Modal>
    </>
  )
}

export function InstallGuide({ ios }: { ios: boolean }) {
  const steps = ios
    ? ['Open cctu.pages.dev in Safari.', 'Tap the Share button at the bottom (the square with an arrow).', 'Scroll and tap “Add to Home Screen”, then “Add”.']
    : ['Open cctu.pages.dev in Chrome or Edge.', 'Open the browser menu (⋮ or …).', 'Tap “Install app” or “Add to Home screen”.']
  return (
    <ol className="space-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={s} className="flex gap-3 rounded-xl bg-surface-container-low p-3">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-container text-xs font-bold text-white">{i + 1}</span>
          <span>{s}{ios && i === 1 && <Icon name="ios_share" className="ml-1 align-[-2px] text-base text-primary" />}</span>
        </li>
      ))}
    </ol>
  )
}
