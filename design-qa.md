# Ticket 03 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4174/`
- 生产实现：`http://127.0.0.1:3010/demo`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：真实同源 API、PostgreSQL 沙箱会话和数据库时钟；提醒与失败状态通过数据库边界注入，不使用前端静态成功开关

## 对比目标与证据

- source visual truth：`/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/visual-targets/option-1-field-ledger.png`
- rendered prototype：`/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/prototype/`
- rendered implementation：`/Users/why/code/fullstack-product-portfolio/weilu-service/`

并排证据左侧为批准原型，右侧为真实实现。内置浏览器在部分 390 px 原型截图中去除内容边界，原始光栅为 375 × 812 px；对比页按 CSS 视口等比归一化，不把浏览器边界误判为布局差异。

| 状态                                               |    CSS 视口 | 对比证据                                                                                |
| -------------------------------------------------- | ----------: | --------------------------------------------------------------------------------------- |
| 完整模式 15 步导览，当前步骤、证据、完成与受阻恢复 | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-full-journey-2496x888.jpg` |
| 剩余 60 分钟提醒与持续可见的沙箱边界               |   390 × 844 | `.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-hour-warning-750x812.jpg`  |
| 重置失败、关联编号、原代次保留与同请求安全重试     |   390 × 844 | `.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-reset-failure-780x844.jpg` |
| 到期或旧代次统一不存在、后台清理说明与双恢复入口   |   360 × 800 | `.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-old-link-720x800.jpg`      |

补充实现证据：

- `.scratch/weilu-service-portfolio-rc/qa/ticket-03/implementation-reset-impact-390x844.jpg`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-03/implementation-ten-warning-360x800.jpg`

## 结果

- 没有剩余可执行的 P0、P1 或 P2 差异。
- WL-G01 的完整与快速模式共享确定性业务基线，只改变初始落点与主演示清单；完整模式为 15 步并进入 `WL-SAL03`，快速模式为 14 步并进入 `WL-CUS04`。
- WL-G04 在桌面与移动端均有持续可达的 44 px 入口。导览显示人物、角色、动作、对象、完成证据和受阻恢复；关闭后 URL、普通导航和业务操作保持不变。
- WL-G08 在 60 分钟与 10 分钟阈值只播报一次非阻塞提醒；刷新、访问与切换身份不续期。到期和旧代次使用相同 404 页面，不泄露旧对象是否曾经存在。
- 重置使用影响说明与输入 `RESET` 的二次确认。真实数据库故障下弹窗保留同一个 requestId、关联编号与原代次；移除故障后原请求安全重试成功并进入新代次，旧链接立即失效。
- 重置响应体丢失时先读取当前服务端代次；旧 cookie 场景使用同一 requestId 安全重放，新 cookie 场景直接进入已签发的新代次，不会误称旧代次仍可用。
- [P3] 原型抽屉保留显式的提醒/结果状态切换器，生产实现只呈现服务端事实；生产导览也使用更窄的高密度账本抽屉和状态图标，而非原型的角色头像。两者的信息层级、动作顺序、状态语义和响应式行为一致。

## 修复迭代

1. [P1] 初版移动端同时隐藏侧栏与桌面作品集状态，导致导览、剩余时间与重置不可达。
   - 修复：增加移动端导览按钮与可点击沙箱状态入口，品牌、搜索、通知、导览和身份控件均固定为至少 44 px。
   - 复核：390 × 844 与 360 × 800 无横向溢出，低于 44 px 的可见交互目标 0。
2. [P1] 初版到期计时只钳制到 `00:00`，没有 60/10 分钟分级，也不会切换统一失效态。
   - 修复：用显式 `now` 的生命周期模型推导 `normal/hour/ten/expired`，仅在阈值变化时向读屏播报；到零后重新读取服务端事实并进入失效页。
   - 复核：60 分钟、10 分钟、0 与负时间边界的单元测试和真实数据库浏览器状态均通过。
3. [P1] 初版导览只有硬编码 `1/15` 或 `1/10`，按钮没有交互，跨角色步骤也只能去身份默认落点。
   - 修复：以 `product-ui/demo-journeys.json` 作为原型与实现的共同步骤源；服务端保存跨角色整体进度、revision、关闭与完成，身份切换成功后导航到步骤的目标页面。
   - 复核：完整 15 步、快速 14 步；完整模式第 2 步切换陈川后落到 `WL-ENG04`，同身份步骤可直达 `WL-ENG08`。
