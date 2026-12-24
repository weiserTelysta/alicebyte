const API = '/alicebyte-console/api'
const loginPanel = document.getElementById('login-panel')
const workspace = document.getElementById('workspace')
const sideUser = document.getElementById('side-user')
const stageTitle = document.getElementById('stage-title')
const stageSub = document.getElementById('stage-sub')
const tabBody = document.getElementById('tab-body')
const loginForm = document.getElementById('login-form')
const loginError = document.getElementById('login-error')

let currentTab = 'mine'
let currentUser = null
let mineFilter = 'all'
let mineQuery = ''
let amberFilter = 'all'
let amberQuery = ''
let bugFilter = 'all'
let logSourceFilter = 'all'
const amberCache = new Map()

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
}

const TAB_META = {
  mine: ['我的琥珀', '查看你投稿的所有赛博琥珀审核进度与陈列状态'],
  profile: ['账号与头像', '自定义你的头像与公开展示昵称'],
  pending: ['待审队列', '新投稿统一存放在私有暂存桶，核验通过后进入公共陈列'],
  ambers: ['琥珀管理', '管理已上架、精选加权、隐藏或下架的赛博琥珀'],
  comments: ['评论管理', '查看与清理作品下的最新评论'],
  reports: ['版权举报', '处理版权方或用户提交的下架反馈'],
  bugs: ['Bug 反馈', '来自全站左下角灵动岛的异常报告与建议'],
  users: ['用户权限', '查看注册用户，超级管理员可任命或撤销管理员'],
  overview: ['概览与备份', '核心统计、审计日志与脱敏元数据导出（仅超管）'],
}

function applyPalette(id) {
  const valid = ['aster', 'camellia', 'verdure', 'nocturne'].includes(id) ? id : 'aster'
  document.documentElement.dataset.palette = valid
  try {
    localStorage.setItem('alicebyte-palette', valid)
  } catch {}
  document.querySelectorAll('.palette-dots button').forEach((b) => {
    b.classList.toggle('active', b.dataset.pal === valid)
  })
}

try {
  applyPalette(localStorage.getItem('alicebyte-palette') || 'aster')
} catch {
  applyPalette('aster')
}

document.querySelectorAll('.palette-dots button').forEach((btn) => {
  btn.addEventListener('click', () => applyPalette(btn.dataset.pal))
})

