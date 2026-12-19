'use strict'
/**
 * Java 运行时自动识别与自动下载
 * - 先找用户设置、再找本机已装 JDK/JRE、MC 自带 runtime
 * - 都没有就按版本要求从 Adoptium 公开源下载一个 JRE（免注册、免登录）
 *   1.16.5 及更老 → Java 8；1.17 ~ 1.20.4 → Java 17；1.20.5+ → Java 21
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const https = require('https')
const { spawnSync } = require('child_process')

const IS_WIN = process.platform === 'win32'
const EXE = IS_WIN ? 'javaw.exe' : 'java'

function cmp (a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0)
  const n = Math.max(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

function gte (a, b) { return cmp(a, b) >= 0 }

/* 这个 MC 版本要哪个 Java 大版本 */
function majorForMc (mcVersion) {
  const v = String(mcVersion || '').trim()
  if (!v) return 21
  if (gte(v, '26')) return 25
  if (gte(v, '1.20.5')) return 21
  if (gte(v, '1.17')) return 17
  return 8
}

/* 从 java -version 输出里读大版本号 */
function majorFromText (txt) {
  const s = String(txt || '')
  let m = s.match(/version "(\d+)(?:\.(\d+))?/)
  if (!m) m = s.match(/openjdk (\d+)/)
  if (!m) return 0
  const a = Number(m[1])
  if (a === 1) return Number(m[2] || 0)
  return a
}

function probeMajor (javawPath) {
  const javaExe = javawPath.replace(/javaw\.exe$/i, 'java.exe')
  for (const exe of [javaExe, javawPath]) {
    if (!fs.existsSync(exe)) continue
    try {
      const r = spawnSync(exe, ['-version'], { encoding: 'utf8', timeout: 6000, windowsHide: true })
      const txt = String((r.stdout || '') + '\n' + (r.stderr || ''))
      const n = majorFromText(txt)
      if (n) return n
    } catch (e) {}
  }
  return 0
}

function majorFromPath (p) {
  const s = String(p || '')
  let m = s.match(/jdk-?(\d+)(?:[.\-_]|$)/i) || s.match(/jdk(\d+)u/i) || s.match(/jre-?(\d+)(?:[.\-_]|$)/i) ||
    s.match(/jre1\.(\d+)/i) || s.match(/java\s*(\d+)/i) || s.match(/[\\/](\d{1,2})[\\/]/)
  if (!m) return 0
  const n = Number(m[1])
  return n === 1 ? Number((s.match(/1\.(\d+)/) || [])[1] || 0) : n
}

function pushDir (out, dir, depth) {
  if (!dir || !fs.existsSync(dir)) return
  try {
    for (const name of fs.readdirSync(dir)) {
      const sub = path.join(dir, name)
      let st
      try { st = fs.statSync(sub) } catch (e) { continue }
      if (!st.isDirectory()) continue
      const exe = path.join(sub, 'bin', EXE)
      if (fs.existsSync(exe)) { out.push(exe); continue }
      // MC 的 runtime 目录多一层：runtime/java-runtime-xxx/windows-x64/bin
      if (depth > 0) pushDir(out, sub, depth - 1)
    }
  } catch (e) {}
}

/** 返回候选 java 路径（已去重，按大版本从高到低） */
function detectAll (extraDirs) {
  const out = []
  if (IS_WIN) {
    const roots = [
      path.join(process.env.APPDATA || '', '.minecraft', 'runtime'),
      path.join(process.env.LOCALAPPDATA || '', 'Packages')
    ]
    for (const d of extraDirs || []) if (d) {
      roots.push(path.join(d, 'runtime'))
      pushDir(out, path.join(d, 'runtime'), 2)
    }
    for (const r of roots) pushDir(out, r, 2)
    const pf = process.env.ProgramFiles || 'C:\\Program Files'
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const la = process.env.LOCALAPPDATA || ''
    const vendors = [
      path.join(pf, 'Java'), path.join(pf86, 'Java'),
      path.join(pf, 'Eclipse Adoptium'), path.join(pf, 'Eclipse Foundation'),
      path.join(pf, 'Microsoft'), path.join(pf, 'Zulu'), path.join(pf, 'Amazon Corretto'),
      path.join(pf, 'BellSoft'), path.join(pf, 'Semeru'),
      path.join(la, 'Programs', 'Eclipse Adoptium'), path.join(la, 'Programs', 'Microsoft')
    ]
    for (const v of vendors) pushDir(out, v, 1)
  } else {
    const roots = ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', '/opt/java']
    for (const r of roots) pushDir(out, r, 2)
  }
  const seen = new Set()
  const rows = []
  for (const p of out) {
    const key = p.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const m = probeMajor(p) || majorFromPath(p)
    rows.push({ path: p, major: m })
  }
  rows.sort((a, b) => b.major - a.major)
  return rows
}

/* 只认正好匹配的大版本：差一个大版本就容易起不来，不如直接下对的 */
function pick (rows, major) {
  if (!rows.length) return null
  return rows.find(r => r.major === major) || null
}

function httpGetBuffer (url, redirects) {
  redirects = redirects || 0
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'PCL-Glass/1.7' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 8) {
        res.resume()
        try { resolve(httpGetBuffer(res.headers.location, redirects + 1)) } catch (e) { reject(e) }
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return }
      const bufs = []
      res.on('data', (c) => bufs.push(c))
      res.on('end', () => resolve(Buffer.concat(bufs)))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(45000, () => req.destroy(new Error('请求超时')))
  })
}

const MOJANG_ALL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'
const MOJANG_COMP = {
  8: 'jre-legacy',
  16: 'java-runtime-alpha',
  17: 'java-runtime-gamma',
  21: 'java-runtime-delta',
  25: 'java-runtime-epsilon'
}

