'use strict'
const { contextBridge, ipcRenderer, webUtils } = require('electron')

const invoke = (ch, payload) => ipcRenderer.invoke(ch, payload)

contextBridge.exposeInMainWorld('pcl', {
  isDesktop: true,
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file) } catch (e) { return '' }
  },
  win: {
    minimize: () => invoke('win:minimize'),
    toggleMax: () => invoke('win:toggleMax'),
    close: () => invoke('win:close'),
    onState: (cb) => ipcRenderer.on('win:state', (e, s) => cb(s))
  },
  sys: () => invoke('sys:info'),
  settings: {
    get: () => invoke('settings:get'),
    set: (p) => invoke('settings:set', p)
  },
  mc: {
    versions: () => invoke('mc:versions'),
    pickDir: () => invoke('mc:pickDir'),
    pickJava: () => invoke('mc:pickJava'),
    launch: (id, installPath) => invoke('mc:launch', { id, installPath })
  },
  mods: {
    list: () => invoke('mods:list'),
    add: () => invoke('mods:add'),
    addPaths: (paths) => invoke('mods:addPaths', paths),
    toggle: (file) => invoke('mods:toggle', file),
    remove: (file) => invoke('mods:remove', file),
    forInstance: (o) => invoke('mods:forInstance', o),
    toggleFor: (o) => invoke('mods:toggleFor', o),
    removeFor: (o) => invoke('mods:removeFor', o),
    analyze: (paths) => invoke('mods:analyze', { paths }),
    pickAndAnalyze: () => invoke('mods:pickAndAnalyze'),
    installOne: (o) => invoke('mods:installOne', o),
    smartAdd: (paths) => invoke('mods:smartAdd', { paths })
  },
  scanAll: () => invoke('scan:all'),
  worlds: {
    list: () => invoke('world:list'),
    update: (o) => invoke('world:update', o),
    trash: (o) => invoke('world:trash', o),
    backup: (o) => invoke('world:backup', o),
    trashList: (o) => invoke('world:trashList', o),
    restore: (o) => invoke('world:restore', o),
    open: (o) => invoke('world:open', o),
    play: (o) => invoke('world:play', o),
    create: (o) => invoke('world:create', o)
  },
  versions: {
    setDefault: (o) => invoke('version:setDefault', o),
    remove: (o) => invoke('version:delete', o),
    open: (o) => invoke('version:open', o),
    importDir: () => invoke('version:import')
  },
  store: {
    search: (o) => invoke('store:search', o),
    versions: (o) => invoke('store:versions', o),
    install: (o) => invoke('store:install', o)
  },
  backup: {
    drives: () => invoke('backup:drives'),
    pickDir: (o) => invoke('backup:pickDir', o),
    pickZip: () => invoke('backup:pickZip'),
    world: (o) => invoke('backup:world', o),
    import: (o) => invoke('backup:import', o),
    game: (o) => invoke('backup:game', o)
  },
  java: {
    detect: () => invoke('java:detect'),
    download: (o) => invoke('java:download', o)
  },
  download: {
    list: () => invoke('download:list'),
    install: (o) => invoke('download:install', o),
    cancel: () => invoke('download:cancel'),
    onProgress: (cb) => ipcRenderer.on('download:progress', (e, p) => cb(p))
  },
  shellOpen: (t) => invoke('shell:open', t),
  openUrl: (u) => invoke('shell:external', u),
  platformOpen: (k) => invoke('platform:open', k),
  lan: {
    start: (o) => invoke('lan:start', o),
    stop: () => invoke('lan:stop'),
    join: (o) => invoke('lan:join', o),
    leave: () => invoke('lan:leave'),
    scan: () => invoke('lan:scan'),
    stopScan: () => invoke('lan:stopScan'),
    status: () => invoke('lan:status'),
    localIP: () => invoke('lan:localIP'),
    onRooms: (cb) => ipcRenderer.on('lan:rooms', (e, r) => cb(r)),
    onLog: (cb) => ipcRenderer.on('lan:log', (e, l) => cb(l))
  },
  onGameLog: (cb) => ipcRenderer.on('mc:log', (e, l) => cb(l))
})