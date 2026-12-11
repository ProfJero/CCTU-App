import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { EmptyState, ErrorState, Icon, PageHeader, Skeleton } from '../../components/ui'
import type { ClassTimetableData, ExamTimetableData } from '../../lib/types'
import { DAYS, SCHOOLS } from '../../lib/utils'
import { useTimetables } from './shared'

export default function TimetablePage() {
  const { profile } = useAuth()
  const tt = useTimetables()
  const [params, setParams] = useSearchParams()
  const kind = (params.get('kind') === 'exam' ? 'exam' : 'class') as 'class' | 'exam'
  const [school, setSchool] = useState('')
  const [dept, setDept] = useState('')
  const [level, setLevel] = useState('')

  const rows = useMemo(() => (tt.data ?? []).filter((t) => t.kind === kind), [tt.data, kind])
  const schools = SCHOOLS.filter((s) => rows.some((r) => r.school === s.key))
  const depts = [...new Map(rows.filter((r) => r.school === school).map((r) => [r.department_key, r.department_name])).entries()]
  const levels = rows.filter((r) => r.school === school && r.department_key === dept).map((r) => r.level)
  const current = rows.find((r) => r.school === school && r.department_key === dept && r.level === level)

  // Preselect the student's own department when it has a timetable.
  useEffect(() => {
    if (!rows.length) return
    const mine = rows.find((r) => r.department_name === profile?.department) ?? null
    setSchool(mine?.school ?? '')
    setDept(mine?.department_key ?? '')
    setLevel(mine ? (rows.find((r) => r.department_key === mine.department_key && r.level === profile?.level)?.level ?? '') : '')
  }, [rows, profile?.department, profile?.level])

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon="calendar_month" title="Timetables" subtitle="Find your class and examination schedules by school, department and level." />
      <div className="no-print mb-4 flex rounded-xl bg-white p-1 shadow-sm">
        {(['class', 'exam'] as const).map((k) => (
          <button key={k} onClick={() => setParams({ kind: k })} className={clsx('flex-1 rounded-lg py-2 text-sm font-bold', kind === k ? 'bg-primary text-white' : 'text-on-surface-variant')}>
            {k === 'class' ? 'Class Timetable' : 'Exam Timetable'}
          </button>
        ))}
      </div>
      <div className="no-print card mb-4 grid gap-3 p-4 md:grid-cols-3">
        <div><label className="label" htmlFor="tt-school">School</label>
          <select id="tt-school" className="input" value={school} onChange={(e) => { setSchool(e.target.value); setDept(''); setLevel('') }}>
            <option value="">Select school</option>{schools.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select></div>
        <div><label className="label" htmlFor="tt-dept">Department</label>
          <select id="tt-dept" className="input" value={dept} disabled={!school} onChange={(e) => { setDept(e.target.value); setLevel('') }}>
            <option value="">Select department</option>{depts.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select></div>
        <div><label className="label" htmlFor="tt-level">Level</label>
          <select id="tt-level" className="input" value={level} disabled={!dept} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Select level</option>{levels.map((l) => <option key={l} value={l}>{kind === 'class' ? `Level ${l}` : l}</option>)}
          </select></div>
      </div>
      {tt.isLoading && <Skeleton className="h-64" />}
      {tt.error && <ErrorState error={tt.error} retry={() => tt.refetch()} />}
      {tt.data && !current && <EmptyState icon="calendar_month" title="Select your school, department and level">Only published timetables are listed. Ask your course rep if yours is missing.</EmptyState>}
      {current && (
        <section className="card p-4 md:p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-outline">{kind === 'class' ? 'Class timetable' : 'Examination timetable'}</p>
              <h2 className="text-lg font-extrabold text-primary">{current.department_name} — {kind === 'class' ? `Level ${current.level}` : current.level}</h2>
            </div>
            <button className="no-print btn-outline !py-1.5 text-xs" onClick={() => window.print()}><Icon name="print" className="text-base" /> Print</button>
          </div>
          {kind === 'class' ? <ClassView data={current.data as ClassTimetableData} /> : <ExamView data={current.data as ExamTimetableData} />}
        </section>
      )}
    </div>
  )
}

function ClassView({ data }: { data: ClassTimetableData }) {
  const days = DAYS.filter((d) => data.timetable?.[d]?.length)
  const today = DAYS[(new Date().getDay() + 6) % 7]
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {days.map((d) => (
          <div key={d} className={clsx('rounded-xl border p-3', d === today ? 'border-secondary-container bg-secondary-container/10' : 'border-outline-variant/50')}>
            <h3 className="mb-2 flex items-center justify-between text-sm font-extrabold capitalize text-primary">{d}{d === today && <span className="text-[10px] uppercase text-secondary">Today</span>}</h3>
            <ul className="space-y-2">
              {data.timetable[d]!.map((s, i) => (
                <li key={i} className="rounded-lg bg-surface-container-low p-2 text-xs">
                  <p className="font-bold">{s.time}</p>
                  {s.subject && <p>{s.subject}</p>}
                  <p className="text-on-surface-variant">{[s.room && `Room ${s.room}`, s.lecturer && `Lecturer ${s.lecturer}`].filter(Boolean).join(' • ')}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {data.subjects && Object.keys(data.subjects).length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-bold text-primary">Courses this semester</h3>
          <ul className="grid gap-1 text-xs sm:grid-cols-2">
            {Object.entries(data.subjects).map(([code, name]) => <li key={code}><span className="font-bold">{code}</span> — {name}</li>)}
          </ul>
        </div>
      )}
    </>
  )
}

function ExamView({ data }: { data: ExamTimetableData }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-outline-variant text-xs uppercase text-outline"><th className="py-2 pr-3">Day</th><th className="py-2 pr-3">Course</th><th className="py-2 pr-3">Time</th><th className="py-2">Venue</th></tr></thead>
        <tbody>
          {data.courses.map((c, i) => (
            <tr key={i} className="border-b border-outline-variant/40">
              <td className="py-2 pr-3 capitalize">{c.date ?? c.day}</td>
              <td className="py-2 pr-3 font-bold text-primary">{c.code}</td>
              <td className="py-2 pr-3">{c.time}</td>
              <td className="py-2">{c.venue ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
