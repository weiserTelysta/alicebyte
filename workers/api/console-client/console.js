const API = '/alicebyte-console/api'
const loginPanel = document.getElementById('login-panel')
const workspace = document.getElementById('workspace')
const sideUser = document.getElementById('side-user')
const stageTitle = document.getElementById('stage-title')
const stageSub = document.getElementById('stage-sub')
const tabBody = document.getElementById('tab-body')
const loginForm = document.getElementById('login-form')
const loginError = document.getElementById('login-error')
const mfaForm = document.getElementById('mfa-form')
const mfaError = document.getElementById('mfa-error')
const mfaBackBtn = document.getElementById('mfa-back-btn')

let currentTab = 'mine'
let currentUser = null
let pendingMfaTicket = ''
let mineFilter = 'all'
let mineQuery = ''
let amberFilter = 'all'
let amberQuery = ''
let amberPage = 1
let usersPage = 1
let logsPage = 1
let bugFilter = 'all'
let logSourceFilter = 'all'
let mfaSetupState = null
let latestRecoveryCodes = null
const amberCache = new Map()
const zoneCache = new Map()
let activeZonesList = []
let editSelectedZones = new Set()

async function ensureActiveZonesLoaded(force = false) {
  if (!force && activeZonesList.length) return activeZonesList
  try {
    const { items } = await req('/api/zones')
    activeZonesList = Array.isArray(items) ? items : []
  } catch {
    activeZonesList = []
  }
  return activeZonesList
}

function zoneNameBySlug(slug) {
  const found = activeZonesList.find((z) => z.slug === slug)
  if (!found) return slug
  return lang === 'en'
    ? found.nameEn || found.nameZh
    : lang === 'ja'
      ? found.nameJa || found.nameZh
      : found.nameZh
}

