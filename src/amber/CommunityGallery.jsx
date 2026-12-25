'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { localizedPath } from '../site/routes'
import { amberUi } from './amberI18n'
import { isSafeClientLink } from './AnnouncementBar'
import { resolveBiliCategory } from './engine/biliCategoryMap'
import { getVideoMeta, resolveB23 } from './engine/bridgeClient'
import { extractBilibiliInput, formatBytes, formatSeconds } from './engine/timeFormat'
import { TURNSTILE_SITE_KEY } from './links'

const SWR_TTL_MS = 30_000
const swrCache = {
  session: { data: undefined, at: 0 },
  tags: { data: null, at: 0 },
  zones: new Map(),
  feeds: new Map(),
  seenImpressions: new Set(),
}

function HeartIcon({ filled }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 13.7s-5.5-3.4-5.5-7.3A3.1 3.1 0 0 1 8 4.4a3.1 3.1 0 0 1 5.5 2c0 3.9-5.5 7.3-5.5 7.3Z" />
    </svg>
  )
}

function formatCommentTime(unixSec, ui) {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec || 0))
  if (diff < 60) return ui.justNow
  if (diff < 3600) return ui.minsAgo(Math.floor(diff / 60))
  if (diff < 86400) return ui.hoursAgo(Math.floor(diff / 3600))
  if (diff < 86400 * 30) return ui.daysAgo(Math.floor(diff / 86400))
  const d = new Date(Number(unixSec) * 1000)
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}`
}

function useTurnstile(containerRef, active, action) {
  const [token, setToken] = useState('')
  const widgetIdRef = useRef(null)

  const reset = useCallback(() => {
    setToken('')
    if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current)
      } catch {}
    }
  }, [])

  useEffect(() => {
    if (!active || !TURNSTILE_SITE_KEY || !containerRef.current) {
      setToken('')
      return
    }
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

  return [token, setToken, reset]
}

export function CommunityGallery({
  locale = 'zh',
  copy,
  mode = 'full',
  bridgeConnected = false,
  uploadTriggerResult,
  defaultSubmissionContext = null,
  onClearUploadTrigger,
}) {
  const ui = amberUi[locale] || amberUi.zh
  const isPreview = mode === 'preview'
  const galleryHref = localizedPath('cyberAmberGallery', locale)
  const zonesHref = localizedPath('cyberAmberZones', locale)
  const studioHref = localizedPath('cyberAmber', locale)
  const PERIODS = ['7d', '30d', '365d', 'all']
  const [sort, setSort] = useState('hot')
  const [period, setPeriod] = useState('7d')
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false)
  const [moreCatOpen, setMoreCatOpen] = useState(false)
  const periodWrapRef = useRef(null)
  const moreCatWrapRef = useRef(null)
  const [tag, setTag] = useState('')
  const [zones, setZones] = useState(() => swrCache.zones.get('')?.items || [])
  const [activeZoneSlug, setActiveZoneSlug] = useState('')
  const [activeZone, setActiveZone] = useState(null)
  const [zoneActionBusy, setZoneActionBusy] = useState(false)
  const [activeHashtag, setActiveHashtag] = useState('')
  const [hotHashtags, setHotHashtags] = useState(() => swrCache.tags.data || [])
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const initialFeedKey = isPreview ? 'showcase' : 'sort=hot&page=1&limit=12&period=7d'
  const cachedInit = swrCache.feeds.get(initialFeedKey)
  const [items, setItems] = useState(() => cachedInit?.items || [])
  const [previewHotCount, setPreviewHotCount] = useState(() => cachedInit?.hotCount || 0)
  const [loading, setLoading] = useState(() => !cachedInit)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => Boolean(cachedInit))
  const [offline, setOffline] = useState(false)
  const [hoveredId, setHoveredId] = useState(null)
  const [loadedGifIds, setLoadedGifIds] = useState(() => new Set())
  const [detailItem, setDetailItem] = useState(null)
  const [detailTab, setDetailTab] = useState('comments')
  const [copiedLink, setCopiedLink] = useState(false)
  const [comments, setComments] = useState([])
  const [commentsTotal, setCommentsTotal] = useState(0)
  const [commentsSort, setCommentsSort] = useState('hot')
  const [commentsPage, setCommentsPage] = useState(1)
  const [commentsHasMore, setCommentsHasMore] = useState(false)
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [replyTarget, setReplyTarget] = useState(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentMsg, setCommentMsg] = useState('')
  const [tagVotes, setTagVotes] = useState([])
  const [canManageTags, setCanManageTags] = useState(false)
  const [replacingForTag, setReplacingForTag] = useState(null)
  const [tagVoteLoading, setTagVoteLoading] = useState(false)
  const [proposeTagText, setProposeTagText] = useState('')
  const [proposeTagBusy, setProposeTagBusy] = useState(false)
  const [proposeTagMsg, setProposeTagMsg] = useState('')
  const [user, setUser] = useState(() =>
    swrCache.session.data !== undefined ? swrCache.session.data : null
  )
  const [accountSlot, setAccountSlot] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifs, setNotifs] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const menuWrapRef = useRef(null)
  const notifWrapRef = useRef(null)
  const commentInputRef = useRef(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [authTab, setAuthTab] = useState('login')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reportTarget, setReportTarget] = useState(null)

  // Auth form state
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [mfaTicket, setMfaTicket] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [authMsg, setAuthMsg] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [codeCooldown, setCodeCooldown] = useState(0)

  // Upload form state
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadBvidInput, setUploadBvidInput] = useState('')
  const [uploadCategory, setUploadCategory] = useState('other')
  const [uploadZoneSlugs, setUploadZoneSlugs] = useState([])
  const [autoDetectedTname, setAutoDetectedTname] = useState('')
  const [uploadCaption, setUploadCaption] = useState('')
  const [uploadTagInput, setUploadTagInput] = useState('')
  const [uploadTags, setUploadTags] = useState([])
  const [uploadMsg, setUploadMsg] = useState('')
  const [uploadBusy, setUploadBusy] = useState(false)

  // Inline author / staff edit modal state
  const [editingItem, setEditingItem] = useState(null)
  const [editTitle, setEditTitle] = useState('')
  const [editCategory, setEditCategory] = useState('other')
  const [editZoneSlugs, setEditZoneSlugs] = useState([])
  const [editTagsInput, setEditTagsInput] = useState('')
  const [editCaption, setEditCaption] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editMsg, setEditMsg] = useState('')

  // Report form state
  const [reportReason, setReportReason] = useState('copyright')
  const [reportDetail, setReportDetail] = useState('')
  const [reportContact, setReportContact] = useState('')
  const [reportMsg, setReportMsg] = useState('')

  const authTsRef = useRef(null)
  const uploadTsRef = useRef(null)
  const initializedUploadRef = useRef(null)
  const userPickedCategoryRef = useRef(false)
  const biliLookupSeqRef = useRef(0)
  const [authTsToken, , resetAuthTs] = useTurnstile(authTsRef, authOpen && !mfaTicket, 'auth')
  const [uploadTsToken, , resetUploadTs] = useTurnstile(uploadTsRef, uploadOpen, 'upload')

  const lookupBiliPartitionMeta = useCallback(
    async (bvid) => {
      if (!/^BV[0-9A-Za-z]{10}$/.test(String(bvid || ''))) return null
      if (bridgeConnected) {
        try {
          const meta = await getVideoMeta(bvid, { timeoutMs: 4000 })
          const tid = Number(meta?.tid) || 0
          const tidV2 = Number(meta?.tidV2 ?? meta?.tid_v2) || 0
          const tname = String(meta?.tname || '')
          const tnameV2 = String(meta?.tnameV2 ?? meta?.tname_v2 ?? '')
          if (tid || tidV2 || tname || tnameV2) {
            return { bvid, tid, tname, tidV2, tnameV2 }
          }
        } catch {}
      }
      try {
        const res = await fetch(`/api/amber/bili-meta?bvid=${encodeURIComponent(bvid)}`)
        if (!res.ok) return null
        const bm = await res.json()
        return {
          bvid,
          tid: Number(bm?.tid) || 0,
          tname: String(bm?.tname || ''),
          tidV2: Number(bm?.tidV2 ?? bm?.tid_v2) || 0,
          tnameV2: String(bm?.tnameV2 ?? bm?.tname_v2 ?? ''),
          fallbackCategory: String(bm?.category || ''),
        }
      } catch {
        return null
      }
    },
    [bridgeConnected]
  )

  // Batched impression queue (deduped across Studio <-> Gallery transitions)
  const seenRef = useRef(swrCache.seenImpressions)
  const queueRef = useRef([])
  const cardNodesRef = useRef(new Map())

  const localizedZoneName = useCallback(
    (z) => {
      if (!z) return ''
      return locale === 'en' ? z.nameEn || z.nameZh : locale === 'ja' ? z.nameJa || z.nameZh : z.nameZh
    },
    [locale]
  )

  const localizedZoneTagline = useCallback(
    (z) => {
      if (!z) return ''
      return locale === 'en'
        ? z.taglineEn || z.taglineZh
        : locale === 'ja'
          ? z.taglineJa || z.taglineZh
          : z.taglineZh
    },
    [locale]
  )

  const enterZone = useCallback((zoneOrSlug) => {
    const slug = typeof zoneOrSlug === 'string' ? zoneOrSlug : zoneOrSlug?.slug || ''
    if (!slug) return
    setActiveZoneSlug(slug)
    if (typeof zoneOrSlug === 'object' && zoneOrSlug) setActiveZone(zoneOrSlug)
    setTag('')
    setActiveHashtag('')
    setPage(1)
    const u = new URL(window.location.href)
    u.searchParams.set('zone', slug)
    u.searchParams.delete('category')
    u.searchParams.delete('hashtag')
    window.history.pushState({ zone: slug }, '', u.pathname + u.search + u.hash)
  }, [])

  const exitZone = useCallback((nextBaseCategory = '') => {
    setActiveZoneSlug('')
    setActiveZone(null)
    setTag(nextBaseCategory)
    setActiveHashtag('')
    setPage(1)
    const u = new URL(window.location.href)
    u.searchParams.delete('zone')
    u.searchParams.delete('hashtag')
    if (nextBaseCategory) u.searchParams.set('category', nextBaseCategory)
    else u.searchParams.delete('category')
    window.history.pushState({ zone: '' }, '', u.pathname + (u.search || '') + u.hash)
  }, [])

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      if (data.user) {
        swrCache.session = { data: data.user, at: Date.now() }
        setUser(data.user)
        return
      }
      if (data.hasRefresh) {
        const ref = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
        if (ref.ok) {
          const refData = await ref.json().catch(() => ({}))
          swrCache.session = { data: refData.user || null, at: Date.now() }
          setUser(refData.user || null)
          return
        }
      }
      swrCache.session = { data: null, at: Date.now() }
      setUser(null)
    } catch {}
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      const cleaned = searchInput.trim()
      setSearchQuery((prev) => {
        if (prev !== cleaned) setPage(1)
        return cleaned
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const loadFeed = useCallback(async () => {
    if (isPreview) {
      const qs = 'showcase'
      const cached = swrCache.feeds.get(qs)
      if (cached && Date.now() - cached.at < SWR_TTL_MS) {
        setPreviewHotCount(cached.hotCount || 0)
        setItems(cached.items || [])
        setTotal(cached.total || 0)
        setTotalPages(1)
        setHasLoadedOnce(true)
        setLoading(false)
      } else {
        setLoading(true)
      }
      setOffline(false)
      try {
        const res = await fetch('/api/amber/showcase', { credentials: 'same-origin' })
        if (!res.ok) {
          if (!cached) {
            setOffline(true)
            setPreviewHotCount(0)
            setItems([])
          }
          return
        }
        const data = await res.json()
        const hotList = Array.isArray(data.hot) ? data.hot : []
        const latestList = Array.isArray(data.latest) ? data.latest : []
        const merged = [...hotList, ...latestList]
        swrCache.feeds.set(qs, {
          hotCount: hotList.length,
          items: merged,
          total: merged.length,
          totalPages: 1,
          at: Date.now(),
        })
        setPreviewHotCount(hotList.length)
        setItems(merged)
        setTotal(merged.length)
        setTotalPages(1)
      } catch {
        if (!cached) {
          setOffline(true)
          setPreviewHotCount(0)
          setItems([])
        }
      } finally {
        setLoading(false)
        setHasLoadedOnce(true)
      }
      return
    }

    const params = new URLSearchParams({ sort, page: String(page), limit: '12' })
    if (sort === 'hot') params.set('period', period)
    if (activeZoneSlug) params.set('zone', activeZoneSlug)
    else if (tag) params.set('category', tag)
    if (activeHashtag) params.set('hashtag', activeHashtag)
    if (searchQuery) params.set('q', searchQuery)
    const qs = params.toString()
    const cached = swrCache.feeds.get(qs)
    if (cached && Date.now() - cached.at < SWR_TTL_MS) {
      setItems(cached.items)
      setTotal(cached.total)
      setTotalPages(cached.totalPages)
      setHasLoadedOnce(true)
      setLoading(false)
    } else {
      setLoading(true)
    }
    setOffline(false)
    try {
      const res = await fetch(`/api/amber/feed?${qs}`, {
        credentials: 'same-origin',
      })
      if (!res.ok) {
        if (!cached) {
          setOffline(true)
          setItems([])
        }
        return
      }
      const data = await res.json()
      const nextItems = Array.isArray(data.items) ? data.items : []
      const nextTotal = Number(data.total) || 0
      const nextTotalPages = Math.max(1, Number(data.totalPages) || 1)
      swrCache.feeds.set(qs, {
        items: nextItems,
        total: nextTotal,
        totalPages: nextTotalPages,
        at: Date.now(),
      })
      setItems(nextItems)
      setTotal(nextTotal)
      setTotalPages(nextTotalPages)
    } catch {
      if (!cached) {
        setOffline(true)
        setItems([])
      }
    } finally {
      setLoading(false)
      setHasLoadedOnce(true)
    }
  }, [isPreview, sort, period, tag, activeZoneSlug, activeHashtag, searchQuery, page])

  const loadZones = useCallback(async () => {
    const key = !isPreview && tag ? tag : ''
    const cached = swrCache.zones.get(key)
    if (cached && Date.now() - cached.at < SWR_TTL_MS) {
      setZones(cached.items)
    }
    try {
      const qs = key ? `?category=${encodeURIComponent(key)}` : ''
      const res = await fetch(`/api/zones${qs}`, { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      const list = Array.isArray(data.items) ? data.items : []
      swrCache.zones.set(key, { items: list, at: Date.now() })
      setZones(list)
    } catch {}
  }, [isPreview, tag])

  useEffect(() => {
    loadZones()
  }, [loadZones])

  useEffect(() => {
    if (isPreview || !activeZoneSlug) {
      if (!activeZoneSlug) setActiveZone(null)
      return
    }
    let cancelled = false
    fetch(`/api/zones/${encodeURIComponent(activeZoneSlug)}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        if (data?.item) setActiveZone(data.item)
        else {
          setActiveZoneSlug('')
          setActiveZone(null)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isPreview, activeZoneSlug])

  const loadHotTags = useCallback(async () => {
    try {
      const res = await fetch('/api/amber/tags?limit=12', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      const list = Array.isArray(data.items) ? data.items : []
      swrCache.tags = { data: list, at: Date.now() }
      setHotHashtags(list)
    } catch {}
  }, [])

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications', { credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json()
      setNotifs(Array.isArray(data.items) ? data.items : [])
      setUnreadCount(Number(data.unreadCount) || 0)
    } catch {}
  }, [])

  useEffect(() => {
    if (user) {
      loadNotifications()
    } else {
      setNotifs([])
      setUnreadCount(0)
    }
  }, [user, loadNotifications])

  useEffect(() => {
    loadSession()
    if (!isPreview) loadHotTags()
    setAccountSlot(document.getElementById('immersive-account-slot'))
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search)
      if (!isPreview) {
        const initZone = (params.get('zone') || '').trim().toLowerCase()
        const initCat = params.get('category') || ''
        const initHashtag = params.get('hashtag') || ''
        const initQ = params.get('q') || ''
        const initPage = Math.max(1, parseInt(params.get('page') || '1', 10) || 1)
        if (/^[a-z0-9-]{2,32}$/.test(initZone)) {
          setActiveZoneSlug(initZone)
          setTag('')
        } else {
          setActiveZoneSlug('')
          setActiveZone(null)
          setTag(initCat)
        }
        setActiveHashtag(initHashtag)
        setSearchInput(initQ)
        setSearchQuery(initQ)
        setPage(initPage)
      }
    }
    syncFromUrl()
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
    window.addEventListener('popstate', syncFromUrl)
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [isPreview, loadSession, loadHotTags])

  useEffect(() => {
    if (uploadOpen && !hotHashtags.length) loadHotTags()
  }, [uploadOpen, hotHashtags.length, loadHotTags])

  const loadComments = useCallback(async (amberId, targetPage = 1, append = false, sortMode = 'hot') => {
    setCommentsLoading(true)
    try {
      const res = await fetch(
        `/api/amber/${encodeURIComponent(amberId)}/comments?page=${targetPage}&limit=20&sort=${sortMode}`,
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

  const loadTagVotes = useCallback(async (amberId) => {
    setTagVoteLoading(true)
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(amberId)}/tag-votes`, {
        credentials: 'same-origin',
      })
      if (!res.ok) return
      const data = await res.json()
      setTagVotes(Array.isArray(data.items) ? data.items : [])
      setCanManageTags(Boolean(data.canManage))
      setReplacingForTag(null)
      if (Array.isArray(data.activeTags)) {
        setDetailItem((cur) => (cur && cur.id === amberId ? { ...cur, tags: data.activeTags } : cur))
        setItems((prev) =>
          prev.map((item) => (item.id === amberId ? { ...item, tags: data.activeTags } : item))
        )
      }
    } finally {
      setTagVoteLoading(false)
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
    setProposeTagText('')
    setProposeTagMsg('')
    loadComments(detailItem.id, 1, false, commentsSort)
    loadTagVotes(detailItem.id)
  }, [detailItem?.id, commentsSort, loadComments, loadTagVotes])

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
      const created = data.comment
      if (created.rootId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === created.rootId ? { ...c, replies: [...(c.replies || []), created] } : c
          )
        )
      } else {
        setComments((prev) => {
          const pinned = prev.filter((c) => c.isPinned)
          const rest = prev.filter((c) => !c.isPinned)
          return [...pinned, created, ...rest]
        })
      }
      setCommentsTotal((n) => n + 1)
      setCommentText('')
      setReplyTarget(null)
    } catch (err) {
      setCommentMsg(err.message)
    } finally {
      setCommentBusy(false)
    }
  }

  async function handleToggleCommentLike(commentId, rootId = null) {
    if (!detailItem?.id) return
    if (!user) {
      setAuthTab('login')
      setAuthOpen(true)
      return
    }
    const res = await fetch(
      `/api/amber/${encodeURIComponent(detailItem.id)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: 'POST', credentials: 'same-origin' }
    )
    if (!res.ok) return
    const data = await res.json()
    setComments((prev) =>
      prev.map((c) => {
        if (!rootId && c.id === commentId) {
          return { ...c, liked: Boolean(data.liked), likeCount: data.likeCount }
        }
        if (rootId && c.id === rootId) {
          return {
            ...c,
            replies: (c.replies || []).map((r) =>
              r.id === commentId ? { ...r, liked: Boolean(data.liked), likeCount: data.likeCount } : r
            ),
          }
        }
        return c
      })
    )
  }

  async function handleToggleCommentPin(commentId) {
    if (!detailItem?.id) return
    const res = await fetch(
      `/api/amber/${encodeURIComponent(detailItem.id)}/comments/${encodeURIComponent(commentId)}/pin`,
      { method: 'POST', credentials: 'same-origin' }
    )
    if (res.ok) {
      loadComments(detailItem.id, 1, false, commentsSort)
    }
  }

  async function handleDeleteComment(commentId, rootId = null) {
    if (!detailItem?.id) return
    const res = await fetch(
      `/api/amber/${encodeURIComponent(detailItem.id)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE', credentials: 'same-origin' }
    )
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      const removed = Number(data.removedCount) || 1
      if (rootId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === rootId ? { ...c, replies: (c.replies || []).filter((r) => r.id !== commentId) } : c
          )
        )
      } else {
        setComments((prev) => prev.filter((c) => c.id !== commentId))
      }
      setCommentsTotal((n) => Math.max(0, n - removed))
    }
  }

  async function handleVoteTag(rawTag) {
    if (!detailItem?.id) return
    if (!user) {
      setAuthTab('login')
      setAuthOpen(true)
      return
    }
    const cleaned = String(rawTag || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, '')
      .slice(0, 16)
    if (!cleaned) return
    setProposeTagBusy(true)
    setProposeTagMsg('')
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(detailItem.id)}/tag-votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ tag: cleaned }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '投票失败')
      setProposeTagText('')
      await loadTagVotes(detailItem.id)
    } catch (err) {
      setProposeTagMsg(err.message)
    } finally {
      setProposeTagBusy(false)
    }
  }

  async function handleAdoptTag(tag, replaceTag = '') {
    if (!detailItem?.id) return
    setProposeTagBusy(true)
    setProposeTagMsg('')
    try {
      const res = await fetch(`/api/amber/${encodeURIComponent(detailItem.id)}/tag-votes/adopt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ tag, replaceTag: replaceTag || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409 && data.code === 'TAG_LIMIT_REPLACE_REQUIRED') {
        setReplacingForTag(tag)
        return
      }
      if (!res.ok) throw new Error(data.error || '操作失败')
      setReplacingForTag(null)
      await loadTagVotes(detailItem.id)
      loadHotTags()
    } catch (err) {
      setProposeTagMsg(err.message)
    } finally {
      setProposeTagBusy(false)
    }
  }

  async function handleNotifClick(n) {
    setNotifOpen(false)
    let readPromise = null
    if (!n.isRead) {
      readPromise = fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({ id: n.id, kind: n.kind || 'notification' }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setNotifs((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)))
          if (d && typeof d.unreadCount === 'number') setUnreadCount(d.unreadCount)
        })
        .catch(() => {})
    }
    if (n.amberId) {
      const existing = items.find((i) => i.id === n.amberId)
      if (existing) {
        openDetail(existing)
      } else {
        const res = await fetch(`/api/amber/${encodeURIComponent(n.amberId)}`, {
          credentials: 'same-origin',
        }).catch(() => null)
        if (res?.ok) {
          const data = await res.json().catch(() => ({}))
          if (data?.item) openDetail(data.item)
        }
      }
      return
    }
    if (isSafeClientLink(n.linkUrl)) {
      if (n.linkUrl.startsWith('https://')) {
        window.open(n.linkUrl, '_blank', 'noopener,noreferrer')
      } else {
        if (readPromise) {
          await Promise.race([readPromise, new Promise((r) => setTimeout(r, 350))])
        }
        window.location.assign(n.linkUrl)
      }
    }
  }

  async function handleMarkAllRead() {
    const res = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({}),
    }).catch(() => null)
    if (res?.ok) {
      setNotifs((prev) => prev.map((x) => ({ ...x, isRead: true })))
      setUnreadCount(0)
    }
  }

  function openDetail(item, initialTab = 'comments') {
    setCopiedLink(false)
    setDetailTab(initialTab)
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
        if (authOpen) {
          setAuthOpen(false)
          return
        }
        if (editingItem) {
          setEditingItem(null)
          return
        }
        if (reportTarget) {
          setReportTarget(null)
          return
        }
        closeDetail()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (authOpen || editingItem || reportTarget) return
        const target = e.target
        if (
          target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT')
        ) {
          return
        }
        const idx = items.findIndex((i) => i.id === detailItem.id)
        if (idx < 0 || items.length <= 1) return
        const nextIdx =
          e.key === 'ArrowRight' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
        openDetail(items[nextIdx])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailItem, items, authOpen, editingItem, reportTarget])

  useEffect(() => {
    if (!menuOpen && !notifOpen && !periodMenuOpen && !moreCatOpen) return
    const onDocClick = (e) => {
      if (!menuWrapRef.current?.contains(e.target)) setMenuOpen(false)
      if (!notifWrapRef.current?.contains(e.target)) setNotifOpen(false)
      if (!periodWrapRef.current?.contains(e.target)) setPeriodMenuOpen(false)
      if (!moreCatWrapRef.current?.contains(e.target)) setMoreCatOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setNotifOpen(false)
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
  }, [menuOpen, notifOpen, periodMenuOpen, moreCatOpen])

  useEffect(() => {
    loadFeed()
  }, [loadFeed])

  useEffect(() => {
    if (codeCooldown <= 0) return
    const timer = setInterval(() => {
      setCodeCooldown((s) => (s <= 1 ? 0 : s - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [codeCooldown])

  const hasSignedInUser = Boolean(user)
  useEffect(() => {
    if (!uploadTriggerResult) {
      initializedUploadRef.current = null
      return
    }
    if (!hasSignedInUser) {
      setAuthTab('login')
      setAuthOpen(true)
      return
    }
    // Only initialize form fields once per trigger object so updating user.todayUploadCount
    // after submit (or async zones arrival) never wipes out the confirmation message or user edits.
    if (initializedUploadRef.current === uploadTriggerResult) return
    initializedUploadRef.current = uploadTriggerResult
    userPickedCategoryRef.current = false
    const lookupSeq = ++biliLookupSeqRef.current

    const meta = uploadTriggerResult.sourceMeta || {}
    const resolved = resolveBiliCategory({
      tid: meta.tid,
      tname: meta.tname,
      tidV2: meta.tidV2 ?? meta.tid_v2,
      tnameV2: meta.tnameV2 ?? meta.tname_v2,
    })
    const validIds = new Set(copy.tags.map((x) => x.id))
    const fallbackCat =
      !resolved.detected && meta.fallbackCategory && validIds.has(meta.fallbackCategory)
        ? meta.fallbackCategory
        : ''
    const effectiveDetected = resolved.detected || Boolean(fallbackCat)
    const effectiveCategory = resolved.detected ? resolved.category : fallbackCat
    const ctxZoneSlug = defaultSubmissionContext?.zoneSlug || ''
    const ctxZone = ctxZoneSlug ? zones.find((z) => z.slug === ctxZoneSlug) : null
    const titleLower = String(meta.title || '').toLowerCase()
    const autoMatchedZones = ctxZoneSlug
      ? [ctxZoneSlug]
      : zones
          .filter((z) =>
            (z.effectiveMatchTags || [z.nameZh, z.slug]).some(
              (tok) => tok && tok.length >= 2 && titleLower.includes(String(tok).toLowerCase())
            )
          )
          .map((z) => z.slug)
    const firstMatchedZone = ctxZone || zones.find((z) => autoMatchedZones.includes(z.slug))
    const presetCategory =
      defaultSubmissionContext?.category ||
      (effectiveDetected ? effectiveCategory : firstMatchedZone?.baseCategory || 'other')
    const resolvedCatId = validIds.has(presetCategory) ? presetCategory : 'other'
    const resolvedCatLabel = copy.tags.find((x) => x.id === effectiveCategory)?.label || ''
    setUploadTitle(meta.title?.slice(0, 56) || '')
    setUploadBvidInput(meta.bvid || '')
    setUploadCategory(resolvedCatId)
    setAutoDetectedTname(
      !defaultSubmissionContext?.category && effectiveDetected ? resolved.label || resolvedCatLabel : ''
    )
    setUploadZoneSlugs(autoMatchedZones)
    setUploadCaption('')
    setUploadTagInput('')
    const initTag = defaultSubmissionContext?.tag || (ctxZone ? ctxZone.nameZh.replace(/\s+/g, '') : '')
    setUploadTags(initTag ? [initTag.slice(0, 16)] : [])
    setUploadMsg('')
    setUploadOpen(true)

    // Self-healing fallback: if Bilibili clip opened without tid/tname (e.g. older v1.0.4 bridge + transient miss), retry lookup cleanly
    if (meta.bvid && !effectiveDetected && !defaultSubmissionContext?.category) {
      lookupBiliPartitionMeta(meta.bvid)
        .then((bm) => {
          if (!bm || userPickedCategoryRef.current || biliLookupSeqRef.current !== lookupSeq) return
          const retry = resolveBiliCategory(bm)
          const retryCat = retry.detected
            ? retry.category
            : bm.fallbackCategory && validIds.has(bm.fallbackCategory)
              ? bm.fallbackCategory
              : ''
          if (retryCat && validIds.has(retryCat)) {
            const catLabel = copy.tags.find((x) => x.id === retryCat)?.label || ''
            setUploadCategory(retryCat)
            setAutoDetectedTname(retry.label || catLabel)
          }
        })
        .catch(() => {})
    }
  }, [
    uploadTriggerResult,
    hasSignedInUser,
    defaultSubmissionContext,
    copy.tags,
    zones,
    lookupBiliPartitionMeta,
  ])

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
      swrCache.feeds.clear()
    } catch {
      loadFeed()
    }
  }

  async function handleSendCode() {
    if (codeCooldown > 0) return
    const cleanEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthMsg(ui.invalidEmailMsg)
      return
    }
    // Optimistically start 60s countdown immediately on click (zero network delay)
    setCodeCooldown(60)
    setCodeSent(true)
    setAuthMsg('')
    try {
      const res = await fetch('/api/auth/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: cleanEmail,
          purpose: authTab === 'reset' ? 'reset' : 'register',
          turnstileToken: authTsToken,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '发送失败')
      setAuthMsg(ui.codeSentMsg)
    } catch (err) {
      setCodeCooldown(0)
      setAuthMsg(err.message)
    } finally {
      // Turnstile tokens are single-use: reset immediately so subsequent register/reset submit gets a fresh token
      resetAuthTs()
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
          ? { email, password, remember: true, turnstileToken: authTsToken }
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
      if (data.mfaRequired && data.mfaTicket) {
        setMfaTicket(data.mfaTicket)
        setMfaCode('')
        setAuthMsg('')
        return
      }
      if (authTab === 'reset') {
        setAuthTab('login')
        setAuthMsg(ui.resetDoneMsg)
      } else {
        swrCache.session = { data: data.user, at: Date.now() }
        setUser(data.user)
        setAuthOpen(false)
        setPassword('')
        setEmailCode('')
        setMfaTicket('')
        setMfaCode('')
      }
    } catch (err) {
      setAuthMsg(err.message)
    } finally {
      resetAuthTs()
      setAuthBusy(false)
    }
  }

  async function handleMfaSubmit(e) {
    e.preventDefault()
    if (!mfaTicket || !mfaCode.trim()) return
    setAuthBusy(true)
    setAuthMsg('')
    try {
      const res = await fetch('/api/auth/mfa-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ticket: mfaTicket, code: mfaCode.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '验证失败')
      swrCache.session = { data: data.user, at: Date.now() }
      setUser(data.user)
      setAuthOpen(false)
      setPassword('')
      setMfaTicket('')
      setMfaCode('')
    } catch (err) {
      setAuthMsg(err.message)
    } finally {
      resetAuthTs()
      setAuthBusy(false)
    }
  }

  async function handleZoneAmberQuickAction(amberId, mode, isPinned = false) {
    if (!activeZone?.id || zoneActionBusy) return
    setZoneActionBusy(true)
    try {
      const res = await fetch(
        `/alicebyte-console/api/zones/${encodeURIComponent(activeZone.id)}/ambers`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ amberId, mode, isPinned }),
        }
      )
      if (res.status === 403) {
        window.open(`/alicebyte-console/?tab=zones&lang=${locale}`, '_blank', 'noopener')
        return
      }
      if (!res.ok) return
      swrCache.feeds.clear()
      swrCache.zones.clear()
      if (mode === 'exclude') {
        closeDetail()
      } else {
        setDetailItem((cur) => (cur && cur.id === amberId ? { ...cur, isPinnedInZone: isPinned } : cur))
      }
      loadFeed()
      loadZones()
    } finally {
      setZoneActionBusy(false)
    }
  }

  async function handleLogout() {
    setMenuOpen(false)
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    swrCache.session = { data: null, at: Date.now() }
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
      const linkedBvid =
        uploadTriggerResult.sourceMeta?.bvid || extractBilibiliInput(uploadBvidInput)?.bvid || ''
      if (!/^BV[0-9A-Za-z]{10}$/.test(linkedBvid)) {
        throw new Error(ui.linkedBvidRequired)
      }
      const linkedPage =
        uploadTriggerResult.sourceMeta?.page || extractBilibiliInput(uploadBvidInput)?.page || 1
      const pendingTag = uploadTagInput.replace(/^#+/, '').trim().slice(0, 16)
      const finalTags =
        pendingTag && !uploadTags.includes(pendingTag) && uploadTags.length < 3
          ? [...uploadTags, pendingTag]
          : uploadTags
      const form = new FormData()
      form.append('title', uploadTitle.trim())
      form.append('category', uploadCategory)
      if (uploadZoneSlugs.length > 0) {
        form.append('zoneSlugs', JSON.stringify(uploadZoneSlugs))
      }
      if (uploadCaption.trim()) form.append('caption', uploadCaption.trim())
      form.append('tags', JSON.stringify(finalTags))
      form.append('bvid', linkedBvid)
      form.append('biliPage', String(linkedPage))
      form.append('startSec', String(uploadTriggerResult.sourceMeta?.startSec || 0))
      form.append('endSec', String(uploadTriggerResult.sourceMeta?.endSec || 5))
      form.append('preset', uploadTriggerResult.preset || 'amber')
      if (uploadTsToken) form.append('turnstileToken', uploadTsToken)
      form.append('gif', uploadTriggerResult.gifBlob, `${linkedBvid}.gif`)
      if (uploadTriggerResult.posterBlob) {
        const posterExt =
          uploadTriggerResult.posterBlob.type === 'image/jpeg'
            ? 'jpg'
            : uploadTriggerResult.posterBlob.type === 'image/png'
              ? 'png'
              : 'webp'
        form.append('poster', uploadTriggerResult.posterBlob, `poster.${posterExt}`)
      }
      const res = await fetch('/api/amber/upload', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '上传失败')
      setUser((prev) =>
        prev
          ? {
              ...prev,
              todayUploadCount: (Number(prev.todayUploadCount) || 0) + 1,
            }
          : prev
      )
      setUploadMsg(data.status === 'approved' ? ui.uploadApprovedMsg : ui.uploadPendingMsg)
      swrCache.feeds.clear()
      setTimeout(() => {
        setUploadOpen(false)
        onClearUploadTrigger?.()
        loadFeed()
      }, 1200)
    } catch (err) {
      setUploadMsg(err.message)
    } finally {
      resetUploadTs()
      setUploadBusy(false)
    }
  }

  function openEditModal(target) {
    if (!target) return
    setEditingItem(target)
    setEditTitle(target.title || '')
    setEditCategory(target.category || 'other')
    setEditZoneSlugs(Array.isArray(target.zoneSlugs) ? [...target.zoneSlugs] : [])
    setEditTagsInput(Array.isArray(target.tags) ? target.tags.join(' ') : '')
    setEditCaption(target.caption || '')
    setEditMsg('')
  }

  async function handleInlineEditSubmit(e) {
    e.preventDefault()
    if (!editingItem?.id) return
    setEditBusy(true)
    setEditMsg('')
    try {
      const nextTags = editTagsInput
        .split(/[\s,，#]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10)
      const res = await fetch(`/api/amber/${encodeURIComponent(editingItem.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: editTitle.trim(),
          category: editCategory,
          caption: editCaption.trim(),
          tags: nextTags,
          zoneSlugs: editZoneSlugs,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '保存失败')
      const updated = data.item
      const patchFn = (x) =>
        x.id === editingItem.id
          ? {
              ...x,
              title: updated.title,
              category: updated.category,
              caption: updated.caption,
              tags: updated.tags,
              zoneSlugs: updated.zoneSlugs || [],
            }
          : x
      setItems((prev) => prev.map(patchFn))
      setDetailItem((cur) => (cur ? patchFn(cur) : cur))
      swrCache.feeds.clear()
      swrCache.zones.clear()
      setEditingItem(null)
      loadFeed()
      loadZones()
      loadHotTags()
    } catch (err) {
      setEditMsg(err.message)
    } finally {
      setEditBusy(false)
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
      setReportMsg(ui.reportDone)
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
    <div className="top-account-cluster">
      {user && (
        <div className="notif-wrap" ref={notifWrapRef}>
          <button
            type="button"
            className="notif-trigger"
            aria-label={ui.notifTitle}
            aria-expanded={notifOpen}
            aria-haspopup="menu"
            onClick={() => {
              const next = !notifOpen
              setNotifOpen(next)
              setMenuOpen(false)
              if (next) loadNotifications()
            }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {unreadCount > 0 && <span className="notif-dot" aria-label={`${unreadCount}`} />}
          </button>
          {notifOpen && (
            <div className="notif-dropdown" role="menu">
              <div className="notif-head">
                <strong>{ui.notifTitle}</strong>
                {unreadCount > 0 && (
                  <button type="button" onClick={handleMarkAllRead}>
                    {ui.notifMarkAll}
                  </button>
                )}
              </div>
              {!notifs.length ? (
                <p className="notif-empty">{ui.notifEmpty}</p>
              ) : (
                <div className="notif-list">
                  {notifs.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      role="menuitem"
                      className={'notif-item' + (!n.isRead ? ' unread' : '')}
                      onClick={() => handleNotifClick(n)}
                    >
                      <div className="notif-item-top">
                        <span>
                          {n.type === 'announcement' ? (
                            <span className={`notif-kind-pill level-${n.level || 'info'}`}>
                              {ui.notifTypes?.announcement || '全站公告'}
                            </span>
                          ) : n.type === 'admin_message' ? (
                            <span className="notif-kind-pill level-notice">
                              {ui.notifTypes?.admin_message || '官方消息'}
                            </span>
                          ) : (
                            <>
                              {n.actorName && <strong>{n.actorName} </strong>}
                              {ui.notifTypes?.[n.type] || n.type}
                            </>
                          )}
                        </span>
                        <time>{formatCommentTime(n.createdAt, ui)}</time>
                      </div>
                      {n.title && <strong className="notif-item-title">{n.title}</strong>}
                      {(n.preview || n.amberTitle) && (
                        <span
                          className={
                            n.type === 'admin_message' || n.type === 'announcement'
                              ? 'notif-item-body'
                              : 'notif-item-preview'
                          }
                        >
                          {n.preview || n.amberTitle}
                        </span>
                      )}
                      {isSafeClientLink(n.linkUrl) && (
                        <span className="notif-item-link">{ui.announcementLink || '查看详情'} →</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <div ref={menuWrapRef} style={{ position: 'relative' }}>
        {user ? (
          <>
            <button
              type="button"
              className="avatar-trigger"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setMenuOpen((v) => !v)
                setNotifOpen(false)
              }}
            >
              <span className="avatar-circle">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} crossOrigin="anonymous" />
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
                    #{user.publicUid} · {ui.roles[user.role] || ui.roles.user}
                  </small>
                </div>
                <a href={`/alicebyte-console/?tab=mine&lang=${locale}`} role="menuitem">
                  <span>{ui.myAmbers}</span>
                </a>
                <a href={`/alicebyte-console/?tab=profile&lang=${locale}`} role="menuitem">
                  <span>{ui.accountProfile}</span>
                </a>
                {(user.role === 'admin' || user.role === 'superadmin') && (
                  <a href={`/alicebyte-console/?tab=pending&lang=${locale}`} role="menuitem">
                    <span>{ui.consoleLink}</span>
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
    </div>
  )

  return (
    <section
      className={'community-section' + (isPreview ? ' community-preview' : ' community-full')}
      aria-labelledby="community-heading"
    >
      {accountSlot && createPortal(topRightAccount, accountSlot)}

      {!isPreview && activeZoneSlug && activeZone ? (
        <div
          className="zone-open-head zone-masthead"
          style={activeZone.accentHex ? { '--zone-accent': activeZone.accentHex } : undefined}
        >
          <div className="zone-masthead-bar">
            <div className="zone-crumb-row">
              <button type="button" className="zone-crumb-link" onClick={() => exitZone('')}>
                {ui.zoneAllCrumb}
              </button>
              <span className="zone-crumb-sep" aria-hidden="true">
                /
              </span>
              <Link href={zonesHref} className="zone-crumb-link" prefetch={false}>
                {ui.zonesAllLink}
              </Link>
              {activeZone.baseCategory &&
                (() => {
                  const catInfo = copy.tags.find((c) => c.id === activeZone.baseCategory)
                  return catInfo ? (
                    <>
                      <span className="zone-crumb-sep" aria-hidden="true">
                        /
                      </span>
                      <button
                        type="button"
                        className="zone-linked-cat"
                        onClick={() => exitZone(activeZone.baseCategory)}
                      >
                        {catInfo.label}
                      </button>
                    </>
                  ) : null
                })()}
            </div>
            <div className="zone-masthead-kicker">
              <span className="zone-accent-dot" aria-hidden="true" />
              {activeZone.heatRank ? (
                <span className="zone-rank-tag">{ui.zoneRankLabel(activeZone.heatRank)}</span>
              ) : null}
              {activeZone.isPinned && <span className="zone-pin-word">{ui.zonePinnedBadge}</span>}
              <span>
                {ui.zoneHeatLabel(activeZone.heatDisplay ?? Math.round(activeZone.heatScore || 0))}
              </span>
              <span className="zone-crumb-sep" aria-hidden="true">
                ·
              </span>
              <span>{ui.zoneCount(activeZone.amberCount || total || 0)}</span>
            </div>
          </div>
          <div className="community-head zone-masthead-row">
            <div className="zone-title-stack">
              <h1 id="community-heading" className="zone-masthead-title">
                {localizedZoneName(activeZone)}
              </h1>
              {(activeZone.noticeZh || localizedZoneTagline(activeZone)) && (
                <p className="zone-inline-note">
                  {activeZone.noticeZh || localizedZoneTagline(activeZone)}
                </p>
              )}
            </div>
            <div className="zone-head-tools">
              <div className="gallery-search-box">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={ui.searchPlaceholder}
                  aria-label={ui.searchPlaceholder}
                />
                {searchInput && (
                  <button
                    type="button"
                    className="gallery-search-clear"
                    aria-label={ui.clearSearch}
                    onClick={() => {
                      setSearchInput('')
                      setSearchQuery('')
                      setPage(1)
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              <Link
                href={`${studioHref}?zone=${encodeURIComponent(activeZone.slug)}${
                  activeZone.baseCategory
                    ? `&category=${encodeURIComponent(activeZone.baseCategory)}`
                    : ''
                }&tag=${encodeURIComponent(
                  activeZone.matchTags?.[0] || activeZone.nameZh.replace(/\s+/g, '')
                )}`}
                className="zone-submit-pill"
                prefetch={false}
              >
                {ui.zoneSubmitCta}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="community-head">
          {isPreview ? (
            <>
              <h2 id="community-heading">{copy.communityTitle}</h2>
              <Link href={galleryHref} className="gallery-more-link" prefetch={false}>
                {copy.galleryViewAll}
              </Link>
            </>
          ) : (
            <>
              <h1 id="community-heading">{copy.communityTitle}</h1>
              <div className="gallery-search-box">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={ui.searchPlaceholder}
                  aria-label={ui.searchPlaceholder}
                />
                {searchInput && (
                  <button
                    type="button"
                    className="gallery-search-clear"
                    aria-label={ui.clearSearch}
                    onClick={() => {
                      setSearchInput('')
                      setSearchQuery('')
                      setPage(1)
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {!isPreview && (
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
          {activeZoneSlug && activeZone ? (
            <div className="tag-bar-wrap">
              <div className="tag-chips">
                <button
                  type="button"
                  className={!activeHashtag ? 'active' : ''}
                  onClick={() => {
                    setActiveHashtag('')
                    setPage(1)
                  }}
                >
                  {copy.allTags}
                </button>
                {(activeZone.subTags || []).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={activeHashtag === st ? 'active' : ''}
                    onClick={() => {
                      setActiveHashtag(st)
                      setPage(1)
                    }}
                  >
                    #{st}
                  </button>
                ))}
              </div>
            </div>
          ) : (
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
                          'more-cat-trigger' +
                          (activeExtra ? ' active' : '') +
                          (moreCatOpen ? ' open' : '')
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
          )}
        </div>
      )}

      {!isPreview && !activeZoneSlug && (hotHashtags.length > 0 || activeHashtag) && (
        <div className="trending-tags-bar">
          {activeHashtag && (
            <span className="active-hashtag-pill">
              #{activeHashtag}
              <button
                type="button"
                aria-label={ui.clearTag}
                onClick={() => {
                  setActiveHashtag('')
                  setPage(1)
                }}
              >
                ×
              </button>
            </span>
          )}
          {hotHashtags
            .filter((h) => h.tag !== activeHashtag)
            .slice(0, 10)
            .map((h) => (
              <button
                key={h.tag}
                type="button"
                className="trending-tag-chip"
                onClick={() => {
                  setActiveHashtag(h.tag)
                  setPage(1)
                }}
              >
                #{h.tag}
              </button>
            ))}
        </div>
      )}

      <div className={'community-stage' + (loading && hasLoadedOnce ? ' refreshing' : '')}>
        {loading && !hasLoadedOnce ? (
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
        ) : isPreview ? (
          <div className="preview-rows">
            {items.slice(0, previewHotCount).length > 0 && (
              <div className="preview-row-block">
                <div className="preview-row-head">
                  <span>{copy.previewHotLabel || copy.sortRolling}</span>
                </div>
                <div className="community-grid">
                  {items.slice(0, previewHotCount).map((item) => {
                    const activeGif = hoveredId === item.id
                    const jumpUrl = `https://www.bilibili.com/video/${item.bvid}?p=${item.biliPage || 1}&t=${Math.floor(item.startSec || 0)}`
                    const badges = []
                    if (item.isPinnedInZone)
                      badges.push({ key: 'pinned', cls: 'badge-pinned', label: ui.zonePinnedBadge })
                    if (item.isFeatured)
                      badges.push({
                        key: 'featured',
                        cls: 'badge-featured',
                        label: copy.featuredBadge || copy.sortAllTime,
                      })
                    if (item.isFresh)
                      badges.push({ key: 'fresh', cls: 'badge-fresh', label: copy.freshBadge })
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
                            crossOrigin="anonymous"
                            onLoad={() => {
                              if (activeGif && !loadedGifIds.has(item.id)) {
                                setLoadedGifIds((prev) => new Set(prev).add(item.id))
                              }
                            }}
                          />
                          {badges.length > 0 && (
                            <div className="card-badge-stack">
                              {badges.slice(0, 3).map((b) => (
                                <span key={b.key} className={`card-badge ${b.cls}`}>
                                  {b.label}
                                </span>
                              ))}
                            </div>
                          )}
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
                            <h3 title={item.title}>
                              <a
                                href={`/g/${encodeURIComponent(item.id)}`}
                                className="amber-card-link"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                                    e.preventDefault()
                                    openDetail(item)
                                  }
                                }}
                              >
                                {item.title}
                              </a>
                            </h3>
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
                                  crossOrigin="anonymous"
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
                                {formatSeconds(item.startSec)}
                              </a>
                              {Array.isArray(item.tags) &&
                                item.tags.slice(0, 2).map((t) => (
                                  <button
                                    key={t}
                                    type="button"
                                    className="meta-tag"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      window.location.assign(
                                        `${galleryHref}?hashtag=${encodeURIComponent(t)}`
                                      )
                                    }}
                                  >
                                    #{t}
                                  </button>
                                ))}
                            </div>
                            <div className="amber-card-actions">
                              <a
                                href={
                                  item.downloadUrl ||
                                  `${item.gifUrl}?dl=1&name=${encodeURIComponent(`${item.bvid}-${item.id}.gif`)}`
                                }
                                download={`${item.bvid}-${item.id}.gif`}
                                className="card-mini-btn card-dl-btn"
                                title={`${copy.dockDownload} · ${formatBytes(item.gifBytes)}`}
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
              </div>
            )}
            {items.slice(previewHotCount).length > 0 && (
              <div className="preview-row-block">
                <div className="preview-row-head">
                  <span>{copy.previewLatestLabel || copy.sortLatest}</span>
                </div>
                <div className="community-grid">
                  {items.slice(previewHotCount).map((item) => {
                    const activeGif = hoveredId === item.id
                    const jumpUrl = `https://www.bilibili.com/video/${item.bvid}?p=${item.biliPage || 1}&t=${Math.floor(item.startSec || 0)}`
                    const badges = []
                    if (item.isPinnedInZone)
                      badges.push({ key: 'pinned', cls: 'badge-pinned', label: ui.zonePinnedBadge })
                    if (item.isFeatured)
                      badges.push({
                        key: 'featured',
                        cls: 'badge-featured',
                        label: copy.featuredBadge || copy.sortAllTime,
                      })
                    if (item.isFresh)
                      badges.push({ key: 'fresh', cls: 'badge-fresh', label: copy.freshBadge })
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
                            crossOrigin="anonymous"
                            onLoad={() => {
                              if (activeGif && !loadedGifIds.has(item.id)) {
                                setLoadedGifIds((prev) => new Set(prev).add(item.id))
                              }
                            }}
                          />
                          {badges.length > 0 && (
                            <div className="card-badge-stack">
                              {badges.slice(0, 3).map((b) => (
                                <span key={b.key} className={`card-badge ${b.cls}`}>
                                  {b.label}
                                </span>
                              ))}
                            </div>
                          )}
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
                            <h3 title={item.title}>
                              <a
                                href={`/g/${encodeURIComponent(item.id)}`}
                                className="amber-card-link"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                                    e.preventDefault()
                                    openDetail(item)
                                  }
                                }}
                              >
                                {item.title}
                              </a>
                            </h3>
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
                                  crossOrigin="anonymous"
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
                                {formatSeconds(item.startSec)}
                              </a>
                              {Array.isArray(item.tags) &&
                                item.tags.slice(0, 2).map((t) => (
                                  <button
                                    key={t}
                                    type="button"
                                    className="meta-tag"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      window.location.assign(
                                        `${galleryHref}?hashtag=${encodeURIComponent(t)}`
                                      )
                                    }}
                                  >
                                    #{t}
                                  </button>
                                ))}
                            </div>
                            <div className="amber-card-actions">
                              <a
                                href={
                                  item.downloadUrl ||
                                  `${item.gifUrl}?dl=1&name=${encodeURIComponent(`${item.bvid}-${item.id}.gif`)}`
                                }
                                download={`${item.bvid}-${item.id}.gif`}
                                className="card-mini-btn card-dl-btn"
                                title={`${copy.dockDownload} · ${formatBytes(item.gifBytes)}`}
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
              </div>
            )}
          </div>
        ) : (
          <div className="community-grid">
            {items.map((item) => {
              const activeGif = hoveredId === item.id
              const jumpUrl = `https://www.bilibili.com/video/${item.bvid}?p=${item.biliPage || 1}&t=${Math.floor(item.startSec || 0)}`
              const badges = []
              if (item.isPinnedInZone)
                badges.push({ key: 'pinned', cls: 'badge-pinned', label: ui.zonePinnedBadge })
              if (item.isFeatured)
                badges.push({
                  key: 'featured',
                  cls: 'badge-featured',
                  label: copy.featuredBadge || copy.sortAllTime,
                })
              if (item.isFresh) badges.push({ key: 'fresh', cls: 'badge-fresh', label: copy.freshBadge })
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
                      crossOrigin="anonymous"
                      onLoad={() => {
                        if (activeGif && !loadedGifIds.has(item.id)) {
                          setLoadedGifIds((prev) => new Set(prev).add(item.id))
                        }
                      }}
                    />
                    {badges.length > 0 && (
                      <div className="card-badge-stack">
                        {badges.slice(0, 3).map((b) => (
                          <span key={b.key} className={`card-badge ${b.cls}`}>
                            {b.label}
                          </span>
                        ))}
                      </div>
                    )}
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
                      <h3 title={item.title}>
                        <a
                          href={`/g/${encodeURIComponent(item.id)}`}
                          className="amber-card-link"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                              e.preventDefault()
                              openDetail(item)
                            }
                          }}
                        >
                          {item.title}
                        </a>
                      </h3>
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
                            crossOrigin="anonymous"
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
                          {formatSeconds(item.startSec)}
                        </a>
                        {Array.isArray(item.tags) &&
                          item.tags.slice(0, 2).map((t) => (
                            <button
                              key={t}
                              type="button"
                              className="meta-tag"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (isPreview) {
                                  window.location.assign(
                                    `${galleryHref}?hashtag=${encodeURIComponent(t)}`
                                  )
                                } else {
                                  setActiveHashtag(t)
                                  setPage(1)
                                }
                              }}
                            >
                              #{t}
                            </button>
                          ))}
                      </div>
                      <div className="amber-card-actions">
                        <a
                          href={
                            item.downloadUrl ||
                            `${item.gifUrl}?dl=1&name=${encodeURIComponent(`${item.bvid}-${item.id}.gif`)}`
                          }
                          download={`${item.bvid}-${item.id}.gif`}
                          className="card-mini-btn card-dl-btn"
                          title={`${copy.dockDownload} · ${formatBytes(item.gifBytes)}`}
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
      </div>

      {!isPreview &&
        totalPages > 1 &&
        (() => {
          const goPage = (target) => {
            const next = Math.max(1, Math.min(totalPages, target))
            if (next === page) return
            setPage(next)
            try {
              const u = new URL(window.location.href)
              if (next <= 1) u.searchParams.delete('page')
              else u.searchParams.set('page', String(next))
              window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
            } catch {}
            document
              .getElementById('community-heading')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
          const pageNums = []
          if (totalPages <= 7) {
            for (let i = 1; i <= totalPages; i++) pageNums.push(i)
          } else {
            pageNums.push(1)
            if (page > 3) pageNums.push('…')
            for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) {
              pageNums.push(i)
            }
            if (page < totalPages - 2) pageNums.push('…')
            pageNums.push(totalPages)
          }
          return (
            <nav className="gallery-pager" aria-label="Pagination">
              <button
                type="button"
                className="pager-nav-btn"
                disabled={page <= 1}
                onClick={() => goPage(page - 1)}
              >
                {ui.pagerPrev}
              </button>
              <div className="pager-numbers">
                {pageNums.map((num, idx) =>
                  num === '…' ? (
                    <span key={`e-${idx}`} className="pager-ellipsis" aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <button
                      key={num}
                      type="button"
                      className={'pager-num-btn' + (num === page ? ' active' : '')}
                      aria-current={num === page ? 'page' : undefined}
                      onClick={() => goPage(num)}
                    >
                      {num}
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                className="pager-nav-btn"
                disabled={page >= totalPages}
                onClick={() => goPage(page + 1)}
              >
                {ui.pagerNext}
              </button>
            </nav>
          )
        })()}

      {!isPreview &&
        !activeZoneSlug &&
        zones.length > 0 &&
        (() => {
          const featuredList = zones.filter((z) => z.isFeatured !== false)
          const directoryZones = (featuredList.length ? featuredList : zones).slice(0, 6)
          const heatZones = [...zones]
            .sort((a, b) => (a.heatRank || 999) - (b.heatRank || 999))
            .slice(0, 8)
          const maxHeat = heatZones.reduce((m, z) => Math.max(m, Number(z.heatScore) || 0), 1)
          const catLabelOf = (id) => copy.tags.find((c) => c.id === id)?.label || ''
          return (
            <section className="zones-below-section" aria-label={ui.zonesRailLabel}>
              <div className="zones-editorial-split">
                <div className="zones-directory-col">
                  <div className="zones-col-head">
                    <h2>{ui.zonesRailLabel}</h2>
                    <Link href={zonesHref} className="zones-all-link" prefetch={false}>
                      {ui.zonesAllLink}
                    </Link>
                  </div>
                  <div className="zones-editorial-list">
                    {directoryZones.map((z, idx) => {
                      const name = localizedZoneName(z)
                      const tagline = localizedZoneTagline(z)
                      const cat = z.baseCategory ? catLabelOf(z.baseCategory) : ''
                      const rankNum = z.heatRank || idx + 1
                      return (
                        <a
                          key={z.id}
                          href={`/z/${encodeURIComponent(z.slug)}`}
                          className="zone-editorial-row"
                          style={z.accentHex ? { '--z-accent': z.accentHex } : undefined}
                          onClick={(e) => {
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                              e.preventDefault()
                              enterZone(z)
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }
                          }}
                        >
                          <span className={'zone-editorial-idx' + (rankNum <= 3 ? ' top' : '')}>
                            {String(rankNum).padStart(2, '0')}
                          </span>
                          <div className="zone-editorial-body">
                            <div className="zone-editorial-title-line">
                              <strong className="zone-editorial-title">{name}</strong>
                              {z.isPinned && <span className="zone-pin-word">{ui.zonePinnedBadge}</span>}
                              {cat && <span className="zone-editorial-cat">{cat}</span>}
                            </div>
                            {tagline && <p className="zone-editorial-tagline">{tagline}</p>}
                            {Array.isArray(z.subTags) && z.subTags.length > 0 && (
                              <div className="zone-editorial-tags">
                                {z.subTags.slice(0, 4).map((st) => (
                                  <span key={st}>#{st}</span>
                                ))}
                              </div>
                            )}
                          </div>
                          <span className="zone-editorial-count">{ui.zoneCount(z.amberCount || 0)}</span>
                        </a>
                      )
                    })}
                  </div>
                </div>

                <aside className="zones-heat-col" aria-label={ui.zoneHeatBoardTitle}>
                  <div className="zones-col-head">
                    <h2>{ui.zoneHeatBoardTitle}</h2>
                    <span className="zones-heat-window">{ui.zoneHeatWindow}</span>
                  </div>
                  <ol className="zones-heat-list">
                    {heatZones.map((z, idx) => {
                      const rank = z.heatRank || idx + 1
                      const heatVal = Number(z.heatScore) || 0
                      const pct = Math.max(8, Math.min(100, Math.round((heatVal / maxHeat) * 100)))
                      return (
                        <li key={z.id}>
                          <a
                            href={`/z/${encodeURIComponent(z.slug)}`}
                            className="zone-heat-row"
                            style={z.accentHex ? { '--z-accent': z.accentHex } : undefined}
                            onClick={(e) => {
                              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                                e.preventDefault()
                                enterZone(z)
                                window.scrollTo({ top: 0, behavior: 'smooth' })
                              }
                            }}
                          >
                            <div className="zone-heat-top">
                              <span className={'zone-heat-rank' + (rank <= 3 ? ' top' : '')}>
                                {String(rank).padStart(2, '0')}
                              </span>
                              <span className="zone-heat-name">{localizedZoneName(z)}</span>
                              {z.isPinned && <span className="zone-pin-word">{ui.zonePinnedBadge}</span>}
                              <span className="zone-heat-val">
                                {z.heatDisplay ?? Math.round(heatVal)}
                              </span>
                            </div>
                            <div className="zone-heat-track" aria-hidden="true">
                              <span className="zone-heat-fill" style={{ width: `${pct}%` }} />
                            </div>
                          </a>
                        </li>
                      )
                    })}
                  </ol>
                </aside>
              </div>
            </section>
          )
        })()}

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
          <div className="modal-card">
            <div className="dialog-head">
              <h2>{ui.authTitle}</h2>
              <button
                type="button"
                className="dialog-close"
                aria-label={copy.dockCloseRefine || '关闭'}
                onClick={() => {
                  setAuthOpen(false)
                  onClearUploadTrigger?.()
                }}
              >
                ×
              </button>
            </div>
            {mfaTicket ? (
              <form className="modal-form" onSubmit={handleMfaSubmit}>
                <label>
                  {ui.mfaPrompt}
                  <input
                    type="text"
                    required
                    autoComplete="one-time-code"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000000"
                  />
                </label>
                {authMsg && <p className="form-msg">{authMsg}</p>}
                <button type="submit" className="button primary" disabled={authBusy}>
                  {ui.mfaSubmit}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setMfaTicket('')
                    setMfaCode('')
                    setAuthMsg('')
                  }}
                >
                  {ui.mfaBack}
                </button>
              </form>
            ) : (
              <>
                <div className="auth-tabs">
                  {[
                    ['login', ui.tabLogin],
                    ['register', ui.tabRegister],
                    ['reset', ui.tabReset],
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
                    {ui.emailLabel}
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
                      {ui.nameLabel}
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={24}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={ui.namePlaceholder}
                      />
                    </label>
                  )}
                  {authTab !== 'login' && (
                    <div className="code-row">
                      <label>
                        {ui.codeLabel}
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
                        className="button secondary code-send-btn"
                        disabled={codeCooldown > 0 || !email.trim()}
                        onClick={handleSendCode}
                      >
                        {codeCooldown > 0
                          ? ui.resendWait(codeCooldown)
                          : codeSent
                            ? ui.resendCode
                            : ui.sendCode}
                      </button>
                    </div>
                  )}
                  <label>
                    {authTab === 'reset' ? ui.newPassLabel : ui.passLabel}
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  {TURNSTILE_SITE_KEY && <div ref={authTsRef} />}
                  {authMsg && <p className="form-msg">{authMsg}</p>}
                  <button type="submit" className="button primary" disabled={authBusy}>
                    {authTab === 'login'
                      ? ui.submitLogin
                      : authTab === 'register'
                        ? ui.submitRegister
                        : ui.submitReset}
                  </button>
                </form>
              </>
            )}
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
          <div className="modal-card">
            <div className="dialog-head">
              <h2>{ui.uploadTitle}</h2>
              <button
                type="button"
                className="dialog-close"
                aria-label={copy.dockCloseRefine || '关闭'}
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
                    {uploadTriggerResult.sourceMeta?.bvid
                      ? `${uploadTriggerResult.sourceMeta.bvid} · P${uploadTriggerResult.sourceMeta?.page || 1}`
                      : ui.localUploadTag}
                  </div>
                  <div>
                    {formatSeconds(uploadTriggerResult.sourceMeta?.startSec || 0)} –{' '}
                    {formatSeconds(uploadTriggerResult.sourceMeta?.endSec || 5)} ·{' '}
                    {formatBytes(uploadTriggerResult.bytes)}
                    {user && user.dailyUploadLimit !== null && user.dailyUploadLimit !== undefined && (
                      <> · {ui.uploadQuotaLabel(user.todayUploadCount || 0, user.dailyUploadLimit)}</>
                    )}
                  </div>
                </div>
              </div>
              {!uploadTriggerResult.sourceMeta?.bvid && (
                <label>
                  {ui.fieldLinkedBvid}
                  <input
                    type="text"
                    required
                    value={uploadBvidInput}
                    onChange={(e) => {
                      const val = e.target.value
                      setUploadBvidInput(val)
                      const extracted = extractBilibiliInput(val)
                      const seq = ++biliLookupSeqRef.current
                      if (!extracted) return
                      const runLookup = async () => {
                        let bvid = extracted.bvid || ''
                        if (!bvid && extracted.kind === 'b23' && bridgeConnected) {
                          const resolvedShort = await resolveB23(extracted.url, { timeoutMs: 4000 })
                          const parsedShort = extractBilibiliInput(
                            resolvedShort?.finalUrl || resolvedShort?.bvid || ''
                          )
                          if (parsedShort?.bvid && biliLookupSeqRef.current === seq) {
                            bvid = parsedShort.bvid
                            setUploadBvidInput(resolvedShort?.finalUrl || parsedShort.bvid)
                          }
                        }
                        if (!bvid || biliLookupSeqRef.current !== seq) return
                        const bm = await lookupBiliPartitionMeta(bvid)
                        if (!bm || biliLookupSeqRef.current !== seq) return
                        const resolved = resolveBiliCategory(bm)
                        const validIds = new Set(copy.tags.map((x) => x.id))
                        const detectedCat = resolved.detected
                          ? resolved.category
                          : bm.fallbackCategory && validIds.has(bm.fallbackCategory)
                            ? bm.fallbackCategory
                            : ''
                        if (detectedCat && validIds.has(detectedCat)) {
                          const catLabel = copy.tags.find((x) => x.id === detectedCat)?.label || ''
                          userPickedCategoryRef.current = false
                          setUploadCategory(detectedCat)
                          setAutoDetectedTname(resolved.label || catLabel)
                        }
                      }
                      runLookup().catch(() => {})
                    }}
                    placeholder={ui.linkedBvidPlaceholder}
                  />
                </label>
              )}
              <label>
                {ui.fieldTitle}
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder={ui.fieldTitlePlaceholder}
                />
              </label>
              <div>
                <span className="field-label">
                  {ui.fieldCategory}
                  {autoDetectedTname && (
                    <span className="auto-cat-hint"> · {ui.autoCatDetected(autoDetectedTname)}</span>
                  )}
                </span>
                <div className="upload-cat-chips">
                  {copy.tags.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={uploadCategory === item.id ? 'active' : ''}
                      onClick={() => {
                        userPickedCategoryRef.current = true
                        setUploadCategory(item.id)
                        setAutoDetectedTname('')
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              {zones.length > 0 && (
                <div>
                  <span className="field-label">{ui.fieldZones}</span>
                  <div className="upload-cat-chips">
                    {zones.map((z) => {
                      const active = uploadZoneSlugs.includes(z.slug)
                      return (
                        <button
                          key={z.id}
                          type="button"
                          className={active ? 'active' : ''}
                          onClick={() =>
                            setUploadZoneSlugs((prev) =>
                              prev.includes(z.slug) ? prev.filter((s) => s !== z.slug) : [...prev, z.slug]
                            )
                          }
                        >
                          {localizedZoneName(z)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              <div>
                <span className="field-label">{ui.fieldTags}</span>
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
                    placeholder={uploadTags.length >= 3 ? ui.tagLimitReached : ui.tagPlaceholder}
                  />
                  <button
                    type="button"
                    className="button secondary"
                    disabled={uploadTags.length >= 3 || !uploadTagInput.trim()}
                    onClick={() => addCustomTag(uploadTagInput)}
                  >
                    {ui.addTag}
                  </button>
                </div>
                {uploadTags.length > 0 && (
                  <div className="custom-tag-list">
                    {uploadTags.map((t) => (
                      <span key={t} className="custom-tag-pill">
                        #{t}
                        <button
                          type="button"
                          aria-label={t}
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
                    <span className="hot-tag-hint">{ui.hotTagsHint}</span>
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
                {ui.fieldCaption}
                <textarea
                  rows={2}
                  maxLength={120}
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  placeholder={ui.captionPlaceholder}
                />
              </label>
              {TURNSTILE_SITE_KEY && <div ref={uploadTsRef} />}
              {uploadMsg && <p className="form-msg">{uploadMsg}</p>}
              <button type="submit" className="button primary" disabled={uploadBusy}>
                {uploadBusy ? ui.uploading : ui.submitUpload}
              </button>
            </form>
          </div>
        </div>
      )}

      {detailItem &&
        (() => {
          const catMeta = copy.tags.find((x) => x.id === detailItem.category)
          return (
            <div
              className="modal-backdrop detail-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="detail-modal-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) closeDetail()
              }}
            >
              <div className="modal-card detail-split-card">
                <div className="detail-top-bar">
                  <h2 id="detail-modal-title">{detailItem.title}</h2>
                  <button type="button" className="dialog-close" onClick={closeDetail}>
                    ×
                  </button>
                </div>

                <div className="detail-split-body">
                  <div className="detail-left">
                    <div className="detail-media-stage">
                      <img src={detailItem.gifUrl} alt={detailItem.title} crossOrigin="anonymous" />
                    </div>

                    {detailItem.caption && <p className="detail-caption">{detailItem.caption}</p>}

                    <div className="detail-meta-row">
                      <div className="detail-author">
                        {detailItem.authorAvatarUrl ? (
                          <img
                            src={detailItem.authorAvatarUrl}
                            alt=""
                            className="card-author-avatar"
                            crossOrigin="anonymous"
                          />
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
                          {detailItem.bvid} · {formatSeconds(detailItem.startSec)}
                        </a>
                      </div>
                    </div>

                    <div className="detail-tags">
                      {catMeta && (
                        <button
                          type="button"
                          className="detail-cat-badge"
                          onClick={() => {
                            closeDetail()
                            if (isPreview) {
                              window.location.assign(
                                `${galleryHref}?category=${encodeURIComponent(catMeta.id)}`
                              )
                            } else {
                              setTag(catMeta.id)
                              setPage(1)
                            }
                          }}
                        >
                          {catMeta.label}
                        </button>
                      )}
                      {Array.isArray(detailItem.tags) &&
                        detailItem.tags.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              closeDetail()
                              if (isPreview) {
                                window.location.assign(`${galleryHref}?hashtag=${encodeURIComponent(t)}`)
                              } else {
                                setActiveHashtag(t)
                                setPage(1)
                              }
                            }}
                          >
                            #{t}
                          </button>
                        ))}
                      <button
                        type="button"
                        className="detail-tag-add"
                        title={ui.addTagBtn}
                        aria-label={ui.addTagBtn}
                        onClick={() => setDetailTab('tags')}
                      >
                        +
                      </button>
                    </div>

                    <div className="detail-actions">
                      <a
                        href={
                          detailItem.downloadUrl ||
                          `${detailItem.gifUrl}?dl=1&name=${encodeURIComponent(`${detailItem.bvid}-${detailItem.id}.gif`)}`
                        }
                        download={`${detailItem.bvid}-${detailItem.id}.gif`}
                        className="button primary"
                      >
                        {copy.dockDownload}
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
                          const shareUrl = `${window.location.origin}/g/${encodeURIComponent(detailItem.id)}`
                          navigator.clipboard?.writeText(shareUrl).catch(() => {})
                          setCopiedLink(true)
                          setTimeout(() => setCopiedLink(false), 1600)
                        }}
                      >
                        {copiedLink ? ui.linkCopied : ui.shareLink}
                      </button>
                      {detailItem.canEdit && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => openEditModal(detailItem)}
                        >
                          {ui.editAmberBtn}
                        </button>
                      )}
                      {(user?.role === 'superadmin' || user?.role === 'admin') && activeZone && (
                        <>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={zoneActionBusy}
                            onClick={() =>
                              handleZoneAmberQuickAction(
                                detailItem.id,
                                'include',
                                !detailItem.isPinnedInZone
                              )
                            }
                          >
                            {detailItem.isPinnedInZone ? ui.zoneUnpinAction : ui.zonePinAction}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={zoneActionBusy}
                            onClick={() => handleZoneAmberQuickAction(detailItem.id, 'exclude', false)}
                          >
                            {ui.zoneExcludeAction}
                          </button>
                        </>
                      )}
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
                  </div>

                  <div className="detail-right">
                    <div className="detail-right-head">
                      <div className="detail-panel-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={detailTab === 'comments'}
                          className={detailTab === 'comments' ? 'active' : ''}
                          onClick={() => setDetailTab('comments')}
                        >
                          <span>{ui.tabComments}</span>
                          {commentsTotal > 0 && <span className="tab-count">{commentsTotal}</span>}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={detailTab === 'tags'}
                          className={detailTab === 'tags' ? 'active' : ''}
                          onClick={() => setDetailTab('tags')}
                        >
                          <span>{ui.tabTags}</span>
                          {tagVotes.length > 0 && <span className="tab-count">{tagVotes.length}</span>}
                        </button>
                      </div>
                      {detailTab === 'comments' && (
                        <div className="comment-sort-switch">
                          <button
                            type="button"
                            className={commentsSort === 'hot' ? 'active' : ''}
                            onClick={() => setCommentsSort('hot')}
                          >
                            {ui.sortHot}
                          </button>
                          <button
                            type="button"
                            className={commentsSort === 'time' ? 'active' : ''}
                            onClick={() => setCommentsSort('time')}
                          >
                            {ui.sortTime}
                          </button>
                        </div>
                      )}
                    </div>

                    {detailTab === 'comments' ? (
                      <>
                        <div className="detail-panel-body">
                          {commentsLoading && !comments.length ? (
                            <p className="comment-empty">{ui.loadingComments}</p>
                          ) : !comments.length ? (
                            <p className="comment-empty">{ui.noComments}</p>
                          ) : (
                            <ul className="comment-list">
                              {comments.map((c) => (
                                <li key={c.id} className="comment-thread">
                                  <div className="comment-item">
                                    <div className="comment-avatar">
                                      {c.authorAvatarUrl ? (
                                        <img src={c.authorAvatarUrl} alt="" crossOrigin="anonymous" />
                                      ) : (
                                        (c.authorName || 'A').slice(0, 1).toUpperCase()
                                      )}
                                    </div>
                                    <div className="comment-main">
                                      <div className="comment-meta">
                                        <strong>{c.authorName}</strong>
                                        {c.isAmberAuthor && (
                                          <span className="comment-badge">{ui.authorBadge}</span>
                                        )}
                                        {c.isPinned && (
                                          <span className="comment-pin-badge">{ui.pinnedBadge}</span>
                                        )}
                                        <time>{formatCommentTime(c.createdAt, ui)}</time>
                                      </div>
                                      <p className="comment-body">{c.body}</p>
                                      <div className="comment-action-bar">
                                        <button
                                          type="button"
                                          className={'comment-like-btn' + (c.liked ? ' liked' : '')}
                                          onClick={() => handleToggleCommentLike(c.id)}
                                          aria-label="Like"
                                        >
                                          <HeartIcon filled={c.liked} />
                                          {c.likeCount > 0 && <span>{c.likeCount}</span>}
                                        </button>
                                        {user && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setReplyTarget(c)
                                              commentInputRef.current?.focus()
                                            }}
                                          >
                                            {ui.reply}
                                          </button>
                                        )}
                                        <span className="comment-secondary-ops">
                                          {c.canPin && (
                                            <button
                                              type="button"
                                              onClick={() => handleToggleCommentPin(c.id)}
                                            >
                                              {c.isPinned ? ui.unpin : ui.pin}
                                            </button>
                                          )}
                                          {c.canDelete && (
                                            <button
                                              type="button"
                                              className="danger"
                                              onClick={() => handleDeleteComment(c.id)}
                                            >
                                              {ui.del}
                                            </button>
                                          )}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {Array.isArray(c.replies) && c.replies.length > 0 && (
                                    <ul className="comment-replies">
                                      {c.replies.map((r) => (
                                        <li key={r.id} className="comment-item comment-reply-item">
                                          <div className="comment-avatar comment-avatar-sm">
                                            {r.authorAvatarUrl ? (
                                              <img
                                                src={r.authorAvatarUrl}
                                                alt=""
                                                crossOrigin="anonymous"
                                              />
                                            ) : (
                                              (r.authorName || 'A').slice(0, 1).toUpperCase()
                                            )}
                                          </div>
                                          <div className="comment-main">
                                            <div className="comment-meta">
                                              <strong>{r.authorName}</strong>
                                              {r.isAmberAuthor && (
                                                <span className="comment-badge">{ui.authorBadge}</span>
                                              )}
                                              <time>{formatCommentTime(r.createdAt, ui)}</time>
                                            </div>
                                            <p className="comment-body">
                                              {r.replyToName && r.replyToId !== c.id && (
                                                <span className="comment-reply-ref">
                                                  @{r.replyToName}{' '}
                                                </span>
                                              )}
                                              {r.body}
                                            </p>
                                            <div className="comment-action-bar">
                                              <button
                                                type="button"
                                                className={'comment-like-btn' + (r.liked ? ' liked' : '')}
                                                onClick={() => handleToggleCommentLike(r.id, c.id)}
                                                aria-label="Like"
                                              >
                                                <HeartIcon filled={r.liked} />
                                                {r.likeCount > 0 && <span>{r.likeCount}</span>}
                                              </button>
                                              {user && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setReplyTarget(r)
                                                    commentInputRef.current?.focus()
                                                  }}
                                                >
                                                  {ui.reply}
                                                </button>
                                              )}
                                              {r.canDelete && (
                                                <span className="comment-secondary-ops">
                                                  <button
                                                    type="button"
                                                    className="danger"
                                                    onClick={() => handleDeleteComment(r.id, c.id)}
                                                  >
                                                    {ui.del}
                                                  </button>
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}

                          {commentsHasMore && (
                            <button
                              type="button"
                              className="comment-more-btn"
                              disabled={commentsLoading}
                              onClick={() =>
                                loadComments(detailItem.id, commentsPage + 1, true, commentsSort)
                              }
                            >
                              {commentsLoading ? ui.loading : ui.loadMoreComments}
                            </button>
                          )}
                        </div>

                        <div className="detail-panel-foot">
                          {user ? (
                            <form className="comment-form" onSubmit={handleCommentSubmit}>
                              {replyTarget && (
                                <div className="reply-chip">
                                  <span>{ui.replyTo(replyTarget.authorName)}</span>
                                  <button type="button" onClick={() => setReplyTarget(null)}>
                                    ×
                                  </button>
                                </div>
                              )}
                              <div className="comment-composer">
                                <input
                                  ref={commentInputRef}
                                  type="text"
                                  maxLength={300}
                                  required
                                  value={commentText}
                                  onChange={(e) => setCommentText(e.target.value)}
                                  placeholder={
                                    replyTarget
                                      ? ui.replyPlaceholder(replyTarget.authorName)
                                      : ui.commentPlaceholder
                                  }
                                />
                                <button
                                  type="submit"
                                  className="composer-send-btn"
                                  disabled={commentBusy || !commentText.trim()}
                                >
                                  {commentBusy ? '…' : ui.send}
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
                              {ui.loginToComment}
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="detail-panel-body">
                          {replacingForTag && Array.isArray(detailItem.tags) && (
                            <div className="tag-replace-bar">
                              <div className="tag-replace-head">
                                <span>{ui.replaceTagPrompt(replacingForTag)}</span>
                                <button type="button" onClick={() => setReplacingForTag(null)}>
                                  ×
                                </button>
                              </div>
                              <div className="tag-replace-chips">
                                {detailItem.tags.map((oldTag) => (
                                  <button
                                    key={oldTag}
                                    type="button"
                                    disabled={proposeTagBusy}
                                    onClick={() => handleAdoptTag(replacingForTag, oldTag)}
                                  >
                                    #{oldTag}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {tagVoteLoading && !tagVotes.length ? (
                            <p className="comment-empty">{ui.loading}</p>
                          ) : !tagVotes.length ? (
                            <p className="comment-empty">{ui.noTagVotes}</p>
                          ) : (
                            <ul className="tag-vote-list">
                              {tagVotes.map((tv) => (
                                <li key={tv.tag} className="tag-vote-row">
                                  <div className="tag-vote-info">
                                    <strong>#{tv.tag}</strong>
                                    {tv.promoted && (
                                      <span className="tag-promoted-badge">{ui.adoptedTag}</span>
                                    )}
                                  </div>
                                  <div className="tag-vote-ops">
                                    <button
                                      type="button"
                                      disabled={proposeTagBusy}
                                      className={'tag-vote-btn' + (tv.voted ? ' voted' : '')}
                                      onClick={() => handleVoteTag(tv.tag)}
                                    >
                                      ♥ {tv.votes}
                                    </button>
                                    {canManageTags && (
                                      <button
                                        type="button"
                                        disabled={proposeTagBusy}
                                        className={'tag-adopt-btn' + (tv.promoted ? ' active' : '')}
                                        onClick={() => handleAdoptTag(tv.tag)}
                                      >
                                        {tv.promoted ? ui.adoptedTag : ui.adoptTag}
                                      </button>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="detail-panel-foot">
                          {user ? (
                            <form
                              className="comment-form"
                              onSubmit={(e) => {
                                e.preventDefault()
                                handleVoteTag(proposeTagText)
                              }}
                            >
                              <div className="comment-composer">
                                <input
                                  type="text"
                                  maxLength={16}
                                  value={proposeTagText}
                                  onChange={(e) => setProposeTagText(e.target.value)}
                                  placeholder={ui.proposeTagPlaceholder}
                                />
                                <button
                                  type="submit"
                                  className="composer-send-btn"
                                  disabled={proposeTagBusy || !proposeTagText.trim()}
                                >
                                  {proposeTagBusy ? '…' : ui.proposeTagBtn}
                                </button>
                              </div>
                              {proposeTagMsg && <p className="form-msg">{proposeTagMsg}</p>}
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
                              {ui.loginToVoteTag}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )
        })()}

      {editingItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingItem(null)
          }}
        >
          <div className="modal-card">
            <div className="dialog-head">
              <h2>{ui.editAmberTitle}</h2>
              <button type="button" className="dialog-close" onClick={() => setEditingItem(null)}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={handleInlineEditSubmit}>
              <label>
                {ui.fieldTitle}
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </label>
              <div>
                <span className="field-label">{ui.fieldCategory}</span>
                <div className="upload-cat-chips">
                  {copy.tags.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={editCategory === item.id ? 'active' : ''}
                      onClick={() => setEditCategory(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              {zones.length > 0 && (
                <div>
                  <span className="field-label">{ui.fieldZones}</span>
                  <div className="upload-cat-chips">
                    {zones.map((z) => {
                      const active = editZoneSlugs.includes(z.slug)
                      return (
                        <button
                          key={z.id}
                          type="button"
                          className={active ? 'active' : ''}
                          onClick={() =>
                            setEditZoneSlugs((prev) =>
                              prev.includes(z.slug) ? prev.filter((s) => s !== z.slug) : [...prev, z.slug]
                            )
                          }
                        >
                          {localizedZoneName(z)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              <label>
                {ui.editTagsLabel}
                <input
                  type="text"
                  value={editTagsInput}
                  onChange={(e) => setEditTagsInput(e.target.value)}
                  placeholder={ui.tagPlaceholder}
                />
              </label>
              <label>
                {ui.fieldCaption}
                <textarea
                  rows={2}
                  maxLength={120}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  placeholder={ui.captionPlaceholder}
                />
              </label>
              {editMsg && <p className="form-msg">{editMsg}</p>}
              <button type="submit" className="button primary" disabled={editBusy}>
                {editBusy ? ui.loading : ui.saveChanges}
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
          <div className="modal-card">
            <div className="dialog-head">
              <h2>{ui.reportTitle}</h2>
              <button type="button" className="dialog-close" onClick={() => setReportTarget(null)}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={handleReportSubmit}>
              <p className="dialog-lead">{ui.reportTarget(reportTarget.title)}</p>
              <label>
                {ui.reportReason}
                <select value={reportReason} onChange={(e) => setReportReason(e.target.value)}>
                  <option value="copyright">{ui.reasons.copyright}</option>
                  <option value="nsfw">{ui.reasons.nsfw}</option>
                  <option value="spam">{ui.reasons.spam}</option>
                  <option value="other">{ui.reasons.other}</option>
                </select>
              </label>
              <label>
                {ui.reportDetail}
                <textarea
                  rows={3}
                  maxLength={500}
                  value={reportDetail}
                  onChange={(e) => setReportDetail(e.target.value)}
                />
              </label>
              <label>
                {ui.reportContact}
                <input
                  type="email"
                  maxLength={120}
                  value={reportContact}
                  onChange={(e) => setReportContact(e.target.value)}
                />
              </label>
              {reportMsg && <p className="form-msg">{reportMsg}</p>}
              <button type="submit" className="button primary">
                {ui.reportSubmit}
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
