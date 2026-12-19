'use strict'
/**
 * 极简 NBT 读写（仅供 level.dat 使用）
 * - parse：完整解析，同时记录每个 tag 的值在 buffer 中的偏移，便于精确回写
 * - patch：按字段偏移改字节，不重排整个文件，零风险
 */
const zlib = require('zlib')

function inflate (buf) {
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) return zlib.gunzipSync(buf)
  return buf
}

function parse (rawBuf) {
  const buf = inflate(rawBuf)
  let p = 0
  const paths = new Map()

  function readString () {
    const len = buf.readUInt16BE(p); p += 2
    const s = buf.toString('utf8', p, p + len); p += len
    return s
  }

  function readPayload (type, pathName, depth) {
    switch (type) {
      case 1: { const off = p; const v = buf.readInt8(p); p += 1; paths.set(pathName, { type, offset: off }); return v }
      case 2: { const off = p; const v = buf.readInt16BE(p); p += 2; paths.set(pathName, { type, offset: off }); return v }
      case 3: { const off = p; const v = buf.readInt32BE(p); p += 4; paths.set(pathName, { type, offset: off }); return v }
      case 4: { const off = p; const v = Number(buf.readBigInt64BE(p)); p += 8; paths.set(pathName, { type, offset: off }); return v }
      case 5: { const off = p; const v = buf.readFloatBE(p); p += 4; paths.set(pathName, { type, offset: off }); return v }
      case 6: { const off = p; const v = buf.readDoubleBE(p); p += 8; paths.set(pathName, { type, offset: off }); return v }
      case 7: {
        const len = buf.readInt32BE(p); p += 4
        const off = p; p += len
        paths.set(pathName, { type, offset: off, length: len })
        return { __bytes: true, length: len, offset: off }
      }
      case 8: { const off = p; const v = readString(); paths.set(pathName, { type, offset: off }); return v }
      case 9: {
        const elemType = buf.readInt8(p); p += 1
        const len = buf.readInt32BE(p); p += 4
        const arr = []
        for (let i = 0; i < len && i < 200000; i++) arr.push(readPayload(elemType, pathName + '/' + i, depth + 1))
        return arr
      }
      case 10: {
        const obj = {}
        for (;;) {
          const t = buf.readInt8(p); p += 1
          if (t === 0) break
          const name = readString()
          obj[name] = readPayload(t, pathName ? pathName + '/' + name : name, depth + 1)
        }
        return obj
      }
      case 11: {
        const len = buf.readInt32BE(p); p += 4
        const off = p; p += len * 4
        paths.set(pathName, { type, offset: off, length: len })
        return { __ints: true, length: len, offset: off }
      }
      case 12: {
        const len = buf.readInt32BE(p); p += 4
        const off = p; p += len * 8
        paths.set(pathName, { type, offset: off, length: len })
        return { __longs: true, length: len, offset: off }
      }
      default:
        throw new Error('未知 NBT 标签类型 ' + type)
    }
  }

  const rootType = buf.readInt8(p); p += 1
  const rootName = readString()
  const value = readPayload(rootType, '', 0)
  return { buf, value, paths, rootName }
}

function writeInt (parsed, path, v) {
  const info = parsed.paths.get(path)
  if (!info) return false
  if (info.type === 1) { parsed.buf.writeInt8(Math.max(-128, Math.min(127, v | 0)), info.offset); return true }
  if (info.type === 2) { parsed.buf.writeInt16BE(v | 0, info.offset); return true }
  if (info.type === 3) { parsed.buf.writeInt32BE(v | 0, info.offset); return true }
  if (info.type === 4) { parsed.buf.writeBigInt64BE(BigInt(Math.trunc(v)), info.offset); return true }
  return false
}

function writeString (parsed, path, str) {
  const info = parsed.paths.get(path)
  if (!info || info.type !== 8) return false
  const bytes = Buffer.from(String(str), 'utf8')
  if (bytes.length > 65535) return false
  // 长度字段在 offset-2 处
  parsed.buf.writeUInt16BE(bytes.length, info.offset - 2)
  if (bytes.length === 0) return true
  bytes.copy(parsed.buf, info.offset, 0, Math.min(bytes.length, parsed.buf.length - info.offset))
  return true
}

function toGzip (parsed) {
  return zlib.gzipSync(parsed.buf)
}

const GAMETYPE = { survival: 0, creative: 1, adventure: 2, spectator: 3 }
const GAMETYPE_NAME = ['生存', '创造', '冒险', '旁观']
const DIFFICULTY = ['和平', '简单', '普通', '困难']