function fmtDateTime(unixSec) {
  if (!unixSec) return ''
  const d = new Date(Number(unixSec) * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const CATEGORIES = [
  ['anime', '番剧', 'Anime', 'アニメ'],
  ['douga', '动画', 'Animation', '動画'],
  ['game', '游戏', 'Games', 'ゲーム'],
  ['kichiku', '鬼畜', 'YTPMV', '音MAD'],
  ['dance', '舞蹈', 'Dance', 'ダンス'],
  ['film', '影视', 'Film', '映画・ドラマ'],
  ['music', '音乐', 'Music', '音楽'],
  ['ent', '娱乐', 'Variety', 'エンタメ'],
  ['tech', '科技', 'Tech', 'テクノロジー'],
  ['knowledge', '知识', 'Knowledge', '知識'],
  ['food', '美食', 'Food', 'グルメ'],
  ['pet', '动物圈', 'Pets', '動物'],
  ['sports', '运动', 'Sports', 'スポーツ'],
  ['life', '生活', 'Life', '生活'],
  ['fashion', '时尚', 'Fashion', 'ファッション'],
  ['car', '汽车', 'Auto', '車'],
  ['other', '其他', 'Other', 'その他'],
]

function catLabel(id) {
  if (!id) return lang === 'en' ? 'None' : lang === 'ja' ? 'なし' : '不联动'
  const found = CATEGORIES.find((c) => c[0] === id)
  if (!found) return id || 'other'
  return lang === 'en' ? found[2] : lang === 'ja' ? found[3] : found[1]
}

const ROLE_LABELS = {
  superadmin: '超级管理员',
  admin: '管理员',
  trusted: '普通用户',
  user: '普通用户',
}

const STATUS_MAP = {
  pending: ['审核中', 'status-pending'],
  approved: ['已陈列', 'status-approved'],
  rejected: ['已驳回', 'status-rejected'],
  hidden: ['已隐藏', 'status-hidden'],
  removed: ['已下架', 'status-removed'],
  active: ['已开放', 'status-approved'],
  draft: ['草稿', 'status-pending'],
  archived: ['已归档', 'status-hidden'],
}

const MAIN_TO_CONSOLE_PALETTE = {
  aster: 'aster',
  rose: 'camellia',
  matcha: 'verdure',
  midnight: 'nocturne',
}
const CONSOLE_TO_MAIN_PALETTE = {
  aster: 'aster',
  camellia: 'rose',
  verdure: 'matcha',
  nocturne: 'midnight',
}

function readInitialPalette() {
  try {
    const mainRaw = localStorage.getItem('alicebyte')
    if (mainRaw) {
      const parsed = JSON.parse(mainRaw)
      if (parsed?.palette && MAIN_TO_CONSOLE_PALETTE[parsed.palette]) {
        return MAIN_TO_CONSOLE_PALETTE[parsed.palette]
      }
    }
    return localStorage.getItem('alicebyte-palette') || 'aster'
  } catch {
    return 'aster'
  }
}

function applyPalette(id) {
  const valid = ['aster', 'camellia', 'verdure', 'nocturne'].includes(id) ? id : 'aster'
  document.documentElement.dataset.palette = valid
  try {
    localStorage.setItem('alicebyte-palette', valid)
    const mainRaw = localStorage.getItem('alicebyte')
    const mainObj = mainRaw ? JSON.parse(mainRaw) : {}
    mainObj.palette = CONSOLE_TO_MAIN_PALETTE[valid] || 'aster'
    localStorage.setItem('alicebyte', JSON.stringify(mainObj))
  } catch {}
  document.querySelectorAll('.palette-dots button').forEach((b) => {
    b.classList.toggle('active', b.dataset.pal === valid)
  })
}

applyPalette(readInitialPalette())

document.querySelectorAll('.palette-dots button').forEach((btn) => {
  btn.addEventListener('click', () => applyPalette(btn.dataset.pal))
})

/* Step-up Sudo confirmation dialog */
const sudoDialog = document.getElementById('sudo-dialog')
const sudoForm = document.getElementById('sudo-form')
const sudoHint = document.getElementById('sudo-hint')
const sudoError = document.getElementById('sudo-error')
const sudoPasswordWrap = document.getElementById('sudo-password-wrap')
const sudoCodeWrap = document.getElementById('sudo-code-wrap')
let sudoResolver = null

function requestSudoConfirmation(serverHint) {
  return new Promise((resolve, reject) => {
    if (!sudoDialog || !sudoForm) {
      reject(new Error(serverHint || '需要二次确认。'))
      return
    }
    const useTotp = /TOTP|动态验证码/i.test(String(serverHint || ''))
    sudoHint.textContent =
      serverHint || '请完成身份复核，验证通过后 5 分钟内无需重复确认。'
    sudoError.textContent = ''
    sudoPasswordWrap.hidden = useTotp
    sudoCodeWrap.hidden = !useTotp
    sudoForm.elements.password.value = ''
    sudoForm.elements.code.value = ''
    sudoForm.dataset.mode = useTotp ? 'totp' : 'password'
    sudoResolver = { resolve, reject }
    if (!sudoDialog.open) sudoDialog.showModal()
    ;(useTotp ? sudoForm.elements.code : sudoForm.elements.password).focus()
  })
}

function cancelSudoDialog() {
  if (sudoDialog?.open) sudoDialog.close()
  if (sudoResolver) {
    const r = sudoResolver
    sudoResolver = null
    r.reject(new Error('已取消高危操作二次确认'))
  }
}

document.getElementById('sudo-dialog-close')?.addEventListener('click', cancelSudoDialog)
document.getElementById('sudo-dialog-cancel')?.addEventListener('click', cancelSudoDialog)
sudoDialog?.addEventListener('cancel', (e) => {
  e.preventDefault()
  cancelSudoDialog()
})

sudoForm?.addEventListener('submit', async (e) => {
  e.preventDefault()
  sudoError.textContent = ''
  const confirmBtn = document.getElementById('sudo-dialog-confirm')
  if (confirmBtn) confirmBtn.disabled = true
  try {
    const isTotp = sudoForm.dataset.mode === 'totp'
    const payload = isTotp
      ? { code: String(sudoForm.elements.code.value || '').trim() }
      : { password: String(sudoForm.elements.password.value || '') }
    const res = await fetch(`${API}/security/sudo`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    sudoDialog.close()
    if (sudoResolver) {
      const r = sudoResolver
      sudoResolver = null
      r.resolve(true)
    }
  } catch (err) {
    sudoError.textContent = err.message
  } finally {
    if (confirmBtn) confirmBtn.disabled = false
  }
})

let pendingSessionRefresh = null
let lastConsoleSessionCheckAt = 0

async function runConsoleRefresh() {
  const res = await fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (res.ok) {
    const data = await res.json().catch(() => ({}))
    return data.user || null
  }
  if (res.status === 409) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    const sesRes = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (sesRes.ok) {
      const data = await sesRes.json().catch(() => ({}))
      return data.user || null
    }
  }
  return null
}

function refreshConsoleSession() {
  if (pendingSessionRefresh) return pendingSessionRefresh
  const execute = () => runConsoleRefresh().catch(() => null)
  const useLock = typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function'
  const promise = (useLock ? navigator.locks.request('alicebyte-session-refresh', execute) : execute()).finally(
    () => {
      if (pendingSessionRefresh === promise) pendingSessionRefresh = null
    }
  )
  pendingSessionRefresh = promise
  return promise
}

async function req(url, options = {}) {
  const { _sudoRetried, _authRetried, ...fetchOpts } = options
  const res = await fetch(url, { credentials: 'same-origin', ...fetchOpts })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && !_authRetried && !String(url).startsWith('/api/auth/')) {
      const refreshedUser = await refreshConsoleSession()
      if (refreshedUser) {
        currentUser = refreshedUser
        lastConsoleSessionCheckAt = Date.now()
        return req(url, { ...fetchOpts, _sudoRetried, _authRetried: true })
      }
    }
    if (res.status === 403 && data.code === 'STEP_UP_REQUIRED' && !_sudoRetried) {
      await requestSudoConfirmation(data.error)
      return req(url, { ...fetchOpts, _sudoRetried: true, _authRetried })
    }
    const err = new Error(data.error || `HTTP ${res.status}`)
    err.code = data.code || ''
    err.status = res.status
    throw err
  }
  return data
}

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function fmtBytes(b) {
  return b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${Math.round((b || 0) / 1024)} KB`
}

const CONSOLE_I18N = {
  zh: {
    loginLead: '登录后管理你的赛博琥珀与头像；管理员同步解锁审核与治理权限。',
    email: '邮箱',
    password: '密码',
    loginBtn: '登录控制台',
    backLink: '← 返回赛博琥珀',
    backShort: '← 返回工具',
    logout: '退出',
    groupPersonal: '我的空间',
    groupMod: '内容治理',
    groupSystem: '系统管理',
    navMine: '我的琥珀',
    navProfile: '账号与头像',
    navPending: '待审队列',
    navAmbers: '琥珀管理',
    navZones: '专题分区',
    navComments: '评论管理',
    navReports: '版权举报',
    navBugs: 'Bug 反馈',
    navUsers: '用户权限',
    navMessages: '消息与公告',
    navSecurity: '安全与回收站',
    navLogs: '异常日志',
    navOverview: '概览与备份',
    roles: { superadmin: '超级管理员', admin: '管理员', trusted: '普通用户', user: '普通用户' },
    status: {
      pending: '审核中',
      approved: '已陈列',
      rejected: '已驳回',
      hidden: '已隐藏',
      removed: '已下架',
      active: '已开放',
      draft: '草稿',
      archived: '已归档',
    },
    tabs: {
      mine: ['我的琥珀', '查看你投稿的所有赛博琥珀审核进度与陈列状态'],
      profile: ['账号与头像', '自定义你的头像与公开展示昵称'],
      pending: ['待审队列', '新投稿统一存放在私有暂存桶，核验通过后进入公共陈列'],
      ambers: ['琥珀管理', '管理已上架、精选加权、隐藏或下架的赛博琥珀'],
      zones: ['专题分区', '超级管理员可创建独立专题（如街霸分区），联动 B 站主分区并支持任意历史版本一键回滚'],
      comments: ['评论管理', '查看与清理作品下的最新评论'],
      reports: ['版权举报', '处理版权方或用户提交的下架反馈'],
      bugs: ['Bug 反馈', '来自全站左下角灵动岛的异常报告与建议'],
      users: ['用户权限', '查看注册用户，超级管理员可任命或撤销管理员'],
      messages: ['消息与公告', '向指定用户发送站内通知；超级管理员可发布或撤回全站公告'],
      security: ['安全与回收站', '可选 Bitwarden TOTP 2FA、活跃会话急停、每日 R2 冷备份与 30 天下架回收站'],
      logs: ['异常日志', '持久化记录的后端 5xx、前端报错与切片/编码失败（仅超管，自动保留 30 天）'],
      overview: ['概览与备份', '核心统计、审计日志与脱敏元数据导出（仅超管）'],
    },
    all: '全部',
    searchPh: '搜索标题或 BV 号…',
    view: '查看',
    edit: '编辑',
    del: '删除',
    cancel: '取消',
    save: '保存修改',
    editTitle: '编辑赛博琥珀',
    fieldTitle: '标题',
    fieldCategory: '主分类',
    fieldZones: '专题分区（点选加入或移出）',
    fieldTags: '标签（空格或逗号分隔，最多 10 个）',
    fieldCaption: '推荐词（选填，最多 120 字）',
    indexnowSync: '同步推送 IndexNow',
    recomputeScores: '重算本周热度分',
    loading: '加载中…',
    changeAvatar: '更换头像',
    saveName: '保存昵称',
    approve: '通过发布',
    reject: '驳回并删文件',
    featured: '已精选',
    setFeatured: '设为精选',
    hide: '隐藏',
    restore: '恢复公开',
    takedown: '移入回收站',
    exportBackup: '导出脱敏元数据备份 JSON',
  },
  en: {
    loginLead: 'Sign in to manage your Cyber Ambers & avatar; admins unlock moderation tools.',
    email: 'Email',
    password: 'Password',
    loginBtn: 'Sign in',
    backLink: '← Back to Cyber Amber',
    backShort: '← Back to tool',
    logout: 'Sign out',
    groupPersonal: 'Personal',
    groupMod: 'Moderation',
    groupSystem: 'System',
    navMine: 'My Ambers',
    navProfile: 'Account & Avatar',
    navPending: 'Review Queue',
    navAmbers: 'All Ambers',
    navZones: 'Themed Zones',
    navComments: 'Comments',
    navReports: 'Reports',
    navBugs: 'Bug Feedback',
    navUsers: 'Users & Roles',
    navMessages: 'Messages & Notices',
    navSecurity: 'Security & Trash',
    navLogs: 'Error Logs',
    navOverview: 'Overview & Backup',
    roles: { superadmin: 'Super Admin', admin: 'Admin', trusted: 'Member', user: 'Member' },
    status: {
      pending: 'Pending',
      approved: 'Live',
      rejected: 'Rejected',
      hidden: 'Hidden',
      removed: 'Removed',
      active: 'Active',
      draft: 'Draft',
      archived: 'Archived',
    },
    tabs: {
      mine: ['My Ambers', 'Track moderation status and manage your submissions'],
      profile: ['Account & Avatar', 'Update your avatar and public display name'],
      pending: ['Review Queue', 'All new uploads stay in private staging until approved'],
      ambers: ['All Ambers', 'Feature, hide, restore, or move submissions to 30-day trash'],
      zones: ['Themed Zones', 'Super Admin manages independent themed spaces with immutable rollback history'],
      comments: ['Comments', 'Review and moderate recent comments'],
      reports: ['Reports', 'Handle copyright and content takedown reports'],
      bugs: ['Bug Feedback', 'Reports and ideas submitted from the floating island'],
      users: ['Users & Roles', 'Manage accounts; Super Admin can appoint or revoke Admins'],
      messages: ['Messages & Notices', 'Send direct notices to users; Super Admin publishes sitewide announcements'],
      security: ['Security & Trash', 'Optional TOTP 2FA, session kill-switch, daily R2 cold backups, and 30-day trash'],
      logs: ['Error Logs', 'Persisted backend 5xx, client runtime errors, and slice/encode failures'],
      overview: ['Overview & Backup', 'Live metrics, audit log, and sanitized metadata backup'],
    },
    all: 'All',
    searchPh: 'Search title or BV…',
    view: 'View',
    edit: 'Edit',
    del: 'Delete',
    cancel: 'Cancel',
    save: 'Save changes',
    editTitle: 'Edit Cyber Amber',
    fieldTitle: 'Title',
    fieldCategory: 'Category',
    fieldZones: 'Themed Zones (click to toggle)',
    fieldTags: 'Tags (space or comma separated, up to 10)',
    fieldCaption: 'Caption (optional, max 120 chars)',
    indexnowSync: 'Push all to IndexNow',
    recomputeScores: 'Recompute 7d hot scores',
    loading: 'Loading…',
    changeAvatar: 'Change avatar',
    saveName: 'Save name',
    approve: 'Approve',
    reject: 'Reject & delete',
    featured: 'Featured',
    setFeatured: 'Feature',
    hide: 'Hide',
    restore: 'Restore',
    takedown: 'Move to Trash',
    exportBackup: 'Download sanitized metadata backup JSON',
  },
  ja: {
    loginLead: 'ログインしてマイアンバーとアイコンを管理。管理者は審査機能も利用できます。',
    email: 'メールアドレス',
    password: 'パスワード',
    loginBtn: 'ログイン',
    backLink: '← サイバーアンバーへ戻る',
    backShort: '← ツールへ戻る',
    logout: 'ログアウト',
    groupPersonal: 'マイスペース',
    groupMod: 'モデレーション',
    groupSystem: 'システム',
    navMine: 'マイアンバー',
    navProfile: 'アカウント・アイコン',
    navPending: '審査待ち',
    navAmbers: '作品管理',
    navZones: '特集ゾーン',
    navComments: 'コメント管理',
    navReports: '著作権・報告',
    navBugs: '不具合報告',
    navUsers: 'ユーザー権限',
    navMessages: 'メッセージ・お知らせ',
    navSecurity: '安全・ゴミ箱',
    navLogs: 'エラーログ',
    navOverview: '概要・バックアップ',
    roles: { superadmin: '特権管理者', admin: '管理者', trusted: '一般ユーザー', user: '一般ユーザー' },
    status: {
      pending: '審査中',
      approved: '公開中',
      rejected: '却下',
      hidden: '非公開',
      removed: '削除済',
      active: '公開中',
      draft: '下書き',
      archived: 'アーカイブ',
    },
    tabs: {
      mine: ['マイアンバー', '投稿した作品の審査状況と管理'],
      profile: ['アカウント・アイコン', 'アイコン画像と表示名を変更'],
      pending: ['審査待ち', '新規投稿は非公開ストレージに一時保存され、承認後に公開されます'],
      ambers: ['作品管理', '厳選・非表示・復元・30日間ゴミ箱への移動を管理'],
      zones: ['特集ゾーン', '特権管理者専用の特集ページとバージョン履歴・ロールバック管理'],
      comments: ['コメント管理', '最新コメントの確認と削除'],
      reports: ['著作権・報告', '著作権や違反報告への対応'],
      bugs: ['不具合報告', 'フローティング島から届いた報告と提案'],
      users: ['ユーザー権限', 'アカウント管理（特権管理者は管理者の任免が可能）'],
      messages: ['メッセージ・お知らせ', 'ユーザーへの個別通知と特権管理者による全体お知らせ管理'],
      security: ['安全・ゴミ箱', '任意 TOTP 2FA、全端末ログアウト、R2 自動バックアップ、30日間ゴミ箱'],
      logs: ['エラーログ', 'バックエンド5xx・フロントエンド例外・変換エラーの永続ログ'],
      overview: ['概要・バックアップ', '統計・監査ログ・安全なメタデータバックアップ'],
    },
    all: 'すべて',
    searchPh: 'タイトルまたは BV を検索…',
    view: '見る',
    edit: '編集',
    del: '削除',
    cancel: 'キャンセル',
    save: '変更を保存',
    editTitle: 'サイバーアンバーを編集',
    fieldTitle: 'タイトル',
    fieldCategory: 'カテゴリ',
    fieldZones: '特集ゾーン（クリックで切替）',
    fieldTags: 'タグ（スペースまたはカンマ区切り・最大10個）',
    fieldCaption: '紹介コメント（任意・120文字以内）',
    indexnowSync: 'IndexNow へ一括送信',
    recomputeScores: '週間スコアを再計算',
    loading: '読み込み中…',
    changeAvatar: 'アイコン変更',
    saveName: '名前を保存',
    approve: '承認して公開',
    reject: '却下して削除',
    featured: '厳選中',
    setFeatured: '厳選にする',
    hide: '非表示',
    restore: '再公開',
    takedown: 'ゴミ箱へ',
    exportBackup: '安全なメタデータバックアップ JSON を取得',
  },
}

let lang = 'zh'
function detectLang() {
  const q = new URLSearchParams(location.search).get('lang')
  if (q === 'en' || q === 'ja' || q === 'zh') return q
  try {
    const saved = localStorage.getItem('alicebyte-console-lang')
    if (saved === 'en' || saved === 'ja' || saved === 'zh') return saved
  } catch {}
  return 'zh'
}
function t() {
  return CONSOLE_I18N[lang] || CONSOLE_I18N.zh
}
function applyLang(next, rerender = false) {
  lang = next === 'en' || next === 'ja' ? next : 'zh'
  document.documentElement.lang = lang === 'en' ? 'en' : lang === 'ja' ? 'ja' : 'zh-CN'
  try {
    localStorage.setItem('alicebyte-console-lang', lang)
  } catch {}
  const dict = t()
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const val = dict[el.dataset.i18n]
    if (typeof val === 'string') el.textContent = val
  })
  const toolHref = lang === 'zh' ? '/products/cyber-amber' : `/${lang}/products/cyber-amber`
  document.getElementById('side-back-link')?.setAttribute('href', toolHref)
  document.getElementById('login-back-link')?.setAttribute('href', toolHref)
  document.querySelectorAll('.lang-switch button').forEach((b) => {
    b.classList.toggle('active', b.dataset.lang === lang)
  })
  if (rerender && currentUser) boot(true)
}
applyLang(detectLang(), false)
document.querySelectorAll('.lang-switch button').forEach((b) => {
  b.addEventListener('click', () => applyLang(b.dataset.lang, true))
})

function statusPill(status) {
  const label = t().status[status] || status
  const cls = STATUS_MAP[status]?.[1] || 'status-hidden'
  return `<span class="status-dot ${cls}">${esc(label)}</span>`
}

function pagerHtml(kind, page, totalPages, total) {
  if (totalPages <= 1) {
    return `<div class="pager"><span>共 ${total} 条</span><span>第 1 / 1 页</span></div>`
  }
  return `<div class="pager">
    <span>共 ${total} 条 · 第 ${page} / ${totalPages} 页</span>
    <div class="actions">
      <button type="button" class="btn" data-page-kind="${kind}" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>上一页</button>
      <button type="button" class="btn" data-page-kind="${kind}" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>下一页</button>
    </div>
  </div>`
}

async function cropImageWebp(file, width, height) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const nw = img.naturalWidth || width
    const nh = img.naturalHeight || height
    const targetRatio = width / height
    const srcRatio = nw / nh
    let sw = nw
    let sh = nh
    let sx = 0
    let sy = 0
    if (srcRatio > targetRatio) {
      sw = nh * targetRatio
      sx = (nw - sw) / 2
    } else {
      sh = nw / targetRatio
      sy = (nh - sh) / 2
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, width, height)
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.88))
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function renderMine() {
  const [{ items }] = await Promise.all([
    req('/api/amber/mine'),
    ensureActiveZonesLoaded(),
  ])
  items.forEach((i) => amberCache.set(i.id, i))
  const dict = t()
  const q = mineQuery.trim().toLowerCase()
  const filtered = items.filter((i) => {
    if (mineFilter !== 'all' && i.status !== mineFilter) return false
    if (q && !String(i.title || '').toLowerCase().includes(q) && !String(i.bvid || '').toLowerCase().includes(q)) {
      return false
    }
    return true
  })

  tabBody.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="seg-group">
          ${[
            ['all', `${dict.all} ${items.length}`],
            ['approved', dict.status.approved],
            ['pending', dict.status.pending],
            ['rejected', dict.status.rejected],
          ]
            .map(
              ([k, label]) =>
                `<button type="button" class="seg-btn ${mineFilter === k ? 'active' : ''}" data-mine-filter="${k}">${esc(label)}</button>`
            )
            .join('')}
        </div>
        <input type="search" id="mine-search" class="search-input" value="${esc(mineQuery)}" placeholder="${esc(dict.searchPh)}" />
      </div>
      ${
        !filtered.length
          ? '<p class="muted">暂无符合条件的赛博琥珀。</p>'
          : `<div>${filtered
              .map(
                (i) => `<div class="amber-row">
                  <div class="amber-row-main">
                    ${
                      i.posterUrl
                        ? `<img class="amber-thumb" src="${esc(i.posterUrl)}" alt="" />`
                        : `<div class="amber-thumb amber-thumb-placeholder">${i.status === 'pending' ? '待审' : 'GIF'}</div>`
                    }
                    <div class="amber-row-text">
                      <strong>${esc(i.title)}</strong>
                      <div class="meta">
                        ${statusPill(i.status)}
                        <span>${esc(catLabel(i.category || 'other'))}</span>
                        ${(i.zoneSlugs || []).map((s) => `<span class="badge-pill">${esc(zoneNameBySlug(s))}</span>`).join('')}
                        <span>${esc(i.bvid)}</span>
                        <span>${fmtBytes(i.gif_bytes)}</span>
                        <span>♥ ${i.like_count}</span>
                        ${i.reject_reason ? `<span>驳回：${esc(i.reject_reason)}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="actions">
                    ${i.status === 'approved' ? `<a class="btn" href="/g/${esc(i.id)}">${esc(dict.view)}</a>` : ''}
                    <button type="button" class="btn" data-act="edit-amber" data-id="${esc(i.id)}">${esc(dict.edit)}</button>
                    <button type="button" class="btn danger" data-act="delete-mine" data-id="${esc(i.id)}">${esc(dict.del)}</button>
                  </div>
                </div>`
              )
              .join('')}</div>`
      }
    </div>`

  tabBody.querySelectorAll('[data-mine-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mineFilter = btn.dataset.mineFilter
      renderMine()
    })
  })
  const searchEl = document.getElementById('mine-search')
  if (searchEl) {
    let composing = false
    let debounceTimer = null
    const trigger = () => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(async () => {
        const pos = searchEl.selectionStart ?? searchEl.value.length
        mineQuery = searchEl.value
        await renderMine()
        const nextEl = document.getElementById('mine-search')
        if (nextEl) {
          nextEl.focus()
          try {
            nextEl.setSelectionRange(pos, pos)
          } catch {}
        }
      }, 260)
    }
    searchEl.addEventListener('compositionstart', () => {
      composing = true
    })
    searchEl.addEventListener('compositionend', () => {
      composing = false
      trigger()
    })
    searchEl.addEventListener('input', () => {
      if (!composing) trigger()
    })
  }
}

async function renderProfile() {
  const initial = esc((currentUser?.displayName || 'A').slice(0, 1).toUpperCase())
  tabBody.innerHTML = `
    <div class="card">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
        <div class="side-avatar" style="width:72px;height:72px;font-size:26px">
          ${currentUser?.avatarUrl ? `<img src="${esc(currentUser.avatarUrl)}" alt="avatar" />` : initial}
        </div>
        <div class="stack" style="gap:6px;flex:1;min-width:220px">
          <div>
            <strong style="font-size:16px">${esc(currentUser?.displayName)}</strong>
            <span class="muted" style="margin-left:8px">#${esc(currentUser?.publicUid)} · ${esc(ROLE_LABELS[currentUser?.role] || '普通用户')}</span>
          </div>
          <div class="muted">${esc(currentUser?.email || '')}</div>
          <div class="actions" style="margin-top:4px">
            <label class="btn primary" style="cursor:pointer;display:inline-flex">
              更换头像
              <input type="file" id="console-avatar-input" accept="image/png,image/jpeg,image/webp" hidden />
            </label>
          </div>
        </div>
      </div>
      <div style="border-top:1px solid var(--rule);padding-top:16px;display:flex;flex-wrap:wrap;align-items:center;gap:10px">
        <input type="text" id="console-name-input" value="${esc(currentUser?.displayName || '')}" maxlength="24" style="max-width:240px" placeholder="修改昵称（2–24 字符）" />
        <button type="button" class="btn primary" id="console-name-save">保存昵称</button>
        <span class="muted" id="console-profile-msg"></span>
      </div>
    </div>`

  const avatarInput = document.getElementById('console-avatar-input')
  const msgEl = document.getElementById('console-profile-msg')
  avatarInput?.addEventListener('change', async () => {
    const file = avatarInput.files?.[0]
    if (!file) return
    msgEl.textContent = '正在处理头像…'
    try {
      const blob = (await cropImageWebp(file, 256, 256)) || file
      const fd = new FormData()
      fd.append('avatar', blob, 'avatar.webp')
      const res = await fetch('/api/auth/avatar', { method: 'POST', credentials: 'same-origin', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '上传失败')
      currentUser = data.user
      await boot(true)
    } catch (err) {
      msgEl.textContent = err.message
    }
  })

  document.getElementById('console-name-save')?.addEventListener('click', async () => {
    const name = document.getElementById('console-name-input')?.value?.trim()
    if (!name) return
    try {
      const data = await req('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: name }),
      })
      currentUser = data.user
      await boot(true)
    } catch (err) {
      msgEl.textContent = err.message
    }
  })
}

async function renderPending() {
  const [{ items }] = await Promise.all([
    req(`${API}/pending`),
    ensureActiveZonesLoaded(),
  ])
  items.forEach((i) => amberCache.set(i.id, i))
  if (!items.length) {
    tabBody.innerHTML = '<div class="card"><p class="muted">当前没有待审核的赛博琥珀。</p></div>'
    return
  }
  tabBody.innerHTML = items
    .map(
      (item) => `
    <article class="card pending-card" data-id="${esc(item.id)}">
      <img src="${API}/staging-media/${esc(item.id)}" alt="${esc(item.title)}" />
      <div class="stack">
        <div>
          <strong style="font-size:15px">${esc(item.title)}</strong>
          ${item.caption ? `<p class="muted" style="margin:6px 0">${esc(item.caption)}</p>` : ''}
          <div class="meta" style="margin-top:6px">
            <span>分类：${esc(catLabel(item.category || 'other'))}</span>
            ${(item.zoneSlugs || []).map((s) => `<span class="badge-pill">专题：${esc(zoneNameBySlug(s))}</span>`).join('')}
            <span>标签：${esc(item.tags_json)}</span>
            <span>作者：${esc(item.author_name)} #${esc(item.author_uid)}</span>
            <span>${esc(item.width)}×${esc(item.height)} · ${esc(item.frame_count)}帧 · ${fmtBytes(item.gif_bytes)}</span>
            <a href="https://www.bilibili.com/video/${esc(item.bvid)}?p=${esc(item.bili_page)}&t=${Math.floor(item.start_sec)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">核验原片 ${esc(item.bvid)} ↗</a>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn" data-act="edit-amber" data-id="${esc(item.id)}">${esc(t().edit)}</button>
          <button type="button" class="btn ok" data-act="approve" data-id="${esc(item.id)}">通过发布</button>
          <button type="button" class="btn danger" data-act="reject" data-id="${esc(item.id)}">驳回并删文件</button>
        </div>
      </div>
    </article>`
    )
    .join('')
}

async function renderAmbers() {
  const [{ items, mediaBase, page, total, totalPages }] = await Promise.all([
    req(`${API}/ambers?page=${amberPage}&limit=40`),
    ensureActiveZonesLoaded(),
  ])
  items.forEach((i) => amberCache.set(i.id, i))
  const dict = t()
  const base = String(mediaBase || '/api/media').replace(/\/+$/, '')
  const q = amberQuery.trim().toLowerCase()
  const filtered = items.filter((i) => {
    if (amberFilter !== 'all' && i.status !== amberFilter) return false
    if (
      q &&
      !String(i.title || '').toLowerCase().includes(q) &&
      !String(i.bvid || '').toLowerCase().includes(q) &&
      !String(i.id || '').toLowerCase().includes(q)
    ) {
      return false
    }
    return true
  })

  tabBody.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="seg-group">
          ${[
            ['all', `本页 ${items.length}`],
            ['approved', '已陈列'],
            ['hidden', '已隐藏'],
            ['removed', '已下架'],
          ]
            .map(
              ([k, label]) =>
                `<button type="button" class="seg-btn ${amberFilter === k ? 'active' : ''}" data-amber-filter="${k}">${label}</button>`
            )
            .join('')}
        </div>
        <input type="search" id="amber-search" class="search-input" value="${esc(amberQuery)}" placeholder="搜索标题、ID 或 BV 号…" />
      </div>
      ${
        !filtered.length
          ? '<p class="muted">暂无匹配的琥珀记录。</p>'
          : `<div>${filtered
              .map((i) => {
                const featured = Number(i.boost_factor || 1) >= 1.5
                const poster = i.public_poster_key ? `${base}/${i.public_poster_key}` : null
                return `<div class="amber-row">
                  <div class="amber-row-main">
                    ${
                      poster
                        ? `<img class="amber-thumb" src="${esc(poster)}" alt="" />`
                        : '<div class="amber-thumb amber-thumb-placeholder">—</div>'
                    }
                    <div class="amber-row-text">
                      <strong>${esc(i.title)}</strong>
                      <div class="meta">
                        ${statusPill(i.status)}
                        <span>${esc(catLabel(i.category || 'other'))}</span>
                        ${(i.zoneSlugs || []).map((s) => `<span class="badge-pill">${esc(zoneNameBySlug(s))}</span>`).join('')}
                        <span>${esc(i.author_name)}</span>
                        <span>${esc(i.bvid)}</span>
                        <span>♥ ${i.like_count} · 👁 ${i.raw_impressions}</span>
                      </div>
                    </div>
                  </div>
                  <div class="actions">
                    ${
                      i.status !== 'removed'
                        ? `<button type="button" class="btn" data-act="edit-amber" data-id="${esc(i.id)}">${esc(dict.edit)}</button>`
                        : ''
                    }
                    ${
                      i.status === 'approved'
                        ? `<button type="button" class="btn ${featured ? 'primary' : ''}" data-act="toggle-feature" data-id="${esc(i.id)}" data-boost="${featured ? '1' : '2'}">${featured ? esc(dict.featured) : esc(dict.setFeatured)}</button>
                           <button type="button" class="btn" data-act="toggle-hide" data-id="${esc(i.id)}" data-hidden="1">${esc(dict.hide)}</button>
                           <button type="button" class="btn danger" data-act="takedown" data-id="${esc(i.id)}">${esc(dict.takedown)}</button>`
                        : i.status === 'hidden'
                          ? `<button type="button" class="btn ok" data-act="toggle-hide" data-id="${esc(i.id)}" data-hidden="0">${esc(dict.restore)}</button>
                             <button type="button" class="btn danger" data-act="takedown" data-id="${esc(i.id)}">${esc(dict.takedown)}</button>`
                          : i.deleted_at && currentUser?.role === 'superadmin'
                            ? `<button type="button" class="btn ok" data-act="restore-trash" data-id="${esc(i.id)}">从回收站还原</button>`
                            : ''
                    }
                  </div>
                </div>`
              })
              .join('')}</div>`
      }
      ${pagerHtml('ambers', page || amberPage, totalPages || 1, total ?? items.length)}
    </div>`

  tabBody.querySelectorAll('[data-amber-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      amberFilter = btn.dataset.amberFilter
      renderAmbers()
    })
  })
  const searchEl = document.getElementById('amber-search')
  if (searchEl) {
    let composing = false
    let debounceTimer = null
    const trigger = () => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(async () => {
        const pos = searchEl.selectionStart ?? searchEl.value.length
        amberQuery = searchEl.value
        await renderAmbers()
        const nextEl = document.getElementById('amber-search')
        if (nextEl) {
          nextEl.focus()
          try {
            nextEl.setSelectionRange(pos, pos)
          } catch {}
        }
      }, 260)
    }
    searchEl.addEventListener('compositionstart', () => {
      composing = true
    })
    searchEl.addEventListener('compositionend', () => {
      composing = false
      trigger()
    })
    searchEl.addEventListener('input', () => {
      if (!composing) trigger()
    })
  }
}

