'use strict'
/**
 * 直接创建世界（不启动游戏）
 * 1.16+（DataVersion >= 2566）写完整的 WorldGenSettings：三个维度的生成器、种子、
 * 结构生成全部按原版字段落盘，游戏读档时不需要任何升级补丁，机制与原版新建世界一致。
 * 1.15 及更早写 generatorName / GeneratorOptions 老字段。
 */
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const nbt = require('./nbt')
const { tag } = nbt

/* ---------- 从客户端 jar 里读 DataVersion ---------- */
function readJarEntry (jarPath, want) {
  let buf
  try { buf = fs.readFileSync(jarPath) } catch (e) { return null }
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return null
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
    if (name !== want) continue
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const start = localOff + 30 + lNameLen + lExtraLen
    const raw = buf.slice(start, start + compSize)
    try { return method === 0 ? raw : zlib.inflateRawSync(raw) } catch (e) { return null }
  }
  return null
}

const DV_TABLE = [
  ['1.21.9', 4325], ['1.21.8', 4189], ['1.21.5', 4189], ['1.21.4', 4189],
  ['1.21.2', 4082], ['1.21.1', 3955], ['1.21', 3953],
  ['1.20.6', 3839], ['1.20.5', 3837], ['1.20.4', 3700], ['1.20.3', 3698],
  ['1.20.2', 3578], ['1.20.1', 3465], ['1.20', 3463],
  ['1.19.4', 3337], ['1.19.3', 3218], ['1.19.2', 3120], ['1.19', 3105],
  ['1.18.2', 2975], ['1.18', 2865], ['1.17.1', 2730], ['1.17', 2724],
  ['1.16.5', 2586], ['1.16.4', 2584], ['1.16.1', 2567], ['1.16', 2566],
  ['1.15.2', 2230], ['1.14.4', 1976], ['1.13.2', 1631], ['1.12.2', 1343]
]

function dvFromTable (mcver) {
  const v = String(mcver || '')
  for (const [key, dv] of DV_TABLE) {
    if (v === key || v.startsWith(key + '.') || v.startsWith(key + '-')) return dv
  }
  for (const [key, dv] of DV_TABLE) if (v >= key) return dv
  return 3465
}

function dataVersionFor (clientJarPaths, mcver) {
  for (const jar of clientJarPaths || []) {
    if (!jar || !fs.existsSync(jar)) continue
    const raw = readJarEntry(jar, 'version.json')
    if (!raw) continue
    try {
      const j = JSON.parse(raw.toString('utf8'))
      if (j && j.world_version) return { dv: j.world_version, name: j.name || mcver, source: 'client-jar' }
    } catch (e) {}
  }
  return { dv: dvFromTable(mcver), name: mcver || '1.20.1', source: 'table' }
}

/* ---------- 原版默认游戏规则（与游戏内新建世界写入的一致） ---------- */
const GAMERULES = {
  announceAdvancements: 'true',
  blockExplosionDropDecay: 'true',
  commandBlockOutput: 'true',
  commandBlocksEnabled: 'true',
  doDaylightCycle: 'true',
  doEntityDrops: 'true',
  doFireTick: 'true',
  doImmediateRespawn: 'false',
  doInsomnia: 'true',
  doLimitedCrafting: 'false',
  doMobLoot: 'true',
  doMobSpawning: 'true',
  doPatrolSpawning: 'true',
  doTileDrops: 'true',
  doTraderSpawning: 'true',
  doVinesSpread: 'true',
  doWardenSpawning: 'true',
  doWeatherCycle: 'true',
  drowningDamage: 'true',
  elytraMovementCheck: 'true',
  enderPearlsVanishOnDeath: 'true',
  fallDamage: 'true',
  fireDamage: 'true',
  forgiveDeadPlayers: 'true',
  freezeDamage: 'true',
  globalSoundEvents: 'true',
  keepInventory: 'false',
  lavaSourceConversion: 'false',
  logAdminCommands: 'true',
  maxCommandChainLength: 65536,
  maxEntityCramming: 24,
  mobExplosionDropDecay: 'true',
  mobGriefing: 'true',
  naturalRegeneration: 'true',
  playersSleepingPercentage: 100,
  projectilesCanBreakBlocks: 'true',
  randomTickSpeed: 3,
  reducedDebugInfo: 'false',
  sendCommandFeedback: 'true',
  showDeathMessages: 'true',
  snowAccumulationHeight: 1,
  spawnRadius: 10,
  spectatorsGenerateChunks: 'true',
  tntExplosionDropDecay: 'false',
  universalAnger: 'false',
  waterSourceConversion: 'true'
}

