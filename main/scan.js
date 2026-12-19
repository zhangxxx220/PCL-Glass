'use strict'
/**
 * 全盘安装探测 + 世界（存档）扫描
 * 支持：官方启动器(JVM/UWP)、PCL、HMCL、Prism/MultiMC、CurseForge、Modrinth、网易版、基岩版、自定义目录
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const nbt = require('./nbt')

const IS_WIN = process.platform === 'win32'
const HOME = os.homedir()
const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming')
const LOCALAPP = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local')

function exists (p) { try { return fs.existsSync(p) } catch (e) { return false } }
function isDir (p) { try { return fs.statSync(p).isDirectory() } catch (e) { return false } }

/* ---------------- 平台特征识别 ---------------- */
function detectProvider (dir) {
  const low = dir.toLowerCase()
  if (/mclDownload|netease|netgame/.test(low) || exists(path.join(dir, 'netease_mc.json')) ||
      exists(path.join(dir, '..', 'MCLauncher.exe'))) return 'netease'
  if (/microsoft\.4297127d64ec6|minecraftlauncher/.test(low)) return 'official'
  if (/prismlauncher/.test(low)) return 'prism'
  if (/multimc/.test(low)) return 'multimc'
  if (/curseforge/.test(low)) return 'curseforge'
  if (/theseus|modrinth/.test(low)) return 'modrinth'
  if (exists(path.join(dir, 'PCL.ini')) || /\.minecraft-pcl|pcl/i.test(path.basename(path.dirname(dir)) + path.basename(dir))) return 'pcl'
  if (exists(path.join(dir, 'hmcl.json')) || exists(path.join(dir, '.hmcl.json'))) return 'hmcl'
  if (/\.minecraft$/.test(low)) return 'official'
  return 'custom'
}

const PROVIDER_LABEL = {
  official: '官方启动器',
  pcl: 'PCL',
  hmcl: 'HMCL',
  prism: 'Prism Launcher',
  multimc: 'MultiMC',
  curseforge: 'CurseForge',
  modrinth: 'Modrinth',
  netease: '网易版',
  bedrock: '基岩版',
  custom: '自定义目录'
}

/* ---------------- Java 目录候选 ---------------- */
function rootCandidates () {
  const list = []
  const push = (p) => { if (p) list.push(p) }

  push(path.join(APPDATA, '.minecraft'))
  push(path.join(APPDATA, '.minecraft-pcl'))
  push(path.join(APPDATA, '.minecraft-hmcl'))
  push(path.join(HOME, '.minecraft'))
  push(path.join(HOME, 'Library', 'Application Support', 'minecraft'))

  // 官方启动器（UWP 容器）
  for (const pkg of ['Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'Microsoft.MinecraftLauncher_8wekyb3d8bbwe']) {
    push(path.join(LOCALAPP, 'Packages', pkg, 'LocalCache', 'Local', '.minecraft'))
    push(path.join(LOCALAPP, 'Packages', pkg, 'LocalState', '.minecraft'))
  }

  // 第三方启动器实例目录
  push(path.join(APPDATA, 'PrismLauncher', 'instances'))
  push(path.join(APPDATA, 'MultiMC', 'instances'))
  push(path.join(HOME, 'curseforge', 'minecraft', 'Instances'))
  push(path.join(HOME, 'Documents', 'curseforge', 'minecraft', 'Instances'))
  push(path.join(APPDATA, 'com.modrinth.theseus', 'profiles'))

  // 显式追加（测试/自定义）
  if (process.env.PCL_SCAN_EXTRA) {
    for (const p of process.env.PCL_SCAN_EXTRA.split(path.delimiter)) if (p) push(p)
  }
  return list
}

/* ---------------- 盘符浅扫 ---------------- */
function driveRoots () {
  if (!IS_WIN) return ['/']
  const roots = []
  for (let c = 67; c <= 90; c++) {
    const d = String.fromCharCode(c) + ':\\'
    if (exists(d)) roots.push(d)
  }
  return roots
}

const SKIP_DIRS = /^(windows|program files|program files \(x86\)|programdata|system volume information|\$recycle\.bin|node_modules|\.git|appdata|users|perflogs|msocache|recovery|intel|amd|nvidia)$/i

function shallowScan (maxDepth = 3, budgetMs = 9000) {
  const found = []
  const seen = new Set()
  const queue = driveRoots().map(d => ({ dir: d, depth: 0 }))
  let visited = 0
  const t0 = Date.now()
  while (queue.length && visited < 5000 && Date.now() - t0 < budgetMs) {
    const { dir, depth } = queue.shift()
    visited++
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch (e) { continue }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const full = path.join(dir, e.name)
      if (SKIP_DIRS.test(e.name)) {
        // Users 目录仍要进一层，AppData 下的 .minecraft 已由候选列表覆盖
        if (/^users$/i.test(e.name) && depth === 0) queue.push({ dir: full, depth: depth + 1 })
        continue
      }
      const isMcDir = e.name === '.minecraft' || /^\.minecraft[-_.]/i.test(e.name) ||
        /^(minecraft|mc|我的世界)$/i.test(e.name)
      if (isMcDir && (exists(path.join(full, 'versions')) || exists(path.join(full, 'saves')) || exists(path.join(full, 'assets')))) {
        if (!seen.has(full)) { seen.add(full); found.push(full) }
      }
      if (depth < maxDepth) queue.push({ dir: full, depth: depth + 1 })
    }
  }
  return found
}

