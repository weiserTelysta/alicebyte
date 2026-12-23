'use client'

import { useEffect, useState } from 'react'
import { COMMUNITY_MAX_GIF_BYTES, COMPACT_SHARE_GIF_BYTES } from './engine/memoryGuard'
import { formatBytes, formatSeconds } from './engine/timeFormat'

export function OutputDock({
  copy,
  result,
  clipBuffer,
  busy,
  onDownload,
  onReencode,
  onRequestUpload,
  onCompressForUpload,
  onCompressCompact,
}) {
  const [refineOpen, setRefineOpen] = useState(false)
  const [videoUrl, setVideoUrl] = useState(null)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(5)
  const [cropX, setCropX] = useState(0)
  const [cropY, setCropY] = useState(0)
  const [cropW, setCropW] = useState(100)
  const [cropH, setCropH] = useState(100)

  useEffect(() => {
    if (!clipBuffer?.bytes) {
      setVideoUrl(null)
      return
    }
    const blob = new Blob([clipBuffer.bytes], { type: 'video/mp4' })
    const url = URL.createObjectURL(blob)
    setVideoUrl(url)
    setTrimStart(Number((clipBuffer.trimOffsetSec || 0).toFixed(1)))
    setTrimEnd(Number(((clipBuffer.trimOffsetSec || 0) + (clipBuffer.clipDurationSec || 5)).toFixed(1)))
    setCropX(0)
    setCropY(0)
    setCropW(100)
    setCropH(100)
    return () => URL.revokeObjectURL(url)
  }, [clipBuffer])

  const overUploadLimit = Boolean(result && result.bytes > COMMUNITY_MAX_GIF_BYTES)
  const overCompactLimit = Boolean(
    result && clipBuffer?.bytes && result.bytes > COMPACT_SHARE_GIF_BYTES && !overUploadLimit
  )
  const canUpload = Boolean(result && result.sourceMeta?.bvid)
  const maxVideoDur = Math.max(0.5, clipBuffer?.segmentDurationSec || trimEnd + 1)

  function handleApplyRefine() {
    const safeStart = Math.max(0, Math.min(trimStart, trimEnd - 0.2))
    const safeDur = Math.max(0.2, trimEnd - safeStart)
    onReencode({
      trimOffsetSec: safeStart,
      durationSec: safeDur,
      crop: {
        x: cropX / 100,
        y: cropY / 100,
        w: Math.max(10, Math.min(100 - cropX, cropW)) / 100,
        h: Math.max(10, Math.min(100 - cropY, cropH)) / 100,
      },
    })
  }

  return (
    <section className="output-dock" aria-label={copy.dockHeading}>
      {!result ? (
        <div className="dock-empty">
          <svg className="amber-vessel" viewBox="0 0 64 64" aria-hidden="true">
            <polygon
              points="32,8 54,22 48,54 16,54 10,22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeDasharray="3 4"
            />
          </svg>
          <span>{copy.dockEmptyTitle}</span>
        </div>
      ) : (
        <div className="dock-filled">
          <div className="dock-preview-wrap">
            <img src={result.gifUrl} alt={result.sourceMeta?.title || copy.title} className="dock-gif" />
          </div>

          <div className="dock-bar">
            <div className="dock-metrics">
              <span>
                {result.width}×{result.height}
              </span>
              <span>{formatBytes(result.bytes)}</span>
              <span>{result.fps} fps</span>
              <span>{result.multiThread ? 'MT' : 'ST'}</span>
            </div>

            <div className="dock-actions">
              <button type="button" className="button primary" onClick={onDownload} disabled={busy}>
                {copy.dockDownload}
              </button>
              {clipBuffer?.bytes && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setRefineOpen((v) => !v)}
                  disabled={busy}
                >
                  {refineOpen ? copy.dockCloseRefine : copy.dockRefine}
                </button>
              )}
              {overCompactLimit && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={onCompressCompact}
                  disabled={busy}
                >
                  {copy.dockCompact2m}
                </button>
              )}
              {canUpload && !overUploadLimit && (
                <button
                  type="button"
                  className="button upload-cta"
                  onClick={onRequestUpload}
                  disabled={busy}
                >
                  {copy.dockUpload}
                </button>
              )}
              {canUpload && overUploadLimit && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={onCompressForUpload}
                  disabled={busy}
                >
                  {copy.dockCompressUpload}
                </button>
              )}
            </div>
          </div>

          {canUpload && overUploadLimit && <p className="dock-notice">{copy.dockOverLimit}</p>}

          {refineOpen && videoUrl && (
            <div className="refine-panel">
              <div className="refine-video-box">
                <video src={videoUrl} controls muted playsInline className="refine-video" />
                <div
                  className="crop-overlay"
                  style={{
                    left: `${cropX}%`,
                    top: `${cropY}%`,
                    width: `${Math.min(100 - cropX, cropW)}%`,
                    height: `${Math.min(100 - cropY, cropH)}%`,
                  }}
                />
              </div>
              <div className="refine-controls">
                <div className="refine-row">
                  <label>
                    {copy.trimStart} ({formatSeconds(trimStart, true)})
                    <input
                      type="range"
                      min="0"
                      max={Math.max(0.2, trimEnd - 0.2)}
                      step="0.1"
                      value={trimStart}
                      onChange={(e) => setTrimStart(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    {copy.trimEnd} ({formatSeconds(trimEnd, true)})
                    <input
                      type="range"
                      min={Math.min(maxVideoDur, trimStart + 0.2)}
                      max={maxVideoDur}
                      step="0.1"
                      value={trimEnd}
                      onChange={(e) => setTrimEnd(Number(e.target.value))}
                    />
                  </label>
                </div>
                <div className="refine-grid-4">
                  <label>
                    X {cropX}%
                    <input
                      type="range"
                      min="0"
                      max="70"
                      value={cropX}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        setCropX(v)
                        if (v + cropW > 100) setCropW(100 - v)
                      }}
                    />
                  </label>
                  <label>
                    Y {cropY}%
                    <input
                      type="range"
                      min="0"
                      max="70"
                      value={cropY}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        setCropY(v)
                        if (v + cropH > 100) setCropH(100 - v)
                      }}
                    />
                  </label>
                  <label>
                    W {cropW}%
                    <input
                      type="range"
                      min="20"
                      max={100 - cropX}
                      value={cropW}
                      onChange={(e) => setCropW(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    H {cropH}%
                    <input
                      type="range"
                      min="20"
                      max={100 - cropY}
                      value={cropH}
                      onChange={(e) => setCropH(Number(e.target.value))}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="button primary"
                  onClick={handleApplyRefine}
                  disabled={busy}
                >
                  {copy.dockReencode}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
