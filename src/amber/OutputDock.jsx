'use client'

import { useEffect, useRef, useState } from 'react'
import {
  COMMUNITY_MAX_GIF_BYTES,
  COMPACT_SHARE_GIF_BYTES,
  WECHAT_EMOJI_GIF_BYTES,
} from './engine/memoryGuard'
import { formatBytes, formatSeconds } from './engine/timeFormat'

export function OutputDock({
  copy,
  result,
  clipBuffer,
  busy,
  exportBusyFormat = '',
  isMobileUi = false,
  onDownload,
  onExportFormat,
  onReencode,
  onRequestUpload,
  onCompressForUpload,
  onCompressCompact,
  onCompressWechat,
}) {
  const [refineOpen, setRefineOpen] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const exportMenuRef = useRef(null)
  const [videoUrl, setVideoUrl] = useState(null)
  const [videoFallback, setVideoFallback] = useState(false)
  const [detectedDur, setDetectedDur] = useState(0)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(5)
  const [cropX, setCropX] = useState(0)
  const [cropY, setCropY] = useState(0)
  const [cropW, setCropW] = useState(100)
  const [cropH, setCropH] = useState(100)

  const hasClipSource = Boolean(clipBuffer?.bytes || clipBuffer?.file)

  const clipFile = clipBuffer?.file || null
  const clipBytes = clipBuffer?.bytes || null
  const clipPreviewKind = clipBuffer?.previewKind || 'video'

  // Key media object URL + initial trim/crop reset strictly on the underlying clip source identity
  // so persisting crop/trim back into clipBuffer after Re-encode never wipes sliders or reloads <video>.
  useEffect(() => {
    setVideoFallback(clipPreviewKind === 'gif')
    setDetectedDur(0)
    if (!clipBytes && !clipFile) {
      setVideoUrl(null)
      return
    }
    const sourceBlob = clipFile
      ? clipFile
      : new Blob([clipBytes], { type: clipBuffer?.mimeType || 'video/mp4' })
    const url = URL.createObjectURL(sourceBlob)
    setVideoUrl(url)
    setTrimStart(Number((clipBuffer?.trimOffsetSec || 0).toFixed(1)))
    setTrimEnd(Number(((clipBuffer?.trimOffsetSec || 0) + (clipBuffer?.clipDurationSec || 5)).toFixed(1)))
    setCropX(0)
    setCropY(0)
    setCropW(100)
    setCropH(100)
    return () => URL.revokeObjectURL(url)
  }, [clipFile, clipBytes, clipPreviewKind])

  useEffect(() => {
    if (!exportMenuOpen) return
    const onDocClick = (e) => {
      if (!exportMenuRef.current?.contains(e.target)) setExportMenuOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setExportMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [exportMenuOpen])

  const exportBusy = Boolean(exportBusyFormat)
  const overUploadLimit = Boolean(result && result.bytes > COMMUNITY_MAX_GIF_BYTES)
  const overCompactLimit = Boolean(
    result && hasClipSource && result.bytes > COMPACT_SHARE_GIF_BYTES && !overUploadLimit
  )
  const overWechatLimit = Boolean(
    result && hasClipSource && result.bytes > WECHAT_EMOJI_GIF_BYTES && !overUploadLimit
  )
  // Both Bilibili clips AND local clips can request community upload (local clips prompt for a linked BV in the modal)
  const canUpload = Boolean(result && result.gifBlob)
  const maxVideoDur = Math.max(0.5, detectedDur || clipBuffer?.segmentDurationSec || trimEnd + 1)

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
              <button
                type="button"
                className="button primary"
                onClick={onDownload}
                disabled={busy || exportBusy}
              >
                {copy.dockDownload}
              </button>
              {hasClipSource && onExportFormat && (
                <div className="export-menu-wrap" ref={exportMenuRef}>
                  <button
                    type="button"
                    className={'button secondary export-menu-trigger' + (exportMenuOpen ? ' open' : '')}
                    aria-expanded={exportMenuOpen}
                    aria-haspopup="menu"
                    disabled={busy || exportBusy}
                    onClick={() => setExportMenuOpen((v) => !v)}
                  >
                    <span>
                      {exportBusy
                        ? copy.dockExportingMp4 || '导出中…'
                        : copy.dockMoreFormats || '更多格式'}
                    </span>
                    <svg
                      className="filter-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  {exportMenuOpen && (
                    <div className="export-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuOpen(false)
                          onExportFormat('mp4')
                        }}
                      >
                        <strong>{copy.dockExportMp4 || '原画 MP4'}</strong>
                        <small>H.264</small>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuOpen(false)
                          onExportFormat('webp')
                        }}
                      >
                        <strong>{copy.dockExportWebp || '动态 WebP'}</strong>
                        <small>24-bit</small>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuOpen(false)
                          onExportFormat('apng')
                        }}
                      >
                        <strong>{copy.dockExportApng || 'APNG 动图'}</strong>
                        <small>Lossless</small>
                      </button>
                    </div>
                  )}
                </div>
              )}
              {hasClipSource && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setRefineOpen((v) => !v)}
                  disabled={busy || exportBusy}
                >
                  {refineOpen ? copy.dockCloseRefine : copy.dockRefine}
                </button>
              )}
              {overCompactLimit && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={onCompressCompact}
                  disabled={busy || exportBusy}
                >
                  {copy.dockCompact2m}
                </button>
              )}
              {overWechatLimit && !overCompactLimit && onCompressWechat && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={onCompressWechat}
                  disabled={busy || exportBusy}
                >
                  {copy.dockCompact1m || '压至 1MB 微信表情'}
                </button>
              )}
              {canUpload && !overUploadLimit && (
                <button
                  type="button"
                  className="button upload-cta"
                  onClick={onRequestUpload}
                  disabled={busy || exportBusy}
                >
                  {copy.dockUpload}
                </button>
              )}
              {canUpload && overUploadLimit && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={onCompressForUpload}
                  disabled={busy || exportBusy}
                >
                  {copy.dockCompressUpload}
                </button>
              )}
            </div>
          </div>

          {isMobileUi && copy.mobileSaveHint && <p className="dock-mobile-hint">{copy.mobileSaveHint}</p>}

          {canUpload && overUploadLimit && <p className="dock-notice">{copy.dockOverLimit}</p>}

          {refineOpen && (videoUrl || result?.gifUrl) && (
            <div className="refine-panel">
              <div className="refine-video-box">
                {!videoFallback && videoUrl ? (
                  <video
                    src={videoUrl}
                    controls
                    muted
                    playsInline
                    className="refine-video"
                    onLoadedMetadata={(e) => {
                      const d = Number(e.currentTarget.duration)
                      if (Number.isFinite(d) && d > 0) setDetectedDur(d)
                    }}
                    onError={() => setVideoFallback(true)}
                  />
                ) : (
                  <img
                    src={result.gifUrl}
                    alt={result.sourceMeta?.title || copy.title}
                    className="refine-video"
                  />
                )}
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
              {videoFallback && (
                <p className="refine-fallback-note">
                  {copy.refineFallbackNote ||
                    '当前格式暂不支持浏览器原生播放，已用生成动图预览裁切范围，可继续调整时间与裁切后重新生成。'}
                </p>
              )}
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
                  disabled={busy || exportBusy}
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