async function req(url, options = {}) {
  const res = await fetch(url, { credentials: 'same-origin', ...options })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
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
    navComments: '评论管理',
    navReports: '版权举报',
    navBugs: 'Bug 反馈',
    navUsers: '用户权限',
    navLogs: '异常日志',
    navOverview: '概览与备份',
    roles: { superadmin: '超级管理员', admin: '管理员', trusted: '普通用户', user: '普通用户' },
    status: { pending: '审核中', approved: '已陈列', rejected: '已驳回', hidden: '已隐藏', removed: '已下架' },
    tabs: {
      mine: ['我的琥珀', '查看你投稿的所有赛博琥珀审核进度与陈列状态'],
      profile: ['账号与头像', '自定义你的头像与公开展示昵称'],
      pending: ['待审队列', '新投稿统一存放在私有暂存桶，核验通过后进入公共陈列'],
      ambers: ['琥珀管理', '管理已上架、精选加权、隐藏或下架的赛博琥珀'],
      comments: ['评论管理', '查看与清理作品下的最新评论'],
      reports: ['版权举报', '处理版权方或用户提交的下架反馈'],
      bugs: ['Bug 反馈', '来自全站左下角灵动岛的异常报告与建议'],
      users: ['用户权限', '查看注册用户，超级管理员可任命或撤销管理员'],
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
    fieldCategory: '分区',
    fieldTags: '标签（空格或逗号分隔，最多 10 个）',
    fieldCaption: '推荐词（选填，最多 120 字）',
    indexnowSync: '同步推送 IndexNow',
    loading: '加载中…',
    changeAvatar: '更换头像',
    saveName: '保存昵称',
    approve: '通过发布',
    reject: '驳回并删文件',
    featured: '已精选',
    setFeatured: '设为精选',
    hide: '隐藏',
    restore: '恢复公开',
    takedown: '物理下架',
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
    navComments: 'Comments',
    navReports: 'Reports',
    navBugs: 'Bug Feedback',
    navUsers: 'Users & Roles',
    navLogs: 'Error Logs',
    navOverview: 'Overview & Backup',
    roles: { superadmin: 'Super Admin', admin: 'Admin', trusted: 'Member', user: 'Member' },
    status: { pending: 'Pending', approved: 'Live', rejected: 'Rejected', hidden: 'Hidden', removed: 'Removed' },
    tabs: {
      mine: ['My Ambers', 'Track moderation status and manage your submissions'],
      profile: ['Account & Avatar', 'Update your avatar and public display name'],
      pending: ['Review Queue', 'All new uploads stay in private staging until approved'],
      ambers: ['All Ambers', 'Feature, hide, restore, or physically take down submissions'],
      comments: ['Comments', 'Review and moderate recent comments'],
      reports: ['Reports', 'Handle copyright and content takedown reports'],
      bugs: ['Bug Feedback', 'Reports and ideas submitted from the floating island'],
      users: ['Users & Roles', 'Manage accounts; Super Admin can appoint or revoke Admins'],
      logs: ['Error Logs', 'Persisted backend 5xx, client runtime errors, and slice/encode failures (Super Admin only)'],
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
    fieldTags: 'Tags (space or comma separated, up to 10)',
    fieldCaption: 'Caption (optional, max 120 chars)',
    indexnowSync: 'Push all to IndexNow',
    loading: 'Loading…',
    changeAvatar: 'Change avatar',
    saveName: 'Save name',
    approve: 'Approve',
    reject: 'Reject & delete',
    featured: 'Featured',
    setFeatured: 'Feature',
    hide: 'Hide',
    restore: 'Restore',
    takedown: 'Takedown',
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
    navComments: 'コメント管理',
    navReports: '著作権・報告',
    navBugs: '不具合報告',
    navUsers: 'ユーザー権限',
    navLogs: 'エラーログ',
    navOverview: '概要・バックアップ',
    roles: { superadmin: '特権管理者', admin: '管理者', trusted: '一般ユーザー', user: '一般ユーザー' },
    status: { pending: '審査中', approved: '公開中', rejected: '却下', hidden: '非公開', removed: '削除済' },
    tabs: {
      mine: ['マイアンバー', '投稿した作品の審査状況と管理'],
      profile: ['アカウント・アイコン', 'アイコン画像と表示名を変更'],
      pending: ['審査待ち', '新規投稿は非公開ストレージに一時保存され、承認後に公開されます'],
      ambers: ['作品管理', '厳選・非表示・復元・物理削除を管理'],
      comments: ['コメント管理', '最新コメントの確認と削除'],
      reports: ['著作権・報告', '著作権や違反報告への対応'],
      bugs: ['不具合報告', 'フローティング島から届いた報告と提案'],
      users: ['ユーザー権限', 'アカウント管理（特権管理者は管理者の任免が可能）'],
      logs: ['エラーログ', 'バックエンド5xx・フロントエンド例外・変換エラーの永続ログ（特権管理者のみ）'],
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
    fieldTags: 'タグ（スペースまたはカンマ区切り・最大10個）',
    fieldCaption: '紹介コメント（任意・120文字以内）',
    indexnowSync: 'IndexNow へ一括送信',
    loading: '読み込み中…',
    changeAvatar: 'アイコン変更',
    saveName: '名前を保存',
    approve: '承認して公開',
    reject: '却下して削除',
    featured: '厳選中',
    setFeatured: '厳選にする',
    hide: '非表示',
    restore: '再公開',
    takedown: '物理削除',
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

async function cropAvatarWebp(file) {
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

async function renderMine() {
  const { items } = await req('/api/amber/mine')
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
  searchEl?.addEventListener('input', () => {
    mineQuery = searchEl.value
    renderMine()
  })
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
      const blob = (await cropAvatarWebp(file)) || file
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
  const { items } = await req(`${API}/pending`)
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
            <span>分区：${esc(item.category || 'other')}</span>
            <span>标签：${esc(item.tags_json)}</span>
            <span>作者：${esc(item.author_name)} #${esc(item.author_uid)}</span>
            <span>${esc(item.width)}×${esc(item.height)} · ${esc(item.frame_count)}帧 · ${fmtBytes(item.gif_bytes)}</span>
            <a href="https://www.bilibili.com/video/${esc(item.bvid)}?p=${esc(item.bili_page)}&t=${Math.floor(item.start_sec)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">核验原片 ${esc(item.bvid)} ↗</a>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn ok" data-act="approve" data-id="${esc(item.id)}">通过发布</button>
          <button type="button" class="btn danger" data-act="reject" data-id="${esc(item.id)}">驳回并删文件</button>
        </div>
      </div>
    </article>`
    )
    .join('')
}

async function renderAmbers() {
  const { items, mediaBase } = await req(`${API}/ambers`)
  items.forEach((i) => amberCache.set(i.id, i))
  const dict = t()
  const base = String(mediaBase || '/api/media').replace(/\/+$/, '')
  const q = amberQuery.trim().toLowerCase()
  const filtered = items.filter((i) => {
    if (amberFilter !== 'all' && i.status !== amberFilter) return false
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
            ['all', `全部 ${items.length}`],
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
        <input type="search" id="amber-search" class="search-input" value="${esc(amberQuery)}" placeholder="搜索标题或 BV 号…" />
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
                        <span>${esc(i.author_name)} #${esc(i.author_uid)}</span>
                        <span>${esc(i.bvid)}</span>
                        <span>♥ ${i.like_count} · 👁 ${i.raw_impressions}</span>
                        <span>权重 ${i.boost_factor}x</span>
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
                          : ''
                    }
                  </div>
                </div>`
              })
              .join('')}</div>`
      }
    </div>`

  tabBody.querySelectorAll('[data-amber-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      amberFilter = btn.dataset.amberFilter
      renderAmbers()
    })
  })
  const searchEl = document.getElementById('amber-search')
  searchEl?.addEventListener('input', () => {
    amberQuery = searchEl.value
    renderAmbers()
  })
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
              <button type="button" class="btn danger" data-act="takedown" data-id="${esc(r.amber_id)}">下架该作品</button>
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
  const qs = logSourceFilter !== 'all' ? `?source=${encodeURIComponent(logSourceFilter)}` : ''
  const { items } = await req(`${API}/logs${qs}`)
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
    </div>`

  tabBody.querySelectorAll('[data-log-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      logSourceFilter = btn.dataset.logSource
      renderLogs()
    })
  })
}

async function renderUsers() {
  const { items } = await req(`${API}/users`)
  const isSuper = currentUser?.role === 'superadmin'
  tabBody.innerHTML = `
    <div class="card">
      <div class="meta" style="padding-bottom:8px;border-bottom:1px solid var(--rule)">
        <span><strong>普通用户</strong>：投稿（审后陈列）、评论、标签点赞、管理自己作品</span>
        <span><strong>管理员</strong>：审核队列、琥珀精选/隐藏/下架、删评、举报与 Bug 处理、停用普通用户</span>
        <span><strong>超级管理员</strong>：完整邮箱、任免管理员、系统异常日志、概览审计、脱敏备份与 IndexNow</span>
      </div>
      <table>
    <thead><tr><th>用户</th><th>邮箱</th><th>角色</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${items
      .map(
        (u) => `<tr>
        <td><strong>${esc(u.display_name)}</strong> <span class="muted">#${esc(u.public_uid)}</span></td>
        <td class="muted">${esc(u.email)}</td>
        <td>${esc(ROLE_LABELS[u.role] || '普通用户')}</td>
        <td>${esc(u.status)}</td>
        <td><div class="actions">
          ${
            u.role === 'superadmin'
              ? '<span class="muted">受保护</span>'
              : u.role === 'admin' && !isSuper
                ? '<span class="muted">管理员</span>'
                : `${
                    isSuper
                      ? `<button type="button" class="btn primary" data-act="toggle-admin" data-id="${esc(u.id)}" data-role="${esc(u.role)}">${u.role === 'admin' ? '撤销管理员' : '设为管理员'}</button>`
                      : ''
                  }
                  <button type="button" class="btn danger" data-act="toggle-suspend" data-id="${esc(u.id)}" data-status="${esc(u.status)}">${u.status === 'suspended' ? '恢复账号' : '停用账号'}</button>`
          }
        </div></td>
      </tr>`
      )
      .join('')}</tbody></table></div>`
}

async function renderOverview() {
  const { counts, audit } = await req(`${API}/overview`)
  const isSuper = currentUser?.role === 'superadmin'
  tabBody.innerHTML = `
    <div class="stats-grid">
      <div class="stat"><span class="muted">待审核</span><b>${counts.pending}</b></div>
      <div class="stat"><span class="muted">已公开琥珀</span><b>${counts.approved}</b></div>
      <div class="stat"><span class="muted">版权举报</span><b>${counts.openReports}</b></div>
      <div class="stat"><span class="muted">Bug 反馈</span><b>${counts.openBugs ?? 0}</b></div>
      <div class="stat"><span class="muted">7日异常日志</span><b>${counts.recentErrors7d ?? 0}</b></div>
      <div class="stat"><span class="muted">活跃用户</span><b>${counts.activeUsers}</b></div>
    </div>
    <div class="card">
      ${
        isSuper
          ? `<div class="actions">
              <a class="btn primary" href="${API}/backup" download="alicebyte-backup.json">${esc(t().exportBackup)}</a>
              <button type="button" class="btn" data-act="indexnow-sync">${esc(t().indexnowSync)}</button>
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
    else if (currentTab === 'comments') await renderComments()
    else if (currentTab === 'reports') await renderReports()
    else if (currentTab === 'bugs') await renderBugs()
    else if (currentTab === 'users') await renderUsers()
    else if (currentTab === 'logs') await renderLogs()
    else if (currentTab === 'profile') await renderProfile()
    else if (currentTab === 'overview') await renderOverview()
    else await renderMine()
  } catch (err) {
    tabBody.innerHTML = `<div class="card"><p class="err">${esc(err.message)}</p></div>`
  }
}

tabBody.addEventListener('click', async (e) => {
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
      if (reason === null) { btn.disabled = false; return }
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
      if (!confirm('确认物理删除该作品的公开 R2 文件并永久下架？')) { btn.disabled = false; return }
      await req(`${API}/ambers/${id}/takedown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '管理员下架处理' }),
      })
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
      if (!confirm('确认删除该条评论？')) { btn.disabled = false; return }
      await req(`/api/amber/${btn.dataset.amber}/comments/${id}`, { method: 'DELETE' })
    } else if (act === 'edit-amber') {
      btn.disabled = false
      openEditAmberModal(id)
      return
    } else if (act === 'indexnow-sync') {
      const res = await req(`${API}/indexnow-sync`, { method: 'POST' })
      alert(`IndexNow 已推送 ${res.count} 条 URL（状态：${res.submitted ? '已受理' : '待重试'}）`)
    } else if (act === 'prune-logs') {
      await req(`${API}/logs`, { method: 'DELETE' })
    } else if (act === 'delete-mine') {
      if (!confirm('确认永久删除该赛博琥珀？')) { btn.disabled = false; return }
      await req(`/api/amber/${id}`, { method: 'DELETE' })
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
    await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(fd.get('email') || '').trim(),
        password: String(fd.get('password') || ''),
        remember: true,
      }),
    })
    await boot()
  } catch (err) {
    loginError.textContent = err.message
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false
      submitBtn.textContent = prevText
    }
  }
})

