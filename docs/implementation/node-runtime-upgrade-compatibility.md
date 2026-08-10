# Node 构建与运行时升级兼容性核验

核验日期：2026-08-10。

## 结论

GitHub CI 必须离开 Node.js `20.18.0`。当前锁定的 `testcontainers@12.1.0` 要求 Node.js `>=22.22`，`vite@8.2.1` 与 `rolldown@1.2.3` 要求 `^20.19.0 || >=22.12.0`；在 `20.18.0` 上继续安装只会依赖 npm 的宽松 engine 警告，并会让 Rolldown 对应平台的可选原生绑定被遗漏，正是本次 CI 启动 Vitest 时找不到 native binding 的直接原因。[失败的 GitHub Actions job](https://github.com/RZDCXZ/weilu-service/actions/runs/31358713952/job/93363154800)同时报告了这些 `EBADENGINE` 警告与 Rolldown binding 错误。

不建议把 `.nvmrc`、`package.json#engines` 和 `edgeone.json` 不加区分地全部改成 `22.22.0`：EdgeOne 的构建环境和 Cloud Functions 生产运行时是两个独立版本面，官方文档目前还互相不一致。

- EdgeOne 更专门的 [Build Guide](https://pages.edgeone.ai/document/build-guide)列出预装的 `22.21.1`、`24.5.0`、`24.11.0`，并说明会读取仓库根目录 `.nvmrc`，在未预装时自动下载并切换指定版本。
- 但 [edgeone.json 配置页](https://pages.edgeone.ai/document/edgeone-json)仍只推荐到 `22.11.0`，并警告使用其他版本可能导致部署失败。
- [Cloud Functions 文档](https://pages.edgeone.ai/document/cloud-functions)仍把服务器 Node.js runtime 写为 `v20.x`。`edgeone.json#nodeVersion` 文档描述的是**构建环境**版本，不能证明 SSR/Route Handler 的生产函数已经运行在 Node 22 或 24。

因此推荐：CI 与 EdgeOne **构建环境**统一使用其预装的 Node.js `24.11.0`；不要把这一步描述为生产 runtime 升级。发布前必须通过 EdgeOne 预览构建日志和一个受控的运行时探针分别确认 build-time 与 Cloud Functions 的 `process.version`，再决定是否提高项目的生产 `engines.node` 下限。若只在 Node 22 与 Node 20 之间选择，`22.22.0` 能满足当前依赖，但截至核验日 Node 22 已是 Maintenance LTS，计划于 2027-04-30 EOL；Node 24 是 Active LTS，计划于 2028-04-30 EOL，所以 EdgeOne 已预装的 `24.11.0` 是更长寿、也更贴近平台的构建/CI 基线。[Node.js 官方发布计划](https://github.com/nodejs/Release#release-schedule)

## 依赖兼容矩阵

下表核对的是当前 `package-lock.json` 实际锁定版本，不是假设的 semver 最新版本。npm registry 链接指向各发布包的一手 package metadata。

| 组件              | 锁定版本与 Node engine                                                                                                       | Node 22.22       | Node 24.11 | 判断与迁移风险                                                                                                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js           | [`16.3.0`: `>=20.9.0`](https://registry.npmjs.org/next/16.3.0)                                                               | 支持             | 支持       | [Next 16 官方文档](https://nextjs.org/docs/app/guides/upgrading/version-16)同样给出最低 `20.9.0`。本次不升级 Next；SWC 与 Sharp 等平台原生包必须在目标系统干净安装。                                                      |
| React / React DOM | [`react@19.2.8`](https://registry.npmjs.org/react/19.2.8)、[`react-dom@19.2.8`](https://registry.npmjs.org/react-dom/19.2.8) | 支持             | 支持       | 当前版本已经在使用，Node 切换不会触发 React 主版本迁移。[React 19.2 发布说明](https://react.dev/blog/2025/10/01/react-19-2)覆盖 Node SSR。                                                                                |
| TypeScript        | [`6.0.3`: `>=14.17`](https://registry.npmjs.org/typescript/6.0.3)                                                            | 支持             | 支持       | TypeScript 版本不变，隔离验证已通过。项目使用 `@types/node@26.2.0`，未来引用新 Node API 时仍须核对真实 runtime。                                                                                                          |
| Vitest            | [`4.1.10`: `^20.0.0 \|\| ^22.0.0 \|\| >=24.0.0`](https://registry.npmjs.org/vitest/4.1.10)                                   | 支持             | 支持       | [Vitest 4 迁移指南](https://vitest.dev/guide/migration)要求 Node 20+ 与 Vite 6+。当前版本和测试配置不变。                                                                                                                 |
| Vite              | [`8.2.1`: `^20.19.0 \|\| >=22.12.0`](https://registry.npmjs.org/vite/8.2.1)                                                  | 支持             | 支持       | Vite 是 Vitest 的嵌套依赖。[Vite 8 官方说明](https://vite.dev/blog/announcing-vite8)确认该 engine，并说明 Vite 8 已改用 Rolldown。                                                                                        |
| Rolldown          | [`1.2.3`: `^20.19.0 \|\| >=22.12.0`](https://registry.npmjs.org/rolldown/1.2.3)                                              | 支持             | 支持       | 当前失败点。Rolldown 按 OS/CPU/libc 安装可选原生 binding；Node 20.18 不满足 binding 的 engine。                                                                                                                           |
| Testcontainers    | [`12.1.0`: `>=22.22`](https://registry.npmjs.org/testcontainers/12.1.0)                                                      | 支持（恰好下界） | 支持       | [v12.0.0 官方发布说明](https://github.com/testcontainers/testcontainers-node/releases/tag/v12.0.0)明确把最低版本提高到 22.22；其依赖 [`undici@8.10.0`](https://registry.npmjs.org/undici/8.10.0)还要求 Node `>=22.19.0`。 |
| Playwright        | [`1.62.1`: `>=20`](https://registry.npmjs.org/@playwright%2ftest/1.62.1)                                                     | 支持             | 支持       | [Playwright 当前系统要求](https://playwright.dev/docs/intro)推荐受支持的 22.x/24.x/26.x；CI 仍需安装 Chromium 与系统依赖。                                                                                                |

CI 里另外出现的 `eslint-visitor-keys@5.0.1` 要求 `^20.19.0 || ^22.13.0 || >=24`，Node 22.22 与 24.11 也都满足；所以选择 24.11 不需要为 ESLint 另设例外。

## Node 主版本自身的风险

Node 22 相比 20 有少量需要人工审计的语义变化：`import ... assert { type: "json" }` 已被移除，必须改用 import attributes；默认 stream high-water mark 从 16 KiB 提高到 64 KiB，可能用更多内存；从 22.12 起 `require(esm)` 默认启用，包的条件导出选择可能改变。[Node 20→22 迁移说明](https://nodejs.org/en/blog/migrations/v20-to-v22)、[Node 22 发布说明](https://nodejs.org/en/blog/announcements/v22-release-announce)、[Node 22.12.0 发布说明](https://nodejs.org/en/blog/release/v22.12.0)

仓库静态扫描没有发现 import assertions、`require()`、`process.binding`、已移除的旧 Buffer 构造方式或直接操作 Node streams 的业务代码；根 `package.json` 又明确声明 `"type": "module"`，降低了模块自动探测差异的风险。Node 24.11 跨越了同一批 Node 22 变化，因此仍要保留完整测试与预览门禁；依赖矩阵本身均明确接受 Node 24。

不要固定到已被安全补丁取代的 `22.22.0`。它确实存在，并于 2026-01-13 作为安全版本发布，但截至核验日 Node 22 最新发布线已经前进；若平台条件要求 Node 22，应选当时最新的受支持 22.x patch，而不是只满足 Testcontainers 下界。[Node 22.22.0 发布说明](https://nodejs.org/en/blog/release/v22.22.0)、[Node 22 最新发布目录](https://nodejs.org/download/release/latest-v22.x/)

## npm、锁文件与原生绑定

Node `20.18.0` 在失败 CI 中携带 npm `10.8.2`；官方 Node `22.22.0` 携带 npm `10.9.4`。仓库的 `package-lock.json` 是 `lockfileVersion: 3`，而 npm 官方说明该格式由 npm 9+ 使用并向 npm 7 兼容，因此 npm 10 小版本变化不需要重建锁文件。[package-lock 格式说明](https://docs.npmjs.com/cli/v10/configuring-npm/package-lock-json/)

CI 应继续使用 `npm ci`：它会先清理已有 `node_modules`，严格按锁文件安装，并且不会改写 `package.json` 或 lockfile。[npm ci 官方文档](https://docs.npmjs.com/cli/v10/commands/npm-ci/)这对本项目尤其重要，因为 Rolldown、Next SWC、Sharp、Tailwind Oxide、Lightning CSS 和 resolver 均包含按 OS/CPU/libc 选择的原生包，跨 Node 或跨平台复用 `node_modules` 会制造错误信号。

不要用 `--force` 或关闭 optional dependencies 来掩盖 engine 问题。npm 的 `engine-strict` 默认为 `false`，通常只产生警告；这不代表包在不满足 engine 时可正确执行。[npm engine 配置](https://docs.npmjs.com/cli/v10/using-npm/config/#engine-strict)本次日志已经证明“安装完成且只有 warning”并不等价于“原生绑定可加载”。

## 隔离验证结果

为避免改动工作区，在临时目录对当前 Git `HEAD` 做了以下验证：

1. macOS arm64，Node `22.22.0` / npm `10.9.9`：干净 `npm ci` 无 `EBADENGINE`；`npm run check` 通过，包含 12 个 Vitest 文件、77 个测试和 Next 16.3 生产构建；随后 4 个 Playwright E2E 全部通过，测试使用的 PostgreSQL Testcontainer 正常启动和清理。
2. macOS arm64，Node `24.11.0` / npm `10.9.9`：同样完成干净安装、77 个测试、Next 生产构建和 4 个 Playwright E2E，全部通过。
3. Linux arm64，官方 `node:24.11.0-bookworm-slim` / npm `11.6.1`：干净 `npm ci`、Rolldown 原生 binding 加载、Vitest 启动、类型检查和 Next 生产构建全部通过。
4. Linux x64（与 GitHub hosted Ubuntu runner 架构一致），官方 `node:24.11.0-bookworm-slim` / npm `11.6.1`：干净 `npm ci` 后成功加载 `@rolldown/binding-linux-x64-gnu`，Vitest 正常启动。

这些结果足以判定 Node 22.22 与当前代码/锁文件兼容，并直接验证推荐的 Node 24.11 能在 Linux x64 安装本次缺失的原生 binding；但仍不能代替 GitHub-hosted Ubuntu 的完整 CI 重跑，也不能证明 EdgeOne 生产函数的 runtime 已升级。

## 实施门禁

建议后续修复按以下边界进行：

1. 将 CI/构建 Node 设为 EdgeOne Build Guide 已列为预装的 `24.11.0`，运行一次真正的 GitHub Actions 全链路；不要选择不再是当前安全 patch 的 `22.22.0`。
2. 保留 `npm ci`，确认日志中不再有任何 `EBADENGINE`，并确认安装了 GitHub runner 对应的 `@rolldown/binding-linux-x64-gnu`。
3. 运行现有 `npm run check` 与 `npm run test:e2e`；浏览器下载步骤不变。
4. 在 EdgeOne 创建预览部署，分别记录构建日志中的 `node -v` 与 SSR/Route Handler 中受控输出的 `process.version`。只有两者都符合预期，才能修改宣称生产 runtime 的文档或提高生产 engine 下限。
5. 若预览证明 Cloud Functions 仍是文档所述 Node 20.x，则把“Node 24 构建/CI”和“Node 20 生产 runtime”作为显式双基线，并增加 Node 20 生产 smoke；同时向 EdgeOne 确认 Node 22/24 Cloud Functions 的升级计划。Node 20 已于 2026-04-30 EOL，这一托管约束本身是需要消除的生产安全风险，而不是 CI 修复可以掩盖的问题。[Node.js 官方发布计划](https://github.com/nodejs/Release#release-schedule)

最终判定：**CI/构建升级到 EdgeOne 预装的 Node 24.11.0 为 go；把 EdgeOne 生产 Cloud Functions runtime 同步宣称为 Node 24 为 no-go，必须先通过预览环境实测。**
