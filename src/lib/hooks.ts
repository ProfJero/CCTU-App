import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { DEFAULT_SCALE, type GradeBand } from './utils'

export interface Settings {
  banner?: { enabled: boolean; title: string; subtitle: string }
  maintenance?: { enabled: boolean; message: string }
  features?: Record<string, boolean>
  student_portal_url?: string
  gpa_scale?: GradeBand[]
  support_contact?: { phone: string; email: string; whatsapp: string }
  festive?: unknown
}

/** App settings change rarely: cache for 10 minutes. */
export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.from('app_settings').select('key,value')) as { key: string; value: unknown }[]
      return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Settings
    },
  })
}

export const useGpaScale = () => useSettings().data?.gpa_scale ?? DEFAULT_SCALE
export const useFeature = (name: string) => useSettings().data?.features?.[name] !== false

/** Static-ish reference tables: cache aggressively (they change only when admins edit them). */
export function useTable<T>(table: string, opts: { order?: string; ascending?: boolean; filter?: (q: any) => any; staleMinutes?: number; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [table, opts.order, opts.ascending],
    enabled: opts.enabled ?? true,
    staleTime: (opts.staleMinutes ?? 5) * 60_000,
    queryFn: async () => {
      let q = supabase.from(table).select('*')
      if (opts.filter) q = opts.filter(q)
      if (opts.order) q = q.order(opts.order, { ascending: opts.ascending ?? true })
      return unwrap(await q.limit(500)) as T[]
    },
  })
}