async function boot(keepTab = false) {
  let { user, hasRefresh } = await req('/api/auth/session').catch(() => ({
    user: null,
    hasRefresh: false,
  }))
  if (!user && hasRefresh) {
    const ref = await req('/api/auth/refresh', { method: 'POST' }).catch(() => ({ user: null }))
    user = ref.user || null
  }
  currentUser = user
  if (!user) {
    loginPanel.hidden = false
    workspace.hidden = true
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
    const staffTabs = new Set(['pending', 'ambers', 'comments', 'reports', 'bugs', 'users'])
    const superTabs = new Set(['overview', 'logs'])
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

function openEditAmberModal(id) {
  const item = amberCache.get(id)
  if (!item || !editDialog || !editForm) return
  editErr.textContent = ''
  document.getElementById('edit-dialog-title').textContent = t().editTitle
  editCatSelect.innerHTML = CATEGORIES.map(
    ([slug]) => `<option value="${slug}">${esc(catLabel(slug))}</option>`
  ).join('')
  editForm.elements.id.value = item.id
  editForm.elements.title.value = item.title || ''
  editForm.elements.category.value = item.category || 'other'
  let tagsArr = []
  try {
    const parsed = JSON.parse(item.tags_json || '[]')
    if (Array.isArray(parsed)) tagsArr = parsed
  } catch {}
  editForm.elements.tags.value = tagsArr.join(' ')
  editForm.elements.caption.value = item.caption || ''
  if (!editDialog.open) editDialog.showModal()
}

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

boot()
