'use strict'
/**
 * Minecraft 版本发现 / 启动核心
 * 支持：原版、Fabric、Forge、Quilt、NeoForge（继承版本合并）
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const zlib = require('zlib')
const { spawn } = require('child_process')

const IS_WIN = process.platform === 'win32'

function defaultGameDir () {
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '.minecraft')
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'minecraft')
  return path.join(os.homedir(), '.minecraft')
}

function osName () {
  if (IS_WIN) return 'windows'
  if (process.platform === 'darwin') return 'osx'
  return 'linux'
}

function detectLoader (json) {
  const ids = (json && json.libraries ? json.libraries : []).map(l => l.name || '').join(' ').toLowerCase()
  if (ids.includes('fabric-loader')) return 'Fabric'
  if (ids.includes('quilt-loader')) return 'Quilt'
  if (ids.includes('neoforge')) return 'NeoForge'
  if (ids.includes('forge')) return 'Forge'
  if (ids.includes('optifine')) return 'OptiFine'
  return 'Vanilla'
}

function listVersions (gameDir) {
  const dir = path.join(gameDir, 'versions')
  if (!fs.existsSync(dir)) return []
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
      hasJar: fs.existsSync(path.join(dir, entry.name, entry.name + '.jar')) ||
              Boolean(meta.inheritsFrom)
    })
  }
  out.sort((a, b) => (b.releaseTime || '').localeCompare(a.releaseTime || ''))
  return out
}

/* 纯 Node 的 zip 解压：只取 file 数据，用于把 natives jar 里的 dll 落到磁盘 */
function unzipTo (zipPath, outDir) {
  const buf = fs.readFileSync(zipPath)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return 0
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  let n = 0
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break
    const method = buf.readUInt16LE(off + 10)
    const compSize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOff = buf.readUInt32LE(off + 42)
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8')
    off += 46 + nameLen + extraLen + commentLen
    if (!name || name.endsWith('/') || name.includes('..')) continue
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const start = localOff + 30 + lNameLen + lExtraLen
    const raw = buf.slice(start, start + compSize)
    let out
    try {
      if (method === 0) out = raw
      else if (method === 8) out = zlib.inflateRawSync(raw)
      else continue
    } catch (e) { continue }
    const dest = path.join(outDir, name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, out)
    n++
  }
  return n
}

function rulesAllow (rules) {
  if (!Array.isArray(rules) || rules.length === 0) return true
  let allow = false
  for (const r of rules) {
    if (r.os && r.os.name && r.os.name !== osName()) continue
    if (r.os && r.os.arch && r.os.arch !== process.arch) continue
    if (r.features) {
      const need = Object.entries(r.features)
      if (need.some(([k, v]) => (k === 'has_custom_resolution' ? false : Boolean(v)))) continue
    }
    allow = r.action === 'allow'
  }
  return allow
}

function resolveVersion (gameDir, id, depth = 0) {
  if (depth > 6) throw new Error('版本继承链过深')
  const file = path.join(gameDir, 'versions', id, id + '.json')
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!data.inheritsFrom) return { ...data, id }
  const parent = resolveVersion(gameDir, data.inheritsFrom, depth + 1)
  const libs = []
  const seen = new Set()
  for (const lib of [...(parent.libraries || []), ...(data.libraries || [])]) {
    const key = lib.name || JSON.stringify(lib)
    if (seen.has(key)) {
      const idx = libs.findIndex(l => l.name === key)
      if (idx >= 0) libs[idx] = lib
      continue
    }
    seen.add(key)
    libs.push(lib)
  }
  return {
    ...parent,
    ...data,
    id,
    libraries: libs,
    mainClass: data.mainClass || parent.mainClass,
    assetIndex: data.assetIndex || parent.assetIndex,
    assets: data.assets || parent.assets,
    minecraftArguments: data.minecraftArguments || parent.minecraftArguments,
    arguments: {
      game: [...((parent.arguments || {}).game || []), ...((data.arguments || {}).game || [])],
      jvm: [...((parent.arguments || {}).jvm || []), ...((data.arguments || {}).jvm || [])]
    }
  }
}

