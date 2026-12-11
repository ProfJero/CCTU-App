import { describe, expect, it, beforeEach } from 'vitest'
import { communityRedirect, isActivePath, GROUPS, PRIMARY } from '../components/nav'
import { liveBanners } from '../components/Slideshow'
import { validBannerLink } from '../admin/Extras'
import { isSafeHttps, normalizeHttps, hostOf, academicYear, STUDENT_ID_RE, normalizeStudentId } from './utils'
import { dismissedRecently, rememberDismissal, DISMISS_DAYS } from './pwa'
import type { Banner } from './types'

describe('community redirects', () => {
  it('maps old ?tab= links to real routes', () => {
    expect(communityRedirect('')).toBe('/community/social')
    expect(communityRedirect('?tab=social')).toBe('/community/social')
    expect(communityRedirect('?tab=lostfound')).toBe('/community/lost-found')
    expect(communityRedirect('?tab=market')).toBe('/community/marketplace')
    expect(communityRedirect('?tab=executives')).toBe('/community/executives')
    expect(communityRedirect('?tab=nonsense')).toBe('/community/social')
  })
  it('keeps other query parameters', () => {
    expect(communityRedirect('?tab=social&tag=exams')).toBe('/community/social?tag=exams')
  })
})

describe('nav', () => {
  it('highlights the right item', () => {
    expect(isActivePath('/community/social', '/community/social')).toBe(true)
    expect(isActivePath('/post/abc', '/community/social')).toBe(true)
    expect(isActivePath('/toolkit/gpa', '/toolkit')).toBe(true)
    expect(isActivePath('/toolkitx', '/toolkit')).toBe(false)
    expect(isActivePath('/toolkit', '/toolkit#tasks')).toBe(false)
  })
  it('has the grouped More menu from the spec', () => {
    const labels = Object.fromEntries(GROUPS.map((g) => [g.title, g.items.map((i) => i.label)]))
    expect(labels.Community).toEqual(['Social Hub', 'Lost & Found', 'Marketplace', 'Clubs'])
    expect(labels.Campus).toEqual(['Events', 'Hostels', 'Directory', 'Documents'])
    expect(labels.SRC).toEqual(['SRC Voice', 'Executives'])
    expect(labels.Services).toEqual(['Data & SMS'])
    expect(labels.Me).toEqual(['Profile & ID', 'Tasks', 'Settings'])
    expect(PRIMARY.length).toBeLessThanOrEqual(4)
  })
})

describe('banners', () => {
  const b = (o: Partial<Banner>): Banner => ({ id: 'x', title: '', subtitle: null, image_url: '/a.png', alt_text: 'a', link_url: null, cta_label: null, sort_order: 0, active: true, starts_at: null, ends_at: null, created_at: '', ...o })
  it('keeps active, in-date slides in order', () => {
    const now = new Date('2026-12-11T12:00:00Z')
    const rows = [
      b({ id: 'late', sort_order: 3 }),
      b({ id: 'first', sort_order: 1 }),
      b({ id: 'off', active: false }),
      b({ id: 'future', starts_at: '2026-12-12T00:00:00Z' }),
      b({ id: 'ended', ends_at: '2026-12-10T00:00:00Z' }),
      b({ id: 'window', sort_order: 2, starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z' }),
    ]
    expect(liveBanners(rows, now).map((r) => r.id)).toEqual(['first', 'window', 'late'])
  })
  it('validates links', () => {
    expect(validBannerLink('')).toBe(true)
    expect(validBannerLink('/events')).toBe(true)
    expect(validBannerLink('https://cctu.edu.gh/news')).toBe(true)
    expect(validBannerLink('//evil.com')).toBe(false)
    expect(validBannerLink('javascript:alert(1)')).toBe(false)
    expect(validBannerLink('http://example.com')).toBe(false)
  })
})

describe('card links', () => {
  it('accepts only https links to real hosts', () => {
    expect(isSafeHttps('https://instagram.com/someone')).toBe(true)
    expect(isSafeHttps('http://instagram.com/someone')).toBe(false)
    expect(isSafeHttps('javascript:alert(1)')).toBe(false)
    expect(isSafeHttps('https://localhost/x')).toBe(false)
    expect(isSafeHttps('https://a.com/"><script>')).toBe(false)
    expect(isSafeHttps('https://a.com/' + 'x'.repeat(300))).toBe(false)
  })
  it('normalizes typed links without upgrading other schemes', () => {
    expect(normalizeHttps('instagram.com/x')).toBe('https://instagram.com/x')
    expect(normalizeHttps('HTTPS://Site.com')).toBe('https://Site.com')
    expect(normalizeHttps('http://site.com')).toBe('http://site.com')
    expect(isSafeHttps(normalizeHttps('javascript:alert(1)'))).toBe(false)
    expect(hostOf('https://www.example.com/a')).toBe('example.com')
  })
  it('labels the academic year from August', () => {
    expect(academicYear(new Date('2026-07-31T12:00:00'))).toBe('2025/2026')
    expect(academicYear(new Date('2026-08-01T12:00:00'))).toBe('2026/2027')
  })
  it('uses one student ID format', () => {
    expect(STUDENT_ID_RE.test(normalizeStudentId(' 0521 123 456 '))).toBe(true)
    expect(STUDENT_ID_RE.test('E2E0001')).toBe(false)
    expect(STUDENT_ID_RE.test('1234567')).toBe(false)
  })
})

describe('install prompt dismissal', () => {
  beforeEach(() => localStorage.clear())
  it('stays hidden for 14 days after dismissal', () => {
    const t = Date.UTC(2026, 11, 1)
    expect(dismissedRecently(t)).toBe(false)
    rememberDismissal(t)
    expect(dismissedRecently(t + (DISMISS_DAYS - 1) * 86400_000)).toBe(true)
    expect(dismissedRecently(t + (DISMISS_DAYS + 1) * 86400_000)).toBe(false)
  })
  it('survives storage that throws', () => {
    const orig = Storage.prototype.getItem
    Storage.prototype.getItem = () => { throw new Error('blocked') }
    try { expect(() => dismissedRecently()).not.toThrow() } finally { Storage.prototype.getItem = orig }
  })
})
