# PCL-Glass · 玻璃液态启动器

[![release](https://img.shields.io/github/v/release/zhangxxx220/PCL-Glass?style=flat-square&color=22c55e&label=release)](https://github.com/zhangxxx220/PCL-Glass/releases/latest)
[![downloads](https://img.shields.io/github/downloads/zhangxxx220/PCL-Glass/total?style=flat-square&color=38bdf8)](https://github.com/zhangxxx220/PCL-Glass/releases)
[![license](https://img.shields.io/github/license/zhangxxx220/PCL-Glass?style=flat-square)](LICENSE)
[![platform](https://img.shields.io/badge/platform-Windows%20x64-0ea5e9?style=flat-square)]()

一个自己写的 **Minecraft 桌面启动器**（Electron，不是网页），界面对齐「液态玻璃」风格：全透明磨砂面板、自绘无边框窗口、玻璃质感的导航栏与按钮、统一的高光/折射边缘。

目标是「点启动就直接进游戏」——不弹官方启动器、不弹二次菜单，选好世界就是 `--quickPlaySingleplayer` 直接落地。

> 当前版本 **1.8.0**。与 Mojang / Microsoft 无关，不附带任何游戏本体。

<!-- point-star-hint -->
> 觉得这套界面有意思的话，点个 ⭐ **Star**，也是我继续更新的动力。

---

## 界面

| | |
| --- | --- |
| ![首页 · 液态玻璃](docs/shots/01-home.jpg) | ![模组商城 · Modrinth](docs/shots/02-modstore.jpg) |
| ![世界详情 · 改设置](docs/shots/03-world.jpg) | ![下载游戏 · 官方源](docs/shots/04-download.jpg) |

> 全部截图都是真机跑出来的界面，不是设计稿；无边框窗口、磨砂面板、玻璃高光都是 CSS 自绘的。

## 下载

两种装法都在同一下载页，按自己习惯挑：

| 方式 | 文件 | 说明 |
| --- | --- | --- |
| **安装版**（常规用法） | [PCL-Glass-1.8.0-Setup.exe](https://github.com/zhangxxx220/PCL-Glass/releases/latest/download/PCL-Glass-1.8.0-Setup.exe) · 77 MB | 双击安装，默认装到 `Program Files\PCL-Glass`，自动创建桌面 + 开始菜单快捷方式，写入卸载项（控制面板可卸） |
| **便携版**（U 盘 / 不想装） | [PCL-Glass-1.8.0-win64.zip](https://github.com/zhangxxx220/PCL-Glass/releases/latest/download/PCL-Glass-1.8.0-win64.zip) · 108 MB | 解压即用，不写注册表、不改系统，放 U 盘也能跑 |
| 全部发布版本 | [Releases](https://github.com/zhangxxx220/PCL-Glass/releases) | 历史版本都在这里 |
| 源码 | `Code → Download ZIP` 或 `git clone` | 348 KB，26 个文件 |

**首次运行：** 启动器会自动全盘扫描已装的 Minecraft（官方启动器 / PCL / HMCL / Prism / CurseForge / Modrinth 都认）；没装 Java 也会自动下载对应大版本的运行时。exe 未签名，SmartScreen 提示「未知发布者」时点「更多信息 → 仍要运行」。

---

## 功能

### 一、全平台实例识别
启动器每次启动（或点「重新扫描」）都会做一次全盘探测，命中就列出来，不管你用哪个启动器下的游戏版本：

| 来源 | 识别依据 |
| --- | --- |
| 官方启动器（JVM 版） | `%APPDATA%\.minecraft` |
| 官方启动器（UWP 容器） | `%LOCALAPPDATA%\Packages\Microsoft.4297127D64EC6_*\LocalCache\Local\.minecraft` |
| PCL / HMCL | `.minecraft-pcl`、`.minecraft-hmcl`、含 `PCL.ini` / `hmcl.json` 的目录 |
| Prism / MultiMC | `instances/*`，每个子实例单独列出 |
| CurseForge / Modrinth | `curseforge\minecraft\Instances`、`com.modrinth.theseus\profiles` |
| 基岩版 | `Microsoft.MinecraftUWP_*` 与 Betas 包 |
| 其它 | 各盘符根目录向下 3 层内名字像 `.minecraft` 且含 `versions`/`saves`/`assets` 的目录 |

盘符浅扫带时间预算，不会把界面卡住。

### 二、启动游戏（Java Edition）
- 自己解析 `versions/<id>/<id>.json`：拼 classpath、按 `rules` 过滤当前系统、解压 natives、拼 JVM 参数，直接 `spawn` `net.minecraft.client.main.Main`，跳过官方启动器
- **Java 全自动**：不填路径也能跑。优先用设置里的 Java → 已装运行时 → 系统探测（按版本要求的大版本精确匹配）→ 都没有就去 **Mojang 官方运行时清单**按文件并发下载一个对应版本的 JRE 装上
- 版本声明需要的 Java 大版本直接读 `javaVersion.majorVersion`，不靠版本号猜
- 启动先选世界：列出全部存档，按存档自己的版本自动找实例
  - 唯一匹配 → 带 `--quickPlaySingleplayer` 直接进世界
  - 多个同号实例（1.21.4 与 1.21.4-Fabric 并存）→ 再让你选一次，模组跟着实例走
  - 一个都没匹配到 → 提示缺版本，可用现有版本先启动，或一键跳到下载页并自动填好版本号
- 基岩版走 `minecraft://` 协议唤起 Microsoft Store 版客户端（UWP 不支持命令行直进存档）

### 三、下载游戏（官方源）
- 读 Mojang 官方 `version_manifest_v2.json`，列全部版本（正式版 / 快照 / 全部），可搜索
- 一键装出标准 `.minecraft` 结构：版本 json + 客户端 jar + `libraries/` + `assets/`（资源可关）
- 带 sha1 校验、断点续装、8 并发拉资源、进度面板可取消
- 装完自动重扫，首页版本下拉立刻可用

### 四、模组商城（联网）
- 直连 **Modrinth 官方开放 API**，免密钥、免注册、不花钱
- 按游戏版本、加载器（Fabric / Forge / NeoForge / Quilt）过滤，可按下载量 / 最新 / 相关度排序
- 选一个实例安装 → 自动挑该版本 + 加载器适配的文件，下到 `versions/<实例>/mods/`，并登记归属，启动时按实例隔离搬运，不会串到别的实例
- 原版实例会被拦下并提示先装加载器
- 模组管理页：拖入 jar 自动识别它属于哪个实例（按 mod 元数据里的依赖版本 / 加载器判断），也可手动指定实例、开关模组、删除

### 五、世界（存档）管理
- 扫所有已识别安装的 `saves/`，自己解析 `level.dat`（NBT + gzip），显示世界名、模式、难度、版本、大小、最后游玩时间
- 存档没了刷新即消失（每次进页面重扫，不缓存）
- 世界详情里可以改：游戏模式（生存/创造/冒险/旁观）、难度、允许作弊、硬核、常用 GameRules（死亡不掉落、昼夜循环、生物生成、火焰蔓延、自然回血）、时间、天气
  - 写入前自动留 `level.dat.pcl-bak`，只改定长字段，不重排 NBT
- **直接创建世界**（不启动游戏）：按官方存档结构写 `saves/<名字>/level.dat`
  - 写完整原版 `WorldGenSettings`（1.16+）：主世界 `minecraft:noise` + `overworld` 密度函数 + `multi_noise` 生物群系源，下界 / 末地同构，结构生成全开
  - 世界类型：默认 / 超平坦 / 虚空 / 单生物群系（平原、沙漠、雪原、海洋、针叶林、丛林）
  - 46 条原版默认 GameRules、种子、奖励箱、作弊、极限模式
  - `initialized=0`，出生点与出生区块交给游戏自己生成
- 备份世界（`saves/.pcl-backup/`）、删除（移到 `saves/.pcl-trash/`，可手动恢复）

### 六、存档转移与整机备份
挂在世界设置里：
- **一键备份整个游戏到 U 盘**：robocopy 多线程增量，把所有版本、存档、模组、配置拷到 `PCL备份_<目录名>_<时间戳>`，断了再点一次接着拷
- **导出这个存档**：单个世界打 zip，目标默认落到可移动盘
- **导入存档 zip**：解到 `saves/`，校验 `level.dat`，重名自动加「-导入N」，不覆盖原存档

### 七、本地联机
- 用原版协议发现房间：`224.0.2.60:4445` 组播 `[MOTD]…[/MOTD][AD]port[/AD]`，同网段广播兜底。任何客户端「对局域网开放」都能被扫到，同端口多路径报文按「名称+端口」归并
- 开房间：TCP 端口转发到本机，给同网段的人直连
- 手动直连：填房主 IP + 端口

### 八、界面
- 无边框窗口、自绘标题栏、液态玻璃导航栏 / 卡片 / 按钮 / 弹层，统一高光与折射边缘
- 页面：首页、游戏版本、下载游戏、世界、模组、模组商城、本地联机、设置
- 全局最小化、关闭、拖拽移动；启动游戏后自动最小化

---

## 目录结构

```
main.js               主进程：窗口、IPC、启动编排、Java 准备
preload.js            contextBridge 白名单（渲染层只能调这些）
main/mc.js            版本解析、classpath、natives 解压、spawn java
main/scan.js          多平台安装探测 + 世界扫描
main/java.js          Java 探测 / Mojang 运行时下载 / Adoptium 兜底
main/downloader.js    Mojang 版本与资源下载（sha1 校验、并发、续传）
main/nbt.js           NBT 读写（level.dat）
main/worldops.js      世界改设置 / 备份 / 删除 / 恢复
main/worldcreate.js   不启动游戏直接写入原版存档
main/modmeta.js       模组元数据解析、实例匹配、按实例分发
main/modstore.js      Modrinth 搜索 / 版本 / 安装
main/backup.js        识别可移动盘、存档导出导入、整机 robocopy 备份
main/lan.js           局域网发现 + TCP 端口转发
renderer/             界面（index.html / style.css / app.js，原生 JS）
build/make-web.py     把界面裁成单文件网页演示版
build/installer.nsi   安装版打包脚本（NSIS 3）
```

## 开发运行

```bash
npm install
npm start
```

需要 Electron 32+。渲染层是原生 JS（没有 React/Vue、没有打包器），改完直接重启窗口就生效；主进程改了要重启应用。

## 打包

**便携版**（仓库不带 Electron 二进制，自己组装）：
1. 下载 `electron-v32.3.3-win32-x64.zip` 并解压
2. 删掉 `resources/default_app.asar`
3. 把本仓库（`main.js`、`preload.js`、`package.json`、`main/`、`renderer/`）放进 `resources/app/`
4. `electron.exe` 改名为 `PCL玻璃液态.exe`
5. 整个目录打包成 zip

**安装版**（Windows 下有 NSIS 即可，Linux / macOS 也能直接构建）：
```bash
# 把便携版 zip 解到 build/app/
unzip PCL-Glass-1.8.0-win64.zip -d build/app
cd build && makensis -INPUTCHARSET UTF8 installer.nsi   # 产出 PCL-Glass-1.8.0-Setup.exe
```

## 已知限制

- 基岩版存档只能查看 / 删除，生存设置改不了（LevelDB 格式）
- 改存档设置要先把游戏退出，运行中写入会被游戏覆盖
- 模组商城只接了 Modrinth（CurseForge 需要 API Key，未接）
- 启动器不含游戏本体，也没有账号登录（走离线用户名启动）
- 网易版不识别、不唤起

**关键词**：Minecraft 启动器 · PCL2 平替 · 玻璃液态 UI · Electron · Windows x64 · 免登录离线启动 · Modrinth 模组商城

## 许可证

MIT，见 [LICENSE](LICENSE)。

Minecraft 是 Mojang Studios / Microsoft 的商标与作品，本项目与其无关联，不包含任何游戏资源。