/* ---------------- 版本 / 实例 ---------------- */
function detectLoader (json) {
  const libs = ((json && json.libraries) || []).map(l => (l.name || '')).join(' ').toLowerCase()
  if (libs.includes('fabric-loader')) return 'Fabric'
  if (libs.includes('quilt-loader')) return 'Quilt'
  if (libs.includes('neoforge')) return 'NeoForge'
  if (libs.includes('forge')) return 'Forge'
  if (libs.includes('optifine')) return 'OptiFine'
  return 'Vanilla'
}

function listVersions (gameDir) {
  const dir = path.join(gameDir, 'versions')
  if (!isDir(dir)) return []
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const jsonFile = path.join(dir, entry.name, entry.name + '.json')
    let meta = null
    try { meta = JSON.parse(fs.readFileSync(jsonFile, 'utf8')) } catch (e) { continue }
    out.push({
      id: entry.name,
      type: meta.type || 'release',
      mcVersion: meta.inheritsFrom || meta.id || entry.name,
      loader: detectLoader(meta),
      releaseTime: meta.releaseTime || '',
      hasJar: exists(path.join(dir, entry.name, entry.name + '.jar')) || Boolean(meta.inheritsFrom)
    })
  }
  out.sort((a, b) => String(b.releaseTime).localeCompare(String(a.releaseTime)))
  return out
}

/* ---------------- 基岩版 ---------------- */
const BEDROCK_PKGS = ['Microsoft.MinecraftUWP_8wekyb3d8bbwe', 'Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe']

function bedrockInstall () {
  for (const pkg of BEDROCK_PKGS) {
    const base = path.join(LOCALAPP, 'Packages', pkg)
    const state = path.join(base, 'LocalState')
    if (isDir(state)) {
      return {
        id: 'bedrock-uwp',
        path: path.join(state, 'games', 'com.mojang'),
        provider: 'bedrock',
        label: '基岩版 · Microsoft Store',
        kind: 'bedrock',
        worldDir: path.join(state, 'games', 'com.mojang', 'minecraftWorlds'),
        versions: [],
        note: 'UWP 沙箱安装'
      }
    }
    if (isDir(base)) {
      return { id: 'bedrock-uwp', path: base, provider: 'bedrock', label: '基岩版 · Microsoft Store', kind: 'bedrock', worldDir: '', versions: [], note: '沙箱未初始化' }
    }
  }
  return null
}

/* ---------------- 世界扫描 ---------------- */
function dirSize (dir, budget = { n: 0, max: 40000 }) {
  let total = 0
  const stack = [dir]
  while (stack.length && budget.n < budget.max) {
    const cur = stack.pop()
    let ents
    try { ents = fs.readdirSync(cur, { withFileTypes: true }) } catch (e) { continue }
    for (const e of ents) {
      const full = path.join(cur, e.name)
      budget.n++
      try {
        if (e.isDirectory()) stack.push(full)
        else total += fs.statSync(full).size
      } catch (err) {}
    }
  }
  return total
}

function javaWorld (worldDir, install) {
  const levelDat = path.join(worldDir, 'level.dat')
  if (!exists(levelDat)) return null
  let data = null
  try { data = nbt.parse(fs.readFileSync(levelDat)) } catch (e) { return null }
  const root = data.value || {}
  const d = root.Data || root
  const gt = typeof d.GameType === 'number' ? d.GameType : 0
  const diff = typeof d.Difficulty === 'number' ? d.Difficulty : 2
  let mtime = 0
  try { mtime = fs.statSync(levelDat).mtimeMs } catch (e) {}
  return {
    id: path.basename(worldDir) + '@' + install.id,
    folder: path.basename(worldDir),
    path: worldDir,
    installId: install.id,
    installPath: install.path,
    provider: install.provider,
    kind: 'java',
    name: d.LevelName || path.basename(worldDir),
    gameType: gt,
    gameTypeName: nbt.GAMETYPE_NAME[gt] || '生存',
    difficulty: diff,
    difficultyName: nbt.DIFFICULTY[diff] || '普通',
    hardcore: Boolean(d.hardcore),
    allowCommands: Boolean(d.allowCommands),
    version: (d.Version && d.Version.Name) || '',
    gamerules: (() => {
      const g = d.GameRules || {}
      const on = (k, def) => (typeof g[k] === 'string' ? g[k] === 'true' : def)
      return {
        keepInventory: on('keepInventory', false),
        doDaylightCycle: on('doDaylightCycle', true),
        doMobSpawning: on('doMobSpawning', true),
        doFireTick: on('doFireTick', true),
        doWeatherCycle: on('doWeatherCycle', true),
        naturalRegeneration: on('naturalRegeneration', true),
        randomTickSpeed: g.randomTickSpeed || '3'
      }
    })(),
    dayTime: typeof d.DayTime === 'number' ? d.DayTime : 0,
    raining: Boolean(d.raining),
    thundering: Boolean(d.thundering),
    lastPlayed: typeof d.LastPlayed === 'number' ? d.LastPlayed : mtime,
    mtime,
    size: dirSize(worldDir),
    editable: true
  }
}

