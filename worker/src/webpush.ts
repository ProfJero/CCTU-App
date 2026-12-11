// Standard Web Push for Cloudflare Workers using only WebCrypto:
//  * VAPID (RFC 8292) — an ES256 JWT signed with the VAPID private key
//  * message encryption (RFC 8291, "aes128gcm" content coding)
// No third-party service or library is involved.

const enc = new TextEncoder()

export function b64urlToBytes(s: string): Uint8Array {
  let b = s.replace(/-/g, '+').replace(/_/g, '/')
  while (b.length % 4) b += '='
  const bin = atob(b)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToB64url(input: Uint8Array | ArrayBuffer): string {
  const u = input instanceof Uint8Array ? input : new Uint8Array(input)
  let s = ''
  for (const x of u) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/** HKDF-SHA256 for outputs of at most 32 bytes (all Web Push needs). */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const prk = await hmac(salt, ikm)
  const t1 = await hmac(prk, concat(info, new Uint8Array([1])))
  return t1.slice(0, length)
}

export interface PushSubscriptionKeys {
  endpoint: string
  p256dh: string
  auth: string
}

/**
 * Encrypt a payload for one subscription (RFC 8291). A fresh salt is used for
 * every message; the ephemeral sender key may be shared by the messages of one
 * batch (each recipient key still yields a different shared secret), which
 * keeps the Worker inside the free plan's CPU budget. `salt` is only passed in
 * tests, to make the output reproducible.
 */
export async function encryptPayload(
  payload: Uint8Array,
  p256dhB64: string,
  authB64: string,
  opts?: { salt?: Uint8Array; senderKeys?: CryptoKeyPair },
): Promise<Uint8Array> {
  const uaPublic = b64urlToBytes(p256dhB64)
  const authSecret = b64urlToBytes(authB64)
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('invalid subscription keys')

  const sender =
    opts?.senderKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', sender.publicKey)) as ArrayBuffer)
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as EcdhKeyDeriveParams, sender.privateKey, 256),
  )

  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32)
  const salt = opts?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // single record: payload followed by the 0x02 "last record" delimiter
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, key, concat(payload, new Uint8Array([2]))),
  )

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = asPublic.length
  header.set(asPublic, 21)
  return concat(header, ciphertext)
}

/** `Authorization: vapid t=<jwt>, k=<public key>` for one push service origin. */
export async function vapidAuthorization(endpoint: string, subject: string, publicKeyB64: string, privateKeyB64: string) {
  const aud = new URL(endpoint).origin
  const header = bytesToB64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = bytesToB64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })))
  const pub = b64urlToBytes(publicKeyB64)
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: privateKeyB64, x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)), ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`))
  return `vapid t=${header}.${claims}.${bytesToB64url(sig)}, k=${publicKeyB64}`
}

/** Push services browsers actually use. Anything else is refused (no SSRF through subscriptions). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
]
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname))
  } catch {
    return false
  }
}

export interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

export type PushOutcome = 'ok' | 'gone' | 'error'

/** Per-batch state: one VAPID JWT per push-service origin and one sender key. */
export interface PushBatch {
  auth: Map<string, string>
  sender?: CryptoKeyPair
}
export const newBatch = (): PushBatch => ({ auth: new Map() })

export async function sendPush(sub: PushSubscriptionKeys, message: unknown, vapid: VapidConfig, batch: PushBatch): Promise<PushOutcome> {
  if (!isPushEndpoint(sub.endpoint)) return 'gone'
  try {
    const origin = new URL(sub.endpoint).origin
    let authorization = batch.auth.get(origin)
    if (!authorization) {
      authorization = await vapidAuthorization(sub.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey)
      batch.auth.set(origin, authorization)
    }
    batch.sender ??= (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    const body = await encryptPayload(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth, { senderKeys: batch.sender })
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'normal',
      },
      body,
    })
    if (res.status === 404 || res.status === 410) return 'gone'
    return res.ok ? 'ok' : 'error'
  } catch {
    return 'error'
  }
}
