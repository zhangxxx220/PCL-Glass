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
