import { describe, expect, it } from 'vitest'
import { checkoutUrl, detectNetwork, normalizeGhPhone } from './connect'

describe('ProfJero Connect helpers', () => {
  it('normalizes Ghana numbers', () => {
    expect(normalizeGhPhone('+233 24 123 4567')).toBe('0241234567')
    expect(normalizeGhPhone('233501234567')).toBe('0501234567')
    expect(normalizeGhPhone('541234567')).toBe('0541234567')
    expect(normalizeGhPhone('024-123-4567')).toBe('0241234567')
    expect(normalizeGhPhone('12345')).toBeNull()
    expect(normalizeGhPhone('0911234567')).toBeNull()
  })
  it('detects the network from the prefix', () => {
    expect(detectNetwork('0241234567')).toBe('MTN')
    expect(detectNetwork('0201234567')).toBe('Telecel')
    expect(detectNetwork('0571234567')).toBe('AirtelTigo')
    expect(detectNetwork('0311234567')).toBeNull()
    expect(detectNetwork('abc')).toBeNull()
  })
  it('builds the checkout link and only includes a valid number', () => {
    expect(checkoutUrl({ id: 'b1', networkKey: 'MTN' }, '+233241234567')).toBe('https://profjeroconnect.pages.dev/data?network=MTN&bundle=b1&number=0241234567')
    expect(checkoutUrl({ id: 'b1', networkKey: 'MTN' }, 'nonsense')).toBe('https://profjeroconnect.pages.dev/data?network=MTN&bundle=b1')
  })
})
