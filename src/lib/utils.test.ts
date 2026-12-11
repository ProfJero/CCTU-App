import { describe, expect, it } from 'vitest'
import { classification, computeCgpa, computeGpa, DEFAULT_SCALE, dueLabel, gradeFromScore, isoDay, safeUrl } from './utils'
import { img, avatarUrl } from './media'
import { eventsToIcs } from '../pages/toolkit/shared'

describe('GPA', () => {
  it('maps scores to grade bands', () => {
    expect(gradeFromScore(80).grade).toBe('A')
    expect(gradeFromScore(79.9).grade).toBe('B+')
    expect(gradeFromScore(50).grade).toBe('D')
    expect(gradeFromScore(12).grade).toBe('F')
  })
  it('computes a credit-weighted GPA and ignores incomplete rows', () => {
    const r = computeGpa([{ credits: 3, grade: 'A' }, { credits: 2, grade: 'C' }, { credits: 0, grade: 'A' }, { credits: 3, grade: '' }])
    expect(r.credits).toBe(5)
    expect(r.gpa).toBe(3.2)
  })
  it('returns 0 for no courses', () => expect(computeGpa([]).gpa).toBe(0))
  it('combines previous record into CGPA', () => {
    expect(computeCgpa(3.0, 30, { credits: 15, points: 60 })).toBe(3.33)
    expect(computeCgpa(0, 0, { credits: 0, points: 0 })).toBe(0)
  })
  it('classifies', () => {
    expect(classification(3.6)).toBe('First Class')
    expect(classification(3.2)).toBe('Second Class (Upper)')
    expect(classification(1.5)).toBe('Below pass')
  })
  it('default scale is ordered high to low', () => {
    const mins = DEFAULT_SCALE.map((b) => b.min)
    expect([...mins].sort((a, b) => b - a)).toEqual(mins)
  })
})

describe('safety helpers', () => {
  it('only allows http(s) URLs', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeUrl('data:text/html,hi')).toBeUndefined()
    expect(safeUrl('https://res.cloudinary.com/x/raw/upload/a.pdf')).toBe('https://res.cloudinary.com/x/raw/upload/a.pdf')
    expect(safeUrl(null)).toBeUndefined()
  })
  it('adds Cloudinary delivery transforms only to Cloudinary images', () => {
    expect(img('https://res.cloudinary.com/demo/image/upload/v1/cctu/a.jpg', 400)).toBe('https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/v1/cctu/a.jpg')
    expect(img('/images/news-1.webp')).toBe('/images/news-1.webp')
    expect(img(null)).toBe('')
  })
  it('builds local initials avatars with no markup injection', () => {
    expect(avatarUrl('Ama Mensah')).toMatch(/^data:image\/svg\+xml,/)
    expect(decodeURIComponent(avatarUrl('Ama Mensah'))).toContain('>AM<')
    expect(decodeURIComponent(avatarUrl('<script> x'))).not.toContain('<script')
  })
})

describe('dates', () => {
  it('formats due labels', () => {
    expect(dueLabel(isoDay())).toBe('Due today')
    expect(dueLabel(isoDay(new Date(Date.now() + 86_400_000)))).toMatch(/tomorrow/i)
  })
  it('builds a valid iCalendar file with escaped text', () => {
    const ics = eventsToIcs([{ id: 'e1', title: 'Exams; Week, 1', description: 'a\nb', type: 'examination', starts_on: '2027-01-05', ends_on: '2027-01-09', start_time: null, location: 'Main hall', image_url: null, rsvp_enabled: false, rsvp_count: 0, capacity: null, reminder_days: 1 }])
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('SUMMARY:Exams\\; Week\\, 1')
    expect(ics).toContain('DTSTART;VALUE=DATE:20270105')
    expect(ics).toContain('DTEND;VALUE=DATE:20270110')
    expect(ics).toContain('DESCRIPTION:a\\nb')
  })
})
