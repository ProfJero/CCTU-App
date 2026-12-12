import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ConsoleLayout, type ConsoleGroup } from '../components/Console'
import { LogoAccentArt, previewFestive } from '../components/Festive'
import { Badge, ChipRow, EmptyState, ErrorState, Icon, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { activeTheme, customRange, FESTIVE_THEMES, festiveConfig, isDue, nextStart, upcoming, type FestiveConfig } from '../lib/festive'
import { api } from '../lib/api'
import type { Settings } from '../lib/hooks'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import { formatDate, isoDay, timeAgo } from '../lib/utils'

interface DevOverview {
  db_size_bytes: number; db_limit_bytes: number; auth_users: number; active_7d: number; active_30d: number; mau_limit: number
  connections: number; roles: Record<string, number> | null; suspended: number; errors_24h: number; server_time: string; pg_version: string
  tables: { name: string; rows: number; bytes: number }[]
  cron: { job: string; schedule: string; last_status: string | null; last_run: string | null }[]
}

const mb = (b: number) => (b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' GB' : (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 2 : 1) + ' MB')

/** Status follows a fixed threshold scale and always carries an icon + label (never colour alone). */
function level(pct: number) {
  if (pct >= 90) return { label: 'Critical', icon: 'error', bar: 'bg-error', text: 'text-error' }
  if (pct >= 70) return { label: 'Warning', icon: 'warning', bar: 'bg-[#b45309]', text: 'text-[#b45309]' }
  return { label: 'Healthy', icon: 'check_circle', bar: 'bg-[#15803d]', text: 'text-[#15803d]' }
}

function Meter({ label, used, limit, fmt, note }: { label: string; used: number; limit: number; fmt: (n: number) => string; note?: string }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0
  const s = level(pct)
  return (
    <div className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between text-xs"><span className="font-bold text-on-surface-variant">{label}</span><span className={clsx('flex items-center gap-1 font-bold', s.text)}><Icon name={s.icon} className="text-sm" />{s.label}</span></div>
      <p className="mt-1 text-2xl font-black text-primary">{fmt(used)} <span className="text-xs font-normal text-outline">of {fmt(limit)}</span></p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-container-low" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={clsx('h-full rounded-full', s.bar)} style={{ width: `${Math.max(pct, 1)}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-outline">{pct.toFixed(1)}% used{note ? ` • ${note}` : ''}</p>
    </div>
  )
}

const SECTIONS: ConsoleGroup[] = [
  { title: 'Monitor', items: [
    { key: 'overview', label: 'Health & limits', icon: 'speed' },
    { key: 'activity', label: 'Activity', icon: 'bar_chart' },
    { key: 'jobs', label: 'Scheduled jobs', icon: 'schedule' },
    { key: 'database', label: 'Database tables', icon: 'dns' },
    { key: 'errors', label: 'Client errors', icon: 'bug_report' },
  ] },
  { title: 'Configure', items: [
    { key: 'festive', label: 'Festive themes', icon: 'celebration' },
    { key: 'settings', label: 'Platform settings', icon: 'tune' },
  ] },
]

export default function DevDashboard() {
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const section = params.get('section') ?? 'overview'
  const dev = useQuery({ queryKey: ['dev', 'overview'], staleTime: 60_000, queryFn: async () => unwrap(await supabase.rpc('dev_overview')) as DevOverview })
  const errors = dev.data?.errors_24h ?? 0
  const groups = SECTIONS.map((g) => ({ ...g, items: g.items.map((i) => (i.key === 'errors' ? { ...i, badge: errors } : i)) }))
  const known = SECTIONS.some((g) => g.items.some((i) => i.key === section))
  const key = known ? section : 'overview'
  return (
    <ConsoleLayout
      label="Platform operations"
      title="Developer Dashboard"
      subtitle="Platform health, free-tier usage, activity, runtime errors and configuration."
      icon="monitoring"
      groups={groups}
      active={key}
      onSelect={(k) => setParams({ section: k })}
      actions={<button type="button" className="btn-outline !py-2 text-xs" onClick={() => qc.invalidateQueries({ queryKey: ['dev'] })}><Icon name="refresh" className="text-sm" /> Refresh</button>}
    >
      {key === 'overview' ? <HealthSection dev={dev} />
        : key === 'activity' ? <ActivityChart />
        : key === 'jobs' ? <JobsSection dev={dev} />
        : key === 'database' ? <TablesSection dev={dev} />
        : key === 'errors' ? <ErrorLog />
        : key === 'festive' ? <FestiveSection />
        : <SettingsEditor />}
    </ConsoleLayout>
  )
}

type DevQuery = ReturnType<typeof useQuery<DevOverview>>

function HealthSection({ dev }: { dev: DevQuery }) {
  const health = useQuery({ queryKey: ['dev', 'health'], staleTime: 60_000, retry: 0, queryFn: api.health })
  const usage = useQuery({ queryKey: ['dev', 'usage'], staleTime: 5 * 60_000, retry: 0, queryFn: api.devUsage })
  const cld = usage.data?.cloudinary as Record<string, any> | undefined
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-outline">Services</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatusTile label="Database (Supabase)" icon="database" pending={dev.isLoading} ok={!dev.error && !!dev.data} detail={dev.data ? `PG ${dev.data.pg_version} • ${dev.data.connections} connections` : dev.isLoading ? 'Checking…' : 'Unreachable'} />
          <StatusTile label="API Worker" icon="dns" pending={health.isLoading} ok={!!health.data?.ok} detail={health.data?.version ? `v${health.data.version} • ${health.data.supabase_latency_ms} ms to auth` : health.isLoading ? 'Checking…' : 'Unreachable'} />
          <StatusTile label="Media (Cloudinary)" icon="image" pending={usage.isLoading} warnOnly={!usage.data?.cloudinary_configured} ok={!!usage.data?.cloudinary_configured && !usage.data?.cloudinary_error} detail={usage.data ? (usage.data.cloudinary_configured ? (usage.data.cloudinary_error as string) ?? `Plan: ${cld?.plan ?? '—'}` : 'Secrets not set on cctu-api') : usage.isLoading ? 'Checking…' : 'Unavailable'} />
          <StatusTile label="Push notifications" icon="notifications" pending={health.isLoading} warnOnly ok={!!health.data?.push_configured} detail={health.data ? (health.data.push_configured ? 'VAPID keys configured' : 'VAPID secrets missing') : 'Checking…'} />
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-outline">Free-tier limits</h3>
        {dev.isLoading && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32" />)}</div>}
        {dev.error && <ErrorState error={dev.error} retry={() => dev.refetch()} />}
        {dev.data && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Meter label="Database size" used={dev.data.db_size_bytes} limit={dev.data.db_limit_bytes} fmt={mb} note="Supabase free: 500 MB" />
            <Meter label="Monthly active users" used={dev.data.active_30d} limit={dev.data.mau_limit} fmt={(n) => n.toLocaleString()} note={`${dev.data.active_7d} active this week`} />
            {cld?.credits ? <Meter label="Cloudinary credits" used={cld.credits.usage ?? 0} limit={cld.credits.limit ?? 25} fmt={(n) => n.toFixed(2)} note="Monthly, free: 25" />
              : <InfoTile title="Cloudinary credits">Add the Cloudinary secrets to the <b>cctu-api</b> Worker to see media usage.</InfoTile>}
            {cld?.storage ? <Meter label="Cloudinary storage" used={cld.storage.usage ?? 0} limit={(cld.credits?.limit ?? 25) * 1024 ** 3} fmt={mb} note={`${cld.resources ?? 0} files`} />
              : <InfoTile title="Cloudinary storage">Not available yet.</InfoTile>}
          </div>
        )}
      </section>
      {dev.data && (
        <section>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-outline">People</h3>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Figure label="Accounts" value={dev.data.auth_users} />
            <Figure label="Active in 7 days" value={dev.data.active_7d} />
            <Figure label="Active in 30 days" value={dev.data.active_30d} />
            <Figure label="Suspended" value={dev.data.suspended} />
          </div>
          <p className="mt-2 text-xs text-on-surface-variant">{Object.entries(dev.data.roles ?? {}).map(([r, n]) => `${n} ${r.replace('_', ' ')}`).join(' • ')}</p>
        </section>
      )}
    </div>
  )
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm">
      <p className="text-xs font-bold text-on-surface-variant">{label}</p>
      <p className="mt-1 text-2xl font-black tabular-nums text-primary">{value.toLocaleString()}</p>
    </div>
  )
}

