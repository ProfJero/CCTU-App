import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { EmptyState, ErrorState, Icon, Skeleton } from '../components/ui'
import { api } from '../lib/api'
import { checkoutUrl, CONNECT_URL, detectNetwork, NETWORK_STYLE, networkName, normalizeGhPhone, type Bundle } from '../lib/connect'
import { useFeature } from '../lib/hooks'

const price = (n: number) => `GH₵ ${n.toFixed(2)}`

export default function ConnectPage() {
  const on = useFeature('data_sms')
  if (!on) return <EmptyState icon="sim_card" title="Data & SMS is switched off for now">Please check back later.</EmptyState>
  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary-container via-primary to-[#001b3c] p-5 text-white shadow-lg md:p-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-secondary-container">Student services</p>
        <h1 className="mt-1 text-2xl font-extrabold md:text-3xl">Data & SMS</h1>
        <p className="mt-1 max-w-xl text-sm text-white/75">Buy affordable data bundles for any network, or send SMS to your class or club, powered by ProfJero Connect.</p>
        <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold">
          {['MTN', 'Telecel', 'AirtelTigo'].map((n) => <span key={n} className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/15">{n}</span>)}
          <span className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/15">Mobile Money</span>
        </div>
        <Icon name="signal" className="pointer-events-none absolute -bottom-6 -right-4 text-[120px] text-white/5" />
      </header>
      <DataBundles />
      <SmsCard />
      <p className="flex items-start gap-2 rounded-xl bg-surface-container-low p-3 text-xs text-on-surface-variant">
        <Icon name="lock" className="mt-0.5 text-sm text-outline" />
        <span>Payment and delivery are handled by ProfJero Connect on their own secure site. When you continue, the bundle you picked and the number you typed are sent to them. CCTU never sees your payment details.</span>
      </p>
    </div>
  )
}

function DataBundles() {
  const { profile } = useAuth()
  const q = useQuery({ queryKey: ['connect', 'bundles'], queryFn: api.connectBundles, staleTime: 5 * 60_000, retry: 1 })
  const [phone, setPhone] = useState(profile?.phone ?? '')
  const detected = detectNetwork(phone)
  const [picked, setPicked] = useState<string | null>(null)
  const networks = q.data?.networks ?? []
  const network = picked ?? (detected && networks.includes(detected) ? detected : networks[0])
  const bundles = useMemo(() => (q.data?.bundles ?? []).filter((b) => b.networkKey === network), [q.data, network])
  const [selected, setSelected] = useState<Bundle | null>(null)
  const valid = !!normalizeGhPhone(phone)
  const mismatch = valid && detected && network && detected !== network

  return (
    <section aria-labelledby="data-title" className="rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="data-title" className="flex items-center gap-2 text-lg font-extrabold text-primary"><Icon name="signal" className="text-secondary" /> Buy data</h2>
          <p className="text-sm text-on-surface-variant">Non-expiry bundles, delivered to the number you enter.</p>
        </div>
        <a href={`${CONNECT_URL}/data/track`} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-3 !py-1.5 text-xs"><Icon name="receipt" className="text-xs" /> Track an order</a>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div>
          <label className="label" htmlFor="connect-phone">Phone number to receive data</label>
          <div className="relative">
            <Icon name="smartphone" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-outline" />
            <input id="connect-phone" inputMode="tel" autoComplete="tel" className="input !pl-9" placeholder="e.g. 024 XXX XXXX" value={phone} onChange={(e) => { setPhone(e.target.value); setPicked(null); setSelected(null) }} />
          </div>
          <p className={clsx('mt-1 text-[11px]', phone && !valid ? 'text-error' : 'text-outline')}>
            {phone && !valid ? 'Enter a 10-digit Ghana number' : detected ? `Looks like ${networkName(detected)}` : 'We pick the network from the number'}
          </p>
        </div>
        <div>
          <p className="label">Network</p>
          {q.isLoading ? <Skeleton className="h-11" /> : (
            <div role="radiogroup" aria-label="Network" className="grid grid-cols-3 gap-2">
              {networks.map((n) => {
                const st = NETWORK_STYLE[n] ?? { bg: '#e7eaf0', ink: '#002147' }
                const active = n === network
                return (
                  <button key={n} type="button" role="radio" aria-checked={active} onClick={() => { setPicked(n); setSelected(null) }}
                    className={clsx('flex min-w-0 items-center justify-center gap-2 rounded-xl border px-2 py-2.5 text-xs font-bold transition', active ? 'border-primary bg-primary text-white shadow' : 'border-outline-variant/60 bg-white text-primary hover:border-primary/40')}>
                    <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: st.bg }} />
                    <span className="truncate">{networkName(n)}</span>
                  </button>
                )
              })}
            </div>
          )}
          {mismatch && <p className="mt-1 text-[11px] text-amber-700">This number looks like {networkName(detected)}. Data only arrives on the matching network.</p>}
        </div>
      </div>

      <div className="mt-5">
        {q.isLoading && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>}
        {q.error && <ErrorState error={q.error} retry={() => q.refetch()} />}
        {q.data && !q.data.checkoutEnabled && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{q.data.checkoutMessage ?? 'Checkout is paused for a moment. Please try again later.'}</p>}
        {q.data && bundles.length === 0 && <EmptyState icon="sim_card" title="No bundles for this network right now" />}
        {bundles.length > 0 && (
          <div role="radiogroup" aria-label={`${networkName(network ?? '')} bundles`} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {bundles.map((b) => {
              const active = selected?.id === b.id
              return (
                <button key={b.id} type="button" role="radio" aria-checked={active} onClick={() => setSelected(b)}
                  className={clsx('relative flex flex-col items-start rounded-2xl border p-3 text-left transition sm:p-4', active ? 'border-primary bg-primary/5 ring-2 ring-primary' : 'border-outline-variant/60 bg-white hover:border-primary/40 hover:shadow-sm')}>
                  <span className="text-xl font-black text-primary sm:text-2xl">{b.size || b.label}</span>
                  <span className="text-[11px] text-on-surface-variant">{networkName(b.networkKey)}</span>
                  <span className="mt-2 text-sm font-extrabold text-secondary">{price(b.price)}</span>
                  {active && <Icon name="check_circle" fill className="absolute right-3 top-3 text-primary" />}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className={clsx(selected && 'sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-4', 'z-10 mt-5 flex items-center justify-between gap-3 rounded-2xl border border-outline-variant/50 bg-white/95 p-3 shadow-lg backdrop-blur')}>
        <div className="min-w-0 text-sm">
          {selected ? <p className="truncate font-bold text-primary">{selected.size || selected.label} {networkName(selected.networkKey)} <span className="text-secondary">{price(selected.price)}</span></p> : <p className="text-on-surface-variant">Pick a bundle to continue</p>}
          {selected && <p className="truncate text-[11px] text-outline">{valid ? `To ${normalizeGhPhone(phone)}` : 'Add the receiving number above'}</p>}
        </div>
        {selected && valid && q.data?.checkoutEnabled ? (
          <a className="btn-navy shrink-0" href={checkoutUrl(selected, phone)} target="_blank" rel="noopener noreferrer"><span className="sm:hidden">Checkout</span><span className="hidden sm:inline">Continue to checkout</span> <Icon name="open_in_new" className="text-xs" /></a>
        ) : (
          <button type="button" className="btn-navy shrink-0" disabled><span className="sm:hidden">Checkout</span><span className="hidden sm:inline">Continue to checkout</span></button>
        )}
      </div>
    </section>
  )
}

function SmsCard() {
  return (
    <section aria-labelledby="sms-title" className="grid gap-4 rounded-2xl border border-outline-variant/50 bg-white p-4 shadow-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-6">
      <div>
        <h2 id="sms-title" className="flex items-center gap-2 text-lg font-extrabold text-primary"><Icon name="sms" className="text-secondary" /> Bulk SMS</h2>
        <p className="mt-1 text-sm text-on-surface-variant">Reach your class, club or association with one message. Use your own sender name, upload contacts and see delivery reports.</p>
        <ul className="mt-3 grid gap-1.5 text-xs text-on-surface-variant sm:grid-cols-2">
          {['Custom sender ID', 'Contact groups and imports', 'Delivery reports', 'Pay as you go'].map((f) => <li key={f} className="flex items-center gap-2"><Icon name="check_circle" fill className="text-xs text-green-600" /> {f}</li>)}
        </ul>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
        <a className="btn-navy justify-center" href={`${CONNECT_URL}/messaging/bulk-sms`} target="_blank" rel="noopener noreferrer">Send SMS <Icon name="open_in_new" className="text-xs" /></a>
        <a className="btn-outline justify-center" href={`${CONNECT_URL}/signup`} target="_blank" rel="noopener noreferrer">Create a free account</a>
      </div>
    </section>
  )
}
