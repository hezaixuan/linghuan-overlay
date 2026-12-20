# 灵幻抖音悬浮小窗 · 官网

> 随时随地，想刷就刷。纯静态两页站点（介绍 + 下载），无构建步骤、无外部依赖，直接由 GitHub Pages 托管。

```
linghuan-site/
├─ index.html                 介绍页
├─ download.html              下载页
├─ assets/
│  ├─ style.css               全站样式
│  ├─ main.js                 进场动画 / 锚点滚动 / 复制邮箱 / 年份
│  ├─ icon.ico                站点图标
│  ├─ screenshot-scene.jpg    首屏使用场景截图（小窗悬浮在游戏画面上）
│  └─ icon.ico                站点图标
└─ .nojekyll                  关闭 Jekyll 处理
```

## 部署到 GitHub Pages

站点已放在本仓库的 `docs/` 目录，并在仓库 Settings → Pages 中设置为 `main` 分支 `/docs`，访问地址：

<https://hezaixuan.github.io/linghuan-overlay/>

如果以后迁移仓库或重新开启：把本目录全部文件放进仓库的 `docs/`，在 Settings → Pages 选 `Deploy from a branch` → `main` → `/docs` 即可。

## 下载链接与 Release 资源名

`download.html` 里两个按钮指向 GitHub Releases 的固定英文资源名（`latest` 永远指向最新 Release）：

| 页面按钮 | Release 附件名（必须一致） | 对应本地文件 |
|---|---|---|
| 下载便携版 | `LingHuan-Overlay-Portable.zip` | `灵幻抖音悬浮窗-便携版.zip`（约 157 MB） |
| 下载源码版 | `LingHuan-Overlay-Source.zip` | `灵幻抖音悬浮窗-源码版.zip`（约 45 KB） |

便携版 157 MB 超过 GitHub 仓库单文件 100 MB 限制，**只能作为 Release 附件上传**，不能直接提交进仓库。发布新版本时沿用这两个附件名，`latest` 链接会自动指向新版本。

## 国内下载加速

每张下载卡片下都有「加速线路」链接，通过 `ghfast.top` / `gh-proxy.com` 两个公益加速网关转发 GitHub Releases 链接，浏览器直接下载。如果某个线路失效，可替换成其它网关，或换成国内网盘直链。

## 本地预览

直接双击 `index.html` 即可；或在本目录执行 `python -m http.server 8080` 后访问 `http://localhost:8080/`。
