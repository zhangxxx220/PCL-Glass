'use strict'
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawn } = require('child_process')
const lan = require('./main/lan')
const mc = require('./main/mc')
const scan = require('./main/scan')
const worldops = require('./main/worldops')
const modmeta = require('./main/modmeta')
const worldcreate = require('./main/worldcreate')
const downloader = require('./main/downloader')
const javaRt = require('./main/java')
const modstore = require('./main/modstore')
const backup = require('./main/backup')

let win = null
let settingsFile = null
let settings = {}

const DEFAULTS = {
  gameDir: '',
  javaPath: '',
  playerName: 'Steve',
  maxMemory: 4096,
  glassBlur: 26,
  liquidMotion: true,
  launchMinimize: true,
  autoScan: true
}

function loadSettings () {
  settingsFile = path.join(app.getPath('userData'), 'settings.json')
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) } } catch (e) { settings = { ...DEFAULTS } }
  if (!settings.gameDir) settings.gameDir = mc.defaultGameDir()
}
function saveSettings () {
  try { fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)) } catch (e) {}
}

/* ---------------- 模组 ---------------- */
/* ---------------- Java 运行时 ---------------- */
/** 按版本要求拿到一个可用的 java：设置 → 缓存 → 本机识别 → 自动下载 */
async function ensureJava (mcVersion, log, hintMajor) {
  const say = (s) => { try { log && log(s) } catch (e) {} }
  const major = Number(hintMajor) || javaRt.majorForMc(mcVersion)
  if (settings.javaPath && fs.existsSync(settings.javaPath)) {
    return { path: settings.javaPath, major, source: '设置' }
  }
  const cache = settings.javaRuntime || {}
  if (cache[major] && fs.existsSync(cache[major])) {
    return { path: cache[major], major, source: '已缓存' }
  }
  let rows = []
  try { rows = javaRt.detectAll([settings.gameDir]) } catch (e) { rows = [] }
  const hit = javaRt.pick(rows, major)
  if (hit && hit.major === major) {
    cache[major] = hit.path
    settings.javaRuntime = cache
    saveSettings()
    say(`[PCL] 自动识别到 Java ${hit.major}：${hit.path}`)
    return { path: hit.path, major, source: '自动识别' }
  }
  say(`[PCL] 本机没有可用的 Java ${major}，开始自动下载运行时…`)
  const p = await javaRt.downloadJre(major, say, app.getPath('userData'))
  cache[major] = p
  settings.javaRuntime = cache
  saveSettings()
  return { path: p, major, source: '自动下载' }
}

function versionMeta (dir, id) {
  try { return mc.resolveVersion(dir, id) } catch (e) { return null }
}

function modsDir () { return path.join(settings.gameDir, 'mods') }

function listMods () {
  const dir = modsDir()
  if (!fs.existsSync(dir)) return []
  const rows = []
  for (const name of fs.readdirSync(dir)) {
    const lower = name.toLowerCase()
    if (!lower.endsWith('.jar') && !lower.endsWith('.jar.disabled')) continue
    const abs = path.join(dir, name)
    let size = 0
    try { size = fs.statSync(abs).size } catch (e) {}
    rows.push({
      file: name,
      name: name.replace(/\.jar(\.disabled)?$/i, ''),
      size,
      enabled: lower.endsWith('.jar'),
      path: abs
    })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return rows
}

/* ---------------- 窗口 ---------------- */
function createWindow () {
  win = new BrowserWindow({
    width: Number(process.env.PCL_WIN_W) || 1360,
    height: Number(process.env.PCL_WIN_H) || 880,
    useContentSize: true,
    minWidth: 1080,
    minHeight: 700,
    frame: false,
    show: false,
    backgroundColor: '#06110d',
    titleBarStyle: 'hidden',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 自检模式（PCL_HIDDEN=1）不显示窗口，并关闭后台节流，保证离屏仍正常渲染
      backgroundThrottling: !(process.env.PCL_HIDDEN || process.env.PCL_OFFSCREEN)
    }
  })
  Menu.setApplicationMenu(null)
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  // 自检模式：把窗口挪到屏幕外并隐藏任务栏图标，用户桌面上看不到，但 Chromium 仍正常绘制
  if (process.env.PCL_OFFSCREEN) {
    win.setSkipTaskbar(true)
    win.setPosition(-30000, -30000)
  }
  win.once('ready-to-show', () => { if (!process.env.PCL_HIDDEN) win.show() })

  // 调试：PCL_SHOT=路径 可在无头环境截一张图自检
  if (process.env.PCL_SHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const sels = String(process.env.PCL_SHOT_CLICKS || process.env.PCL_SHOT_CLICK || '').split('||').map(s => s.trim()).filter(Boolean)
          for (const sel of sels) {
            await win.webContents.executeJavaScript(
              `(function(){var el=document.querySelector(${JSON.stringify(sel)});if(el)el.click();return !!el})()`
            )
            await new Promise(r => setTimeout(r, Number(process.env.PCL_SHOT_WAIT || 600)))
          }
          const img = await win.webContents.capturePage()
          fs.writeFileSync(process.env.PCL_SHOT, img.toPNG())
        } catch (e) { console.error(e) }
        if (process.env.PCL_SHOT_EXIT) app.quit()
      }, Number(process.env.PCL_SHOT_DELAY || 2400))
    })
  }
  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }))
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }))
  win.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') win.webContents.toggleDevTools()
  })
}

