import { useEffect, useState } from 'react'
import { Icon, PageHeader } from '../../components/ui'
import { useGpaScale } from '../../lib/hooks'
import { classification, computeCgpa, computeGpa, gradeFromScore } from '../../lib/utils'

interface Row { code: string; credits: string; grade: string; score: string }
const STORE = 'cctu.gpa.v1'
const blank = (): Row => ({ code: '', credits: '3', grade: '', score: '' })

/** Entirely client-side: entries are saved in localStorage only (zero database cost, private to the device). */
export default function GpaPage() {
  const scale = useGpaScale()
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) ?? '') as { rows: Row[]; prev: string; prevCredits: string; target: string } } catch { return null } })()
  const [rows, setRows] = useState<Row[]>(saved?.rows?.length ? saved.rows : [blank(), blank(), blank(), blank()])
  const [prev, setPrev] = useState(saved?.prev ?? '')
  const [prevCredits, setPrevCredits] = useState(saved?.prevCredits ?? '')
  const [target, setTarget] = useState(saved?.target ?? '')

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify({ rows, prev, prevCredits, target })) }, [rows, prev, prevCredits, target])

  const entries = rows.map((r) => ({ credits: Number(r.credits), grade: r.score !== '' ? gradeFromScore(Number(r.score), scale).grade : r.grade }))
  const sem = computeGpa(entries, scale)
  const pc = Number(prevCredits) || 0
  const pg = Math.min(4, Number(prev) || 0)
  const cgpa = pc ? computeCgpa(pg, pc, sem) : sem.gpa
  const totalCredits = pc + sem.credits

  // What average GPA is needed over the next N credits to hit the target?
  const nextCredits = 18
  const tgt = Number(target)
  const needed = tgt > 0 && totalCredits ? Math.round((((tgt * (totalCredits + nextCredits)) - cgpa * totalCredits) / nextCredits) * 100) / 100 : null

  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="calculate" title="GPA Calculator" subtitle="Work out your semester GPA and CGPA. Your entries stay on this device only." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card p-4 md:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title"><Icon name="list_alt" /> This semester</h2>
            <button className="btn-ghost text-xs" onClick={() => { setRows([blank(), blank(), blank(), blank()]); setPrev(''); setPrevCredits(''); setTarget('') }}>Reset</button>
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_80px_90px_90px_32px] gap-2 px-1 text-[11px] font-bold uppercase text-outline sm:grid">
            <span>Course</span><span>Credits</span><span>Score %</span><span>Grade</span><span />
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => {
              const auto = r.score !== '' ? gradeFromScore(Number(r.score), scale).grade : null
              return (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_70px] gap-2 rounded-xl border border-outline-variant/40 p-2 sm:grid-cols-[minmax(0,1fr)_80px_90px_90px_32px] sm:border-0 sm:p-0">
                  <input aria-label={`Course ${i + 1}`} className="input col-span-2 sm:col-span-1" placeholder={`Course ${i + 1} (optional)`} maxLength={20} value={r.code} onChange={(e) => set(i, { code: e.target.value })} />
                  <input aria-label="Credits" className="input" type="number" min={0} max={12} inputMode="numeric" value={r.credits} onChange={(e) => set(i, { credits: e.target.value })} />
                  <input aria-label="Score" className="input" type="number" min={0} max={100} inputMode="decimal" placeholder="—" value={r.score} onChange={(e) => set(i, { score: e.target.value })} />
                  <select aria-label="Grade" className="input" value={auto ?? r.grade} disabled={!!auto} onChange={(e) => set(i, { grade: e.target.value })}>
                    <option value="">Grade</option>
                    {scale.map((b) => <option key={b.grade} value={b.grade}>{b.grade} ({b.point})</option>)}
                  </select>
                  <button aria-label="Remove course" className="text-outline hover:text-error" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blank()])}><Icon name="close" /></button>
                </div>
              )
            })}
          </div>
          <button className="btn-outline mt-3 w-full text-xs" onClick={() => setRows([...rows, blank()])} disabled={rows.length >= 15}><Icon name="add" className="text-base" /> Add course</button>

          <h2 className="section-title mt-6"><Icon name="history" /> Previous record (optional)</h2>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="g-prev">Current CGPA</label><input id="g-prev" className="input" type="number" min={0} max={4} step="0.01" value={prev} onChange={(e) => setPrev(e.target.value)} /></div>
            <div><label className="label" htmlFor="g-pc">Credits completed</label><input id="g-pc" className="input" type="number" min={0} max={400} value={prevCredits} onChange={(e) => setPrevCredits(e.target.value)} /></div>
          </div>
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl bg-gradient-to-br from-primary-container to-primary p-5 text-white shadow-lg">
            <p className="text-xs uppercase tracking-wider text-white/70">Semester GPA</p>
            <p className="text-5xl font-black">{sem.gpa.toFixed(2)}</p>
            <p className="text-xs text-white/70">{sem.credits} credits • {sem.points.toFixed(1)} grade points</p>
            <div className="my-4 h-px bg-white/15" />
            <p className="text-xs uppercase tracking-wider text-white/70">Cumulative GPA</p>
            <p className="text-3xl font-black text-secondary-container">{cgpa.toFixed(2)}</p>
            <p className="text-sm font-semibold">{totalCredits ? classification(cgpa) : '—'}</p>
          </div>
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-bold text-primary">Target planner</h3>
            <label className="label" htmlFor="g-target">Target CGPA</label>
            <input id="g-target" className="input" type="number" min={0} max={4} step="0.1" placeholder="e.g. 3.6" value={target} onChange={(e) => setTarget(e.target.value)} />
            {needed !== null && (
              <p className="mt-2 text-xs text-on-surface-variant">
                {needed > 4 ? <>Reaching <b>{tgt}</b> next semester isn’t possible with {nextCredits} credits — plan across more semesters.</>
                  : needed <= 0 ? <>You’re already above <b>{tgt}</b>. Keep it up! 🎉</>
                  : <>You need an average GPA of <b className="text-primary">{needed.toFixed(2)}</b> over your next {nextCredits} credits.</>}
              </p>
            )}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-bold text-primary">Grading scale</h3>
            <table className="w-full text-xs"><tbody>
              {scale.map((b) => <tr key={b.grade} className="border-b border-outline-variant/30 last:border-0"><td className="py-1 font-bold">{b.grade}</td><td>{b.min}%+</td><td className="text-right">{b.point.toFixed(1)}</td></tr>)}
            </tbody></table>
            <p className="mt-2 text-[10px] text-outline">Always confirm official results on the Student Portal.</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
