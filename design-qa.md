# Ticket 02 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://localhost:4174/#/app/WL-G09?role=customerOperator`
- 生产实现：`http://localhost:3010/sandbox/e5b9ac03-2a8b-5171-97d3-d84f56be4001?screen=WL-G09`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 身份与数据：唐唯 / 客户操作员，真实同源 API 与 PostgreSQL 沙箱会话

## 对比范围

| 页面   | 内容与状态                      |    CSS 视口 | 并排证据                                                                           |
| ------ | ------------------------------- | ----------: | ---------------------------------------------------------------------------------- |
| WL-G09 | 403、404、409、429 通用请求状态 | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-02/desktop-g09-comparison.png`      |
| WL-G05 | 八个服务端身份与当前身份选中态  | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-02/desktop-switcher-comparison.png` |
| WL-G05 | 移动身份控件与可滚动切换器      |   375 × 812 | `.scratch/weilu-service-portfolio-rc/qa/ticket-02/mobile-switcher-comparison.png`  |

并排证据左侧为批准原型，右侧为真实实现。桌面原图均为 1440 × 1024 px；移动原图均为 375 × 812 px。实现截图不是静态成功开关，而是服务端会话中唐唯身份返回的真实范围、职责和落点。

补充实现证据：

- `.scratch/weilu-service-portfolio-rc/qa/ticket-02/mobile-g09-implementation.png`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-02/desktop-g09-implementation.png`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-02/desktop-switcher-implementation.png`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-02/mobile-switcher-implementation.png`

## 结果

- 没有剩余可执行的 P0、P1 或 P2 差异。
- WL-G03、WL-G05、WL-G09 均显示当前人物、角色、服务端范围、职责与切换后落点；直接打开 WL-G05 会进入同一角色切换状态。
- 桌面侧栏宽度、状态页网格位置和 290 px 卡片高度与批准原型一致；切换器在桌面端的 820 × 608.59 px 外框、位置和 96 px 身份行高与原型一致。
- 375 × 812 移动视口无横向溢出；切换器使用与原型相同的居中位置、351 px 宽度和 `86vh` 最大高度。
- 关闭切换器后焦点返回 `切换当前身份：唐唯，客户操作员` 按钮，`body` 滚动恢复；缺失 `alt` 图片 0，未命名按钮 0。
- 新浏览器状态的 console error 0、warning 0。开发环境的 Next.js 工具按钮不属于生产构建。
- [P3] 实现为了满足 ticket 的服务端落点要求，在每个身份行增加了落点编号和更完整的职责文本，因此移动切换器正文比批准原型更密；外框、行高、滚动行为和视觉语言保持一致，不影响任务完成。

## 修复迭代

1. [P2] 初版 WL-G09 网格宽度小于批准原型。
   - 修复：移除内容最大宽度，让四列网格与共享主区域同宽。
   - 复核：1440 × 1024 下原型与实现网格均为 1141.77 × 291 px，起点均为 `(265.12, 257.56)`。
2. [P2] 初版错误状态编号使用右上角绝对定位，图标和正文节奏与批准原型不同。
   - 修复：复用原型的文档流布局、24 px 内边距、32 px 编号、24 px 编号下距和 11 px 正文。
   - 复核：桌面对照中编号、警告图标、标题和按钮纵向节奏一致。
3. [P2] 初版切换器身份行过高，移动弹窗贴顶且占满视口。
   - 修复：身份行收敛到原型的 96 px；弹窗改用原型的 `min(86vh, 900px)` 与居中 overlay。
   - 复核：桌面外框尺寸与位置精确一致；移动端弹窗从 `(12, 56.84)` 开始，宽 351 px，无横向溢出。
4. [P2] 初版 G09 为展示完整授权说明导致页头换行，状态网格下移 22 px。
   - 修复：把人物、角色、范围、职责和落点压缩到既有 eyebrow 与单行说明中。
   - 复核：状态网格恢复到与原型完全相同的纵向起点。

## 功能与安全回归

- 八个身份均由服务端返回固定人物、角色、范围、职责和落点；切换请求严格拒绝额外角色或客户字段。
- 列表、详情与命令均从当前会话、沙箱和客户成员关系推导范围；不可见与跨沙箱对象返回 404，可见对象无权动作返回 403。
- 写操作验证同源、CSRF、身份版本、对象版本、幂等键和 PostgreSQL 频率窗口；旧标签页写入返回 409，限流返回带 `Retry-After` 的 429。
- 高风险拒绝写入脱敏审计；主管不能代替客户确认、豁免安全资格、直接设库存、覆盖证据或改写 SLA；许峥与顾言职责分离。
- 真实 PostgreSQL 授权矩阵 11 项通过，覆盖允许、403、404、跨沙箱、伪造角色、伪造客户范围、缺失 CSRF、旧身份、审计与限流。
- `npm run check` 通过：格式、lint、类型、19 项全量测试与 Next.js 生产构建全部成功；最终 lint 为 0 error / 0 warning。

final result: passed