function bedrockWorld (worldDir, install) {
  let name = path.basename(worldDir)
  try { name = fs.readFileSync(path.join(worldDir, 'levelname.txt'), 'utf8').trim() || name } catch (e) {}
  let mtime = 0
  try { mtime = fs.statSync(worldDir).mtimeMs } catch (e) {}
  return {
    id: path.basename(worldDir) + '@' + install.id,
    folder: path.basename(worldDir),
    path: worldDir,
    installId: install.id,
    installPath: install.path,
    provider: 'bedrock',
    kind: 'bedrock',
    name,
    gameType: null,
    gameTypeName: '基岩版',
    difficulty: null,
    difficultyName: '—',
    hardcore: false,
    allowCommands: null,
    version: '',
    lastPlayed: mtime,
    mtime,
    size: dirSize(worldDir),
    editable: false
  }
}

function scanWorlds (installs) {
  const worlds = []
  for (const inst of installs) {
    let dirs = []
    if (inst.kind === 'bedrock') {
      if (inst.worldDir && isDir(inst.worldDir)) dirs = fs.readdirSync(inst.worldDir).map(n => path.join(inst.worldDir, n))
      for (const d of dirs) {
        if (!isDir(d)) continue
        const w = bedrockWorld(d, inst)
        if (w) worlds.push(w)
      }
      continue
    }
    const saves = path.join(inst.path, 'saves')
    if (!isDir(saves)) continue
    for (const n of fs.readdirSync(saves)) {
      const d = path.join(saves, n)
      if (!isDir(d)) continue
      const w = javaWorld(d, inst)
      if (w) worlds.push(w)
    }
  }
  worlds.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))
  return worlds
}

/* ---------------- 汇总 ---------------- */
function scanInstalls () {
  const candidates = new Set()
  for (const p of rootCandidates()) if (isDir(p)) candidates.add(path.resolve(p))
  try { for (const p of shallowScan()) candidates.add(path.resolve(p)) } catch (e) {}

  const installs = []
  const seen = new Set()
  for (const dir of candidates) {
    if (seen.has(dir)) continue
    seen.add(dir)
    // 第三方启动器的 instances/ 目录：每个子目录是一个独立实例
    const base = path.basename(dir).toLowerCase()
    if (base === 'instances' || base === 'profiles') {
      let subs = []
      try { subs = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()) } catch (e) {}
      for (const s of subs) {
        const p = path.join(dir, s.name)
        const hasInner = isDir(path.join(p, '.minecraft'))
        const root = hasInner ? path.join(p, '.minecraft') : p
        if (!isDir(path.join(root, 'versions')) && !isDir(path.join(root, 'mods')) && !isDir(path.join(root, 'saves'))) continue
        const provider = detectProvider(dir)
        if (provider === 'netease') continue
        installs.push({
          id: provider + ':' + path.resolve(root),
          path: path.resolve(root),
          provider,
          label: PROVIDER_LABEL[provider] || '实例',
          subLabel: s.name,
          kind: 'java',
          versions: listVersions(root),
          hasMods: isDir(path.join(root, 'mods')),
          hasSaves: isDir(path.join(root, 'saves'))
        })
      }
      continue
    }
    const versions = listVersions(dir)
    const hasSaves = isDir(path.join(dir, 'saves'))
    const hasMods = isDir(path.join(dir, 'mods'))
    if (!versions.length && !hasSaves && !hasMods) continue
    const provider = detectProvider(dir)
    if (provider === 'netease') continue // 已移除网易版支持，不再收录
    installs.push({
      id: provider + ':' + path.resolve(dir),
      path: path.resolve(dir),
      provider,
      label: PROVIDER_LABEL[provider] || '自定义目录',
      subLabel: '',
      kind: 'java',
      versions,
      hasMods,
      hasSaves
    })
  }

  const bedrock = bedrockInstall()
  if (bedrock) installs.push({ ...bedrock, versions: [], hasMods: false, hasSaves: Boolean(bedrock.worldDir) })

  installs.sort((a, b) => (b.versions.length - a.versions.length) || a.label.localeCompare(b.label))
  return installs
}

module.exports = { scanInstalls, scanWorlds, listVersions, detectProvider, PROVIDER_LABEL, dirSize, bedrockInstall }