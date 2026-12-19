'use strict'
/**
 * 本地联机引擎（通用协议版）
 *
 * 发现：使用 Minecraft 原版局域网发现协议
 *   目的地址 224.0.2.60:4445（UDP 组播），报文格式
 *   [MOTD]世界名[/MOTD][AD]端口[/AD]
 *   —— 任何原版 / 第三方客户端「对局域网开放」后都用这个格式，所以
 *      本启动器能发现别人开的房，别人也能发现本启动器开的房。
 *   同时兼容旧版私有 JSON 协议（在同一端口复用，作为增强信息）。
 *   另叠加一层同网段广播，应对组播被交换机拦掉的环境。
 *
 * 传输：TCP 端口转发
 *   房主：25566 → 本机 25565（游戏「对局域网开放」的端口）
 *   加入方：本机 25565 → 房主 25566
 */
const dgram = require('dgram')
const net = require('net')
const os = require('os')
const crypto = require('crypto')

const DISCOVERY_PORT = 4445
const MC_MULTICAST = '224.0.2.60'
const PROTO = 'pcl-lan/2'
const LEGACY_PROTO = 'pcl-lan/1'

const state = {
  id: crypto.randomUUID(),
  sock: null,
  rooms: new Map(),   // key: ip:port
  emitting: 0,
  host: null,
  join: null,
  cleaner: null,
  probeTimer: null,
  self: null,
  multicastOk: false
}

let onRooms = () => {}
let onLog = () => {}

function setHandlers (h) {
  if (h.onRooms) onRooms = h.onRooms
  if (h.onLog) onLog = h.onLog
}

function broadcastAddrs () {
  const list = ['255.255.255.255']
  const ifs = os.networkInterfaces()
  for (const key of Object.keys(ifs)) {
    for (const it of ifs[key] || []) {
      if (it.family !== 'IPv4' || it.internal) continue
      const ip = it.address.split('.').map(Number)
      const mask = it.netmask.split('.').map(Number)
      const bc = ip.map((p, i) => (p | (~mask[i] & 255))).join('.')
      list.push(bc)
    }
  }
  return [...new Set(list)]
}

/* 同一房间可能从组播、广播两条路各来一次，按 名称+端口 归并；
   源地址优先取真实局域网地址，避开 169.254 链路本地地址 */
function roomKey (name, port) { return String(name) + '|' + port }

function betterIP (a, b) {
  if (!a) return b
  if (!b) return a
  const bad = (ip) => /^169\.254\./.test(ip)
  if (bad(a) && !bad(b)) return b
  return a
}

function localAddrs () {
  const set = new Set(['127.0.0.1'])
  const ifs = os.networkInterfaces()
  for (const k of Object.keys(ifs)) {
    for (const it of ifs[k] || []) if (it.family === 'IPv4') set.add(it.address)
  }
  return set
}

/* ---------- 原版报文 ---------- */
function buildVanilla (name, port) {
  return Buffer.from(`[MOTD]${name}[/MOTD][AD]${port}[/AD]`, 'utf8')
}

function parseVanilla (text) {
  const m = /\[MOTD\]([\s\S]*?)\[\/MOTD\](?:\[AD\]([\s\S]*?)\[\/AD\])?/.exec(text)
  if (!m) return null
  const port = parseInt(m[2], 10)
  if (!port) return null
  return { name: (m[1] || '').trim() || '未命名世界', port }
}

