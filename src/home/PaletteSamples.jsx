'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { palettes } from '../palette/colors'
import { formatOKLCH } from '../palette/values'
import { copyText } from '../shared/clipboard'
import { reveal } from '../shared/effects'
import { commonCopy, homeCopy } from '../site/content'
import { usePalette, setPalette } from '../site/browserState'

// Curated indices into each palette's 12 colors so every preview row reads as a cohesive tonal ramp matching its theme identity.
const previewIndices = {
  aster: [3, 7, 1, 5, 0, 2],
  rose: [3, 7, 6, 1, 5, 0],
  matcha: [7, 6, 1, 5, 0, 4],
  midnight: [2, 7, 1, 5, 4, 0],
}

export function PaletteSamples({ locale }) {
  const paletteId = usePalette()
  const text = commonCopy[locale]
  const panel = useRef(null)
  const tipElement = useRef(null)
  const timer = useRef(null)
  const request = useRef(0)
  const current = useRef(null)
  const [tip, setTip] = useState({ open: false, below: false, left: 0, message: '' })
  const [pending, setPending] = useState(null)
  const [announcement, setAnnouncement] = useState('')

  function dismiss() {
    clearTimeout(timer.current)
    timer.current = null
    current.current = null
    request.current++
    setPending(null)
    setTip((value) => (value.open ? { ...value, open: false } : value))
    setAnnouncement('')
  }

  function display(button, message) {
    dismiss()
    current.current = button
    setAnnouncement(message)
    setPending({ button, message, id: request.current })
  }

  useLayoutEffect(() => {
    if (!pending || !tipElement.current) return
    const { button, message } = pending
    const panelBox = panel.current.getBoundingClientRect()
    const buttonBox = button.getBoundingClientRect()
    const x = buttonBox.left - panelBox.left + buttonBox.width / 2
    const half = tipElement.current.offsetWidth / 2
    const left = Math.min(panel.current.clientWidth - half, Math.max(half, x))
    const space = tipElement.current.offsetHeight + 12
    const below = panelBox.top < space || (innerWidth <= 850 && panelBox.bottom + space < innerHeight)
    setTip({ open: true, below, left, message })
    setPending(null)
  }, [pending])

  useEffect(() => {
    dismiss()
  }, [paletteId])

  useEffect(() => {
    const close = () => dismiss()
    const escape = (event) => {
      if (event.key === 'Escape') close()
    }
    addEventListener('resize', close)
    document.addEventListener('keydown', escape)
    return () => {
      clearTimeout(timer.current)
      removeEventListener('resize', close)
      document.removeEventListener('keydown', escape)
    }
  }, [])

  function copyChip(button, value, labelName) {
    const id = ++request.current
    void copyText(value, text.copyColor).then((copied) => {
      if (!copied || id !== request.current) return
      display(button, text.copied + labelName + ' ' + value)
      timer.current = setTimeout(dismiss, 1250)
    })
  }

  const tipMessage = pending?.message || tip.message || announcement

  return (
    <div className="palette-samples" ref={panel}>
      {palettes.map((item) => {
        const active = paletteId === item.id
        const swatches = (previewIndices[item.id] || [0, 1, 2, 3, 4, 5])
          .map((idx) => item.colors[idx])
          .filter(Boolean)
        const modeLabel = text[item.mode]
        return (
          <div
            className="palette-row"
            data-active={active || undefined}
            role="group"
            aria-label={locale === 'zh' ? item.zh + ' ' + item.title : item.title}
            key={item.id}
          >
            <button
              type="button"
              className="palette-name"
              aria-pressed={active}
              onClick={(event) => {
                dismiss()
                if (!active) reveal(event, () => setPalette(item.id))
              }}
            >
              <span
                className="palette-orb"
                aria-hidden="true"
                style={{
                  background: 'linear-gradient(140deg,' + item.gradient.join(',') + ')',
                }}
              />
              <span className="palette-meta">
                <b>{locale === 'zh' ? item.zh : item.title}</b>
                <small>{locale === 'zh' ? item.title + ' · ' + modeLabel : modeLabel}</small>
              </span>
            </button>
            <div className="palette-chips">
              {swatches.map(([name, zh, hex]) => {
                const value = '#' + hex
                const labelName = locale !== 'zh' ? name : zh
                return (
                  <button
                    type="button"
                    className="chip"
                    key={name}
                    style={{ backgroundColor: value }}
                    aria-label={
                      locale === 'ja'
                        ? 'コピー ' + name + ' ' + value
                        : locale !== 'zh'
                          ? 'Copy ' + name + ' ' + value
                          : '复制' + zh + ' ' + value
                    }
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse')
                        display(
                          event.currentTarget,
                          labelName + '  ·  ' + value + '  ·  ' + formatOKLCH(hex)
                        )
                    }}
                    onFocus={(event) => {
                      if (event.currentTarget.matches(':focus-visible'))
                        display(
                          event.currentTarget,
                          labelName + '  ·  ' + value + '  ·  ' + formatOKLCH(hex)
                        )
                    }}
                    onBlur={(event) => {
                      if (current.current === event.currentTarget) dismiss()
                    }}
                    onPointerLeave={(event) => {
                      if (
                        current.current === event.currentTarget &&
                        !event.currentTarget.matches(':focus-visible') &&
                        !timer.current
                      )
                        dismiss()
                    }}
                    onClick={(event) => copyChip(event.currentTarget, value, labelName)}
                  />
                )
              })}
            </div>
          </div>
        )
      })}
      <div
        className={'chip-tip' + (tip.below ? ' below' : '') + (tip.open ? ' open' : '')}
        ref={tipElement}
        role="status"
        aria-atomic="true"
        style={{ left: tip.left + 'px' }}
      >
        {tipMessage}
      </div>
    </div>
  )
}
