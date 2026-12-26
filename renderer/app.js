'use strict'
/* ============================================================
   PCL 玻璃液态 · 渲染层逻辑
   ============================================================ */

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')

/* ---------- 浏览器预览兜底（Electron 中不会用到） ---------- */
const MOCK_SETTINGS = { gameDir: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', javaPath: '', playerName: 'Steve', maxMemory: 4096, glassBlur: 26, liquidMotion: true }
const MOCK_VERSIONS = [
  { id: '1.21.4-Fabric', type: 'release', mcVersion: '1.21.4', loader: 'Fabric', releaseTime: '2025-09-12T00:00:00Z' },
  { id: '1.20.1-Forge', type: 'release', mcVersion: '1.20.1', loader: 'Forge', releaseTime: '2024-08-01T00:00:00Z' }
]
const MOCK_INSTALLS = [
  { id: 'official:C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', path: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', provider: 'official', label: '官方启动器', subLabel: '', kind: 'java', hasMods: true, hasSaves: true, versions: MOCK_VERSIONS },
  { id: 'pcl:D:\\Games\\.minecraft-pcl', path: 'D:\\Games\\.minecraft-pcl', provider: 'pcl', label: 'PCL', subLabel: '', kind: 'java', hasMods: true, hasSaves: true, versions: [MOCK_VERSIONS[0]] },
  { id: 'bedrock-uwp', path: 'C:\\Users\\Steve\\AppData\\Local\\Packages\\Microsoft.MinecraftUWP', provider: 'bedrock', label: '基岩版 · Microsoft Store', subLabel: '', kind: 'bedrock', hasMods: false, hasSaves: true, versions: [], note: 'UWP 沙箱安装' }
]
const MOCK_WORLDS = [
  { id: '新世界@official', folder: '新世界', path: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft\\saves\\新世界', installId: 'official:C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', installPath: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', provider: 'official', kind: 'java', name: '新世界', gameType: 0, gameTypeName: '生存', difficulty: 2, difficultyName: '普通', hardcore: false, allowCommands: false, version: '1.21.4', lastPlayed: Date.now() - 3600e3, size: 182452224, editable: true },
  { id: '红石实验场@pcl', folder: '红石实验场', path: 'D:\\Games\\.minecraft-pcl\\saves\\红石实验场', installId: 'pcl:D:\\Games\\.minecraft-pcl', installPath: 'D:\\Games\\.minecraft-pcl', provider: 'pcl', kind: 'java', name: '红石实验场', gameType: 1, gameTypeName: '创造', difficulty: 0, difficultyName: '和平', hardcore: false, allowCommands: true, version: '1.20.1', lastPlayed: Date.now() - 86400e3 * 3, size: 68354048, editable: true },
  { id: '7968451234@bedrock-uwp', folder: '7968451234', path: 'C:\\...\\minecraftWorlds\\7968451234', installId: 'bedrock-uwp', installPath: 'C:\\...\\com.mojang', provider: 'bedrock', kind: 'bedrock', name: '基岩小屋', gameType: null, gameTypeName: '基岩版', difficulty: null, difficultyName: '—', hardcore: false, allowCommands: null, version: '', lastPlayed: Date.now() - 86400e3 * 5, size: 52428800, editable: false }
]
const MOCK_ROOMS = [
  { id: 'r1', name: 'Steve 的生存世界', ip: '192.168.1.20', port: 25566, mcver: '1.21.4', motd: '原版生存', players: 2, max: 8 },
  { id: 'r2', name: '平原建筑服', ip: '192.168.1.31', port: 25566, mcver: '1.20.1', motd: '创造建筑', players: 1, max: 4 }
]
const MOCK_DL_VERSIONS = [
  { id: '26.4.1', type: 'release', releaseTime: '2026-11-18T00:00:00Z' },
  { id: '26.4', type: 'release', releaseTime: '2026-10-21T00:00:00Z' },
  { id: '1.21.4', type: 'release', releaseTime: '2025-09-12T00:00:00Z' },
  { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T00:00:00Z' },
  { id: '1.20.1', type: 'release', releaseTime: '2023-06-12T00:00:00Z' },
  { id: '1.12.2', type: 'release', releaseTime: '2017-09-18T00:00:00Z' },
  { id: '1.7.10', type: 'release', releaseTime: '2014-05-14T00:00:00Z' },
  { id: '26.4.2-pre1', type: 'snapshot', releaseTime: '2026-11-25T00:00:00Z' },
  { id: '26.4.1-rc-4', type: 'snapshot', releaseTime: '2026-11-10T00:00:00Z' }
]
let mockDlCb = () => {}
const demo = { hosting: null, joining: null }
let roomsCb = () => {}
let lanLogCb = () => {}
let gameLogCb = () => {}

const mock = {
  isDesktop: false,
  win: { minimize () {}, toggleMax () { return Promise.resolve(false) }, close () {}, onState () {} },
  sys: async () => ({ os: 'Windows 11 26100', platform: 'win32', arch: 'x64', cpu: 'Intel Core i5-7100M', totalMem: 8192, freeMem: 3120, electron: 'Web 预览', node: 'Web 预览' }),
  settings: {
    get: async () => {
      try { return { ...MOCK_SETTINGS, ...JSON.parse(localStorage.getItem('pcl-web-settings') || '{}') } } catch (e) { return { ...MOCK_SETTINGS } }
    },
    set: async (patch) => {
      const next = { ...MOCK_SETTINGS, ...patch }
      try { localStorage.setItem('pcl-web-settings', JSON.stringify(next)) } catch (e) {}
      return next
    }
  },
  mc: {
    versions: async () => ({ ok: true, dir: MOCK_SETTINGS.gameDir, versions: MOCK_VERSIONS }),
    pickDir: async () => ({ ok: false }),
    pickJava: async () => ({ ok: false }),
    launch: async (id) => {
      await new Promise(r => setTimeout(r, 600))
      gameLogCb(`[PCL] 演示：已唤起 ${id} 的启动流程（网页版不会真的开游戏）`)
      return { ok: true, pid: 20481 }
    }
  },
  mods: {
    list: async () => ({ dir: MOCK_SETTINGS.gameDir + '\\mods', mods: [
      { file: 'fabric-api-0.115.1.jar', name: 'fabric-api-0.115.1', size: 1982464, enabled: true },
      { file: 'sodium-fabric-0.6.5.jar', name: 'sodium-fabric-0.6.5', size: 831488, enabled: true },
      { file: 'iris-1.8.1.jar', name: 'iris-1.8.1', size: 1258291, enabled: true },
      { file: 'jei-1.21.4.jar', name: 'jei-1.21.4', size: 2516582, enabled: false }
    ] }),
    add: async () => ({ ok: false, added: [] }),
    addPaths: async () => ({ ok: true, added: [] }),
    toggle: async () => ({ ok: true, mods: [] }),
    remove: async () => ({ ok: true, mods: [] }),
    forInstance: async () => ({
      ok: true,
      dir: 'D:\\Games\\.minecraft-pcl\\versions\\1.21.4-Fabric\\mods',
      sharedDir: 'D:\\Games\\.minecraft-pcl\\mods',
      mods: [
        { file: 'fabric-api-0.115.1.jar', name: 'fabric-api-0.115.1', size: 1982464, enabled: true, scope: 'instance', owner: '1.21.4-Fabric' },
        { file: 'sodium-fabric-0.6.5.jar', name: 'sodium-fabric-0.6.5', size: 831488, enabled: true, scope: 'instance', owner: '1.21.4-Fabric' },
        { file: 'iris-1.8.1.jar', name: 'iris-1.8.1', size: 1258291, enabled: true, scope: 'instance', owner: '1.21.4-Fabric' },
        { file: 'jei-1.21.4.jar', name: 'jei-1.21.4', size: 2516582, enabled: false, scope: 'shared', owner: '' }
      ]
    }),
    toggleFor: async () => ({ ok: true, mods: [] }),
    removeFor: async () => ({ ok: true, mods: [] }),
    analyze: async ({ paths }) => ({ ok: true, items: (paths || []).map(p => ({ file: p.split(/[\\/]/).pop(), path: p, loader: 'Fabric', mcRange: '>=1.21 <1.22', hits: [{ installId: MOCK_INSTALLS[0].id, installPath: MOCK_INSTALLS[0].path, versionId: '1.21.4-Fabric', mcVersion: '1.21.4', loader: 'Fabric' }] })) }),
    pickAndAnalyze: async () => ({ ok: false, canceled: true, items: [] }),
    installOne: async () => ({ ok: true, mods: [] }),
    smartAdd: async (paths) => ({ ok: true, results: (paths || []).map(p => ({ file: p.split(/[\\/]/).pop(), path: p, loader: 'Fabric', mcRange: '>=1.21 <1.22', status: 'installed', hits: [{ installId: MOCK_INSTALLS[0].id, installPath: MOCK_INSTALLS[0].path, versionId: '1.21.4-Fabric', mcVersion: '1.21.4', loader: 'Fabric' }], target: { versionId: '1.21.4-Fabric', mcVersion: '1.21.4', loader: 'Fabric' } })) })
  },
  versions: {
    setDefault: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    open: async () => ({ ok: true }),
    importDir: async () => ({ ok: false, error: '预览模式不能导入' })
  },
  scanAll: async () => {
    await new Promise(r => setTimeout(r, 700))
    return { ok: true, installs: MOCK_INSTALLS, worlds: MOCK_WORLDS.slice(), ms: 420 }
  },
  worlds: {
    list: async () => ({ ok: true, worlds: MOCK_WORLDS.slice() }),
    update: async ({ path: wp, patch }) => {
      const w = MOCK_WORLDS.find(x => x.path === wp)
      if (!w) return { ok: false, error: '存档不存在' }
      if (patch.gameType != null) { w.gameType = patch.gameType; w.gameTypeName = ['生存', '创造', '冒险', '旁观'][patch.gameType] || '生存' }
      if (patch.difficulty != null) { w.difficulty = patch.difficulty; w.difficultyName = ['和平', '简单', '普通', '困难'][patch.difficulty] || '普通' }
      if (patch.allowCommands != null) w.allowCommands = !!patch.allowCommands
      if (patch.hardcore != null) w.hardcore = !!patch.hardcore
      return { ok: true, changed: ['游戏模式', '难度'] }
    },
    trash: async ({ path: wp }) => {
      const i = MOCK_WORLDS.findIndex(x => x.path === wp)
      if (i < 0) return { ok: false, error: '存档不存在' }
      MOCK_WORLDS.splice(i, 1)
      return { ok: true, trashed: wp }
    },
    backup: async () => ({ ok: true, backup: '演示备份' }),
    open: async () => ({ ok: true }),
    create: async ({ name, gameType, difficulty, generator, hardcore, cheats, seed }) => {
      await new Promise(r => setTimeout(r, 400))
      const nm = name || '新的世界'
      MOCK_WORLDS.unshift({
        id: nm + '@official', folder: nm, path: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft\\saves\\' + nm,
        installId: 'official:C:\\Users\\Steve\\AppData\\Roaming\\.minecraft',
        installPath: 'C:\\Users\\Steve\\AppData\\Roaming\\.minecraft', provider: 'official', kind: 'java',
        name: nm, gameType, gameTypeName: ['生存', '创造', '冒险', '旁观'][gameType] || '生存',
        difficulty, difficultyName: ['和平', '简单', '普通', '困难'][difficulty] || '普通',
        hardcore: !!hardcore, allowCommands: !!cheats, version: '1.21.4',
        lastPlayed: Date.now(), size: 4096, editable: true
      })
      return { ok: true, name: nm, versionName: '1.21.4', seed: seed || 123456, worlds: MOCK_WORLDS.slice() }
    },
    play: async ({ folder, worldVersion }) => {
      await new Promise(r => setTimeout(r, 500))
      return { ok: true, pid: 28113, versionId: (worldVersion || '1.21.4') + '-Fabric', mcVersion: worldVersion || '1.21.4', direct: true }
    },
    trashList: async () => ({ ok: true, items: [] }),
    restore: async () => ({ ok: true })
  },
  download: {
    list: async () => ({ ok: true, dir: MOCK_SETTINGS.gameDir, latest: { release: '26.4.1', snapshot: '26.4.1' }, versions: MOCK_DL_VERSIONS }),
    onProgress: (cb) => { mockDlCb = cb },
    cancel: async () => ({ ok: true }),
    install: async (o) => {
      const steps = [
        ['manifest', '读取版本清单…'], ['json', `获取 ${o.versionId} 版本定义…`], ['client', '下载客户端 jar（约 25 MB）…']
      ]
      for (const [phase, text] of steps) { mockDlCb({ phase, text }); await new Promise(r => setTimeout(r, 320)) }
      for (let i = 1; i <= 6; i++) { mockDlCb({ phase: 'libs', done: i, total: 6, text: `依赖库 ${i}/6` }); await new Promise(r => setTimeout(r, 240)) }
      if (o.withAssets !== false) {
        for (let i = 1; i <= 8; i++) { mockDlCb({ phase: 'assets', done: i, total: 8, text: `资源文件 ${i * 480}/3840` }); await new Promise(r => setTimeout(r, 220)) }
      }
      mockDlCb({ phase: 'done', text: '安装完成' })
      return { ok: true, versionId: o.versionId, bytes: 412 * 1048576, dir: MOCK_SETTINGS.gameDir }
    }
  },
  store: {
    search: async (o) => {
      const p = new URLSearchParams()
      p.set('query', o.query || '')
      p.set('limit', String(o.limit || 20))
      p.set('offset', String(o.offset || 0))
      p.set('index', o.index || 'relevance')
      const f = [['project_type:mod']]
      if (o.gameVersion) f.push(['versions:' + o.gameVersion])
      if (o.loader) f.push(['categories:' + o.loader])
      p.set('facets', JSON.stringify(f))
      try {
        const r = await fetch('https://api.modrinth.com/v2/search?' + p.toString())
        if (!r.ok) return { ok: false, error: 'HTTP ' + r.status }
        const d = await r.json()
        return {
          ok: true,
          total: d.total_hits,
          hits: (d.hits || []).map(h => ({
            id: h.project_id, slug: h.slug, title: h.title, desc: h.description, author: h.author,
            icon: h.icon_url || '', downloads: h.downloads || 0, follows: h.follows || 0,
            categories: h.display_categories || h.categories || [], clientSide: h.client_side
          }))
        }
      } catch (e) { return { ok: false, error: e.message } }
    },
    versions: async () => ({ ok: true, versions: [] }),
    install: async () => ({ ok: false, error: '网页演示版不能往本地实例装模组，去用桌面版' })
  },
  backup: {
    drives: async () => ({ ok: true, drives: [] }),
    pickDir: async () => ({ ok: false, canceled: true }),
    pickZip: async () => ({ ok: false, canceled: true }),
    world: async () => ({ ok: false, error: '网页演示版不能导出存档，去用桌面版' }),
    import: async () => ({ ok: false, error: '网页演示版不能导入存档，去用桌面版' }),
    game: async () => ({ ok: false, error: '网页演示版不能备份整机，去用桌面版' })
  },
  openUrl: async (u) => { window.open(u, '_blank', 'noopener'); return { ok: true } },
  shellOpen: async () => ({ ok: true }),
  platformOpen: async () => ({ ok: false, msg: '网页版无法唤起客户端，请用桌面版' }),
  lan: {
    start: async (o) => {
      demo.hosting = { name: o.name, port: o.port }
      setTimeout(() => lanLogCb(`房间「${o.name}」已开放 · UDP 4445 广播（演示）`), 80)
      return { ok: true, port: o.port }
    },
    stop: async () => { demo.hosting = null; setTimeout(() => lanLogCb('房间已关闭'), 60); return { ok: true } },
    join: async (o) => {
      demo.joining = `${o.ip}:${o.port}`
      setTimeout(() => lanLogCb(`隧道 ${o.ip}:${o.port} → 127.0.0.1:${o.localPort}（演示）`), 80)
      return { ok: true, localPort: o.localPort }
    },
    leave: async () => { demo.joining = null; setTimeout(() => lanLogCb('已断开隧道'), 60); return { ok: true } },
    scan: async () => {
      setTimeout(() => { roomsCb(MOCK_ROOMS); lanLogCb('扫描完成，发现 2 个房间（演示数据）') }, 800)
      return { ok: true }
    },
    stopScan: async () => ({ ok: true }),
    status: async () => ({ hosting: demo.hosting, joining: demo.joining, port: 4445 }),
    localIP: async () => '192.168.1.8',
    onRooms (cb) { roomsCb = cb },
    onLog (cb) { lanLogCb = cb }
  },
  onGameLog (cb) { gameLogCb = cb }
}
const api = window.pcl || mock

/* ---------- 渠道定义 ---------- */
const CHANNELS = {
  java: {
    title: 'Java Edition',
    desc: '点击直接拉起游戏窗口，跳过官方启动器。Fabric / Forge 双加载器，模组、光影、整合包全在这里。',
    loader: 'Java Edition',
    btn: '启动游戏'
  },
  bedrock: {
    title: '基岩版',
    desc: 'Bedrock 基岩版，跨平台联机，手机、主机、PC 同服，走 Xbox 账户体系。',
    loader: 'Bedrock Edition',
    btn: '启动客户端'
  }
}

const state = {
  channel: 'java',
  selectedId: null,
  installs: [],
  worlds: [],
  activeInstall: null,
  activeVersion: null,
  worldId: null,
  modTarget: null,
  settings: { ...MOCK_SETTINGS },
  versions: [],
  mods: [],
  rooms: [],
  hosting: false,
  joining: false,
  launching: false,
  search: ''
}

const VIEW_TITLE = { home: '开始游戏', download: '下载游戏', store: '模组商城', mods: '模组管理', worlds: '世界', versions: '游戏版本', lan: '本地联机', settings: '设置' }
const VIEW_SUB = {
  home: '双版本 · 一个启动器',
  download: '官方源 · 一键装好客户端',
  store: 'Modrinth 官方源 · 搜到就装',
  mods: '按实例自动归位',
  worlds: '存档管理 · 模组 · 生存设置',
  versions: '多版本共存 · 一键切换',
  lan: '官方发现协议 · 开房或直连',
  settings: '本地配置'
}

/* ---------- 通用 UI ---------- */
function toast (msg, isErr) {
  const el = document.createElement('div')
  el.className = 'toast' + (isErr ? ' err' : '')
  el.textContent = msg
  $('#toasts').appendChild(el)
  requestAnimationFrame(() => el.classList.add('in'))
  setTimeout(() => {
    el.classList.remove('in')
    setTimeout(() => el.remove(), 320)
  }, 2800)
}

function go (view) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view))
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view))
  $('#pageTitle').textContent = VIEW_TITLE[view] || ''
  $('#pageSub').textContent = VIEW_SUB[view] || ''
  $('#stage').scrollTop = 0
  if (view === 'download') loadDownload()
  if (view === 'settings') { try { refreshJavaState() } catch (e) {} }
  if (view === 'store') { try { ensureStore() } catch (e) {} }
  if (view === 'mods') loadMods()
  if (view === 'worlds') loadWorlds()
  if (view === 'versions') renderVersions()
  if (view === 'lan') refreshLan()
}

