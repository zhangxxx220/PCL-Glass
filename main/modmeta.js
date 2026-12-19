'use strict'
/**
 * 模组元数据解析 + 实例匹配 + 按实例分发
 * 读取 jar 内的 fabric.mod.json / quilt.mod.json / META-INF/mods.toml 判断加载器与游戏版本范围
 */
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

/* ---------- 只读 zip 中的指定条目 ---------- */
function readZipEntries (zipPath, wanted) {
  const out = {}
  let buf
  try { buf = fs.readFileSync(zipPath) } catch (e) { return out }
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return out
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break
    const method = buf.readUInt16LE(off + 10)
    const compSize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOff = buf.readUInt32LE(off + 42)
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen)
    off += 46 + nameLen + extraLen + commentLen
    if (!wanted.has(name)) continue
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const start = localOff + 30 + lNameLen + lExtraLen
    const raw = buf.slice(start, start + compSize)
    try {
      out[name] = method === 0 ? raw : zlib.inflateRawSync(raw)
    } catch (e) {}
  }
  return out
}

/* ---------- 版本范围匹配 ---------- */
function vparts (v) {
  return String(v).replace(/^v/i, '').split(/[.\-+_]/).map(x => parseInt(x, 10)).filter(n => !isNaN(n))
}
function cmpVer (a, b) {
  const A = vparts(a); const B = vparts(b)
  const n = Math.max(A.length, B.length)
  for (let i = 0; i < n; i++) {
    const x = A[i] || 0; const y = B[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}
function isPrefixMatch (pattern, ver) {
  const P = vparts(pattern); const V = vparts(ver)
  for (let i = 0; i < P.length; i++) if ((V[i] || 0) !== P[i]) return false
  return true
}
function matchOne (expr, ver) {
  expr = expr.trim()
  if (!expr || expr === '*' || expr === 'x') return true
  // 区间写法 [1.20,1.21) (1.20,) 等
  const m = expr.match(/^([[\(])\s*([^,\]\)]*)\s*,\s*([^\]\)]*)\s*([\]\)])$/)
  if (m) {
    const [, lo, loV, hiV, hi] = m
    if (loV.trim()) {
      const c = cmpVer(ver, loV.trim())
      if (lo === '[' ? c < 0 : c <= 0) return false
    }
    if (hiV.trim()) {
      const c = cmpVer(ver, hiV.trim())
      if (hi === ']' ? c > 0 : c >= 0) return false
    }
    return true
  }
  if (expr.startsWith('>=')) return cmpVer(ver, expr.slice(2)) >= 0
  if (expr.startsWith('<=')) return cmpVer(ver, expr.slice(2)) <= 0
  if (expr.startsWith('>')) return cmpVer(ver, expr.slice(1)) > 0
  if (expr.startsWith('<')) return cmpVer(ver, expr.slice(1)) < 0
  if (/\.x$/i.test(expr) || /\.\*$/.test(expr)) return isPrefixMatch(expr.replace(/[x*]$/i, ''), ver)
  // 形如 1.20.1 或 1.20
  return isPrefixMatch(expr, ver) || isPrefixMatch(ver, expr)
}
function matchesRange (range, ver) {
  if (!range) return true
  const s = String(range).replace(/\|\|/g, ' || ').trim()
  const anyGroup = s.split('||').map(g => g.trim())
  return anyGroup.some(g => {
    // 空格分隔 = 同时满足；单个 token 直接判
    const tokens = g.split(/\s+/).filter(Boolean)
    return tokens.every(t => matchOne(t, ver))
  })
}

/* ---------- 解析 jar 元数据 ---------- */
function parseJar (jarPath) {
  const wanted = new Set(['fabric.mod.json', 'quilt.mod.json', 'META-INF/mods.toml', 'META-INF/neoforge.mods.toml', 'META-INF/MANIFEST.MF', 'mcmod.info'])
  const files = readZipEntries(jarPath, wanted)
  const meta = {
    file: path.basename(jarPath),
    path: jarPath,
    loader: 'Unknown',
    mcRange: '',
    modId: '',
    name: '',
    version: '',
    hasFabricJson: Boolean(files['fabric.mod.json']),
    hasForgeToml: Boolean(files['META-INF/mods.toml']),
    hasNeoForge: Boolean(files['META-INF/neoforge.mods.toml'])
  }

  if (files['fabric.mod.json']) {
    try {
      const j = JSON.parse(files['fabric.mod.json'].toString('utf8'))
      meta.loader = 'Fabric'
      meta.modId = j.id || ''
      meta.name = j.name || j.id || ''
      meta.version = j.version || ''
      const dep = (j.depends && j.depends.minecraft) || ''
      meta.mcRange = Array.isArray(dep) ? dep.join(' ') : String(dep)
    } catch (e) {}
  } else if (files['quilt.mod.json']) {
    try {
      const j = JSON.parse(files['quilt.mod.json'].toString('utf8'))
      const q = j.quilt_loader || {}
      meta.loader = 'Quilt'
      meta.modId = q.id || ''
      meta.name = (q.metadata && q.metadata.name) || q.id || ''
      meta.version = q.version || ''
      const deps = q.depends || []
      for (const d of deps) if (d && d.id === 'minecraft') meta.mcRange = d.versions || d.version || ''
    } catch (e) {}
  } else if (files['META-INF/neoforge.mods.toml']) {
    meta.loader = 'NeoForge'
    parseToml(files['META-INF/neoforge.mods.toml'].toString('utf8'), meta)
  } else if (files['META-INF/mods.toml']) {
    meta.loader = 'Forge'
    parseToml(files['META-INF/mods.toml'].toString('utf8'), meta)
  } else if (files['mcmod.info']) {
    meta.loader = 'Forge'
    try {
      const arr = JSON.parse(files['mcmod.info'].toString('utf8'))
      const first = Array.isArray(arr) ? arr[0] : (arr.modListInfo || [])[0]
      if (first) { meta.modId = first.modid || ''; meta.name = first.name || ''; meta.version = first.version || '' }
      meta.mcRange = ''
    } catch (e) {}
  }
  return meta
}