function flatArgs (arr) {
  const out = []
  for (const item of arr || []) {
    if (typeof item === 'string') out.push(item)
    else if (item && item.value) {
      if (rulesAllow(item.rules)) out.push(...[].concat(item.value))
    }
  }
  return out
}

function buildCommand (gameDir, versionId, opts = {}) {
  const data = resolveVersion(gameDir, versionId)
  const librariesRoot = path.join(gameDir, 'libraries')
  const nativesDir = path.join(gameDir, 'versions', versionId, 'natives')
  const cp = []
  const missing = []
  for (const lib of data.libraries) {
    if (!rulesAllow(lib.rules)) continue
    const art = lib.downloads && lib.downloads.artifact
    let rel = art && art.path
    if (!rel && lib.name) {
      const [group, artifact, ver, extra] = lib.name.split(':')
      const cls = extra ? '-' + extra : ''
      rel = path.join(...group.split('.'), artifact, ver, `${artifact}-${ver}${cls}.jar`)
    }
    if (!rel) continue
    const abs = path.join(librariesRoot, rel)
    if (fs.existsSync(abs)) cp.push(abs)
    else missing.push(rel)
  }
  // ---- natives：把 dll 解到 versions/<id>/natives ----
  const osTag = osName() === 'osx' ? 'macos' : osName()
  let nativesCount = 0
  try {
    fs.mkdirSync(nativesDir, { recursive: true })
    for (const lib of data.libraries) {
      if (!rulesAllow(lib.rules)) continue
      const name = lib.name || ''
      let rel = null
      const key = lib.natives && lib.natives[osName()]
      if (key) {
        const k = key.replace('${arch}', process.arch === 'ia32' || process.arch === 'x86' ? '32' : '64')
        const cl = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[k]
        if (cl && cl.path) rel = cl.path
      } else if (new RegExp(':natives-' + osTag).test(name)) {
        const art = lib.downloads && lib.downloads.artifact
        if (art && art.path) rel = art.path
      }
      if (!rel) continue
      const abs = path.join(librariesRoot, rel)
      if (fs.existsSync(abs)) nativesCount += unzipTo(abs, nativesDir)
    }
  } catch (e) { /* natives 失败不阻塞，日志里会体现 */ }

  const clientJar = path.join(gameDir, 'versions', versionId, versionId + '.jar')
  if (fs.existsSync(clientJar)) cp.push(clientJar)
  else if (data.jar) {
    const alt = path.join(gameDir, 'versions', data.jar, data.jar + '.jar')
    if (fs.existsSync(alt)) cp.push(alt)
  }

  const mcVersion = data.inheritsFrom || data.id || versionId
  const assetIndex = (data.assetIndex && data.assetIndex.id) || data.assets || 'legacy'
  const assetIndexFile = path.join(gameDir, 'assets', 'indexes', String(assetIndex) + '.json')
  const assetsOk = fs.existsSync(assetIndexFile)
  const vars = {
    auth_player_name: opts.playerName || 'Steve',
    version_name: versionId,
    game_directory: gameDir,
    assets_root: path.join(gameDir, 'assets'),
    game_assets: path.join(gameDir, 'assets', 'virtual', 'legacy'),
    assets_index_name: assetIndex,
    auth_uuid: opts.uuid || '00000000000000000000000000000000',
    auth_access_token: opts.accessToken || '0',
    auth_session: opts.accessToken || '0',
    user_type: 'msa',
    version_type: data.type || 'release',
    user_properties: '{}',
    clientid: 'pcl-glass',
    auth_xuid: '0',
    natives_directory: nativesDir,
    launcher_name: 'PCL-Glass',
    launcher_version: '1.0.0',
    classpath: cp.join(path.delimiter),
    classpath_separator: path.delimiter,
    resolution_width: String(opts.width || 1280),
    resolution_height: String(opts.height || 720),
    library_directory: librariesRoot
  }
  const fill = (s) => String(s).replace(/\$\{([^}]+)\}/g, (m, k) => (k in vars ? vars[k] : m))

  let jvm = flatArgs(data.arguments && data.arguments.jvm)
  if (!jvm.length) {
    jvm = ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}']
  } else {
    // 现代版本 jvm 参数里天然带 -cp，缺失时补上
    if (!jvm.includes('-cp') && !jvm.includes('-classpath')) {
      jvm.push('-cp', '${classpath}')
    }
  }
  jvm = jvm.map(fill).map(a => a.replace(/-Xmx\S+/g, ''))
  if (!jvm.some(a => a.startsWith('-Djava.library.path'))) jvm.unshift(`-Djava.library.path=${nativesDir}`)
  if (!jvm.some(a => a.startsWith('-Xmx'))) jvm.unshift(`-Xmx${opts.maxMemory || 4096}M`)
  if (!jvm.some(a => a.startsWith('-Xms'))) jvm.unshift('-Xms512M')
  jvm = jvm.filter(Boolean)

  let gameArgs = flatArgs(data.arguments && data.arguments.game)
  if (!gameArgs.length && data.minecraftArguments) gameArgs = data.minecraftArguments.split(' ').filter(Boolean)
  gameArgs = gameArgs.map(fill)

  return {
    java: opts.javaPath || 'java',
    args: [...jvm, data.mainClass, ...gameArgs],
    mainClass: data.mainClass,
    missing,
    nativesDir,
    nativesCount,
    assetsOk,
    assetsIndex: String(assetIndex),
    hasClientJar: fs.existsSync(clientJar),
    mcVersion,
    gameDir
  }
}

