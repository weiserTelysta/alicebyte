'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { palettes } from '../palette/colors'
import { reveal } from '../shared/effects'
import { homeCopy, commonCopy } from '../site/content'
import { usePalette, setPalette } from '../site/browserState'
import { localizedPath } from '../site/routes'
import { PaletteSamples } from './PaletteSamples'
import styles from './home.module.css'

function ArrowIcon({ name }) {
  return (
    <svg className="icon">
      <use href={'#' + name} />
    </svg>
  )
}

export function HomeView({ locale }) {
  const paletteId = usePalette()
  const copy = homeCopy[locale]
  const common = commonCopy[locale]
  const index = Math.max(
    0,
    palettes.findIndex((palette) => palette.id === paletteId)
  )
  const palette = palettes[index]
  const art = useRef(null)
  const sculpture = useRef(null)
  const indexRef = useRef(index)
  const colorHref = localizedPath('color', locale) + '#' + paletteId

  useEffect(() => {
    indexRef.current = index
    sculpture.current?.change(index)
  }, [index])

  useEffect(() => {
    let stopped = false
    let loading = false
    let instance
    const artElement = art.current
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')

    async function loadMotion() {
      if (stopped || loading || reduced.matches || navigator.connection?.saveData) return
      loading = true
      try {
        const { animate } = await import('../sculpture/motion.js')
        if (stopped || !artElement) return
        instance = animate(artElement, indexRef.current, reduced)
        sculpture.current = instance || null
      } catch {
        artElement?.classList.remove('ready')
      }
    }

    void loadMotion()
    reduced.addEventListener('change', loadMotion)
    return () => {
      stopped = true
      reduced.removeEventListener('change', loadMotion)
      instance?.destroy()
      if (sculpture.current === instance) sculpture.current = null
      artElement?.classList.remove('ready')
    }
  }, [])

  function choosePalette(event, id) {
    if (paletteId !== id) reveal(event, () => setPalette(id))
  }

  return (
    <main className={styles.root}>
      <div className="daylight" aria-hidden="true"></div>
      <div className="hero">
        <div className="wrap stage">
          <div className="intro">
            <h1>
              <span>A</span>liceBy<span>te</span>
            </h1>
            <p className="positioning">
              <span lang="zh-CN">{copy.positioningName}</span>
              <span>{copy.positioning}</span>
            </p>
            <div className="actions">
              <Link className="button primary" href={localizedPath('products', locale)} prefetch={false}>
                <span>{copy.exploreProducts}</span>
                <ArrowIcon name="arrow" />
              </Link>
              <Link className="button secondary" href={colorHref} prefetch={false}>
                <span>{copy.browsePalettes}</span>
                <ArrowIcon name="diagonal" />
              </Link>
            </div>
          </div>
          <div className="art" ref={art}>
            <img
              width="900"
              height="900"
              src={'/art/' + palette.id + '.webp'}
              alt=""
              fetchPriority="high"
            />
            <canvas role="button" tabIndex="0" aria-label={copy.turnAster}></canvas>
          </div>
          <div className="hero-base">
            <p className="slogan" lang="en">
              The world is beautiful!
            </p>
            <div className="swatches" role="group" aria-label={common.siteColors}>
              <span id="current-color" aria-live="polite">
                {palette.title}
              </span>
              {palettes.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={paletteId === item.id}
                  aria-label={locale !== 'zh' ? item.title : item.zh}
                  title={locale !== 'zh' ? item.title : item.zh}
                  style={{ '--a': item.gradient[0], '--b': item.gradient[1] }}
                  onClick={(event) => choosePalette(event, item.id)}
                ></button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <section className="wrap feature">
        <div>
          <h2>{copy.colorsTitle}</h2>
          <p>{copy.colorsDescription}</p>
          <Link className="text-link" href={colorHref} prefetch={false}>
            <span>{copy.viewColors}</span>
            <ArrowIcon name="arrow" />
          </Link>
        </div>
        <PaletteSamples locale={locale} />
      </section>
      <section className="wrap studio-note">
        <h2>{copy.studioTitle}</h2>
        <p>{copy.studioDescription}</p>
        <Link className="text-link" href={localizedPath('about', locale)} prefetch={false}>
          <span>{copy.about}</span>
          <ArrowIcon name="arrow" />
        </Link>
      </section>
    </main>
  )
}