module.exports = { parse, writeInt, writeString, toGzip, GAMETYPE, GAMETYPE_NAME, DIFFICULTY }
/* ============================================================
   NBT 编码（从零构建，用于生成 level.dat）
   ============================================================ */
const T = { byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, str: 8, list: 9, comp: 10 }

const tag = {
  byte: (v) => ({ t: T.byte, v }),
  short: (v) => ({ t: T.short, v }),
  int: (v) => ({ t: T.int, v }),
  long: (v) => ({ t: T.long, v: BigInt(Math.trunc(v)) }),
  float: (v) => ({ t: T.float, v }),
  double: (v) => ({ t: T.double, v }),
  str: (v) => ({ t: T.str, v: String(v) }),
  list: (elem, arr) => ({ t: T.list, et: elem, v: arr }),
  comp: (obj) => ({ t: T.comp, v: obj }),
  strList: (arr) => ({ t: T.list, et: T.str, v: arr.map(x => ({ t: T.str, v: String(x) })) })
}

function writeName (bufs, name) {
  const b = Buffer.from(String(name), 'utf8')
  const len = Buffer.alloc(2); len.writeUInt16BE(b.length, 0)
  bufs.push(len, b)
}

function writePayload (bufs, node) {
  switch (node.t) {
    case T.byte: { const b = Buffer.alloc(1); b.writeInt8(node.v, 0); bufs.push(b); break }
    case T.short: { const b = Buffer.alloc(2); b.writeInt16BE(node.v | 0, 0); bufs.push(b); break }
    case T.int: { const b = Buffer.alloc(4); b.writeInt32BE(node.v | 0, 0); bufs.push(b); break }
    case T.long: { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(node.v), 0); bufs.push(b); break }
    case T.float: { const b = Buffer.alloc(4); b.writeFloatBE(node.v, 0); bufs.push(b); break }
    case T.double: { const b = Buffer.alloc(8); b.writeDoubleBE(node.v, 0); bufs.push(b); break }
    case T.str: {
      const b = Buffer.from(node.v, 'utf8')
      const len = Buffer.alloc(2); len.writeUInt16BE(b.length, 0)
      bufs.push(len, b)
      break
    }
    case T.list: {
      const head = Buffer.alloc(5)
      head.writeInt8(node.et, 0)
      head.writeInt32BE(node.v.length, 1)
      bufs.push(head)
      for (const item of node.v) writePayload(bufs, item)
      break
    }
    case T.comp: {
      for (const [k, child] of Object.entries(node.v)) {
        if (child === undefined || child === null) continue
        const head = Buffer.alloc(1); head.writeInt8(child.t, 0)
        bufs.push(head)
        writeName(bufs, k)
        writePayload(bufs, child)
      }
      bufs.push(Buffer.from([0]))
      break
    }
    default: throw new Error('无法编码的 NBT 类型 ' + node.t)
  }
}

/* comp 必须是用 tag.* 构造的复合标签；rootName 通常是空串 */
function encode (rootName, rootComp) {
  const bufs = []
  const head = Buffer.alloc(1); head.writeInt8(T.comp, 0)
  bufs.push(head)
  writeName(bufs, rootName)
  writePayload(bufs, rootComp)
  return Buffer.concat(bufs)
}

function encodeGzip (rootName, rootComp) {
  return zlib.gzipSync(encode(rootName, rootComp))
}

module.exports.tag = tag
module.exports.encode = encode
module.exports.encodeGzip = encodeGzip

/* ============================================================
   带类型的读写（可整棵改写存档，不依赖字段偏移）
   node: { t, v }   复合体 v 为 [[name, node], ...] 保持顺序
   ============================================================ */
