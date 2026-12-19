'use strict'
/**
 * 版本下载器：从 Mojang 官方源拉取版本清单与文件，装成标准 .minecraft 结构
 * - 版本 json → versions/<id>/<id>.json
 * - 客户端 jar → versions/<id>/<id>.jar
 * - 依赖库 / natives 分类包 → libraries/...
 * - 资源索引 → assets/indexes/<id>.json
 * - 资源对象 → assets/objects/<前2位>/<hash>（可关）
 * natives 的解压仍然在启动时由 mc.js 完成，这里只保证文件齐全。
 */
const fs = require('fs')
const path = require('path')
const https = require('https')
const crypto = require('crypto')

const MANIF = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const RES = 'https://resources.download.minecraft.net/'
const LIBS = 'https://libraries.minecraft.net/'

const state = { canceled: false, running: false }

function get (url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'PCL-Glass/1.5' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume()
        resolve(get(res.headers.location, redirects + 1))
        return
      }
      if (res.statusCode !== 200) {
        res.resume()
        reject(new Error('HTTP ' + res.statusCode + ' ' + url.slice(0, 90)))
        return
      }
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(30000, () => { req.destroy(new Error('下载超时')) })
  })
}

function sha1 (buf) { return crypto.createHash('sha1').update(buf).digest('hex') }

/* 带校验的下载：目标存在且 sha1 对得上就跳过 */
async function fetchTo (url, dest, expectSha1, onBytes) {
  if (fs.existsSync(dest)) {
    if (!expectSha1) return 'skip'
    try {
      const old = fs.readFileSync(dest)
      if (sha1(old) === expectSha1) { if (onBytes) onBytes(old.length); return 'skip' }
    } catch (e) {}
  }
  const buf = await get(url)
  if (expectSha1 && sha1(buf) !== expectSha1) throw new Error('校验失败：' + path.basename(dest))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, buf)
  if (onBytes) onBytes(buf.length)
  return 'ok'
}

/* ---------- 版本清单 ---------- */
async function listVersions () {
  const buf = await get(MANIF)
  const j = JSON.parse(buf.toString('utf8'))
  return {
    latest: j.latest || {},
    versions: (j.versions || []).map(v => ({
      id: v.id, type: v.type, url: v.url, releaseTime: v.releaseTime
    }))
  }
}

/* ---------- 规则判断（与启动器一致） ---------- */
function osName () {
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'darwin') return 'osx'
  return 'linux'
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

function libRelative (lib) {
  const art = lib.downloads && lib.downloads.artifact
  if (art && art.path) return { path: art.path, url: art.url, sha1: art.sha1, size: art.size }
  if (!lib.name) return null
  const [group, artifact, ver, extra] = lib.name.split(':')
  const cls = extra ? '-' + extra : ''
  const p = [...group.split('.'), artifact, ver, `${artifact}-${ver}${cls}.jar`].join('/')
  return { path: p, url: LIBS + p, sha1: null, size: 0 }
}

function nativesRelative (lib) {
  const key = lib.natives && lib.natives[osName()]
  if (key) {
    const k = key.replace('${arch}', process.arch === 'ia32' ? '32' : '64')
    const cl = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[k]
    if (cl && cl.path) return { path: cl.path, url: cl.url, sha1: cl.sha1 }
    return null
  }
  const tag = osName() === 'osx' ? 'macos' : osName()
  if (new RegExp(':natives-' + tag).test(lib.name || '')) {
    const art = lib.downloads && lib.downloads.artifact
    if (art && art.path) return { path: art.path, url: art.url, sha1: art.sha1 }
  }
  return null
}

/* ---------- 安装一个版本 ---------- */
/**
 * opts: { versionId, withAssets }
 * emit(event) 事件：{ phase, done, total, text, bytes }
 */