const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload) }

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.pcl.glass.launcher')
  loadSettings()
  lan.setHandlers({
    onRooms: (rooms) => send('lan:rooms', rooms),
    onLog: (line) => send('lan:log', line)
  })
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { lan.dispose(); if (process.platform !== 'darwin') app.quit() })

/* ---------------- IPC ---------------- */
ipcMain.handle('win:minimize', () => win && win.minimize())
ipcMain.handle('win:toggleMax', () => {
  if (!win) return false
  if (win.isMaximized()) win.unmaximize(); else win.maximize()
  return win.isMaximized()
})
ipcMain.handle('win:close', () => win && win.close())

ipcMain.handle('sys:info', () => ({
  os: `${os.type()} ${os.release()}`.trim(),
  platform: process.platform,
  arch: process.arch,
  cpu: (os.cpus()[0] || {}).model || '未知 CPU',
  totalMem: Math.round(os.totalmem() / 1024 / 1024),
  freeMem: Math.round(os.freemem() / 1024 / 1024),
  hostname: os.hostname(),
  electron: process.versions.electron,
  node: process.versions.node,
  version: app.getVersion()
}))

ipcMain.handle('settings:get', () => ({ ...settings }))
ipcMain.handle('settings:set', (e, patch) => {
  settings = { ...settings, ...(patch || {}) }
  saveSettings()
  return { ...settings }
})

ipcMain.handle('mc:versions', () => {
  try {
    return { ok: true, dir: settings.gameDir, versions: mc.listVersions(settings.gameDir) }
  } catch (e) {
    return { ok: false, dir: settings.gameDir, versions: [], error: e.message }
  }
})

ipcMain.handle('mc:pickDir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: '选择 .minecraft 目录' })
  if (r.canceled || !r.filePaths[0]) return { ok: false }
  settings.gameDir = r.filePaths[0]
  saveSettings()
  return { ok: true, dir: settings.gameDir, versions: mc.listVersions(settings.gameDir) }
})

ipcMain.handle('mc:pickJava', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    title: '选择 javaw.exe / java'
  })
  if (r.canceled || !r.filePaths[0]) return { ok: false }
  settings.javaPath = r.filePaths[0]
  saveSettings()
  return { ok: true, javaPath: settings.javaPath }
})

