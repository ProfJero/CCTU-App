import clsx from 'clsx'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './ui'

export interface ConsoleItem { key: string; label: string; icon: string; badge?: number | null }
export interface ConsoleGroup { title: string; items: ConsoleItem[] }

/**
 * Shared layout for the Admin panel and the Developer dashboard.
 * - Desktop (lg+): a sticky section list on the left.
 * - Phones and tablets: a sticky bar with a menu button that opens a drawer,
 *   so people never scroll sideways through a long row of tabs.
 */
export function ConsoleLayout({
  label, title, subtitle, icon, groups, active, onSelect, actions, children,
}: {
  label: string; title: string; subtitle?: string; icon: string
  groups: ConsoleGroup[]; active: string; onSelect: (key: string) => void
  actions?: ReactNode; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const items = groups.flatMap((g) => g.items)
  const current = items.find((i) => i.key === active) ?? items[0]
  const pick = (k: string) => {
    setOpen(false)
    onSelect(k)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="mx-auto max-w-7xl">
      {/* Title */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 lg:mb-6">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-outline"><Icon name={icon} className="text-xs" /> {label}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-primary md:text-[28px]">{title}</h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sm text-on-surface-variant">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>

      {/* Phone / tablet section bar */}
      <div className="sticky top-14 z-20 -mx-4 mb-4 border-y border-outline-variant/40 bg-surface/95 px-4 py-2 backdrop-blur md:top-16 md:-mx-6 md:px-6 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Sections menu. Current section: ${current.label}`}
          className="flex w-full items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-left shadow-sm ring-1 ring-outline-variant/50 transition hover:ring-primary/30"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-white"><Icon name="menu" className="text-sm" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-outline">Section</span>
            <span className="flex items-center gap-1.5 truncate text-sm font-bold text-primary"><Icon name={current.icon} className="text-sm" /> {current.label}</span>
          </span>
          {!!current.badge && <CountBadge n={current.badge} />}
          <Icon name="expand_more" className="text-outline" />
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav aria-label={`${label} sections`} className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-outline-variant/50 bg-white p-2 shadow-sm">
            <SectionList groups={groups} active={current.key} onSelect={pick} />
          </nav>
        </aside>
        <section className="min-w-0" aria-labelledby="console-section-title">
          <h2 id="console-section-title" className="mb-4 hidden items-center gap-2 text-lg font-extrabold text-primary lg:flex"><Icon name={current.icon} /> {current.label}</h2>
          {children}
        </section>
      </div>

      <Drawer open={open} onClose={() => setOpen(false)} title={title}>
        <SectionList groups={groups} active={current.key} onSelect={pick} />
      </Drawer>
    </div>
  )
}

function CountBadge({ n }: { n: number }) {
  return <span className="min-w-[1.25rem] rounded-full bg-secondary-container px-1.5 py-0.5 text-center text-[10px] font-extrabold text-primary">{n > 99 ? '99+' : n}</span>
}

function SectionList({ groups, active, onSelect }: { groups: ConsoleGroup[]; active: string; onSelect: (k: string) => void }) {
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-outline">{g.title}</p>
          <ul className="space-y-0.5">
            {g.items.map((t) => {
              const on = t.key === active
              return (
                <li key={t.key}>
                  <button
                    type="button"
                    onClick={() => onSelect(t.key)}
                    aria-current={on ? 'page' : undefined}
                    className={clsx(
                      'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition',
                      on ? 'bg-primary text-white shadow-sm' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-primary',
                    )}
                  >
                    <Icon name={t.icon} className={clsx('w-4 text-base', on ? 'text-secondary-container' : 'text-outline')} />
                    <span className="flex-1 truncate">{t.label}</span>
                    {!!t.badge && <CountBadge n={t.badge} />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Left slide-in drawer (phones and tablets). Escape, the backdrop and the close button all close it. */
function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button, a[href]')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    panel.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [open, onClose])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[900] lg:hidden" role="dialog" aria-modal="true" aria-label={`${title} sections`}>
      <div className="fade-in absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panel} className="drawer-in absolute inset-y-0 left-0 flex w-[min(86vw,320px)] flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-surface-container px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2">
            <img src="/images/logo.png" alt="" className="h-8 w-8 rounded-lg bg-primary p-1" />
            <p className="text-sm font-extrabold text-primary">{title}</p>
          </div>
          <button type="button" aria-label="Close menu" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full hover:bg-surface-container-low"><Icon name="close" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
