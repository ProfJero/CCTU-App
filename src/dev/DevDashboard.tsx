import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { Badge, ChipRow, ErrorState, Icon, PageHeader, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { api } from '../lib/api'
import type { Settings } from '../lib/hooks'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import { isoDay, timeAgo } from '../lib/utils'

interface DevOverview {
  db_size_bytes: number; db_limit_bytes: number; auth_users: number; active_7d: number; active_30d: number; mau_limit: number
  connections: number; roles: Record<string, number> | null; suspended: number; errors_24h: number; server_time: string; pg_version: string
  tables: { name: string; rows: number; bytes: number }[]
  cron: { job: string; schedule: string; last_status: string | null; last_run: string | null }[]
}

const mb = (b: number) => (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 2 : 1) + ' MB'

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
    <div className="card p-4">
      <div className="flex items-center justify-between text-xs"><span className="font-bold text-on-surface-variant">{label}</span><span className={clsx('flex items-center gap-1 font-bold', s.text)}><Icon name={s.icon} className="text-sm" />{s.label}</span></div>
      <p className="mt-1 text-2xl font-black text-primary">{fmt(used)} <span className="text-xs font-normal text-outline">of {fmt(limit)}</span></p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-container-low" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={clsx('h-full rounded-full', s.bar)} style={{ width: `${Math.max(pct, 1)}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-outline">{pct.toFixed(1)}% used{note ? ` • ${note}` : ''}</p>
    </div>
  )
}

