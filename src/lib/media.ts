import { api } from './api'

export type UploadFolder =
  | 'avatars' | 'posts' | 'lost_found' | 'marketplace'
  | 'news' | 'events' | 'executives' | 'hostels' | 'clubs' | 'documents' | 'resources' | 'banners' | 'verification'

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024
export const MAX_DOC_BYTES = 10 * 1024 * 1024 // Cloudinary free plan per-file cap

/**
 * Downscale + re-encode images in the browser before upload.
 * Saves Cloudinary storage/credits and students' mobile data.
 */
export async function compressImage(file: File, maxDim = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = Math.round(bitmap.width * scale)
    const h = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
    bitmap.close?.()
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

export interface UploadResult { secure_url: string; public_id: string; format: string }

/** Upload a file to Cloudinary with a signature issued by the cctu-api Worker. Returns the secure URL. */
export async function uploadMedia(file: File, folder: UploadFolder, kind: 'image' | 'raw' = 'image'): Promise<string> {
  return (await uploadMediaDetailed(file, folder, kind)).secure_url
}

/** Same as uploadMedia, but also returns Cloudinary's public_id (needed for private assets). */
export async function uploadMediaDetailed(file: File, folder: UploadFolder, kind: 'image' | 'raw' = 'image'): Promise<UploadResult> {
  if (kind === 'image' && !file.type.startsWith('image/')) throw new Error('Please choose an image file.')
  const limit = kind === 'image' ? MAX_IMAGE_BYTES : MAX_DOC_BYTES
  if (file.size > limit) throw new Error(`File is too large (max ${Math.round(limit / 1024 / 1024)} MB).`)

  const sig = await api.signUpload(folder, kind)
  const body = kind === 'image' ? await compressImage(file) : file
  const form = new FormData()
  form.append('file', body, file.name.replace(/\.[^.]+$/, '') + (body !== file ? '.webp' : file.name.match(/\.[^.]+$/)?.[0] ?? ''))
  // every signed parameter (incl. type=authenticated for private folders) must be sent back as-is
  for (const [k, v] of Object.entries(sig.fields)) form.append(k, String(v))
  const res = await fetch(sig.upload_url, { method: 'POST', body: form })
  const data = (await res.json().catch(() => ({}))) as { secure_url?: string; public_id?: string; format?: string; error?: { message?: string } }
  if (!res.ok || !data.secure_url) throw new Error(data.error?.message ?? 'Upload failed')
  return { secure_url: data.secure_url, public_id: data.public_id ?? '', format: data.format ?? 'jpg' }
}

/**
 * Optimised delivery URL: Cloudinary images get f_auto,q_auto and a width cap
 * (served as WebP/AVIF at a fraction of the bytes). Other URLs pass through.
 */
export function img(url: string | null | undefined, width = 800): string {
  if (!url) return ''
  const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/.exec(url)
  if (m) return `${m[1]}f_auto,q_auto,c_limit,w_${width}/${m[2]}`
  return url
}

/** Initials avatar rendered locally as an SVG data URI: no third-party request, works offline. */
export function initialsAvatar(name: string | null | undefined) {
  const initials = (name || 'Student').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('').replace(/[^A-Z0-9]/g, '') || 'S'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#003366"/><text x="32" y="32" dy=".35em" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="26" font-weight="700" fill="#fecb00">${initials}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function avatarUrl(name: string | null | undefined, url?: string | null, size = 96) {
  return url ? img(url, size * 2) : initialsAvatar(name)
}
