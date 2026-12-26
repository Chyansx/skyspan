# 命名规范

## 项目名称

中英文界面和文档都写 SkySpan。仓库为 [ntars/skyspan](https://github.com/ntars/skyspan)，包名为 `skyspan`。GitHub Pages 项目路径为 `/skyspan/`。

## 文件与目录

- 目录名使用小写。源代码放在 `src/` 下，`core/` 负责控制、天体力学、星历和地形，`data/` 放常量与数据，`render/` 和 `shaders/` 负责渲染，`ui/` 负责交互界面。
- 类文件用大驼峰命名，如 `App.js` 和 `EarthDetail.js`。函数模块用小驼峰，如 `astro.js` 和 `viewState.js`。GLSL 着色器以 `.glsl.js` 结尾。
- 项目文档在 `docs/` 下使用小写英文文件名。开发和构建脚本使用 `.mjs` 扩展名。
- 不使用外部图片、贴图、字体或模型文件作为素材。唯一静态图标是 `public/icons/icon.svg`。
- 静态站点输出到 `dist/`，单文件输出为 `portable/SkySpan.html`。

## 版本与分支

`main` 是长期分支。从 `main` 切出 `feat/<简述>` 或 `fix/<简述>`。沿用原有的连续发布方式，无独立的标签或 Release。`package.json` 的 `version` 供工具链使用，代码变更通过 `git log` 追溯。离线缓存的版本取决于构建内容。

## 仓库简介

更新仓库简介时沿用英文在前、中文在后的顺序，每种语言不超过 120 个字符。建议文案如下。

> Explore the solar system in 3D, follow the Moon and save views of Earth. Runs offline in a browser.
>
> 在浏览器中观察三维太阳系、跟随月相变化、探索地球地表，支持视角收藏和离线使用。

英文主题词参见 `package.json` 的 `keywords`。本地文档更新不会更改 GitHub About。

[架构说明](./architecture.md) · [构建与部署](./release.md) · [中文使用说明](../README.zh-CN.md) · [English](../README.md)