async function renderZones() {
  const { items } = await req(`${API}/zones`)
  zoneCache.clear()
  items.forEach((z) => zoneCache.set(z.id, z))
  activeZonesList = items.filter((z) => z.status === 'active')

  tabBody.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="muted">专题展示在陈列页下方；同名标签自动聚合，也可直接点「编排作品」勾选收录与置顶。</div>
        <button type="button" class="btn primary" data-act="new-zone">+ 新建专题</button>
      </div>
      ${
        !items.length
          ? '<p class="muted">暂未创建专题，点击右上角「+ 新建专题」即可开始。</p>'
          : items
              .map((z) => {
                const bg = z.accentHex || '#566fe0'
                const coverEl = z.coverUrl
                  ? `<img class="zone-cover-thumb" src="${esc(z.coverUrl)}" alt="${esc(z.nameZh)}" />`
                  : `<div class="zone-cover-thumb" style="background:linear-gradient(135deg, ${esc(bg)}, color-mix(in srgb, ${esc(bg)} 62%, #0e1628))">${esc(z.nameZh.slice(0, 2))}</div>`
                return `<div class="amber-row">
                  <div class="amber-row-main">
                    ${coverEl}
                    <div class="amber-row-text">
                      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
                        <strong>${esc(z.nameZh)}</strong>
                        <span class="badge-pill neutral">/z/${esc(z.slug)}</span>
                        ${z.isPinned ? `<span class="badge-pill">榜单置顶</span>` : ''}
                        <span class="badge-pill">v${esc(z.currentRev)}</span>
                        ${statusPill(z.status)}
                        ${z.baseCategory ? `<span class="badge-pill neutral">联动·${esc(catLabel(z.baseCategory))}</span>` : ''}
                      </div>
                      ${z.taglineZh ? `<div class="muted">${esc(z.taglineZh)}</div>` : ''}
                      <div class="meta">
                        <span>已收录 ${z.amberCount} 枚</span>
                        <span>近 7 日热度 ${z.heatDisplay ?? Math.round(z.heatScore || 0)}</span>
                        ${z.effectiveMatchTags?.length ? `<span>聚合标签：${z.effectiveMatchTags.slice(0, 5).map((x) => `#${esc(x)}`).join(' ')}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="actions">
                    <a class="btn" href="/products/cyber-amber/gallery?zone=${encodeURIComponent(z.slug)}" target="_blank" rel="noopener noreferrer">查看</a>
                    <button type="button" class="btn primary" data-act="curate-zone" data-id="${esc(z.id)}">编排作品</button>
                    <label class="btn" style="cursor:pointer">
                      换封面
                      <input type="file" data-zone-cover="${esc(z.id)}" accept="image/png,image/jpeg,image/webp" hidden />
                    </label>
                    <button type="button" class="btn" data-act="edit-zone" data-id="${esc(z.id)}">设置</button>
                    <button type="button" class="btn" data-act="zone-revisions" data-id="${esc(z.id)}">回滚</button>
                    ${
                      z.status !== 'archived'
                        ? `<button type="button" class="btn danger" data-act="archive-zone" data-id="${esc(z.id)}">归档</button>`
                        : `<button type="button" class="btn ok" data-act="activate-zone" data-id="${esc(z.id)}">开放</button>`
                    }
                  </div>
                </div>`
              })
              .join('')
      }
    </div>`

  tabBody.querySelectorAll('input[data-zone-cover]').forEach((input) => {
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      const zoneId = input.dataset.zoneCover
      if (!file || !zoneId) return
      try {
        const blob = (await cropImageWebp(file, 480, 300)) || file
        const fd = new FormData()
        fd.append('cover', blob, 'cover.webp')
        await req(`${API}/zones/${encodeURIComponent(zoneId)}/cover`, { method: 'POST', body: fd })
        await renderZones()
      } catch (err) {
        alert(err.message)
      }
    })
  })
}

async function renderSecurity() {
  const [sec, trash] = await Promise.all([req(`${API}/security/status`), req(`${API}/trash`)])
  const nowSec = Math.floor(Date.now() / 1000)

  tabBody.innerHTML = `
    <div class="stats-grid">
      <div class="stat"><span class="muted">可选 TOTP 2FA</span><b>${sec.mfaEnabled ? '已开启' : '未开启'}</b></div>
      <div class="stat"><span class="muted">Sudo 提权窗</span><b>${sec.sudoActive ? `${Math.max(1, Math.ceil((sec.sudoUntil - nowSec) / 60))} 分钟` : '需复核'}</b></div>
      <div class="stat"><span class="muted">在线设备数</span><b>${sec.sessions.length}</b></div>
      <div class="stat"><span class="muted">30 天回收站</span><b>${sec.trashCount}</b></div>
    </div>

    <div class="card">
      <div class="toolbar">
        <div>
          <strong>双因素认证（TOTP · 兼容 Bitwarden / Apple 密码）</strong>
          <div class="muted">默认保持低摩擦密码登录；开启后每次超管登录与高危提权需输入 6 位动态码，附带 10 个一次性恢复码。</div>
        </div>
        <div class="actions">
          ${
            sec.mfaEnabled
              ? `<span class="badge-pill">恢复码剩余 ${sec.recoveryRemaining} / 10</span>
                 <button type="button" class="btn danger" data-act="mfa-disable">关闭 2FA</button>`
              : `<button type="button" class="btn primary" data-act="mfa-start">启用 TOTP 2FA</button>`
          }
        </div>
      </div>

      ${
        mfaSetupState
          ? `<div class="stack" style="padding-top:12px;border-top:1px solid var(--rule)">
              <div class="muted">1. 在 Bitwarden（或任意验证器）中新建 TOTP，填入下方 Base32 密钥或复制 otpauth URI：</div>
              <div class="mono-box"><strong>密钥：</strong>${esc(mfaSetupState.secret)}</div>
              <div class="mono-box">${esc(mfaSetupState.otpauthUri)}</div>
              <div class="actions">
                <button type="button" class="btn" data-act="copy-totp-uri">复制 otpauth URI</button>
              </div>
              <div class="muted">2. 输入验证器当前显示的 6 位数字完成绑定：</div>
              <div class="actions">
                <input type="text" id="mfa-confirm-code" placeholder="6 位动态码" maxlength="8" style="width:160px" />
                <button type="button" class="btn primary" data-act="mfa-confirm">确认启用 2FA</button>
                <button type="button" class="btn" data-act="mfa-cancel">取消</button>
              </div>
            </div>`
          : ''
      }

      ${
        latestRecoveryCodes
          ? `<div class="stack" style="padding-top:12px;border-top:1px solid var(--rule)">
              <strong style="color:var(--ok)">2FA 已开启！请立即将以下 10 个一次性恢复码保存到 Bitwarden（关闭页面后不再明文展示）：</strong>
              <div class="code-grid">${latestRecoveryCodes.map((c) => `<div class="code-chip">${esc(c)}</div>`).join('')}</div>
              <div class="actions">
                <button type="button" class="btn primary" data-act="copy-recovery-codes">一键复制全部恢复码</button>
                <button type="button" class="btn" data-act="dismiss-recovery-codes">我已妥善保存</button>
              </div>
            </div>`
          : ''
      }
    </div>

    <div class="card">
      <div class="toolbar">
        <div>
          <strong>活跃会话与紧急止损</strong>
          <div class="muted">超管会话固定 30 分钟访问刷新、24 小时绝对过期，新 IP 登录自动向 ${esc(currentUser?.email || '')} 发送安全提醒。</div>
        </div>
        <button type="button" class="btn danger" data-act="revoke-all-sessions">踢出全部设备（紧急止损）</button>
      </div>
      <table>
        <thead><tr><th>设备 / UA</th><th>IP 提示</th><th>登录时间</th><th>状态</th></tr></thead>
        <tbody>${sec.sessions
          .map(
            (s) => `<tr>
            <td style="max-width:340px;word-break:break-word">${esc(s.user_agent || '未知客户端')}</td>
            <td class="muted">${esc(s.ip_hint || '-')}</td>
            <td class="muted">${esc(fmtDateTime(s.created_at))}</td>
            <td>${s.id === sec.currentSessionId ? '<span class="badge-pill">当前设备</span>' : '<span class="muted">在线</span>'}</td>
          </tr>`
          )
          .join('')}</tbody>
      </table>
    </div>

    <div class="card">
      <div class="toolbar">
        <div>
          <strong>每日 R2 私有冷备份快照（保留 30 天）</strong>
          <div class="muted">每日自动将核心表按 NDJSON 流式归档至私有暂存桶 backups/，与主库故障隔离。</div>
        </div>
        <button type="button" class="btn primary" data-act="run-cold-backup">立即生成今日快照</button>
      </div>
      ${
        !sec.backups.length
          ? '<p class="muted">尚未生成 R2 冷备份快照，可点击右侧按钮立即生成。</p>'
          : `<table>
              <thead><tr><th>对象路径</th><th>体积</th><th>写入时间</th></tr></thead>
              <tbody>${sec.backups
                .map(
                  (b) => `<tr>
                  <td style="font-family:ui-monospace,monospace;font-size:12.5px">${esc(b.key)}</td>
                  <td class="muted">${fmtBytes(b.size)}</td>
                  <td class="muted">${esc(fmtDateTime(b.uploaded))}</td>
                </tr>`
                )
                .join('')}</tbody>
            </table>`
      }
    </div>

    <div class="card">
      <div>
        <strong>30 天下架回收站</strong>
        <div class="muted">前台下架会立即从公开桶移除并清除 CDN 缓存，同时保留私有回收副本 30 天，支持误操作或被盗后一键还原。</div>
      </div>
      ${
        !trash.items.length
          ? '<p class="muted">回收站为空。</p>'
          : `<div>${trash.items
              .map((item) => {
                const daysLeft = Math.max(
                  0,
                  Math.ceil((item.deleted_at + 30 * 86400 - nowSec) / 86400)
                )
                return `<div class="amber-row">
                  <div class="amber-row-text">
                    <strong>${esc(item.title)}</strong>
                    <div class="meta">
                      <span>ID: ${esc(item.id)}</span>
                      <span>${esc(catLabel(item.category || 'other'))}</span>
                      <span>${esc(item.bvid)}</span>
                      <span>作者：${esc(item.author_name)} #${esc(item.author_uid)}</span>
                      <span>原因：${esc(item.reject_reason || '-')}</span>
                      <span>剩余 ${daysLeft} 天自动清理</span>
                    </div>
                  </div>
                  <div class="actions">
                    <button type="button" class="btn ok" data-act="restore-trash" data-id="${esc(item.id)}">一键还原上架</button>
                  </div>
                </div>`
              })
              .join('')}</div>`
      }
    </div>`
}

async function renderComments() {
  const { items } = await req(`${API}/comments`)
  if (!items.length) {
    tabBody.innerHTML = '<div class="card"><p class="muted">暂无评论。</p></div>'
    return
  }
  tabBody.innerHTML = `<div class="card"><table>
    <thead><tr><th>作品</th><th>评论内容</th><th>作者</th><th>操作</th></tr></thead>
    <tbody>${items
      .map(
        (c) => `<tr>
        <td>${esc(c.amber_title)}</td>
        <td style="max-width:340px;white-space:pre-wrap">${esc(c.body)}</td>
        <td>${esc(c.author_name)} #${esc(c.author_uid)}</td>
        <td><div class="actions"><button type="button" class="btn danger" data-act="delete-comment" data-id="${esc(c.id)}" data-amber="${esc(c.amber_id)}">删除</button></div></td>
      </tr>`
      )
      .join('')}</tbody></table></div>`
}

async function renderReports() {
  const { items } = await req(`${API}/reports`)
  if (!items.length) {
    tabBody.innerHTML = '<div class="card"><p class="muted">暂无版权或违规举报。</p></div>'
    return
  }
  tabBody.innerHTML = items
    .map(
      (r) => `<article class="card">
      <strong>[${esc(r.reason)}] ${esc(r.amber_title)} (${esc(r.bvid)}) — ${esc(r.status)}</strong>
      <p style="margin:0">${esc(r.detail || '无补充说明')}</p>
      <div class="meta"><span>联系：${esc(r.contact || '未留')}</span></div>
      ${
        r.status === 'open'
          ? `<div class="actions">
              <button type="button" class="btn danger" data-act="takedown" data-id="${esc(r.amber_id)}">下架并移入回收站</button>
              <button type="button" class="btn" data-act="dismiss-report" data-id="${esc(r.id)}">标记忽略</button>
            </div>`
          : ''
      }
    </article>`
    )
    .join('')
}

async function renderBugs() {
  const { items } = await req(`${API}/feedback`)
  const filtered = items.filter((b) => bugFilter === 'all' || b.status === bugFilter)
  const catNames = { bug: '功能异常', slice: '切片失败', suggestion: '体验建议', other: '其他' }
  const stNames = { open: '待处理', resolved: '已处理', dismissed: '已忽略' }

  tabBody.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="seg-group">
          ${[
            ['all', `全部 ${items.length}`],
            ['open', `待处理 ${items.filter((x) => x.status === 'open').length}`],
            ['resolved', '已处理'],
            ['dismissed', '已忽略'],
          ]
            .map(
              ([k, label]) =>
                `<button type="button" class="seg-btn ${bugFilter === k ? 'active' : ''}" data-bug-filter="${k}">${esc(label)}</button>`
            )
            .join('')}
        </div>
      </div>
      ${
        !filtered.length
          ? '<p class="muted">暂无符合条件的 Bug 反馈记录（所有记录均永久保留在 D1）。</p>'
          : filtered
              .map((b) => {
                let diag = {}
                try {
                  diag = JSON.parse(b.diagnostics_json || '{}')
                } catch {}
                const chips = [
                  diag.bridge ? `桥接: ${diag.bridge}` : '',
                  typeof diag.crossOriginIsolated === 'boolean'
                    ? `COI: ${diag.crossOriginIsolated ? 'on' : 'off'}`
                    : '',
                  typeof diag.sharedArrayBuffer === 'boolean'
                    ? `SAB: ${diag.sharedArrayBuffer ? 'on' : 'off'}`
                    : '',
                  diag.viewport ? `视口: ${diag.viewport}` : '',
                  diag.cores ? `核心: ${diag.cores}` : '',
                  diag.memoryGB ? `内存: ${diag.memoryGB}GB` : '',
                  diag.lang ? `语言: ${diag.lang}` : '',
                ].filter(Boolean)
                const recentErrs = Array.isArray(diag.recentErrors) ? diag.recentErrors : []
                return `<article style="padding:14px 0;border-top:1px solid var(--rule);display:grid;gap:8px">
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">
                    <strong>[${esc(catNames[b.category] || b.category)}] ${esc(b.page_path || '/')} · ${esc(stNames[b.status] || b.status)}</strong>
                    <span class="muted">${esc(fmtDateTime(b.created_at))}</span>
                  </div>
                  <p style="white-space:pre-wrap;margin:0">${esc(b.detail)}</p>
                  <div class="meta">
                    <span>提交者：${b.reporter_name ? `${esc(b.reporter_name)} #${esc(b.reporter_uid)}` : '访客'}</span>
                    <span>联系：${esc(b.contact || '未留')}</span>
                    ${chips.map((c) => `<span>${esc(c)}</span>`).join('')}
                  </div>
                  ${
                    diag.ua || recentErrs.length
                      ? `<details style="font-size:12px;color:var(--muted)">
                          <summary style="cursor:pointer">诊断详情${recentErrs.length ? `（附 ${recentErrs.length} 条近期错误）` : ''}</summary>
                          ${diag.ua ? `<div style="margin-top:6px;word-break:break-all">UA: ${esc(diag.ua)}</div>` : ''}
                          ${recentErrs.length ? `<pre style="margin:6px 0 0;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--ink) 5%,transparent);overflow-x:auto;font-size:11.5px">${esc(recentErrs.join('\n'))}</pre>` : ''}
                        </details>`
                      : ''
                  }
                  ${
                    b.status === 'open'
                      ? `<div class="actions">
                          <button type="button" class="btn ok" data-act="resolve-bug" data-id="${esc(b.id)}">标记已处理</button>
                          <button type="button" class="btn" data-act="dismiss-bug" data-id="${esc(b.id)}">忽略</button>
                        </div>`
                      : ''
                  }
                </article>`
              })
              .join('')
      }
    </div>`

  tabBody.querySelectorAll('[data-bug-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      bugFilter = btn.dataset.bugFilter
      renderBugs()
    })
  })
}

async function renderLogs() {
  const params = new URLSearchParams({ page: String(logsPage), limit: '40' })
  if (logSourceFilter !== 'all') params.set('source', logSourceFilter)
  const { items, page, total, totalPages } = await req(`${API}/logs?${params.toString()}`)
  const srcNames = { api: '后端 API', client: '前端运行时', slice: '切片失败', encode: 'GIF 编码' }

  tabBody.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="seg-group">
          ${[
            ['all', '全部'],
            ['api', '后端 API'],
            ['client', '前端运行时'],
            ['slice', '切片失败'],
            ['encode', 'GIF 编码'],
          ]
            .map(
              ([k, label]) =>
                `<button type="button" class="seg-btn ${logSourceFilter === k ? 'active' : ''}" data-log-source="${k}">${esc(label)}</button>`
            )
            .join('')}
        </div>
        <div class="actions">
          <button type="button" class="btn" data-act="prune-logs">清理 30 天前</button>
        </div>
      </div>
      ${
        !items.length
          ? '<p class="muted">暂无异常日志，系统运行健康。</p>'
          : items
              .map(
                (l) => `<article style="padding:12px 0;border-top:1px solid var(--rule);display:grid;gap:6px">
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">
                    <div>
                      <strong style="color:var(--danger)">[${esc(srcNames[l.source] || l.source)}]</strong>
                      <span style="margin-left:6px;font-family:ui-monospace,monospace;font-size:12px">${esc(l.method || '')} ${esc(l.route || '')}${l.status_code ? ` (${l.status_code})` : ''}${l.code ? ` · ${esc(l.code)}` : ''}</span>
                    </div>
                    <span class="muted">${esc(fmtDateTime(l.created_at))}</span>
                  </div>
                  <p style="margin:0;white-space:pre-wrap;word-break:break-word">${esc(l.message)}</p>
                  <div class="meta">
                    ${l.user_name ? `<span>用户：${esc(l.user_name)} #${esc(l.user_uid)}</span>` : '<span>访客 / 系统</span>'}
                  </div>
                  ${
                    l.stack || (l.context_json && l.context_json !== '{}')
                      ? `<details style="font-size:12px;color:var(--muted)">
                          <summary style="cursor:pointer">堆栈与上下文</summary>
                          ${l.stack ? `<pre style="margin:6px 0 0;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--ink) 5%,transparent);overflow-x:auto;font-size:11.5px;white-space:pre-wrap">${esc(l.stack)}</pre>` : ''}
                          ${l.context_json && l.context_json !== '{}' ? `<pre style="margin:6px 0 0;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--ink) 5%,transparent);overflow-x:auto;font-size:11.5px;white-space:pre-wrap">${esc(l.context_json)}</pre>` : ''}
                        </details>`
                      : ''
                  }
                </article>`
              )
              .join('')
      }
      ${pagerHtml('logs', page || logsPage, totalPages || 1, total ?? items.length)}
    </div>`

  tabBody.querySelectorAll('[data-log-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      logSourceFilter = btn.dataset.logSource
      logsPage = 1
      renderLogs()
    })
  })
}

