import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { InstallGuide, InstallSheetItem } from '../components/InstallPrompt'
import { Icon, Modal, PageHeader, Spinner, useToast } from '../components/ui'
import { api } from '../lib/api'
import { isStandalone, needsInstallForPush, useInstall } from '../lib/pwa'
import { currentSubscription, disablePush, enablePush, PUSH_CATEGORIES, pushSupported, type NotifyPrefs } from '../lib/push'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PasswordForm } from './Profile'

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader icon="settings" title="Settings" subtitle="Notifications, the app, your password and your account." />
      <NotificationSettings />
      <AppSection />
      <PasswordForm />
      <DeleteAccount />
      <p className="text-center text-xs"><Link to="/guidelines#privacy" className="font-semibold text-primary underline">Privacy notice</Link></p>
    </div>
  )
}

function Switch({ id, checked, onChange, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40 ${checked ? 'bg-primary-container' : 'bg-outline-variant'}`}
    >
      <span aria-hidden="true" className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
    </button>
  )
}

function NotificationSettings() {
  const { profile, refreshProfile } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [iosGuide, setIosGuide] = useState(false)
  const device = useQuery({ queryKey: ['push-device'], staleTime: Infinity, queryFn: async () => !!(await currentSubscription()) })
  const prefs: NotifyPrefs = profile?.notify_prefs ?? {}
  const on = !!device.data
  const blocked = pushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'denied'

  async function turnOn() {
    if (needsInstallForPush()) return setIosGuide(true)
    setBusy(true)
    try {
      const r = await enablePush()
      if (r === 'denied') toast('Notifications are blocked. Allow them for cctu.pages.dev in your browser settings.', true)
      else if (r === 'unsupported') toast('This browser can’t receive notifications.', true)
      else toast('Notifications are on for this device')
    } catch (e) {
      toast(friendlyError(e), true)
    } finally {
      setBusy(false)
      void qc.invalidateQueries({ queryKey: ['push-device'] })
    }
  }
  async function turnOff() {
    setBusy(true)
    try {
      await disablePush()
      toast('Notifications are off for this device')
    } catch (e) {
      toast(friendlyError(e), true)
    } finally {
      setBusy(false)
      void qc.invalidateQueries({ queryKey: ['push-device'] })
    }
  }
  async function setPref(key: string, value: boolean) {
    if (!profile) return
    try {
      unwrap(await supabase.from('profiles').update({ notify_prefs: { ...prefs, [key]: value } }).eq('id', profile.id))
      await refreshProfile()
    } catch (e) {
      toast(friendlyError(e), true)
    }
  }

  return (
    <section className="card p-5" id="notifications">
      <h2 className="section-title"><Icon name="notifications" /> Notifications</h2>
      {!on ? (
        <div className="mt-3 rounded-2xl bg-surface-container-low p-4 text-sm">
          <p className="font-bold text-primary">Never miss what matters</p>
          <p className="mt-1 text-on-surface-variant">Get a notification on this device for SRC announcements, a reminder the day before events you’re going to, replies to your SRC Voice submissions and activity on your posts. You choose which ones below, and you can turn them off at any time.</p>
          {!pushSupported() && !needsInstallForPush() ? (
            <p className="mt-3 text-xs text-outline">This browser can’t receive notifications. Try Chrome, Edge or Firefox, or install the app.</p>
          ) : blocked ? (
            <p className="mt-3 text-xs text-error">Notifications are blocked for this site. Allow them in your browser’s site settings, then come back here.</p>
          ) : (
            <button className="btn-navy mt-3" onClick={turnOn} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <><Icon name="notifications_active" className="text-base" /> Turn on notifications</>}</button>
          )}
          {needsInstallForPush() && <p className="mt-2 text-[11px] text-outline">On iPhone and iPad (iOS 16.4 or later), add the app to your Home Screen first. Notifications work from there.</p>}
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-green-50 p-3 text-sm">
          <span className="flex items-center gap-2 font-semibold text-green-800"><Icon name="check_circle" className="text-base" /> On for this device</span>
          <button className="btn-ghost !py-1 text-xs" onClick={turnOff} disabled={busy}>Turn off</button>
        </div>
      )}
      <ul className="mt-4 divide-y divide-outline-variant/40">
        {PUSH_CATEGORIES.map((c) => (
          <li key={c.key} className="flex items-center gap-3 py-3">
            <label htmlFor={`np-${c.key}`} className="min-w-0 flex-1 cursor-pointer">
              <span className="block text-sm font-semibold text-primary">{c.label}</span>
              <span className="block text-[11px] text-on-surface-variant">{c.hint}</span>
            </label>
            <Switch id={`np-${c.key}`} checked={prefs[c.key] !== false} onChange={(v) => void setPref(c.key, v)} />
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-outline">These choices apply to all your devices. The bell in the app always shows everything.</p>
      <Modal open={iosGuide} onClose={() => setIosGuide(false)} title="Install the app first">
        <p className="mb-3 text-sm text-on-surface-variant">On iPhone and iPad, notifications only work once CCTU SRC is on your Home Screen.</p>
        <InstallGuide ios />
        <p className="mt-3 text-xs text-outline">Then open the app from your Home Screen and come back to Settings.</p>
      </Modal>
    </section>
  )
}

function AppSection() {
  const { installed } = useInstall()
  return (
    <section className="card p-5">
      <h2 className="section-title"><Icon name="install" /> The app</h2>
      {installed || isStandalone() ? (
        <p className="mt-2 text-sm text-on-surface-variant">You’re using the installed app.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-on-surface-variant">Install CCTU SRC to open it from your home screen, use it offline and get notifications.</p>
          <div className="mt-3"><InstallSheetItem className="btn-outline" /></div>
        </>
      )}
    </section>
  )
}

function DeleteAccount() {
  const { profile, signOut } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      await disablePush().catch(() => {})
      await api.deleteAccount()
      toast('Your account has been deleted')
      await signOut().catch(() => {})
      location.assign('/login')
    } catch (e) {
      toast(friendlyError(e), true)
      setBusy(false)
    }
  }
  return (
    <section className="card border-error/30 p-5">
      <h2 className="section-title !text-error"><Icon name="delete" /> Delete my account</h2>
      <p className="mt-2 text-sm text-on-surface-variant">This permanently deletes your account, posts, comments, listings, reports, tasks, SRC card, notifications and uploaded images. It can’t be undone.</p>
      <button className="btn-outline mt-3 !border-error !text-error" onClick={() => setOpen(true)}>Delete my account…</button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Delete your account?">
        <p className="text-sm text-on-surface-variant">Everything linked to <b>{profile?.full_name}</b> will be removed. <Link to="/guidelines#privacy" className="font-semibold text-primary underline">What gets deleted</Link></p>
        <label htmlFor="del-confirm" className="label mt-4">Type DELETE to confirm</label>
        <input id="del-confirm" className="input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <div className="mt-4 flex gap-2">
          <button className="btn-outline flex-1" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          <button className="btn-navy flex-1 !bg-error" disabled={typed !== 'DELETE' || busy} onClick={run}>{busy ? <Spinner className="h-4 w-4" /> : 'Delete forever'}</button>
        </div>
      </Modal>
    </section>
  )
}