export default function DevDashboard() {
  const qc = useQueryClient()
  const dev = useQuery({ queryKey: ['dev', 'overview'], staleTime: 60_000, queryFn: async () => unwrap(await supabase.rpc('dev_overview')) as DevOverview })
  const health = useQuery({ queryKey: ['dev', 'health'], staleTime: 60_000, retry: 0, queryFn: api.health })
  const usage = useQuery({ queryKey: ['dev', 'usage'], staleTime: 5 * 60_000, retry: 0, queryFn: api.devUsage })
  const cld = usage.data?.cloudinary as Record<string, any> | undefined

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader icon="monitoring" title="Developer Dashboard" subtitle="Platform health, free-tier usage, activity and runtime errors.">
        <button className="mt-3 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20" onClick={() => qc.invalidateQueries({ queryKey: ['dev'] })}><Icon name="refresh" className="align-middle text-base" /> Refresh</button>
      </PageHeader>

      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatusTile label="Database (Supabase)" pending={dev.isLoading} ok={!dev.error && !!dev.data} detail={dev.data ? `PG ${dev.data.pg_version} • ${dev.data.connections} connections` : dev.isLoading ? 'checking…' : 'unreachable'} />
        <StatusTile label="API Worker" pending={health.isLoading} ok={!!health.data?.ok} detail={health.data?.version ? `v${health.data.version} • ${health.data.supabase_latency_ms} ms to auth` : health.isLoading ? 'checking…' : 'unreachable'} />
        <StatusTile label="Media (Cloudinary)" pending={usage.isLoading} warnOnly={!usage.data?.cloudinary_configured} ok={!!usage.data?.cloudinary_configured && !usage.data?.cloudinary_error} detail={usage.data ? (usage.data.cloudinary_configured ? (usage.data.cloudinary_error as string) ?? `plan: ${cld?.plan ?? '—'}` : 'secrets not set on cctu-api') : 'unavailable'} />
        <StatusTile label="Client errors (24h)" ok={(dev.data?.errors_24h ?? 0) === 0} detail={`${dev.data?.errors_24h ?? '—'} reported`} warnOnly />
      </section>

      <h2 className="section-title mb-3"><Icon name="data_usage" /> Free-tier limits</h2>
      {dev.isLoading && <Skeleton className="h-28" />}
      {dev.error && <ErrorState error={dev.error} retry={() => dev.refetch()} />}
      {dev.data && (
        <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Meter label="Database size" used={dev.data.db_size_bytes} limit={dev.data.db_limit_bytes} fmt={mb} note="Supabase free: 500 MB" />
          <Meter label="Monthly active users" used={dev.data.active_30d} limit={dev.data.mau_limit} fmt={(n) => n.toLocaleString()} note={`${dev.data.active_7d} active this week`} />
          {cld?.credits ? <Meter label="Cloudinary credits" used={cld.credits.usage ?? 0} limit={cld.credits.limit ?? 25} fmt={(n) => n.toFixed(2)} note="monthly, free: 25" />
            : <div className="card p-4 text-xs text-on-surface-variant"><p className="font-bold">Cloudinary credits</p><p className="mt-2">Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET as secrets on the <b>cctu-api</b> Worker to see media usage.</p></div>}
          {cld?.storage ? <Meter label="Cloudinary storage" used={cld.storage.usage ?? 0} limit={(cld.credits?.limit ?? 25) * 1024 ** 3} fmt={mb} note={`${cld.resources ?? 0} files`} />
            : <div className="card p-4 text-xs text-on-surface-variant"><p className="font-bold">Users</p><p className="mt-1 text-2xl font-black text-primary">{dev.data.auth_users}</p><p>{Object.entries(dev.data.roles ?? {}).map(([r, n]) => `${n} ${r.replace('_', ' ')}`).join(' • ')}{dev.data.suspended ? ` • ${dev.data.suspended} suspended` : ''}</p></div>}
        </section>
      )}

      <div className="mb-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ActivityChart />
        <section className="card p-5">
          <h2 className="section-title mb-3"><Icon name="schedule" /> Scheduled jobs</h2>
          {dev.data?.cron.length === 0 && <p className="text-sm text-outline">No jobs</p>}
          {dev.data?.cron.map((j) => (
            <div key={j.job} className="flex items-center justify-between gap-2 border-b border-outline-variant/30 py-2 text-sm last:border-0">
              <div><p className="font-semibold">{j.job}</p><p className="font-mono text-[10px] text-outline">{j.schedule} (UTC)</p></div>
              <div className="text-right text-[11px]">
                {j.last_status ? <Badge tone={j.last_status === 'succeeded' ? 'green' : 'red'}>{j.last_status}</Badge> : <Badge tone="grey">not run yet</Badge>}
                {j.last_run && <p className="text-outline">{timeAgo(j.last_run)}</p>}
              </div>
            </div>
          ))}
          <p className="mt-3 text-[11px] text-outline">Retention job prunes old notifications, errors, stats and resolved items daily so the database stays small.</p>
        </section>
      </div>

      <div className="mb-6 grid gap-5 xl:grid-cols-2">
        <section className="card overflow-x-auto p-5">
          <h2 className="section-title mb-3"><Icon name="table_chart" /> Tables</h2>
          <table className="w-full text-left text-xs">
            <thead><tr className="text-[10px] uppercase text-outline"><th className="pb-2">Table</th><th className="pb-2 text-right">Rows (est.)</th><th className="pb-2 text-right">Size</th></tr></thead>
            <tbody>{dev.data?.tables.map((t) => <tr key={t.name} className="border-t border-outline-variant/30"><td className="py-1.5 font-mono">{t.name}</td><td className="py-1.5 text-right tabular-nums">{t.rows.toLocaleString()}</td><td className="py-1.5 text-right tabular-nums">{mb(t.bytes)}</td></tr>)}</tbody>
          </table>
        </section>
        <ErrorLog />
      </div>

      <SettingsEditor />
    </div>
  )
}