function semverGte (v, target) {
  const A = String(v).split(/[.\-+]/).map(x => parseInt(x, 10)).filter(n => !isNaN(n))
  const B = String(target).split('.').map(x => parseInt(x, 10))
  for (let i = 0; i < B.length; i++) {
    const a = A[i] || 0
    const b = B[i] || 0
    if (a !== b) return a > b
  }
  return true
}

function launch (gameDir, versionId, opts, onData) {
  return new Promise((resolve) => {
    let cmd
    try {
      cmd = buildCommand(gameDir, versionId, opts)
    } catch (e) {
      return resolve({ ok: false, error: '读取版本配置失败：' + e.message })
    }
    if (!cmd.mainClass) return resolve({ ok: false, error: '版本缺少 mainClass，可能未完整安装' })
    onData && onData('[PCL] 直接启动客户端，不经过官方启动器')
    if (opts.quickPlayWorld) {
      if (semverGte(cmd.mcVersion, '1.20')) {
        cmd.args.push('--quickPlaySingleplayer', opts.quickPlayWorld)
        onData(`[PCL] 直接进入存档：${opts.quickPlayWorld}`)
      } else {
        onData(`[PCL] ${cmd.mcVersion} 没有直进存档的参数（1.20 起才有），本次进入主菜单`)
      }
    }
    onData && onData(`[PCL] Java: ${cmd.java}`)
    onData && onData(`[PCL] 主类: ${cmd.mainClass} · 类路径 ${cmd.args.filter(a => a.endsWith('.jar')).length} 项`)
    if (cmd.nativesCount) onData(`[PCL] 已解压 ${cmd.nativesCount} 个本地库文件到 natives`)
    if (cmd.missing.length) onData(`[PCL] 缺少 ${cmd.missing.length} 个依赖，游戏可能启动失败`)
    if (!cmd.hasClientJar) onData('[PCL] 未找到客户端 jar，若是 Forge/Fabric 继承版本可忽略')
    if (!cmd.assetsOk) onData(`[PCL] 缺少资源索引 assets/${cmd.assetsIndex}.json，可能黑屏或字体缺失`)

    let child
    try {
      child = spawn(cmd.java, cmd.args, { cwd: gameDir, windowsHide: true })
    } catch (e) {
      return resolve({ ok: false, error: '无法启动 Java：' + e.message })
    }
    child.stdout.on('data', d => onData && onData(d.toString().trimEnd()))
    child.stderr.on('data', d => onData && onData(d.toString().trimEnd()))
    child.on('error', (e) => {
      onData && onData('[PCL] 进程错误：' + e.message)
      resolve({ ok: false, error: '找不到 Java，请在设置里指定 javaw.exe 路径' })
    })
    child.on('spawn', () => { onData && onData('[PCL] 游戏进程已创建'); resolve({ ok: true, pid: child.pid }) })
  })
}

module.exports = { defaultGameDir, listVersions, resolveVersion, buildCommand, launch, osName, semverGte }