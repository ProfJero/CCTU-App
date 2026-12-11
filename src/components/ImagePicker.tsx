import { useEffect, useRef, useState } from 'react'
import { uploadMedia, type UploadFolder } from '../lib/media'
import { Icon, Spinner, useToast } from './ui'

/**
 * Pick an image, show an instant local preview, compress it in the browser
 * and upload it to Cloudinary via a Worker-signed request. `onChange`
 * receives the final secure URL (or null when removed / failed).
 */
export function ImagePicker({
  folder,
  value,
  onChange,
  label = 'Tap to upload image',
  compact,
}: {
  folder: UploadFolder
  value: string | null
  onChange: (url: string | null) => void
  label?: string
  compact?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const toast = useToast()

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function onFile(f: File | undefined) {
    if (!f) return
    const local = URL.createObjectURL(f)
    setPreview(local)
    setBusy(true)
    try {
      onChange(await uploadMedia(f, folder))
    } catch (e) {
      toast((e as Error).message, true)
      setPreview(null)
      onChange(null)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const shown = preview ?? value
  if (compact) {
    return (
      <>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <button type="button" title="Add image" aria-label="Add image" onClick={() => input.current?.click()} className="grid h-9 w-9 place-items-center rounded-full text-primary hover:bg-surface-container-low">
          {busy ? <Spinner className="h-4 w-4" /> : <Icon name="image" />}
        </button>
        {shown && (
          <div className="relative mt-2 w-full">
            <img src={shown} alt="attachment preview" className="max-h-60 w-full rounded-xl object-cover" />
            <button type="button" aria-label="Remove image" onClick={() => { setPreview(null); onChange(null) }} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white">
              <Icon name="close" className="text-base" />
            </button>
          </div>
        )}
      </>
    )
  }
  return (
    <div className="relative">
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {shown ? (
        <div className="relative">
          <img src={shown} alt="preview" className="h-44 w-full rounded-xl object-cover" />
          {busy && <div className="absolute inset-0 grid place-items-center rounded-xl bg-white/60"><Spinner /></div>}
          <button type="button" aria-label="Remove image" onClick={() => { setPreview(null); onChange(null) }} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white">
            <Icon name="close" />
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-outline-variant bg-surface-container-low py-6 text-on-surface-variant transition hover:border-primary/40">
          <Icon name="photo_camera" className="text-3xl text-outline" />
          <span className="text-xs font-semibold">{label}</span>
          <span className="text-[10px] text-outline">PNG, JPG or WebP — compressed automatically</span>
        </button>
      )}
    </div>
  )
}
