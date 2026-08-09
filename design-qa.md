# Ticket 01 设计 QA

- QA 日期：2026-08-09
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4174/`
- 生产实现：`http://127.0.0.1:3000/`
- 浏览器：Codex Desktop 内置浏览器，DPR 1

## 对比范围

| 页面   | 内容与状态                           |    CSS 视口 | 并排证据                                                                                       |
| ------ | ------------------------------------ | ----------: | ---------------------------------------------------------------------------------------------- |
| WL-G00 | 公开入口、完整演示主故事             | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-landing-1440x1024.jpg`            |
| WL-G00 | 同一公开入口移动首屏                 |   390 × 844 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-landing-390x844.jpg`              |
| WL-G01 | 快速售后模式已选                     |   360 × 800 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-mode-360x800.jpg`                 |
| WL-G02 | 完整演示沙箱创建成功                 |   360 × 800 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-ready-360x800.jpg`                |
| WL-G03 | 林夏 / 销售，WL-SAL03 共享角色框架   | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-shell-full-review-2880x1024.jpg`  |
| WL-G03 | 周岚 / 客户管理员，WL-CUS04 导览入口 | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-shell-quick-review-2880x1024.jpg` |

并排证据左侧为批准原型，右侧为真实实现。实现截图来自真实同源 API 与 PostgreSQL 沙箱会话，不使用静态成功开关。浏览器内容区会扣除滚动条宽度，因此报告以 CSS 视口为准，并保持两侧原始比例。

WL-SAL03 与 WL-CUS04 的原型、实现原图均为 1440 × 1024 px、DPR 1，并排证据为 2880 × 1024 px，无密度缩放。术语复核另提供可读尺寸的聚焦证据：

- `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-shell-full-terminology-focus-700x440.jpg`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-01/comparison-shell-quick-terminology-focus-1942x320.jpg`

WL-CUS04 原型已经进入完整表单，ticket 01 实现停在共享框架内的导览入口；因此该组只比较共享框架、安全语义与设备上下文，不对尚属后续业务 ticket 的表单控件做逐像素判断。

## 结果

- 没有剩余可执行的 P0、P1 或 P2 差异。
- 字体、暖白画布、陶土主行动、危险红、安全绿、细边框、卡片密度、公开边界和共享角色框架均与「现场账本」一致。
- 1440 × 1024、390 × 844、360 × 800 均无横向溢出；可见交互目标均至少 44 × 44 px；缺失 `alt` 图片 0，未命名交互控件 0。
- 新浏览器标签页的 console error 0、warning 0。开发环境左下角的 Next.js 工具按钮不属于生产构建。
- [P3] 原型移动公开页保留“设计覆盖”目录按钮；生产实现不暴露原型目录，只在桌面标明 WL-G00–G03 覆盖。这是交付边界差异，不影响访客任务。
- [P3] 原型显示沙箱“剩余”时间，创建前实现显示固定“沙箱时限 24:00”；创建后共享框架使用数据库到期时间计算剩余值。实现语义更准确。

## 修复迭代

1. [P1] Next.js/Hono 适配器在本地重建内部请求 URL，导致浏览器同源 POST 被误判为跨域。
   - 修复：按代理公开协议与 Host 归一化 Origin；新增真实 PostgreSQL 回归测试。
   - 复核：使用原 `requestId` 重试成功，且只产生一个沙箱。
2. [P2] 390 px 公开页品牌链接高度为 35 px。
   - 修复：共享 wordmark 设置 44 px 最小高度。
   - 复核：390 × 844 与 360 × 800 小触控目标均为 0。
3. [P2] Next.js 16 对全局平滑滚动发出路由切换警告。
   - 修复：按本地 Next.js 16 文档在根 `<html>` 声明 `data-scroll-behavior="smooth"`。
   - 复核：全新标签页控制台 error 0、warning 0。
4. [P1] 共享角色框架中出现“原子转化”“设备编号”“设备类型”三处领域词汇漂移。
   - 修复：按领域上下文统一为“线索转化”“设备序列号”“产品型号”。
   - 复核：重新捕获 WL-SAL03 与 WL-CUS04 的原型、真实实现和聚焦区域；前者明确显示“原子转化”到“线索转化”的规范修正，后者显示同一 MC-AC7 / AC-CHG-3-101 设备上下文使用“产品型号”和“设备序列号”。

## 技术回归

- 公开入口 → 模式选择 → 创建中 → 创建成功 → 共享角色框架连续通过。
- 创建、刷新读取、相同请求重试、同请求并发去重、请求标识与模式冲突、无效模式、事务中途失败、代理同源判断、跨沙箱 RLS 隔离均由 HTTP + PostgreSQL 17 测试覆盖。
- `npm run check` 通过；迁移脚本在空库首次应用后再次执行会按校验和安全跳过。

final result: passed