/** 用 Mojang 官方运行时清单装一个 JRE（和官方启动器同一套文件，国内可达） */
async function installMojangRuntime (major, log, baseDir) {
  const all = JSON.parse((await httpGetBuffer(MOJANG_ALL, 0)).toString('utf8'))
  const plat = process.arch === 'arm64' ? 'windows-arm64' : 'windows-x64'
  const table = all[plat] || all['windows-x64'] || {}
  let comp = MOJANG_COMP[major]
  let entry = comp && table[comp] && table[comp][0]
  if (!entry) {
    outer:
    for (const k of Object.keys(table)) {
      for (const it of table[k]) {
        if (Number(String(it.version.name).split('.')[0]) === major) { comp = k; entry = it; break outer }
      }
    }
  }
  if (!entry) throw new Error('Mojang 运行时里没有 Java ' + major)
  log(`[PCL] 从 Mojang 官方运行时源安装 Java ${entry.version.name}（${comp}）`)
  const man = JSON.parse((await httpGetBuffer(entry.manifest.url, 0)).toString('utf8'))
  const dest = path.join(baseDir, 'runtime', 'mojang-' + comp)
  const tasks = Object.entries(man.files || {}).filter(([, f]) => f && f.type === 'file' && f.downloads && f.downloads.raw)
  const queue = tasks.slice()
  let done = 0
  const worker = async () => {
    while (queue.length) {
      const [rel, f] = queue.shift()
      const out = path.join(dest, rel)
      const size = f.downloads.raw.size || 0
      let ok = false
      try { ok = fs.existsSync(out) && fs.statSync(out).size === size } catch (e) {}
      if (!ok) {
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          try {
            const buf = await httpGetBuffer(f.downloads.raw.url, 0)
            fs.mkdirSync(path.dirname(out), { recursive: true })
            fs.writeFileSync(out, buf)
            ok = true
          } catch (e) {}
        }
      }
      done++
      if (done % 25 === 0) log(`[PCL] Java 运行时 ${entry.version.name}：${done}/${tasks.length} 个文件`)
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  const exe = path.join(dest, 'bin', EXE)
  if (!fs.existsSync(exe)) throw new Error('运行时文件不完整')
  log('[PCL] Java 运行时就绪：' + exe)
  return exe
}

function download (url, dest, onProgress, redirects) {
  redirects = redirects || 0
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'PCL-Glass/1.6' } }, async (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 8) {
        res.resume()
        try { resolve(await download(res.headers.location, dest, onProgress, redirects + 1)) } catch (e) { reject(e) }
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return }
      const total = Number(res.headers['content-length'] || 0)
      let got = 0
      let lastTick = 0
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const ws = fs.createWriteStream(dest)
      res.on('data', (c) => {
        got += c.length
        if (onProgress && got - lastTick > 4 * 1024 * 1024) {
          lastTick = got
          onProgress(`[PCL] Java 运行时下载中 ${(got / 1048576).toFixed(1)}${total ? ' / ' + (total / 1048576).toFixed(1) : ''} MB`)
        }
      })
      res.pipe(ws)
      ws.on('finish', () => { ws.close(() => resolve(dest)) })
      ws.on('error', reject)
      res.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(60000, () => req.destroy(new Error('下载超时')))
  })
}

function findExe (dir) {
  if (!fs.existsSync(dir)) return null
  const stack = [dir]
  while (stack.length) {
    const cur = stack.pop()
    let names = []
    try { names = fs.readdirSync(cur, { withFileTypes: true }) } catch (e) { continue }
    for (const n of names) {
      const p = path.join(cur, n.name)
      if (n.isDirectory()) { stack.push(p); continue }
      if (n.name.toLowerCase() === EXE.toLowerCase()) return p
    }
  }
  return null
}

/** 下载并解压一个 JRE，返回 javaw.exe 路径 */
async function downloadJre (major, onLog, baseDir) {
  const log = (s) => { try { onLog && onLog(s) } catch (e) {} }
  if (IS_WIN) {
    try {
      return await installMojangRuntime(major, log, baseDir)
    } catch (e) {
      log('[PCL] Mojang 运行时源不可用（' + e.message + '），改用 Adoptium')
    }
  }
  const url = `https://api.adoptium.net/v3/binary/latest/${major}/ga/windows/x64/jre/hotspot/normal/eclipse?project=jdk`
  const zip = path.join(os.tmpdir(), `pcl-jre-${major}-${Date.now()}.zip`)
  log(`[PCL] 本机没有 Java ${major}，自动从 Adoptium 下载（约 45MB，免注册）`)
  await download(url, zip, log)
  const dest = path.join(baseDir, 'runtime', 'jre-' + major)
  fs.mkdirSync(dest, { recursive: true })
  let exe = null
  // 优先用系统自带的 tar（Win10+ 支持 zip），失败再走 PowerShell Expand-Archive
  try { spawnSync('tar', ['-xf', zip, '-C', dest], { windowsHide: true, timeout: 180000 }) } catch (e) {}
  exe = findExe(dest)
  if (!exe) {
    try {
      spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dest}' -Force`], { windowsHide: true, timeout: 300000 })
    } catch (e) {}
    exe = findExe(dest)
  }
  try { fs.unlinkSync(zip) } catch (e) {}
  if (!exe) throw new Error('Java 运行时解压失败')
  log('[PCL] Java 运行时就绪：' + exe)
  return exe
}

module.exports = { detectAll, pick, probeMajor, majorForMc, downloadJre, installMojangRuntime, majorFromText, gte }