/* ---------- 收包 ---------- */
function onPacket (buf, rinfo) {
  const text = buf.toString('utf8').trim()

  // 1) 原版格式（跨启动器通用）
  const v = parseVanilla(text)
  if (v) {
    if (state.host && v.port === state.host.port && v.name === state.host.info.name) return
    const key = roomKey(v.name, v.port)
    const prev = state.rooms.get(key) || {}
    const ip = betterIP(prev.ip, rinfo.address)
    state.rooms.set(key, {
      ...prev,
      id: key,
      proto: prev.proto === 'pcl' ? 'pcl' : 'vanilla',
      name: v.name,
      ip,
      port: v.port,
      mcver: prev.mcver || '—',
      motd: prev.motd || '',
      players: prev.players || 0,
      max: prev.max || 0,
      seen: Date.now()
    })
    emitRooms()
    return
  }

  // 2) 自家的 JSON（补充版本、人数等信息）
  let msg = null
  try { msg = JSON.parse(text) } catch (e) { return }
  if (!msg || (msg.proto !== PROTO && msg.proto !== LEGACY_PROTO)) return
  if (msg.probe) {
    if (state.host) announce(sock_(), rinfo.address, rinfo.port)
    return
  }
  if (msg.id === state.id) return
  const port = Number(msg.port) || 0
  const nm = msg.name || '未命名世界'
  const key = roomKey(nm, port)
  const prev = state.rooms.get(key) || {}
  state.rooms.set(key, {
    ...prev,
    id: key,
    proto: 'pcl',
    name: nm,
    ip: betterIP(prev.ip, rinfo.address),
    port,
    mcver: msg.mcver || prev.mcver || '—',
    motd: msg.motd || '',
    players: Number(msg.players) || 0,
    max: Number(msg.max) || 0,
    seen: Date.now()
  })
  emitRooms()
}

function sock_ () { return state.sock }

/* ---------- 套接字：组播 + 广播双通道 ---------- */
function ensureSocket () {
  if (state.sock) return state.sock
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  sock.on('message', onPacket)
  sock.on('error', (e) => onLog('联机通道异常：' + e.message))
  sock.bind(DISCOVERY_PORT, () => {
    try { sock.setBroadcast(true) } catch (e) {}
    try { sock.setMulticastTTL(4) } catch (e) {}
    try { sock.setMulticastLoopback(true) } catch (e) {}
    try {
      sock.addMembership(MC_MULTICAST)
      state.multicastOk = true
    } catch (e) {
      onLog('组播加入失败（' + e.message + '），降级为同网段广播发现')
    }
    onLog(`发现通道就绪 · UDP ${DISCOVERY_PORT} · 原版协议 224.0.2.60`)
  })
  sock.unref && sock.unref()
  state.sock = sock
  return sock
}

function sendTo (sock, buf, addr, port = DISCOVERY_PORT) {
  try { sock.send(buf, 0, buf.length, port, addr, () => {}) } catch (e) {}
}

/* 对外广播自己的房间：原版格式 + 自家 JSON，组播与广播各发一遍 */
function announce (sock, addr = MC_MULTICAST, port = DISCOVERY_PORT) {
  if (!state.host) return
  const info = state.host.info
  sendTo(sock, buildVanilla(info.name, info.port), addr, port)
  sendTo(sock, Buffer.from(JSON.stringify({ ...info, proto: PROTO })), addr, port)
}

function announceAll (sock) {
  announce(sock, MC_MULTICAST)
  for (const a of broadcastAddrs()) announce(sock, a)
}

function emitRooms () {
  const now = Date.now()
  const list = []
  for (const [k, v] of state.rooms) {
    if (now - v.seen > 9000) { state.rooms.delete(k); continue }
    list.push({
      id: v.id,
      name: v.name,
      ip: v.ip,
      port: v.port,
      mcver: v.mcver || '—',
      motd: v.motd || '',
      players: v.players,
      max: v.max,
      proto: v.proto,
      ping: v.proto === 'vanilla' ? '原版协议' : '本启动器'
    })
  }
  list.sort((a, b) => a.name.localeCompare(b.name))
  onRooms(list)
}

/* ---------- 创建房间（房主） ---------- */
function startHost (opts = {}) {
  stopHost()
  const mcPort = Number(opts.mcPort) || 25565
  const port = Number(opts.port) || 25566
  const server = net.createServer((client) => {
    const upstream = net.connect(mcPort, '127.0.0.1')
    client.pipe(upstream).pipe(client)
    const kill = (msg) => {
      if (msg) onLog('房间转发结束：' + msg)
      client.destroy(); upstream.destroy()
    }
    client.on('error', () => kill(''))
    upstream.on('error', () => kill('无法连接本机 ' + mcPort + '，请先在游戏里「对局域网开放」'))
  })
  return new Promise((resolve) => {
    server.once('error', (e) => { onLog('开放房间失败：' + e.message); resolve({ ok: false, error: e.message }) })
    server.listen(port, () => {
      const info = {
        proto: PROTO,
        id: state.id,
        name: opts.name || '我的世界',
        port,
        mcver: opts.mcver || '',
        motd: opts.motd || 'PCL 本地联机',
        players: 1,
        max: Number(opts.max) || 8,
        kind: 'host'
      }
      state.self = info
      state.host = { server, info, port }
      const sock = ensureSocket()
      setTimeout(() => announceAll(sock), 300)
      state.host.timer = setInterval(() => announceAll(sock), 1500)
      startCleaner()
      onLog(`房间「${info.name}」已开放 · 原版发现协议 224.0.2.60:${DISCOVERY_PORT} · TCP ${port} → 本机 ${mcPort}`)
      resolve({ ok: true, port, mcPort })
    })
  })
}

