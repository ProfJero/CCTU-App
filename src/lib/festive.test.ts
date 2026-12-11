import { describe, expect, it } from 'vitest'
import { activeTheme, easterSunday, farmersDay, festiveConfig, FESTIVE_THEMES, nextStart } from './festive'

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12)
const theme = (id: string) => FESTIVE_THEMES.find((t) => t.id === id)!

describe('festive calendar', () => {
  it('computes Easter and Farmers’ Day', () => {
    expect(easterSunday(2026).toDateString()).toBe(new Date(2026, 3, 5).toDateString())
    expect(easterSunday(2027).toDateString()).toBe(new Date(2027, 2, 28).toDateString())
    expect(farmersDay(2026).toDateString()).toBe(new Date(2026, 11, 4).toDateString())
    expect(farmersDay(2027).getDay()).toBe(5)
  })
  it('turns themes on only while they are due', () => {
    expect(activeTheme(at(2026, 12, 11), null)).toBeNull()
    expect(activeTheme(at(2026, 12, 24), null)?.id).toBe('christmas')
    expect(activeTheme(at(2026, 3, 6), {})?.id).toBe('independence')
    expect(activeTheme(at(2026, 4, 3), {})?.id).toBe('easter')
  })
  it('handles New Year across the year boundary', () => {
    expect(activeTheme(at(2026, 12, 31), null)?.id).toBe('new_year')
    expect(activeTheme(at(2027, 1, 2), null)?.id).toBe('new_year')
    expect(activeTheme(at(2027, 1, 3), null)).toBeNull()
  })
  it('respects the master switch, disabled themes and force', () => {
    expect(activeTheme(at(2026, 12, 24), { auto: false })).toBeNull()
    expect(activeTheme(at(2026, 12, 24), { disabled: ['christmas'] })).toBeNull()
    expect(activeTheme(at(2026, 7, 1), { force: 'valentine', auto: false })?.id).toBe('valentine')
    expect(festiveConfig({ force: 'nope' }).force).toBeNull()
  })
  it('uses developer-set dates for Eid and ignores bad ones', () => {
    const cfg = { dates: { eid_fitr: { start: '2027-03-09', end: '2027-03-11' } } }
    expect(activeTheme(at(2027, 3, 10), cfg)?.id).toBe('eid_fitr')
    expect(activeTheme(at(2027, 3, 12), cfg)).toBeNull()
    expect(activeTheme(at(2027, 3, 10), { dates: { eid_fitr: { start: '2027-03-11', end: '2027-03-09' } } })).toBeNull()
    expect(nextStart(theme('eid_adha'), at(2027, 1, 1), festiveConfig(cfg))).toBeNull()
  })
  it('finds the next start date', () => {
    expect(nextStart(theme('christmas'), at(2026, 12, 11), festiveConfig(null))?.toDateString()).toBe(new Date(2026, 11, 20).toDateString())
    expect(nextStart(theme('valentine'), at(2026, 12, 11), festiveConfig(null))?.getFullYear()).toBe(2027)
  })
})
