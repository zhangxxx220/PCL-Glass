'use strict'
/**
 * 官方模组商城：直连 Modrinth 官方开放 API（api.modrinth.com/v2）
 * - 免密钥、免注册，搜全站模组并按游戏版本 + 加载器过滤
 * - 选中版本后下载主文件（.jar），落到 examples/<version>/mods 并登记归属
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const https = require('https')
const modmeta = require('./modmeta')

const API = 'https://api.modrinth.com/v2'
const UA = 'PCL-Glass/1.8 (Minecraft launcher; +https://modrinth.com)'

function get (url, redirects) {
  redirects = redirects || 0
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': UA, accept: 'application/json' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 6) {
        res.resume()
        try { resolve(get(res.headers.location, redirects + 1)) } catch (e) { reject(e) }
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('接口返回 HTTP ' + res.statusCode)); return }
      const bufs = []
      res.on('data', c => bufs.push(c))
      res.on('end', () => resolve(Buffer.concat(bufs)))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(25000, () => req.destroy(new Error('网络超时')))
  })
}

async function getJson (url) {
  const buf = await get(url, 0)
  return JSON.parse(buf.toString('utf8'))
}

function facets (opts) {
  const f = [['project_type:mod']]
  if (opts.gameVersion) f.push(['versions:' + opts.gameVersion])
  if (opts.loader) f.push(['categories:' + opts.loader])
  return JSON.stringify(f)
}

/** 搜索模组 */
async function search (opts) {
  opts = opts || {}
  const limit = Math.min(Number(opts.limit) || 20, 40)
  const offset = Number(opts.offset) || 0
  const index = ['relevance', 'downloads', 'follows', 'newest', 'updated'].includes(opts.index) ? opts.index : 'relevance'
  const q = String(opts.query || '').trim()
  const url = `${API}/search?query=${encodeURIComponent(q)}&facets=${encodeURIComponent(facets(opts))}` +
    `&index=${index}&limit=${limit}&offset=${offset}`
  const data = await getJson(url)
  const hits = (data.hits || []).map(h => ({
    id: h.project_id,
    slug: h.slug,
    title: h.title,
    desc: h.description,
    author: h.author,
    icon: h.icon_url || '',
    downloads: h.downloads || 0,
    follows: h.follows || 0,
    categories: h.display_categories || h.categories || [],
    clientSide: h.client_side,
    serverSide: h.server_side,
    versions: (h.versions || []).slice(-6).reverse(),
    updated: h.date_modified
  }))
  return { ok: true, total: data.total_hits || hits.length, hits, offset, limit }
}

/** 某个模组在指定版本/加载器下的可用文件 */
async function versions (opts) {
  const id = String(opts.id || '').trim()
  if (!id) return { ok: false, error: '缺少模组 id' }
  const qs = []
  if (opts.gameVersion) qs.push('game_versions=' + encodeURIComponent(JSON.stringify([opts.gameVersion])))
  if (opts.loader) qs.push('loaders=' + encodeURIComponent(JSON.stringify([opts.loader])))
  const list = await getJson(`${API}/project/${encodeURIComponent(id)}/version${qs.length ? '?' + qs.join('&') : ''}`)
  const rows = (Array.isArray(list) ? list : []).map(v => ({
    id: v.id,
    name: v.name,
    versionNumber: v.version_number,
    gameVersions: v.game_versions || [],
    loaders: v.loaders || [],
    type: v.version_type,
    date: v.date_published,
    downloads: v.downloads || 0,
    file: (v.files || []).find(f => f.primary) || (v.files || [])[0] || null,
    deps: (v.dependencies || []).filter(d => d.dependency_type === 'required')
  }))
  return { ok: true, versions: rows }
}

function downloadFile (url, dest, onLog) {
  return new Promise((resolve, reject) => {
    const go = (u, hops) => {
      https.get(u, { headers: { 'user-agent': UA } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) {
          res.resume(); go(res.headers.location, hops + 1); return
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('下载失败 HTTP ' + res.statusCode)); return }
        const total = Number(res.headers['content-length'] || 0)
        let got = 0
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        const ws = fs.createWriteStream(dest)
        res.on('data', c => { got += c.length })
        res.pipe(ws)
        ws.on('finish', () => ws.close(() => resolve({ bytes: got || total })))
        ws.on('error', reject)
        res.on('error', reject)
      }).on('error', reject)
    }
    go(url, 0)
  })
}

/** 装进实例：下载主文件 → versions/<id>/mods 并登记 */
async function install (opts) {
  const { installPath, versionId } = opts
  if (!installPath || !versionId) return { ok: false, error: '先选一个实例' }
  let file = null
  let meta = null
  if (opts.fileUrl) {
    file = { url: opts.fileUrl, filename: opts.fileName || 'mod.jar' }
  } else {
    const r = await versions(opts)
    if (!r.ok) return r
    if (!r.versions.length) return { ok: false, error: '这个模组没有适配当前游戏版本 / 加载器的文件' }
    const v = r.versions.find(x => x.file) 
    if (!v) return { ok: false, error: '这个版本没有可下载文件' }
    file = v.file
    meta = v
  }
  const name = String(file.filename || 'mod.jar').replace(/[\\/:*?"<>|]/g, '_')
  let base = path.basename(name, '.jar')
  let ext = '.jar'
  if (/-sources\.jar$/i.test(name)) { return { ok: false, error: '跳过源码包' } }
  let target = name
  const destDir = path.join(installPath, 'versions', versionId, 'mods')
  fs.mkdirSync(destDir, { recursive: true })
  let n = 1
  while (fs.existsSync(path.join(destDir, target))) {
    target = `${base} (${n++})${ext}`
  }
  const tmp = path.join(os.tmpdir(), 'pcl-store-' + Date.now() + '-' + target)
  const got = await downloadFile(file.url, tmp)
  fs.copyFileSync(tmp, path.join(destDir, target))
  try { fs.unlinkSync(tmp) } catch (e) {}
  // 登记归属，启动时由 modmeta 同步到 mods/
  try {
    const owner = {}
    owner[target] = versionId
    const ownerPath = path.join(installPath, 'mods', '.pcl-owner.json')
    let cur = {}
    try { cur = JSON.parse(fs.readFileSync(ownerPath, 'utf8')) } catch (e) {}
    cur[target] = versionId
    fs.mkdirSync(path.join(installPath, 'mods'), { recursive: true })
    fs.writeFileSync(ownerPath, JSON.stringify(cur, null, 2))
  } catch (e) {}
  return {
    ok: true,
    file: target,
    dir: destDir,
    bytes: got.bytes,
    versionName: meta ? meta.versionNumber : '',
    deps: meta ? meta.deps.length : 0
  }
}

module.exports = { search, versions, install }
