'use strict'
/**
 * 存档转移 + 整机备份
 * - 单存档导出成 zip / 从 zip 导入到 saves
 * - 整个游戏目录（.minecraft 全部东西）一键拷到 U 盘，用 robocopy 增量，断了再跑一次能续
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const IS_WIN = process.platform === 'win32'

function stamp () {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

function safe (s) {
  return String(s || 'world').replace(/[\\/:*?"<>|]/g, '_').trim() || 'world'
}

function dirSize (dir) {
  let total = 0
  const walk = (d) => {
    let names = []
    try { names = fs.readdirSync(d, { withFileTypes: true }) } catch (e) { return }
    for (const n of names) {
      const p = path.join(d, n.name)
      if (n.isDirectory()) walk(p)
      else { try { total += fs.statSync(p).size } catch (e) {} }
    }
  }
  walk(dir)
  return total
}

/* 可移动盘列表（U 盘） */
function listDrives () {
  if (!IS_WIN) return []
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Removable' } | " +
    "Select-Object DriveLetter,FileSystemLabel,@{n='Free';e={$_.SizeRemaining}} | ConvertTo-Json -Compress"
  ], { encoding: 'utf8', timeout: 20000, windowsHide: true })
  let rows = []
  try {
    const data = JSON.parse((r.stdout || '[]').trim() || '[]')
    rows = Array.isArray(data) ? data : [data]
  } catch (e) { rows = [] }
  return rows.filter(x => x && x.DriveLetter).map(x => ({
    letter: x.DriveLetter + ':',
    label: x.FileSystemLabel || '',
    free: Number(x.Free) || 0
  }))
}

/* 单个存档 → zip */
function exportWorld (worldPath, name, destDir) {
  if (!fs.existsSync(worldPath)) return { ok: false, error: '存档目录不存在' }
  if (!destDir || !fs.existsSync(destDir)) return { ok: false, error: '目标目录不存在，先选一个（U 盘也行）' }
  const zip = path.join(destDir, `${safe(name)}-${stamp()}.zip`)
  if (!IS_WIN) return { ok: false, error: '仅 Windows 支持打包' }
  const ps = `Compress-Archive -LiteralPath '${worldPath.replace(/'/g, "''")}' -DestinationPath '${zip.replace(/'/g, "''")}' -Force`
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps],
    { encoding: 'utf8', timeout: 600000, windowsHide: true })
  if (!fs.existsSync(zip)) {
    return { ok: false, error: (r.stderr || r.stdout || '打包失败').toString().slice(0, 300) }
  }
  return { ok: true, zip, size: fs.statSync(zip).size }
}

/* zip → saves/ */
function importWorld (zipPath, savesDir) {
  if (!zipPath || !fs.existsSync(zipPath)) return { ok: false, error: '压缩包不存在' }
  fs.mkdirSync(savesDir, { recursive: true })
  const tmp = path.join(savesDir, '.pcl-import-' + Date.now())
  fs.mkdirSync(tmp, { recursive: true })
  if (IS_WIN) {
    spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmp.replace(/'/g, "''")}' -Force`],
      { encoding: 'utf8', timeout: 600000, windowsHide: true })
  } else {
    spawnSync('unzip', ['-o', zipPath, '-d', tmp], { timeout: 600000 })
  }
  let src = tmp
  const kids = fs.readdirSync(tmp, { withFileTypes: true }).filter(k => k.isDirectory())
  if (!fs.existsSync(path.join(tmp, 'level.dat')) && kids.length === 1) src = path.join(tmp, kids[0].name)
  if (!fs.existsSync(path.join(src, 'level.dat'))) {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (e) {}
    return { ok: false, error: '这不是一个存档压缩包（里面没有 level.dat）' }
  }
  let name = path.basename(src) === path.basename(tmp) ? path.basename(zipPath, '.zip') : path.basename(src)
  name = safe(name)
  let dest = path.join(savesDir, name)
  let n = 1
  while (fs.existsSync(dest)) dest = path.join(savesDir, `${name}-导入${n++}`)
  try {
    fs.renameSync(src, dest)
  } catch (e) {
    return { ok: false, error: '移动存档失败：' + e.message }
  }
  if (src !== tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (e) {} }
  return { ok: true, folder: path.basename(dest), dir: dest, size: dirSize(dest) }
}

/* 整个游戏目录 → U 盘 */
function backupGame (gameDir, destRoot, onLog) {
  const log = (s) => { try { onLog && onLog(s) } catch (e) {} }
  if (!gameDir || !fs.existsSync(gameDir)) return { ok: false, error: '游戏目录不存在' }
  if (!destRoot || !fs.existsSync(destRoot)) return { ok: false, error: '目标盘不可用' }
  const label = path.basename(path.resolve(gameDir)) || 'minecraft'
  const dest = path.join(destRoot, `PCL备份_${label}_${stamp()}`)
  log('[PCL] 开始备份：' + gameDir + ' → ' + dest)
  if (IS_WIN) {
    const r = spawnSync('robocopy', [gameDir, dest, '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/MT:8'],
      { encoding: 'utf8', timeout: 3600000, windowsHide: true })
    if (r.status > 7) return { ok: false, error: 'robocopy 返回 ' + r.status }
  } else {
    spawnSync('cp', ['-a', gameDir + '/.', dest], { timeout: 3600000 })
  }
  const size = dirSize(dest)
  log('[PCL] 备份完成：' + (size / 1048576).toFixed(0) + ' MB')
  return { ok: true, dest, size }
}

module.exports = { listDrives, exportWorld, importWorld, backupGame, dirSize }
