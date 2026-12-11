import { describe, expect, it } from 'vitest'
import { cloudinarySignature, corsHeaders, isValidPassword, isValidStudentId, readJson, roleAtLeast, bearer, UPLOAD_FOLDERS } from '../src/lib'
import { createHash } from 'node:crypto'

describe('cloudinarySignature', () => {
  it('matches the documented algorithm (sorted params + secret, sha1)', async () => {
    const params = { timestamp: 1315060510, folder: 'cctu/posts', allowed_formats: 'jpg,png' }
    const expected = createHash('sha1')
      .update('allowed_formats=jpg,png&folder=cctu/posts&timestamp=1315060510' + 'abcd')
      .digest('hex')
    expect(await cloudinarySignature(params, 'abcd')).toBe(expected)
  })
  it('matches the example in Cloudinary docs', async () => {
    // https://cloudinary.com/documentation/authentication_signatures
    const sig = await cloudinarySignature({ eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop', public_id: 'sample_image', timestamp: 1315060510 }, 'abcd')
    expect(sig).toBe('bfd09f95f331f558cbd1320e67aa8d488770583e')
  })
})

describe('validation', () => {
  it('student IDs', () => {
    expect(isValidStudentId('05210001')).toBe(true)
    expect(isValidStudentId('0521000123')).toBe(true)
    expect(isValidStudentId('0521234')).toBe(false) // too short
    expect(isValidStudentId('BC/ITS/22/001')).toBe(false) // digits only
    expect(isValidStudentId('ab')).toBe(false)
    expect(isValidStudentId("1' or '1'='1")).toBe(false)
    expect(isValidStudentId(42)).toBe(false)
  })
  it('passwords', () => {
    expect(isValidPassword('secret1')).toBe(true)
    expect(isValidPassword('123')).toBe(false)
    expect(isValidPassword('x'.repeat(200))).toBe(false)
  })
  it('role ranking', () => {
    expect(roleAtLeast('super_admin', 'admin')).toBe(true)
    expect(roleAtLeast('student', 'admin')).toBe(false)
    expect(roleAtLeast(null, 'student')).toBe(false)
    expect(roleAtLeast('hacker' as never, 'student')).toBe(false)
  })
  it('admin-only folders', () => {
    expect(UPLOAD_FOLDERS.documents).toBe('admin')
    expect(UPLOAD_FOLDERS.posts).toBe('student')
    expect(UPLOAD_FOLDERS['../../etc']).toBeUndefined()
  })
})

describe('http helpers', () => {
  const env = { ALLOWED_ORIGINS: 'https://cctu.pages.dev' } as never
  it('only reflects allowed origins', () => {
    expect(corsHeaders('https://cctu.pages.dev', env)['Access-Control-Allow-Origin']).toBe('https://cctu.pages.dev')
    expect(corsHeaders('https://evil.example', env)['Access-Control-Allow-Origin']).toBeUndefined()
  })
  it('rejects oversized and invalid JSON', async () => {
    const big = new Request('https://x/api', { method: 'POST', body: 'x'.repeat(5000) })
    expect(await readJson(big)).toBeNull()
    const bad = new Request('https://x/api', { method: 'POST', body: '{nope' })
    expect(await readJson(bad)).toBeNull()
    const ok = new Request('https://x/api', { method: 'POST', body: '{"a":1}' })
    expect(await readJson(ok)).toEqual({ a: 1 })
  })
  it('parses bearer tokens strictly', () => {
    const t = 'a'.repeat(40)
    expect(bearer(new Request('https://x', { headers: { authorization: `Bearer ${t}` } }))).toBe(t)
    expect(bearer(new Request('https://x', { headers: { authorization: 'Basic abc' } }))).toBeNull()
  })
})