function decodeTyped (rawBuf) {
  const buf = inflate(rawBuf)
  let p = 0
  const rdStr = () => { const n = buf.readUInt16BE(p); p += 2; const s = buf.toString('utf8', p, p + n); p += n; return s }

  function payload (type) {
    switch (type) {
      case 1: { const v = buf.readInt8(p); p += 1; return { t: 1, v } }
      case 2: { const v = buf.readInt16BE(p); p += 2; return { t: 2, v } }
      case 3: { const v = buf.readInt32BE(p); p += 4; return { t: 3, v } }
      case 4: { const v = Number(buf.readBigInt64BE(p)); p += 8; return { t: 4, v } }
      case 5: { const v = buf.readFloatBE(p); p += 4; return { t: 5, v } }
      case 6: { const v = buf.readDoubleBE(p); p += 8; return { t: 6, v } }
      case 7: { const n = buf.readInt32BE(p); p += 4; const b = Buffer.from(buf.slice(p, p + n)); p += n; return { t: 7, v: b } }
      case 8: return { t: 8, v: rdStr() }
      case 9: {
        const et = buf.readInt8(p); p += 1
        const n = buf.readInt32BE(p); p += 4
        const arr = []
        for (let i = 0; i < n; i++) arr.push(payload(et))
        return { t: 9, et, v: arr }
      }
      case 10: {
        const kids = []
        for (;;) {
          const ct = buf.readInt8(p); p += 1
          if (ct === 0) break
          const name = rdStr()
          kids.push([name, payload(ct)])
        }
        return { t: 10, v: kids }
      }
      case 11: { const n = buf.readInt32BE(p); p += 4; const a = []; for (let i = 0; i < n; i++) { a.push(buf.readInt32BE(p)); p += 4 } return { t: 11, v: a } }
      case 12: { const n = buf.readInt32BE(p); p += 4; const a = []; for (let i = 0; i < n; i++) { a.push(Number(buf.readBigInt64BE(p))); p += 8 } return { t: 12, v: a } }
      default: throw new Error('未知 NBT 类型 ' + type)
    }
  }

  const type = buf.readInt8(0); p = 1
  const name = rdStr()
  return { name, node: payload(type) }
}

function encodeTypedNode (node) {
  const bufs = []
  const push = (n) => {
    switch (n.t) {
      case 1: { const b = Buffer.alloc(1); b.writeInt8(n.v, 0); bufs.push(b); break }
      case 2: { const b = Buffer.alloc(2); b.writeInt16BE(n.v | 0, 0); bufs.push(b); break }
      case 3: { const b = Buffer.alloc(4); b.writeInt32BE(n.v | 0, 0); bufs.push(b); break }
      case 4: { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(Math.trunc(n.v)), 0); bufs.push(b); break }
      case 5: { const b = Buffer.alloc(4); b.writeFloatBE(n.v, 0); bufs.push(b); break }
      case 6: { const b = Buffer.alloc(8); b.writeDoubleBE(n.v, 0); bufs.push(b); break }
      case 7: { const len = Buffer.alloc(4); len.writeInt32BE(n.v.length, 0); bufs.push(len, n.v); break }
      case 8: { const s = Buffer.from(String(n.v), 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(s.length, 0); bufs.push(l, s); break }
      case 9: { const h = Buffer.alloc(5); h.writeInt8(n.et, 0); h.writeInt32BE(n.v.length, 1); bufs.push(h); n.v.forEach(push); break }
      case 10: {
        for (const [k, child] of n.v) {
          const h = Buffer.alloc(1); h.writeInt8(child.t, 0); bufs.push(h)
          const s = Buffer.from(k, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(s.length, 0); bufs.push(l, s)
          push(child)
        }
        bufs.push(Buffer.from([0]))
        break
      }
      case 11: { const h = Buffer.alloc(4); h.writeInt32BE(n.v.length, 0); bufs.push(h); for (const x of n.v) { const b = Buffer.alloc(4); b.writeInt32BE(x | 0, 0); bufs.push(b) } break }
      case 12: { const h = Buffer.alloc(4); h.writeInt32BE(n.v.length, 0); bufs.push(h); for (const x of n.v) { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(Math.trunc(x)), 0); bufs.push(b) } break }
      default: throw new Error('无法编码类型 ' + n.t)
    }
  }
  push(node)
  return Buffer.concat(bufs)
}

function encodeTypedGzip (rootName, node) {
  const s = Buffer.from(String(rootName || ''), 'utf8')
  const l = Buffer.alloc(2); l.writeUInt16BE(s.length, 0)
  return zlib.gzipSync(Buffer.concat([Buffer.from([node.t]), l, s, encodeTypedNode(node)]))
}

/* 复合体取值/设值 */
function getChild (comp, key) {
  if (!comp || comp.t !== 10) return null
  const hit = comp.v.find(([k]) => k === key)
  return hit ? hit[1] : null
}

function setChild (comp, key, node) {
  const hit = comp.v.find(([k]) => k === key)
  if (hit) hit[1] = node
  else comp.v.push([key, node])
}

module.exports.decodeTyped = decodeTyped
module.exports.encodeTypedNode = encodeTypedNode
module.exports.encodeTypedGzip = encodeTypedGzip
module.exports.getChild = getChild
module.exports.setChild = setChild