ipcMain.handle('mc:launch', async (e, { id, installPath }) => {
  if (!id) return { ok: false, error: '未选择版本' }
  const dir = installPath || settings.gameDir
  send('mc:log', `[PCL] 准备启动 ${id}（${dir}）`)
  try {
    // 启动前做版本隔离同步：只呈现当前实例的私有模组
    try { modmeta.syncBeforeLaunch(dir, id, (l) => send('mc:log', l)) } catch (err) {}
    const meta = versionMeta(dir, id)
    const jr = await ensureJava(meta && meta.mcVersion, (l) => send('mc:log', l), meta && meta.javaVersion && meta.javaVersion.majorVersion)
    send('mc:log', `[PCL] 使用 Java：${jr.path}（${jr.source}）`)
    const res = await mc.launch(dir, id, {
      javaPath: jr.path,
      playerName: settings.playerName,
      maxMemory: settings.maxMemory
    }, (line) => send('mc:log', line))
    if (res.ok && settings.launchMinimize !== false) {
      setTimeout(() => { if (win && !win.isDestroyed()) win.minimize() }, 1500)
    }
    return res
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

ipcMain.handle('mods:list', () => ({ dir: modsDir(), mods: listMods() }))

ipcMain.handle('mods:add', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '添加模组',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Minecraft 模组', extensions: ['jar', 'zip'] }]
  })
  if (r.canceled) return { ok: false, added: [] }
  const dir = modsDir()
  fs.mkdirSync(dir, { recursive: true })
  const added = []
  for (const src of r.filePaths) {
    const base = path.basename(src)
    const dest = path.join(dir, base)
    try {
      fs.copyFileSync(src, dest)
      added.push(base)
    } catch (err) {
      return { ok: false, error: err.message, added }
    }
  }
  return { ok: true, added, mods: listMods() }
})

ipcMain.handle('mods:addPaths', (e, paths) => {
  const dir = modsDir()
  fs.mkdirSync(dir, { recursive: true })
  const added = []
  for (const src of paths || []) {
    try {
      fs.copyFileSync(src, path.join(dir, path.basename(src)))
      added.push(path.basename(src))
    } catch (err) { /* 忽略单个失败 */ }
  }
  return { ok: true, added, mods: listMods() }
})

ipcMain.handle('mods:toggle', (e, file) => {
  const dir = modsDir()
  const abs = path.join(dir, file)
  const next = file.toLowerCase().endsWith('.jar') ? abs + '.disabled' : abs.replace(/\.disabled$/i, '')
  try { fs.renameSync(abs, next) } catch (err) { return { ok: false, error: err.message } }
  return { ok: true, mods: listMods() }
})

ipcMain.handle('mods:remove', (e, file) => {
  try { fs.unlinkSync(path.join(modsDir(), file)) } catch (err) { return { ok: false, error: err.message } }
  return { ok: true, mods: listMods() }
})

ipcMain.handle('shell:open', (e, target) => {
  const map = { mods: modsDir(), game: settings.gameDir, logs: path.join(settings.gameDir, 'logs') }
  const p = map[target] || target
  if (!fs.existsSync(p)) { try { fs.mkdirSync(p, { recursive: true }) } catch (err) {} }
  shell.openPath(p)
  return { ok: true, path: p }
})

