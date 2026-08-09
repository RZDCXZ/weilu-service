# 01 — 公开入口到真实演示沙箱

**What to build:** 让匿名访客从公开作品集入口选择演示模式，创建一个由真实 PostgreSQL 持久化并受沙箱隔离的演示空间，然后进入可继续扩展的维履应用壳。这个首个纵向切片同时证明既定应用、API、数据库和部署运行时能够协同工作。

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [x] WL-G00、WL-G01、WL-G02、WL-G03 可从公开入口连续完成模式选择、创建中、创建成功和进入共享角色框架；不要求注册或展示通用登录框。
- [x] 创建沙箱由同源 HTTP 业务接口完成，在真实 PostgreSQL 中写入沙箱代次、创建时间、固定到期时间和所选导览入口，并通过安全 HttpOnly、SameSite Cookie 维持匿名会话。
- [x] 首批持久化表、外键和唯一约束携带 sandbox_id，正常应用数据库身份不能绕过 RLS；针对另一沙箱的读取和修改在真实 PostgreSQL 集成测试中失败。
- [x] 实施前根据当前官方资料验证 Next.js、Hono、Drizzle、Neon 与 EdgeOne Functions 的运行时和连接方式；任何不满足 RLS、同源 API 或后续后台任务要求的能力差距均被明确记录，而不是静默削弱规格。
- [x] 公开入口持续显示公开作品集 RC、合成数据、24 小时沙箱和非生产用途边界；核心首屏不依赖运行时第三方字体、脚本、地图、图片或图标 CDN。
- [x] HTTP + 真实 PostgreSQL 测试覆盖成功创建、重复客户端重试、无效模式、数据库事务失败和跨沙箱隔离；基础格式、类型、测试与构建检查可在 CI 中运行。
- [x] 使用 @product-design 的 image-to-code 工作流，以批准的 product-ui 中 WL-G00–G03 和「现场账本」设计系统为视觉真相源；页面必须连接真实创建接口，不能复制原型的静态成功状态。
- [x] 在 Codex Desktop 内置浏览器中以相同内容和状态对照原型与实现，至少检查 1440×1024、390×844 和 360×800；执行 design-qa、修复全部 P0/P1/P2，并使最新报告写明 final result: passed。

## Comments

- 2026-08-09：实现完成。`npm run check` 通过，HTTP + PostgreSQL 17 集成测试 8/8 通过；迁移脚本已在空库验证首次应用与重复安全跳过。
- 运行时核验与能力差距记录见 `docs/implementation/stack-capabilities.md`；视觉与响应式证据见根目录 `design-qa.md`，最终结果为 passed。
- 审查收尾新增同一 `requestId` 并发去重与模式冲突回归，数据库事务通过沙箱级 advisory lock 串行化首建；同时统一领域术语并合并 PostgreSQL/Neon 的公共数据存储逻辑。
- 术语修正后的 WL-SAL03、WL-CUS04 已按 1440 × 1024 同视口重新捕获原型与真实实现，并补充聚焦并排证据；最终 design-qa 仍为 passed。
