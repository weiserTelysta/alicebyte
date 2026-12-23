'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatBytes, formatSeconds } from './engine/timeFormat'
import { TURNSTILE_SITE_KEY } from './links'

function formatCommentTime(unixSec) {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec || 0))
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`
  const d = new Date(Number(unixSec) * 1000)
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}`
}

const ROLE_TEXT = {
  superadmin: '超级管理员',
  admin: '管理员',
  user: '普通用户',
  trusted: '普通用户',
}

async function cropAvatarToWebp(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const size = 256
    const side = Math.min(img.naturalWidth || size, img.naturalHeight || size)
    const sx = Math.max(0, ((img.naturalWidth || side) - side) / 2)
    const sy = Math.max(0, ((img.naturalHeight || side) - side) / 2)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, size, size)
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.88))
  } finally {
    URL.revokeObjectURL(url)
  }
}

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
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false)
  const [moreCatOpen, setMoreCatOpen] = useState(false)
  const periodWrapRef = useRef(null)
  const moreCatWrapRef = useRef(null)
  const [tag, setTag] = useState('')
  const [activeHashtag, setActiveHashtag] = useState('')
  const [hotHashtags, setHotHashtags] = useState([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [hoveredId, setHoveredId] = useState(null)
  const [loadedGifIds, setLoadedGifIds] = useState(() => new Set())
  const [detailItem, setDetailItem] = useState(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [comments, setComments] = useState([])
  const [commentsTotal, setCommentsTotal] = useState(0)
  const [commentsPage, setCommentsPage] = useState(1)
  const [commentsHasMore, setCommentsHasMore] = useState(false)
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [replyTarget, setReplyTarget] = useState(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentMsg, setCommentMsg] = useState('')
  const [user, setUser] = useState(null)
  const [accountSlot, setAccountSlot] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [myAmbers, setMyAmbers] = useState([])
  const [myLoading, setMyLoading] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [profileMsg, setProfileMsg] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const menuWrapRef = useRef(null)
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
      if (activeHashtag) params.set('hashtag', activeHashtag)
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
  }, [sort, period, tag, activeHashtag, page])

  const loadHotTags = useCallback(async () => {
    try {
      const res = await fetch('/api/amber/tags?limit=12', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      setHotHashtags(Array.isArray(data.items) ? data.items : [])
    } catch {}
  }, [])

  useEffect(() => {
    loadSession()
    loadHotTags()
    setAccountSlot(document.getElementById('immersive-account-slot'))
    const params = new URLSearchParams(window.location.search)
    const sharedId = params.get('amber')
    if (sharedId && /^[a-zA-Z0-9_-]{8,32}$/.test(sharedId)) {
      fetch(`/api/amber/${encodeURIComponent(sharedId)}`, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.item) setDetailItem(data.item)
        })
        .catch(() => {})
    }
  }, [loadSession])

  const loadComments = useCallback(async (amberId, targetPage = 1, append = false) => {
    setCommentsLoading(true)
    try {
      const res = await fetch(
        `/api/amber/${encodeURIComponent(amberId)}/comments?page=${targetPage}&limit=20`,
        { credentials: 'same-origin' }
      )
      if (!res.ok) return
      const data = await res.json()
      const list = Array.isArray(data.items) ? data.items : []
      setComments((prev) => (append ? [...prev, ...list] : list))
      setCommentsTotal(Number(data.total) || 0)
      setCommentsPage(targetPage)
      setCommentsHasMore(Boolean(data.hasMore))
    } finally {
      setCommentsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!detailItem?.id) return
    setComments([])
    setCommentsTotal(detailItem.commentCount ?? 0)
    setCommentsPage(1)
    setCommentsHasMore(false)
    setReplyTarget(null)
    setCommentText('')
    setCommentMsg('')
    loadComments(detailItem.id, 1, false)
  }, [detailItem?.id, loadComments])

  async function handleCommentSubmit(e) {
    e.preventDefault()
    if (!detailItem?.id || !commentText.trim()) return
    setCommentBusy(true)
    setCommentMsg('')
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(detailItem.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          body: commentText.trim(),
          replyToId: replyTarget?.id || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '发表失败')
      setComments((prev) => [data.comment, ...prev])
      setCommentsTotal((n) => n + 1)
      setCommentText('')
      setReplyTarget(null)
    } catch (err) {
      setCommentMsg(err.message)
    } finally {
      setCommentBusy(false)
    }
  }

  async function handleDeleteComment(commentId) {
    if (!detailItem?.id) return
    const res = await fetch(
      `/api/amber/${encodeURIComponent(detailItem.id)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE', credentials: 'same-origin' }
    )
    if (res.ok) {
      setComments((prev) => prev.filter((c) => c.id !== commentId))
      setCommentsTotal((n) => Math.max(0, n - 1))
    }
  }

  function openDetail(item) {
    setCopiedLink(false)
    setDetailItem(item)
    const u = new URL(window.location.href)
    u.searchParams.set('amber', item.id)
    window.history.replaceState(null, '', u.pathname + u.search + u.hash)
  }

  function closeDetail() {
    setDetailItem(null)
    const u = new URL(window.location.href)
    if (u.searchParams.has('amber')) {
      u.searchParams.delete('amber')
      window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
    }
  }

  useEffect(() => {
    if (!detailItem) return
    const onKey = (e) => {
      if (e.key === 'Escape') {
        closeDetail()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const idx = items.findIndex((i) => i.id === detailItem.id)
        if (idx < 0 || items.length <= 1) return
        const nextIdx =
          e.key === 'ArrowRight' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
        openDetail(items[nextIdx])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailItem, items])

  useEffect(() => {
    if (!menuOpen && !periodMenuOpen && !moreCatOpen) return
    const onDocClick = (e) => {
      if (!menuWrapRef.current?.contains(e.target)) setMenuOpen(false)
      if (!periodWrapRef.current?.contains(e.target)) setPeriodMenuOpen(false)
      if (!moreCatWrapRef.current?.contains(e.target)) setMoreCatOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setPeriodMenuOpen(false)
        setMoreCatOpen(false)
      }
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen, periodMenuOpen, moreCatOpen])

  const loadMyAmbers = useCallback(async () => {
    setMyLoading(true)
    try {
      const res = await fetch('/api/amber/mine', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      setMyAmbers(Array.isArray(data.items) ? data.items : [])
    } finally {
      setMyLoading(false)
    }
  }, [])

  function openProfileModal() {
    setMenuOpen(false)
    setProfileName(user?.displayName || '')
    setProfileMsg('')
    setProfileOpen(true)
    loadMyAmbers()
  }

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProfileBusy(true)
    setProfileMsg('正在上传头像…')
    try {
      const blob = (await cropAvatarToWebp(file)) || file
      const fd = new FormData()
      fd.append('avatar', blob, 'avatar.webp')
      const res = await fetch('/api/auth/avatar', {
        method: 'POST',
        credentials: 'same-origin',
        body: fd,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '头像上传失败')
      setUser(data.user)
      setProfileMsg('头像已更新')
      loadFeed()
    } catch (err) {
      setProfileMsg(err.message)
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleProfileNameSave(e) {
    e.preventDefault()
    if (!profileName.trim()) return
    setProfileBusy(true)
    setProfileMsg('')
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ displayName: profileName.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '修改失败')
      setUser(data.user)
      setProfileMsg('昵称已更新')
      loadFeed()
    } catch (err) {
      setProfileMsg(err.message)
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleDeleteMyAmber(id) {
    if (!window.confirm('确认永久删除该赛博琥珀？')) return
    const res = await fetch(`/api/amber/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
    if (res.ok) {
      setMyAmbers((prev) => prev.filter((item) => item.id !== id))
      loadFeed()
    }
  }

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
    const flip = (item) =>
      item.id === amberId
        ? {
            ...item,
            liked: !item.liked,
            likeCount: Math.max(0, item.likeCount + (item.liked ? -1 : 1)),
          }
        : item
    setItems((prev) => prev.map(flip))
    setDetailItem((cur) => (cur ? flip(cur) : cur))
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(amberId)}/like`, {
        method: 'POST',
        credentials: 'same-origin',
      })
      if (!res.ok) throw new Error('like failed')
      const data = await res.json()
      const sync = (item) =>
        item.id === amberId ? { ...item, liked: Boolean(data.liked), likeCount: data.likeCount } : item
      setItems((prev) => prev.map(sync))
      setDetailItem((cur) => (cur ? sync(cur) : cur))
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
    setMenuOpen(false)
    setProfileOpen(false)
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

  const topRightAccount = (
    <div ref={menuWrapRef} style={{ position: 'relative' }}>
      {user ? (
        <>
          <button
            type="button"
            className="avatar-trigger"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="avatar-circle">
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt={user.displayName} />
              ) : (
                (user.displayName || 'A').slice(0, 1).toUpperCase()
              )}
            </span>
            <span className="avatar-name">{user.displayName}</span>
          </button>
          {menuOpen && (
            <div className="account-dropdown" role="menu">
              <div className="account-dropdown-head">
                <strong>{user.displayName}</strong>
                <small>
                  #{user.publicUid} · {ROLE_TEXT[user.role] || '普通用户'}
                </small>
              </div>
              <a href="/alicebyte-console/?tab=mine" role="menuitem">
                <span>我的琥珀</span>
                <span>↗</span>
              </a>
              <a href="/alicebyte-console/?tab=profile" role="menuitem">
                <span>账号与头像</span>
                <span>↗</span>
              </a>
              {(user.role === 'admin' || user.role === 'superadmin') && (
                <a href="/alicebyte-console/?tab=pending" role="menuitem">
                  <span>审核控制台 Console</span>
                  <span>↗</span>
                </a>
              )}
              <button type="button" role="menuitem" className="danger" onClick={handleLogout}>
                <span>{copy.logout}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <button
          type="button"
          className="top-login-btn"
          onClick={() => {
            setAuthTab('login')
            setAuthOpen(true)
          }}
        >
          {copy.accountTrigger}
        </button>
      )}
    </div>
  )

  return (
    <section className="community-section" aria-labelledby="community-heading">
      {accountSlot && createPortal(topRightAccount, accountSlot)}

      <div className="community-head">
        <h2 id="community-heading">{copy.communityTitle}</h2>
      </div>

      <div className="community-bar">
        <div className="sort-tabs" role="tablist">
          <div className="filter-dropdown-wrap" ref={periodWrapRef}>
            <button
              type="button"
              role="tab"
              aria-selected={sort === 'hot'}
              aria-expanded={periodMenuOpen}
              aria-haspopup="menu"
              className={
                'period-trigger' + (sort === 'hot' ? ' active' : '') + (periodMenuOpen ? ' open' : '')
              }
              onClick={() => {
                if (sort !== 'hot') {
                  setSort('hot')
                  setPage(1)
                }
                setPeriodMenuOpen((v) => !v)
                setMoreCatOpen(false)
              }}
            >
              <span>{copy.periodLabels?.[period] || copy.sortRolling}</span>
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
            {periodMenuOpen && (
              <div className="filter-menu" role="menu">
                {PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sort === 'hot' && period === p}
                    className={sort === 'hot' && period === p ? 'active' : ''}
                    onClick={() => {
                      setSort('hot')
                      setPeriod(p)
                      setPage(1)
                      setPeriodMenuOpen(false)
                    }}
                  >
                    <span>{copy.periodLabels?.[p] || p}</span>
                    {sort === 'hot' && period === p && <span className="menu-check">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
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
                setPeriodMenuOpen(false)
                setPage(1)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="tag-bar-wrap">
          <div className="tag-chips">
            <button
              type="button"
              className={!tag ? 'active' : ''}
              onClick={() => {
                setTag('')
                setMoreCatOpen(false)
                setPage(1)
              }}
            >
              {copy.allTags}
            </button>
            {copy.tags.slice(0, 7).map((item) => (
              <button
                key={item.id}
                type="button"
                className={tag === item.id ? 'active' : ''}
                onClick={() => {
                  setTag(item.id)
                  setMoreCatOpen(false)
                  setPage(1)
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          {copy.tags.length > 7 &&
            (() => {
              const extraTags = copy.tags.slice(7)
              const activeExtra = extraTags.find((x) => x.id === tag)
              return (
                <div className="filter-dropdown-wrap" ref={moreCatWrapRef}>
                  <button
                    type="button"
                    aria-expanded={moreCatOpen}
                    aria-haspopup="menu"
                    className={
                      'more-cat-trigger' + (activeExtra ? ' active' : '') + (moreCatOpen ? ' open' : '')
                    }
                    onClick={() => {
                      setMoreCatOpen((v) => !v)
                      setPeriodMenuOpen(false)
                    }}
                  >
                    <span>{activeExtra ? activeExtra.label : copy.moreCategories || '更多'}</span>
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
                  {moreCatOpen && (
                    <div className="filter-menu filter-menu-grid" role="menu">
                      {extraTags.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={tag === item.id}
                          className={tag === item.id ? 'active' : ''}
                          onClick={() => {
                            setTag(item.id)
                            setPage(1)
                            setMoreCatOpen(false)
                          }}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
        </div>
      </div>

      {activeHashtag && (
        <div className="active-hashtag-bar">
          <span className="active-hashtag-pill">
            #{activeHashtag}
            <button
              type="button"
              aria-label="清除标签筛选"
              onClick={() => {
                setActiveHashtag('')
                setPage(1)
              }}
            >
              ×
            </button>
          </span>
        </div>
      )}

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
                onClick={() => openDetail(item)}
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
                      {item.authorAvatarUrl && (
                        <img
                          src={item.authorAvatarUrl}
                          alt=""
                          className="card-author-avatar"
                          loading="lazy"
                        />
                      )}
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
                          <button
                            key={t}
                            type="button"
                            className="meta-tag"
                            onClick={(e) => {
                              e.stopPropagation()
                              setActiveHashtag(t)
                              setPage(1)
                            }}
                          >
                            #{t}
                          </button>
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
                {hotHashtags.length > 0 && uploadTags.length < 3 && (
                  <div className="hot-tag-suggestions">
                    <span className="hot-tag-hint">热门 #</span>
                    {hotHashtags
                      .filter((h) => !uploadTags.includes(h.tag))
                      .slice(0, 8)
                      .map((h) => (
                        <button key={h.tag} type="button" onClick={() => addCustomTag(h.tag)}>
                          #{h.tag}
                        </button>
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

      {detailItem && (
        <div
          className="modal-backdrop detail-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetail()
          }}
        >
          <div className="modal-card glass detail-modal-card">
            <div className="dialog-head">
              <h2 id="detail-modal-title">{detailItem.title}</h2>
              <button type="button" className="dialog-close" onClick={closeDetail}>
                ×
              </button>
            </div>

            <div className="detail-media-stage">
              <img src={detailItem.gifUrl} alt={detailItem.title} />
            </div>

            {detailItem.caption && <p className="detail-caption">{detailItem.caption}</p>}

            <div className="detail-meta-row">
              <div className="detail-author">
                {detailItem.authorAvatarUrl ? (
                  <img src={detailItem.authorAvatarUrl} alt="" className="card-author-avatar" />
                ) : (
                  <span className="detail-avatar-fallback">
                    {(detailItem.authorName || 'A').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span>
                  {detailItem.authorName} <small>#{detailItem.authorUid}</small>
                </span>
              </div>
              <div className="detail-specs">
                <span>
                  {detailItem.width}×{detailItem.height}
                </span>
                <span>{formatBytes(detailItem.gifBytes)}</span>
                <a
                  href={`https://www.bilibili.com/video/${detailItem.bvid}?p=${detailItem.biliPage || 1}&t=${Math.floor(detailItem.startSec || 0)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {detailItem.bvid} · {formatSeconds(detailItem.startSec)} ↗
                </a>
              </div>
            </div>

            {Array.isArray(detailItem.tags) && detailItem.tags.length > 0 && (
              <div className="detail-tags">
                {detailItem.tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      closeDetail()
                      setActiveHashtag(t)
                      setPage(1)
                    }}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}

            <div className="detail-actions">
              <a
                href={`${detailItem.gifUrl}?dl=1&name=${encodeURIComponent(`${detailItem.bvid}-${detailItem.id}.gif`)}`}
                download={`${detailItem.bvid}-${detailItem.id}.gif`}
                className="button primary"
              >
                {copy.dockDownload} GIF
              </a>
              <button
                type="button"
                className={'button secondary' + (detailItem.liked ? ' liked-pill' : '')}
                onClick={() => toggleLike(detailItem.id)}
              >
                ♥ {detailItem.likeCount}
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  const shareUrl = `${window.location.origin}${window.location.pathname}?amber=${encodeURIComponent(detailItem.id)}`
                  navigator.clipboard?.writeText(shareUrl).catch(() => {})
                  setCopiedLink(true)
                  setTimeout(() => setCopiedLink(false), 1600)
                }}
              >
                {copiedLink ? '已复制链接' : '分享链接'}
              </button>
              <button
                type="button"
                className="detail-report-link"
                onClick={() => {
                  const target = detailItem
                  closeDetail()
                  setReportTarget(target)
                }}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="13"
                  height="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 2.5v11M3 3.5h8.5l-1.8 3 1.8 3H3" />
                </svg>
                <span>{copy.reportAction}</span>
              </button>
            </div>

            <div className="detail-comments">
              <div className="detail-comments-head">
                <h3>评论 {commentsTotal > 0 ? `(${commentsTotal})` : ''}</h3>
              </div>

              {user ? (
                <form className="comment-form" onSubmit={handleCommentSubmit}>
                  {replyTarget && (
                    <div className="reply-chip">
                      <span>回复 @{replyTarget.authorName}</span>
                      <button type="button" onClick={() => setReplyTarget(null)}>
                        ×
                      </button>
                    </div>
                  )}
                  <div className="comment-input-row">
                    <input
                      type="text"
                      maxLength={300}
                      required
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder={replyTarget ? `回复 @${replyTarget.authorName}…` : '写一条评论…'}
                    />
                    <button
                      type="submit"
                      className="button primary"
                      disabled={commentBusy || !commentText.trim()}
                    >
                      {commentBusy ? '…' : '发送'}
                    </button>
                  </div>
                  {commentMsg && <p className="form-msg">{commentMsg}</p>}
                </form>
              ) : (
                <button
                  type="button"
                  className="comment-login-hint"
                  onClick={() => {
                    setAuthTab('login')
                    setAuthOpen(true)
                  }}
                >
                  登录后参与评论 →
                </button>
              )}

              {commentsLoading && !comments.length ? (
                <p className="dialog-lead">加载评论中…</p>
              ) : !comments.length ? (
                <p className="comment-empty">还没有评论，来占沙发吧。</p>
              ) : (
                <ul className="comment-list">
                  {comments.map((c) => (
                    <li key={c.id} className="comment-item">
                      <div className="comment-avatar">
                        {c.authorAvatarUrl ? (
                          <img src={c.authorAvatarUrl} alt="" />
                        ) : (
                          (c.authorName || 'A').slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="comment-main">
                        <div className="comment-meta">
                          <strong>{c.authorName}</strong>
                          {c.isAmberAuthor && <span className="comment-badge">作者</span>}
                          <time>{formatCommentTime(c.createdAt)}</time>
                          <div className="comment-ops">
                            {user && (
                              <button type="button" onClick={() => setReplyTarget(c)}>
                                回复
                              </button>
                            )}
                            {c.canDelete && (
                              <button
                                type="button"
                                className="danger"
                                onClick={() => handleDeleteComment(c.id)}
                              >
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="comment-body">
                          {c.replyToName && <span className="comment-reply-ref">@{c.replyToName} </span>}
                          {c.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {commentsHasMore && (
                <button
                  type="button"
                  className="comment-more-btn"
                  disabled={commentsLoading}
                  onClick={() => loadComments(detailItem.id, commentsPage + 1, true)}
                >
                  {commentsLoading ? '加载中…' : '加载更多评论'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {profileOpen && user && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProfileOpen(false)
          }}
        >
          <div className="modal-card glass profile-modal-card">
            <div className="dialog-head">
              <h2>个人中心</h2>
              <button type="button" className="dialog-close" onClick={() => setProfileOpen(false)}>
                ×
              </button>
            </div>

            <div className="profile-header">
              <div className="profile-avatar-lg">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} />
                ) : (
                  (user.displayName || 'A').slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="profile-meta">
                <strong>
                  {user.displayName} <small>#{user.publicUid}</small>
                </strong>
                <span>{ROLE_TEXT[user.role] || '普通用户'}</span>
                <label className="avatar-upload-btn">
                  {profileBusy ? '处理中…' : '更换头像'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    disabled={profileBusy}
                    onChange={handleAvatarChange}
                  />
                </label>
              </div>
            </div>

            <form className="profile-name-row" onSubmit={handleProfileNameSave}>
              <input
                type="text"
                minLength={2}
                maxLength={24}
                required
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="修改昵称"
              />
              <button type="submit" className="button secondary" disabled={profileBusy}>
                保存昵称
              </button>
            </form>
            {profileMsg && <p className="form-msg">{profileMsg}</p>}

            <div className="mine-section">
              <h3>我的赛博琥珀（{myAmbers.length}）</h3>
              {myLoading ? (
                <p className="dialog-lead">加载中…</p>
              ) : !myAmbers.length ? (
                <p className="dialog-lead">你还没有投稿过赛博琥珀。</p>
              ) : (
                <div className="mine-list">
                  {myAmbers.map((item) => {
                    const statusLabel =
                      item.status === 'approved'
                        ? '已陈列'
                        : item.status === 'pending'
                          ? '审核中'
                          : item.status === 'rejected'
                            ? '已驳回'
                            : item.status
                    return (
                      <div key={item.id} className="mine-item">
                        <div className="mine-item-info">
                          <strong>{item.title}</strong>
                          <small>
                            {statusLabel} · ♥ {item.like_count} · {formatBytes(item.gif_bytes)}
                            {item.reject_reason ? ` · ${item.reject_reason}` : ''}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="mine-del-btn"
                          onClick={() => handleDeleteMyAmber(item.id)}
                        >
                          删除
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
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