4. [P1] 重置最初没有前端入口、二次确认、失败恢复或代次原子性。
   - 修复：增加影响说明与关键字确认；数据库事务同时签发新代次、确定性种子、旧代次失效与清理任务，成功后才替换 cookie 和 URL。
   - 复核：注入真实 PostgreSQL 触发器故障时没有部分成功；同 requestId 重试返回同一新代次，另一访客沙箱不受影响。
5. [P1] 审查发现代次间复用对象 ID 会让旧深链配新 cookie 命中新对象；物理清理后旧 requestId 也可能重建已退役 sandbox ID。
   - 修复：内部对象 ID 纳入 sandbox 代次，业务种子仍保持规范化一致；清理任务从入队起就是退役 ID 墓碑，完成后继续保留，阻止 v3/v4 重生同一 ID/token。
   - 复核：旧对象 ID 配新 cookie 为 404，清理排队中及完成后的相同创建请求均为 410；滚动发布的 v3 provision 仍由数据库触发器初始化导览。
6. [P2] 生产失效页比原型缺少固定 24 小时、访问不续期、后台清理边界与两个公开恢复入口。
   - 修复：统一 `00:00` 作品集条、到期/旧代次 eyebrow、后台清理说明，以及“返回公开入口 / 创建新沙箱”动作。
   - 复核：360 × 800 并排对照中的信息层级和恢复路径一致。
7. [P2] 每日 EdgeOne 任务若每次只清理一个代次会形成无界积压。
   - 修复：数据库每轮只登记最早的一个到期代次，公开 runner 单次最多循环处理 50 个；响应不暴露任何 sandbox、任务、租约或尝试标识。
   - 复核：2 个到期代次一次完成；51 个任务分为 50、1、idle 三次有界执行。
8. [P1] 终审发现旧版活动沙箱升级后仍保留固定日期编号，重放创建会与新动态种子发生唯一约束冲突。
   - 修复：0008 在切换新 seed 读取前按 `created_at` 回填既有对象编号，同时保留对象 ID、外键与历史快照。
   - 复核：独立 PostgreSQL 分阶段应用 0001–0007、创建旧沙箱、再应用 0008；对象 ID 不变且 v4 幂等回放成功。
9. [P1] 重置已提交但响应体丢失时，浏览器可能已换 cookie，也可能仍持旧 cookie；旧实现会错误提示原代次可用。
   - 修复：先 GET current；若已换代则跳转，若原代仍在才提示保留，若旧会话 404 则以同一 requestId 重放。明确失效进入统一失效页，仅网络/5xx 保留“结果待核对”。
   - 复核：纯状态测试覆盖新/旧 cookie、404、4xx、5xx；API 集成证明旧 cookie 与旧 CSRF 可回放到同一第 2 代。
10. [P2] 自动无障碍门禁发现 muted 文本及主按钮在真实 CSS cascade 下未达到 WCAG AA。
    - 修复：深化共享 muted token，并移除覆盖 Tailwind `text-white` 的未分层 button color；同步原型 token。
    - 复核：axe 在模式选择、创建成功、导览、跨身份落点、重置两阶段和失效页均为 0 violation。

## 交互、响应式与可访问性

- 导览打开后焦点进入关闭按钮；`Tab` / `Shift+Tab` 在抽屉内首尾循环，`Escape` 关闭，焦点返回当前可见的桌面或移动入口，`body` 滚动恢复。
- 重置确认在关键字完整输入前保持禁用；pending 时不能重复提交，失败使用 `role="alert"` 并保留关联编号与可重试上下文。
- 1440 × 1024、390 × 844、360 × 800 的关键状态均完成整页对照；移动视口横向溢出 0、未命名按钮 0、缺失 `alt` 图片 0、低于 44 px 可见触控目标 0。
- 生产构建的浏览器 console error 0、warning 0。
- 原型 `npm run test:sites` 与 `npm run build` 通过；仓库 `npm run check` 通过格式、lint、类型、77 项全量测试和 Next.js 生产构建。
- `npm run test:e2e` 在 fresh PostgreSQL + `next start` 下通过 4/4：完整模式跨身份到 `WL-ENG04`、390 × 844 快速模式关闭导览后普通导航、重置与旧链接、跨沙箱对象 404；关键页面同时执行 axe WCAG 2 A/AA 自动检查。
- 当前工作区没有 EdgeOne/Neon 发布凭据，因此这里不把本地生产服务器等同于部署后冒烟；托管环境 smoke 是 ticket 43 的明确发布门禁。

final result: passed
