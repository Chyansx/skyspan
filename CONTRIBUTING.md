# 参与贡献

## 开发环境搭建

1. 开发与浏览器测试推荐 Node.js 22 或更高版本，与 Pages 构建环境一致。
2. `git clone https://github.com/ntars/skyspan.git`
3. `cd skyspan`，然后运行 `npm ci`
4. `npm run dev` → http://localhost:5173

## 分支模型

- `main` 为稳定分支
- 功能开发从 `main` 切 `feat/<简述>` 分支
- 修复从 `main` 切 `fix/<简述>` 分支

## 提交规范

使用 Conventional Commits 格式。

```
feat: 新增冥王星卫星轨迹显示
fix: 修正土星环倾角计算
docs: 补充 DE440 加载说明
perf: 优化小行星带渲染批次
```

## 本地验证

独立计算模块可以单独验证，例如 `node --test tests/unit/surface.test.mjs`。涉及界面时可用 `E2E_BASE` 指定当前开发预览地址，再按场景名筛选，如 `npm run test:e2e -- mobile`。

提交整体改动前运行 `npm test`、`npm run build` 和 `npm run test:e2e -- --reuse-build`。改动相机时可只复测 `08-scale` 场景。星历改动用 `npm run verify:orbits` 对照独立参考点，同一内核的读取器对照另见[验证说明](./docs/verification.md)。

涉及渲染、计算线程、数据或资源路径时，在站点构建后运行 `npm run build:portable` 和 `npm run verify:build`，再按[构建与部署](./docs/release.md)分别检查单文件断网首开和网站断网刷新。把截图及外部参考内核保存在源码仓库外，回归记录写明浏览器、视口、时间和视角码。

## PR 要求

- 变更单一，主题明确
- `npm run build` 通过
- 不引入外部图片/贴图/字体/模型素材（项目硬约束）
- 新增数值数据须在 `THIRD-PARTY.md` 登记来源与许可
- 中文注释与文档

## 行为准则

见 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。

## Issue 模板

请说明浏览器、系统和显卡，附上复现步骤、预期与实际表现。涉及特定视角时，附上分享码或截图。