async function renderUsers() {
  const { items, page, total, totalPages } = await req(
    `${API}/users?page=${usersPage}&limit=40`
  )
  const isSuper = currentUser?.role === 'superadmin'
  tabBody.innerHTML = `
    <div class="card">
      <div class="meta" style="padding-bottom:8px;border-bottom:1px solid var(--rule)">
        <span><strong>普通用户</strong>：每日默认 10 次投稿（审后陈列）、评论、标签点赞、管理自己作品</span>
        <span><strong>管理员</strong>：内容审核、琥珀精选/隐藏/移入回收站、专题作品编排、举报/Bug 处理、停用普通用户与基础额度调整（0–50/天）</span>
        <span><strong>超级管理员</strong>：底层安全（2FA/Sudo/全设备吊销/冷备份/30天回收站清理）、专题创建与版本回滚、任免管理员、高额配额（最高 500/天）、系统日志与 IndexNow</span>
      </div>
      <table>
    <thead><tr><th>用户</th><th>邮箱</th><th>角色</th><th>今日投稿 / 日额</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${items
      .map(
        (u) => `<tr>
        <td><strong>${esc(u.display_name)}</strong> <span class="muted">#${esc(u.public_uid)}</span></td>
        <td class="muted">${esc(u.email)}</td>
        <td>${esc(ROLE_LABELS[u.role] || '普通用户')}</td>
        <td class="muted">${
          u.role === 'superadmin'
            ? `${Number(u.today_upload_count || 0)} / 不限`
            : `${Number(u.today_upload_count || 0)} / ${Number(u.daily_upload_limit ?? 10)}`
        }</td>
        <td>${esc(u.status)}</td>
        <td><div class="actions">
          <button type="button" class="btn" data-act="message-user" data-uid="${esc(u.public_uid)}" data-name="${esc(u.display_name)}">发消息</button>
          ${
            u.role === 'superadmin'
              ? '<span class="muted">受保护</span>'
              : u.role === 'admin' && !isSuper
                ? '<span class="muted">管理员</span>'
                : `<button type="button" class="btn" data-act="edit-quota" data-id="${esc(u.id)}" data-quota="${esc(u.daily_upload_limit ?? 10)}" data-name="${esc(u.display_name)}">调额度</button>
                  ${
                    isSuper
                      ? `<button type="button" class="btn primary" data-act="toggle-admin" data-id="${esc(u.id)}" data-role="${esc(u.role)}">${u.role === 'admin' ? '撤销管理员' : '设为管理员'}</button>`
                      : ''
                  }
                  <button type="button" class="btn danger" data-act="toggle-suspend" data-id="${esc(u.id)}" data-status="${esc(u.status)}">${u.status === 'suspended' ? '恢复账号' : '停用账号'}</button>`
          }
        </div></td>
      </tr>`
      )
      .join('')}</tbody></table>
      ${pagerHtml('users', page || usersPage, totalPages || 1, total ?? items.length)}
    </div>`
}

