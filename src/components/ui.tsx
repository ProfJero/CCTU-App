import clsx from 'clsx'
import { createPortal } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { avatarUrl } from '../lib/media'
import { iconFor } from './icons'

/**
 * Decorative SVG icon (Font Awesome). Always hidden from screen readers:
 * give the surrounding button or link an aria-label / visible text instead.
 * Size follows the font size (Tailwind text-* classes), like the old icon font.
 */
export function Icon({ name, fill, className }: { name: string; fill?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={clsx('icon', className)}>
      <FontAwesomeIcon icon={iconFor(name, fill)} />
    </span>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={clsx('inline-block h-5 w-5 animate-spin rounded-full border-2 border-primary-container/20 border-t-primary-container', className)}
    />
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-xl bg-surface-container', className)} />
}

export function EmptyState({ icon = 'search_off', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant bg-white/60 px-6 py-10 text-center">
      <Icon name={icon} className="mb-2 text-4xl text-outline" />
      <p className="font-semibold text-primary">{title}</p>
      {children && <div className="mt-1 text-sm text-on-surface-variant">{children}</div>}
    </div>
  )
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="rounded-2xl border border-error/20 bg-error-container/40 p-4 text-sm text-[#93000a]">
      <p className="font-semibold">Couldn’t load this section.</p>
      <p className="mt-0.5 opacity-80">{(error as Error)?.message ?? 'Please try again.'}</p>
      {retry && (
        <button className="btn-outline mt-3 !py-1.5" onClick={retry}>
          <Icon name="refresh" className="text-base" /> Retry
        </button>
      )}
    </div>
  )
}

export function Avatar({ name, url, size = 40, className }: { name?: string | null; url?: string | null; size?: number; className?: string }) {
  return (
    <img
      src={avatarUrl(name, url, size)}
      alt={name ?? 'avatar'}
      width={size}
      height={size}
      loading="lazy"
      className={clsx('shrink-0 rounded-full object-cover bg-surface-container', className)}
      style={{ width: size, height: size }}
    />
  )
}

export function Badge({ children, tone = 'navy' }: { children: ReactNode; tone?: 'navy' | 'gold' | 'green' | 'red' | 'grey' }) {
  const tones = {
    navy: 'bg-surface-container text-primary',
    gold: 'bg-secondary-fixed text-secondary',
    green: 'bg-green-100 text-green-800',
    red: 'bg-error-container text-[#93000a]',
    grey: 'bg-gray-100 text-gray-600',
  }
  return <span className={clsx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', tones[tone])}>{children}</span>
}

// ---------------------------------------------------------------- Modal
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [open, onClose])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx('max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white outline-none animate-rise sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
      >
        {title && (
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-surface-container bg-white px-5 py-3">
            <h2 className="text-base font-bold text-primary">{title}</h2>
            <button aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full hover:bg-surface-container-low">
              <Icon name="close" />
            </button>
          </div>
        )}
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------- Toasts
type Toast = { id: number; msg: string; error?: boolean }
const ToastCtx = createContext<(msg: string, error?: boolean) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((msg: string, error = false) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, msg, error }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 4500 : 2800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[2000] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {toasts.map((t) => (
          <div key={t.id} className={clsx('animate-rise rounded-full px-4 py-2 text-xs font-medium text-white shadow-lg', t.error ? 'bg-error' : 'bg-[#1f2f3e]')}>
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

// ---------------------------------------------------------------- Confirm
export function useConfirm() {
  const [state, setState] = useState<{ msg: string; resolve: (v: boolean) => void } | null>(null)
  const confirm = (msg: string) => new Promise<boolean>((resolve) => setState({ msg, resolve }))
  const close = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }
  const dialog = (
    <Modal open={!!state} onClose={() => close(false)} title="Please confirm">
      <p className="text-sm text-on-surface-variant">{state?.msg}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-outline" onClick={() => close(false)}>Cancel</button>
        <button className="btn-danger" onClick={() => close(true)}>Confirm</button>
      </div>
    </Modal>
  )
  return { confirm, dialog }
}

// ---------------------------------------------------------------- Chips
export function ChipRow<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)} className={clsx('chip', value === o.value && 'chip-active')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block">
      <span className="sr-only">{placeholder}</span>
      <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-lg text-outline" />
      <input type="search" aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input !rounded-2xl !bg-white pl-10" maxLength={80} />
    </label>
  )
}

export function PageHeader({ icon, title, subtitle, children }: { icon?: string; title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <section className="relative mb-5 overflow-hidden rounded-2xl bg-gradient-to-br from-primary-container via-primary to-[#001b3c] p-5 text-white shadow-lg">
      <div className="flex items-center gap-2">
        {icon && <Icon name={icon} fill className="text-secondary-container" />}
        <h1 className="text-xl font-extrabold md:text-2xl">{title}</h1>
      </div>
      {subtitle && <p className="mt-1 max-w-xl text-sm text-white/75">{subtitle}</p>}
      {children}
      {icon && <Icon name={icon} className="pointer-events-none absolute -bottom-6 -right-4 text-[110px] text-white/5" />}
    </section>
  )
}
