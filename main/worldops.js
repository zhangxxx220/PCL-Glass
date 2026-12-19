'use strict'
/**
 * 世界（存档）操作：读改 level.dat、备份、删除、导出
 */
const fs = require('fs')
const path = require('path')
const nbt = require('./nbt')

function findWorld (worlds, id) {
  return (worlds || []).find(w => w.id === id) || null
}

/* 修改 level.dat 里的定长字段（游戏模式 / 难度 / 作弊 / 硬核） */
function updateWorld (worldPath, patch) {
  const levelDat = path.join(worldPath, 'level.dat')
  if (!fs.existsSync(levelDat)) return { ok: false, error: '找不到 level.dat' }
  let root
  try { root = nbt.decodeTyped(fs.readFileSync(levelDat)) } catch (e) { return { ok: false, error: 'level.dat 解析失败：' + e.message } }

  const changed = []
  let data = nbt.getChild(root.node, 'Data')
  if (!data || data.t !== 10) data = root.node

  const put = (key, node, label) => { nbt.setChild(data, key, node); changed.push(label) }
  const putInt = (key, v, label) => {
    if (v === undefined || v === null) return
    const cur = nbt.getChild(data, key)
    const t = cur && [1, 2, 3].includes(cur.t) ? cur.t : 3
    put(key, { t, v: Number(v) }, label)
  }

  putInt('GameType', patch.gameType, '游戏模式')
  putInt('Difficulty', patch.difficulty, '难度')
  if (patch.allowCommands !== undefined) putInt('allowCommands', patch.allowCommands ? 1 : 0, '作弊')
  if (patch.hardcore !== undefined) putInt('hardcore', patch.hardcore ? 1 : 0, '硬核')
  if (patch.lastPlayed !== undefined) putInt('LastPlayed', patch.lastPlayed, '时间戳')

  /* 游戏规则 */
  if (patch.gamerules && typeof patch.gamerules === 'object') {
    let rules = nbt.getChild(data, 'GameRules')
    if (!rules || rules.t !== 10) { rules = { t: 10, v: [] }; nbt.setChild(data, 'GameRules', rules) }
    for (const [k, v] of Object.entries(patch.gamerules)) {
      nbt.setChild(rules, k, { t: 8, v: v ? 'true' : 'false' })
      changed.push('规则 ' + k)
    }
  }

  /* 时间 / 天气 */
  if (patch.time !== undefined && patch.time !== null) {
    const map = { day: 1000, noon: 6000, night: 13000, midnight: 18000 }
    const t = typeof patch.time === 'string' ? (map[patch.time] ?? 1000) : Number(patch.time)
    put('DayTime', { t: 4, v: t }, '时间')
    if (t < 13000) put('Time', { t: 4, v: 0 }, '世界计时')
  }
  if (patch.weather !== undefined && patch.weather !== null) {
    const w = String(patch.weather)
    put('raining', { t: 1, v: w === 'rain' || w === 'thunder' ? 1 : 0 }, '天气')
    put('thundering', { t: 1, v: w === 'thunder' ? 1 : 0 }, '雷暴')
    put('clearWeatherTime', { t: 3, v: 0 }, '天气切换')
    put('rainTime', { t: 3, v: 24000 }, '降雨计时')
    put('thunderTime', { t: 3, v: 24000 }, '雷暴计时')
  }
  if (patch.spawn && Number.isFinite(Number(patch.spawn.x))) {
    put('SpawnX', { t: 3, v: Math.trunc(Number(patch.spawn.x)) }, '出生点 X')
    put('SpawnY', { t: 3, v: Math.trunc(Number(patch.spawn.y)) }, '出生点 Y')
    put('SpawnZ', { t: 3, v: Math.trunc(Number(patch.spawn.z)) }, '出生点 Z')
  }
  if (patch.levelName) put('LevelName', { t: 8, v: String(patch.levelName) }, '世界名')

  if (!changed.length) return { ok: false, error: '没有可写入的字段（存档格式可能过旧）' }
  try {
    const backup = levelDat + '.pcl-bak'
    if (!fs.existsSync(backup)) fs.copyFileSync(levelDat, backup)
    fs.writeFileSync(levelDat, nbt.encodeTypedGzip(root.name, root.node))
  } catch (e) {
    return { ok: false, error: '写入失败：' + e.message }
  }
  return { ok: true, changed }
}

/* 删除 = 移入 saves/.pcl-trash，可恢复 */
function trashWorld (worldPath, savesDir) {
  const trash = path.join(savesDir, '.pcl-trash')
  fs.mkdirSync(trash, { recursive: true })
  const name = path.basename(worldPath)
  let dest = path.join(trash, name)
  if (fs.existsSync(dest)) dest = path.join(trash, name + '-' + Date.now())
  fs.renameSync(worldPath, dest)
  return { ok: true, trashed: dest }
}

function backupWorld (worldPath, savesDir) {
  const bakDir = path.join(savesDir, '.pcl-backup')
  fs.mkdirSync(bakDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const dest = path.join(bakDir, `${path.basename(worldPath)}-${stamp}`)
  fs.cpSync(worldPath, dest, { recursive: true })
  return { ok: true, backup: dest }
}

function listTrash (savesDir) {
  const trash = path.join(savesDir, '.pcl-trash')
  if (!fs.existsSync(trash)) return []
  return fs.readdirSync(trash).map(n => ({ name: n, path: path.join(trash, n) }))
}

function restoreWorld (trashPath, savesDir) {
  const name = path.basename(trashPath)
  const dest = path.join(savesDir, name)
  if (fs.existsSync(dest)) return { ok: false, error: '同名存档已存在' }
  fs.renameSync(trashPath, dest)
  return { ok: true, restored: dest }
}

module.exports = { findWorld, updateWorld, trashWorld, backupWorld, listTrash, restoreWorld }