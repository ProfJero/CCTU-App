import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from '../../lib/supabase'
import type { EventItem, Task, Timetable } from '../../lib/types'

/** All timetables are small (a few dozen rows): fetch once an hour and filter in the browser. */
export function useTimetables() {
  return useQuery({
    queryKey: ['timetables'],
    staleTime: 60 * 60_000,
    queryFn: async () => unwrap(await supabase.from('timetables').select('*').order('department_name').order('level')) as Timetable[],
  })
}

export function useTasks() {
  return useQuery({
    queryKey: ['tasks'],
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await supabase.from('tasks').select('*').order('completed').order('deadline', { nullsFirst: false }).limit(100)) as Task[],
  })
}

export function useAcademicEvents() {
  return useQuery({
    queryKey: ['events', 'all'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const from = new Date()
      from.setMonth(from.getMonth() - 1)
      return unwrap(await supabase.from('events').select('*').eq('published', true).gte('starts_on', from.toISOString().slice(0, 10)).order('starts_on').limit(200)) as EventItem[]
    },
  })
}

/** Build a minimal iCalendar file so students can add events to Google/Apple calendars. */
export function eventsToIcs(events: EventItem[]): string {
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n')
  const day = (d: string) => d.replace(/-/g, '')
  const nextDay = (d: string) => {
    const x = new Date(d + 'T00:00:00Z')
    x.setUTCDate(x.getUTCDate() + 1)
    return x.toISOString().slice(0, 10).replace(/-/g, '')
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CCTU SRC//App//EN', 'CALSCALE:GREGORIAN']
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@cctu.pages.dev`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(e.starts_on)}`,
      `DTEND;VALUE=DATE:${nextDay(e.ends_on ?? e.starts_on)}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      ...(e.description ? [`DESCRIPTION:${esc(e.description.slice(0, 500))}`] : []),
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const EVENT_COLORS: Record<string, string> = {
  semester: 'bg-primary-container text-white',
  registration: 'bg-secondary-container text-primary',
  examination: 'bg-error text-white',

  holiday: 'bg-green-600 text-white',


  src: 'bg-primary text-secondary-container',
}