function StatusTile({ label, ok, detail, warnOnly, pending }: { label: string; ok: boolean; detail: string; warnOnly?: boolean; pending?: boolean }) {
  const s = pending ? { icon: 'hourglass_empty', text: 'Checking…', cls: 'text-outline' } : ok ? { icon: 'check_circle', text: 'Operational', cls: 'text-[#15803d]' } : warnOnly ? { icon: 'warning', text: 'Attention', cls: 'text-[#b45309]' } : { icon: 'error', text: 'Problem', cls: 'text-error' }
  return (
    <div className="card p-4">
      <p className="text-xs font-bold text-on-surface-variant">{label}</p>
      <p className={clsx('mt-1 flex items-center gap-1 text-lg font-black', s.cls)}><Icon name={s.icon} fill />{s.text}</p>
      <p className="truncate text-[11px] text-outline" title={detail}>{detail}</p>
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
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title"><Icon name="bar_chart" /> Daily activity</h2>
        <div className="flex gap-1">
          {['7', '30', '90'].map((d) => <button key={d} onClick={() => setDays(d)} className={clsx('chip !py-1 text-xs', days === d && 'chip-active')}>{d}d</button>)}
          <button onClick={() => setTable(!table)} className={clsx('chip !py-1 text-xs', table && 'chip-active')} aria-pressed={table}><Icon name="table_rows" className="text-sm" /></button>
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
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="section-title"><Icon name="bug_report" /> Client errors</h2>{!!q.data?.length && <button className="btn-ghost text-xs" onClick={clear}>Clear all</button>}</div>
      {q.data?.length === 0 && <p className="text-sm text-outline">No errors logged. 🎉</p>}
      <div className="max-h-80 space-y-2 overflow-y-auto">
        {q.data?.map((e) => (
          <details key={e.id} className="rounded-lg bg-surface-container-low p-2 text-xs">
            <summary className="cursor-pointer"><b className="text-error">{e.message.slice(0, 140)}</b> <span className="text-outline">• {timeAgo(e.created_at)} • {e.url}</span></summary>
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
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="section-title"><Icon name="tune" /> Platform settings</h2><button className="btn-navy" onClick={save} disabled={busy || (!draft && gpa === null)}>{busy ? <Spinner className="h-4 w-4" /> : 'Save changes'}</button></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <Toggle label="Maintenance mode (shows a banner; students can still read)" on={!!s.maintenance?.enabled} set={(v) => set({ maintenance: { message: s.maintenance?.message ?? '', enabled: v } })} />
          <input className="input" aria-label="Maintenance message" value={s.maintenance?.message ?? ''} onChange={(e) => set({ maintenance: { enabled: !!s.maintenance?.enabled, message: e.target.value } })} />
          <Toggle label="Home banner" on={!!s.banner?.enabled} set={(v) => set({ banner: { title: s.banner?.title ?? '', subtitle: s.banner?.subtitle ?? '', enabled: v } })} />
          <div className="grid grid-cols-2 gap-2">
            <input className="input" aria-label="Banner title" value={s.banner?.title ?? ''} onChange={(e) => set({ banner: { ...s.banner!, title: e.target.value } })} />
            <input className="input" aria-label="Banner subtitle" value={s.banner?.subtitle ?? ''} onChange={(e) => set({ banner: { ...s.banner!, subtitle: e.target.value } })} />
          </div>
          <label className="label" htmlFor="s-portal">Student portal URL</label>
          <input id="s-portal" className="input" value={s.student_portal_url ?? ''} onChange={(e) => set({ student_portal_url: e.target.value })} />
          <p className="label">SRC support contact</p>
          <div className="grid grid-cols-3 gap-2">
            {(['email', 'phone', 'whatsapp'] as const).map((k) => <input key={k} className="input" aria-label={`Support ${k}`} placeholder={k} value={s.support_contact?.[k] ?? ''} onChange={(e) => set({ support_contact: { email: '', phone: '', whatsapp: '', ...s.support_contact, [k]: e.target.value } })} />)}
          </div>
        </div>
        <div className="space-y-3">
          <p className="label">Feature switches</p>
          {Object.entries(s.features ?? {}).map(([k, v]) => <Toggle key={k} label={k.replace('_', ' ')} on={v} set={(x) => set({ features: { ...s.features, [k]: x } })} />)}
          <label className="label" htmlFor="s-gpa">GPA grading scale (JSON)</label>
          <textarea id="s-gpa" className="input h-40 font-mono text-[11px]" spellCheck={false} value={gpa ?? JSON.stringify(s.gpa_scale ?? [], null, 1)} onChange={(e) => setGpa(e.target.value)} />
        </div>
      </div>
    </section>
  )
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-container-low p-3 text-sm capitalize">
      {label}
      <input type="checkbox" className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-outline-variant transition before:block before:h-4 before:w-4 before:translate-x-0.5 before:rounded-full before:bg-white before:transition checked:bg-primary checked:before:translate-x-[18px]" checked={on} onChange={(e) => set(e.target.checked)} />
    </label>
  )
}
