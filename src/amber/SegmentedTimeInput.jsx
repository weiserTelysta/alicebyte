'use client'

import { useEffect, useRef, useState } from 'react'
import { parseTimeInput } from './engine/timeFormat'

function splitSeconds(totalSec) {
  const safe = Math.max(0, Number(totalSec) || 0)
  // Round to nearest tenth FIRST so 59.96s rolls cleanly to 01:00 instead of 00:60
  const totalTenths = Math.round(safe * 10)
  const mins = Math.floor(totalTenths / 600)
  const remTenths = totalTenths - mins * 600
  const rem = remTenths / 10
  const secStr =
    remTenths % 10 !== 0 ? rem.toFixed(1).padStart(4, '0') : String(Math.floor(rem)).padStart(2, '0')
  return {
    minStr: String(mins).padStart(2, '0'),
    secStr,
  }
}

/**
 * Segmented [MM] : [SS] time input with a non-editable literal colon.
 * Eliminates the classic UX bug where selecting/typing overwrites ":" and turns "00:10" into "0010" (10 minutes).
 */
export function SegmentedTimeInput({
  id,
  label,
  seconds,
  onChangeSeconds,
  disabled = false,
  className = '',
  colonClassName = '',
  segClassName = '',
}) {
  const initial = splitSeconds(seconds)
  const [minText, setMinText] = useState(initial.minStr)
  const [secText, setSecText] = useState(initial.secStr)
  const editingRef = useRef(false)
  const minRef = useRef(null)
  const secRef = useRef(null)

  useEffect(() => {
    if (editingRef.current) return
    const next = splitSeconds(seconds)
    setMinText(next.minStr)
    setSecText(next.secStr)
  }, [seconds])

  function commitValues(rawMin, rawSec, normalize = false) {
    const m = Math.max(0, Math.min(999, parseInt(rawMin, 10) || 0))
    const sRaw = parseFloat(rawSec)
    const s = Number.isFinite(sRaw) && sRaw >= 0 ? sRaw : 0
    const total = Math.max(0, m * 60 + s)
    onChangeSeconds(total)
    if (normalize) {
      const formatted = splitSeconds(total)
      setMinText(formatted.minStr)
      setSecText(formatted.secStr)
    }
  }

  function handlePaste(e) {
    const pasted = e.clipboardData?.getData('text') || ''
    const parsed = parseTimeInput(pasted)
    if (parsed !== null) {
      e.preventDefault()
      onChangeSeconds(parsed)
      const formatted = splitSeconds(parsed)
      setMinText(formatted.minStr)
      setSecText(formatted.secStr)
    }
  }

  function stepBy(deltaSec) {
    const current = Math.max(0, (parseInt(minText, 10) || 0) * 60 + (parseFloat(secText) || 0))
    const next = Math.max(0, current + deltaSec)
    onChangeSeconds(next)
    const formatted = splitSeconds(next)
    setMinText(formatted.minStr)
    setSecText(formatted.secStr)
  }

  return (
    <div className={className} role="group" aria-label={label}>
      <span>{label}</span>
      <input
        id={id}
        ref={minRef}
        type="text"
        inputMode="numeric"
        aria-label={`${label} (分)`}
        className={segClassName}
        value={minText}
        disabled={disabled}
        maxLength={3}
        onFocus={(e) => {
          editingRef.current = true
          e.target.select()
        }}
        onBlur={() => {
          editingRef.current = false
          commitValues(minText, secText, true)
        }}
        onPaste={handlePaste}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 3)
          setMinText(digits)
          commitValues(digits, secText, false)
        }}
        onKeyDown={(e) => {
          if (e.key === ':' || e.key === '：' || e.key === '.') {
            e.preventDefault()
            secRef.current?.focus()
            secRef.current?.select()
          } else if (
            e.key === 'ArrowRight' &&
            e.currentTarget.selectionStart === e.currentTarget.value.length
          ) {
            e.preventDefault()
            secRef.current?.focus()
            secRef.current?.setSelectionRange(0, 0)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            stepBy(60)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            stepBy(-60)
          }
        }}
      />
      <span className={colonClassName} aria-hidden="true">
        :
      </span>
      <input
        id={`${id}-sec`}
        ref={secRef}
        type="text"
        inputMode="decimal"
        aria-label={`${label} (秒)`}
        className={segClassName}
        value={secText}
        disabled={disabled}
        maxLength={4}
        onFocus={(e) => {
          editingRef.current = true
          e.target.select()
        }}
        onBlur={() => {
          editingRef.current = false
          commitValues(minText, secText, true)
        }}
        onPaste={handlePaste}
        onChange={(e) => {
          const clean = e.target.value
            .replace(/[^0-9.]/g, '')
            .replace(/(\..*)\./g, '$1')
            .slice(0, 4)
          setSecText(clean)
          commitValues(minText, clean, false)
        }}
        onKeyDown={(e) => {
          if (
            (e.key === 'Backspace' &&
              e.currentTarget.selectionStart === 0 &&
              e.currentTarget.selectionEnd === 0) ||
            (e.key === 'ArrowLeft' && e.currentTarget.selectionStart === 0)
          ) {
            e.preventDefault()
            minRef.current?.focus()
            const len = minRef.current?.value.length || 0
            minRef.current?.setSelectionRange(len, len)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            stepBy(1)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            stepBy(-1)
          }
        }}
      />
    </div>
  )
}