function stopHost () {
  if (!state.host) return
  clearInterval(state.host.timer)
  try { state.host.server.close() } catch (e) {}
  state.host = null
  state.self = null
  onLog('房间已关闭')
}

/* ---------- 加入房间（转发到房主） ---------- */
function startJoin (opts = {}) {
  stopJoin()
  const ip = String(opts.ip || '').trim()
  const port = Number(opts.port) || 25566
  const localPort = Number(opts.localPort) || 25565
  if (!ip) return Promise.resolve({ ok: false, error: '请输入房主 IP' })

  const server = net.createServer((client) => {
    const upstream = net.connect(port, ip)
    client.pipe(upstream).pipe(client)
    const kill = (msg) => {
      if (msg) onLog(msg)
      client.destroy(); upstream.destroy()
    }
    client.on('error', () => kill(''))
    upstream.on('error', () => kill('连接房主失败：' + ip + ':' + port))
    upstream.on('connect', () => onLog(`已建立隧道 ${ip}:${port}`))
  })
  return new Promise((resolve) => {
    server.once('error', (e) => {
      onLog('本地端口 ' + localPort + ' 被占用：' + e.message)
      resolve({ ok: false, error: e.message })
    })
    server.listen(localPort, '127.0.0.1', () => {
      state.join = { server, target: ip + ':' + port }
      onLog(`已接入 ${ip}:${port} → 本机 127.0.0.1:${localPort}，游戏里「直接连接」填 127.0.0.1:${localPort}`)
      resolve({ ok: true, localPort })
    })
  })
}

function stopJoin () {
  if (!state.join) return
  try { state.join.server.close() } catch (e) {}
  state.join = null
  onLog('已断开联机隧道')
}

/* ---------- 扫描 ---------- */
function startDiscovery () {
  const sock = ensureSocket()
  state.rooms.clear()
  onRooms([])
  // 原版客户端不会回应探测，只能等它每秒一次的组播，所以这里持续探 6 秒
  const probe = () => {
    sendTo(sock, Buffer.from(JSON.stringify({ proto: PROTO, probe: true, id: state.id })), MC_MULTICAST)
    for (const a of broadcastAddrs()) {
      sendTo(sock, Buffer.from(JSON.stringify({ proto: PROTO, probe: true, id: state.id })), a)
    }
  }
  probe()
  clearInterval(state.probeTimer)
  state.probeTimer = setInterval(probe, 2000)
  startCleaner()
  onLog('开始扫描：监听原版组播 224.0.2.60，同时探测本启动器房间')
}

function stopDiscovery () {
  clearInterval(state.probeTimer)
  state.probeTimer = null
  state.rooms.clear()
  onRooms([])
}

function startCleaner () {
  if (state.cleaner) return
  state.cleaner = setInterval(emitRooms, 2000)
  state.cleaner.unref && state.cleaner.unref()
}

function status () {
  return {
    id: state.id,
    hosting: state.host ? state.host.info : null,
    joining: state.join ? state.join.target : null,
    port: DISCOVERY_PORT,
    multicast: state.multicastOk,
    proto: 'Minecraft 原版局域网发现（224.0.2.60:4445）'
  }
}

function dispose () {
  stopHost(); stopJoin(); stopDiscovery()
  try { state.sock && state.sock.close() } catch (e) {}
  state.sock = null
}

module.exports = {
  setHandlers, startHost, stopHost, startJoin, stopJoin,
  startDiscovery, stopDiscovery, status, dispose,
  parseVanilla, buildVanilla, DISCOVERY_PORT, MC_MULTICAST
}