// Lightweight client-side error ring buffer and privacy-safe diagnostic reporter.
// Never records cookies, passwords, emails, or user input values.

const MAX_RECENT = 12
const reportedKeys = new Set()
const recentErrors = []
let bridgeSummary = 'unknown'
let globalInstalled = false

function trimStr(val, max = 220) {
  return String(val ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max)
}

export function setBridgeDiag(status) {
  if (!status || !status.connected) {
    bridgeSummary = 'none'
    return
  }
  const mode = status.kind || status.mode || 'extension'
  const ver = status.version ? ` v${status.version}` : ''
  bridgeSummary = `${mode}${ver}`
}

export function collectDiagnostics(locale = 'zh') {
  if (typeof window === 'undefined') return {}
  const diag = {
    ua: trimStr(navigator.userAgent || '', 170),
    lang: trimStr(navigator.language || locale, 24),
    crossOriginIsolated: Boolean(window.crossOriginIsolated),
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    bridge: bridgeSummary,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  }
  if (typeof navigator.hardwareConcurrency === 'number') {
    diag.cores = navigator.hardwareConcurrency
  }
  if (typeof navigator.deviceMemory === 'number') {
    diag.memoryGB = navigator.deviceMemory
  }
  if (recentErrors.length) {
    diag.recentErrors = recentErrors.slice(-5)
  }
  return diag
}

const AUTOMATED_UA_RE =
  /HeadlessChrome|Playwright|Puppeteer|Googlebot|Bingbot|Baiduspider|YandexBot|DuckDuckBot|Slurp|Sogou|Bytespider/i

function isAutomatedOrBotBrowser() {
  if (typeof navigator === 'undefined') return false
  if (navigator.webdriver === true) return true
  return AUTOMATED_UA_RE.test(navigator.userAgent || '')
}

export function reportClientError({
  source = 'client',
  code = '',
  message = '',
  stack = '',
  context = {},
}) {
  if (typeof window === 'undefined') return
  if (isAutomatedOrBotBrowser()) return
  const msg = trimStr(message, 360)
  if (!msg) return

  const stamp = new Date().toISOString().slice(11, 19)
  recentErrors.push(`[${stamp}][${source}] ${msg}`.slice(0, 220))
  if (recentErrors.length > MAX_RECENT) recentErrors.shift()

  const dedupeKey = `${source}:${code}:${msg.slice(0, 80)}`
  if (reportedKeys.has(dedupeKey) || reportedKeys.size >= 15) return
  reportedKeys.add(dedupeKey)

  const payload = JSON.stringify({
    source,
    code: trimStr(code, 48),
    route: trimStr(window.location.pathname, 140),
    message: msg,
    stack: trimStr(stack, 1200),
    context: {
      ...collectDiagnostics(),
      ...context,
      recentErrors: undefined,
    },
  })

  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/client-error', new Blob([payload], { type: 'application/json' }))
    } else {
      fetch('/api/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: payload,
      }).catch(() => {})
    }
  } catch {}
}

export function installGlobalErrorCapture() {
  if (typeof window === 'undefined' || globalInstalled) return
  globalInstalled = true

  window.addEventListener('error', (event) => {
    const msg = event?.message || event?.error?.message
    if (!msg || /ResizeObserver loop/i.test(msg)) return
    reportClientError({
      source: 'client',
      code: 'WINDOW_ERROR',
      message: msg,
      stack: event?.error?.stack || `${event?.filename || ''}:${event?.lineno || 0}:${event?.colno || 0}`,
    })
  })

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason
    if (reason?.name === 'AbortError') return
    const msg = reason instanceof Error ? reason.message : String(reason || '')
    if (!msg) return
    reportClientError({
      source: 'client',
      code: 'UNHANDLED_REJECTION',
      message: msg,
      stack: reason instanceof Error ? reason.stack || '' : '',
    })
  })
}
