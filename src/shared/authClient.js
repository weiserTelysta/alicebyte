// Single-flight auth session refresh and 401 auto-retry helper for AliceByte.
// Coordinates across tabs via Web Locks (when available) and gracefully handles
// 409 SESSION_REFRESH_IN_PROGRESS overlap responses from rotating refresh tokens.

const REFRESH_LOCK_NAME = 'alicebyte-session-refresh'
const OVERLAP_RETRY_MS = 250

let pendingRefresh = null

async function runSingleRefresh(fetchImpl) {
  const res = await fetchImpl('/api/auth/refresh', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (res.ok) {
    const data = await res.json().catch(() => ({}))
    return data.user || null
  }
  if (res.status === 409) {
    await new Promise((resolve) => setTimeout(resolve, OVERLAP_RETRY_MS))
    const sessionRes = await fetchImpl('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (sessionRes.ok) {
      const data = await sessionRes.json().catch(() => ({}))
      return data.user || null
    }
  }
  return null
}

/**
 * Rotate the short-lived session cookie using the long-lived refresh cookie.
 * Safe to call concurrently from multiple components or tabs.
 */
export function refreshAuthSession(fetchImpl = fetch) {
  if (pendingRefresh) return pendingRefresh
  const execute = () => runSingleRefresh(fetchImpl).catch(() => null)
  const useLock =
    fetchImpl === fetch &&
    typeof navigator !== 'undefined' &&
    typeof navigator.locks?.request === 'function'
  const promise = (useLock ? navigator.locks.request(REFRESH_LOCK_NAME, execute) : execute()).finally(
    () => {
      if (pendingRefresh === promise) pendingRefresh = null
    }
  )
  pendingRefresh = promise
  return promise
}

/**
 * Load `/api/auth/session`, automatically rotating via `/api/auth/refresh`
 * when the short-lived access cookie expired while a refresh cookie remains.
 */
export async function fetchSessionWithRefresh(fetchImpl = fetch) {
  const res = await fetchImpl('/api/auth/session', {
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!res.ok) return { ok: false, user: null }
  const data = await res.json().catch(() => ({}))
  if (data.user) return { ok: true, ...data }
  if (data.hasRefresh) {
    const refreshedUser = await refreshAuthSession(fetchImpl)
    return { ok: true, ...data, user: refreshedUser }
  }
  return { ok: true, ...data, user: null }
}

/**
 * Authenticated same-origin fetch wrapper that retries once after silently
 * renewing an expired short-lived access cookie on HTTP 401.
 */
export async function authFetch(url, options = {}, { onSessionRefreshed, fetchImpl = fetch } = {}) {
  const reqOpts = { credentials: 'same-origin', ...options }
  const res = await fetchImpl(url, reqOpts)
  if (res.status !== 401 || String(url).startsWith('/api/auth/')) {
    return res
  }
  const refreshedUser = await refreshAuthSession(fetchImpl)
  if (!refreshedUser) {
    onSessionRefreshed?.(null)
    return res
  }
  onSessionRefreshed?.(refreshedUser)
  return fetchImpl(url, reqOpts)
}
