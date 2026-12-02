import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowCounterClockwise, Check, X } from '@phosphor-icons/react'

/**
 * In-app camera for evidence photos.
 *
 * Why not `<input type="file" capture>`: that hands over to the phone's own camera app, which
 * puts this app in the background. On phones short on memory Android then shuts the browser
 * down, and on return Chrome reports "Unable to complete previous operation due to low memory",
 * reloads the page and the photo is lost. Taking the picture inside the page (getUserMedia)
 * never leaves the app, so there is nothing to be shut down.
 *
 * The phone's camera app stays available as a fallback: automatically where the browser has no
 * in-page camera, and as a button when camera permission was refused.
 *
 *   const cam = usePhotoCamera((photo) => upload(photo))
 *   <button onClick={cam.open}>Add photo</button>
 *   {cam.element}
 */
export function usePhotoCamera(onPhoto: (photo: Blob) => void) {
  const [open, setOpen] = useState(false)
  const nativeRef = useRef<HTMLInputElement>(null)
  // always call the latest handler: callers close over state such as "which item is this for"
  const onPhotoRef = useRef(onPhoto)
  useEffect(() => {
    onPhotoRef.current = onPhoto
  }, [onPhoto])

  const openNative = useCallback(() => nativeRef.current?.click(), [])
  const openCamera = useCallback(() => {
    // older in-app browsers have no in-page camera
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') setOpen(true)
    else openNative()
  }, [openNative])

  const element = (
    <>
      <input
        ref={nativeRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          // reset so the same file / a retake can be picked again
          e.target.value = ''
          if (f) onPhotoRef.current(f)
        }}
      />
      {open && (
        <CameraOverlay
          onClose={() => setOpen(false)}
          onUse={(blob) => {
            setOpen(false)
            onPhotoRef.current(blob)
          }}
          onNative={() => {
            setOpen(false)
            openNative()
          }}
        />
      )}
    </>
  )
  return { open: openCamera, element }
}

function CameraOverlay({
  onUse,
  onClose,
  onNative,
}: {
  onUse: (photo: Blob) => void
  onClose: () => void
  onNative: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let stopped = false
    setReady(false)
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        const video = videoRef.current
        if (!video) return
        video.srcObject = s
        try {
          await video.play()
          if (!stopped) setReady(true)
        } catch {
          // play() rejects when the element unmounts mid-start — safe to ignore
        }
      })
      .catch((e: unknown) => {
        if (stopped) return
        const name = e instanceof DOMException ? e.name : ''
        setError(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'Camera access is blocked for this app. Allow it in the browser’s site settings, or use the phone’s camera instead.'
            : 'The camera could not be started. Try again, or use the phone’s camera instead.',
        )
      })
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [attempt])

  // the preview URL belongs to this overlay: release it when the shot is replaced or we close
  useEffect(() => {
    return () => {
      if (shot) URL.revokeObjectURL(shot.url)
    }
  }, [shot])

  const capture = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    canvas.toBlob(
      (blob) => {
        if (blob) setShot({ blob, url: URL.createObjectURL(blob) })
        else setError('The photo could not be saved. Try again.')
      },
      'image/jpeg',
      0.9,
    )
  }

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-navy">
      <div className="flex items-center gap-3 p-4 text-white">
        <button onClick={onClose} aria-label="Close camera" className="p-1">
          <X size={22} />
        </button>
        <div className="text-[15px] font-bold">{shot ? 'Use this photo?' : 'Take photo'}</div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {error ? (
          <div className="flex max-w-[300px] flex-col items-center gap-3 p-6 text-center">
            <div className="text-sm text-white/80">{error}</div>
            <button
              onClick={() => {
                setError(null)
                setAttempt((a) => a + 1)
              }}
              className="w-full rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white"
            >
              Try again
            </button>
            <button
              onClick={onNative}
              className="w-full rounded-xl border border-white/30 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Use the phone’s camera
            </button>
          </div>
        ) : (
          <>
            {/* the video stays mounted under the preview so Retake is instant */}
            <video ref={videoRef} playsInline muted className="h-full w-full object-contain" />
            {shot && <img src={shot.url} alt="" className="absolute inset-0 h-full w-full bg-navy object-contain" />}
          </>
        )}
      </div>

      {!error && (
        <div className="flex items-center justify-center gap-4 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
          {shot ? (
            <>
              <button
                onClick={() => setShot(null)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 p-3.5 text-sm font-semibold text-white"
              >
                <ArrowCounterClockwise size={17} weight="bold" /> Retake
              </button>
              <button
                onClick={() => onUse(shot.blob)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand p-3.5 text-sm font-bold text-white"
              >
                <Check size={17} weight="bold" /> Use photo
              </button>
            </>
          ) : (
            <button
              onClick={capture}
              disabled={!ready}
              aria-label="Take photo"
              className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white disabled:opacity-40"
            >
              <span className="h-[54px] w-[54px] rounded-full bg-white" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