function InfoTile({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-outline-variant bg-white/60 p-4 text-xs text-on-surface-variant"><p className="font-bold text-primary">{title}</p><p className="mt-2">{children}</p></div>
}

function JobsSection({ dev }: { dev: DevQuery }) {
  if (dev.isLoading) return <Skeleton className="h-40" />
  if (dev.error) return <ErrorState error={dev.error} retry={() => dev.refetch()} />
  return (
    <section className="rounded-2xl border border-outline-variant/50 bg-white shadow-sm">
      {dev.data?.cron.length === 0 && <p className="p-5 text-sm text-outline">No scheduled jobs.</p>}
      <ul className="divide-y divide-outline-variant/40">
        {dev.data?.cron.map((j) => (
          <li key={j.job} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="font-semibold text-primary">{j.job}</p>
              <p className="font-mono text-[11px] text-outline">{j.schedule} (UTC)</p>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              {j.last_run && <span className="text-outline">{timeAgo(j.last_run)}</span>}
              {j.last_status ? <Badge tone={j.last_status === 'succeeded' ? 'green' : 'red'}>{j.last_status}</Badge> : <Badge tone="grey">not run yet</Badge>}
            </div>
          </li>
        ))}
      </ul>
      <p className="border-t border-outline-variant/40 p-4 text-xs text-on-surface-variant">The retention job prunes old notifications, errors, stats and resolved items daily so the database stays small. Push notifications are sent by the API Worker every 2 minutes.</p>
    </section>
  )
}

function TablesSection({ dev }: { dev: DevQuery }) {
  if (dev.isLoading) return <Skeleton className="h-60" />
  if (dev.error) return <ErrorState error={dev.error} retry={() => dev.refetch()} />
  const tables = dev.data?.tables ?? []
  return (
    <section className="overflow-hidden rounded-2xl border border-outline-variant/50 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-left text-xs">
          <thead><tr className="bg-surface-container-low/60 text-[10px] uppercase tracking-wider text-outline"><th className="px-4 py-2.5">Table</th><th className="px-4 py-2.5 text-right">Rows (est.)</th><th className="px-4 py-2.5 text-right">Size</th></tr></thead>
          <tbody>{tables.map((t) => <tr key={t.name} className="border-t border-outline-variant/30"><td className="px-4 py-2 font-mono">{t.name}</td><td className="px-4 py-2 text-right tabular-nums">{t.rows.toLocaleString()}</td><td className="px-4 py-2 text-right tabular-nums">{mb(t.bytes)}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  )
}

function StatusTile({ label, icon, ok, detail, warnOnly, pending }: { label: string; icon: string; ok: boolean; detail: string; warnOnly?: boolean; pending?: boolean }) {
  const s = pending ? { icon: 'hourglass_empty', text: 'Checking…', cls: 'text-outline' } : ok ? { icon: 'check_circle', text: 'Operational', cls: 'text-[#15803d]' } : warnOnly ? { icon: 'warning', text: 'Attention', cls: 'text-[#b45309]' } : { icon: 'error', text: 'Problem', cls: 'text-error' }
  return (
    <div className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm">
      <p className="flex items-center gap-2 text-xs font-bold text-on-surface-variant"><Icon name={icon} className="text-outline" /> {label}</p>
      <p className={clsx('mt-2 flex items-center gap-1.5 text-base font-extrabold', s.cls)}><Icon name={s.icon} fill />{s.text}</p>
      <p className="mt-0.5 truncate text-[11px] text-outline" title={detail}>{detail}</p>
    </div>
  )
}

// ----------------------------------------------------------- activity chart
const METRICS = [
  { value: 'session', label: 'Sessions' }, { value: 'signups', label: 'Sign-ups' }, { value: 'posts', label: 'Posts' },
  { value: 'comments', label: 'Comments' }, { value: 'feedback', label: 'SRC Voice' }, { value: 'bookings', label: 'Hostel requests' },
  { value: 'listings', label: 'Listings' }, { value: 'lost_found', label: 'Lost & found' }, { value: 'install', label: 'App installs' },
]

function ActivityChart() {
  const [metric, setMetric] = useState('session')
  const [days, setDays] = useState('30')
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const q = useQuery({
    queryKey: ['dev', 'stats', metric, days],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const from = isoDay(new Date(Date.now() - (Number(days) - 1) * 86_400_000))
      return unwrap(await supabase.from('daily_stats').select('day,value').eq('metric', metric).gte('day', from).order('day')) as { day: string; value: number }[]
    },
  })
  const series = useMemo(() => {
    const map = new Map((q.data ?? []).map((r) => [r.day, Number(r.value)]))
    return Array.from({ length: Number(days) }, (_, i) => {
      const d = isoDay(new Date(Date.now() - (Number(days) - 1 - i) * 86_400_000))
      return { day: d, value: map.get(d) ?? 0 }
    })
  }, [q.data, days])
  const max = Math.max(1, ...series.map((s) => s.value))
  const niceMax = Math.ceil(max / (max > 10 ? 5 : 1)) * (max > 10 ? 5 : 1)
  const total = series.reduce((a, s) => a + s.value, 0)
  const W = 600, H = 180, pad = { l: 32, b: 22, t: 8 }
  const bw = (W - pad.l) / series.length
  const label = METRICS.find((m) => m.value === metric)?.label

  return (
    <section className="min-w-0 rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-primary">Daily activity</h3>
        <div className="flex gap-1">
          {['7', '30', '90'].map((d) => <button key={d} onClick={() => setDays(d)} className={clsx('chip !py-1 text-xs', days === d && 'chip-active')}>{d}d</button>)}
          <button onClick={() => setTable(!table)} className={clsx('chip !py-1 text-xs', table && 'chip-active')} aria-pressed={table} aria-label="Show as table"><Icon name="table_rows" className="text-sm" /></button>
        </div>
      </div>
      <div className="mb-3"><ChipRow value={metric} onChange={setMetric} options={METRICS} /></div>
      <p className="mb-2 text-sm"><span className="text-2xl font-black text-primary">{total.toLocaleString()}</span> <span className="text-on-surface-variant">{label?.toLowerCase()} in the last {days} days</span></p>
      {q.isLoading ? <Skeleton className="h-44" /> : table ? (
        <div className="max-h-56 overflow-y-auto text-xs"><table className="w-full"><tbody>{[...series].reverse().map((s) => <tr key={s.day} className="border-b border-outline-variant/30"><td className="py-1">{s.day}</td><td className="py-1 text-right tabular-nums">{s.value}</td></tr>)}</tbody></table></div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full" role="img" aria-label={`${label} per day, last ${days} days`} onMouseLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((f) => {
              const y = pad.t + (H - pad.t - pad.b) * (1 - f)
              return <g key={f}><line x1={pad.l} x2={W} y1={y} y2={y} stroke="#c3c6cf" strokeOpacity={0.5} strokeWidth={1} /><text x={pad.l - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#73777f">{Math.round(niceMax * f)}</text></g>
            })}
            {series.map((s, i) => {
              const h = ((H - pad.t - pad.b) * s.value) / niceMax
              const x = pad.l + i * bw
              const w = Math.max(1, bw - 2)
              return (
                <g key={s.day} onMouseEnter={() => setHover(i)}>
                  <rect x={x} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
                  {s.value > 0 && <path d={`M${x + 1},${H - pad.b} v${-Math.max(0, h - Math.min(4, w / 2))} q0,${-Math.min(4, w / 2)} ${Math.min(4, w / 2)},${-Math.min(4, w / 2)} h${w - 2 * Math.min(4, w / 2)} q${Math.min(4, w / 2)},0 ${Math.min(4, w / 2)},${Math.min(4, w / 2)} v${Math.max(0, h - Math.min(4, w / 2))} z`} fill="#003366" opacity={hover === null || hover === i ? 1 : 0.45} />}
                </g>
              )
            })}
            {series.map((s, i) => (i % Math.ceil(series.length / 6) === 0 || i === series.length - 1) && <text key={s.day} x={pad.l + i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#73777f">{s.day.slice(5)}</text>)}
          </svg>
          {hover !== null && (
            <div className="pointer-events-none absolute top-0 rounded-lg bg-primary px-2 py-1 text-[11px] text-white shadow" style={{ left: `clamp(0px, ${((pad.l + hover * bw) / W) * 100}% - 40px, calc(100% - 100px))` }}>
              <b>{series[hover].value}</b> {label?.toLowerCase()}<br />{series[hover].day}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- errors
function ErrorLog() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const q = useQuery({
    queryKey: ['dev', 'errors'],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('client_errors').select('*').order('created_at', { ascending: false }).limit(50)) as { id: number; message: string; stack: string | null; url: string | null; user_agent: string | null; created_at: string }[],
  })
  async function clear() {
    if (!(await confirm('Delete all logged client errors?'))) return
    const { error } = await supabase.from('client_errors').delete().gte('id', 0)
    if (error) return toast(friendlyError(error), true)
    void qc.invalidateQueries({ queryKey: ['dev'] })
  }
  return (
    <section className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2"><p className="text-sm text-on-surface-variant">Latest 50 errors reported by browsers.</p>{!!q.data?.length && <button className="btn-ghost text-xs text-error" onClick={clear}><Icon name="delete" className="text-xs" /> Clear all</button>}</div>
      {q.isLoading && <Skeleton className="h-24" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon="check_circle" title="No errors logged">Errors from students’ browsers show up here.</EmptyState>}
      <div className="space-y-2">
        {q.data?.map((e) => (
          <details key={e.id} className="rounded-lg bg-surface-container-low p-2 text-xs">
            <summary className="cursor-pointer break-words"><b className="text-error">{e.message.slice(0, 140)}</b> <span className="break-all text-outline">• {timeAgo(e.created_at)} • {e.url}</span></summary>
            <pre className="mt-2 whitespace-pre-wrap break-all text-[10px] text-on-surface-variant">{e.stack}{'\n'}{e.user_agent}</pre>
          </details>
        ))}
      </div>
      {dialog}
    </section>
  )
}

// -------------------------------------------------------------- settings
function SettingsEditor() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({
    queryKey: ['dev', 'settings'],
    staleTime: 60_000,
    queryFn: async () => Object.fromEntries((unwrap(await supabase.from('app_settings').select('key,value')) as { key: string; value: unknown }[]).map((r) => [r.key, r.value])) as Settings,
  })
  const [draft, setDraft] = useState<Settings | null>(null)
  const [gpa, setGpa] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const s = draft ?? q.data
  if (q.isLoading || !s) return <Skeleton className="h-40" />
  const set = (p: Partial<Settings>) => setDraft({ ...s, ...p })

  async function save() {
    const value = { ...s }
    if (gpa !== null) {
      try { value.gpa_scale = JSON.parse(gpa) } catch { return toast('GPA scale: invalid JSON', true) }
    }
    setBusy(true)
    const rows = Object.entries(value).map(([key, v]) => ({ key, value: v, is_public: true }))
    const { error } = await supabase.from('app_settings').upsert(rows)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Settings saved')
    setDraft(null); setGpa(null)
    void qc.invalidateQueries({ queryKey: ['settings'] })
    void qc.invalidateQueries({ queryKey: ['dev', 'settings'] })
  }

  return (
    <section className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-on-surface-variant">Changes apply to everyone within about 10 minutes.</p><button className="btn-navy" onClick={save} disabled={busy || (!draft && gpa === null)}>{busy ? <Spinner className="h-4 w-4" /> : 'Save changes'}</button></div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="space-y-3">
          <Toggle label="Maintenance mode (shows a banner; students can still read)" on={!!s.maintenance?.enabled} set={(v) => set({ maintenance: { message: s.maintenance?.message ?? '', enabled: v } })} />
          <input className="input" aria-label="Maintenance message" value={s.maintenance?.message ?? ''} onChange={(e) => set({ maintenance: { enabled: !!s.maintenance?.enabled, message: e.target.value } })} />
          <Toggle label="Home banner" on={!!s.banner?.enabled} set={(v) => set({ banner: { title: s.banner?.title ?? '', subtitle: s.banner?.subtitle ?? '', enabled: v } })} />
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input" aria-label="Banner title" value={s.banner?.title ?? ''} onChange={(e) => set({ banner: { ...s.banner!, title: e.target.value } })} />
            <input className="input" aria-label="Banner subtitle" value={s.banner?.subtitle ?? ''} onChange={(e) => set({ banner: { ...s.banner!, subtitle: e.target.value } })} />
          </div>
          <label className="label" htmlFor="s-portal">Student portal URL</label>
          <input id="s-portal" className="input" value={s.student_portal_url ?? ''} onChange={(e) => set({ student_portal_url: e.target.value })} />
          <p className="label">SRC support contact</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['email', 'phone', 'whatsapp'] as const).map((k) => <input key={k} className="input" aria-label={`Support ${k}`} placeholder={k} value={s.support_contact?.[k] ?? ''} onChange={(e) => set({ support_contact: { email: '', phone: '', whatsapp: '', ...s.support_contact, [k]: e.target.value } })} />)}
          </div>
        </div>
        <div className="space-y-3">
          <p className="label">Feature switches</p>
          {Object.entries({ ...FEATURE_DEFAULTS, ...s.features }).map(([k, v]) => <Toggle key={k} label={FEATURE_LABELS[k] ?? k.replace(/_/g, ' ')} on={v} set={(x) => set({ features: { ...s.features, [k]: x } })} />)}
          <label className="label" htmlFor="s-gpa">GPA grading scale (JSON)</label>
          <textarea id="s-gpa" className="input h-40 font-mono text-[11px]" spellCheck={false} value={gpa ?? JSON.stringify(s.gpa_scale ?? [], null, 1)} onChange={(e) => setGpa(e.target.value)} />
        </div>
      </div>
    </section>
  )
}

const FEATURE_DEFAULTS: Record<string, boolean> = { clubs: true, social: true, lost_found: true, marketplace: true, hostel_booking: true, data_sms: true }
const FEATURE_LABELS: Record<string, string> = { clubs: 'Clubs', social: 'Social Hub', lost_found: 'Lost & Found', marketplace: 'Marketplace', hostel_booking: 'Hostel booking', data_sms: 'Data & SMS (ProfJero Connect)' }

function Toggle({ label, on, set, hint }: { label: string; on: boolean; set: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-container-low p-3 text-sm">
      <span className="min-w-0"><span className="font-semibold text-primary">{label}</span>{hint && <span className="block text-[11px] text-on-surface-variant">{hint}</span>}</span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={on} onChange={(e) => set(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-outline-variant transition peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-secondary-container" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  )
}

// ---------------------------------------------------------------- festive
function FestiveSection() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({
    queryKey: ['dev', 'festive'],
    staleTime: 60_000,
    queryFn: async () => (unwrap(await supabase.from('app_settings').select('value').eq('key', 'festive').maybeSingle()) as { value: unknown } | null)?.value ?? null,
  })
  const [draft, setDraft] = useState<FestiveConfig | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  if (q.isLoading) return <Skeleton className="h-60" />
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />
  const cfg = draft ?? festiveConfig(q.data)
  const set = (p: Partial<FestiveConfig>) => setDraft({ ...cfg, ...p })
  const setDates = (id: string, r: { start: string; end: string } | null) => {
    const dates = { ...cfg.dates }
    if (r) dates[id] = r
    else delete dates[id]
    set({ dates })
  }
  const now = new Date()
  const live = activeTheme(now, cfg)
  const next = upcoming(now, cfg, 3)
  const fmt = (x: Date) => formatDate(x, { day: 'numeric', month: 'short', year: 'numeric' })
  const short = (x: Date) => formatDate(x, { day: 'numeric', month: 'short' })

  async function save() {
    for (const t of FESTIVE_THEMES) {
      const r = cfg.dates[t.id]
      if (r && (r.start || r.end) && (!r.start || !r.end || r.end < r.start)) return toast(`${t.name}: set a start and an end date (end on or after start)`, true)
    }
    setBusy(true)
    const { error } = await supabase.from('app_settings').upsert({ key: 'festive', value: cfg, is_public: true })
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Festive settings saved. Everyone sees them within 10 minutes.')
    setDraft(null)
    setEditing(null)
    void qc.invalidateQueries({ queryKey: ['settings'] })
    void qc.invalidateQueries({ queryKey: ['dev', 'festive'] })
  }

  return (
    <div className="space-y-5">
      {/* Status */}
      <div className="overflow-hidden rounded-2xl border border-outline-variant/50 bg-white shadow-sm">
        <div className="relative flex flex-wrap items-center gap-4 p-4 text-white sm:p-5" style={{ background: live?.ribbon ?? 'linear-gradient(100deg,#001e40,#003366)' }}>
          <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/25">
            <span className="grid h-10 w-10 place-items-center overflow-hidden rounded-xl bg-primary-container shadow"><img src="/images/logo.png" alt="" className="h-full w-full object-contain p-1.5" /></span>
            {live && <span className="absolute left-2 top-2"><span className="relative block h-10 w-10"><LogoAccentArt accent={live.accent} /></span></span>}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-white/70">Showing to everyone now</p>
            <p className="text-lg font-extrabold">{live ? live.name : 'No theme right now'}</p>
            <p className="text-xs text-white/80">{cfg.force ? 'Switched on by hand. It stays on until you change “Show a theme now”.' : cfg.auto ? 'Automatic: themes switch on and off by themselves on their dates.' : 'Automatic mode is off: no theme shows unless you pick one below.'}</p>
          </div>
          <button className="btn-gold w-full sm:w-auto" onClick={save} disabled={busy || !draft}>{busy ? <Spinner className="h-4 w-4" /> : draft ? 'Save changes' : 'Saved'}</button>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-outline">Coming up{cfg.auto ? ', switching on by itself' : ''}</p>
          {next.length === 0 ? <p className="mt-2 text-sm text-on-surface-variant">Nothing scheduled.</p> : (
            <ol className="mt-3 grid gap-2 sm:grid-cols-3">
              {next.map(({ theme: t, start }) => {
                const days = Math.ceil((start.getTime() - now.getTime()) / 86_400_000)
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl bg-surface-container-low p-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white" style={{ background: t.ribbon }}><Icon name={t.icon} className="text-xs" /></span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-primary">{t.name}</p>
                      <p className="text-[11px] text-on-surface-variant">{short(start)} • in {days} day{days === 1 ? '' : 's'}</p>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="grid gap-3 md:grid-cols-2">
        <Toggle label="Turn themes on automatically when due" hint="Each theme switches on at midnight on its first day and off after its last day. Open apps re-check every few minutes." on={cfg.auto} set={(v) => set({ auto: v })} />
        <Toggle label="Falling decorations" hint="A short shower once per visit. Never shown to people who prefer reduced motion." on={cfg.particles} set={(v) => set({ particles: v })} />
      </div>
      <div className="rounded-xl bg-surface-container-low p-3">
        <label className="label" htmlFor="festive-force">Show a theme to everyone now</label>
        <select id="festive-force" className="input" value={cfg.force ?? ''} onChange={(e) => set({ force: e.target.value || null })}>
          <option value="">No, follow the calendar</option>
          {FESTIVE_THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>

      {/* Themes */}
      <ul className="space-y-2">
        {FESTIVE_THEMES.map((t) => {
          const on = !cfg.disabled.includes(t.id)
          const due = isDue(t, now, cfg)
          const at = nextStart(t, now, cfg)
          const custom = customRange(t, cfg)
          const dates = cfg.dates[t.id] ?? { start: '', end: '' }
          const open = t.manualDates || editing === t.id || !!cfg.dates[t.id]
          return (
            <li key={t.id} className="rounded-2xl border border-outline-variant/50 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: t.ribbon }}><Icon name={t.icon} className="text-sm" /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold text-primary">{t.name} {due && on && <Badge tone="green">showing</Badge>}{!on && <Badge tone="grey">off</Badge>}</p>
                  <p className="text-xs text-on-surface-variant">
                    {custom ? `Your dates: ${short(custom[0])} – ${fmt(custom[1])}` : t.when}
                    {at && !due ? ` • next ${fmt(at)}` : ''}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                    <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-secondary hover:underline" onClick={() => previewFestive(t.id)}><Icon name="visibility" className="text-xs" /> Preview</button>
                    {!t.manualDates && !open && <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline" onClick={() => setEditing(t.id)}><Icon name="event" className="text-xs" /> Change dates</button>}
                  </div>
                </div>
                <label className="flex shrink-0 items-center gap-2 self-center text-xs font-semibold text-on-surface-variant">
                  <span className="hidden sm:inline">{on ? 'Automatic' : 'Off'}</span>
                  <span className="relative inline-flex">
                    <input type="checkbox" role="switch" aria-label={`${t.name}: turn on automatically`} className="peer sr-only" checked={on} onChange={(e) => set({ disabled: e.target.checked ? cfg.disabled.filter((x) => x !== t.id) : [...cfg.disabled, t.id] })} />
                    <span className="h-6 w-11 rounded-full bg-outline-variant transition peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-secondary-container" />
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                  </span>
                </label>
              </div>
              {open && (
                <div className="mt-3 grid gap-2 border-t border-outline-variant/40 pt-3 sm:grid-cols-2">
                  <div><label className="label" htmlFor={`${t.id}-start`}>Starts</label><input id={`${t.id}-start`} type="date" className="input" value={dates.start} onChange={(e) => setDates(t.id, { ...dates, start: e.target.value })} /></div>
                  <div><label className="label" htmlFor={`${t.id}-end`}>Ends</label><input id={`${t.id}-end`} type="date" className="input" value={dates.end} onChange={(e) => setDates(t.id, { ...dates, end: e.target.value })} /></div>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                    <p className="text-[11px] text-outline">{t.manualDates ? 'Eid follows the moon sighting, so set the dates once they are announced.' : `These dates replace the usual ones (${t.when}) until they pass.`}</p>
                    {!t.manualDates && <button type="button" className="text-xs font-bold text-error hover:underline" onClick={() => { setDates(t.id, null); setEditing(null) }}>Use usual dates</button>}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-on-surface-variant">Preview shows a theme on this device only. Students can hide the greeting for the day; the lights and logo decoration stay until the theme ends.</p>
    </div>
  )
}