let prefillMessageUid = ''
let prefillMessageName = ''

function safeConsoleHref(raw) {
  const s = String(raw || '').trim()
  if (!s || /[\u0000-\u001f\u007f\s"'<>`\\]/.test(s)) return ''
  if (s.startsWith('/') && !s.startsWith('//')) return s
  try {
    const u = new URL(s)
    if (u.protocol === 'https:') return u.href
  } catch {}
  return ''
}

async function renderMessages() {
  const isSuper = currentUser?.role === 'superadmin'
  const [msgRes, annRes] = await Promise.all([
    req(`${API}/messages?limit=30`),
    isSuper ? req(`${API}/announcements`) : Promise.resolve({ items: [] }),
  ])
  const sentItems = msgRes.items || []
  const annItems = annRes.items || []
  const LEVEL_LABEL = { info: '常规信息', notice: '重要提醒', warning: '维护/警示' }

  const superAnnouncementSection = isSuper
    ? `<div class="card">
        <div class="card-head">
          <h3>发布全站公告（仅超级管理员）</h3>
        </div>
        <p class="muted" style="margin:0 0 12px">公告会以极简可关闭横幅展示在赛博琥珀顶部（游客与登录用户均可见），并动态同步到登录用户顶部通知铃铛（零数据库扇出写入）。</p>
        <form id="ann-create-form" class="stack">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
            <label>
              <span>公告标题（1–60 字）</span>
              <input type="text" name="title" required maxlength="60" placeholder="例如：赛博琥珀扩展 v1.0.5 上线" />
            </label>
            <label>
              <span>公告级别</span>
              <select name="level">
                <option value="info">常规信息（蓝）</option>
                <option value="notice">重要提醒（琥珀金）</option>
                <option value="warning">维护 / 警示（红）</option>
              </select>
            </label>
            <label>
              <span>有效时长（小时，留空为长期）</span>
              <input type="number" name="expiresInHours" min="1" max="8760" placeholder="例如 72（3 天）" />
            </label>
          </div>
          <label>
            <span>公告正文（1–500 字）</span>
            <textarea name="body" required rows="3" maxlength="500" placeholder="输入简明清晰的公告说明…"></textarea>
          </label>
          <label>
            <span>可选跳转链接（仅支持 / 站内路径或 https://）</span>
            <input type="text" name="linkUrl" maxlength="320" placeholder="/products/cyber-amber/gallery 或 https://..." />
          </label>
          <p class="err" id="ann-form-error"></p>
          <div class="actions">
            <button type="submit" class="btn primary">发布全站公告</button>
          </div>
        </form>
      </div>
      <div class="card">
        <div class="card-head"><h3>全站公告列表（${annItems.length}）</h3></div>
        ${
          !annItems.length
            ? '<p class="muted">暂无公告记录。</p>'
            : `<table>
                <thead><tr><th>状态</th><th>级别</th><th>标题与内容</th><th>有效期</th><th>操作</th></tr></thead>
                <tbody>${annItems
                  .map((a) => {
                    const href = safeConsoleHref(a.link_url)
                    const nowSec = Math.floor(Date.now() / 1000)
                    const isExpired = Boolean(a.expires_at && a.expires_at <= nowSec)
                    const expStr = a.expires_at
                      ? `${fmtDateTime(a.expires_at)}${isExpired ? '（已过期）' : ''}`
                      : '长期有效'
                    return `<tr>
                      <td>${isExpired && a.status === 'active' ? '<span class="status-dot status-hidden">已过期</span>' : statusPill(a.status)}</td>
                      <td>${esc(LEVEL_LABEL[a.level] || a.level)}</td>
                      <td>
                        <strong>${esc(a.title)}</strong>
                        <div class="muted" style="margin-top:3px;white-space:pre-wrap">${esc(a.body)}</div>
                        ${href ? `<div style="margin-top:4px"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(href)}</a></div>` : ''}
                      </td>
                      <td class="muted">${esc(expStr)}</td>
                      <td><div class="actions">
                        ${
                          a.status === 'active'
                            ? `<button type="button" class="btn danger" data-act="toggle-announcement" data-id="${esc(a.id)}" data-status="archived">下线撤回</button>`
                            : `<button type="button" class="btn ok" data-act="toggle-announcement" data-id="${esc(a.id)}" data-status="active">重新启用</button>`
                        }
                      </div></td>
                    </tr>`
                  })
                  .join('')}</tbody>
              </table>`
        }
      </div>`
    : ''

  tabBody.innerHTML = `
    ${superAnnouncementSection}
    <div class="card">
      <div class="card-head">
        <h3>向指定用户发送站内消息</h3>
      </div>
      <p class="muted" style="margin:0 0 12px">管理员与超级管理员均可发送，消息会直接送达收件人顶部通知铃铛并记入审计日志。${prefillMessageName ? `当前目标：${esc(prefillMessageName)} (#${esc(prefillMessageUid)})` : ''}</p>
      <form id="msg-send-form" class="stack">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
          <label>
            <span>目标用户 UID（纯数字）</span>
            <input type="number" name="publicUid" required min="1" value="${esc(prefillMessageUid)}" placeholder="例如 10002" />
          </label>
          <label>
            <span>消息标题（1–60 字）</span>
            <input type="text" name="title" required maxlength="60" placeholder="例如：投稿规范提示 / 活动通知" />
          </label>
        </div>
        <label>
          <span>消息正文（1–500 字）</span>
          <textarea name="body" required rows="3" maxlength="500" placeholder="输入发送给该用户的站内消息…"></textarea>
        </label>
        <label>
          <span>可选跳转链接（仅支持 / 站内路径或 https://）</span>
          <input type="text" name="linkUrl" maxlength="320" placeholder="/products/cyber-amber" />
        </label>
        <p class="err" id="msg-form-error"></p>
        <div class="actions">
          <button type="submit" class="btn primary">发送站内消息</button>
        </div>
      </form>
    </div>
    <div class="card">
      <div class="card-head"><h3>近期已发定向消息（${sentItems.length}）</h3></div>
      ${
        !sentItems.length
          ? '<p class="muted">暂无已发定向消息。</p>'
          : `<table>
              <thead><tr><th>收件人</th><th>标题与正文</th><th>发送人</th><th>状态</th><th>时间</th></tr></thead>
              <tbody>${sentItems
                .map((m) => {
                  const href = safeConsoleHref(m.link_url)
                  return `<tr>
                    <td><strong>${esc(m.target_name)}</strong> <span class="muted">#${esc(m.target_uid)}</span></td>
                    <td>
                      <strong>${esc(m.title || '官方通知')}</strong>
                      <div class="muted" style="margin-top:3px;white-space:pre-wrap">${esc(m.preview)}</div>
                      ${href ? `<div style="margin-top:4px"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(href)}</a></div>` : ''}
                    </td>
                    <td class="muted">${esc(m.sender_name || '-')}</td>
                    <td class="muted">${m.is_read ? '已读' : '未读'}</td>
                    <td class="muted">${esc(fmtDateTime(m.created_at))}</td>
                  </tr>`
                })
                .join('')}</tbody>
            </table>`
      }
    </div>`

  document.getElementById('msg-send-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const form = ev.currentTarget
    const errEl = document.getElementById('msg-form-error')
    const btn = form.querySelector('button[type="submit"]')
    if (errEl) errEl.textContent = ''
    if (btn) btn.disabled = true
    try {
      await req(`${API}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicUid: Number(form.elements.publicUid.value),
          title: form.elements.title.value.trim(),
          body: form.elements.body.value.trim(),
          linkUrl: form.elements.linkUrl.value.trim(),
        }),
      })
      prefillMessageUid = ''
      prefillMessageName = ''
      await renderMessages()
    } catch (err) {
      if (errEl) errEl.textContent = err.message
      if (btn) btn.disabled = false
    }
  })

  document.getElementById('ann-create-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const form = ev.currentTarget
    const errEl = document.getElementById('ann-form-error')
    const btn = form.querySelector('button[type="submit"]')
    if (errEl) errEl.textContent = ''
    if (btn) btn.disabled = true
    try {
      const expRaw = String(form.elements.expiresInHours.value || '').trim()
      await req(`${API}/announcements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.elements.title.value.trim(),
          body: form.elements.body.value.trim(),
          level: form.elements.level.value,
          linkUrl: form.elements.linkUrl.value.trim(),
          expiresInHours: expRaw ? Number(expRaw) : null,
        }),
      })
      await renderMessages()
    } catch (err) {
      if (errEl) errEl.textContent = err.message
      if (btn) btn.disabled = false
    }
  })
}

async function renderOverview() {
  const { counts, audit } = await req(`${API}/overview`)
  const isSuper = currentUser?.role === 'superadmin'
  tabBody.innerHTML = `
    <div class="stats-grid">
      <div class="stat"><span class="muted">待审核</span><b>${counts.pending}</b></div>
      <div class="stat"><span class="muted">已公开琥珀</span><b>${counts.approved}</b></div>
      <div class="stat"><span class="muted">活跃专题</span><b>${counts.activeZones ?? 0}</b></div>
      <div class="stat"><span class="muted">30 天回收站</span><b>${counts.trashCount ?? 0}</b></div>
      <div class="stat"><span class="muted">版权举报</span><b>${counts.openReports}</b></div>
      <div class="stat"><span class="muted">Bug 反馈</span><b>${counts.openBugs ?? 0}</b></div>
      <div class="stat"><span class="muted">7日异常日志</span><b>${counts.recentErrors7d ?? 0}</b></div>
      <div class="stat"><span class="muted">活跃用户</span><b>${counts.activeUsers}</b></div>
    </div>
    <div class="card">
      ${
        isSuper
          ? `<div class="actions">
              <button type="button" class="btn primary" data-act="export-backup">${esc(t().exportBackup)}</button>
              <button type="button" class="btn" data-act="indexnow-sync">${esc(t().indexnowSync)}</button>
              <button type="button" class="btn" data-act="recompute-scores">${esc(t().recomputeScores)}</button>
            </div>`
          : ''
      }
      <table>
        <thead><tr><th>动作</th><th>目标</th><th>详情</th></tr></thead>
        <tbody>${audit
          .map(
            (e) => `<tr><td>${esc(e.action)}</td><td class="muted">${esc(e.target_type)}:${esc(e.target_id || '-')}</td><td class="muted">${esc(e.detail_json)}</td></tr>`
          )
          .join('')}</tbody>
      </table>
    </div>`
}

async function renderCurrentTab() {
  const dict = t()
  const [title, sub] = dict.tabs[currentTab] || ['Console', '']
  stageTitle.textContent = title
  stageSub.textContent = sub
  tabBody.innerHTML = `<div class="card"><p class="muted">${esc(dict.loading)}</p></div>`
  try {
    if (currentTab === 'pending') await renderPending()
    else if (currentTab === 'ambers') await renderAmbers()
    else if (currentTab === 'zones') await renderZones()
    else if (currentTab === 'comments') await renderComments()
    else if (currentTab === 'reports') await renderReports()
    else if (currentTab === 'bugs') await renderBugs()
    else if (currentTab === 'users') await renderUsers()
    else if (currentTab === 'messages') await renderMessages()
    else if (currentTab === 'security') await renderSecurity()
    else if (currentTab === 'logs') await renderLogs()
    else if (currentTab === 'profile') await renderProfile()
    else if (currentTab === 'overview') await renderOverview()
    else await renderMine()
  } catch (err) {
    tabBody.innerHTML = `<div class="card"><p class="err">${esc(err.message)}</p></div>`
  }
}

/* Zone Create / Edit Dialog & Revisions Dialog */
const zoneDialog = document.getElementById('zone-dialog')
const zoneForm = document.getElementById('zone-form')
const zoneFormError = document.getElementById('zone-form-error')
const zoneBaseCatSelect = document.getElementById('zone-basecat-select')
const zoneSummaryWrap = document.getElementById('zone-summary-wrap')
const zoneRevDialog = document.getElementById('zone-revisions-dialog')
const zoneRevTitle = document.getElementById('zone-rev-title')
const zoneRevList = document.getElementById('zone-rev-list')
let activeRevZoneId = ''

function openZoneModal(zoneId = null) {
  if (!zoneDialog || !zoneForm) return
  zoneFormError.textContent = ''
  zoneBaseCatSelect.innerHTML = [
    `<option value="">不限主分类</option>`,
    ...CATEGORIES.map(([slug]) => `<option value="${slug}">${esc(catLabel(slug))}</option>`),
  ].join('')

  const z = zoneId ? zoneCache.get(zoneId) : null
  document.getElementById('zone-dialog-title').textContent = z
    ? `专题设置 · ${z.nameZh}`
    : '新建专题'
  zoneForm.elements.id.value = z ? z.id : ''
  zoneForm.elements.slug.value = z ? z.slug : ''
  zoneForm.elements.nameZh.value = z ? z.nameZh : ''
  zoneForm.elements.nameEn.value = z && z.nameEn !== z.nameZh ? z.nameEn : ''
  zoneForm.elements.nameJa.value = z && z.nameJa !== z.nameZh ? z.nameJa : ''
  zoneForm.elements.baseCategory.value = z ? z.baseCategory || '' : ''
  zoneForm.elements.accentHex.value = z ? z.accentHex || '' : ''
  zoneForm.elements.sortOrder.value = z ? String(z.sortOrder ?? 100) : '100'
  zoneForm.elements.status.value = z ? z.status : 'active'
  zoneForm.elements.taglineZh.value = z ? z.taglineZh || '' : ''
  zoneForm.elements.noticeZh.value = z ? z.noticeZh || '' : ''
  zoneForm.elements.matchTags.value = z ? (z.matchTags || []).join(' ') : ''
  zoneForm.elements.subTags.value = z ? (z.explicitSubTags || []).join(' ') : ''
  zoneForm.elements.descriptionZh.value = z ? z.descriptionZh || '' : ''
  zoneForm.elements.isPinned.checked = z ? Boolean(z.isPinned) : false
  zoneForm.elements.isFeatured.checked = z ? Boolean(z.isFeatured) : true
  zoneForm.elements.summary.value = ''
  zoneSummaryWrap.hidden = !z
  const advDetails = document.getElementById('zone-adv-details')
  if (advDetails) {
    advDetails.open = Boolean(
      z && (z.noticeZh || z.explicitSubTags?.length || z.accentHex || z.descriptionZh || z.isPinned)
    )
  }
  if (!zoneDialog.open) zoneDialog.showModal()
}

document.getElementById('zone-dialog-close')?.addEventListener('click', () => zoneDialog?.close())
document.getElementById('zone-dialog-cancel')?.addEventListener('click', () => zoneDialog?.close())
zoneDialog?.addEventListener('click', (e) => {
  if (e.target === zoneDialog) zoneDialog.close()
})

zoneForm?.addEventListener('submit', async (e) => {
  e.preventDefault()
  zoneFormError.textContent = ''
  const saveBtn = document.getElementById('zone-dialog-save')
  if (saveBtn) saveBtn.disabled = true
  try {
    const id = zoneForm.elements.id.value.trim()
    const payload = {
      slug: zoneForm.elements.slug.value.trim().toLowerCase(),
      nameZh: zoneForm.elements.nameZh.value.trim(),
      nameEn: zoneForm.elements.nameEn.value.trim(),
      nameJa: zoneForm.elements.nameJa.value.trim(),
      baseCategory: zoneForm.elements.baseCategory.value,
      accentHex: zoneForm.elements.accentHex.value.trim(),
      sortOrder: Number(zoneForm.elements.sortOrder.value) || 100,
      status: zoneForm.elements.status.value,
      taglineZh: zoneForm.elements.taglineZh.value.trim(),
      noticeZh: zoneForm.elements.noticeZh.value.trim(),
      matchTags: zoneForm.elements.matchTags.value.trim(),
      subTags: zoneForm.elements.subTags.value.trim(),
      descriptionZh: zoneForm.elements.descriptionZh.value.trim(),
      isPinned: zoneForm.elements.isPinned.checked,
      isFeatured: zoneForm.elements.isFeatured.checked,
      summary: zoneForm.elements.summary.value.trim(),
    }
    if (id) {
      await req(`${API}/zones/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    } else {
      await req(`${API}/zones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    }
    zoneDialog.close()
    await renderZones()
  } catch (err) {
    zoneFormError.textContent = err.message
  } finally {
    if (saveBtn) saveBtn.disabled = false
  }
})

function summarizeSnapshotDiff(curStr, prevStr) {
  if (!prevStr) return '初始创建快照'
  try {
    const cur = JSON.parse(curStr || '{}')
    const prev = JSON.parse(prevStr || '{}')
    const labels = {
      slug: 'Slug',
      name_zh: '中文名',
      tagline_zh: '副标题',
      notice_zh: '公告',
      base_category: '联动分区',
      cover_key: '封面图',
      accent_hex: '强调色',
      match_tags_json: '自动标签',
      sub_tags_json: '子标签',
      sort_order: '排序',
      is_featured: '卡轨展示',
      status: '状态',
    }
    const diffs = []
    for (const [k, label] of Object.entries(labels)) {
      if (String(cur[k] ?? '') !== String(prev[k] ?? '')) {
        diffs.push(`${label}: ${String(prev[k] ?? '空')} → ${String(cur[k] ?? '空')}`)
      }
    }
    return diffs.length ? diffs.join(' · ') : '无字段差异'
  } catch {
    return ''
  }
}

async function openZoneRevisionsModal(zoneId) {
  const z = zoneCache.get(zoneId)
  if (!zoneRevDialog || !z) return
  activeRevZoneId = zoneId
  zoneRevTitle.textContent = `版本历史 · ${z.nameZh}（当前 v${z.currentRev}）`
  zoneRevList.innerHTML = '<p class="muted">正在加载历史版本…</p>'
  if (!zoneRevDialog.open) zoneRevDialog.showModal()
  try {
    const { items } = await req(`${API}/zones/${encodeURIComponent(zoneId)}/revisions`)
    if (!items.length) {
      zoneRevList.innerHTML = '<p class="muted">暂无历史记录。</p>'
      return
    }
    zoneRevList.innerHTML = items
      .map((r) => {
        const isCurrent = Number(r.rev_no) === Number(z.currentRev)
        const diff = summarizeSnapshotDiff(r.snapshot_json, r.prev_snapshot_json)
        return `<div class="zone-rev-item">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong>v${esc(r.rev_no)} · ${esc(r.summary || r.action)}</strong>
              ${isCurrent ? '<span class="badge-pill">当前线上版本</span>' : ''}
              ${r.restored_from_rev ? `<span class="badge-pill neutral">回滚自 v${esc(r.restored_from_rev)}</span>` : ''}
            </div>
            ${
              !isCurrent
                ? `<button type="button" class="btn primary" data-rollback-rev="${esc(r.rev_no)}">回滚到此版本</button>`
                : ''
            }
          </div>
          <div class="meta">
            <span>操作人：${esc(r.actor_name || '系统')}${r.actor_uid ? ` #${esc(r.actor_uid)}` : ''}</span>
            <span>${esc(fmtDateTime(r.created_at))}</span>
          </div>
          ${diff ? `<div class="zone-diff-row">${esc(diff)}</div>` : ''}
        </div>`
      })
      .join('')
  } catch (err) {
    zoneRevList.innerHTML = `<p class="err">${esc(err.message)}</p>`
  }
}

document.getElementById('zone-rev-close')?.addEventListener('click', () => zoneRevDialog?.close())
zoneRevDialog?.addEventListener('click', (e) => {
  if (e.target === zoneRevDialog) zoneRevDialog.close()
})
zoneRevList?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-rollback-rev]')
  if (!btn || !activeRevZoneId) return
  const targetRev = Number(btn.dataset.rollbackRev)
  if (!confirm(`确认将专题一键回滚至历史版本 v${targetRev}？（将生成新版本，历史记录完整保留）`)) return
  btn.disabled = true
  try {
    await req(`${API}/zones/${encodeURIComponent(activeRevZoneId)}/rollback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetRev }),
    })
    zoneRevDialog.close()
    await renderZones()
  } catch (err) {
    alert(err.message)
    btn.disabled = false
  }
})

