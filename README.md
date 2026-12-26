# PCL 玻璃液态 · 1.6.0

Electron 桌面版 Minecraft 启动器（不是网页）。无边框窗口 + 全液态玻璃界面，自绘标题栏，原生 JS 渲染层。
两版本入口：Java Edition、基岩版（网易版已移除）；本地联机走局域网直连（UDP 4445 发现 / TCP 端口转发）。

## 1.6.0 变更（启动先选世界）
- 首页「启动游戏」改为先弹「进入世界」：列全部存档（按最后游玩排序），每行标明存档版本 / 模式 / 上次游玩 / 是否匹配到实例
- 选中存档后按存档自己的版本自动找实例（只在该存档所在的 .minecraft 里找，换目录启动会找不到存档）
  - 唯一匹配：直接带 `--quickPlaySingleplayer` 进世界
  - 多个同号实例（如 1.21.4 与 1.21.4-Fabric 并存）：再弹一次让你选用哪个启动，模组跟着实例走
  - 一个都没匹配到：提示缺版本，可用现有版本先启动（游戏会提示存档版本不一致、可升级），或一键跳到「下载游戏」并自动填好版本号
- 「世界」页每张存档卡上的「进入世界」也走同一套匹配逻辑
- 下载页装完自动把新版本设为默认启动版本，首页下拉与「直接启动」都用它
- 「直接启动」按钮保留：不选存档，用当前默认版本进主菜单

## 1.5.0 变更（新增游戏下载）
- 新增导航「下载游戏」页：直接读 Mojang 官方 `version_manifest_v2.json`，列出全部 900+ 个版本（正式版 / 快照 / 全部，可搜索版本号）
- 一键安装走官方源，写出标准 `.minecraft` 结构：
  - `versions/<id>/<id>.json` + `<id>.jar`（`piston-meta` 版本元数据 + 客户端 jar）
  - `libraries/...`：依赖库 + natives 分类包，按 `rules` 过滤当前系统
  - `assets/indexes/<id>.json` + `assets/objects/<前2位>/<hash>`：资源文件（声音/语言/贴图），可开关
- 下载带 sha1 校验：已存在且校验通过的文件跳过，取消后再点安装可续；8 并发拉资源对象
- 进度面板实时显示阶段、百分比、已下载字节，可中途取消
- 装完自动重新扫描，新版本立刻出现在「游戏版本」与首页版本下拉，点启动即进游戏
- 首页 hero 增加「下载版本」直达按钮；没有实例时也能从零装起

## 1.3.0 变更
- 世界页每张存档卡新增「进入世界」：直接用 `--quickPlaySingleplayer <存档名>` 拉起游戏并进入该存档
- 1.20 以下版本没有该参数，会自动提示「本次进入主菜单」
- 基岩版存档按钮为「打开客户端」（UWP 客户端不支持命令行直进存档）

## 1.2.0 变更
- 移除网易版入口与扫描（不再识别 `MCLDownload` 目录）
- 版本卡改为两列布局

## 1.1.0 新增

### 全平台识别
启动器不再只认一个 `.minecraft`。每次启动（或点「重新扫描」）会做一次全盘探测，命中即列出：

| 来源 | 识别依据 |
| --- | --- |
| 官方启动器（JVM 版） | `%APPDATA%\.minecraft` |
| 官方启动器（UWP 容器） | `%LOCALAPPDATA%\Packages\Microsoft.4297127D64EC6_*\LocalCache\Local\.minecraft` |
| PCL / HMCL | `.minecraft-pcl`、`.minecraft-hmcl`、含 `PCL.ini` / `hmcl.json` 的目录 |
| Prism / MultiMC | `instances/*`，每个子实例单独列出 |
| CurseForge / Modrinth | `curseforge\minecraft\Instances`、`com.modrinth.theseus\profiles` |
| 基岩版 | `Microsoft.MinecraftUWP_*` 与 Betas 包 |
| 其它 | 各盘符根目录向下 3 层内名字像 `.minecraft` 且含 `versions`/`saves`/`assets` 的目录 |

盘符浅扫带 9 秒时间预算，不会把启动器卡死。

### 世界（存档）页
- 扫描所有已识别安装的 `saves/`，读 `level.dat`（自写 NBT 解析，含 gzip）
- 显示世界名、游戏模式、难度、版本、大小、最后游玩时间
- **存档删掉后自动从列表消失**（每次进页面重新扫，不是缓存）
- 点一个世界 → 右侧详情：改游戏模式（生存/创造/冒险/旁观）、难度（和平/简单/普通/困难）、允许作弊、硬核
  - 写入前自动备份 `level.dat` 为 `level.dat.pcl-bak`
  - 只改定长字段的字节，不重排 NBT，风险最低
- 备份世界（`saves/.pcl-backup/`）、打开文件夹、删除世界（移到 `saves/.pcl-trash/`，可手动恢复）
- 基岩版世界是 LevelDB，只能看和删，内部设置不可改

### 智能模组分发
拖 `.jar` 进模组页，启动器自己判断该放哪：

1. 读 jar 内 `fabric.mod.json` / `quilt.mod.json` / `META-INF/mods.toml` / `META-INF/neoforge.mods.toml`
2. 拿到加载器类型和 `minecraft` 版本范围（`>=1.21 <1.22`、`[1.20.1,1.21)`、`1.20.x` 都支持）
3. 遍历所有实例的版本，比对加载器 + 游戏版本
4. 唯一匹配 → 直接装进 `versions/<id>/mods`；多匹配 → 列出候选让你点；零匹配 → 明确告诉你为什么装不上