async function installVersion (gameDir, opts, emit) {
  state.canceled = false
  state.running = true
  const say = (p) => { try { emit(p) } catch (e) {} }
  const check = () => { if (state.canceled) throw new Error('已取消') }

  const vId = opts.versionId
  let bytes = 0
  const addBytes = (n) => { bytes += n; say({ phase: 'bytes', bytes }) }

  try {
    say({ phase: 'manifest', text: '读取版本清单…' })
    const list = await listVersions()
    const meta = list.versions.find(v => v.id === vId)
    if (!meta) throw new Error('清单里没有版本 ' + vId)
    check()

    say({ phase: 'json', text: `获取 ${vId} 版本定义…` })
    const vJson = JSON.parse((await get(meta.url)).toString('utf8'))
    const vdir = path.join(gameDir, 'versions', vId)
    fs.mkdirSync(vdir, { recursive: true })
    fs.writeFileSync(path.join(vdir, vId + '.json'), JSON.stringify(vJson, null, 2))

    check()
    say({ phase: 'client', text: '下载客户端 jar（约 25 MB）…' })
    const client = vJson.downloads && vJson.downloads.client
    if (!client) throw new Error('该版本没有客户端 jar')
    await fetchTo(client.url, path.join(vdir, vId + '.jar'), client.sha1, addBytes)

    const libs = (vJson.libraries || []).filter(l => rulesAllow(l.rules))
    const files = []
    for (const lib of libs) {
      const a = libRelative(lib)
      if (a) files.push(a)
      const n = nativesRelative(lib)
      if (n) files.push(n)
    }
    say({ phase: 'libs', text: `下载依赖库（${files.length} 个）…`, done: 0, total: files.length })
    let i = 0
    for (const f of files) {
      check()
      try {
        await fetchTo(f.url, path.join(gameDir, 'libraries', f.path), f.sha1, addBytes)
      } catch (e) {
        say({ phase: 'warn', text: '跳过 ' + f.path + '：' + e.message })
      }
      i++
      if (i % 3 === 0 || i === files.length) say({ phase: 'libs', text: `依赖库 ${i}/${files.length}`, done: i, total: files.length })
    }

    if (opts.withAssets !== false && vJson.assetIndex && vJson.assetIndex.url) {
      check()
      const ai = vJson.assetIndex
      say({ phase: 'index', text: '下载资源索引…' })
      const idxPath = path.join(gameDir, 'assets', 'indexes', ai.id + '.json')
      await fetchTo(ai.url, idxPath, ai.sha1, addBytes)
      const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'))
      const objs = Object.values(idx.objects || {})
      say({ phase: 'assets', text: `下载资源文件（${objs.length} 个，约 ${Math.round(objs.reduce((s, o) => s + (o.size || 0), 0) / 1048576)} MB）…`, done: 0, total: objs.length })
      let done = 0
      const pool = 8
      let cursor = 0
      const worker = async () => {
        for (;;) {
          if (state.canceled) return
          const k = cursor++
          if (k >= objs.length) return
          const o = objs[k]
          const p = path.join(gameDir, 'assets', 'objects', o.hash.slice(0, 2), o.hash)
          try { await fetchTo(RES + o.hash.slice(0, 2) + '/' + o.hash, p, o.hash, addBytes) } catch (e) {}
          done++
          if (done % 25 === 0 || done === objs.length) say({ phase: 'assets', text: `资源文件 ${done}/${objs.length}`, done, total: objs.length })
        }
      }
      await Promise.all(Array.from({ length: pool }, worker))
      check()
    }

    state.running = false
    say({ phase: 'done', text: '安装完成', bytes })
    return { ok: true, versionId: vId, bytes, path: vdir }
  } catch (e) {
    state.running = false
    say({ phase: 'error', text: e.message })
    return { ok: false, error: e.message, canceled: state.canceled }
  }
}

function cancel () { state.canceled = true; return { ok: true } }

module.exports = { listVersions, installVersion, cancel, state }