tabBody.addEventListener('click', async (e) => {
  const pageBtn = e.target.closest('button[data-page-kind]')
  if (pageBtn && !pageBtn.disabled) {
    const nextPage = Math.max(1, Number(pageBtn.dataset.page) || 1)
    const kind = pageBtn.dataset.pageKind
    if (kind === 'ambers') amberPage = nextPage
    else if (kind === 'users') usersPage = nextPage
    else if (kind === 'logs') logsPage = nextPage
    await renderCurrentTab()
    return
  }

  const btn = e.target.closest('button[data-act]')
  if (!btn) return
  const { act, id, role, status } = btn.dataset
  btn.disabled = true
  try {
    if (act === 'approve') {
      await req(`${API}/ambers/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promoteTrusted: false }),
      })
    } else if (act === 'reject') {
      const reason = prompt('输入驳回原因（可选）：', '不符合社区内容规范')
      if (reason === null) {
        btn.disabled = false
        return
      }
      await req(`${API}/ambers/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
    } else if (act === 'toggle-feature') {
      await req(`${API}/ambers/${id}/boost`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boostFactor: Number(btn.dataset.boost) || 1 }),
      })
    } else if (act === 'toggle-hide') {
      await req(`${API}/ambers/${id}/boost`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: btn.dataset.hidden === '1' }),
      })
    } else if (act === 'takedown') {
      if (!confirm('确认下架该作品并移入 30 天回收站？（将立即从前台移除并清理公开文件，30 天内可在「安全与回收站」还原）')) {
        btn.disabled = false
        return
      }
      await req(`${API}/ambers/${id}/takedown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '管理员下架处理' }),
      })
    } else if (act === 'restore-trash') {
      await req(`${API}/ambers/${id}/restore`, { method: 'POST' })
    } else if (act === 'dismiss-report') {
      await req(`${API}/reports/${id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dismiss: true }),
      })
    } else if (act === 'resolve-bug' || act === 'dismiss-bug') {
      await req(`${API}/feedback/${id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dismiss: act === 'dismiss-bug' }),
      })
    } else if (act === 'delete-comment') {
      if (!confirm('确认删除该条评论？')) {
        btn.disabled = false
        return
      }
      await req(`/api/amber/${btn.dataset.amber}/comments/${id}`, { method: 'DELETE' })
    } else if (act === 'edit-amber') {
      btn.disabled = false
      openEditAmberModal(id)
      return
    } else if (act === 'new-zone') {
      btn.disabled = false
      openZoneModal(null)
      return
    } else if (act === 'edit-zone') {
      btn.disabled = false
      openZoneModal(id)
      return
    } else if (act === 'zone-revisions') {
      btn.disabled = false
      openZoneRevisionsModal(id)
      return
    } else if (act === 'curate-zone') {
      btn.disabled = false
      openZoneAmbersModal(id)
      return
    } else if (act === 'archive-zone' || act === 'activate-zone') {
      const nextStatus = act === 'archive-zone' ? 'archived' : 'active'
      if (nextStatus === 'archived' && !confirm('确认归档该专题分区？（可随时在版本历史中一键回滚恢复）')) {
        btn.disabled = false
        return
      }
      await req(`${API}/zones/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
    } else if (act === 'mfa-start') {
      mfaSetupState = await req(`${API}/security/mfa/setup`, { method: 'POST' })
    } else if (act === 'mfa-cancel') {
      mfaSetupState = null
    } else if (act === 'copy-totp-uri') {
      if (mfaSetupState?.otpauthUri) {
        await navigator.clipboard.writeText(mfaSetupState.otpauthUri)
        alert('已复制 otpauth URI，可直接粘贴到 Bitwarden。')
      }
      btn.disabled = false
      return
    } else if (act === 'mfa-confirm') {
      const code = document.getElementById('mfa-confirm-code')?.value?.trim() || ''
      const res = await req(`${API}/security/mfa/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      mfaSetupState = null
      latestRecoveryCodes = res.recoveryCodes || []
    } else if (act === 'copy-recovery-codes') {
      if (latestRecoveryCodes?.length) {
        await navigator.clipboard.writeText(latestRecoveryCodes.join('\n'))
        alert('已复制全部 10 个一次性恢复码，请存入 Bitwarden。')
      }
      btn.disabled = false
      return
    } else if (act === 'dismiss-recovery-codes') {
      latestRecoveryCodes = null
    } else if (act === 'mfa-disable') {
      if (!confirm('确认关闭双因素认证（2FA）？关闭后登录将仅需密码。')) {
        btn.disabled = false
        return
      }
      await req(`${API}/security/mfa/disable`, { method: 'POST' })
      mfaSetupState = null
      latestRecoveryCodes = null
    } else if (act === 'revoke-all-sessions') {
      if (!confirm('确认立即踢出当前账号在所有设备上的登录态？你当前浏览器也需要重新登录。')) {
        btn.disabled = false
        return
      }
      await req('/api/auth/revoke-all', { method: 'POST' })
      await boot()
      return
    } else if (act === 'run-cold-backup') {
      const res = await req(`${API}/security/cold-backup`, { method: 'POST' })
      alert(`已写入私有 R2 冷备份：${res.key}（共 ${res.rows ?? 0} 条记录）`)
    } else if (act === 'export-backup') {
      const data = await req(`${API}/backup`)
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `alicebyte-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      btn.disabled = false
      return
    } else if (act === 'indexnow-sync') {
      const res = await req(`${API}/indexnow-sync`, { method: 'POST' })
      alert(`IndexNow 已推送 ${res.count} 条 URL（状态：${res.submitted ? '已受理' : '待重试'}）`)
    } else if (act === 'recompute-scores') {
      const res = await req(`${API}/recompute-scores`, { method: 'POST' })
      alert(`已重算本周热度分，共更新 ${res.updated ?? 0} 条作品。`)
    } else if (act === 'message-user') {
      prefillMessageUid = String(btn.dataset.uid || '')
      prefillMessageName = String(btn.dataset.name || '')
      currentTab = 'messages'
      document.querySelectorAll('.nav-item').forEach((n) => {
        n.classList.toggle('active', n.dataset.tab === 'messages')
      })
      const u = new URL(location.href)
      u.searchParams.set('tab', 'messages')
      history.replaceState(null, '', u.pathname + u.search)
      await renderCurrentTab()
      return
    } else if (act === 'toggle-announcement') {
      const nextStatus = btn.dataset.status === 'active' ? 'active' : 'archived'
      await req(`${API}/announcements/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
    } else if (act === 'prune-logs') {
      await req(`${API}/logs`, { method: 'DELETE' })
    } else if (act === 'delete-mine') {
      if (!confirm('确认永久删除该赛博琥珀？')) {
        btn.disabled = false
        return
      }
      await req(`/api/amber/${id}`, { method: 'DELETE' })
    } else if (act === 'edit-quota') {
      const maxCap = currentUser?.role === 'superadmin' ? 500 : 50
      const raw = prompt(
        `调整「${btn.dataset.name || '该用户'}」每日投稿额度（0–${maxCap}，0 为禁止投稿，默认 10）：`,
        String(btn.dataset.quota ?? 10)
      )
      if (raw === null) {
        btn.disabled = false
        return
      }
      const nextQuota = Math.floor(Number(raw))
      if (!Number.isFinite(nextQuota) || nextQuota < 0 || nextQuota > maxCap) {
        alert(`请输入 0–${maxCap} 之间的整数。`)
        btn.disabled = false
        return
      }
      await req(`${API}/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyUploadLimit: nextQuota }),
      })
    } else if (act === 'toggle-admin') {
      await req(`${API}/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: role === 'admin' ? 'user' : 'admin' }),
      })
    } else if (act === 'toggle-suspend') {
      await req(`${API}/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: status === 'suspended' ? 'active' : 'suspended' }),
      })
    }
    await renderCurrentTab()
  } catch (err) {
    alert(err.message)
    btn.disabled = false
  }
})