**版本隔离**：每个实例的模组存在 `versions/<id>/mods`，归属记录在 `mods/.pcl-owner.json`。
启动某实例时自动把「别的实例的 jar」换回它自己的目录、把「本实例的 jar」载入 `mods/`，所以 Fabric 实例和 Forge 实例不会互相踩。
没登记归属的 jar（手动扔进 `mods/` 的）视为所有实例共用，不会被搬走。

## 运行（Windows 便携版）

1. 解压 `PCL-Glass-1.1.0-win64.zip`
2. 双击 `PCL玻璃液态.exe`
3. 首次会全盘扫描，扫不到就到「设置」手动指定 `.minecraft`

> exe 未做代码签名，Windows SmartScreen 可能提示「未知发布者」，点「更多信息 → 仍要运行」即可。

## 三张版本卡

| 卡片 | 实际行为 |
| --- | --- |
| Java Edition | 直接 spawn `net.minecraft.client.main.Main`，跳过官方启动器，启动后启动器自动最小化 |
| 基岩版 | `minecraft://` 协议唤起 Microsoft Store 版 |

## 本地联机

1. 房主进游戏，ESC → 对局域网开放，记下端口（默认 25565）
2. 「本地联机」→ 开房间，填房间名和端口
3. 同一局域网的人点「扫描」看到房间后一键接入，进游戏直连 `127.0.0.1:25565`
4. 跨网段用「手动直连」，填房主 IP 和联机端口

## 源码运行
```bash
npm install
npm start
```

## 构建 Windows 便携版
无 wine 环境，走手动组装：
1. 下载 `electron-v32.3.3-win32-x64.zip` 解压
2. 删 `resources/default_app.asar`，把本目录源码放进 `resources/app/`
3. `electron.exe` 改名 `PCL玻璃液态.exe`
4. 整目录打 zip

## 目录结构
```
main.js             主进程 / IPC
preload.js          contextBridge 白名单
main/mc.js          版本解析、classpath、natives 解压、spawn java
main/scan.js        多平台安装探测 + 世界扫描
main/nbt.js         NBT 读写（level.dat）
main/worldops.js    世界改/备份/删除/恢复
main/modmeta.js     模组元数据解析、实例匹配、按实例分发
main/lan.js         局域网发现 + TCP 端口转发
renderer/           界面（index.html / style.css / app.js）
```


## v1.4.1 新增

- **世界生成改成完整原版 WorldGenSettings**：1.16+ 存档直接写入 `WorldGenSettings`（`bonus_chest` / `seed` / `generate_features` / `dimensions`），主世界写 `minecraft:noise` + `minecraft:overworld` 密度函数 + `multi_noise` 生物群系源，下界写 `minecraft:nether`、末地写 `minecraft:end`，结构生成 `generate_features=1` 全开。读档不需要任何升级补丁，地形、结构、掉落、机制都走原版逻辑。
- **世界类型**：默认（原版地形）/ 超平坦（4 层 + 村庄前哨矿井结构）/ 虚空（`the_void`，无层）/ 单生物群系（平原、沙漠、雪原、海洋、针叶林、丛林，用 `minecraft:fixed` 生物群系源）。去掉了手写容易出错、新版已改成世界预设的「放大化 / 巨型生物群系」。
- **46 条原版默认 GameRules** 一并写入（含 `spawnRadius`、`maxEntityCramming`、`playersSleepingPercentage` 等数值型规则），另加「奖励箱」开关。1.15 及更早仍写 `generatorName` / `GeneratorOptions` 老字段。
- `initialized=0`：进世界时由游戏自己定位出生点、生成出生区块，避免我们猜坐标把玩家塞进石头或水里。

## v1.4.0 新增

- **游戏版本页**：`main/versions` 列表按安装分组，每个版本可「启动 / 设为默认 / 打开目录 / 删除（移到 versions/.pcl-trash）/ 从别的启动器导入」，首页 hero 上有版本下拉，直接切换当前启动版本。
- **直接创建世界**（`main/worldcreate.js`）：不启动游戏，按官方存档结构写 `saves/<名字>/level.dat`（gzip NBT）+ region/DIM-1/DIM1/data/playerdata 等目录。可选游戏模式、难度、超平坦/虚空/巨型生物群系/放大化、种子、作弊、极限模式。`DataVersion` 优先从客户端 jar 里的 `version.json`（`world_version`）读取，读不到按版本号查表。
- **世界设置扩到原版玩法**（`main/worldops.js` 改为带类型整树重写 `decodeTyped/encodeTypedGzip`）：改游戏模式、难度、作弊、硬核，另加 GameRules（死亡不掉落、昼夜循环、生物生成、火焰蔓延、自然回血）、时间（早上/正午/夜晚）、天气（晴/雨/雷暴）。写入前自动留 `level.dat.pcl-bak`。
- **世界详情内嵌模组**：点存档卡进设置面板，能看到该存档所在实例的模组，直接开关、添加 jar（按实例自动归位），也保留「进入世界」按钮（1.20+ 走 `--quickPlaySingleplayer`）。
- **联机发现改成通用协议**：`224.0.2.60:4445` 原版组播 `[MOTD]…[/MOTD][AD]port[/AD]`，任何客户端「对局域网开放」都能被扫到；同网段广播兜底；同名同端口的多路径报文按「名称+端口」归并，优先非 169.254 地址。

## 已知限制
- 基岩版世界只能查看与删除，生存设置不可改（LevelDB 格式）
- 改存档设置需要游戏先退出，运行中写入会被游戏覆盖
- 没有游戏本体下载功能，实例需要先用官方启动器 / PCL / HMCL 装好
- 网易版已从启动器移除，不再识别与唤起