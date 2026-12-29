# 构建与部署

站点与单文件使用同一个入口 `src/main.js`。推荐用 Node.js 22 或更高版本构建。浏览器测试用到了 Node.js 22 的内置 WebSocket。查看代码来源时以提交号为准。项目沿用主分支发布方式，不打版本标签。

## 构建

```sh
npm ci
npm test
npm run verify:orbits
npm run build
npm run build:portable
npm run verify:build
npm run test:e2e -- --reuse-build
```

`verify:orbits` 离线比较随源码提供的 190 个星历位置。可在本机另备同版 DE440s，用 `npm run verify:orbits -- /path/to/de440s.bsp` 复核读取器。`verify:build` 要求站点和单文件均已生成，检查独立素材、图标与高程、许可、站点预缓存及完整性摘要，并输出每个文件的字节数、gzip 大小与 SHA-256。两项检查各自独立，具体范围见[验证说明](./verification.md)。

`npm run preview` 可在本机预览最近生成的 `dist/`。日常开发可运行 `npm run dev`，这个模式不安装离线缓存。

浏览器测试自动寻找 Chrome、Chromium 或 Edge，默认使用临时用户目录和独立的浏览器上下文。输出在 `tests/e2e/out/`。只复测一组场景时，可执行 `npm run test:e2e -- --reuse-build 05-mobile`。用 `npm run test:e2e -- --reuse-build 08-scale` 复查全景与地表之间的滚轮缩放。省略 `--reuse-build` 时会先构建。下表中的选项均可省略。

| 环境变量 | 用途 |
| --- | --- |
| `CHROME_PATH` | 指定 Chromium 系浏览器的可执行文件 |
| `E2E_BASE` | 直接测试已有的预览站点，地址应包含完整的部署路径 |
| `E2E_CDP` | 复用本机已有的浏览器调试端口 |
| `E2E_SOFTWARE=1` | 测试程序启动浏览器时使用 SwiftShader 软件渲染 |

## 网站

将 `dist/` 的内容整体部署到站点根目录或同一子目录，保留 `assets/`、`data/`、`icons/`、`manifest.webmanifest`、`index.html`、`sw.js` 和 `NOTICE.txt`。服务器应把 JavaScript 文件作为脚本返回，二进制数据路径不能重写到首页。除地球外的五份 `.bin` 已在文件内部压缩。浏览器交给解码器的数据必须与文件逐字节相同。切勿直接给这些文件加上 `Content-Encoding: gzip` 响应头，否则浏览器会先解一层。建议使用 HTTPS，对带内容指纹的资源启用长期缓存，允许浏览器重新校验入口和 `sw.js`。

已有的 [Pages 工作流](../.github/workflows/deploy.yml) 在推送至 `main` 或 `master` 时执行，也支持手动触发。工作流使用 Node.js 22 和 `npm ci`，只上传 `dist/`。本地构建与本地提交不会部署站点。若需回退，重新构建并部署经验证的提交，保持整套文件一致。

### 离线与更新

`vite.config.js` 为站点文件生成完整性摘要，结合 Service Worker 模板生成版本号。先保存全部资源，再激活新缓存。不能独立替换其中某一个文件而继续使用旧清单。验证新构建时建议按以下顺序操作。

1. 在新的浏览器配置中访问 HTTPS 或 localhost 的网站。打开「帮助」，等离线使用一栏显示已保存。可在开发者工具的 Cache Storage 中核对清单，数量以 `verify:build` 的 `site.precacheCount` 为准。停止本地预览服务器或在浏览器中模拟断网。重新打开带 `?focus=saturn` 的网址，再用搜索框导入单文件保存的地表视角码，刷新对应的站点分享链接并检查地表细化。再搜索「火星水手谷」「哥白尼环形山」「北斋坑的射纹」「奥卡托坑底的盐斑」「灶神星的相邻撞击坑」，确认五颗天体在断网后首次靠近也能显示精细地形。
2. 在旧页面打开时部署下一版。等「帮助」提示可以更新后，选择「更新并重新打开」。当前时间、目标、相机和图层应随页面恢复。
3. 如果更新包缺失资源或摘要不一致，旧缓存会保留。若当前缓存缺失文件，可以联网后在「帮助」里重新保存。激活时只清理本部署路径下的旧缓存。

浏览器是否提供安装入口取决于平台、访问协议和浏览器策略。收藏保存在浏览器的本地存储里，清除站点数据也会清除收藏。如需保留，可先将重要视角的分享链接另存。

## 单文件

`npm run build:portable` 由 `scripts/portable.mjs` 生成 `portable/SkySpan.html`。CSS、运行时代码、计算线程、图标、高程和许可说明都嵌入文件，页面无需安装 Service Worker。直接用支持 WebGL 2 的浏览器打开。验证时应从第一次载入就断网，检查地球、地表、刷新后的收藏、视角码和 PNG 下载。

还可以在首次载入前禁用 Worker，检查解码、云层、撞击坑和地表能在主线程完成。五份新增格网还需要浏览器支持 `DecompressionStream('gzip')`，加载失败时保留程序材质，控制台会给出警告。此时大范围移动和首次加载可能需要更长时间。

单文件分享使用 `SkySpan?` 开头的视角码，其他人可在网站版或单文件版中粘贴到搜索框。分享码不含电脑上的文件路径。移动或改名可能改变浏览器保存收藏的位置。

[使用说明](../README.zh-CN.md) · [实现与参数](./architecture.md) · [数据与许可](../THIRD-PARTY.md)
