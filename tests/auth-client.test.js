import test from 'node:test'
import assert from 'node:assert/strict'
import { authFetch, fetchSessionWithRefresh, refreshAuthSession } from '../src/shared/authClient.js'

function mockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body
    },
  }
}

test('fetchSessionWithRefresh auto-rotates expired access cookie when hasRefresh is true', async () => {
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push([url, opts?.method || 'GET'])
    if (url === '/api/auth/session') return mockResponse(200, { user: null, hasRefresh: true })
    if (url === '/api/auth/refresh') {
      return mockResponse(200, { user: { id: 'u1', role: 'user', dailyUploadLimit: 20 } })
    }
    throw new Error('Unexpected URL ' + url)
  }

  const result = await fetchSessionWithRefresh(fakeFetch)
  assert.equal(result.ok, true)
  assert.equal(result.user?.id, 'u1')
  assert.equal(result.user?.dailyUploadLimit, 20)
  assert.deepEqual(calls, [
    ['/api/auth/session', 'GET'],
    ['/api/auth/refresh', 'POST'],
  ])
})

test('refreshAuthSession recovers from 409 overlap by reading /api/auth/session', async () => {
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push([url, opts?.method || 'GET'])
    if (url === '/api/auth/refresh') return mockResponse(409, { code: 'SESSION_REFRESH_IN_PROGRESS' })
    if (url === '/api/auth/session') return mockResponse(200, { user: { id: 'u2', role: 'superadmin' } })
    throw new Error('Unexpected URL ' + url)
  }

  const user = await refreshAuthSession(fakeFetch)
  assert.equal(user?.id, 'u2')
  assert.deepEqual(calls, [
    ['/api/auth/refresh', 'POST'],
    ['/api/auth/session', 'GET'],
  ])
})

test('authFetch retries once on 401 after refreshing session and notifies caller', async () => {
  let attempts = 0
  let syncedUser = undefined
  const fakeFetch = async (url, opts) => {
    if (url === '/api/amber/upload') {
      attempts += 1
      if (attempts === 1) return mockResponse(401, { error: '请先登录。', code: 'SESSION_REQUIRED' })
      return mockResponse(201, { id: 'amber-1', status: 'pending' })
    }
    if (url === '/api/auth/refresh' && opts?.method === 'POST') {
      return mockResponse(200, { user: { id: 'u3', role: 'user' } })
    }
    throw new Error('Unexpected URL ' + url)
  }

  const res = await authFetch(
    '/api/amber/upload',
    { method: 'POST', body: 'payload' },
    {
      fetchImpl: fakeFetch,
      onSessionRefreshed: (u) => {
        syncedUser = u
      },
    }
  )

  assert.equal(attempts, 2)
  assert.equal(res.status, 201)
  assert.equal(syncedUser?.id, 'u3')
})

test('authFetch deduplicates concurrent 401 refreshes into a single POST /api/auth/refresh', async () => {
  let refreshCount = 0
  const hitCounts = { like: 0, notif: 0 }
  const fakeFetch = async (url) => {
    if (url === '/api/amber/a1/like') {
      hitCounts.like += 1
      return hitCounts.like === 1 ? mockResponse(401, {}) : mockResponse(200, { liked: true })
    }
    if (url === '/api/notifications') {
      hitCounts.notif += 1
      return hitCounts.notif === 1 ? mockResponse(401, {}) : mockResponse(200, { items: [] })
    }
    if (url === '/api/auth/refresh') {
      refreshCount += 1
      await new Promise((r) => setTimeout(r, 20))
      return mockResponse(200, { user: { id: 'u4', role: 'admin' } })
    }
    throw new Error('Unexpected URL ' + url)
  }

  const [r1, r2] = await Promise.all([
    authFetch('/api/amber/a1/like', { method: 'POST' }, { fetchImpl: fakeFetch }),
    authFetch('/api/notifications', {}, { fetchImpl: fakeFetch }),
  ])

  assert.equal(refreshCount, 1, 'concurrent 401s must share one refresh call')
  assert.equal(r1.status, 200)
  assert.equal(r2.status, 200)
})
