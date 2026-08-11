# 原型实现

本文件在 `../AGENTS.md` 的产品与视觉契约上增加原型工作流和交付检查。

## 工作循环

1. 启动或复用本地服务，在当前环境可用的浏览器中打开受影响路由。当前状态和视口可直接观察时完成。
2. 在 `src/` 实现界面，以 `../visual-targets/option-1-field-ledger.png` 校准布局、结构、密度和层级，以 `../DESIGN_SYSTEM.md` 落实可复用规则。所有受影响状态均符合两项来源时完成。
3. 在目标桌面或平板宽度复核每个受影响路由；改动可触达移动端时同时检查 360 px 和 390 px。没有横向溢出、主要动作裁切、导航重叠、不可读换行及控制台错误或警告时完成。
4. 在 `design-qa.md` 记录页面、状态、视口、发现和证据；只把可跨页面复用的产品或视觉决定提升到 `../AGENTS.md` 或对应的单一来源文档。所有受影响组合均有结果时完成。

## 交付契约

保持 `.openai/hosting.json`、`worker/index.js`、`scripts/prepare-sites-build.mjs` 和 `tests/sites-worker.test.mjs` 可交接给 Sites。交接前运行 `npm run build` 和 `npm run test:sites`；`dist/client/index.html`、`dist/server/index.js`、`dist/.openai/hosting.json` 均存在且 Sites 测试通过时完成。