function logGame (line) {
  const box = $('#gameLog')
  if (!box) return
  const lines = (box.textContent ? box.textContent.split('\n') : []).concat(String(line).split('\n'))
  box.textContent = lines.slice(-40).join('\n')
  box.scrollTop = box.scrollHeight
}

/* ---------- 渠道 / Hero ---------- */
function setChannel (ch) {
  state.channel = ch
  const c = CHANNELS[ch]
  $$('.vcard').forEach(v => v.classList.toggle('active', v.dataset.ch === ch))
  $('#heroChannel').textContent = c.title
  $('#heroTitle').textContent = c.title
  $('#heroDesc').textContent = c.desc
  $('#heroLoader').textContent = c.loader
  $('#launchBtn .btn-label').textContent = c.btn
  updateHeroExtras()
}

function selectedVer () {
  return state.versions.find(v => v.id === state.selectedId) || state.versions[0] || null
}

const PROVIDER_SHORT = {
  official: '官方', pcl: 'PCL', hmcl: 'HMCL', prism: 'Prism', multimc: 'MMC',
  curseforge: 'CF', modrinth: 'MR', netease: '网易', bedrock: '基岩', custom: '自定义'
}

function flattenVersions (installs) {
  const out = []
  for (const inst of installs || []) {
    if (inst.kind !== 'java') continue
    for (const v of inst.versions || []) {
      out.push({ ...v, installId: inst.id, installPath: inst.path, provider: inst.provider, installLabel: inst.label })
    }
  }
  return out
}

function renderInstalls () {
  const box = $('#instList')
  if (!box) return
  const list = state.installs || []
  if (!list.length) {
    box.innerHTML = '<div class="inst empty-inst">全盘没有找到任何 Minecraft 安装。装过官方启动器、PCL、网易版之后点「重新扫描」，或在设置里手动指定目录。</div>'
    return
  }
  box.innerHTML = list.map(inst => {
    const verChips = (inst.versions || []).slice(0, 4).map(v => `
      <button class="vchip" data-run="${esc(inst.id)}|${esc(v.id)}">
        <b>${esc(v.id)}</b>
        <span>${esc(v.loader)}${v.mcVersion && v.mcVersion !== v.id ? ' · ' + esc(v.mcVersion) : ''}</span>
      </button>`).join('')
    const worldN = (state.worlds || []).filter(w => w.installId === inst.id).length
    return `
      <div class="instcard ${inst.kind === 'bedrock' ? 'bedrock' : ''}">
        <div class="ic-head">
          <span class="pbadge ${esc(inst.provider)}">${esc(PROVIDER_SHORT[inst.provider] || '目录')}</span>
          <div class="ic-title">
            <b>${esc(inst.label || '实例')}${inst.subLabel ? ' · ' + esc(inst.subLabel) : ''}</b>
            <span class="ellipsis" title="${esc(inst.path)}">${esc(inst.path)}</span>
          </div>
          <div class="ic-stat">
            <span>${(inst.versions || []).length} 版本</span>
            <span>${worldN} 世界</span>
          </div>
        </div>
        ${verChips ? `<div class="ic-vers">${verChips}</div>` : '<div class="ic-note">' + esc(inst.kind === 'bedrock' ? '基岩版无版本列表，世界在右侧「世界」页' : '没有可启动的版本') + '</div>'}
      </div>`
  }).join('')
}

function renderInstances () { renderInstalls() }

function updateHeroExtras () {
  const ch = state.channel
  const st = $('#heroState')
  const chipVer = $('#chipVer')
  $('#chipMod').textContent = `模组 ${state.mods.length}`

  if (ch === 'java') {
    const v = selectedVer()
    if (v) {
      st.textContent = '就绪'
      chipVer.textContent = `${v.mcVersion} · ${v.loader}`
      $('#heroLoader').textContent = `${v.loader} · ${v.mcVersion}`
    } else {
      st.textContent = '未检测到实例'
      chipVer.textContent = '版本 —'
    }
  } else if (ch === 'bedrock') {
    st.textContent = state.sys.platform === 'win32' ? '可唤起' : '仅 Windows'
    chipVer.textContent = '全平台'
  } else {
    st.textContent = '需客户端'
    chipVer.textContent = '中国版'
  }
}

/* ---------- 版本选择 / 版本页 ---------- */
function versionKey (v) { return `${v.installId}|${v.id}` }

function fillHeroVersion () {
  const sel = $('#heroVersion')
  if (!sel) return
  const list = state.versions || []
  if (!list.length) {
    sel.innerHTML = '<option value="">没有检测到版本</option>'
    sel.disabled = true
    return
  }
  sel.disabled = false
  const cur = selectedVer()
  sel.innerHTML = list.map(v =>
    `<option value="${esc(versionKey(v))}" ${cur && versionKey(cur) === versionKey(v) ? 'selected' : ''}>${esc(v.id)} · ${esc(v.loader || '')}</option>`
  ).join('')
}

function pickVersion (key) {
  const [installId, versionId] = String(key).split('|')
  const v = state.versions.find(x => x.installId === installId && x.id === versionId)
  if (!v) return
  state.selectedId = v.id
  state.activeVersion = v
  state.activeInstall = state.installs.find(i => i.id === v.installId) || null
  updateHeroExtras()
  if ($('#verBadge')) $('#verBadge').textContent = String(state.versions.length)
}

function renderVersions () {
  const box = $('#verList')
  if (!box) return
  const list = state.versions || []
  if ($('#verCount')) $('#verCount').textContent = `${list.length} 个版本 · ${new Set(list.map(v => v.installId)).size} 处安装`
  if ($('#verBadge')) $('#verBadge').textContent = String(list.length)

  const groups = new Map()
  for (const v of list) {
    if (!groups.has(v.installId)) groups.set(v.installId, { label: v.installLabel || v.provider || '安装', path: v.installPath, items: [] })
    groups.get(v.installId).items.push(v)
  }

  if (!groups.size) {
    box.innerHTML = '<div class="panel glass ver-empty">还没有识别到任何版本。装好游戏后点「重新扫描」，或去设置里指定 .minecraft 目录。</div>'
    return
  }

  const def = state.settings.lastVersion || null
  box.innerHTML = [...groups.values()].map(g => `
    <div class="panel glass ver-group" data-liquid>
      <div class="ver-group-head">
        <b>${esc(g.label)}</b>
        <span class="vpath" title="${esc(g.path || '')}">${esc(g.path || '')}</span>
      </div>
      ${g.items.map(v => {
        const isDef = def && def.versionId === v.id && def.installPath === v.installPath
        const modded = v.loader && !/^vanilla$/i.test(v.loader)
        return `
        <div class="ver-row ${isDef ? 'is-default' : ''}">
          <div class="ver-badge ${modded ? 'modded' : ''}">${esc(String(v.mcVersion || v.id).slice(0, 4))}</div>
          <div class="ver-main">
            <b>${esc(v.id)}</b>
            <span>${esc(v.loader || '原版')} · Minecraft ${esc(v.mcVersion || '—')}</span>
          </div>
          <div class="ver-tags">
            <i>${esc(PROVIDER_SHORT[v.provider] || v.provider || '')}</i>
            ${modded ? `<i class="on">${esc(v.loader)}</i>` : '<i>Vanilla</i>'}
            ${isDef ? '<i class="on">默认启动</i>' : ''}
          </div>
          <div class="ver-acts">
            <button class="btn tiny primary" data-vrun="${esc(versionKey(v))}">启动</button>
            <button class="btn tiny" data-vdef="${esc(versionKey(v))}">设为默认</button>
            <button class="btn tiny" data-vopen="${esc(versionKey(v))}">目录</button>
            <button class="btn tiny" data-vdel="${esc(versionKey(v))}">删除</button>
          </div>
        </div>`
      }).join('')}
    </div>`).join('')
}

