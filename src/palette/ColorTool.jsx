'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { palettes } from './colors'
import { getRoles, serializeRoles } from './roles'
import { formatValue, contrast, serialize, swatchInk } from './values'
import { copyText } from '../shared/clipboard'
import { reveal } from '../shared/effects'
import { colorCopy, commonCopy, roleGroups } from '../site/content'
import { usePalette, setPalette, pushPaletteHash } from '../site/browserState'
import { localizedPath } from '../site/routes'
import styles from './palette.module.css'

const formats = ['HEX', 'RGB', 'HSL']

function modeLabel(item, english) {
  if (item.mode === 'dark') return english ? 'Dark' : '深色'
  return english ? 'Light' : '浅色'
}

function defaultsFor(id, view) {
  const palette = palettes.find((item) => item.id === id) || palettes[0]
  if (view === 'roles') {
    const roles = getRoles(id)
    return [roles.onAccent, roles.accent]
  }
  return [palette.colors[palette.sample[0]][2], palette.colors[palette.sample[1]][2]]
}

export function ColorTool({ locale }) {
  const paletteId = usePalette()
  const palette = palettes.find((item) => item.id === paletteId) || palettes[0]
  const english = locale === 'en'
  const copy = colorCopy[locale]
  const common = commonCopy[locale]
  const [view, setView] = useState('roles')
  const [format, setFormat] = useState('HEX')
  const [fg, setFg] = useState(() => defaultsFor('aster', 'roles')[0])
  const [bg, setBg] = useState(() => defaultsFor('aster', 'roles')[1])
  const [downloadsOpen, setDownloadsOpen] = useState(false)
  const [notice, setNotice] = useState({ show: false, text: '' })
  const [focusPair, setFocusPair] = useState(false)
  const saveButton = useRef(null)
  const exportArea = useRef(null)
  const fgSelect = useRef(null)
  const pairing = useRef(null)
  const noticeTimer = useRef(null)
  const roles = getRoles(paletteId)

  useLayoutEffect(() => {
    const [nextFg, nextBg] = defaultsFor(paletteId, view)
    setFg(nextFg)
    setBg(nextBg)
  }, [paletteId])

  useEffect(() => {
    return () => clearTimeout(noticeTimer.current)
  }, [])

  useEffect(() => {
    if (!focusPair) return
    pairing.current?.scrollIntoView({ block: 'center' })
    fgSelect.current?.focus({ preventScroll: true })
    setFocusPair(false)
  }, [focusPair])

  useEffect(() => {
    if (!downloadsOpen) return
    const closeOutside = (event) => {
      if (!exportArea.current?.contains(event.target)) setDownloadsOpen(false)
    }
    const closeOnFocus = (event) => {
      if (!exportArea.current?.contains(event.target)) setDownloadsOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return
      setDownloadsOpen(false)
      saveButton.current?.focus()
    }
    document.addEventListener('click', closeOutside)
    document.addEventListener('focusin', closeOnFocus)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('click', closeOutside)
      document.removeEventListener('focusin', closeOnFocus)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [downloadsOpen])

  async function copyValue(value, label) {
    if (!(await copyText(value, label))) return
    setNotice({ show: true, text: copy.copied + value })
    clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => {
      setNotice((current) => ({ ...current, show: false }))
    }, 1800)
  }

  function download(kind) {
    const semantic = view === 'roles'
    const data = semantic ? serializeRoles(roles, kind) : serialize(palette, kind)
    const variant = semantic ? (palette.mode === 'dark' ? '-dark' : '-light') : ''
    const blob = new Blob([data], {
      type: kind === 'css' ? 'text/css' : 'application/json',
    })
    const link = document.createElement('a')
    link.download = 'alicebyte-' + palette.id + variant + '.' + kind
    link.href = URL.createObjectURL(blob)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  function toggleExport(open) {
    setDownloadsOpen(open)
  }

  function chooseTab(event, item) {
    if (paletteId === item.id) return
    reveal(event, () => {
      pushPaletteHash(item.id)
      setPalette(item.id)
    })
  }

  function arrowGroup(event) {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    const choices = [...event.currentTarget.querySelectorAll('button')]
    const active = choices.indexOf(event.target)
    if (active < 0) return
    event.preventDefault()
    const next =
      choices[(active + (event.key === 'ArrowLeft' ? -1 : 1) + choices.length) % choices.length]
    next.focus()
    next.click()
  }

  function chooseView(next) {
    if (view === next) return
    setView(next)
    const [nextFg, nextBg] = defaultsFor(paletteId, next)
    setFg(nextFg)
    setBg(nextBg)
  }

  function swapColors() {
    setFg(bg)
    setBg(fg)
  }

  const roleOptionSource =
    view === 'roles'
      ? roleGroups[locale].flatMap((group) =>
          group.items.map(([key, name]) => ({ name, hex: roles[key] }))
        )
      : palette.colors.map(([name, zh, hex]) => ({
          name: english ? name : zh,
          hex,
        }))
  const ratio = contrast(fg, bg)
  const readability = copy.readability[Number(ratio >= 3) + Number(ratio >= 4.5) + Number(ratio >= 7)]
  function tile(hex, name, secondary, role) {
    const value = formatValue(hex, format)
    const label = (english ? 'Copy ' : '复制') + name + ' ' + value
    return {
      hex,
      name,
      secondary,
      role,
      value,
      label,
      paint: '#' + hex,
      ink: '#' + swatchInk(hex),
    }
  }

  function colorTiles() {
    return palette.colors.map(([name, zh, hex]) =>
      tile(hex, english ? name : zh, english ? zh : name, null)
    )
  }

  function roleTiles(group) {
    return group.items.map(([key, name, description]) => tile(roles[key], name, description, key))
  }

  function renderTile(item, signature = false) {
    return (
      <button
        className={'tile' + (signature ? ' signature-color' : '')}
        data-role={item.role || undefined}
        key={(item.role || '') + item.hex + item.name}
        style={{ '--paint': item.paint, '--on-paint': item.ink }}
        aria-label={item.label + ' · ' + item.secondary}
        onClick={() => copyValue(item.value, copy.copyColor)}
      >
        <span className="paint">
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="9" width="12" height="12" rx="3" />
            <path d="M15 5.7A2.7 2.7 0 0 0 12.3 3H6a3 3 0 0 0-3 3v6.3A2.7 2.7 0 0 0 5.7 15" />
          </svg>
        </span>
        <span className="tone">
          <b>{item.name}</b>
          <small>{item.secondary}</small>
        </span>
        <code>{item.value}</code>
      </button>
    )
  }

  return (
    <main className={`${styles.root} wrap colors`}>
      <div className="palette-heading">
        <h1>{copy.title}</h1>
      </div>
      <div className="tabs" role="group" aria-label={common.siteColors} onKeyDown={arrowGroup}>
        {palettes.map((item) => {
          const colors = getRoles(item.id)
          const mode = modeLabel(item, english)
          return (
            <button
              type="button"
              key={item.id}
              aria-pressed={paletteId === item.id}
              style={{
                '--card-surface': '#' + colors.surface,
                '--card-accent': '#' + colors.accent,
                '--card-text': '#' + colors.text,
                '--card-muted': '#' + colors.muted,
              }}
              onClick={(event) => chooseTab(event, item)}
            >
              <b>{item.title}</b>
              <small>{english ? mode : item.zh + ' · ' + mode}</small>
              <span className="chips" aria-hidden="true">
                {item.colors.slice(0, 4).map(([, , chip]) => (
                  <i key={chip} style={{ backgroundColor: '#' + chip }}></i>
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <div className="tools glass">
        <div className="views" role="group" aria-label={copy.paletteView} onKeyDown={arrowGroup}>
          <button
            type="button"
            data-view="roles"
            aria-pressed={view === 'roles'}
            onClick={() => chooseView('roles')}
          >
            {copy.uiRoles}
          </button>
          <button
            type="button"
            data-view="colors"
            aria-pressed={view === 'colors'}
            onClick={() => chooseView('colors')}
          >
            {copy.originalColors}
          </button>
        </div>
        <p>{copy.clickToCopy}</p>
        <div className="formats" role="group" aria-label={copy.colorFormat} onKeyDown={arrowGroup}>
          {formats.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={format === name}
              onClick={() => setFormat(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="export" ref={exportArea}>
          <button
            type="button"
            id="save"
            className="button primary"
            ref={saveButton}
            aria-expanded={downloadsOpen}
            aria-controls="downloads"
            onClick={() => toggleExport(!downloadsOpen)}
          >
            <svg className="icon" viewBox="0 0 24 24">
              <path d="M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5" />
            </svg>
            <span>{copy.exportPalette}</span>
          </button>
          <div id="downloads" hidden={!downloadsOpen}>
            <button
              type="button"
              data-format="css"
              onClick={() => {
                download('css')
                toggleExport(false)
                saveButton.current?.focus()
              }}
            >
              <b>CSS</b>
              <span>{copy.variables}</span>
            </button>
            <button
              type="button"
              data-format="json"
              onClick={() => {
                download('json')
                toggleExport(false)
                saveButton.current?.focus()
              }}
            >
              <b>JSON</b>
              <span>{copy.hexValues}</span>
            </button>
          </div>
        </div>
      </div>
      <div className="tiles" data-view={view} data-format={format}>
        {view === 'roles'
          ? roleGroups[locale].map((group, groupIndex) => (
              <section key={group.title}>
                <h2>{group.title}</h2>
                {roleTiles(group).map((item) => renderTile(item))}
                {groupIndex === 0 && (
                  <div
                    className="action-demo"
                    style={{ '--fill': '#' + roles.accent, '--label': '#' + roles.onAccent }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const [nextFg, nextBg] = defaultsFor(paletteId, 'roles')
                        setFg(nextFg)
                        setBg(nextBg)
                        setFocusPair(true)
                      }}
                    >
                      {copy.previewPair}
                    </button>
                    <small>
                      {copy.contrastLabel}
                      {contrast(roles.accent, roles.onAccent).toFixed(2)} : 1
                    </small>
                  </div>
                )}
              </section>
            ))
          : colorTiles().map((item, index) => renderTile(item, index < 4))}
      </div>
      <noscript>
        {copy.noScript}
        <Link href={localizedPath('home', locale)} prefetch={false}>
          {copy.returnHome}
        </Link>
      </noscript>
      <section className="pairing" ref={pairing}>
        <div className="pair-controls">
          <h2>{copy.colorPairing}</h2>
          <div className="choose">
            <label>
              <span>{copy.text}</span>
              <select id="fg" ref={fgSelect} value={fg} onChange={(event) => setFg(event.target.value)}>
                {roleOptionSource.map((item) => (
                  <option value={item.hex} key={item.hex}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" id="swap" aria-label={copy.swap} onClick={swapColors}>
              <svg className="icon" viewBox="0 0 24 24">
                <path d="M3 7h17l-5-5M21 17H4l5 5" />
              </svg>
            </button>
            <label>
              <span>{copy.background}</span>
              <select id="bg" value={bg} onChange={(event) => setBg(event.target.value)}>
                {roleOptionSource.map((item) => (
                  <option value={item.hex} key={item.hex}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ratio" aria-live="polite">
            <span>{copy.contrast}</span>
            <strong>{ratio.toFixed(2)} : 1</strong>
            <span id="readability">{readability}</span>
          </div>
        </div>
        <div className="sample" style={{ color: '#' + fg, backgroundColor: '#' + bg }}>
          <b>AliceByte</b>
          <span>绮境数语</span>
        </div>
      </section>
      <div id="notice" role="status" aria-live="polite" className={notice.show ? 'show' : undefined}>
        {notice.text}
      </div>
    </main>
  )
}