ipcMain.handle('shell:external', async (e, url) => {
  try {
    const u = String(url || '')
    if (!/^https?:\/\//i.test(u)) return { ok: false, error: '只允许打开 http/https 链接' }
    await shell.openExternal(u)
    return { ok: true }
  } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('platform:open', async (e, kind) => {
  if (kind === 'win') {
    try {
      await shell.openExternal('minecraft://')
      return { ok: true, msg: '已唤起 Minecraft for Windows（需已在微软商店安装）' }
    } catch (err) {
      return { ok: false, msg: '未检测到 Microsoft Store 版 Minecraft' }
    }
  }
  if (kind === 'bedrock') {
    try {
      await shell.openExternal('minecraft://')
      return { ok: true, msg: '已唤起基岩版（需要 Xbox 登录）' }
    } catch (err) {
      return { ok: false, msg: '未检测到基岩版客户端' }
    }
  }
  return { ok: false, msg: '未知平台' }
})

ipcMain.handle('lan:start', async (e, opts) => lan.startHost(opts || {}))
ipcMain.handle('lan:stop', () => { lan.stopHost(); return { ok: true } })
ipcMain.handle('lan:join', async (e, opts) => lan.startJoin(opts || {}))
ipcMain.handle('lan:leave', () => { lan.stopJoin(); return { ok: true } })
ipcMain.handle('lan:scan', () => { lan.startDiscovery(); return { ok: true } })
ipcMain.handle('lan:stopScan', () => { lan.stopDiscovery(); return { ok: true } })
ipcMain.handle('lan:status', () => lan.status())
ipcMain.handle('lan:localIP', () => {
  const ifs = os.networkInterfaces()
  for (const k of Object.keys(ifs)) {
    for (const it of ifs[k] || []) if (it.family === 'IPv4' && !it.internal) return it.address
  }
  return '127.0.0.1'
})
/* ---------------- 多平台安装 / 世界 / 智能模组 ---------------- */
let lastInstalls = []
let lastWorlds = []

ipcMain.handle('scan:all', async () => {
  const t0 = Date.now()
  try {
    lastInstalls = scan.scanInstalls()
    lastWorlds = scan.scanWorlds(lastInstalls)
  } catch (e) {
    return { ok: false, error: e.message, installs: [], worlds: [], ms: Date.now() - t0 }
  }
  return { ok: true, installs: lastInstalls, worlds: lastWorlds, ms: Date.now() - t0 }
})

ipcMain.handle('world:list', () => {
  try {
    lastInstalls = scan.scanInstalls()
    lastWorlds = scan.scanWorlds(lastInstalls)
    return { ok: true, worlds: lastWorlds }
  } catch (e) { return { ok: false, worlds: [], error: e.message } }
})

ipcMain.handle('world:update', (e, { path: wpath, patch }) => {
  const savesDir = path.join(path.dirname(wpath))
  const r = worldops.updateWorld(wpath, patch || {})
  return { ...r, savesDir }
})

ipcMain.handle('world:trash', (e, { path: wpath }) => {
  try {
    const savesDir = path.join(path.dirname(wpath))
    return { ...worldops.trashWorld(wpath, savesDir), savesDir }
  } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('world:backup', (e, { path: wpath }) => {
  try {
    const savesDir = path.join(path.dirname(wpath))
    return worldops.backupWorld(wpath, savesDir)
  } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('world:trashList', (e, { savesDir }) => ({ ok: true, items: worldops.listTrash(savesDir) }))
ipcMain.handle('world:restore', (e, { path: tpath, savesDir }) => {
  try { return worldops.restoreWorld(tpath, savesDir) } catch (err) { return { ok: false, error: err.message } }
})
ipcMain.handle('world:open', (e, { path: wpath }) => { shell.openPath(wpath); return { ok: true } })

/* ---------- 新建世界（官方存档格式） ---------- */
ipcMain.handle('world:create', (e, opts = {}) => {
  try {
    const installPath = opts.installPath || settings.gameDir
    const saves = path.join(installPath, 'saves')
    fs.mkdirSync(saves, { recursive: true })
    const vId = opts.versionId || ''
    // 找客户端 jar：自身 → 继承链
    const jars = []
    let cur = vId
    for (let i = 0; i < 6 && cur; i++) {
      jars.push(path.join(installPath, 'versions', cur, cur + '.jar'))
      let meta = null
      try { meta = JSON.parse(fs.readFileSync(path.join(installPath, 'versions', cur, cur + '.json'), 'utf8')) } catch (err) { break }
      if (meta.jar) jars.push(path.join(installPath, 'versions', meta.jar, meta.jar + '.jar'))
      cur = meta.inheritsFrom
    }
    const mcver = (() => {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(installPath, 'versions', vId, vId + '.json'), 'utf8'))
        return m.inheritsFrom || m.id || vId
      } catch (err) { return vId }
    })()
    const dv = worldcreate.dataVersionFor(jars, mcver)
    const r = worldcreate.createWorld(saves, {
      name: opts.name,
      gameType: opts.gameType,
      difficulty: opts.difficulty,
      hardcore: opts.hardcore,
      cheats: opts.cheats,
      generator: opts.generator,
      biome: opts.biome,
      bonusChest: opts.bonusChest,
      seed: opts.seed,
      versionName: dv.name,
      dataVersion: dv.dv,
      dvSource: dv.source
    })
    if (r.ok) {
      lastInstalls = scan.scanInstalls()
      lastWorlds = scan.scanWorlds(lastInstalls)
    }
    return { ...r, worlds: lastWorlds }
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

/* ---------- 版本管理 ---------- */
ipcMain.handle('version:setDefault', (e, { installPath, versionId }) => {
  settings.lastVersion = { installPath, versionId }
  saveSettings()
  return { ok: true }
})

ipcMain.handle('version:delete', (e, { installPath, versionId }) => {
  const src = path.join(installPath, 'versions', versionId)
  if (!fs.existsSync(src)) return { ok: false, error: '版本目录不存在' }
  try {
    fs.rmSync(src, { recursive: true, force: true, maxRetries: 3 })
  } catch (err) {
    return { ok: false, error: '删除失败：' + err.message }
  }
  return { ok: true, removed: src, permanent: true }
})

ipcMain.handle('version:open', (e, { installPath, versionId }) => {
  shell.openPath(path.join(installPath, 'versions', versionId))
  return { ok: true }
})

/* 从别的 .minecraft 导入版本（含 jar 与 json） */
ipcMain.handle('version:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择要导入的 .minecraft 目录（或某个版本文件夹）',
    properties: ['openDirectory']
  })
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
  let base = r.filePaths[0]
  if (path.basename(base).toLowerCase() === 'versions') base = path.dirname(base)
  // 用户可能直接选了某个版本目录
  if (fs.existsSync(path.join(base, path.basename(base) + '.json'))) base = path.dirname(path.dirname(base))
  const targetRoot = settings.gameDir
  if (!targetRoot) return { ok: false, error: '还没设置主游戏目录' }
  if (path.resolve(base) === path.resolve(targetRoot)) return { ok: false, error: '这就是当前主目录' }

  const vdir = path.join(base, 'versions')
  if (!fs.existsSync(vdir)) return { ok: false, error: '该目录下没有 versions 文件夹' }
  const list = fs.readdirSync(vdir, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.'))
  if (!list.length) return { ok: false, error: '没有可导入的版本' }

  const imported = []
  for (const d of list) {
    const src = path.join(vdir, d.name)
    if (!fs.existsSync(path.join(src, d.name + '.json'))) continue
    const dest = path.join(targetRoot, 'versions', d.name)
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.cpSync(src, dest, { recursive: true, force: true })
      imported.push(d.name)
    } catch (err) {}
  }
  return { ok: imported.length > 0, imported, versions: scan.listVersions(targetRoot) }
})

/* ---------------- 版本下载（官方源） ---------------- */
/* ---------------- 官方模组商城（Modrinth） ---------------- */
ipcMain.handle('store:search', async (e, o) => {
  try { return await modstore.search(o || {}) } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('store:versions', async (e, o) => {
  try { return await modstore.versions(o || {}) } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('store:install', async (e, o) => {
  try {
    const r = await modstore.install(o || {})
    if (r.ok) send('mc:log', `[PCL] 商城装模组：${r.file} → ${r.dir}`)
    return r
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

/* ---------------- 存档转移 / 整机备份 ---------------- */
ipcMain.handle('backup:drives', async () => ({ ok: true, drives: backup.listDrives() }))

ipcMain.handle('backup:pickDir', async (e, o) => {
  const props = ['openDirectory', 'createDirectory']
  const r = await dialog.showOpenDialog(win, {
    properties: props,
    title: (o && o.title) || '选择目标文件夹',
    defaultPath: (o && o.defaultPath) || undefined
  })
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
  return { ok: true, dir: r.filePaths[0] }
})

ipcMain.handle('backup:pickZip', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    title: '选择存档压缩包',
    filters: [{ name: '存档压缩包', extensions: ['zip'] }]
  })
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
  return { ok: true, zip: r.filePaths[0] }
})

ipcMain.handle('backup:world', async (e, { worldPath, name, targetDir }) => {
  try { return backup.exportWorld(worldPath, name, targetDir) } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('backup:import', async (e, { savesDir, zip }) => {
  try {
    let file = zip
    if (!file) {
      const picked = await dialog.showOpenDialog(win, {
        properties: ['openFile'], title: '选择存档压缩包',
        filters: [{ name: '存档压缩包', extensions: ['zip'] }]
      })
      if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true }
      file = picked.filePaths[0]
    }
    return backup.importWorld(file, savesDir)
  } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('backup:game', async (e, { gameDir, targetDir }) => {
  try {
    const r = backup.backupGame(gameDir, targetDir, (l) => send('mc:log', l))
    return r
  } catch (err) { return { ok: false, error: err.message } }
})

ipcMain.handle('java:detect', async () => {
  let rows = []
  try { rows = javaRt.detectAll([settings.gameDir]) } catch (e) {}
  return { ok: true, rows, custom: settings.javaPath || '', cached: settings.javaRuntime || {} }
})

ipcMain.handle('java:download', async (e, { mcVersion }) => {
  try {
    const meta = versionMeta(settings.gameDir, mcVersion)
    const jr = await ensureJava(mcVersion, (l) => send('mc:log', l), meta && meta.javaVersion && meta.javaVersion.majorVersion)
    return { ok: true, ...jr }
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

ipcMain.handle('download:list', async () => {
  try {
    const r = await downloader.listVersions()
    return { ok: true, dir: settings.gameDir, latest: r.latest, versions: r.versions }
  } catch (e) {
    return { ok: false, error: e.message, versions: [] }
  }
})

ipcMain.handle('download:install', async (e, opts = {}) => {
  const target = opts.dir || settings.gameDir || mc.defaultGameDir()
  fs.mkdirSync(target, { recursive: true })
  const send = (p) => { try { if (win && !win.isDestroyed()) win.webContents.send('download:progress', p) } catch (err) {} }
  const r = await downloader.installVersion(target, {
    versionId: opts.versionId,
    withAssets: opts.withAssets !== false
  }, send)
  let versions = []
  if (r.ok) { try { versions = mc.listVersions(target) } catch (err) {} }
  return { ...r, dir: target, versions }
})

ipcMain.handle('download:cancel', () => downloader.cancel())

/* 直接进入某个世界：挑该目录下最匹配的版本并带上 quickPlay 参数 */
ipcMain.handle('world:play', async (e, { installPath, folder, worldVersion, versionId }) => {
  if (!installPath || !folder) return { ok: false, error: '缺少存档路径' }
  let versions = []
  try { versions = scan.listVersions(installPath) } catch (err) { return { ok: false, error: err.message } }
  if (!versions.length) return { ok: false, error: '这个目录里没有可启动的版本，先装一个 Java 版实例' }
  const pick = (versionId && versions.find(v => v.id === versionId)) ||
    versions.find(v => v.mcVersion === worldVersion) ||
    versions.slice().sort((a, b) => String(b.releaseTime).localeCompare(String(a.releaseTime)))[0]
  send('mc:log', `[PCL] 进入世界「${folder}」· 版本 ${pick.id}`)
  try {
    try { modmeta.syncBeforeLaunch(installPath, pick.id, (l) => send('mc:log', l)) } catch (err) {}
    const pmeta = versionMeta(installPath, pick.id)
    const jr = await ensureJava(pick.mcVersion, (l) => send('mc:log', l), pmeta && pmeta.javaVersion && pmeta.javaVersion.majorVersion)
    send('mc:log', `[PCL] 使用 Java：${jr.path}（${jr.source}）`)
    const res = await mc.launch(installPath, pick.id, {
      javaPath: jr.path,
      playerName: settings.playerName,
      maxMemory: settings.maxMemory,
      quickPlayWorld: folder
    }, (line) => send('mc:log', line))
    if (res.ok && settings.launchMinimize !== false) {
      setTimeout(() => { if (win && !win.isDestroyed()) win.minimize() }, 1500)
    }
    return { ...res, versionId: pick.id, mcVersion: pick.mcVersion, direct: mc.semverGte(pick.mcVersion, '1.20') }
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

/* ---- 模组按实例 ---- */
function listModsFor (installPath, versionId) {
  const owner = modmeta.readOwner(installPath)
  const seen = new Set()
  const rows = []
  const scanDir = (dir, scope) => {
    if (!fs.existsSync(dir)) return
    for (const n of fs.readdirSync(dir)) {
      const lower = n.toLowerCase()
      if (!lower.endsWith('.jar') && !lower.endsWith('.jar.disabled')) continue
      const who = owner[n] || (scope === 'instance' ? versionId : null)
      if (scope === 'shared' && who && who !== versionId) continue
      if (seen.has(n)) continue
      seen.add(n)
      const abs = path.join(dir, n)
      let size = 0
      try { size = fs.statSync(abs).size } catch (err) {}
      rows.push({
        file: n,
        name: n.replace(/\.jar(\.disabled)?$/i, ''),
        size,
        enabled: lower.endsWith('.jar'),
        scope,
        owner: who || '',
        path: abs
      })
    }
  }
  scanDir(modmeta.versionModsDir(installPath, versionId), 'instance')
  scanDir(path.join(installPath, 'mods'), 'shared')
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return { ok: true, dir: modmeta.versionModsDir(installPath, versionId), sharedDir: path.join(installPath, 'mods'), mods: rows }
}

ipcMain.handle('mods:forInstance', (e, { installPath, versionId }) => listModsFor(installPath, versionId))

ipcMain.handle('mods:toggleFor', (e, { file, installPath, versionId }) => {
  const cands = [modmeta.versionModsDir(installPath, versionId), path.join(installPath, 'mods')]
  for (const d of cands) {
    const abs = path.join(d, file)
    if (!fs.existsSync(abs)) continue
    const next = file.toLowerCase().endsWith('.jar') ? abs + '.disabled' : abs.replace(/\.disabled$/i, '')
    try { fs.renameSync(abs, next) } catch (err) { return { ok: false, error: err.message } }
    return listModsFor(installPath, versionId)
  }
  return { ok: false, error: '文件不存在' }
})

ipcMain.handle('mods:removeFor', (e, { file, installPath, versionId }) => {
  const cands = [modmeta.versionModsDir(installPath, versionId), path.join(installPath, 'mods')]
  for (const d of cands) {
    const abs = path.join(d, file)
    if (!fs.existsSync(abs)) continue
    try { fs.unlinkSync(abs) } catch (err) { return { ok: false, error: err.message } }
    const owner = modmeta.readOwner(installPath)
    if (owner[file]) { delete owner[file]; try { fs.writeFileSync(path.join(installPath, 'mods', '.pcl-owner.json'), JSON.stringify(owner, null, 2)) } catch (err) {} }
    return listModsFor(installPath, versionId)
  }
  return { ok: false, error: '文件不存在' }
})

/* 分析 jar：判断加载器、游戏版本、可装入哪些实例 */
ipcMain.handle('mods:analyze', (e, { paths }) => {
  const out = []
  for (const p of paths || []) {
    try {
      const meta = modmeta.parseJar(p)
      const hits = modmeta.matchInstances(meta, lastInstalls)
      out.push({ ...meta, hits })
    } catch (err) {
      out.push({ path: p, file: path.basename(p), loader: 'Unknown', error: err.message, hits: [] })
    }
  }
  return { ok: true, items: out }
})

ipcMain.handle('mods:pickAndAnalyze', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择模组文件（支持多选）',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Minecraft 模组', extensions: ['jar'] }]
  })
  if (r.canceled) return { ok: false, canceled: true, items: [] }
  const items = []
  for (const p of r.filePaths) {
    let meta = { file: path.basename(p), path: p, loader: 'Unknown', hits: [] }
    try {
      meta = { ...modmeta.parseJar(p) }
      meta.hits = modmeta.matchInstances(meta, lastInstalls)
    } catch (err) { meta.error = err.message }
    items.push(meta)
  }
  return { ok: true, items }
})

ipcMain.handle('mods:installOne', (e, { jarPath, installPath, versionId }) => {
  try {
    const dest = modmeta.installToInstance(jarPath, installPath, versionId)
    return { ...listModsFor(installPath, versionId), installed: dest }
  } catch (err) { return { ok: false, error: err.message } }
})

/* 拖入即装：唯一匹配直接落库，多个匹配返回候选 */
ipcMain.handle('mods:smartAdd', (e, { paths }) => {
  const results = []
  for (const p of paths || []) {
    let meta
    try { meta = modmeta.parseJar(p) } catch (err) {
      results.push({ file: path.basename(p), path: p, status: 'error', error: err.message, hits: [] })
      continue
    }
    const hits = modmeta.matchInstances(meta, lastInstalls)
    if (hits.length === 1) {
      try {
        modmeta.installToInstance(p, hits[0].installPath, hits[0].versionId)
        results.push({ ...meta, hits, status: 'installed', target: hits[0] })
      } catch (err) {
        results.push({ ...meta, hits, status: 'error', error: err.message })
      }
    } else if (hits.length === 0) {
      results.push({ ...meta, hits, status: 'no-match' })
    } else {
      results.push({ ...meta, hits, status: 'ambiguous' })
    }
  }
  return { ok: true, results }
})
