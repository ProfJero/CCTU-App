import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState, type FormEvent } from 'react'
import { Badge, EmptyState, ErrorState, Icon, PageHeader, Skeleton, Spinner, useToast } from '../components/ui'
import { friendlyError, supabase, unwrap } from '../lib/supabase'
import type { Feedback } from '../lib/types'
import { timeAgo } from '../lib/utils'

export const FEEDBACK_CATEGORIES = ['Academic', 'Accommodation', 'Welfare', 'Facilities', 'Security', 'Transport', 'SRC Services', 'Suggestion', 'Other']
export const FEEDBACK_TONE: Record<Feedback['status'], 'gold' | 'navy' | 'green' | 'grey'> = { open: 'gold', in_review: 'navy', resolved: 'green', closed: 'grey' }

export default function VoicePage() {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({ category: 'Academic', subject: '', message: '', anonymous: false })
  const [busy, setBusy] = useState(false)
  const mine = useQuery({
    queryKey: ['my-feedback'],
    staleTime: 2 * 60_000,
    queryFn: async () => unwrap(await supabase.from('feedback').select('*').order('created_at', { ascending: false }).limit(30)) as Feedback[],
  })
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('feedback').insert(f)
    setBusy(false)
    if (error) return toast(friendlyError(error), true)
    toast('Thank you! Your concern has been sent to the SRC.')
    setF({ category: 'Academic', subject: '', message: '', anonymous: false })
    void qc.invalidateQueries({ queryKey: ['my-feedback'] })
  }
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="support_agent" title="SRC Voice" subtitle="Raise a concern, report a problem or suggest an idea. Track the SRC’s response right here." />
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={submit} className="card space-y-3 p-5">
          <h2 className="section-title"><Icon name="edit_note" /> New submission</h2>
          <div role="group" aria-labelledby="voice-cat-label"><span id="voice-cat-label" className="label">Category</span>
            <div className="flex flex-wrap gap-1.5">{FEEDBACK_CATEGORIES.map((c) => <button type="button" key={c} aria-pressed={f.category === c} onClick={() => setF({ ...f, category: c })} className={clsx('chip', f.category === c && 'chip-active')}>{c}</button>)}</div>
          </div>
          <div><label className="label" htmlFor="v-subj">Subject *</label><input id="v-subj" className="input" required minLength={3} maxLength={140} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
          <div><label className="label" htmlFor="v-msg">Details *</label><textarea id="v-msg" className="input h-32" required minLength={10} maxLength={3000} placeholder="What happened, where, and what would you like the SRC to do?" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-surface-container-low p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} />
            <span><b>Submit anonymously</b><br /><span className="text-xs text-on-surface-variant">SRC admins won’t see your name or student ID in the app. Your submission stays linked to your account in the database so you can track replies here.</span></span>
          </label>
          <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Send to SRC'}</button>
        </form>
        <section>
          <h2 className="section-title mb-3"><Icon name="history" /> My submissions</h2>
          {mine.isLoading && <Skeleton className="h-32" />}
          {mine.error && <ErrorState error={mine.error} retry={() => mine.refetch()} />}
          {mine.data?.length === 0 && <EmptyState icon="inbox" title="Nothing submitted yet" />}
          <div className="space-y-3">
            {mine.data?.map((fb) => (
              <article key={fb.id} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="text-[11px] font-bold uppercase text-secondary">{fb.category}{fb.anonymous ? ' • anonymous' : ''}</p><h3 className="font-bold text-primary">{fb.subject}</h3></div>
                  <Badge tone={FEEDBACK_TONE[fb.status]}>{fb.status.replace('_', ' ')}</Badge>
                </div>
                <p className="mt-1 line-clamp-3 text-sm text-on-surface-variant">{fb.message}</p>
                {fb.admin_response && <p className="mt-2 rounded-lg border-l-4 border-secondary-container bg-surface-container-low p-2 text-sm"><b className="text-primary">SRC response:</b> {fb.admin_response}</p>}
                <p className="mt-2 text-[11px] text-outline">Sent {timeAgo(fb.created_at)}{fb.updated_at !== fb.created_at ? ` • updated ${timeAgo(fb.updated_at)}` : ''}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
