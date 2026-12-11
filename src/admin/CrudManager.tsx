import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { ImagePicker } from '../components/ImagePicker'
import { EmptyState, ErrorState, Icon, Modal, SearchBox, Skeleton, Spinner, useConfirm, useToast } from '../components/ui'
import { img, uploadMedia } from '../lib/media'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Collection, Field } from './config'

type Row = Record<string, any>

export function CrudManager({ c }: { c: Collection }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [editing, setEditing] = useState<Row | null>(null)
  const [search, setSearch] = useState('')
  const q = useQuery({
    queryKey: ['admin', c.table],
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from(c.table).select('*').order(c.order, { ascending: c.ascending ?? true }).limit(500)) as Row[],
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', c.table] })
    for (const k of c.invalidate) void qc.invalidateQueries({ queryKey: [k] })
  }
  const rows = (q.data ?? []).filter((r) => !search || c.title(r).toLowerCase().includes(search.toLowerCase()))

  async function remove(r: Row) {
    if (!(await confirm(`Delete “${c.title(r)}”? This cannot be undone.`))) return
    const { error } = await supabase.from(c.table).delete().eq('id', r.id)
    if (error) return toast(friendlyError(error), true)
    toast('Deleted')
    refresh()
  }

  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="flex-1"><SearchBox value={search} onChange={setSearch} placeholder={`Search ${c.label.toLowerCase()}…`} /></div>
        <button className="btn-gold" onClick={() => setEditing({})}><Icon name="add" className="text-base" /> New</button>
      </div>
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data && rows.length === 0 && <EmptyState icon={c.icon} title={`No ${c.label.toLowerCase()} yet`} />}
      <div className="card divide-y divide-outline-variant/40">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-3 p-3">
            {c.image && (r[c.image] ? <img src={img(r[c.image], 120)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-surface-container-low text-outline"><Icon name={c.icon} /></span>)}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-primary">{c.title(r)}</p>
              {c.subtitle && <p className="truncate text-[11px] text-on-surface-variant">{c.subtitle(r)}</p>}
            </div>
            <button className="btn-ghost !px-2" aria-label="Edit" onClick={() => setEditing(r)}><Icon name="edit" className="text-lg" /></button>
            <button className="btn-ghost !px-2 text-error" aria-label="Delete" onClick={() => remove(r)}><Icon name="delete" className="text-lg" /></button>
          </div>
        ))}
      </div>
      {editing && <Editor c={c} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh() }} />}
      {dialog}
    </div>
  )
}

function initial(c: Collection, row: Row) {
  const v: Row = {}
  for (const f of c.fields) {
    const cur = row[f.name] ?? f.default ?? (f.type === 'bool' ? false : '')
    v[f.name] = f.type === 'tags' ? (Array.isArray(cur) ? cur.join(', ') : cur) : f.type === 'json' ? JSON.stringify(cur, null, 2) : f.type === 'time' && cur ? String(cur).slice(0, 5) : cur
  }
  return v
}

function Editor({ c, row, onClose, onSaved }: { c: Collection; row: Row; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [v, setV] = useState<Row>(() => initial(c, row))
  const [busy, setBusy] = useState(false)
  const isNew = !row.id

  async function submit(e: FormEvent) {
    e.preventDefault()
    const out: Row = {}
    for (const f of c.fields) {
      const x = v[f.name]
      if (f.type === 'number') out[f.name] = x === '' || x == null ? null : Number(x)
      else if (f.type === 'tags') out[f.name] = String(x ?? '').split(',').map((s) => s.trim()).filter(Boolean)
      else if (f.type === 'json') {
        try { out[f.name] = JSON.parse(x) } catch { return toast(`${f.label}: invalid JSON`, true) }
      } else if (f.type === 'bool') out[f.name] = !!x
      else out[f.name] = x === '' ? null : x
    }
    setBusy(true)
    const { error } = isNew ? await supabase.from(c.table).insert(out) : await supabase.from(c.table).update(out).eq('id', row.id)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast(isNew ? 'Created' : 'Saved')
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={`${isNew ? 'New' : 'Edit'} ${c.label.replace(/s$/, '')}`} wide>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        {c.fields.map((f) => (
          <div key={f.name} className={f.wide || f.type === 'textarea' || f.type === 'json' ? 'sm:col-span-2' : ''}>
            <FieldInput f={f} value={v[f.name]} onChange={(x) => setV((p) => ({ ...p, [f.name]: x }))} />
          </div>
        ))}
        <div className="flex gap-2 sm:col-span-2">
          <button type="button" className="btn-outline flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-navy flex-1" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

function FieldInput({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  const id = `f-${f.name}`
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  if (f.type === 'bool') return (
    <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-surface-container-low p-3 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {f.label}
    </label>
  )
  const label = <label className="label" htmlFor={id}>{f.label}{f.required && ' *'}</label>
  switch (f.type) {
    case 'textarea': return <>{label}<textarea id={id} className="input h-28" required={f.required} maxLength={10000} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></>
    case 'json': return <>{label}<textarea id={id} className="input h-64 font-mono text-xs" required={f.required} spellCheck={false} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></>
    case 'select': return <>{label}<select id={id} className="input" required={f.required} value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></>
    case 'image': return <><span className="label">{f.label}</span><ImagePicker folder={f.folder!} value={value || null} onChange={(u) => onChange(u ?? '')} compact /></>
    case 'file': return (
      <>
        {label}
        <div className="flex gap-2">
          <input id={id} className="input flex-1" placeholder="https://… or upload" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
          <input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.txt" onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            setUploading(true)
            try { onChange(await uploadMedia(file, f.folder!, 'raw')); toast('File uploaded') } catch (err) { toast((err as Error).message, true) }
            setUploading(false)
          }} />
          <button type="button" className="btn-outline" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? <Spinner className="h-4 w-4" /> : <Icon name="upload" className="text-base" />}</button>
        </div>
      </>
    )
    default: return <>{label}<input id={id} className="input" type={f.type === 'tags' ? 'text' : f.type} required={f.required} placeholder={f.placeholder} maxLength={f.type === 'text' || f.type === 'tags' ? 500 : undefined} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></>
  }
}
