import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FALLBACK_ICON, ICONS, iconFor } from './icons'

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return sources(p)
    return /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : []
  })
}

describe('icons', () => {
  it('maps every icon name used in the source code', () => {
    const missing = new Set<string>()
    for (const file of sources('src')) {
      const code = readFileSync(file, 'utf8')
      // <Icon name="x">, name={cond ? 'a' : 'b'}, icon: 'x', icon="x"
      const patterns = [/<Icon\s+name=\{?["']([a-z_0-9]+)["']/g, /\bicon[=:]\s*\{?\s*["']([a-z_0-9]+)["']/g, /name=\{[^}]*\?\s*'([a-z_0-9]+)'\s*:\s*'([a-z_0-9]+)'/g]
      for (const re of patterns) for (const m of code.matchAll(re)) for (const n of m.slice(1)) if (n && !ICONS[n]) missing.add(`${n} (${file})`)
    }
    expect([...missing]).toEqual([])
  })
  it('falls back to a neutral icon for unknown names (e.g. old database values)', () => {
    expect(iconFor('definitely_not_an_icon')).toBe(FALLBACK_ICON)
  })
  it('has filled variants where the UI toggles them', () => {
    expect(iconFor('like', true)).not.toBe(iconFor('like', false))
  })
})
