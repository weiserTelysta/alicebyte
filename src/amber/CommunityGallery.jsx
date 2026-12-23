'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { formatBytes, formatSeconds } from './engine/timeFormat'
import { TURNSTILE_SITE_KEY } from './links'

function useTurnstile(containerRef, active, action) {
  const [token, setToken] = useState('')
  const widgetIdRef = useRef(null)

  useEffect(() => {
    if (!active || !TURNSTILE_SITE_KEY || !containerRef.current) return
    let cancelled = false

    const renderWidget = () => {
      if (cancelled || !window.turnstile || !containerRef.current) return
      containerRef.current.innerHTML = ''
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        action,
        callback: (t) => setToken(t),
        'expired-callback': () => setToken(''),
        'error-callback': () => setToken(''),
      })
    }

    if (window.turnstile) {
      renderWidget()
    } else {
      const existing = document.querySelector('script[data-turnstile="1"]')
      if (existing) {
        existing.addEventListener('load', renderWidget, { once: true })
      } else {
        const s = document.createElement('script')
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        s.async = true
        s.dataset.turnstile = '1'
        s.onload = renderWidget
        document.head.appendChild(s)
      }
    }

    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {}
        widgetIdRef.current = null
      }
    }
  }, [active, action, containerRef])

  return [token, setToken]
}