document.querySelectorAll('.nav-item').forEach((item) => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((t) => t.classList.remove('active'))
    item.classList.add('active')
    currentTab = item.dataset.tab
    const u = new URL(location.href)
    u.searchParams.set('tab', currentTab)
    history.replaceState(null, '', u.pathname + u.search)
    renderCurrentTab()
  })
})

document.getElementById('logout-btn')?.addEventListener('click', async () => {
  await req('/api/auth/logout', { method: 'POST' })
  boot()
})

let consoleTsToken = ''
let consoleTsWidgetId = null

function resetConsoleTurnstile() {
  consoleTsToken = ''
  if (window.turnstile && consoleTsWidgetId !== null) {
    try {
      window.turnstile.reset(consoleTsWidgetId)
    } catch {}
  }
}

function ensureConsoleTurnstile(siteKey) {
  const el = document.getElementById('login-turnstile')
  if (!el || !siteKey) return
  if (consoleTsWidgetId !== null) {
    resetConsoleTurnstile()
    return
  }
  const renderWidget = () => {
    if (!window.turnstile || consoleTsWidgetId !== null) return
    el.innerHTML = ''
    consoleTsWidgetId = window.turnstile.render(el, {
      sitekey: siteKey,
      action: 'auth',
      callback: (tok) => {
        consoleTsToken = tok || ''
      },
      'expired-callback': () => {
        consoleTsToken = ''
      },
      'error-callback': () => {
        consoleTsToken = ''
      },
    })
  }
  if (window.turnstile) {
    renderWidget()
  } else if (!document.querySelector('script[data-turnstile]')) {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.defer = true
    s.dataset.turnstile = '1'
    s.onload = renderWidget
    document.head.appendChild(s)
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  loginError.textContent = ''
  const submitBtn = loginForm.querySelector('button[type="submit"]')
  const prevText = submitBtn?.textContent || ''
  if (submitBtn) {
    submitBtn.disabled = true
    submitBtn.textContent = t().loading
  }
  const fd = new FormData(loginForm)
  try {
    const res = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(fd.get('email') || '').trim(),
        password: String(fd.get('password') || ''),
        remember: true,
        ...(consoleTsToken ? { turnstileToken: consoleTsToken } : {}),
      }),
    })
    if (res.mfaRequired && res.mfaTicket) {
      pendingMfaTicket = res.mfaTicket
      loginForm.hidden = true
      mfaForm.hidden = false
      mfaError.textContent = ''
      mfaForm.elements.code.value = ''
      mfaForm.elements.code.focus()
      return
    }
    await boot()
  } catch (err) {
    loginError.textContent = err.message
  } finally {
    resetConsoleTurnstile()
    if (submitBtn) {
      submitBtn.disabled = false
      submitBtn.textContent = prevText
    }
  }
})

