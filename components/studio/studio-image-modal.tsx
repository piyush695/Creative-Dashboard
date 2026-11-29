'use client'

// ────────────────────────────────────────────────────────────────────────────
// Studio popup — the enlarge view for a GENERATED creative in the Custom chat.
// Deliberately separate from the shared/global EnlargedImageModal so we can:
//   • drop the zoom toolbar (not needed for reviewing generated creatives), and
//   • add Previous/Next navigation across every creative in the conversation
// WITHOUT touching the global popup used elsewhere (Top Ads, references, library).
// ────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from "react"
import { X, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"

export interface StudioImageItem {
  /** Resolved image URL — may be null for a restored turn (lazy-loaded by id). */
  url: string | null
  title: string
  /** History id — lets the modal lazy-load the image when `url` is missing. */
  creativeId?: string
}

interface StudioImageModalProps {
  items: StudioImageItem[]
  index: number
  onIndexChange: (i: number) => void
  onClose: () => void
}

export function StudioImageModal({ items, index, onIndexChange, onClose }: StudioImageModalProps) {
  const total = items.length
  const clamped = Math.min(Math.max(index, 0), Math.max(0, total - 1))
  const current = items[clamped]
  const [lazyUrl, setLazyUrl] = useState<string | null>(null)

  const hasPrev = clamped > 0
  const hasNext = clamped < total - 1
  const goPrev = useCallback(() => { if (hasPrev) onIndexChange(clamped - 1) }, [hasPrev, clamped, onIndexChange])
  const goNext = useCallback(() => { if (hasNext) onIndexChange(clamped + 1) }, [hasNext, clamped, onIndexChange])

  // Restored turns arrive with their base64 stripped — lazy-load the current
  // image by creativeId (same endpoint the chat bubbles use).
  useEffect(() => {
    setLazyUrl(null)
    if (current?.url || !current?.creativeId) return
    let cancelled = false
    fetch(`/api/history-image?id=${encodeURIComponent(current.creativeId)}`)
      .then((res) => res.json())
      .then((data) => { if (!cancelled) setLazyUrl(data.imageUrl || null) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [current?.url, current?.creativeId])

  // Esc closes; ← / → navigate between generated creatives.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowLeft") goPrev()
      else if (e.key === "ArrowRight") goNext()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose, goPrev, goNext])

  if (!current) return null
  const shown = current.url || lazyUrl

  return (
    <div
      className="fixed inset-0 z-[600] flex items-start justify-center bg-background/70 backdrop-blur-md animate-fade-in p-4 sm:p-8 pt-10 sm:pt-20"
      onClick={onClose}
    >
      <div
        className="relative w-[95vw] max-w-3xl h-[70vh] card-premium rounded-xl shadow-lg overflow-hidden flex flex-col animate-scale-in mx-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 z-[700] h-10 w-10 flex items-center justify-center glass text-foreground rounded-full transition-all hover:bg-accent shadow-sm active:scale-90"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="relative flex-1 bg-gradient-subtle flex items-center justify-center p-6 md:p-10 min-h-0 overflow-hidden select-none">
          {/* Previous */}
          {total > 1 && (
            <button
              onClick={goPrev}
              disabled={!hasPrev}
              aria-label="Previous image"
              className="absolute left-3 top-1/2 z-[700] grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full glass text-foreground shadow-sm transition-all hover:bg-accent active:scale-90 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shown}
              alt={current.title}
              draggable={false}
              className="max-w-full max-h-full w-auto h-auto object-contain shadow-md rounded-lg"
            />
          ) : (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground opacity-60" />
          )}

          {/* Next */}
          {total > 1 && (
            <button
              onClick={goNext}
              disabled={!hasNext}
              aria-label="Next image"
              className="absolute right-3 top-1/2 z-[700] grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full glass text-foreground shadow-sm transition-all hover:bg-accent active:scale-90 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="px-5 py-4 bg-card border-t border-border flex items-center gap-4 shrink-0">
          <h4 className="text-[10px] leading-tight font-semibold text-foreground break-words line-clamp-2 min-w-0 flex-1">
            {current.title}
          </h4>
          {total > 1 && (
            <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
              {clamped + 1} / {total}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