export function CommunityGallery({ copy, uploadTriggerResult, onClearUploadTrigger }) {
  const PERIODS = ['7d', '30d', '365d', 'all']
  const [sort, setSort] = useState('hot')
  const [period, setPeriod] = useState('7d')
  const [tag, setTag] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [hoveredId, setHoveredId] = useState(null)
  const [loadedGifIds, setLoadedGifIds] = useState(() => new Set())
  const [user, setUser] = useState(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [authTab, setAuthTab] = useState('login')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reportTarget, setReportTarget] = useState(null)

  // Auth form state
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [authMsg, setAuthMsg] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [codeSent, setCodeSent] = useState(false)

  // Upload form state
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadCategory, setUploadCategory] = useState('other')
  const [uploadCaption, setUploadCaption] = useState('')
  const [uploadTagInput, setUploadTagInput] = useState('')
  const [uploadTags, setUploadTags] = useState([])
  const [uploadMsg, setUploadMsg] = useState('')
  const [uploadBusy, setUploadBusy] = useState(false)

  // Report form state
  const [reportReason, setReportReason] = useState('copyright')
  const [reportDetail, setReportDetail] = useState('')
  const [reportContact, setReportContact] = useState('')
  const [reportMsg, setReportMsg] = useState('')

  const authTsRef = useRef(null)
  const uploadTsRef = useRef(null)
  const [authTsToken] = useTurnstile(authTsRef, authOpen && authTab !== 'login', 'auth')
  const [uploadTsToken] = useTurnstile(uploadTsRef, uploadOpen, 'upload')

  // Batched impression queue
  const seenRef = useRef(new Set())
  const queueRef = useRef([])
  const cardNodesRef = useRef(new Map())

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      setUser(data.user || null)
    } catch {}
  }, [])

  const loadFeed = useCallback(async () => {
    setLoading(true)
    setOffline(false)
    try {
      const params = new URLSearchParams({ sort, page: String(page), limit: '12' })
      if (sort === 'hot') params.set('period', period)
      if (tag) params.set('category', tag)
      const res = await fetch(`/api/amber/feed?${params.toString()}`, {
        credentials: 'same-origin',
      })
      if (!res.ok) {
        setOffline(true)
        setItems([])
        return
      }
      const data = await res.json()
      setItems(Array.isArray(data.items) ? data.items : [])
      setTotal(Number(data.total) || 0)
      setTotalPages(Math.max(1, Number(data.totalPages) || 1))
    } catch {
      setOffline(true)
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [sort, period, tag, page])

  useEffect(() => {
    loadSession()
  }, [loadSession])

  useEffect(() => {
    loadFeed()
  }, [loadFeed])

  useEffect(() => {
    if (!uploadTriggerResult) return
    if (!user) {
      setAuthTab('login')
      setAuthOpen(true)
    } else {
      setUploadTitle(uploadTriggerResult.sourceMeta?.title?.slice(0, 56) || '')
      setUploadCategory('other')
      setUploadCaption('')
      setUploadTagInput('')
      setUploadTags([])
      setUploadMsg('')
      setUploadOpen(true)
    }
  }, [uploadTriggerResult, user])

  // IntersectionObserver for exposure-debiased impression batching
  const flushImpressions = useCallback(() => {
    if (!queueRef.current.length) return
    const batch = queueRef.current.splice(0, 24)
    const body = JSON.stringify({ impressions: batch })
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/amber/impressions', new Blob([body], { type: 'application/json' }))
    } else {
      fetch('/api/amber/impressions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'same-origin',
        keepalive: true,
      }).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!items.length || typeof IntersectionObserver === 'undefined') return
    const timers = new Map()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.dataset.amberId
          const token = entry.target.dataset.impToken
          if (!id || !token || seenRef.current.has(id)) continue
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (!timers.has(id)) {
              timers.set(
                id,
                setTimeout(() => {
                  seenRef.current.add(id)
                  queueRef.current.push(token)
                  timers.delete(id)
                }, 800)
              )
            }
          } else if (timers.has(id)) {
            clearTimeout(timers.get(id))
            timers.delete(id)
          }
        }
      },
      { threshold: [0.5] }
    )
    for (const node of cardNodesRef.current.values()) {
      if (node) observer.observe(node)
    }
    const flushTimer = setInterval(flushImpressions, 5000)
    const onHidden = () => {
      if (document.hidden) flushImpressions()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      observer.disconnect()
      for (const t of timers.values()) clearTimeout(t)
      clearInterval(flushTimer)
      document.removeEventListener('visibilitychange', onHidden)
      flushImpressions()
    }
  }, [items, flushImpressions])

  async function toggleLike(amberId) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === amberId
          ? {
              ...item,
              liked: !item.liked,
              likeCount: Math.max(0, item.likeCount + (item.liked ? -1 : 1)),
            }
          : item
      )
    )
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(amberId)}/like`, {
        method: 'POST',
        credentials: 'same-origin',
      })
      if (!res.ok) throw new Error('like failed')
      const data = await res.json()
      setItems((prev) =>
        prev.map((item) =>
          item.id === amberId ? { ...item, liked: Boolean(data.liked), likeCount: data.likeCount } : item
        )
      )
    } catch {
      loadFeed()
    }
  }

  async function handleSendCode() {
    setAuthBusy(true)
    setAuthMsg('')
    try {
      const res = await fetch('/api/auth/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email,
          purpose: authTab === 'reset' ? 'reset' : 'register',
          turnstileToken: authTsToken,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '发送失败')
      setCodeSent(true)
      setAuthMsg('验证码已发送，5 分钟内有效。')
    } catch (err) {
      setAuthMsg(err.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault()
    setAuthBusy(true)
    setAuthMsg('')
    try {
      const endpoint =
        authTab === 'login'
          ? '/api/auth/login'
          : authTab === 'register'
            ? '/api/auth/register'
            : '/api/auth/reset'
      const payload =
        authTab === 'login'
          ? { email, password, remember: true }
          : authTab === 'register'
            ? { email, password, displayName, code: emailCode, turnstileToken: authTsToken }
            : { email, password, code: emailCode, turnstileToken: authTsToken }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '操作失败')
      if (authTab === 'reset') {
        setAuthTab('login')
        setAuthMsg('密码已重置，请使用新密码登录。')
      } else {
        setUser(data.user)
        setAuthOpen(false)
        setPassword('')
        setEmailCode('')
      }
    } catch (err) {
      setAuthMsg(err.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    setUser(null)
  }

  function addCustomTag(raw) {
    const cleaned = String(raw || '')
      .replace(/^#+/, '')
      .trim()
      .slice(0, 16)
    if (!cleaned) return
    setUploadTags((prev) => {
      if (prev.length >= 3 || prev.includes(cleaned)) return prev
      return [...prev, cleaned]
    })
    setUploadTagInput('')
  }

  async function handleUploadSubmit(e) {
    e.preventDefault()
    if (!uploadTriggerResult?.gifBlob) return
    setUploadBusy(true)
    setUploadMsg('')
    try {
      const pendingTag = uploadTagInput.replace(/^#+/, '').trim().slice(0, 16)
      const finalTags =
        pendingTag && !uploadTags.includes(pendingTag) && uploadTags.length < 3
          ? [...uploadTags, pendingTag]
          : uploadTags
      const form = new FormData()
      form.append('title', uploadTitle.trim())
      form.append('category', uploadCategory)
      if (uploadCaption.trim()) form.append('caption', uploadCaption.trim())
      form.append('tags', JSON.stringify(finalTags))
      form.append('bvid', uploadTriggerResult.sourceMeta.bvid)
      form.append('biliPage', String(uploadTriggerResult.sourceMeta.page || 1))
      form.append('startSec', String(uploadTriggerResult.sourceMeta.startSec || 0))
      form.append('endSec', String(uploadTriggerResult.sourceMeta.endSec || 5))
      form.append('preset', uploadTriggerResult.preset || 'amber')
      if (uploadTsToken) form.append('turnstileToken', uploadTsToken)
      form.append('gif', uploadTriggerResult.gifBlob, `${uploadTriggerResult.sourceMeta.bvid}.gif`)
      if (uploadTriggerResult.posterBlob) {
        form.append('poster', uploadTriggerResult.posterBlob, 'poster.webp')
      }
      const res = await fetch('/api/amber/upload', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '上传失败')
      setUploadMsg(
        data.status === 'approved' ? '已发布至琥珀陈列！' : '投稿已提交，等待审核通过后进入陈列。'
      )
      setTimeout(() => {
        setUploadOpen(false)
        onClearUploadTrigger?.()
        loadFeed()
      }, 1200)
    } catch (err) {
      setUploadMsg(err.message)
    } finally {
      setUploadBusy(false)
    }
  }

  async function handleReportSubmit(e) {
    e.preventDefault()
    if (!reportTarget) return
    setReportMsg('')
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(reportTarget.id)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          reason: reportReason,
          detail: reportDetail,
          contact: reportContact,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '提交失败')
      setReportMsg('反馈已收到，我们会尽快核查处理。')
      setTimeout(() => {
        setReportTarget(null)
        setReportDetail('')
        setReportContact('')
        setReportMsg('')
      }, 1200)
    } catch (err) {
      setReportMsg(err.message)
    }
  }

  return (
    <section className="community-section" aria-labelledby="community-heading">
      <div className="community-head">
        <h2 id="community-heading">{copy.communityTitle}</h2>
        <div className="community-account">
          {user ? (
            <div className="user-pill">
              <span>
                {user.displayName} <small>#{user.publicUid}</small>
              </span>
              {(user.role === 'admin' || user.role === 'superadmin') && (
                <a href="/alicebyte-console/" className="console-link">
                  Console
                </a>
              )}
              <button type="button" onClick={handleLogout}>
                {copy.logout}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="account-btn"
              onClick={() => {
                setAuthTab('login')
                setAuthOpen(true)
              }}
            >
              {copy.accountTrigger}
            </button>
          )}
        </div>
      </div>

      <div className="community-bar">
        <div className="sort-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={sort === 'hot'}
            className={'period-cycle' + (sort === 'hot' ? ' active' : '')}
            onClick={() => {
              if (sort === 'hot') {
                setPeriod((cur) => PERIODS[(PERIODS.indexOf(cur) + 1) % PERIODS.length])
              } else {
                setSort('hot')
              }
              setPage(1)
            }}
            title="点击切换：本周 / 本月 / 本年 / 全部"
          >
            {copy.periodLabels?.[period] || copy.sortRolling} ↻
          </button>
          {[
            ['latest', copy.sortLatest],
            ['featured', copy.sortAllTime],
            ['all', copy.sortAll || copy.allTags],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sort === key}
              className={sort === key ? 'active' : ''}
              onClick={() => {
                setSort(key)
                setPage(1)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="tag-chips">
          <button
            type="button"
            className={!tag ? 'active' : ''}
            onClick={() => {
              setTag('')
              setPage(1)
            }}
          >
            {copy.allTags}
          </button>
          {copy.tags.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tag === item.id ? 'active' : ''}
              onClick={() => {
                setTag(item.id)
                setPage(1)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="community-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="amber-card skeleton glass" aria-hidden="true" />
          ))}
        </div>
      ) : offline ? (
        <div className="community-placeholder glass">
          <p>{copy.communityOffline}</p>
        </div>
      ) : !items.length ? (
        <div className="community-placeholder glass">
          <p>{copy.communityEmpty}</p>
        </div>
      ) : (
        <div className="community-grid">
          {items.map((item) => {
            const activeGif = hoveredId === item.id
            const jumpUrl = `https://www.bilibili.com/video/${item.bvid}?p=${item.biliPage || 1}&t=${Math.floor(item.startSec || 0)}`
            return (
              <article
                key={item.id}
                className="amber-card"
                data-amber-id={item.id}
                data-imp-token={item.impToken || ''}
                ref={(node) => {
                  if (node) cardNodesRef.current.set(item.id, node)
                  else cardNodesRef.current.delete(item.id)
                }}
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
                onFocus={() => setHoveredId(item.id)}
                onClick={() => setHoveredId((cur) => (cur === item.id ? null : item.id))}
              >
                <div className="amber-media">
                  <img
                    src={activeGif ? item.gifUrl : item.posterUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    onLoad={() => {
                      if (activeGif && !loadedGifIds.has(item.id)) {
                        setLoadedGifIds((prev) => new Set(prev).add(item.id))
                      }
                    }}
                  />
                  {item.isFresh && <span className="fresh-pill">{copy.freshBadge}</span>}
                  {!activeGif && (
                    <span className="gif-cue" aria-hidden="true">
                      GIF
                    </span>
                  )}
                  {activeGif && !loadedGifIds.has(item.id) && (
                    <span className="gif-cue loading" aria-hidden="true">
                      …
                    </span>
                  )}
                </div>
                <div className="amber-card-body">
                  <div className="amber-title-row">
                    <h3 title={item.title}>{item.title}</h3>
                    <button
                      type="button"
                      className={'like-btn' + (item.liked ? ' liked' : '')}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleLike(item.id)
                      }}
                      aria-label={`Like ${item.title}`}
                    >
                      ♥ {item.likeCount}
                    </button>
                  </div>
                  {item.caption && <p className="card-caption">{item.caption}</p>}
                  <div className="amber-meta">
                    <div className="amber-meta-left">
                      <span title={`#${item.authorUid}`}>{item.authorName}</span>
                      <span className="meta-dot">·</span>
                      <a
                        href={jumpUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={copy.sourceJump}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {formatSeconds(item.startSec)} ↗
                      </a>
                      {Array.isArray(item.tags) &&
                        item.tags.slice(0, 2).map((t) => (
                          <span key={t} className="meta-tag">
                            #{t}
                          </span>
                        ))}
                    </div>
                    <div className="amber-card-actions">
                      <a
                        href={`${item.gifUrl}?dl=1&name=${encodeURIComponent(`${item.bvid}-${item.id}.gif`)}`}
                        download={`${item.bvid}-${item.id}.gif`}
                        className="card-mini-btn card-dl-btn"
                        title={`${copy.dockDownload} GIF · ${formatBytes(item.gifBytes)}`}
                        aria-label={`${copy.dockDownload} ${item.title}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <svg
                          viewBox="0 0 18 18"
                          width="15"
                          height="15"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M9 3v8.5M5.5 8.5 9 12l3.5-3.5M3.5 14.5h11" />
                        </svg>
                        <span className="dl-label">{copy.dockDownload}</span>
                      </a>
                      <button
                        type="button"
                        className="card-mini-btn"
                        title={copy.reportAction}
                        aria-label={copy.reportAction}
                        onClick={(e) => {
                          e.stopPropagation()
                          setReportTarget(item)
                        }}
                      >
                        ···
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav className="gallery-pager" aria-label="Pagination">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ←
          </button>
          <span>
            {page} / {totalPages}
            {total > 0 ? ` · ${total}` : ''}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            →
          </button>
        </nav>
      )}

      {authOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setAuthOpen(false)
              onClearUploadTrigger?.()
            }
          }}
        >
          <div className="modal-card glass">
            <div className="dialog-head">
              <h2>AliceByte 账号</h2>
              <button
                type="button"
                className="dialog-close"
                onClick={() => {
                  setAuthOpen(false)
                  onClearUploadTrigger?.()
                }}
              >
                ×
              </button>
            </div>
            <div className="auth-tabs">
              {[
                ['login', '登录'],
                ['register', '注册'],
                ['reset', '找回密码'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={authTab === k ? 'active' : ''}
                  onClick={() => {
                    setAuthTab(k)
                    setAuthMsg('')
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <form className="modal-form" onSubmit={handleAuthSubmit}>
              <label>
                邮箱（唯一登录凭证）
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              {authTab === 'register' && (
                <label>
                  昵称（允许重名，2–24 字符）
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={24}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="给自己起个名字"
                  />
                </label>
              )}
              {authTab !== 'login' && (
                <div className="code-row">
                  <label>
                    6 位邮箱验证码
                    <input
                      type="text"
                      required
                      pattern="\d{6}"
                      maxLength={6}
                      value={emailCode}
                      onChange={(e) => setEmailCode(e.target.value)}
                      placeholder="123456"
                    />
                  </label>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={authBusy || !email}
                    onClick={handleSendCode}
                  >
                    {codeSent ? '重发验证码' : '获取验证码'}
                  </button>
                </div>
              )}
              <label>
                {authTab === 'reset' ? '新密码（8–128 位）' : '密码（8–128 位）'}
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {authTab !== 'login' && TURNSTILE_SITE_KEY && <div ref={authTsRef} />}
              {authMsg && <p className="form-msg">{authMsg}</p>}
              <button type="submit" className="button primary" disabled={authBusy}>
                {authTab === 'login' ? '登录' : authTab === 'register' ? '完成注册' : '重置密码'}
              </button>
            </form>
          </div>
        </div>
      )}

      {uploadOpen && uploadTriggerResult && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setUploadOpen(false)
              onClearUploadTrigger?.()
            }
          }}
        >
          <div className="modal-card glass">
            <div className="dialog-head">
              <h2>投稿至琥珀陈列</h2>
              <button
                type="button"
                className="dialog-close"
                onClick={() => {
                  setUploadOpen(false)
                  onClearUploadTrigger?.()
                }}
              >
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={handleUploadSubmit}>
              <div className="upload-preview-row">
                {uploadTriggerResult.gifUrl && (
                  <img
                    src={uploadTriggerResult.gifUrl}
                    alt={uploadTitle || 'GIF'}
                    className="upload-thumb"
                  />
                )}
                <div className="upload-source-info">
                  <div>
                    {uploadTriggerResult.sourceMeta?.bvid} · P{uploadTriggerResult.sourceMeta?.page || 1}
                  </div>
                  <div>
                    {formatSeconds(uploadTriggerResult.sourceMeta?.startSec || 0)} –{' '}
                    {formatSeconds(uploadTriggerResult.sourceMeta?.endSec || 5)} ·{' '}
                    {formatBytes(uploadTriggerResult.bytes)}
                  </div>
                </div>
              </div>
              <label>
                标题
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="给这段名场面起个标题"
                />
              </label>
              <div>
                <span className="field-label">分区</span>
                <div className="tag-chips" style={{ marginTop: 8 }}>
                  {copy.tags.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={uploadCategory === item.id ? 'active' : ''}
                      onClick={() => setUploadCategory(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="field-label">标签（选填，最多 3 个）</span>
                <div className="custom-tag-row">
                  <input
                    type="text"
                    maxLength={16}
                    value={uploadTagInput}
                    disabled={uploadTags.length >= 3}
                    onChange={(e) => setUploadTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
                        e.preventDefault()
                        addCustomTag(uploadTagInput)
                      }
                    }}
                    placeholder={uploadTags.length >= 3 ? '已达上限 3 个' : '输入标签后按回车，如 街霸6'}
                  />
                  <button
                    type="button"
                    className="button secondary"
                    disabled={uploadTags.length >= 3 || !uploadTagInput.trim()}
                    onClick={() => addCustomTag(uploadTagInput)}
                  >
                    添加
                  </button>
                </div>
                {uploadTags.length > 0 && (
                  <div className="custom-tag-list">
                    {uploadTags.map((t) => (
                      <span key={t} className="custom-tag-pill">
                        #{t}
                        <button
                          type="button"
                          aria-label={`移除 ${t}`}
                          onClick={() => setUploadTags((prev) => prev.filter((x) => x !== t))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <label>
                推荐词（选填，最多 120 字）
                <textarea
                  rows={2}
                  maxLength={120}
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  placeholder="写一句安利或名场面解说…"
                />
              </label>
              {TURNSTILE_SITE_KEY && <div ref={uploadTsRef} />}
              {uploadMsg && <p className="form-msg">{uploadMsg}</p>}
              <button type="submit" className="button primary" disabled={uploadBusy}>
                {uploadBusy ? '正在上传…' : '确认投稿（审后陈列）'}
              </button>
            </form>
          </div>
        </div>
      )}

      {reportTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReportTarget(null)
          }}
        >
          <div className="modal-card glass">
            <div className="dialog-head">
              <h2>版权 / 违规反馈</h2>
              <button type="button" className="dialog-close" onClick={() => setReportTarget(null)}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={handleReportSubmit}>
              <p className="dialog-lead">
                对象：{reportTarget.title}（也可直接发送权利声明至 weiser@alicebyte.com）
              </p>
              <label>
                原因
                <select value={reportReason} onChange={(e) => setReportReason(e.target.value)}>
                  <option value="copyright">版权 / 原作者下架请求</option>
                  <option value="nsfw">不适或违规画面</option>
                  <option value="spam">垃圾广告 / 误导来源</option>
                  <option value="other">其他问题</option>
                </select>
              </label>
              <label>
                补充说明
                <textarea
                  rows={3}
                  maxLength={500}
                  value={reportDetail}
                  onChange={(e) => setReportDetail(e.target.value)}
                />
              </label>
              <label>
                联系邮箱（选填）
                <input
                  type="email"
                  maxLength={120}
                  value={reportContact}
                  onChange={(e) => setReportContact(e.target.value)}
                />
              </label>
              {reportMsg && <p className="form-msg">{reportMsg}</p>}
              <button type="submit" className="button primary">
                提交反馈
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