const FLAT_LAYERS = [
  ['minecraft:bedrock', 1],
  ['minecraft:dirt', 2],
  ['minecraft:grass_block', 1]
]

const FLAT_STRUCTURES = [
  'minecraft:pillager_outpost',
  'minecraft:village_plains',
  'minecraft:mineshaft',
  'minecraft:ruined_portal'
]

const SINGLE_BIOMES = {
  plains: 'minecraft:plains',
  desert: 'minecraft:desert',
  snowy: 'minecraft:snowy_plains',
  ocean: 'minecraft:ocean',
  taiga: 'minecraft:taiga',
  jungle: 'minecraft:jungle'
}

/* ---------- 现代（1.16+）维度生成器 ---------- */
function noiseGenerator (settings, biomeSource, seed) {
  return tag.comp({
    type: tag.str('minecraft:noise'),
    settings: tag.str(settings),
    biome_source: biomeSource,
    seed: tag.long(seed)
  })
}

function flatGenerator (opts, seed) {
  const voidWorld = opts.generator === 'void'
  const layers = voidWorld ? [] : FLAT_LAYERS.map(([block, h]) =>
    tag.comp({ block: tag.str(block), height: tag.int(h) })
  )
  return tag.comp({
    type: tag.str('minecraft:flat'),
    settings: tag.comp({
      layers: tag.list(10, layers),
      biome: tag.str(voidWorld ? 'minecraft:the_void' : 'minecraft:plains'),
      structure_overrides: tag.strList(voidWorld ? [] : FLAT_STRUCTURES)
    })
  })
}

function overworldGenerator (opts, seed) {
  if (opts.generator === 'flat' || opts.generator === 'void') return flatGenerator(opts, seed)
  if (opts.generator === 'single') {
    const biome = SINGLE_BIOMES[opts.biome] || 'minecraft:plains'
    return noiseGenerator('minecraft:overworld', tag.comp({
      type: tag.str('minecraft:fixed'),
      biome: tag.str(biome)
    }), seed)
  }
  return noiseGenerator('minecraft:overworld', tag.comp({
    type: tag.str('minecraft:multi_noise'),
    preset: tag.str('minecraft:overworld')
  }), seed)
}

function worldGenSettings (opts, seed) {
  return tag.comp({
    bonus_chest: tag.byte(opts.bonusChest ? 1 : 0),
    seed: tag.long(seed),
    generate_features: tag.byte(1),
    dimensions: tag.comp({
      'minecraft:overworld': tag.comp({
        type: tag.str('minecraft:overworld'),
        generator: overworldGenerator(opts, seed)
      }),
      'minecraft:the_nether': tag.comp({
        type: tag.str('minecraft:the_nether'),
        generator: noiseGenerator('minecraft:nether', tag.comp({
          type: tag.str('minecraft:multi_noise'),
          preset: tag.str('minecraft:nether')
        }), seed)
      }),
      'minecraft:the_end': tag.comp({
        type: tag.str('minecraft:the_end'),
        generator: noiseGenerator('minecraft:end', tag.comp({
          type: tag.str('minecraft:the_end')
        }), seed)
      })
    })
  })
}

/* ---------- 老版本（<=1.15）字段 ---------- */
const GEN_LEGACY = { default: 'default', flat: 'flat', void: 'flat', single: 'default' }

function legacyGeneratorOptions (opts) {
  if (opts.generator === 'flat' || opts.generator === 'void') {
    const voidWorld = opts.generator === 'void'
    const layers = voidWorld ? [] : FLAT_LAYERS.map(([block, h]) =>
      tag.comp({ block: tag.str(block), height: tag.int(h) })
    )
    return tag.comp({
      layers: tag.list(10, layers),
      biome: tag.str(voidWorld ? 'minecraft:the_void' : 'minecraft:plains'),
      structure_overrides: tag.strList(voidWorld ? [] : FLAT_STRUCTURES)
    })
  }
  return tag.comp({})
}

