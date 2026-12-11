// ProfJero Connect: data bundles and SMS, sold and delivered by
// https://profjeroconnect.pages.dev. CCTU only shows the public price list
// (through the API Worker) and hands checkout over to Connect.
export const CONNECT_URL = 'https://profjeroconnect.pages.dev'

export interface Bundle { id: string; network: string; networkKey: string; size: string; label: string; price: number; order: number }
export interface BundleList { bundles: Bundle[]; networks: string[]; checkoutEnabled: boolean; checkoutMessage: string | null }

const PREFIXES: Record<string, string[]> = {
  MTN: ['024', '025', '053', '054', '055', '059'],
  Telecel: ['020', '050'],
  AirtelTigo: ['026', '027', '056', '057'],
}

/** "+233 24 123 4567", "0241234567" or "241234567" → "0241234567". Anything else → null. */
export function normalizeGhPhone(input: string): string | null {
  let d = input.replace(/[^\d+]/g, '')
  if (d.startsWith('+233')) d = '0' + d.slice(4)
  else if (d.startsWith('233') && d.length === 12) d = '0' + d.slice(3)
  else if (d.length === 9 && !d.startsWith('0')) d = '0' + d
  return /^0[2-5]\d{8}$/.test(d) ? d : null
}

/** Which network a Ghana number belongs to, as a Connect network key (or null when unknown). */
export function detectNetwork(phone: string): string | null {
  const n = normalizeGhPhone(phone)
  if (!n) return null
  const p = n.slice(0, 3)
  return Object.keys(PREFIXES).find((k) => PREFIXES[k].includes(p)) ?? null
}

/** A friendlier name for a network key. */
export const networkName = (key: string) => (key.toLowerCase() === 'airteltigo' ? 'AirtelTigo' : key.toLowerCase() === 'telecel' ? 'Telecel' : key.toUpperCase() === 'MTN' ? 'MTN' : key)

export function checkoutUrl(b: Pick<Bundle, 'id' | 'networkKey'>, phone: string) {
  const q = new URLSearchParams({ network: b.networkKey, bundle: b.id })
  const n = normalizeGhPhone(phone)
  if (n) q.set('number', n)
  return `${CONNECT_URL}/data?${q.toString()}`
}

export const NETWORK_STYLE: Record<string, { bg: string; ink: string }> = {
  MTN: { bg: '#ffcc00', ink: '#1a1a1a' },
  Telecel: { bg: '#e60000', ink: '#ffffff' },
  AirtelTigo: { bg: '#0b3d91', ink: '#ffffff' },
}