function parseToml (txt, meta) {
  // 极简 TOML 解析：够用即可
  const depBlocks = txt.split(/\[\[dependencies/).slice(1)
  for (const block of depBlocks) {
    const modIdM = block.match(/modId\s*=\s*"([^"]+)"/)
    if (!modIdM || modIdM[1] !== 'minecraft') continue
    const vr = block.match(/versionRange\s*=\s*"([^"]*)"/)
    if (vr) meta.mcRange = vr[1]
  }
  if (!meta.mcRange) {
    const vr = txt.match(/versionRange\s*=\s*"([^"]*)"/)
    if (vr) meta.mcRange = vr[1]
  }
  const idM = txt.match(/^\s*modId\s*=\s*"([^"]+)"/m)
  if (idM) meta.modId = idM[1]
  const nameM = txt.match(/^\s*displayName\s*=\s*"([^"]+)"/m)
  if (nameM) meta.name = nameM[1]
  const verM = txt.match(/^\s*version\s*=\s*"([^"]+)"/m)
  if (verM) meta.version = verM[1]
}

/* ---------- 实例匹配 ---------- */
function instanceKey (inst) { return inst.id }

function matchInstances (meta, installs) {
  const hits = []
  for (const inst of installs || []) {
    if (inst.kind !== 'java') continue
    for (const v of inst.versions || []) {
      const loaderOk = meta.loader === 'Unknown' ? true
        : meta.loader === 'Fabric' ? /Fabric|Quilt/.test(v.loader)
          : meta.loader === 'Quilt' ? /Quilt|Fabric/.test(v.loader)
            : meta.loader === 'NeoForge' ? v.loader === 'NeoForge'
              : v.loader === 'Forge'
      if (!loaderOk) continue
      const verOk = meta.mcRange ? matchesRange(meta.mcRange, v.mcVersion) : true
      if (!verOk) continue
      hits.push({
        installId: inst.id,
        installPath: inst.path,
        provider: inst.provider,
        versionId: v.id,
        mcVersion: v.mcVersion,
        loader: v.loader
      })
    }
  }
  return hits
}

/* ---------- 按实例存储 ---------- */
function ownerFile (installPath) { return path.join(installPath, 'mods', '.pcl-owner.json') }
function readOwner (installPath) {
  try { return JSON.parse(fs.readFileSync(ownerFile(installPath), 'utf8')) } catch (e) { return {} }
}
function writeOwner (installPath, map) {
  try {
    fs.mkdirSync(path.join(installPath, 'mods'), { recursive: true })
    fs.writeFileSync(ownerFile(installPath), JSON.stringify(map, null, 2))
  } catch (e) {}
}
function versionModsDir (installPath, versionId) {
  return path.join(installPath, 'versions', versionId, 'mods')
}

/* 把 jar 装进某个实例：文件落到 versions/<id>/mods，并登记归属 */
function installToInstance (jarPath, installPath, versionId) {
  const dir = versionModsDir(installPath, versionId)
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, path.basename(jarPath))
  fs.copyFileSync(jarPath, dest)
  const owner = readOwner(installPath)
  owner[path.basename(jarPath)] = versionId
  writeOwner(installPath, owner)
  return dest
}

/* 启动前同步：让 gameDir/mods 只呈现当前实例的私有模组 */
function syncBeforeLaunch (installPath, versionId, log) {
  const modsDir = path.join(installPath, 'mods')
  fs.mkdirSync(modsDir, { recursive: true })
  const owner = readOwner(installPath)
  let moved = 0; let restored = 0
  let names = []
  try { names = fs.readdirSync(modsDir) } catch (e) {}

  // 1) 把属于其他实例的 jar 挪回它自己的目录
  for (const n of names) {
    const lower = n.toLowerCase()
    if (!lower.endsWith('.jar') && !lower.endsWith('.jar.disabled')) continue
    const who = owner[n]
    if (!who || who === versionId) continue
    const targetDir = versionModsDir(installPath, who)
    try {
      fs.mkdirSync(targetDir, { recursive: true })
      fs.renameSync(path.join(modsDir, n), path.join(targetDir, n))
      moved++
    } catch (e) { log && log('[PCL] 模组迁移失败：' + n) }
  }

  // 2) 把当前实例自己的 jar 放回来
  const own = versionModsDir(installPath, versionId)
  let ownNames = []
  try { ownNames = fs.readdirSync(own) } catch (e) {}
  for (const n of ownNames) {
    const lower = n.toLowerCase()
    if (!lower.endsWith('.jar') && !lower.endsWith('.jar.disabled')) continue
    const src = path.join(own, n)
    const dest = path.join(modsDir, n)
    if (fs.existsSync(dest)) continue
    try { fs.copyFileSync(src, dest); restored++ } catch (e) {}
    owner[n] = versionId
  }
  writeOwner(installPath, owner)
  if (moved || restored) log && log(`[PCL] 版本隔离：换出 ${moved} 个、载入 ${restored} 个模组（${versionId}）`)
  return { moved, restored }
}

module.exports = {
  parseJar,
  matchInstances,
  matchesRange,
  installToInstance,
  syncBeforeLaunch,
  readOwner,
  versionModsDir
}