# 灵幻悬浮小窗 · 官网

> 随时随地，想刷就刷。纯静态两页站点（介绍 + 下载），无构建步骤、无外部依赖，直接由 GitHub Pages 托管。

```
linghuan-site/
├─ index.html                 介绍页
├─ download.html              下载页
├─ stats.html                 私有统计页（noindex，不在导航中展示，仅作者自用）
├─ version.json               应用启动时只读的版本检查文件（version / note / url）
├─ assets/
│  ├─ style.css               全站样式
│  ├─ main.js                 进场动画 / 锚点滚动 / 复制邮箱 / 年份 / 下载点击计数
│  ├─ icon.ico                站点图标
│  └─ screenshot-scene.jpg    首屏使用场景截图（小窗悬浮在游戏画面上）
└─ .nojekyll                  关闭 Jekyll 处理
```

## 下载统计（仅作者自己看）

`stats.html` 是给作者自己看的统计页，**未出现在任何导航、页脚或公开页面中**，并带了 `<meta name="robots" content="noindex,nofollow">`。地址：`https://hezaixuan.github.io/linghuan-overlay/stats.html`

页面上有两组数字，每次打开或点「刷新数据」实时读取：

| 指标 | 来源 | 说明 |
|---|---|---|
| 便携版 / 源码版 · 点击次数、点击总数 | 免费计数器 [abacus](https://abacus.jasoncameron.dev)（`hezaixuan-linghuan/portable`、`hezaixuan-linghuan/source`） | `assets/main.js` 在访客点击下载按钮或「换条线路」时静默 `fetch` 计数一次，不展示、不收集任何个人信息 |
| 便携版 / 源码版 · 实际下载量 | GitHub API `repos/hezaixuan/linghuan-overlay/releases/latest` 的 `assets[].download_count` | GitHub 官方统计的文件下载次数；走加速线路下载一般也会计入（线路缓存命中时不重复计） |

旧版 `v1.0.0` 的附件计数把上线前的自测、线路探测都算了进去，脚本里保留了它的基线（54 / 32，2026-12-20 17:05）；从 `v1.0.1` 起附件重新上传、计数从 0 开始，页面直接显示原始数字。发新版本时只要附件名仍是 `LingHuan-Overlay-Portable.zip` / `LingHuan-Overlay-Source.zip`，统计页会自动读到最新 Release，无需改脚本（若新版本上线时线路探测太多，可在 `BASELINES` 里给对应 tag 加一条基线）。如果 abacus 服务不可用，只影响「点击次数」那两个卡片，GitHub 实际下载量不受影响。

## 部署到 GitHub Pages

站点已放在本仓库的 `docs/` 目录，并在仓库 Settings → Pages 中设置为 `main` 分支 `/docs`，访问地址：

<https://hezaixuan.github.io/linghuan-overlay/>

如果以后迁移仓库或重新开启：把本目录全部文件放进仓库的 `docs/`，在 Settings → Pages 选 `Deploy from a branch` → `main` → `/docs` 即可。

## 应用内版本检查

`version.json` 供应用启动时**只读**访问（`https://hezaixuan.github.io/linghuan-overlay/version.json`）：

```json
{ "version": "1.0.6", "note": "更名为「灵幻悬浮小窗」· 新增 age动漫", "url": "https://hezaixuan.github.io/linghuan-overlay/download.html", "portable": { "name": "LingHuan-Overlay-Portable.zip", "size": <发布时填实际值>, "sha256": "<发布时填实际值>", "urls": ["https://github.com/hezaixuan/linghuan-overlay/releases/download/v1.0.6/LingHuan-Overlay-Portable.zip", "https://github.cnxiaobai.com/https://github.com/hezaixuan/linghuan-overlay/releases/download/v1.0.6/LingHuan-Overlay-Portable.zip"] } }
```

应用用 `version` 和本地 `package.json` 比较，更高则在托盘气泡提醒一次、设置页显示「官网已发布 vX」并给出 `url` 入口；`note` 用于气泡摘要。检查带时间戳参数绕缓存、8 秒超时、失败静默，不上传任何数据，设置里可关闭。**每次发版必须同步更新这个文件**，否则旧版用户看不到新版提示。

## 下载链接与 Release 资源名

`download.html` 里两个按钮指向**当前版本 tag 的固定英文资源名**（`releases/download/v1.0.6/...`），并列出 5 条加速线路：

| 页面按钮 | Release 附件名（必须一致） | 对应本地文件 |
|---|---|---|
| 下载便携版 | `LingHuan-Overlay-Portable.zip` | `灵幻抖音悬浮窗-便携版.zip`（约 164 MB） |
| 下载源码版 | `LingHuan-Overlay-Source.zip` | `灵幻抖音悬浮窗-源码版.zip`（约 48 KB） |

便携版超过 GitHub 仓库单文件 100 MB 限制，**只能作为 Release 附件上传**，不能直接提交进仓库。

> **为什么用固定 tag 而不是 `releases/latest/download/...`**：加速线路按完整 URL 缓存文件（实测带 `?v=` 查询串也会命中旧缓存），用 `latest` 时新版发布后线路可能还会继续发旧文件。每次发版把页面上的 tag（版本胶囊和 12 个链接里的 `v1.0.6`）换成新 tag 即可，同时让线路缓存自然失效。
>
> **发版步骤**：① 改 `package.json` 版本号、README / `changelog.json` 更新记录 ② 重打便携版/源码版 zip ③ 建新 Release（tag `vX.Y.Z`，附件名不变）并上传两个 zip ④ 改 `download.html` 的版本胶囊 + 所有 `vX.Y.Z` 链接 ⑤ 更新 `version.json` 的版本号与说明（供旧版用户检查新版）⑥ 同步到仓库 `docs/`（含 `stats.html`、`README.md`）并推送。

## 国内下载加速

每张下载卡片下都有「加速线路」链接，通过公益加速网关转发 GitHub Releases 链接，浏览器直接下载。当前优先级：`github.cnxiaobai.com`（线路一）→ `jiashu.1win.eu.org` → `proxy.baguoyuyan.com` → `github.ednovas.xyz` → `cdn.gh-proxy.com`；页面加载时并行探测，主按钮自动切到优先级最高且可用的一条。如果某条线路失效，替换成其它网关即可。

## 本地预览

直接双击 `index.html` 即可；或在本目录执行 `python -m http.server 8080` 后访问 `http://localhost:8080/`。
