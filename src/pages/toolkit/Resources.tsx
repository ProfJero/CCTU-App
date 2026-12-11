import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { ChipRow, EmptyState, ErrorState, Icon, PageHeader, SearchBox, Skeleton } from '../../components/ui'
import { supabase, unwrap } from '../../lib/supabase'
import type { Resource } from '../../lib/types'
import { LEVELS, safeUrl, SCHOOLS } from '../../lib/utils'

const CAT_LABEL: Record<string, string> = { past_questions: 'Past Questions', lecture_notes: 'Lecture Notes', slides: 'Slides', textbooks: 'Textbooks', assignments: 'Assignments' }
const FILE_ICON: Record<string, string> = { pdf: 'picture_as_pdf', doc: 'description', docx: 'description', ppt: 'slideshow', pptx: 'slideshow', zip: 'folder_zip' }

/** Shared page for past questions and course materials (both live in `resources`). */
export default function ResourcesPage({ kind }: { kind: 'past_question' | 'material' }) {
  const { profile } = useAuth()
  const [faculty, setFaculty] = useState('all')
  const [level, setLevel] = useState('all')
  const [search, setSearch] = useState('')
  const q = useQuery({
    queryKey: ['resources', kind],
    staleTime: 30 * 60_000,
    queryFn: async () => unwrap(await supabase.from('resources').select('*').eq('kind', kind).order('course_code').limit(500)) as Resource[],
  })
  const items = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter((r) => (faculty === 'all' || r.faculty === faculty) && (level === 'all' || r.level === level) && (!s || `${r.course_code} ${r.course_name} ${r.title}`.toLowerCase().includes(s)))
  }, [q.data, faculty, level, search])
  const isPQ = kind === 'past_question'

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon={isPQ ? 'quiz' : 'menu_book'} title={isPQ ? 'Past Questions' : 'Course Materials'} subtitle={isPQ ? 'Prepare smarter with past examination papers from every school.' : 'Lecture notes, slides and textbooks shared by your departments.'} />
      <div className="mb-3"><SearchBox value={search} onChange={setSearch} placeholder="Search by course code or name…" /></div>
      <div className="mb-2"><ChipRow value={faculty} onChange={setFaculty} options={[{ value: 'all', label: 'All schools' }, ...SCHOOLS.map((s) => ({ value: s.key, label: s.name.replace('School of ', '') }))]} /></div>
      <div className="mb-4"><ChipRow value={level} onChange={setLevel} options={[{ value: 'all', label: 'All levels' }, ...LEVELS.map((l) => ({ value: l, label: `Level ${l}` }))]} /></div>
      {q.isLoading && <div className="grid gap-3 md:grid-cols-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.data && items.length === 0 && <EmptyState title="Nothing found">{profile?.role !== 'student' ? 'Add resources from the Admin panel.' : 'Try a different filter or check back later.'}</EmptyState>}
      <div className="grid gap-3 md:grid-cols-2">
        {items.map((r) => {
          const href = safeUrl(r.file_url)
          return (
            <article key={r.id} className="card flex gap-3 p-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-error-container/50 text-error"><Icon name={FILE_ICON[r.file_type] ?? 'draft'} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-secondary">{r.course_code}{r.year ? ` • ${r.year}` : ''}{r.semester ? ` • Sem ${r.semester}` : ''}</p>
                <h3 className="font-bold text-primary">{r.title}</h3>
                <p className="truncate text-xs text-on-surface-variant">{r.course_name}{r.level ? ` • Level ${r.level}` : ''} • {CAT_LABEL[r.category] ?? r.category}</p>
                <div className="mt-2 flex items-center gap-3">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="btn-navy !py-1.5 text-xs"><Icon name="download" className="text-base" /> Open {r.file_type.toUpperCase()}</a>
                  ) : (
                    <span className="text-xs italic text-outline">File coming soon</span>
                  )}
                  {r.file_size && <span className="text-[11px] text-outline">{r.file_size}</span>}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