mfaBackBtn?.addEventListener('click', () => {
  pendingMfaTicket = ''
  mfaForm.hidden = true
  loginForm.hidden = false
  mfaError.textContent = ''
})

mfaForm?.addEventListener('submit', async (e) => {
  e.preventDefault()
  mfaError.textContent = ''
  const submitBtn = mfaForm.querySelector('button[type="submit"]')
  if (submitBtn) submitBtn.disabled = true
  try {
    await req('/api/auth/mfa-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticket: pendingMfaTicket,
        code: String(mfaForm.elements.code.value || '').trim(),
      }),
    })
    pendingMfaTicket = ''
    mfaForm.hidden = true
    loginForm.hidden = false
    await boot()
  } catch (err) {
    mfaError.textContent = err.message
  } finally {
    if (submitBtn) submitBtn.disabled = false
  }
})

async function boot(keepTab = false) {
  lastConsoleSessionCheckAt = Date.now()
  let { user, hasRefresh, turnstileEnabled, turnstileSiteKey } = await req('/api/auth/session').catch(
    () => ({
      user: null,
      hasRefresh: false,
      turnstileEnabled: false,
      turnstileSiteKey: '',
    })
  )
  if (!user && hasRefresh) {
    user = await refreshConsoleSession()
  }
  currentUser = user
  if (!user) {
    loginPanel.hidden = false
    workspace.hidden = true
    if (turnstileEnabled && turnstileSiteKey) {
      ensureConsoleTurnstile(turnstileSiteKey)
    }
    return
  }

  const isSuper = user.role === 'superadmin'
  const isStaff = isSuper || user.role === 'admin'
  document.querySelectorAll('.staff-only').forEach((el) => {
    el.hidden = !isStaff
  })
  document.querySelectorAll('.super-only').forEach((el) => {
    el.hidden = !isSuper
  })

  if (!keepTab) {
    const requested = new URLSearchParams(location.search).get('tab')
    const staffTabs = new Set(['pending', 'ambers', 'comments', 'reports', 'bugs', 'users', 'messages'])
    const superTabs = new Set(['zones', 'security', 'overview', 'logs'])
    if (requested && superTabs.has(requested) && isSuper) currentTab = requested
    else if (requested && (isStaff || !staffTabs.has(requested)) && !superTabs.has(requested)) {
      currentTab = requested
    } else {
      currentTab = isStaff ? 'pending' : 'mine'
    }
  }

  document.querySelectorAll('.nav-item').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === currentTab)
  })

  const dict = t()
  const initial = esc((user.displayName || 'A').slice(0, 1).toUpperCase())
  sideUser.innerHTML = `
    <div class="side-avatar">
      ${user.avatarUrl ? `<img src="${esc(user.avatarUrl)}" alt="" />` : initial}
    </div>
    <div class="side-user-info">
      <strong>${esc(user.displayName)}</strong>
      <small>#${esc(user.publicUid)} · ${esc(dict.roles[user.role] || dict.roles.user)}</small>
    </div>`

  loginPanel.hidden = true
  workspace.hidden = false
  await renderCurrentTab()
}

const editDialog = document.getElementById('edit-amber-dialog')
const editForm = document.getElementById('edit-amber-form')
const editErr = document.getElementById('edit-amber-error')
const editCatSelect = document.getElementById('edit-category-select')
const editZonesWrap = document.getElementById('edit-zones-wrap')
const editZonesChips = document.getElementById('edit-zones-chips')

function renderEditZoneChips() {
  if (!editZonesChips) return
  editZonesChips.innerHTML = activeZonesList
    .map((z) => {
      const active = editSelectedZones.has(z.slug)
      return `<button type="button" class="chip-toggle ${active ? 'active' : ''}" data-zone-slug="${esc(z.slug)}" aria-pressed="${active}">${esc(zoneNameBySlug(z.slug))}</button>`
    })
    .join('')
}

editZonesChips?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-zone-slug]')
  if (!btn) return
  const slug = btn.dataset.zoneSlug
  if (editSelectedZones.has(slug)) editSelectedZones.delete(slug)
  else editSelectedZones.add(slug)
  renderEditZoneChips()
})

async function openEditAmberModal(id) {
  const item = amberCache.get(id)
  if (!item || !editDialog || !editForm) return
  await ensureActiveZonesLoaded()
  editErr.textContent = ''
  document.getElementById('edit-dialog-title').textContent = t().editTitle
  editCatSelect.innerHTML = CATEGORIES.map(
    ([slug]) => `<option value="${slug}">${esc(catLabel(slug))}</option>`
  ).join('')
  editForm.elements.id.value = item.id
  editForm.elements.title.value = item.title || ''
  editForm.elements.category.value = item.category || 'other'
  editSelectedZones = new Set(Array.isArray(item.zoneSlugs) ? item.zoneSlugs : [])
  if (editZonesWrap) {
    editZonesWrap.hidden = activeZonesList.length === 0
    renderEditZoneChips()
  }
  let tagsArr = []
  try {
    const parsed = JSON.parse(item.tags_json || '[]')
    if (Array.isArray(parsed)) tagsArr = parsed
  } catch {}
  editForm.elements.tags.value = tagsArr.join(' ')
  editForm.elements.caption.value = item.caption || ''
  if (!editDialog.open) editDialog.showModal()
}

/* Visual Zone Ambers Curate Picker (zero raw hex IDs) */
const zoneAmbersDialog = document.getElementById('zone-ambers-dialog')
const zoneAmbersTitle = document.getElementById('zone-ambers-title')
const zoneAmbersSearch = document.getElementById('zone-ambers-search')
const zoneAmbersList = document.getElementById('zone-ambers-list')
let curatingZone = null
let curatingAmbers = []
let curatingMediaBase = '/api/media'
let curatingPinnedIds = new Set()

function renderZoneAmbersPicker() {
  if (!zoneAmbersList || !curatingZone) return
  const q = String(zoneAmbersSearch?.value || '').trim().toLowerCase()
  const base = String(curatingMediaBase || '/api/media').replace(/\/+$/, '')
  const rows = curatingAmbers.filter((a) => {
    if (a.status !== 'approved') return false
    if (q && !String(a.title || '').toLowerCase().includes(q) && !String(a.bvid || '').toLowerCase().includes(q)) {
      return false
    }
    return true
  })
  if (!rows.length) {
    zoneAmbersList.innerHTML = '<p class="muted">暂无匹配的公开作品。</p>'
    return
  }
  zoneAmbersList.innerHTML = rows
    .map((a) => {
      const inZone = Array.isArray(a.zoneSlugs) && a.zoneSlugs.includes(curatingZone.slug)
      const isPinned = inZone && curatingPinnedIds.has(a.id)
      const poster = a.public_poster_key ? `${base}/${a.public_poster_key}` : null
      return `<div class="amber-row">
        <div class="amber-row-main">
          ${poster ? `<img class="amber-thumb" src="${esc(poster)}" alt="" />` : '<div class="amber-thumb amber-thumb-placeholder">—</div>'}
          <div class="amber-row-text">
            <strong>${esc(a.title)}</strong>
            <div class="meta">
              <span>${esc(catLabel(a.category || 'other'))}</span>
              <span>${esc(a.author_name)}</span>
              <span>${esc(a.bvid)}</span>
            </div>
          </div>
        </div>
        <div class="actions">
          ${
            inZone
              ? `<button type="button" class="btn ${isPinned ? 'primary' : ''}" data-curate-act="pin" data-amber-id="${esc(a.id)}" data-pinned="${isPinned ? '1' : '0'}">${isPinned ? '已置顶' : '置顶'}</button>
                 <button type="button" class="btn danger" data-curate-act="remove" data-amber-id="${esc(a.id)}">移出</button>`
              : `<button type="button" class="btn ok" data-curate-act="add" data-amber-id="${esc(a.id)}">纳入专题</button>`
          }
        </div>
      </div>`
    })
    .join('')
}

async function openZoneAmbersModal(zoneId) {
  const z = zoneCache.get(zoneId)
  if (!z || !zoneAmbersDialog) return
  curatingZone = z
  zoneAmbersTitle.textContent = `编排作品 · ${z.nameZh}`
  if (zoneAmbersSearch) zoneAmbersSearch.value = ''
  zoneAmbersList.innerHTML = '<p class="muted">正在加载作品列表…</p>'
  if (!zoneAmbersDialog.open) zoneAmbersDialog.showModal()
  try {
    const [ambersRes, feedRes] = await Promise.all([
      req(`${API}/ambers?page=1&limit=80`),
      req(`/api/amber/feed?zone=${encodeURIComponent(z.slug)}&limit=36`).catch(() => ({ items: [] })),
    ])
    curatingAmbers = ambersRes.items || []
    curatingMediaBase = ambersRes.mediaBase || '/api/media'
    curatingPinnedIds = new Set(
      (feedRes.items || []).filter((x) => x.isPinnedInZone).map((x) => x.id)
    )
    renderZoneAmbersPicker()
  } catch (err) {
    zoneAmbersList.innerHTML = `<p class="err">加载失败：${esc(err?.message || '请重试')}</p>`
  }
}

document.getElementById('zone-ambers-close')?.addEventListener('click', () => zoneAmbersDialog?.close())
zoneAmbersDialog?.addEventListener('click', (e) => {
  if (e.target === zoneAmbersDialog) zoneAmbersDialog.close()
})
zoneAmbersSearch?.addEventListener('input', renderZoneAmbersPicker)
zoneAmbersList?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-curate-act]')
  if (!btn || !curatingZone) return
  const act = btn.dataset.curateAct
  const amberId = btn.dataset.amberId
  btn.disabled = true
  try {
    if (act === 'add') {
      await req(`${API}/zones/${encodeURIComponent(curatingZone.id)}/ambers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amberId, mode: 'include', isPinned: false }),
      })
    } else if (act === 'pin') {
      const nextPin = btn.dataset.pinned !== '1'
      await req(`${API}/zones/${encodeURIComponent(curatingZone.id)}/ambers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amberId, mode: 'include', isPinned: nextPin }),
      })
    } else if (act === 'remove') {
      await req(`${API}/zones/${encodeURIComponent(curatingZone.id)}/ambers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amberId, mode: 'exclude', isPinned: false }),
      })
    }
    await openZoneAmbersModal(curatingZone.id)
    if (currentTab === 'zones') await renderZones()
  } catch (err) {
    alert(err.message)
    btn.disabled = false
  }
})

document.getElementById('edit-dialog-close')?.addEventListener('click', () => editDialog?.close())
document.getElementById('edit-dialog-cancel')?.addEventListener('click', () => editDialog?.close())
editDialog?.addEventListener('click', (e) => {
  if (e.target === editDialog) editDialog.close()
})

editForm?.addEventListener('submit', async (e) => {
  e.preventDefault()
  editErr.textContent = ''
  const saveBtn = document.getElementById('edit-dialog-save')
  if (saveBtn) saveBtn.disabled = true
  try {
    const id = editForm.elements.id.value
    const rawTags = String(editForm.elements.tags.value || '')
    const tags = rawTags
      .split(/[\s,，#]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10)
    await req(`/api/amber/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: editForm.elements.title.value.trim(),
        category: editForm.elements.category.value,
        caption: editForm.elements.caption.value.trim(),
        tags,
        zoneSlugs: [...editSelectedZones],
      }),
    })
    editDialog.close()
    await renderCurrentTab()
  } catch (err) {
    editErr.textContent = err.message
  } finally {
    if (saveBtn) saveBtn.disabled = false
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !currentUser || Date.now() - lastConsoleSessionCheckAt < 60_000) return
  lastConsoleSessionCheckAt = Date.now()
  req('/api/auth/session')
    .then(async (data) => {
      if (data?.user) {
        currentUser = data.user
        return
      }
      if (data?.hasRefresh) {
        const refreshed = await refreshConsoleSession()
        if (refreshed) {
          currentUser = refreshed
          return
        }
      }
      boot(true)
    })
    .catch(() => {})
})

boot()
