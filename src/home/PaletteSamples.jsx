'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { palettes } from '../palette/colors'
import { formatOKLCH } from '../palette/values'
import { copyText } from '../shared/clipboard'
import { reveal } from '../shared/effects'
import { commonCopy, homeCopy } from '../site/content'
import { usePalette, setPalette } from '../site/browserState'

export function PaletteSamples({ locale }) {
  const paletteId = usePalette()
  const text = commonCopy[locale]
  const copy = homeCopy[locale]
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
    const x = button.offsetLeft + button.offsetWidth / 2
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

  function copyChip(button, value) {
    const id = ++request.current
    void copyText(value, text.copyColor).then((copied) => {
      if (!copied || id !== request.current) return
      display(button, text.copied + value)
      timer.current = setTimeout(dismiss, 1250)
    })
  }

  const tipMessage = pending?.message || tip.message || announcement

  return (
    <div className="palette-samples" ref={panel}>
      {palettes.map((item) => {
        return (
          <div className="palette-row" role="group" aria-label={item.title} key={item.id}>
            <button
              className="palette-name"
              aria-pressed={paletteId === item.id}
              onClick={(event) => {
                dismiss()
                if (paletteId !== item.id) reveal(event, () => setPalette(item.id))
              }}
            >
              {item.title}
            </button>
            {item.colors.slice(0, 6).map(([name, zh, hex]) => {
              const value = '#' + hex
              const labelName = locale !== 'zh' ? name : zh
              return (
                <button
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
                      display(event.currentTarget, value + '  ·  ' + formatOKLCH(hex))
                  }}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(':focus-visible'))
                      display(event.currentTarget, value + '  ·  ' + formatOKLCH(hex))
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
                  onClick={(event) => copyChip(event.currentTarget, value)}
                />
              )
            })}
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