async function setDefaultVersion (key) {
  const [installId, versionId] = String(key).split('|')
  const v = state.versions.find(x => x.installId === installId && x.id === versionId)
  if (!v) return
  const r = await api.versions.setDefault({ installPath: v.installPath, versionId: v.id })
  if (r.ok) {
    state.settings.lastVersion = { installPath: v.installPath, versionId: v.id }
    pickVersion(key)
    fillHeroVersion()
    renderVersions()
    toast('默认启动版本：' + v.id)
  } else toast(r.error || '设置失败', true)
}

/* ---------- 新建世界 ---------- */
const NW = { gameType: 0, difficulty: 2, generator: 'default', biome: 'plains', hardcore: false, cheats: false, bonusChest: false }

function openNewWorld () {
  const list = state.versions || []
  if (!list.length) { toast('先要有游戏版本才能建世界', true); return }
  const cur = selectedVer()
  const seg = (name, opts, cur) => `<div class="seg" data-seg="${name}">${opts.map(([v, t]) => `<button data-seg-val="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`
  $('#modalBody').innerHTML = `
    <div class="field"><span>世界名称</span><input id="nwName" maxlength="40" placeholder="新的世界" value="新的世界" /></div>
    <div class="field"><span>用哪个版本建（决定存档的数据版本）</span>
      <div class="select-wrap glass" style="min-width:100%">
        <select id="nwVer">${list.map(v => `<option value="${esc(versionKey(v))}" ${cur && versionKey(cur) === versionKey(v) ? 'selected' : ''}>${esc(v.id)}${v.mcVersion && v.mcVersion !== v.id ? ' · ' + esc(v.mcVersion) : ''} · ${esc(v.loader || '原版')}</option>`).join('')}</select>
        <svg viewBox="0 0 24 24" class="caret"><path d="M6 9.5l6 6 6-6" /></svg>
      </div>
    </div>
    <div class="field"><span>游戏模式</span>${seg('gameType', [[0, '生存'], [1, '创造'], [2, '冒险'], [3, '旁观']], NW.gameType)}</div>
    <div class="field"><span>难度</span>${seg('difficulty', [[0, '和平'], [1, '简单'], [2, '普通'], [3, '困难']], NW.difficulty)}</div>
    <div class="field"><span>世界类型</span>${seg('generator', [['default', '默认（原版地形）'], ['flat', '超平坦'], ['void', '虚空'], ['single', '单生物群系']], NW.generator)}</div>
    <div class="field" id="nwBiomeWrap" ${NW.generator === 'single' ? '' : 'hidden'}><span>生物群系</span>
      <div class="select-wrap glass" style="min-width:100%">
        <select id="nwBiome">${[['plains', '平原'], ['desert', '沙漠'], ['snowy', '雪原'], ['ocean', '海洋'], ['taiga', '针叶林'], ['jungle', '丛林']].map(([k, n]) => `<option value="${k}" ${NW.biome === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <svg viewBox="0 0 24 24" class="caret"><path d="M6 9.5l6 6 6-6" /></svg>
      </div>
    </div>
    <div class="field-row">
      <label class="field grow"><span>种子（留空随机）</span><input id="nwSeed" inputmode="numeric" placeholder="随机" /></label>
    </div>
    <div class="switch-row" style="margin-top:-2px">
      <div><b>允许作弊</b><span>开启后可 /gamemode、/tp、/give</span></div>
      <button class="switch ${NW.cheats ? 'on' : ''}" id="nwCheats" role="switch" aria-checked="${NW.cheats}"><i></i></button>
    </div>
    <div class="switch-row">
      <div><b>极限模式</b><span>一条命，死亡后只能旁观</span></div>
      <button class="switch ${NW.hardcore ? 'on' : ''}" id="nwHard" role="switch" aria-checked="${NW.hardcore}"><i></i></button>
    </div>
    <div class="switch-row">
      <div><b>奖励箱</b><span>出生点旁边放一个补给箱</span></div>
      <button class="switch ${NW.bonusChest ? 'on' : ''}" id="nwBonus" role="switch" aria-checked="${NW.bonusChest}"><i></i></button>
    </div>
    <p class="wnew-note">写的是原版 <code>WorldGenSettings</code>：主世界 / 下界 / 末地三个维度的生成器、种子、结构生成全按原版落盘，进游戏就是原版地形与机制，不靠读档补丁。</p>`
  $('#modalTitle').textContent = '新建世界'
  $('#modalOk').textContent = '创建'
  $('#modalHint').textContent = '按官方存档格式直接写入 saves'
  $('#modalMask').hidden = false
  $('#modalOk').onclick = createWorldFromModal
}

async function createWorldFromModal () {
  const name = ($('#nwName') && $('#nwName').value.trim()) || '新的世界'
  const key = $('#nwVer') ? $('#nwVer').value : ''
  const [installId, versionId] = String(key).split('|')
  const v = state.versions.find(x => x.installId === installId && x.id === versionId)
  if (!v) { toast('选一个版本', true); return }
  const seedRaw = $('#nwSeed') ? $('#nwSeed').value.trim() : ''
  $('#modalOk').disabled = true
  $('#modalOk').textContent = '创建中…'
  const r = await api.worlds.create({
    installPath: v.installPath,
    versionId: v.id,
    name,
    gameType: NW.gameType,
    difficulty: NW.difficulty,
    generator: NW.generator,
    biome: NW.biome,
    bonusChest: NW.bonusChest,
    hardcore: NW.hardcore,
    cheats: NW.cheats,
    seed: seedRaw === '' ? undefined : Number(seedRaw)
  })
  $('#modalOk').disabled = false
  $('#modalOk').textContent = '创建'
  if (!r.ok) { toast(r.error || '创建失败', true); return }
  closeModal()
  if (r.worlds) { state.worlds = r.worlds }
  else await scanEverything()
  renderWorlds()
  toast(`已创建「${r.name}」· ${r.versionName} · 种子 ${r.seed}`)
  go('worlds')
}

function closeModal () { $('#modalMask').hidden = true }

function updateStats () {
  const jv = state.versions
  const installs = state.installs || []
  const hasBedrock = installs.some(i => i.provider === 'bedrock')
  const setStat = (id, cls, text) => {
    const el = $('#' + id)
    if (!el) return
    el.className = 'vstat ' + cls
    el.innerHTML = '<i></i>' + esc(text)
  }
  setStat('stat-bedrock', hasBedrock ? 'ok' : 'warn', hasBedrock ? '已识别' : '未安装')
  if (jv.length) {
    setStat('stat-java', 'ok', `已装 ${jv.length} 个`)
    $('#javaTag').textContent = `${jv[0].loader} ${jv[0].mcVersion}`
  } else {
    setStat('stat-java', 'warn', '未找到实例')
    $('#javaTag').textContent = '本地实例'
  }
  $('#sysVer').textContent = `${installs.length} 处 / ${jv.length} 版`
  $('#modBadge').textContent = String(state.mods.length)
  if ($('#worldBadge')) $('#worldBadge').textContent = String((state.worlds || []).length)
  if ($('#sideJava')) $('#sideJava').textContent = state.settings.javaPath ? '自定义' : ((state.javaRows || []).length ? '已识别' : '启动时下载')
  if ($('#sideVer')) $('#sideVer').textContent = String(jv.length)
  if ($('#sideMod')) $('#sideMod').textContent = String(state.mods.length)
  if ($('#modCount')) $('#modCount').textContent = `${state.mods.length} 个模组`
  renderInstalls()
  updateHeroExtras()
}

/* ---------- 启动 ---------- */
function setBar (pct, text) {
  $('#barFill').style.width = Math.max(0, Math.min(100, pct)) + '%'
  if (text) $('#barText').textContent = text
}

async function launch () {
  if (state.launching) return
  const ch = state.channel

  if (ch !== 'java') {
    const r = await api.platformOpen(ch)
    toast(r.msg || (r.ok ? '已唤起' : '无法唤起'), !r.ok)
    logGame('[PCL] ' + (r.msg || ch))
    return
  }

  const v = selectedVer()
  if (!v) {
    if ((state.versions || []).length) { toast('版本列表读到了但没选中，点「全部版本」里选一个', true); go('versions'); return }
    toast('还没有装好的游戏版本，先去「下载游戏」装一个', true)
    go('download')
    return
  }

  state.launching = true
  $('.hero').classList.add('launching')
  $('#launchBtn').disabled = true
  setBar(4, '正在校验游戏文件…')
  let p = 4
  const timer = setInterval(() => {
    p = Math.min(90, p + Math.random() * 8 + 2)
    setBar(p, p < 30 ? '正在校验游戏文件…' : p < 62 ? '加载依赖库与资源索引…' : '创建游戏进程…')
  }, 280)

  state.activeVersion = v
  const r = await api.mc.launch(v.id, v.installPath)
  clearInterval(timer)

  if (r.ok) {
    setBar(100, '游戏已启动')
    toast('已启动 ' + v.id)
    logGame(`[PCL] 启动成功 pid=${r.pid || '—'}`)
  } else {
    setBar(100, '启动失败')
    toast(r.error || '启动失败', true)
    logGame('[PCL] 启动失败：' + (r.error || ''))
  }

  setTimeout(() => {
    state.launching = false
    $('#launchBtn').disabled = false
    $('.hero').classList.remove('launching')
    setBar(0, '')
  }, 3200)
}

/* ---------- 模组（按实例） ---------- */
function defaultTarget () {
  const list = state.versions || []
  if (!list.length) return null
  const keep = state.modTarget
  if (keep && list.some(v => v.installId === keep.installId && v.id === keep.versionId)) return keep
  const v = list.find(x => x.id === state.selectedId) || list[0]
  return { installId: v.installId, installPath: v.installPath, versionId: v.id, label: `${v.id} · ${v.provider || ''}` }
}

function renderModTarget () {
  const sel = $('#modTarget')
  if (!sel) return
  const t = state.modTarget
  sel.innerHTML = (state.versions || []).map(v =>
    `<option value="${esc(v.installId)}|${esc(v.id)}" ${t && t.installId === v.installId && t.versionId === v.id ? 'selected' : ''}>${esc(v.id)} · ${esc(v.loader)}${v.provider ? ' · ' + esc(PROVIDER_SHORT[v.provider] || '') : ''}</option>`
  ).join('') || '<option>没有实例</option>'
}

async function loadMods () {
  const t = defaultTarget()
  state.modTarget = t
  renderModTarget()
  if (!t) {
    state.mods = []
    $('#modsPath').textContent = '未选择实例'
    renderMods()
    return
  }
  const r = await api.mods.forInstance({ installPath: t.installPath, versionId: t.versionId })
  state.mods = r.mods || []
  $('#modsPath').textContent = r.dir || '—'
  renderMods()
  updateStats()
}

function renderMods () {
  const list = $('#modList')
  if (!list) return
  const q = (state.search || '').toLowerCase()
  const rows = (state.mods || []).filter(m => !q || m.name.toLowerCase().includes(q))
  list.innerHTML = rows.map(m => `
    <div class="modrow ${m.enabled ? '' : 'off'}" data-file="${esc(m.file)}">
      <div class="micon">${esc(m.name.slice(0, 2).toUpperCase())}</div>
      <div class="minfo">
        <div class="mname">${esc(m.name)}${m.scope === 'shared' ? ' <span class="mscope">共享</span>' : ''}</div>
        <div class="mmeta">${fmtSize(m.size)} · ${m.enabled ? '已启用' : '已停用'} · ${m.owner ? esc(m.owner) : '所有实例'}</div>
      </div>
      <button class="switch ${m.enabled ? 'on' : ''}" data-toggle role="switch" aria-checked="${m.enabled}"><i></i></button>
      <button class="mdel" data-del title="删除">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>`).join('')
  $('#modEmpty').hidden = (state.mods || []).length > 0
  $('#modCount').textContent = `${(state.mods || []).length} 个模组`
  $('#modBadge').textContent = String((state.mods || []).length)
  if ($('#sideMod')) $('#sideMod').textContent = String((state.mods || []).length)
}

/* 分析结果处理：唯一匹配直接装，多匹配让用户点 */
async function handleAnalyzed (items) {
  const t = state.modTarget
  const pending = []
  for (const it of items || []) {
    const name = it.file || ''
    if (it.error) { toast(`${name} 读取失败：${it.error}`, true); continue }
    const hits = it.hits || []
    if (hits.length === 0) {
      const range = it.mcRange ? `（要求 ${it.mcRange}）` : ''
      toast(`${name} 没有匹配的实例：${it.loader}${range}`, true)
      continue
    }
    if (hits.length === 1 && t && hits[0].versionId === t.versionId && hits[0].installPath === t.installPath) {
      const r = await api.mods.installOne({ jarPath: it.path, installPath: t.installPath, versionId: t.versionId })
      if (r.ok) toast(`已装入 ${t.versionId}：${name}`)
      else toast(r.error || '装入失败', true)
      continue
    }
    for (const h of hits) pending.push({ meta: it, hit: h })
  }
  state.pending = pending
  renderPending()
  await loadMods()
}

function renderPending () {
  const box = $('#pendingMods')
  if (!box) return
  const list = state.pending || []
  if (!list.length) { box.hidden = true; box.innerHTML = ''; return }
  box.hidden = false
  box.innerHTML = `<div class="ptitle">以下模组匹配到多个实例，点一下放进你要的那个</div>` +
    list.map((p, i) => `
      <div class="prow">
        <div class="pinfo">
          <b>${esc(p.meta.file)}</b>
          <span>${esc(p.meta.loader)}${p.meta.mcRange ? ' · ' + esc(p.meta.mcRange) : ''}</span>
        </div>
        <button class="btn tiny" data-pick="${i}">${esc(p.hit.versionId)} · ${esc(p.hit.mcVersion)} · ${esc(PROVIDER_SHORT[p.hit.provider] || p.hit.installPath)}</button>
      </div>`).join('')
}

async function addMods () {
  if (!api.mods.pickAndAnalyze || !state.modTarget) {
    if (!state.modTarget) toast('先选择一个实例', true)
    return
  }
  const r = await api.mods.pickAndAnalyze()
  if (!r.ok) return
  await handleAnalyzed(r.items)
}

/* ---------- 世界 ---------- */
const GT_OPTS = ['生存', '创造', '冒险', '旁观']
const DIFF_OPTS = ['和平', '简单', '普通', '困难']

function fmtAgo (ms) {
  if (!ms) return '—'
  const d = Date.now() - ms
  if (d < 60000) return '刚刚'
  if (d < 3600e3) return Math.round(d / 60000) + ' 分钟前'
  if (d < 86400e3) return Math.round(d / 3600e3) + ' 小时前'
  if (d < 30 * 86400e3) return Math.round(d / 86400e3) + ' 天前'
  return new Date(ms).toLocaleDateString('zh-CN')
}

async function loadWorlds () {
  const r = await api.worlds.list()
  state.worlds = r.worlds || []
  if ($('#worldCount')) $('#worldCount').textContent = `${state.worlds.length} 个存档 · 实时扫描`
  if ($('#worldBadge')) $('#worldBadge').textContent = String(state.worlds.length)
  renderWorlds()
  if (state.worldId && !state.worlds.some(w => w.id === state.worldId)) {
    state.worldId = null
    $('#worldBody').hidden = true
    $('#worldEmpty').hidden = false
  }
  if (state.worldId) openWorld(state.worldId)
}

function renderWorlds () {
  const grid = $('#worldGrid')
  if (!grid) return
  if (!state.worlds.length) {
    grid.innerHTML = `<div class="wempty-grid"><b>没有找到存档</b><span>玩过的世界会出现在这里。启动器扫描所有已识别安装的 saves 目录，存档被删掉后这里也会自动消失。</span></div>`
    return
  }
  grid.innerHTML = state.worlds.map(w => `
    <div class="wcard glass ${state.worldId === w.id ? 'active' : ''}" data-world="${esc(w.id)}" data-liquid>
      <div class="wtop">
        <span class="pbadge ${esc(w.provider)}">${esc(PROVIDER_SHORT[w.provider] || '目录')}</span>
        <span class="wtime">${fmtAgo(w.lastPlayed)}</span>
      </div>
      <div class="wname">${esc(w.name)}</div>
      <div class="wmeta">${esc(w.gameTypeName)}${w.difficultyName && w.difficultyName !== '—' ? ' · ' + esc(w.difficultyName) : ''}${w.hardcore ? ' · <b class="hc">硬核</b>' : ''}</div>
      <div class="wfoot">
        <span>${w.version ? esc(w.version) : '基岩版'}</span>
        <span>${fmtSize(w.size)}</span>
      </div>
      ${w.kind === 'bedrock'
        ? `<button class="wplay ghost" data-play-client="1">打开客户端</button>`
        : `<button class="wplay" data-play="${esc(w.id)}">进入世界</button>`}
    </div>`).join('')
}

async function playWorld (w) {
  if (!w) return
  if (w.kind === 'bedrock') {
    const r = await api.platformOpen('bedrock')
    toast(r.msg || '已唤起基岩版客户端（在游戏里选世界）', !r.ok)
    return
  }
  await pickWorldForLaunch(w)
}

/* ---------- 启动选世界 ---------- */
/* 只在本存档所在的那个 .minecraft 里找同号实例：换目录启动就找不到这个存档了 */
function matchVersionsForWorld (w) {
  const ver = String(w.version || '').trim()
  if (!ver) return []
  const out = []
  for (const v of (state.versions || [])) {
    if (v.installPath !== w.installPath) continue
    const hit = (v.mcVersion && String(v.mcVersion) === ver) || String(v.id) === ver
    if (!hit) continue
    out.push(v)
  }
  out.sort((a, b) => {
    const la = /^vanilla$/i.test(a.loader || 'vanilla') ? 1 : 0
    const lb = /^vanilla$/i.test(b.loader || 'vanilla') ? 1 : 0
    if (la !== lb) return lb - la
    return String(a.id).localeCompare(String(b.id))
  })
  return out
}

function fmtAgoShort (t) {
  if (!t) return '—'
  const d = Date.now() - t
  if (d < 3600e3) return Math.max(1, Math.round(d / 60e3)) + ' 分钟前'
  if (d < 86400e3) return Math.round(d / 3600e3) + ' 小时前'
  return Math.round(d / 86400e3) + ' 天前'
}

function openWorldPicker () {
  const list = state.versions || []
  if (!list.length) {
    toast('还没有 Java 版实例，先去「下载游戏」装一个', true)
    go('download')
    return
  }
  const worlds = (state.worlds || []).filter(w => w.kind !== 'bedrock')
    .slice().sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))
  $('#modalTitle').textContent = '进入世界'
  $('#modalHint').textContent = '选存档 → 自动按存档版本找实例'
  $('#modalOk').textContent = '直接启动'
  $('#modalOk').onclick = () => { closeModal(); launch() }
  $('#modalBody').innerHTML = worlds.length
    ? `<div class="wpick-list">${worlds.map(w => {
        const n = matchVersionsForWorld(w).length
        return `<button class="wpick-row" data-wpick="${esc(w.id)}">
          <div class="wpick-main">
            <b>${esc(w.name)}</b>
            <span>${esc(w.version || '未知版本')} · ${esc(w.gameTypeName || '')}${w.difficultyName && w.difficultyName !== '—' ? ' · ' + esc(w.difficultyName) : ''} · ${fmtAgoShort(w.lastPlayed)}</span>
          </div>
          <div class="wpick-tag ${n ? '' : 'miss'}">${n > 1 ? n + ' 个实例' : n === 1 ? '匹配' : '缺版本'}</div>
        </button>`
      }).join('')}</div>
      <p class="wnew-note">按存档自己的版本找实例；同一版本装了多份会再问你一次选哪个。</p>
      <div class="hstack wpick-acts"><button class="btn ghost" id="wpickNew">新建世界</button></div>`
    : `<p class="wnew-note">这个目录下还没有存档。可以先建一个世界，或者直接启动进主菜单。</p>
      <div class="hstack wpick-acts"><button class="btn primary" id="wpickNew">新建世界</button></div>`
  $('#modalMask').hidden = false
}

function openVersionChooser (w, cands) {
  state.pickWorld = w
  $('#modalTitle').textContent = '选一个进「' + w.name + '」'
  $('#modalHint').textContent = `存档版本 ${w.version} · 匹配到 ${cands.length} 个实例`
  $('#modalOk').textContent = '用第一个'
  $('#modalOk').onclick = () => { closeModal(); playWorldWith(w, cands[0]) }
  $('#modalBody').innerHTML = `<div class="wpick-list">${cands.map(v => `
    <button class="wpick-row" data-wver="${esc(versionKey(v))}" title="${esc(v.installPath || '')}">
      <div class="wpick-main">
        <b>${esc(v.id)}</b>
        <span>${esc(v.loader || '原版')} · MC ${esc(v.mcVersion || '—')} · ${esc(v.installLabel || PROVIDER_SHORT[v.provider] || '安装')}</span>
      </div>
      <div class="wpick-tag">${/^vanilla$/i.test(v.loader || 'vanilla') ? '原版' : '加载器'}</div>
    </button>`).join('')}</div>
    <p class="wnew-note">同一存档版本有多份实例，选哪个就用哪个启动；模组跟着实例走。</p>`
  $('#modalMask').hidden = false
}

function openNoVersionModal (w) {
  state.pickWorld = w
  const same = (state.versions || []).filter(v => v.installPath === w.installPath)
  const fallback = same.find(v => v.id === state.selectedId) || same[0] || null
  $('#modalTitle').textContent = '没有 ' + (w.version || '对应') + ' 的实例'
  $('#modalHint').textContent = '这个目录里没装存档要求的版本'
  $('#modalOk').textContent = fallback ? '用 ' + fallback.id + ' 启动' : '去下载'
  $('#modalOk').onclick = () => {
    closeModal()
    if (fallback) playWorldWith(w, fallback)
    else { go('download'); if (w.version) { dl.search = w.version; if ($('#dlSearch')) $('#dlSearch').value = w.version; renderDl() } }
  }
  $('#modalBody').innerHTML = `<p class="wnew-note">存档是 Minecraft ${esc(w.version || '未知版本')} 存档，但 ${esc(w.installPath || '')} 里没有同号实例。用别的版本开起来时游戏会提示「存档版本不一致」，可以选择继续并升级存档（不可逆，建议先在「世界」页备份）。</p>
    <div class="hstack wpick-acts"><button class="btn primary" id="wpickDl">去下载 ${esc(w.version || '')}</button></div>`
  $('#modalMask').hidden = false
}

async function pickWorldForLaunch (w) {
  const cands = matchVersionsForWorld(w)
  if (!cands.length) { openNoVersionModal(w); return }
  if (cands.length === 1) { closeModal(); await playWorldWith(w, cands[0]); return }
  openVersionChooser(w, cands)
}

async function playWorldWith (w, v) {
  if (!v) return launch()
  state.selectedId = v.id
  state.activeInstall = (state.installs || []).find(i => i.id === v.installId) || null
  toast('正在用 ' + v.id + ' 进入「' + w.name + '」…')
  const r = await api.worlds.play({ installPath: v.installPath, folder: w.folder, worldVersion: w.version, versionId: v.id })
  if (!r.ok) { toast(r.error || '启动失败', true); return }
  if (r.direct) toast(`已用 ${r.versionId} 直接进入「${w.name}」`)
  else toast(`已启动 ${r.versionId}，这个版本不支持直进存档，进主菜单后选「${w.name}」`, true)
}

async function pickBackupDir (title, preferDrive) {
  if (api.backup && api.backup.drives) {
    try {
      const d = await api.backup.drives()
      if (d && d.ok && d.drives && d.drives.length && preferDrive) {
        return { ok: true, dir: d.drives[0].letter + '\\' }
      }
    } catch (e) {}
  }
  return api.backup.pickDir({ title: title || '选一个目录（U 盘也行）' })
}

async function doBackupGame (w) {
  const base = (w && w.installPath) || state.settings.gameDir
  if (!base) { toast('还没选游戏目录', true); return }
  toast('选择备份到哪个盘（U 盘根目录已优先）…')
  const pick = await pickBackupDir('选择整机备份的目标盘（U 盘）', true)
  if (!pick.ok) { if (!pick.canceled) toast(pick.error || '没选目录', true); return }
  toast('开始备份整个游戏，文件多会慢一些…')
  const r = await api.backup.game({ gameDir: base, targetDir: pick.dir })
  if (!r.ok) { toast(r.error || '备份失败', true); return }
  toast(`备份完成：${r.dest}（${fmtSize(r.size)}）`)
}

async function doExportWorld (w) {
  const pick = await pickBackupDir('选择导出到哪个目录（U 盘也行）', true)
  if (!pick.ok) { if (!pick.canceled) toast(pick.error || '没选目录', true); return }
  toast('正在打包存档…')
  const r = await api.backup.world({ worldPath: w.path, name: w.name || w.folder, targetDir: pick.dir })
  if (!r.ok) { toast(r.error || '导出失败', true); return }
  toast(`已导出 ${r.zip.split(/[\\/]/).pop()}（${fmtSize(r.size)}）`)
}

async function doImportWorld (w) {
  const savesDir = String(w.path).replace(/[\\/][^\\/]+$/, '')
  const r = await api.backup.import({ savesDir })
  if (!r.ok) { if (!r.canceled) toast(r.error || '导入失败', true); return }
  toast('已导入「' + r.folder + '」（' + fmtSize(r.size) + '）')
  await scanEverything()
  renderWorlds()
}

function openWorld (id) {
  state.worldId = id
  const w = state.worlds.find(x => x.id === id)
  renderWorlds()
  if (!w) return
  $('#worldEmpty').hidden = true
  const body = $('#worldBody')
  body.hidden = false
  const gtOpts = GT_OPTS.map((n, i) => `<option value="${i}" ${w.gameType === i ? 'selected' : ''}>${n}</option>`).join('')
  const dfOpts = DIFF_OPTS.map((n, i) => `<option value="${i}" ${w.difficulty === i ? 'selected' : ''}>${n}</option>`).join('')
  body.innerHTML = `
    <div class="whead">
      <div>
        <h3>${esc(w.name)}</h3>
        <span class="muted ellipsis" title="${esc(w.path)}">${esc(w.path)}</span>
      </div>
      <span class="pbadge ${esc(w.provider)}">${esc(PROVIDER_SHORT[w.provider] || '目录')}</span>
    </div>
    ${w.kind === 'bedrock'
      ? `<button class="btn primary block wplaytop" id="wPlayClient">打开基岩版客户端</button>`
      : `<button class="btn primary block wplaytop" id="wPlay">进入世界</button>`}
    <div class="kv">
      <div><span>存档文件夹</span><b class="ellipsis">${esc(w.folder)}</b></div>
      <div><span>游戏版本</span><b>${w.version ? esc(w.version) : '基岩版'}</b></div>
      <div><span>占用空间</span><b>${fmtSize(w.size)}</b></div>
      <div><span>最后游玩</span><b>${fmtAgo(w.lastPlayed)}</b></div>
      <div><span>作弊状态</span><b>${w.allowCommands == null ? '不支持修改' : (w.allowCommands ? '已开启' : '未开启')}</b></div>
    </div>
    ${w.editable ? `
    <div class="wedit">
      <div class="field-row">
        <label class="field grow"><span>游戏模式</span><select id="wGameType">${gtOpts}</select></label>
        <label class="field grow"><span>难度</span><select id="wDifficulty">${dfOpts}</select></label>
      </div>
      <div class="switch-row compact">
        <div><b>允许作弊（指令）</b><span>改完下次进游戏生效</span></div>
        <button class="switch ${w.allowCommands ? 'on' : ''}" id="wCheat" role="switch" aria-checked="${!!w.allowCommands}"><i></i></button>
      </div>
      <div class="switch-row compact">
        <div><b>硬核模式</b><span>死亡后世界锁定为旁观</span></div>
        <button class="switch ${w.hardcore ? 'on' : ''}" id="wHardcore" role="switch" aria-checked="${!!w.hardcore}"><i></i></button>
      </div>
      <div class="wsec">
        <div class="wsec-head"><b>原版玩法规则</b><span>GameRules，改完下次进世界生效</span></div>
        ${[['keepInventory', '死亡不掉落', '死了东西还在', false], ['doDaylightCycle', '昼夜循环', '关掉后时间停在白天', true], ['doMobSpawning', '生物生成', '关掉就没有野怪', true], ['doFireTick', '火焰蔓延', '关掉火不会烧房子', true], ['naturalRegeneration', '自然回血', '关掉只能吃药', true]].map(([k, t, d, def]) => `
        <div class="switch-row compact">
          <div><b>${t}</b><span>${d}</span></div>
          <button class="switch ${(w.gamerules && w.gamerules[k] !== undefined ? w.gamerules[k] : def) ? 'on' : ''}" data-gr="${k}" role="switch" aria-checked="${!!(w.gamerules && w.gamerules[k] !== undefined ? w.gamerules[k] : def)}"><i></i></button>
        </div>`).join('')}
        <div class="wrow">
          <span class="wrow-label">时间</span>
          <div class="wrow-btns">
            <button class="btn tiny" data-wt="day">早上</button>
            <button class="btn tiny" data-wt="noon">正午</button>
            <button class="btn tiny" data-wt="night">夜晚</button>
          </div>
        </div>
        <div class="wrow">
          <span class="wrow-label">天气</span>
          <div class="wrow-btns">
            <button class="btn tiny" data-ww="clear">晴</button>
            <button class="btn tiny" data-ww="rain">下雨</button>
            <button class="btn tiny" data-ww="thunder">雷暴</button>
          </div>
        </div>
      </div>
      <button class="btn primary block" id="wSave">保存修改</button>
    </div>` : `<div class="hintline">基岩版存档是 LevelDB 格式，只能查看和删除，改不了内部设置。</div>`}
    ${w.kind === 'bedrock' ? '' : `
    <div class="wsec">
      <div class="wsec-head"><b>这个世界能用的模组</b><span id="wModPath">读取中…</span></div>
      <div class="wmodlist" id="wModList"></div>
      <div class="hstack" style="margin-top:8px">
        <button class="btn tiny primary" id="wModAdd">＋ 添加模组</button>
        <button class="btn tiny" id="wModPage">到模组页管理</button>
      </div>
    </div>`}
    <div class="wsec">
      <div class="wsec-head"><b>存档转移与整机备份</b><span>换电脑、换盘都能整包搬走</span></div>
      <div class="hstack wrap">
        <button class="btn tiny primary" id="wBackupGame">一键备份整个游戏到 U 盘</button>
        <button class="btn tiny" id="wExport">导出这个存档（zip）</button>
        <button class="btn tiny" id="wImport">导入存档 zip</button>
      </div>
      <div class="hintline">整机备份把 <code>.minecraft</code> 下所有版本、存档、模组、资源一次性拷到你选的盘（robocopy，断了再点一次接着走）；导出存档是把这个世界单独打成 zip。</div>
    </div>
    <div class="wactions">
      <button class="btn" id="wAddMod">给这个实例加模组</button>
      <button class="btn" id="wOpen">打开文件夹</button>
      <button class="btn" id="wBackup">备份</button>
      <button class="btn danger" id="wDelete">删除世界</button>
    </div>`
  state.world = w
  state.wTime = null
  state.wWeather = null
  if (w.kind !== 'bedrock') renderWorldMods(w)
}

/* 世界详情里的模组清单（取该存档所在安装/版本） */
function worldInstance (w) {
  const same = (state.versions || []).filter(v => v.installPath === w.installPath)
  if (!same.length) return null
  if (w.version) {
    const hit = same.find(v => v.id === w.version || v.mcVersion === w.version)
    if (hit) return hit
  }
  return same[0]
}

async function renderWorldMods (w) {
  const box = $('#wModList')
  if (!box) return
  const v = worldInstance(w)
  if (!v) {
    box.innerHTML = '<div class="hintline">这个存档所在的安装还没扫到版本，点「重新扫描」。</div>'
    if ($('#wModPath')) $('#wModPath').textContent = '未匹配到实例'
    return
  }
  box.dataset.install = v.installPath
  box.dataset.version = v.id
  const r = await api.mods.forInstance({ installPath: v.installPath, versionId: v.id })
  const mods = r.mods || []
  if ($('#wModPath')) $('#wModPath').textContent = v.id + ' · ' + mods.length + ' 个'
  if (!mods.length) {
    box.innerHTML = '<div class="hintline">这个实例还没有模组。点下面「添加模组」，把 jar 拖进来会自动识别该放哪个版本。</div>'
    return
  }
  box.innerHTML = mods.map(m => `
    <div class="wmod ${m.enabled ? '' : 'off'}" data-wmod-file="${esc(m.file)}">
      <i class="mdot"></i>
      <b class="ellipsis" title="${esc(m.name)}">${esc(m.name)}</b>
      <span>${esc(m.scope === 'shared' ? '共享' : (m.owner || '实例'))}</span>
      <button class="switch ${m.enabled ? 'on' : ''}" data-wmod-toggle="${esc(m.file)}" role="switch" aria-checked="${m.enabled}"><i></i></button>
    </div>`).join('')
}

/* ---------- 联机 ---------- */
function lanLog (line) {
  const box = $('#lanLog')
  if (!box) return
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  box.textContent += `[${t}] ${line}\n`
  box.scrollTop = box.scrollHeight
}

function renderRooms (rooms) {
  const box = $('#roomList')
  if (!rooms.length) {
    box.innerHTML = '<div class="rooms-empty">没有发现房间。确认双方在同一局域网，且房主已开放房间。</div>'
    return
  }
  box.innerHTML = rooms.map(r => `
    <div class="room" data-id="${esc(r.id)}">
      <div class="rinfo">
        <div class="rname">${esc(r.name)}</div>
        <div class="rmeta">${esc(r.ip)}:${esc(r.port)} · ${esc(r.mcver)} · ${r.players}/${r.max} 人</div>
      </div>
      <span class="badge">${esc(r.ping || '局域网')}</span>
      <button class="btn tiny" data-join="${esc(r.ip)}" data-port="${esc(r.port)}">加入</button>
    </div>`).join('')
}

async function refreshLan () {
  const st = await api.lan.status()
  state.hosting = Boolean(st.hosting)
  state.joining = Boolean(st.joining)
  $('#lanIp').textContent = await api.lan.localIP()
  $('#lanTunnel').textContent = st.joining ? '已连接 ' + st.joining : (st.hosting ? '房间已开放' : '未连接')
  $('#btnHost').hidden = state.hosting
  $('#btnStopHost').hidden = !state.hosting
  $('#btnJoin').hidden = state.joining
  $('#btnLeave').hidden = !state.joining
  $('#engineDot').className = 'dot' + (state.hosting || state.joining ? '' : ' off')
  $('#engineText').textContent = state.hosting ? '房主 · 广播中' : state.joining ? '已接入隧道' : '待机 · UDP 4445'
  const lanBadge = $('#lanBadge')
  if (lanBadge) {
    if (state.hosting) { lanBadge.hidden = false; lanBadge.className = 'nav-badge hot'; lanBadge.textContent = '房主' } else if (state.joining) { lanBadge.hidden = false; lanBadge.className = 'nav-badge hot'; lanBadge.textContent = '已接入' } else { lanBadge.hidden = true }
  }
}

/* ---------- 设置 ---------- */
async function loadSettings () {
  state.settings = await api.settings.get()
  $('#setDir').value = state.settings.gameDir || ''
  $('#setJava').value = state.settings.javaPath || ''
  $('#setName').value = state.settings.playerName || 'Steve'
  $('#setMem').value = state.settings.maxMemory || 4096
  $('#setBlur').value = state.settings.glassBlur ?? 26
  $('#blurVal').textContent = (state.settings.glassBlur ?? 26) + ' px'
  document.documentElement.style.setProperty('--blur', (state.settings.glassBlur ?? 26) + 'px')
  $('#accName').textContent = state.settings.playerName || 'Steve'
  $('#accAva').textContent = (state.settings.playerName || 'S').slice(0, 1).toUpperCase()
  document.body.classList.toggle('no-motion', state.settings.liquidMotion === false)
  $('#swMinimize').classList.toggle('on', state.settings.launchMinimize !== false)
  $('#swMinimize').setAttribute('aria-checked', String(state.settings.launchMinimize !== false))
  $('#swMotion').classList.toggle('on', state.settings.liquidMotion !== false)
  $('#swMotion').setAttribute('aria-checked', String(state.settings.liquidMotion !== false))
}

async function saveSettings (patch) {
  state.settings = await api.settings.set(patch)
}

/* ---------- 全盘扫描 ---------- */
async function scanEverything () {
  const t0 = Date.now()
  let r
  try { r = await api.scanAll() } catch (e) { r = { ok: false, installs: [], worlds: [] } }
  state.installs = r.installs || []
  state.worlds = r.worlds || []
  state.versions = flattenVersions(state.installs)
  if (!state.versions.some(v => v.id === state.selectedId)) state.selectedId = state.versions.length ? state.versions[0].id : null
  if ($('#sysDir')) $('#sysDir').textContent = state.settings.gameDir
  if ($('#sysVer')) $('#sysVer').textContent = `${state.installs.length} 处 / ${state.versions.length} 版`
  if ($('#scanHint')) $('#scanHint').textContent = `全盘扫描：${state.installs.length} 处安装 · ${state.worlds.length} 个存档 · ${r.ms || (Date.now() - t0)} ms`
  // 自动识别路径：当前游戏目录里没有版本、而别处扫到了 → 自动切到有版本的那处
  await autoPickGameDir()
  if ($('#worldCount')) $('#worldCount').textContent = `${state.worlds.length} 个存档 · 实时扫描`
  updateStats()
  fillHeroVersion()
  renderVersions()
  renderWorlds()
  if (state.versions.length) await loadMods()
  return r
}

/* ---------- 官方模组商城（Modrinth） ---------- */
const store = { query: '', hits: [], total: 0, offset: 0, loading: false, gameVersion: '', loader: '', index: 'relevance', instanceKey: '', inited: false }

function storeInstances () {
  return (state.versions || []).filter(v => v.kind !== 'bedrock')
}

function loaderOfVersion (v) {
  const id = String((v && v.id) || '').toLowerCase()
  if (id.includes('neoforge')) return 'neoforge'
  if (id.includes('fabric')) return 'fabric'
  if (id.includes('quilt')) return 'quilt'
  if (id.includes('forge')) return 'forge'
  return ''
}

function fmtCount (n) {
  const x = Number(n) || 0
  if (x >= 1e8) return (x / 1e8).toFixed(1) + '亿'
  if (x >= 1e4) return (x / 1e4).toFixed(1) + '万'
  return String(x)
}

/* 长路径缩写：只留最后两段，完整路径放 title */
function shortPath (p) {
  const s = String(p || '')
  if (s.length <= 30) return s
  const parts = s.split(/[\\/]/).filter(Boolean)
  return parts.length > 2 ? '…\\' + parts.slice(-2).join('\\') : s
}

function storeSelected () {
  const key = $('#stInstance') ? $('#stInstance').value : ''
  if (!key) return null
  return storeInstances().find(v => v.installPath + '|' + v.id === key) || null
}

function fillStoreFilters () {
  const verSel = $('#stGameVer')
  const insSel = $('#stInstance')
  if (!verSel || !insSel) return
  const insts = storeInstances()
  const vers = [...new Set(insts.map(v => v.mcVersion).filter(Boolean))]
  vers.sort((a, b) => {
    const pa = String(a).split('.').map(Number)
    const pb = String(b).split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0
      const y = pb[i] || 0
      if (x !== y) return y - x
    }
    return 0
  })
  verSel.innerHTML = `<option value="">全部版本</option>` + vers.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')
  insSel.innerHTML = insts.length
    ? insts.map(v => {
        const ldr = loaderOfVersion(v) || '原版'
        const ver = v.mcVersion || v.id
        const tail = (ver && ver !== v.id ? ver + ' · ' : '') + ldr
        return `<option value="${esc(v.installPath + '|' + v.id)}">${esc(v.id)} · ${esc(tail)}</option>`
      }).join('')
    : `<option value="">没有检测到实例</option>`

  // 默认选当前实例
  const prefer = state.versions.find(v => v.id === state.selectedId) || insts[0]
  if (prefer) insSel.value = prefer.installPath + '|' + prefer.id
  const cur = storeSelected()
  if (cur && !store.gameVersion) {
    store.gameVersion = cur.mcVersion || ''
    verSel.value = store.gameVersion
    if (!store.loader && loaderOfVersion(cur)) { store.loader = loaderOfVersion(cur); $('#stLoader').value = store.loader }
  }
}

async function ensureStore () {
  fillStoreFilters()
  if (store.inited) return
  store.inited = true
  await storeSearch(true)
}

function storeSkeleton (n) {
  const grid = $('#stGrid')
  if (!grid) return
  grid.innerHTML = Array.from({ length: n || 6 }, () => '<div class="st-skel"></div>').join('')
}

async function storeSearch (reset) {
  const grid = $('#stGrid')
  if (!grid || store.loading) return
  store.query = ($('#stSearch') && $('#stSearch').value || '').trim()
  store.gameVersion = ($('#stGameVer') && $('#stGameVer').value) || ''
  store.loader = ($('#stLoader') && $('#stLoader').value) || ''
  store.index = ($('#stIndex') && $('#stIndex').value) || 'relevance'
  store.loading = true
  if ($('#stCount')) $('#stCount').textContent = '搜索中…'
  if (reset) { store.offset = 0; store.hits = []; storeSkeleton(6) }
  const r = await api.store.search({
    query: store.query, gameVersion: store.gameVersion, loader: store.loader,
    index: store.index, offset: store.offset, limit: 20
  })
  store.loading = false
  if (!r.ok) {
    grid.innerHTML = `<div class="st-empty">商城暂时连不上：${esc(r.error || '网络错误')}<br /><span style="opacity:.7">检查下网络，或者点「看热门」重试</span></div>`
    if ($('#stCount')) $('#stCount').textContent = '连接失败'
    return
  }
  store.hits = store.hits.concat(r.hits || [])
  store.total = r.total || store.hits.length
  store.offset = store.hits.length
  renderStoreHits()
}

function renderStoreHits () {
  const grid = $('#stGrid')
  if (!grid) return
  if (!store.hits.length) {
    grid.innerHTML = `<div class="st-empty">没搜到模组。换个关键词，或者把「游戏版本 / 加载器」放宽到全部试试。</div>`
  } else {
    grid.innerHTML = store.hits.map(h => `
      <div class="st-card">
        <div class="st-icon">${h.icon ? `<img src="${esc(h.icon)}" loading="lazy" alt="" />` : '<span>▢</span>'}</div>
        <div class="st-body">
          <div class="st-title"><b>${esc(h.title)}</b><span>by ${esc(h.author || '未知')}</span></div>
          <div class="st-desc">${esc(h.desc || '')}</div>
          <div class="st-tags">${(h.categories || []).slice(0, 4).map(c => `<i>${esc(c)}</i>`).join('')}</div>
          <div class="st-meta">
            <span>↓ ${fmtCount(h.downloads)}</span>
            <span>★ ${fmtCount(h.follows)}</span>
            ${h.clientSide === 'unsupported' ? '<span style="color:#ffb3b3">仅服务端</span>' : ''}
          </div>
          <div class="st-acts">
            <button class="btn tiny primary" data-stinstall="${esc(h.id)}">安装</button>
            <button class="btn tiny ghost" data-stopen="${esc(h.slug || h.id)}">看详情</button>
          </div>
        </div>
      </div>`).join('')
  }
  if ($('#stCount')) {
    $('#stCount').textContent = store.total
      ? `共 ${fmtCount(store.total)} 个结果 · 已显示 ${store.hits.length}`
      : '没有结果'
  }
  const more = $('#btnStMore')
  if (more) more.hidden = !(store.hits.length && store.hits.length < store.total)
}

async function storeInstall (projectId) {
  const hit = store.hits.find(h => h.id === projectId)
  if (!hit) return
  const v = storeSelected()
  if (!v) { toast('先在设置里指一个游戏目录，或去「下载游戏」装一个版本', true); go('download'); return }
  const loader = store.loader || loaderOfVersion(v)
  if (!loader) {
    toast('这个实例是原版（没装 Fabric/Forge），模组加载不了。先装加载器再来商城。', true)
    return
  }
  toast(`正在安装「${hit.title}」…`)
  const r = await api.store.install({
    id: hit.id, gameVersion: v.mcVersion, loader,
    installPath: v.installPath, versionId: v.id
  })
  if (!r.ok) { toast(r.error || '安装失败', true); return }
  toast(`已装 ${r.file} → ${v.id}（${fmtSize(r.bytes)}）`)
  if (r.deps) toast(`提示：这个模组还依赖 ${r.deps} 个前置模组，需要一起装`, true)
  try { await scanEverything() } catch (e) {}
}

/* ---------- 自动识别游戏目录 / Java ---------- */
async function autoPickGameDir () {
  const cur = state.settings.gameDir || ''
  const vers = state.versions || []
  if (!vers.length) return
  if (vers.some(v => v.installPath === cur)) return
  const count = new Map()
  for (const v of vers) count.set(v.installPath, (count.get(v.installPath) || 0) + 1)
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]
  if (!best || !best[0]) return
  await saveSettings({ gameDir: best[0] })
  state.settings.gameDir = best[0]
  if ($('#sysDir')) $('#sysDir').textContent = best[0]
  if ($('#setDir')) $('#setDir').value = best[0]
  toast('已自动识别游戏目录：' + best[0])
}

async function refreshJavaState () {
  if (!api.java) return
  let r
  try { r = await api.java.detect() } catch (e) { return }
  state.javaRows = (r && r.rows) || []
  const el = $('#sideJava')
  if (el) {
    if (r.custom) el.textContent = '自定义'
    else if (state.javaRows.length) el.textContent = 'Java ' + state.javaRows[0].major
    else el.textContent = '启动时自动下载'
  }
  const box = $('#javaList')
  if (box) {
    if (r.custom) box.innerHTML = `<div class="jrow"><b>自定义路径</b><span class="ellipsis">${esc(r.custom)}</span></div>`
    else if (!state.javaRows.length) box.innerHTML = `<div class="jrow warn"><b>本机没找到 Java</b><span>· 首次启动游戏时会自动下载对应版本的运行时（免注册）</span></div>`
    else box.innerHTML = state.javaRows.map(j => `<div class="jrow"><b>Java ${j.major || '?'}</b><span class="ellipsis" title="${esc(j.path)}">${esc(j.path)}</span></div>`).join('')
  }
}

/* ---------- 初始化 ---------- */
async function boot () {
  state.sys = await api.sys()
  $('#sysOs').textContent = state.sys.os
  $('#sysCpu').textContent = state.sys.cpu
  $('#sysMem').textContent = `${state.sys.totalMem} MB / 可用 ${state.sys.freeMem} MB`
  $('#aboutVer').textContent = `Electron ${state.sys.electron} · Node ${state.sys.node}`
  if ($('#appVer')) $('#appVer').textContent = 'v' + (state.sys.version || '1.8.0')
  $('#sysDir').textContent = state.settings.gameDir

  await loadSettings()

  setChannel('java')
  await scanEverything()

  if (state.sys.platform !== 'win32' && !api.isDesktop) {
    // 预览环境标记
  }

  if (api.download && api.download.onProgress) api.download.onProgress(dlOnProgress)
  refreshJavaState()
  api.lan.onRooms((rooms) => { state.rooms = rooms; renderRooms(rooms) })
  api.lan.onLog((line) => { lanLog(line); refreshLan() })
  api.onGameLog((line) => logGame(line))

  logGame('[PCL] 启动器就绪 · ' + (api.isDesktop ? '桌面模式' : '预览模式'))
  if (!api.isDesktop) {
    const badge = document.createElement('div')
    badge.className = 'demo-badge'
    badge.textContent = '网页演示版 · 真实启动与联机在桌面版'
    document.body.appendChild(badge)
  }
  if (!state.versions.length && api.isDesktop) {
    setTimeout(() => toast('没有扫描到游戏实例，去「设置」选一下 .minecraft 目录', true), 900)
  }
}

/* ---------- 下载游戏 ---------- */
const dl = { loaded: false, all: [], latest: {}, filter: 'release', search: '', dir: '', installing: null }

function dlFiltered () {
  let list = dl.all
  if (dl.filter === 'release') list = list.filter(v => v.type === 'release')
  else if (dl.filter === 'snapshot') list = list.filter(v => v.type !== 'release')
  const q = dl.search.trim().toLowerCase()
  if (q) list = list.filter(v => String(v.id).toLowerCase().includes(q))
  return list.slice(0, 240)
}

function renderDl () {
  const box = $('#dlList')
  if (!box) return
  $('#dlLatest').textContent = '最新正式版 ' + (dl.latest.release || '—')
  $('#dlCount').textContent = '清单 ' + dl.all.length + ' 个版本'
  $('#dlDirChip').textContent = '安装到 ' + shortPath(dl.dir || '未设置')
  $('#dlDirChip').title = dl.dir || ''
  if (!dl.loaded) return
  const list = dlFiltered()
  if (!list.length) { box.innerHTML = '<div class="ver-empty">没匹配到版本，换个关键词试试</div>'; return }
  box.innerHTML = list.map(v => {
    const rel = v.type === 'release'
    const date = String(v.releaseTime || '').slice(0, 10)
    const busy = dl.installing === v.id
    const latest = v.id === dl.latest.release ? '<span class="dl-latest">最新</span>' : ''
    return `<div class="dl-row">
      <div class="ver-badge ${rel ? '' : 'old'}">${rel ? 'R' : 'S'}</div>
      <div class="ver-main"><b>${esc(v.id)}${latest}</b><span>${rel ? '正式版' : '快照'} · ${date}</span></div>
      <div class="dl-row-acts">
        <button class="btn tiny ${rel ? 'primary' : 'ghost'}" data-dlinstall="${esc(v.id)}" ${dl.installing ? 'disabled' : ''}>${busy ? '安装中…' : '安装'}</button>
      </div>
    </div>`
  }).join('')
}

async function loadDownload (force) {
  const box = $('#dlList')
  if (!dl.dir) { try { const st = await api.settings.get(); dl.dir = st.gameDir || '' } catch (e) {} }
  if (dl.loaded && !force) { renderDl(); return }
  if (!api.download) {
    box.innerHTML = '<div class="ver-empty">当前环境没有下载模块（网页演示版只能看流程）</div>'
    return
  }
  box.innerHTML = '<div class="ver-empty">正在读取官方版本清单…</div>'
  let r
  try { r = await api.download.list() } catch (e) { r = { ok: false, error: e.message } }
  if (!r || !r.ok) {
    box.innerHTML = `<div class="ver-empty">拉取清单失败：${esc((r && r.error) || '网络不通')}<br>点右上「刷新清单」重试</div>`
    return
  }
  dl.all = r.versions || []
  dl.latest = r.latest || {}
  dl.dir = r.dir || dl.dir
  dl.loaded = true
  renderDl()
}

function dlOnProgress (p) {
  if (!p) return
  const bar = $('#dlBarFill'); const pctEl = $('#dlProgPct'); const txt = $('#dlProgText')
  if (!bar) return
  if (p.phase === 'bytes') { if (p.bytes) txt.textContent = '已下载 ' + fmtSize(p.bytes); return }
  if (p.phase === 'warn') { txt.textContent = p.text || ''; return }
  if (p.phase === 'error') { txt.textContent = p.text || '出错'; return }
  let pct = { manifest: 2, json: 5, client: 14, libs: 20, index: 58, assets: 64, done: 100 }[p.phase]
  if (p.phase === 'libs' && p.total) pct = 20 + (p.done / p.total) * 36
  if (p.phase === 'assets' && p.total) pct = 64 + (p.done / p.total) * 34
  if (pct == null) return
  bar.style.width = pct + '%'
  pctEl.textContent = Math.round(pct) + '%'
  if (p.text) txt.textContent = p.text
}

async function dlInstall (versionId) {
  if (!api.download) { toast('网页演示版不下载真实文件，请用桌面版', true); return }
  if (dl.installing) { toast('已有任务在下载，等它结束', true); return }
  dl.installing = versionId
  renderDl()
  $('#dlProg').hidden = false
  $('#dlProgTitle').textContent = '正在安装 ' + versionId
  $('#dlBarFill').style.width = '2%'
  $('#dlProgPct').textContent = '0%'
  $('#dlProgText').textContent = '读取版本清单…'
  const withAssets = $('#dlAssets') ? $('#dlAssets').checked : true
  let r
  try { r = await api.download.install({ versionId, withAssets }) } catch (e) { r = { ok: false, error: e.message } }
  dl.installing = null
  renderDl()
  if (r && r.ok) {
    $('#dlBarFill').style.width = '100%'
    $('#dlProgPct').textContent = '100%'
    $('#dlProgText').textContent = `安装完成 · ${fmtSize(r.bytes || 0)} · ${r.dir || dl.dir}`
    toast(`已安装 ${versionId}，已设为默认启动版本`)
    await scanEverything()
    const fresh = (state.versions || []).find(v => v.id === versionId && v.installPath === r.dir) ||
      (state.versions || []).find(v => v.id === versionId)
    if (fresh) await setDefaultVersion(versionKey(fresh))
  } else if (r && r.canceled) {
    $('#dlProgText').textContent = '已取消 · 已下文件保留，再点安装可继续'
  } else {
    $('#dlProgText').textContent = '失败：' + ((r && r.error) || '未知错误')
    toast('安装失败：' + ((r && r.error) || ''), true)
  }
}

/* ---------- 事件绑定 ---------- */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target && e.target.id === 'stSearch') { e.preventDefault(); storeSearch(true) }
})

document.addEventListener('change', (e) => {
  const t = e.target
  if (!t) return
  if (t.id === 'stInstance') {
    const v = storeSelected()
    if (v) {
      if (v.mcVersion && $('#stGameVer')) { $('#stGameVer').value = v.mcVersion; store.gameVersion = v.mcVersion }
      const ld = loaderOfVersion(v)
      if (ld && $('#stLoader')) { $('#stLoader').value = ld; store.loader = ld }
      else if ($('#stLoader')) { $('#stLoader').value = ''; store.loader = '' }
    }
    return
  }
  if (t.id === 'stGameVer' || t.id === 'stLoader' || t.id === 'stIndex') storeSearch(true)
})

document.addEventListener('click', async (e) => {
  const nav = e.target.closest('.nav-item')
  if (nav) { go(nav.dataset.view); return }

  const win = e.target.closest('[data-win]')
  if (win) {
    const a = win.dataset.win
    if (a === 'min') api.win.minimize()
    if (a === 'max') api.win.toggleMax()
    if (a === 'close') api.win.close()
    return
  }

  const vc = e.target.closest('.vcard')
  if (vc) { setChannel(vc.dataset.ch); return }

  const run = e.target.closest('[data-run]')
  if (run) {
    const [installId, versionId] = String(run.dataset.run).split('|')
    state.selectedId = versionId
    const v = state.versions.find(x => x.id === versionId && x.installId === installId)
    if (v) state.activeVersion = v
    setChannel('java')
    await launch()
    return
  }

  const playBtn = e.target.closest('[data-play]')
  if (playBtn) {
    const w = state.worlds.find(x => x.id === playBtn.dataset.play)
    if (w) await playWorld(w)
    return
  }
  const vrun = e.target.closest('[data-vrun]')
  if (vrun) {
    pickVersion(vrun.dataset.vrun)
    setChannel('java')
    await launch()
    return
  }
  if (e.target.closest('[data-vdef]')) { await setDefaultVersion(e.target.closest('[data-vdef]').dataset.vdef); return }
  const vopen = e.target.closest('[data-vopen]')
  if (vopen) {
    const [installId, versionId] = String(vopen.dataset.vopen).split('|')
    const v = state.versions.find(x => x.installId === installId && x.id === versionId)
    if (v) await api.versions.open({ installPath: v.installPath, versionId: v.id })
    return
  }
  const vdel = e.target.closest('[data-vdel]')
  if (vdel) {
    const [installId, versionId] = String(vdel.dataset.vdel).split('|')
    const v = state.versions.find(x => x.installId === installId && x.id === versionId)
    if (!v) return
    if (!confirm(`真删除版本 ${versionId} ？\n\n会把整个版本目录（jar、json、mods、natives）彻底删掉，不进回收站、不可恢复。`)) return
    const r = await api.versions.remove({ installPath: v.installPath, versionId: v.id })
    if (r.ok) { toast('已彻底删除 ' + versionId); await scanEverything(); renderVersions(); fillHeroVersion() }
    else toast(r.error || '删除失败', true)
    return
  }
  if (e.target.closest('#btnVerPage')) { go('versions'); return }
  if (e.target.closest('#btnGoDownload')) { go('download'); return }
  const dlf = e.target.closest('[data-dlfilter]')
  if (dlf) {
    dl.filter = dlf.dataset.dlfilter
    $$('#dlFilter button').forEach(b => b.classList.toggle('on', b === dlf))
    renderDl()
    return
  }
  const dlb = e.target.closest('[data-dlinstall]')
  if (dlb) { await dlInstall(dlb.dataset.dlinstall); return }
  if (e.target.closest('#btnDlRefresh')) { dl.loaded = false; await loadDownload(true); toast('清单已刷新'); return }
  if (e.target.closest('#btnDlCancel')) { if (api.download) api.download.cancel(); toast('已请求取消'); return }
  if (e.target.closest('#btnDlOpen')) { await api.shellOpen('game'); return }
  if (e.target.closest('#btnDlDir')) {
    const r = await api.mc.pickDir()
    if (r && r.ok) { dl.dir = r.dir; renderDl(); await scanEverything(); toast('安装目录已切换') }
    return
  }
  if (e.target.closest('#btnImportVer')) {
    const r = await api.versions.importDir()
    if (r.ok) { toast(`导入 ${r.imported.length} 个版本：${r.imported.slice(0, 3).join('、')}`); await scanEverything(); renderVersions(); fillHeroVersion() }
    else if (!r.canceled) toast(r.error || '导入失败', true)
    return
  }
  if (e.target.closest('#btnRescanVer')) { await scanEverything(); renderVersions(); fillHeroVersion(); toast('已重新扫描'); return }
  if (e.target.closest('#btnNewWorld')) { openNewWorld(); return }
  if (e.target.closest('#modalClose') || e.target.closest('#modalCancel')) { closeModal(); return }
  if (e.target.closest('#modalMask') && e.target.id === 'modalMask') { closeModal(); return }
  if (e.target.closest('#nwCheats')) {
    NW.cheats = !NW.cheats
    const b = e.target.closest('#nwCheats'); b.classList.toggle('on', NW.cheats); b.setAttribute('aria-checked', String(NW.cheats))
    return
  }
  if (e.target.closest('#nwBonus')) {
    NW.bonusChest = !NW.bonusChest
    const b = e.target.closest('#nwBonus'); b.classList.toggle('on', NW.bonusChest); b.setAttribute('aria-checked', String(NW.bonusChest))
    return
  }
  if (e.target.closest('#nwHard')) {
    NW.hardcore = !NW.hardcore
    const b = e.target.closest('#nwHard'); b.classList.toggle('on', NW.hardcore); b.setAttribute('aria-checked', String(NW.hardcore))
    return
  }
  const segBtn = e.target.closest('[data-seg-val]')
  if (segBtn) {
    const wrap = segBtn.closest('[data-seg]')
    const name = wrap.dataset.seg
    NW[name] = name === 'generator' ? segBtn.dataset.segVal : Number(segBtn.dataset.segVal)
    $$('button', wrap).forEach(b => b.classList.toggle('on', b === segBtn))
    if (name === 'generator' && $('#nwBiomeWrap')) $('#nwBiomeWrap').hidden = NW.generator !== 'single'
    return
  }
  if (e.target.closest('[data-play-client]') || e.target.closest('#wPlayClient')) {
    const r = await api.platformOpen('bedrock')
    toast(r.msg || '已唤起基岩版客户端', !r.ok)
    return
  }
  if (e.target.closest('#wPlay')) {
    if (state.world) await playWorld(state.world)
    return
  }

  const wcard = e.target.closest('[data-world]')
  if (wcard) { openWorld(wcard.dataset.world); return }

  const pick = e.target.closest('[data-pick]')
  if (pick) {
    const p = (state.pending || [])[Number(pick.dataset.pick)]
    if (!p) return
    const r = await api.mods.installOne({ jarPath: p.meta.path, installPath: p.hit.installPath, versionId: p.hit.versionId })
    if (r.ok) {
      toast(`已装入 ${p.hit.versionId}：${p.meta.file}`)
      state.pending = (state.pending || []).filter(x => x !== p)
      renderPending()
      await loadMods()
    } else toast(r.error || '装入失败', true)
    return
  }

  if (e.target.closest('#btnRescan') || e.target.closest('#btnRescanWorlds')) {
    toast('正在全盘扫描…')
    await scanEverything()
    toast(`扫描完成：${state.installs.length} 处安装 / ${state.worlds.length} 个存档`)
    return
  }

  if (e.target.closest('#launchBtn')) { openWorldPicker(); return }
  if (e.target.closest('#wpickNew')) { closeModal(); openNewWorld(); return }
  if (e.target.closest('#wpickDl')) {
    const wv = (state.pickWorld && state.pickWorld.version) ? String(state.pickWorld.version) : ''
    closeModal(); go('download')
    if (wv) { dl.search = wv; if ($('#dlSearch')) $('#dlSearch').value = wv; dl.filter = 'all'; $$('#dlFilter button').forEach(b => b.classList.toggle('on', b.dataset.dlfilter === 'all')); renderDl() }
    return
  }
  const wpk = e.target.closest('[data-wpick]')
  if (wpk) {
    const w = (state.worlds || []).find(x => x.id === wpk.dataset.wpick)
    if (w) await pickWorldForLaunch(w)
    return
  }
  const wver = e.target.closest('[data-wver]')
  if (wver) {
    const [installId, versionId] = String(wver.dataset.wver).split('|')
    const v = (state.versions || []).find(x => x.installId === installId && x.id === versionId)
    const w = state.pickWorld || null
    closeModal()
    if (v) await playWorldWith(w, v)
    return
  }
  if (e.target.closest('#chipLan')) { go('lan'); return }
  if (e.target.closest('#btnOpenDir') || e.target.closest('[data-act="dir"]')) {
    await api.shellOpen('game'); toast('已打开游戏目录'); return
  }
  if (e.target.closest('#btnOpenLogs') || e.target.closest('[data-act="logs"]')) {
    await api.shellOpen('logs'); toast('已打开日志目录'); return
  }
  if (e.target.closest('[data-act="mods"]')) { go('mods'); return }
  if (e.target.closest('[data-act="lan"]')) { go('lan'); return }

  if (e.target.closest('#btnAddMod')) { addMods(); return }
  if (e.target.closest('#dropzone')) { addMods(); return }

  /* ---- 世界详情 ---- */
  if (e.target.closest('#wCheat')) {
    const b = $('#wCheat')
    const on = !b.classList.contains('on')
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
    return
  }
  if (e.target.closest('#wHardcore')) {
    const b = $('#wHardcore')
    const on = !b.classList.contains('on')
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
    return
  }
  const gr = e.target.closest('[data-gr]')
  if (gr) {
    const on = !gr.classList.contains('on')
    gr.classList.toggle('on', on)
    gr.setAttribute('aria-checked', String(on))
    return
  }
  const wt = e.target.closest('[data-wt]')
  if (wt) {
    state.wTime = wt.dataset.wt
    $$('[data-wt]').forEach(b => b.classList.toggle('primary', b === wt))
    toast('保存后时间改为：' + wt.textContent)
    return
  }
  const ww = e.target.closest('[data-ww]')
  if (ww) {
    state.wWeather = ww.dataset.ww
    $$('[data-ww]').forEach(b => b.classList.toggle('primary', b === ww))
    toast('保存后天气改为：' + ww.textContent)
    return
  }
  const wmt = e.target.closest('[data-wmod-toggle]')
  if (wmt) {
    const box = $('#wModList')
    const r = await api.mods.toggleFor({ file: wmt.dataset.wmodToggle, installPath: box.dataset.install, versionId: box.dataset.version })
    if (!r.ok) toast(r.error || '操作失败', true)
    else { toast(r.enabled ? '已启用 ' + wmt.dataset.wmodToggle : '已停用 ' + wmt.dataset.wmodToggle); if (state.world) renderWorldMods(state.world) }
    return
  }
  if (e.target.closest('#wModAdd')) {
    const box = $('#wModList')
    if (!box || !box.dataset.install) { toast('先等实例识别出来', true); return }
    state.modTarget = { installPath: box.dataset.install, versionId: box.dataset.version }
    const r = await api.mods.pickAndAnalyze()
    if (r && r.ok && r.items) {
      for (const it of r.items) {
        const hit = (it.hits || [])[0]
        if (!hit) { toast(`${it.file} 没有匹配的实例`, true); continue }
        const ins = await api.mods.installOne({ jarPath: it.path, installPath: box.dataset.install, versionId: box.dataset.version })
        toast(ins.ok ? '已加入 ' + it.file : (ins.error || '加入失败'), !ins.ok)
      }
      if (state.world) renderWorldMods(state.world)
    }
    return
  }
  if (e.target.closest('#wModPage')) {
    const box = $('#wModList')
    if (box && box.dataset.install) state.modTarget = { installPath: box.dataset.install, versionId: box.dataset.version }
    go('mods')
    return
  }
  if (e.target.closest('#wSave')) {
    const w = state.world
    if (!w) return
    const rules = {}
    $$('[data-gr]').forEach(b => { rules[b.dataset.gr] = b.classList.contains('on') })
    const patch = {
      gameType: Number($('#wGameType').value),
      difficulty: Number($('#wDifficulty').value),
      allowCommands: $('#wCheat').classList.contains('on'),
      hardcore: $('#wHardcore').classList.contains('on'),
      gamerules: rules
    }
    if (state.wTime) patch.time = state.wTime
    if (state.wWeather) patch.weather = state.wWeather
    const r = await api.worlds.update({ path: w.path, patch })
    if (r.ok) {
      toast('已写入 level.dat：' + (r.changed || []).join(' / '))
      await loadWorlds()
      openWorld(w.id)
    } else toast(r.error || '写入失败（游戏运行中请先退出）', true)
    return
  }
  if (e.target.closest('#wOpen')) {
    const w = state.world
    if (w) { await api.worlds.open({ path: w.path }); toast('已打开存档目录') }
    return
  }
  if (e.target.closest('#wBackup')) {
    const w = state.world
    if (w) {
      toast('正在备份，稍等…')
      const r = await api.worlds.backup({ path: w.path })
      toast(r.ok ? '备份完成：' + (r.backup || '') : (r.error || '备份失败'), !r.ok)
    }
    return
  }
  if (e.target.closest('#wDelete')) {
    const w = state.world
    if (!w) return
    if (!confirm(`确定删除「${w.name}」吗？\n存档会被移到 saves/.pcl-trash，可以手动恢复。`)) return
    const r = await api.worlds.trash({ path: w.path })
    if (r.ok) {
      toast('已删除「' + w.name + '」，可从 .pcl-trash 恢复')
      state.worldId = null
      $('#worldBody').hidden = true
      $('#worldEmpty').hidden = false
      await loadWorlds()
    } else toast(r.error || '删除失败', true)
    return
  }
  if (e.target.closest('#wAddMod')) {
    const w = state.world
    if (!w) return
    const v = state.versions.find(x => x.installPath === w.installPath)
    if (v) state.modTarget = { installId: v.installId, installPath: v.installPath, versionId: v.id }
    go('mods')
    toast('目标实例已切到 ' + (v ? v.id : '该存档所在实例'))
    return
  }

  const tg = e.target.closest('[data-toggle]')
  if (tg) {
    const row = tg.closest('.modrow')
    const t = state.modTarget || {}
    const r = api.mods.toggleFor
      ? await api.mods.toggleFor({ file: row.dataset.file, installPath: t.installPath, versionId: t.versionId })
      : await api.mods.toggle(row.dataset.file)
    if (!r.ok) toast(r.error || '操作失败', true)
    await loadMods()
    return
  }

  const del = e.target.closest('[data-del]')
  if (del) {
    const row = del.closest('.modrow')
    const t = state.modTarget || {}
    const r = api.mods.removeFor
      ? await api.mods.removeFor({ file: row.dataset.file, installPath: t.installPath, versionId: t.versionId })
      : await api.mods.remove(row.dataset.file)
    if (!r.ok) toast(r.error || '删除失败', true)
    else toast('已删除 ' + row.dataset.file)
    await loadMods()
    return
  }

  if (e.target.closest('#btnScan')) {
    await api.lan.scan()
    lanLog('开始扫描局域网房间…')
    return
  }

  const joinBtn = e.target.closest('[data-join]')
  if (joinBtn) {
    const ip = joinBtn.dataset.join
    const port = joinBtn.dataset.port
    const localPort = Number($('#joinLocalPort').value) || 25565
    const r = await api.lan.join({ ip, port, localPort })
    if (r.ok) {
      toast('隧道已建立，游戏内连接 127.0.0.1:' + r.localPort)
      lanLog(`已接入 ${ip}:${port} → 127.0.0.1:${r.localPort}`)
    } else toast(r.error || '接入失败', true)
    refreshLan()
    return
  }

  if (e.target.closest('#btnHost')) {
    const name = $('#hostName').value.trim() || '我的世界'
    const mcPort = Number($('#hostMcPort').value) || 25565
    const port = Number($('#hostPort').value) || 25566
    const r = await api.lan.start({ name, mcPort, port })
    if (r.ok) {
      toast('房间已开放，局域网内可被发现')
    } else toast(r.error || '开放失败', true)
    refreshLan()
    return
  }

  if (e.target.closest('#btnStopHost')) { await api.lan.stop(); toast('房间已关闭'); refreshLan(); return }

  if (e.target.closest('#btnJoin')) {
    const ip = $('#joinIp').value.trim()
    const port = Number($('#joinPort').value) || 25566
    const localPort = Number($('#joinLocalPort').value) || 25565
    if (!ip) { toast('先填房主 IP', true); return }
    const r = await api.lan.join({ ip, port, localPort })
    if (r.ok) {
      toast('隧道已建立：127.0.0.1:' + r.localPort)
    } else toast(r.error || '接入失败', true)
    refreshLan()
    return
  }

  if (e.target.closest('#btnLeave')) { await api.lan.leave(); toast('已断开'); refreshLan(); return }

  if (e.target.closest('#btnPickDir')) {
    const r = await api.mc.pickDir()
    if (r.ok) {
      state.versions = r.versions || []
      $('#setDir').value = r.dir
      updateStats()
      toast('已切换游戏目录')
    }
    return
  }

  if (e.target.closest('#btnStSearch')) { await storeSearch(true); return }

  if (e.target.closest('#btnStPopular')) {
    if ($('#stSearch')) $('#stSearch').value = ''
    if ($('#stGameVer')) $('#stGameVer').value = ''
    if ($('#stLoader')) $('#stLoader').value = ''
    if ($('#stIndex')) $('#stIndex').value = 'downloads'
    await storeSearch(true)
    return
  }

  if (e.target.closest('#btnStReset')) {
    if ($('#stSearch')) $('#stSearch').value = ''
    if ($('#stGameVer')) $('#stGameVer').value = ''
    if ($('#stLoader')) $('#stLoader').value = ''
    if ($('#stIndex')) $('#stIndex').value = 'relevance'
    await storeSearch(true)
    return
  }

  if (e.target.closest('#btnStMore')) { await storeSearch(false); return }

  const stInstall = e.target.closest('[data-stinstall]')
  if (stInstall) { await storeInstall(stInstall.dataset.stinstall); return }

  const stOpen = e.target.closest('[data-stopen]')
  if (stOpen) {
    const url = 'https://modrinth.com/mod/' + stOpen.dataset.stopen
    try {
      const r = await api.openUrl(url)
      if (r && r.ok === false) toast('没能打开浏览器：' + (r.error || '系统拒绝'), true)
      else toast('已在浏览器打开 Modrinth 项目页')
    } catch (err) { toast('打开失败：' + (err.message || err), true) }
    return
  }

  if (e.target.closest('#wBackupGame')) { await doBackupGame(state.world); return }
  if (e.target.closest('#wExport')) { if (state.world) await doExportWorld(state.world); return }
  if (e.target.closest('#wImport')) { if (state.world) await doImportWorld(state.world); return }

  if (e.target.closest('#btnJavaScan')) {
    await refreshJavaState()
    toast(state.javaRows && state.javaRows.length ? `识别到 ${state.javaRows.length} 个 Java` : '本机没装 Java，启动游戏时会自动下载')
    return
  }

  if (e.target.closest('#btnPickJava')) {
    const r = await api.mc.pickJava()
    if (r.ok) { $('#setJava').value = r.javaPath; toast('已设置 Java 路径') }
    return
  }

  if (e.target.closest('#swMinimize')) {
    const on = !$('#swMinimize').classList.contains('on')
    $('#swMinimize').classList.toggle('on', on)
    $('#swMinimize').setAttribute('aria-checked', String(on))
    await saveSettings({ launchMinimize: on })
    toast(on ? '启动后将自动最小化' : '启动后保持启动器在前台')
    return
  }

  if (e.target.closest('#swMotion')) {
    const on = !$('#swMotion').classList.contains('on')
    $('#swMotion').classList.toggle('on', on)
    $('#swMotion').setAttribute('aria-checked', String(on))
    document.body.classList.toggle('no-motion', !on)
    await saveSettings({ liquidMotion: on })
    return
  }
})

/* 设置项实时保存 */
document.addEventListener('input', async (e) => {
  const t = e.target
  if (t.id === 'setBlur') {
    const v = Number(t.value)
    $('#blurVal').textContent = v + ' px'
    document.documentElement.style.setProperty('--blur', v + 'px')
    await saveSettings({ glassBlur: v })
  }
  if (t.id === 'setName') {
    $('#accName').textContent = t.value || 'Steve'
    $('#accAva').textContent = (t.value || 'S').slice(0, 1).toUpperCase()
    await saveSettings({ playerName: t.value })
  }
  if (t.id === 'setMem') await saveSettings({ maxMemory: Number(t.value) || 4096 })
  if (t.id === 'setJava') await saveSettings({ javaPath: t.value })
  if (t.id === 'dlSearch') { dl.search = t.value; renderDl(); return }
  if (t.id === 'globalSearch') {
    state.search = t.value.trim()
    renderMods()
  }
})

/* 顶部搜索：回车直接去商城搜，避免输入框看起来能用其实没反应 */
document.addEventListener('keydown', (e) => {
  if (!e.target || e.target.id !== 'globalSearch' || e.key !== 'Enter') return
  const q = e.target.value.trim()
  if (!q) return
  const box = $('#stSearch')
  if (box) box.value = q
  const wasInited = store.inited
  go('store')
  if (wasInited) { store.hits = []; store.offset = 0; try { storeSearch(true) } catch (err) {} }
})

/* 拖放模组 */
const dz = $('#dropzone')
;['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over') }))
;['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over') }))
dz.addEventListener('drop', async (e) => {
  const files = Array.from(e.dataTransfer.files || [])
  if (!files.length) return
  const paths = files.map(f => (api.getPathForFile ? api.getPathForFile(f) : f.path)).filter(Boolean)
  if (!paths.length) { toast('拖放需要在桌面应用中操作', true); return }
  toast('正在识别 ' + paths.length + ' 个模组…')
  const smart = api.mods.smartAdd
    ? await api.mods.smartAdd(paths)
    : { results: [] }
  let installed = 0; const pending = []
  for (const r of smart.results || []) {
    if (r.status === 'installed') {
      installed++
      toast(`${r.file} → ${r.target.versionId}（${r.target.loader} ${r.target.mcVersion}）`)
    } else if (r.status === 'no-match') {
      toast(`${r.file} 没有可匹配的实例（${r.loader}${r.mcRange ? ' ' + r.mcRange : ''}）`, true)
    } else if (r.status === 'ambiguous') {
      for (const h of r.hits) pending.push({ meta: r, hit: h })
    } else if (r.error) {
      toast(`${r.file}：${r.error}`, true)
    }
  }
  state.pending = (state.pending || []).concat(pending)
  renderPending()
  if (installed) toast(`已自动装入 ${installed} 个模组`)
  await loadMods()
})

/* 液态高光跟随 */
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest('[data-liquid]')
  if (!el) return
  const r = el.getBoundingClientRect()
  el.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%')
  el.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%')
}, { passive: true })

/* 快捷键：Enter 启动 */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && document.activeElement.tagName !== 'INPUT') launch()
  if (e.key === 'F5') { location.reload() }
})

boot()
/* 目标实例切换 */
document.addEventListener('change', async (e) => {
  if (e.target.id === 'nwBiome') { NW.biome = e.target.value; return }
  if (e.target.id === 'heroVersion') {
    pickVersion(e.target.value)
    toast('当前版本：' + (selectedVer() ? selectedVer().id : '—'))
    return
  }
  if (e.target.id === 'modTarget') {
    const [installId, versionId] = String(e.target.value).split('|')
    const v = state.versions.find(x => x.installId === installId && x.id === versionId)
    if (v) {
      state.modTarget = { installId, installPath: v.installPath, versionId }
      state.selectedId = versionId
      await loadMods()
      toast('模组目标：' + versionId)
    }
  }
})
