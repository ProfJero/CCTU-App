import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge, EmptyState, Icon, Modal, PageHeader, Skeleton, Spinner, useToast } from '../../components/ui'
import { friendlyError, supabase } from '../../lib/supabase'
import type { ClassTimetableData, EventItem, Task } from '../../lib/types'
import { DAYS, dueLabel, formatDate, isoDay, whenLabel } from '../../lib/utils'
import { download, EVENT_COLORS, eventsToIcs, useAcademicEvents, useTasks, useTimetables } from './shared'

const RESOURCES = [
  { to: '/toolkit/past-questions', icon: 'quiz', title: 'Past Questions', sub: 'Exam prep archive' },
  { to: '/toolkit/timetable', icon: 'calendar_month', title: 'Timetables', sub: 'Class & exam schedules' },
  { to: '/toolkit/materials', icon: 'menu_book', title: 'Course Materials', sub: 'Notes, slides & books' },
  { to: '/toolkit/gpa', icon: 'calculate', title: 'GPA Calculator', sub: 'Plan your CGPA' },
]

export default function ToolkitPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon="terminal" title="Academic Toolkit" subtitle="Your schedule, deadlines, timetables and study resources in one place." />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {RESOURCES.map((r) => (
          <Link key={r.to} to={r.to} className="card group flex flex-col gap-2 p-4 transition hover:-translate-y-0.5 hover:shadow-md">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary-container/30 text-primary"><Icon name={r.icon} /></span>
            <span className="font-bold text-primary">{r.title}</span>
            <span className="text-[11px] text-on-surface-variant">{r.sub}</span>
          </Link>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <TodaySchedule />
          <AcademicCalendar />
        </div>
        <div className="space-y-6">
          <Tasks />
        </div>
      </div>
    </div>
  )
}

function TodaySchedule() {
  const { profile } = useAuth()
  const tt = useTimetables()
  const today = DAYS[(new Date().getDay() + 6) % 7] // Monday = 0
  const mine = useMemo(
    () => tt.data?.find((t) => t.kind === 'class' && t.department_name === profile?.department && t.level === profile?.level),
    [tt.data, profile?.department, profile?.level],
  )
  const slots = new Date().getDay() === 0 ? [] : ((mine?.data as ClassTimetableData | undefined)?.timetable?.[today] ?? [])
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="section-title"><Icon name="today" /> Today’s Schedule</h2>
        <span className="text-xs text-on-surface-variant">{formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'short' })}</span>
      </div>
      {tt.isLoading ? <Skeleton className="h-20" /> : !mine ? (
        <p className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface-variant">
          {profile?.department ? `No class timetable published yet for ${profile.department} Level ${profile.level}.` : 'Set your department and level in your profile to see your classes here.'}{' '}
          <Link to="/toolkit/timetable" className="font-bold text-primary">Browse timetables</Link>
        </p>
      ) : slots.length === 0 ? (
        <p className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface-variant">🎉 No classes today. Enjoy your free day!</p>
      ) : (
        <ol className="space-y-2">
          {slots.map((s, i) => (
            <li key={i} className="flex items-start gap-3 rounded-xl border border-outline-variant/40 p-3">
              <span className="w-24 shrink-0 pt-0.5 text-xs font-bold text-primary sm:w-28">{s.time}</span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm">{s.subject ?? 'Class session'}</p>
                {(s.room || s.lecturer) && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {s.room && <Badge tone="gold">{s.room}</Badge>}
                    {s.lecturer && <span className="text-[11px] text-outline">{s.lecturer}</span>}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function AcademicCalendar() {
  const ev = useAcademicEvents()
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const upcoming = (ev.data ?? []).filter((e) => (e.ends_on ?? e.starts_on) >= isoDay())
  return (
    <section className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title"><Icon name="event_note" /> Academic Calendar</h2>
        <div className="flex items-center gap-1">
          <div className="flex rounded-xl bg-surface-container-low p-1">
            {(['list', 'calendar'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={clsx('rounded-lg px-3 py-1 text-xs font-bold capitalize', view === v ? 'bg-white text-primary shadow' : 'text-on-surface-variant')}>{v}</button>
            ))}
          </div>
          <button className="btn-ghost !px-2 text-xs" title="Add to my calendar (.ics)" onClick={() => download('cctu-academic-calendar.ics', eventsToIcs(upcoming), 'text/calendar')} disabled={!upcoming.length}>
            <Icon name="calendar_add_on" className="text-base" />
          </button>
        </div>
      </div>
      {ev.isLoading && <Skeleton className="h-40" />}
      {ev.data && view === 'list' && (upcoming.length === 0 ? <EmptyState icon="event_busy" title="No upcoming events" /> : (
        <ul className="space-y-2">
          {upcoming.slice(0, 12).map((e) => <EventRow key={e.id} e={e} />)}
        </ul>
      ))}
      {ev.data && view === 'calendar' && <MonthGrid month={month} setMonth={setMonth} events={ev.data} />}
    </section>
  )
}

function EventRow({ e }: { e: EventItem }) {
  const d = new Date(e.starts_on + 'T00:00:00')
  return (
    <li className="flex items-center gap-3 rounded-xl p-2 hover:bg-surface-container-low">
      <span className={clsx('grid h-12 w-12 shrink-0 place-items-center rounded-xl text-center leading-none', EVENT_COLORS[e.type] ?? 'bg-primary-container text-white')}>
        <span><span className="block text-[10px] font-bold uppercase">{d.toLocaleString('en', { month: 'short' })}</span><span className="text-lg font-black">{d.getDate()}</span></span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-primary">{e.title}</span>
        <span className="text-[11px] text-on-surface-variant">{e.ends_on && e.ends_on !== e.starts_on ? `until ${formatDate(e.ends_on)}` : formatDate(e.starts_on, { weekday: 'long' })}{e.location ? ` • ${e.location}` : ''}</span>
      </span>
      <span className="text-[10px] font-bold uppercase text-outline">{whenLabel(e.starts_on)}</span>
    </li>
  )
}

function MonthGrid({ month, setMonth, events }: { month: Date; setMonth: (d: Date) => void; events: EventItem[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  const first = (month.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  const key = (n: number) => isoDay(new Date(month.getFullYear(), month.getMonth(), n))
  const on = (k: string) => events.filter((e) => k >= e.starts_on && k <= (e.ends_on ?? e.starts_on))
  const today = isoDay()
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button className="btn-ghost !px-2" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><Icon name="chevron_left" /></button>
        <span className="font-bold text-primary">{month.toLocaleString('en', { month: 'long', year: 'numeric' })}</span>
        <button className="btn-ghost !px-2" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><Icon name="chevron_right" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-outline">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((n, i) => {
          if (!n) return <span key={i} />
          const k = key(n)
          const evs = on(k)
          return (
            <button key={i} onClick={() => setPicked(evs.length ? k : null)} className={clsx('relative aspect-square rounded-lg text-sm', k === today ? 'bg-primary text-white' : 'hover:bg-surface-container-low', picked === k && 'ring-2 ring-secondary-container')}>
              {n}
              {evs.length > 0 && <span className={clsx('absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full', k === today ? 'bg-secondary-container' : 'bg-primary-container')} />}
            </button>
          )
        })}
      </div>
      {picked && <ul className="mt-3 space-y-2 border-t border-outline-variant/40 pt-3">{on(picked).map((e) => <EventRow key={e.id} e={e} />)}</ul>}
    </div>
  )
}

// ---------------------------------------------------------------- tasks
const REMINDER_KEY = 'cctu.reminders'

function Tasks() {
  const tasks = useTasks()
  const qc = useQueryClient()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [reminders, setReminders] = useState(() => localStorage.getItem(REMINDER_KEY) === '1')
  const open = (tasks.data ?? []).filter((t) => !t.completed)
  const done = (tasks.data ?? []).filter((t) => t.completed)

  // Remind once per day (per device) about tasks due today/tomorrow - no server cost.
  useEffect(() => {
    if (!reminders || !tasks.data || !('Notification' in window) || Notification.permission !== 'granted') return
    const stamp = `cctu.reminded.${isoDay()}`
    if (localStorage.getItem(stamp)) return
    const soon = open.filter((t) => t.deadline && t.deadline <= isoDay(new Date(Date.now() + 86_400_000)))
    if (soon.length) new Notification('CCTU SRC: tasks due soon', { body: soon.map((t) => `• ${t.title} (${dueLabel(t.deadline)})`).join('\n'), icon: '/images/icon-192.png' })
    localStorage.setItem(stamp, '1')
  }, [reminders, tasks.data]) // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleReminders() {
    if (!reminders && 'Notification' in window && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission()
      if (p !== 'granted') return toast('Notifications are blocked in your browser settings', true)
    }
    localStorage.setItem(REMINDER_KEY, reminders ? '0' : '1')
    setReminders(!reminders)
  }

  async function patch(t: Task, p: Partial<Task>) {
    qc.setQueryData<Task[]>(['tasks'], (old) => old?.map((x) => (x.id === t.id ? { ...x, ...p } : x)))
    const { error } = await supabase.from('tasks').update(p).eq('id', t.id)
    if (error) { toast(friendlyError(error), true); void qc.invalidateQueries({ queryKey: ['tasks'] }) }
  }
  async function remove(t: Task) {
    qc.setQueryData<Task[]>(['tasks'], (old) => old?.filter((x) => x.id !== t.id))
    const { error } = await supabase.from('tasks').delete().eq('id', t.id)
    if (error) { toast(friendlyError(error), true); void qc.invalidateQueries({ queryKey: ['tasks'] }) }
  }

  return (
    <section id="tasks" className="card scroll-mt-20 p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="section-title"><Icon name="checklist" /> Tasks & Deadlines</h2>
        <button className="btn-gold !py-1.5 text-xs" onClick={() => setAdding(true)}><Icon name="add" className="text-base" /> Add</button>
      </div>
      <label className="mb-3 flex cursor-pointer items-center justify-between rounded-xl bg-surface-container-low p-3 text-sm">
        <span className="flex items-center gap-2"><Icon name="notifications_active" className="text-primary" /> Deadline reminders</span>
        <input type="checkbox" className="h-5 w-9 cursor-pointer appearance-none rounded-full bg-outline-variant transition before:block before:h-4 before:w-4 before:translate-x-0.5 before:rounded-full before:bg-white before:transition checked:bg-primary checked:before:translate-x-[18px]" checked={reminders} onChange={toggleReminders} />
      </label>
      {tasks.isLoading && <Skeleton className="h-24" />}
      {tasks.data && open.length === 0 && <p className="py-4 text-center text-sm text-on-surface-variant">All caught up! ✨</p>}
      <ul className="space-y-2">
        {open.map((t) => <TaskRow key={t.id} t={t} onToggle={() => patch(t, { completed: true })} onDelete={() => remove(t)} />)}
      </ul>
      {done.length > 0 && (
        <>
          <button className="mt-3 text-xs font-bold text-primary" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} completed ({done.length})</button>
          {showDone && <ul className="mt-2 space-y-2 opacity-70">{done.map((t) => <TaskRow key={t.id} t={t} onToggle={() => patch(t, { completed: false })} onDelete={() => remove(t)} />)}</ul>}
        </>
      )}
      <TaskForm open={adding} onClose={() => setAdding(false)} />
    </section>
  )
}

function TaskRow({ t, onToggle, onDelete }: { t: Task; onToggle: () => void; onDelete: () => void }) {
  const overdue = !t.completed && t.deadline && t.deadline < isoDay()
  return (
    <li className="group flex items-center gap-3 rounded-xl border border-outline-variant/40 p-3">
      <button aria-label={t.completed ? 'Mark as not done' : 'Mark as done'} onClick={onToggle} className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', t.completed ? 'border-primary bg-primary text-white' : 'border-outline')}>
        {t.completed && <Icon name="check" className="text-sm" />}
      </button>
      <span className="min-w-0 flex-1">
        <span className={clsx('block truncate text-sm font-semibold', t.completed && 'line-through')}>{t.title}</span>
        <span className={clsx('text-[11px]', overdue ? 'font-bold text-error' : 'text-on-surface-variant')}>
          {dueLabel(t.deadline)}{t.course ? ` • ${t.course}` : ''}
        </span>
      </span>
      <span className={clsx('h-2 w-2 rounded-full', t.priority === 'high' ? 'bg-error' : t.priority === 'medium' ? 'bg-secondary-container' : 'bg-outline-variant')} title={`${t.priority} priority`} />
      <button aria-label="Delete task" onClick={onDelete} className="text-outline opacity-60 hover:text-error group-hover:opacity-100"><Icon name="delete" className="text-lg" /></button>
    </li>
  )
}

function TaskForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({ title: '', course: '', deadline: '', priority: 'medium' })
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('tasks').insert({ title: f.title.trim(), course: f.course.trim() || null, deadline: f.deadline || null, priority: f.priority })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    setF({ title: '', course: '', deadline: '', priority: 'medium' })
    void qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="New task">
      <form onSubmit={submit} className="space-y-3">
        <div><label className="label" htmlFor="t-title">Task *</label><input id="t-title" className="input" required maxLength={160} placeholder="e.g., Submit CSC 201 assignment" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="t-course">Course</label><input id="t-course" className="input" maxLength={60} placeholder="CSC 201" value={f.course} onChange={(e) => setF({ ...f, course: e.target.value })} /></div>
          <div><label className="label" htmlFor="t-dl">Deadline</label><input id="t-dl" type="date" className="input" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></div>
        </div>
        <div role="group" aria-labelledby="task-priority-label"><span id="task-priority-label" className="label">Priority</span>
          <div className="flex gap-2">{['low', 'medium', 'high'].map((p) => <button type="button" key={p} aria-pressed={f.priority === p} onClick={() => setF({ ...f, priority: p })} className={clsx('chip flex-1 justify-center capitalize', f.priority === p && 'chip-active')}>{p}</button>)}</div>
        </div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save task'}</button>
      </form>
    </Modal>
  )
}