function safeFolderName (name) {
  return String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 60) || '新世界'
}

/**
 * opts: { name, gameType, difficulty, hardcore, cheats, generator, biome, seed, bonusChest,
 *         versionName, dataVersion }
 */
function createWorld (savesDir, opts = {}) {
  const name = String(opts.name || '').trim() || '新的世界'
  let folder = safeFolderName(name)
  if (fs.existsSync(path.join(savesDir, folder))) {
    let i = 2
    while (fs.existsSync(path.join(savesDir, folder + '-' + i))) i++
    folder = folder + '-' + i
  }
  const target = path.join(savesDir, folder)

  const dv = Number(opts.dataVersion) || 3465
  const modern = dv >= 2566
  const gt = [0, 1, 2, 3].includes(Number(opts.gameType)) ? Number(opts.gameType) : 0
  const diff = [0, 1, 2, 3].includes(Number(opts.difficulty)) ? Number(opts.difficulty) : 2
  const gen = ['flat', 'void', 'single'].includes(opts.generator) ? opts.generator : 'default'
  const seed = String(opts.seed || '').trim() !== '' && Number.isFinite(Number(opts.seed))
    ? Math.trunc(Number(opts.seed))
    : Math.floor(Math.random() * 2147483647)

  const rules = {}
  for (const [k, v] of Object.entries(GAMERULES)) {
    rules[k] = typeof v === 'number' ? tag.int(v) : tag.str(v)
  }

  const data = {
    DataVersion: tag.int(dv),
    version: tag.int(19133),
    LevelName: tag.str(name),
    GameType: tag.int(gt),
    Difficulty: tag.byte(diff),
    DifficultyLocked: tag.byte(0),
    allowCommands: tag.byte(opts.cheats ? 1 : 0),
    hardcore: tag.byte(opts.hardcore ? 1 : 0),
    initialized: tag.byte(0),
    LastPlayed: tag.long(Date.now()),
    Time: tag.long(0),
    DayTime: tag.long(0),
    SpawnX: tag.int(0),
    SpawnY: tag.int(64),
    SpawnZ: tag.int(0),
    raining: tag.byte(0),
    rainTime: tag.int(0),
    snowing: tag.byte(0),
    snowTime: tag.int(0),
    clearWeatherTime: tag.int(0),
    thundering: tag.byte(0),
    thunderTime: tag.int(0),
    RandomSeed: tag.long(seed),
    MapFeatures: tag.byte(1),
    GameRules: tag.comp(rules),
    Version: tag.comp({
      Id: tag.int(dv),
      Name: tag.str(opts.versionName || '1.20.1'),
      Series: tag.str('main'),
      Snapshot: tag.byte(0)
    }),
    DataPacks: tag.comp({
      Enabled: tag.strList(['vanilla']),
      Disabled: tag.strList([])
    }),
    ServerBrands: tag.strList(['vanilla']),
    WasModded: tag.byte(0)
  }

  if (modern) data.WorldGenSettings = worldGenSettings({ ...opts, generator: gen }, seed)
  data.generatorName = tag.str(GEN_LEGACY[gen] || 'default')
  data.generatorVersion = tag.int(modern ? 0 : 3)
  if (!modern) data.GeneratorOptions = legacyGeneratorOptions({ ...opts, generator: gen })

  try {
    fs.mkdirSync(target, { recursive: true })
    for (const sub of ['region', 'DIM-1/region', 'DIM1/region', 'data', 'playerdata', 'advancements', 'stats', 'datapacks']) {
      fs.mkdirSync(path.join(target, sub), { recursive: true })
    }
    fs.writeFileSync(path.join(target, 'level.dat'), nbt.encodeGzip('', tag.comp({ Data: tag.comp(data) })))
  } catch (e) {
    return { ok: false, error: '写入存档失败：' + e.message }
  }

  return {
    ok: true,
    path: target,
    folder,
    name,
    dataVersion: dv,
    modern,
    generator: gen,
    versionName: opts.versionName || '1.20.1',
    seed,
    dvSource: opts.dvSource || ''
  }
}

module.exports = { createWorld, dataVersionFor, dvFromTable, safeFolderName, SINGLE_BIOMES }