import { createDecipheriv, createECDH, createHmac, createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { cloudinarySignedUrl, isAppPath } from '../src/lib'
import { b64urlToBytes, bytesToB64url, encryptPayload, isPushEndpoint, vapidAuthorization } from '../src/webpush'

const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest()
const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, len: number) =>
  hmac(hmac(salt, ikm), Buffer.concat([info, Buffer.from([1])])).subarray(0, len)

/** Reference decryption (RFC 8291 §3.4) written independently with node:crypto. */
function decrypt(body: Uint8Array, uaPrivate: Buffer, uaPublic: Buffer, authSecret: Buffer) {
  const buf = Buffer.from(body)
  const salt = buf.subarray(0, 16)
  const rs = buf.readUInt32BE(16)
  const idlen = buf[20]
  const asPublic = buf.subarray(21, 21 + idlen)
  const ct = buf.subarray(21 + idlen)
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(uaPrivate)
  const shared = ecdh.computeSecret(asPublic)
  const ikm = hkdf(authSecret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32)
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16)
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12)
  const d = createDecipheriv('aes-128-gcm', cek, nonce)
  d.setAuthTag(ct.subarray(ct.length - 16))
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])
  return { rs, idlen, plain }
}

describe('web push encryption (RFC 8291)', () => {
  it('produces a payload the browser side can decrypt', async () => {
    const ua = createECDH('prime256v1')
    ua.generateKeys()
    const authSecret = Buffer.from('0123456789abcdef')
    const message = JSON.stringify({ title: 'SRC General Assembly', body: 'Tomorrow at 10:00', link: '/events' })
    const body = await encryptPayload(new TextEncoder().encode(message), bytesToB64url(ua.getPublicKey()), bytesToB64url(authSecret))
    const out = decrypt(body, ua.getPrivateKey(), ua.getPublicKey(), authSecret)
    expect(out.rs).toBe(4096)
    expect(out.idlen).toBe(65)
    expect(out.plain[out.plain.length - 1]).toBe(2) // last-record delimiter
    expect(out.plain.subarray(0, -1).toString()).toBe(message)
  })

  it('uses a fresh salt for every message', async () => {
    const ua = createECDH('prime256v1')
    ua.generateKeys()
    const args = [new TextEncoder().encode('x'), bytesToB64url(ua.getPublicKey()), bytesToB64url(Buffer.alloc(16, 7))] as const
    const a = await encryptPayload(...args)
    const b = await encryptPayload(...args)
    expect(Buffer.from(a.subarray(0, 16)).equals(Buffer.from(b.subarray(0, 16)))).toBe(false)
  })

  it('rejects malformed subscription keys', async () => {
    await expect(encryptPayload(new Uint8Array(1), 'abc', 'def')).rejects.toThrow()
  })
})

describe('VAPID', () => {
  it('signs an ES256 JWT for the push service origin', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const jwk = privateKey.export({ format: 'jwk' }) as { d: string; x: string; y: string }
    const pub = Buffer.concat([Buffer.from([4]), Buffer.from(b64urlToBytes(jwk.x)), Buffer.from(b64urlToBytes(jwk.y))])
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', 'https://cctu.pages.dev', bytesToB64url(pub), jwk.d)
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!
    expect(m).not.toBeNull()
    const claims = JSON.parse(Buffer.from(b64urlToBytes(m[2])).toString())
    expect(claims.aud).toBe('https://fcm.googleapis.com')
    expect(claims.sub).toBe('https://cctu.pages.dev')
    expect(claims.exp).toBeGreaterThan(Date.now() / 1000)
    const ok = createVerify('SHA256').update(`${m[1]}.${m[2]}`).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64urlToBytes(m[3])))
    expect(ok).toBe(true)
  })
})

describe('push endpoint allow-list (no SSRF through subscriptions)', () => {
  it.each([
    ['https://fcm.googleapis.com/fcm/send/x', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/x', true],
    ['https://web.push.apple.com/abc', true],
    ['https://wns2-par02p.notify.windows.com/w/?token=x', true],
    ['http://fcm.googleapis.com/fcm/send/x', false],
    ['https://evil.example.com/collect', false],
    ['https://fcm.googleapis.com.evil.com/x', false],
    ['https://169.254.169.254/latest', false],
  ])('%s -> %s', (url, ok) => expect(isPushEndpoint(url)).toBe(ok))
})

describe('helpers', () => {
  it('only accepts in-app paths for push links', () => {
    expect(isAppPath('/events')).toBe(true)
    expect(isAppPath('/post/123?x=1')).toBe(true)
    expect(isAppPath('//evil.com')).toBe(false)
    expect(isAppPath('https://evil.com')).toBe(false)
    expect(isAppPath('javascript:alert(1)')).toBe(false)
  })
  it('signs private Cloudinary delivery URLs', async () => {
    const url = await cloudinarySignedUrl('demo', 'secret', 'cctu/verification/u/abc', 'jpg')
    expect(url).toMatch(/^https:\/\/res\.cloudinary\.com\/demo\/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\/c_limit,w_1200\/cctu\/verification\/u\/abc\.jpg$/)
  })
})
