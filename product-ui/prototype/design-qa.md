# 维履 · Weilu Service 设计 QA

- QA 日期：2026-08-09
- 设计方向：方案 1「现场账本」
- 本地实现：`http://localhost:4173/`

## 对比目标

- source visual truth path：`/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/visual-targets/option-1-field-ledger.png`
- source visual truth：1448 × 1086 px，ImageGen 生成的桌面调度、移动工程师、移动客户三联设计板。
- rendered implementation：`/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/prototype/`
- 浏览器：Codex Desktop 内置浏览器；页面截图不含浏览器外框。

## 视口、状态与密度归一化

| 对比面 | 页面状态 | CSS 视口 | 实现原始像素 | 对比归一化 | 最终对比证据 |
|---|---|---:|---:|---|---|
| 桌面调度 | `WL-DSP04`；安全危险、请求已受理、工单待派、客户待确认 | 962 × 582 | 947 × 573 | 源设计桌面面板与实现均裁至 947 × 550；DPR 1 | `qa/comparison-desktop-header-v5.png` |
| 移动工程师 | `WL-ENG08`；4 项物理隔离均完成，主行动可用，无焦点态 | 390 × 844 | 375 × 812 | 内置浏览器内容区截图按 390 × 844 等比归一化；DPR 1 | `qa/comparison-engineer-mobile-v8.png` |
| 移动客户 | `WL-CUS05`；等待工程师到场、四维状态与双 SLA | 390 × 844 | 375 × 812 | 内置浏览器内容区截图按 390 × 844 等比归一化；DPR 1 | `qa/comparison-customer-mobile-v6.png` |
| 横向平板 | `WL-WHS03`；备件预留工作台 | 1194 × 834 | 1179 × 824 | 保留原始内容区比例，用于响应式回归 | `qa/warehouse-reservation-tablet-v1.png` |
| 大桌面 | `WL-DSP04`；同上 | 1440 × 1024 | 1425 × 1013 | 保留原始内容区比例，用于大屏回归 | `qa/dispatch-incident-desktop-v2.png` |

源设计移动面板先从 1448 × 1086 三联板中提取，再与实现首屏归一化并排；对比文件左侧为源设计，右侧为浏览器实现。内置浏览器截图会去除右侧滚动条和少量浏览器内容边界，因此报告同时记录 CSS 视口与实际光栅尺寸，避免把浏览器边界误判为布局偏差。

## Full-view comparison evidence

- 桌面整体层级与主要区域：`qa/comparison-desktop-header-v5.png`
- 工程师移动端完整首屏：`qa/comparison-engineer-mobile-v8.png`
- 客户移动端完整首屏：`qa/comparison-customer-mobile-v6.png`
- 响应式补充证据：`qa/warehouse-reservation-tablet-v1.png`、`qa/customer-request-mobile-360-v1.png`

## Focused region comparison evidence

需要聚焦核对，且已包含在上述并排文件中：

- 桌面上半屏以 947 × 550 一比一裁切，重点核对品牌栏、侧边导航、安全态、五维状态、双 SLA、下一步行动与基础事实列。
- 工程师首屏重点核对危险说明、四步物理隔离、完成图标、证据入口和固定主行动。
- 客户首屏重点核对当前进展、四维状态、时间戳、双 SLA 起始位置与固定联系行动。
- 文本、图标、细边框和 44px 触控目标在归一化图中均可读，因此未再制造会丢失上下文的微观裁片。

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 源设计板是单张生成式展示画布，部分字号、可见内容量和 SLA 示例值比产品文档更紧凑。实现优先采用 `prod.md` 的 15 分钟首次响应、8 小时永久恢复，以及持续可见的“公开作品集 RC / 合成数据 / 剩余时间”约束；这是明确的产品约束差异，不是视觉遗漏。
- [P3] 390px 内置浏览器截图的光栅内容区为 375 × 812，最终对比通过等比归一化到 390 × 844。字体、间距、颜色、图像和控件状态均在归一化后判断，不对浏览器边界差异提缺陷。

## Required fidelity surfaces

- 字体与排版：使用本地可变字重 `Noto Sans SC Local`，并以 PingFang SC、Noto Sans SC、Microsoft YaHei 回退；标题、正文、辅助信息、标签和数字计时器的字重层级清晰，无首屏截断或异常换行。
- 间距与布局节奏：桌面采用窄侧栏、主事实区和右侧不可编辑事实列；移动端保持单列阅读、16px 内容边距和底部固定主行动；360、390、938、962、1161、1194、1280、1440 宽度无横向溢出或控件遮挡。
- 颜色与视觉令牌：暖白画布、矿物灰文本、陶土橙主行动、危险红、安全绿、1px 暖灰边框均映射到统一 CSS token；语义色对比和状态使用一致。
- 图像质量与资产保真：英雄图、设备图、5 张证据图和 8 个角色头像均为真实光栅资产，按槽位比例裁切并移除 EXIF；可见图标统一使用 Phosphor Icons；不存在 emoji、手绘 SVG、CSS 图形或占位图替代。
- 文案与内容：页面使用独立可读的中文业务文案、确定性合成数据和明确安全边界；“停用待检不代表远程断电”、SLA、权利快照、命令后果、版本与幂等语义均与 `prod.md` 一致。

## 比较迭代历史

1. [P1] 工程师移动端主行动被底部导航遮挡。
   - 早期证据：`qa/engineer-isolation-mobile-v1.png`。
   - 修复：将 `.mobile-sticky-action` 固定在底部导航上方，并为移动内容预留安全底距。
   - 复核：`qa/engineer-isolation-mobile-v3.png`，后续最终证据为 `qa/comparison-engineer-mobile-v8.png`。

2. [P2] 移动路由切换保留旧滚动位置，客户详情可能从中段打开；底部导航标签过长。
   - 早期证据：`qa/customer-request-mobile-v1.png`。
   - 修复：路由变化时重置滚动位置，按角色提供短标签并保持 5 项一级导航。
   - 复核：`qa/customer-request-mobile-v2.png`，最终证据为 `qa/comparison-customer-mobile-v6.png`。

3. [P1] 桌面宽度下模拟移动角色时，底部导航覆盖内容并拦截角色切换后的点击。
   - 修复：底部导航仅在移动断点固定；桌面角色预览恢复正常文档流与可点击区域。
   - 复核：客户提交命令后跳转 `WL-CUS05`，再切换调度角色并继续导航成功。

4. [P2] 业务页额外黑色作品集栏压缩首屏，与选定视觉方向的主导航层级不一致。
   - 早期证据：`qa/comparison-desktop-header-v1.png`、`qa/comparison-engineer-mobile-v3.png`。
   - 修复：将 RC、合成数据和到期时间并入主导航；桌面使用暖白信息按钮，移动端与当前角色合为一个 44px 触控目标。
   - 复核：`qa/comparison-desktop-header-v5.png`、`qa/comparison-engineer-mobile-v8.png`、`qa/comparison-customer-mobile-v6.png`。

5. [P2] 桌面 962px 对比中侧栏过宽，导致右侧基础事实列跌落到首屏下方。
   - 早期证据：`qa/comparison-desktop-header-v3.png`。
   - 修复：1180px 以下侧栏调整为 180px，事件详情双列延后至 930px 才折叠。
   - 复核：`qa/comparison-desktop-header-v5.png`，双列比例、基础事实与源设计一致可见。

6. [P2] 工程师对比状态最初为 3/4 完成，客户详情最初使用进度轨而非源设计的四维状态表。
   - 早期证据：`qa/comparison-engineer-mobile-v3.png`、`qa/comparison-customer-mobile-v4.png`。
   - 修复：工程师页面默认呈现 4/4 已完成的可提交状态，同时保留逐项切换保护；客户页面改为客户状态、请求状态、履约结果、客户确认四维表。
   - 复核：`qa/comparison-engineer-mobile-v8.png`、`qa/comparison-customer-mobile-v6.png`。

7. [P2] 移动端两个顶部按钮仅 24px 高，通知按钮在 360px 时被 flex 收缩到 35px。
   - 修复：移动角色与作品集信息合并为单一 44px 控件，搜索、通知和身份控件固定 44px，不允许 flex 收缩。
   - 复核：360 × 800 自动探测结果为未命名控件 0、未标注字段 0、缺失 alt 图片 0、低于 44px 触控目标 0、重复 ID 0。

8. [P1] 浏览器批注复核发现工程师角色在桌面端仍被 520px 手机舞台限制，导致 `WL-ENG01` 工作台、`WL-ENG03` 表单和 `WL-ENG12` 列表压缩，且错误出现移动底栏。
   - 修复：移除桌面端 `.app-shell--mobile-role` 的手机舞台宽度、边框与底栏，仅在 760px 以下启用移动布局。
   - 复核：`qa/annotation-eng01-after.png`、`qa/annotation-eng03-after.png`、`qa/annotation-eng12-after.png`；1161px 下内容区 966px，底栏隐藏，无横向溢出。

9. [P2] 事实链下沿和历史访问上沿缺少分组间距。
   - 修复：通用详情事实链与资料区之间增加 18px；工程师证据链与历史访问之间增加 18px。
   - 复核：`qa/annotation-sal06-after.png`、`qa/annotation-sup08-after.png`、`qa/annotation-eng07-after-full.png`。

10. [P2] 工程师列表表头在窄桌面中换成竖排；客户时间与时间轴之间仅 6px。
   - 修复：列表表头禁止拆字换行；客户时间列调整为 62px、列间距 18px，时间文字到轴线保留 10px。
   - 复核：`qa/annotation-eng12-after.png`、`qa/annotation-cus05-timeline-after-v2.png`。

11. [P3] 桌面侧栏品牌标识继承基线对齐并靠左，未在顶栏区域内居中。
   - 修复：品牌按钮在 74px 顶栏内使用水平、垂直双向居中及居中文本对齐。
   - 复核：1194 × 866 下左右中心偏差为 0；`qa/annotation-wordmark-centered.png`。

## 交互与技术回归

- 公开入口 → 快速售后 → 沙箱初始化 → `WL-CUS04` 成功。
- 客户报修命令确认 → `WL-CUS05` 成功；角色切换、缓存提示与调度页导航成功。
- 工程师第 4 项取消后主行动禁用，再次完成后恢复可用；提交命令面板成功打开，并已验证到 `WL-ENG09` 的后续流程。
- 全局搜索、通知中心、主演示清单、证据查看、命令确认、Toast 与重置入口均可操作。
- 10 条浏览器批注已逐项复核；相同根因的页面使用共享样式修复。
- 360 × 800、390 × 844、938 × 866、962 × 582、1161 × 866、1194 × 834、1280 与 1440 桌面断点均检查；无横向溢出。
- 控制台 error 0、warning 0；仅有 Vite 开发连接与 React DevTools 信息日志。
- `npm run build`：通过。
- `npm run test:sites`：4/4 通过。

## Implementation Checklist

- [x] 方案 1 视觉令牌、字体、边框、图标与光栅资产落地。
- [x] 85 个页面/容器覆盖，全部 P0/P1 页面可从设计目录进入。
- [x] 核心跨角色流程、命令后果与关键异常状态可操作。
- [x] 桌面、横向平板、移动端响应式与触控目标通过。
- [x] 源设计与浏览器实现完成同状态并排比较。

## Follow-up Polish

- [P3] 若进入生产工程阶段，可将图表与设计目录按路由动态加载，降低当前单包体积；这不影响本次原型的设计质量或交互验收。

final result: passed

---

## Ticket 20 · 第一次访问完成物理隔离

- QA 日期：2026-08-12
- 视觉方向：方案 1「现场账本」
- source visual truth：`../visual-targets/option-1-field-ledger.png`
- 原型：`http://127.0.0.1:4174/#/app/WL-ENG08?role=engineer`
- 真实实现：`http://127.0.0.1:3120/sandbox/{sandboxId}?screen=WL-ENG08`
- 核验环境：Codex Desktop 内置浏览器 + 本地 PostgreSQL；截图不含浏览器外框。

### 并排与视口证据

| 状态 | CSS 视口 | 实现原始像素 | 最终证据 |
| --- | ---: | ---: | --- |
| 原型 `WL-ENG08` 未完成；仅第一项可点，正式动作禁用 | 390 × 844 | 375 × 812 | `qa/ticket20-prototype-physical-isolation-incomplete-390x844.png` |
| 原型 `WL-ENG08` 完成；4 项完成、两份合成证据已选、正式动作可用 | 390 × 844 | 375 × 812 | `qa/ticket20-comparison-field-ledger-left-prototype-complete-right-390x844.png` |
| 真实 `WL-ENG08` 未完成；陈川已到场、清单 0 / 4、正式动作禁用 | 390 × 844 | 375 × 812 | `qa/ticket20-actual-physical-isolation-incomplete-390x844.png` |
| 真实 `WL-ENG08` 已提交；不可变的隔离人、时间、方式与两份锁定附件 | 390 × 844 | 375 × 812 | `qa/ticket20-comparison-field-ledger-left-actual-complete-right-390x844.png` |
| 原型未完成与完成；固定操作区从禁用切换为可提交 | 360 × 800 | 345 × 767 | `qa/ticket20-prototype-physical-isolation-incomplete-360x800.png`、`qa/ticket20-prototype-physical-isolation-complete-360x800.png` |
| 真实 `WL-ENG08` 未完成；陈川已到场、清单 0 / 4、证据 0 / 2 且证据按钮和正式动作禁用 | 360 × 800 | 345 × 767 | `qa/ticket20-comparison-field-ledger-left-actual-incomplete-right-360x800.png`、`qa/ticket20-actual-physical-isolation-incomplete-360x800.png` |
| 真实 `WL-ENG08` 已提交；不可变事实首屏与返回当前访问动作 | 360 × 800 | 345 × 767 | `qa/ticket20-actual-physical-isolation-complete-360x800.png` |

已把批准设计板的移动工程师区域与原型完成态、真实完成态以及真实 360px 未完成态分别放入同一张并排图复核。暖白画布、矿物灰正文、陶土色主动作、安全红边界、细线账本分组、固定行动层与现场证据密度均延续「现场账本」；来源设计板是三联业务画布，而真实 `WL-ENG08` 保留完整的安全事实，因此信息内容不同并不构成视觉偏差。

### 交互、边界与响应式

- 真实浏览器已走通：周岚提交安全报修 → 罗宁首次响应与现场履约 → 只邀请陈川 → 陈川明确接受 → 罗宁安排第一次服务访问 → 陈川记录到场 → `WL-ENG08`。正式提交后显示不可变的隔离人、确认时间、方式、附件数量和重新编码/移除元数据说明。
- 未完成状态严格按顺序解锁：起始为清单 `0 / 4`、证据 `0 / 2`，后续三项均先显示“请先完成上一步”；第 5 步的两份合成证据在验证隔离前不可点，验证后仍须由工程师明确选择，正式动作才可用。确认面板再次复述对象、预期版本、证据与“仍停用待检、不代表远程断电或永久恢复”的业务后果。
- 断开、LOTO 和验证均使用真实合成光栅证据，不以 CSS 图形或占位符替代；提交成功后证据成为锁定附件。离线时页面只保留会话草稿，正式动作不可用且不会把草稿表述为已完成。
- 390 × 844 下原型与真实实现均为 375 × 812 的内置浏览器内容区；360 × 800 下为 345 × 767。360px 回归的 `scrollWidth/clientWidth` 为 `345/345`，没有页面级横向溢出；固定动作条不覆盖底部导航。真实移动操作按钮实测 46px，高于 44px 目标；隔离方式选择器由 `min-height: 44px` 约束。键盘焦点使用现有全局 `:focus-visible` 轮廓，不因暖白表面或禁用态消失；两张证据使用 `object-fit: cover`，在 360px 图中仍完整裁切、不拉伸。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 内置浏览器会裁去约 15px 右侧内容边界，因此以 CSS 视口与实际光栅尺寸共同记录，并在并排图中按等比关系判断。

### 跨角色受控资格交接 · `WL-SUP06` / `WL-DSP09`

资格到期交接是 Ticket 20 首次隔离边界的唯一受控转派例外，因此同步核验了主管和调度可达的移动页面；它不把交接显示为隔离或远程断电。

| 状态 | CSS 视口 | 实现原始像素 | 证据 |
| --- | ---: | ---: | --- |
| `WL-SUP06`；当前工程师到场后资格到期，主管可填写原因并进入确认面板 | 390 × 844 | 375 × 812 | `qa/ticket20-prototype-qualification-handoff-available-390x844.png` |
| `WL-SUP06`；一次不可变交接事实已记录，继任者仍须在新访问完成 V1 | 390 × 844 | 375 × 812 | `qa/ticket20-prototype-qualification-handoff-recorded-390x844.png` |
| `WL-SUP06`；可记录交接 | 360 × 800 | 345 × 767 | `qa/ticket20-prototype-qualification-handoff-available-360x800.png` |
| `WL-SUP06`；不可变交接已记录 | 360 × 800 | 345 × 767 | `qa/ticket20-prototype-qualification-handoff-recorded-360x800.png` |
| `WL-DSP09`；同一资格到期现场，调度可见交接边界但“仅主管可交接”固定禁用 | 390 × 844 | 375 × 812 | `qa/ticket20-prototype-qualification-handoff-dispatch-blocked-390x844.png` |
| `WL-DSP09`；同一资格到期现场，调度不可越过主管授权进入确认 | 360 × 800 | 345 × 767 | `qa/ticket20-prototype-qualification-handoff-dispatch-blocked-360x800.png` |

- 已实际操作：主管打开“确认交接转派”→确认面板复述对象、不可变事实、继任新访问 V1 与不可链式交接后→“确认交接并重新派工”→进入已记录状态。`WL-DSP09?role=dispatch` 在两个移动视口均显示“仅主管可交接”且按钮禁用。
- 在 360 × 800 下主管可交接、已记录和调度禁用三种状态均为 `scrollWidth/clientWidth = 345/345`；390 × 844 下均为 `375/375`。固定动作的两个按钮均为 46px，不会换行、遮挡底部导航或压住主输入。可聚焦动作沿用全局 `:focus-visible` 轮廓；警示、不可变锁定事实、一次性边界和 V1 后果按危险→事实→下一步的阅读顺序呈现。

final result: passed

---

## Ticket 21 · 客户接受或拒绝安全临时方案

- QA 日期：2026-08-12
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4174/#/app/WL-CUS07?role=customerAdmin`
- 核验环境：Playwright Chromium；原型状态使用确定性合成数据，截图不含浏览器外框。

### 状态、视口与证据

| 状态 | CSS 视口 | 证据 |
| --- | ---: | --- |
| WL-CUS07 待决定；安全危险、三台可继续服务设备、第 3 台停用待检与五段确认顺序 | 390 × 844 | `qa/ticket21-prototype-pending-390x844.png` |
| WL-CUS07 接受后；恢复 SLA 停止、工单保持开放、临时履约非最终 | 390 × 844 | `qa/ticket21-prototype-accepted-390x844.png` |
| WL-CUS07 拒绝原因表单；客户操作员同样可决定 | 360 × 800 | `qa/ticket21-prototype-reject-form-360x800.png` |
| WL-CUS07 拒绝后；原因保留、恢复 SLA 继续计时、等待新版本 | 360 × 800 | `qa/ticket21-prototype-rejected-360x800.png` |

### 交互与响应式结果

- 已实际操作接受和拒绝两条路径；接受前必须勾选后果确认，拒绝必须填写原因，二次命令面板显示对象、版本、后果和原因入口。
- 390 × 844、360 × 800 下 `scrollWidth/clientWidth` 分别为 `390/390`、`360/360`；没有页面级横向溢出，动作按钮和底部导航不互相遮挡，受影响可见按钮均不低于 44px。
- 五段内容顺序固定为确认对象、当前事实、业务后果、不可替代事项和决定；状态同时使用文案、图标、边框与颜色表达。安全红只用于第 3 台设备边界和危险提示。
- 接受态明确“恢复 SLA 已停止、工单保持开放、第 3 台设备仍停用待检”；拒绝态明确“拒绝原因已记录、恢复 SLA 继续计时、旧决定不可改写”。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异；状态、触控目标、焦点顺序和非颜色语义均通过。

## Ticket 18 · 工程师候选、邀请与明确接受

- QA 日期：2026-08-12
- 视觉方向：方案 1「现场账本」
- source visual truth：`../visual-targets/option-1-field-ledger.png`
- 真实实现：`http://localhost:3018/sandbox/{sandboxId}?screen=WL-DSP07&request={requestId}`
- 核验环境：Codex Desktop 内置浏览器 + 本地 PostgreSQL；截图不含浏览器外框。

### 并排与视口证据

| 状态 | CSS 视口 | 实现原始像素 | 最终证据 |
| --- | ---: | ---: | --- |
| `WL-DSP07` 安全现场工单；陈川可邀、其余候选显示资格过期、不可用例外、技能/访问冲突 | 1440 × 1024 | 1425 × 1013 | `qa/ticket18-comparison-field-ledger-left-actual-dispatch-right-1440x1024.png` |
| `WL-DSP07` 已邀请陈川；真实倒计时、撤回与候选禁用解释 | 1194 × 834 | 1179 × 824 | `qa/ticket18-actual-dispatch-active-1194x834.png` |
| `WL-ENG01` 本人唯一待决定邀请，以及 `WL-ENG02` 风险、站点、设备、访问意图、匹配依据、接受/拒绝 | 390 × 844 | 375 × 812 | `qa/ticket18-comparison-field-ledger-left-actual-engineer-right-390x844.png` |
| `WL-ENG02` 窄屏拒绝原因表单与自动焦点 | 360 × 800 | 345 × 767 | `qa/ticket18-actual-engineer-rejection-360x800-viewport.png` |
| `WL-DSP07` 发出邀请确认；对象、V1、硬约束证据、后果和禁用确认 | 1440 × 1024 | 1440 × 1024 | `qa/ticket18-comparison-field-ledger-left-confirm-invite-right-1440x1024.png` |
| `WL-DSP07` 撤回确认；保留尝试、版本与撤回历史的后果 | 1194 × 834 | 1194 × 834 | `qa/ticket18-confirm-withdraw-1194x834.png` |
| `WL-ENG02` 带原因拒绝确认；原因为不可静默改写的证据 | 390 × 844 | 390 × 844 | `qa/ticket18-confirm-reject-390x844.png` |
| `WL-ENG02` 接受确认；唯一当前责任与安全隔离后果 | 360 × 800 | 360 × 800 | `qa/ticket18-comparison-field-ledger-left-confirm-accept-right-360x800.png` |

已在同一比较输入中复核批准设计板与真实 `WL-DSP07`、`WL-ENG02` 截图：暖白画布、矿物灰文字、陶土橙主动作、危险红边界、细线台账分组和移动工程师动作层级一致。源设计板是跨端三联画布，实际页面按各自职责保留完整信息密度；这是页面范围差异，不是视觉缺失。

确认面板也在同一图片输入中与批准设计板比对：桌面邀请见 `qa/ticket18-comparison-field-ledger-left-confirm-invite-right-1440x1024.png`，移动接受见 `qa/ticket18-comparison-field-ledger-left-confirm-accept-right-360x800.png`。面板复用现场账本文字层级、暖白面、陶土色确认动作和危险语义边界；确认前禁用主动作，未出现遮挡或横向溢出。

### 交互、倒计时与可达性

- 真实流程已走通：周岚提交安全报修 → 罗宁记录首次响应并确认现场履约 → `WL-DSP07` 只允许邀请陈川 → 陈川在 `WL-ENG02` 明确接受 → `WL-ENG02` 清空待决定并显示唯一当前现场责任。
- 候选列表先显示硬约束结果，再显示明确标注的演示距离排序；页面没有坐标、路线、里程承诺或 ETA。安全资格过期、不可用例外、产品技能缺失和访问冲突均有可读禁用原因，主管没有资格豁免入口。
- 倒计时使用服务端 `asOf` 校正本地时钟并每秒更新；回归实测 `05:13 → 05:12`，先前完整流程也持续递减。到零后页面触发重新读取，由后台/服务端事实决定过期，而非由页面自行改写状态。
- 390 × 844 与 360 × 800 保持单列可读；360px 下 `scrollWidth` 345 小于 `innerWidth` 360，无页面级横向溢出。主操作沿用 44px 最小触控高度，移动底部导航不遮挡接受页动作。
- 点击“带原因拒绝”后，焦点落在 `#engineer-dispatch-rejection-reason` textarea；360px 下自动滚至该字段，保留可读说明、校验和取消回退。控制台 error / warning 为 0。
- 邀请、撤回、接受和拒绝四种写命令均先进入确认面板，复述当前对象、预期版本、硬约束或拒绝原因和业务后果；确认复选框获得初始焦点，未勾选时主操作禁用，关闭后焦点回到原动作。
- 本次真实本地 PostgreSQL 回归已走通：周岚报修 → 罗宁首次响应与现场履约 → 邀请陈川 → 复核撤回（不提交）→ 陈川复核拒绝（不提交）→ 明确接受 → 唯一当前责任。1440 × 1024、1194 × 834、390 × 844、360 × 800 的文档 `scrollWidth` 均不超过 `innerWidth`。
- 目标集成/单元测试 12/12、全量 Vitest 30 个文件 263/263、TypeScript、ESLint、Prettier 和 Next.js 生产构建均通过。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 内置浏览器会裁去 15px 右侧内容边界，因此记录 CSS 视口和实际光栅尺寸；以等比并排图判断排版、颜色、边框、控件状态与层级。

final result: passed

---

## Ticket 19 · 服务访问排期、转派与多次访问

- QA 日期：2026-08-12
- 视觉方向：方案 1「现场账本」
- 真实实现：`http://127.0.0.1:3119/sandbox/{sandboxId}?screen=WL-DSP05`
- 核验环境：Codex Desktop Chrome + 本地 PostgreSQL；截图不含浏览器外框。

### 视口与最终证据

| 状态 | CSS 视口 | 实现原始像素 | 最终证据 |
| --- | ---: | ---: | --- |
| `WL-DSP05`：工单状态、当前责任、下次访问、履约结果与客户确认分列 | 1440 × 1024 | 1440 × 1024 | `qa/ticket19-dsp05-1440x1024.png` |
| `WL-DSP06`：工单事实、双 SLA、访问/派工历史与独立时间线 | 1440 × 1024 | 1425 × 1013 | `qa/ticket19-dsp06-1440x1024.png` |
| `WL-DSP08`：客户窗口、预约到离场、访问目的和提交前硬约束复核 | 1194 × 834 | 1179 × 824 | `qa/ticket19-dsp08-1194x834-form.png` |
| `WL-DSP09`：安全场景的调度阻断、主管交接与保留历史 | 1194 × 834 | 1179 × 824 | `qa/ticket19-dsp09-1194x834-form.png` |
| `WL-ENG07`：本人当前访问、症状、安全边界与固定动作 | 390 × 844 | 375 × 812 | `qa/ticket19-eng07-390x844.png` |
| `WL-ENG07`：窄屏固定动作与键盘顺序 | 360 × 800 | 345 × 767 | `qa/ticket19-eng07-360x800-keyboard.png` |

### 交互、边界与响应式

- 真实浏览器走通：安全报修 → 首次响应 → 现场分诊 → 邀请陈川 → 明确接受 → 在客户窗口内安排服务访问 → `WL-ENG07` 本人当前访问。服务访问、派工/转派历史与请求时间线保持独立分组；履约结果与客户确认不与工单状态混写。
- `WL-DSP08` 明确列出客户窗口、预约到离场和访问目的，提交前的确认面板复述对象、预期版本、证据与业务后果。服务端再次检查工作时段、不可用例外、访问冲突、客户窗口和同一上海自然日。
- `WL-DSP09` 在安全边界下将调度主操作禁用，并给出“切换主管身份处理”；界面说明转派结束旧责任、重新邀请合格工程师，不新建工单/服务请求且不暂停 SLA。工程师页只提供不指定继任者的“申请转派”。
- 390 × 844 的文档 `scrollWidth/clientWidth = 375/375`；360 × 800 为 `345/345`。两种移动视口中，固定操作条底边均恰好位于 66px 底部导航上沿，无重叠；360px 下从“记录到场”按 `Tab` 后焦点顺序到达“申请转派”。
- 已对照现场账本的暖白画布、矿物灰文字、陶土橙主动作、安全红边界与细线台账分组；桌面事实密度和移动单列操作层级一致。无剩余可执行的 P0、P1 或 P2 差异。
- 目标集成测试 10/10、TypeScript、ESLint、Prettier、全量 Vitest、Next.js 生产构建、原型 `npm run build` 及 `npm run test:sites` 均通过。

final result: passed

---

## Ticket 09 · 安装项目、设备登记与测试版本

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-DSP02?role=dispatch`
- 真实实现：`http://127.0.0.1:3000/sandbox/84f853a6-ba6b-5a2e-ad8b-6524b9825052?screen=WL-DSP02`

### 覆盖状态

- WL-DSP02：技能、资格、站点时段、任务冲突、合格候选和排期锁定完整。
- WL-ENG05：已确认合同范围、四个计划设备槽位、项目级检查和固定主动作完整。
- WL-ENG06：现场序列号登记、位置/铭牌、九项测试、会话草稿、提交锁定和更正版本完整。
- 唯一序列号、合同数量/型号、非当前工程师、技术完成门禁和取消后处置均连接真实 PostgreSQL 命令。

### 并排对照

| 状态 | CSS 视口 | 最终证据 |
| --- | ---: | --- |
| 安装排期 | 1194 × 834 | `qa/ticket09-comparison-prototype-left-actual-right-1194x834.png` |
| 移动排期 | 390 × 844 | `qa/ticket09-comparison-prototype-left-actual-right-390x844.png` |
| 工程师任务 | 390 × 844 | `qa/ticket09-comparison-engineer-prototype-left-actual-right-390x844.png` |
| 设备登记 | 360 × 800 | `qa/ticket09-comparison-device-prototype-left-actual-right-360x800.png` |
| 测试空态 | 360 × 800 | `qa/ticket09-comparison-device-safe-empty-prototype-left-actual-right-360x800.png` |

### 交互与响应式

- 草稿保存后刷新恢复；重复序列号告警获得焦点并保留输入；设备登记后出现九项默认未确认的测试，逐项显式选择后才能提交，V1 锁定并通过 V2 更正延续事实链。
- 草稿按设备和测试模式隔离；相同失败请求复用幂等键安全重试，编辑载荷后才生成新键。
- 桌面双栏与移动自然文档流无页面级横向溢出；固定动作不覆盖底部导航，深色边界卡标题、图标和细线分隔均清晰可读。
- 原型生产构建、正式实现构建、118 项全量测试和 Sites 7/7 测试通过。
- 首轮修复移动调度信息顺序、深色卡文字令牌、最新测试版本选择与错误焦点；没有剩余可执行的 P0、P1 或 P2 差异。

final result: passed

---

## Ticket 10 · 安装整体验收、整改与质保起算

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 真实实现：`http://127.0.0.1:3010/sandbox/{sandboxId}?screen=WL-CUS12`
- 打印视图：`http://127.0.0.1:3010/sandbox/{sandboxId}?screen=WL-G11`

### 覆盖状态

- WL-CUS12：真实查询展示冻结合同 V3、¥32,800、4 / 4 台设备、逐设备安装测试 V1、项目级检查 V1/V2 与整体验收后果。
- 技术门禁：强制测试未全部通过时不提供接受或驳回入口；接受与驳回都不能绕过技术交付。
- 角色门禁：客户操作员只能核对，两个决定按钮禁用并提供可达的周岚切换入口；客户管理员可作出整个项目的单一决定。
- 整改：合法驳回原因、具体说明、决定时间与下一责任在原项目呈现；设备保持待验收，所有权与两类质保均未起算。工程师提交新的项目级检查 V2 后才能重新进入客户验收。
- 完成：接受后四台设备同时转为客户与站点所有的在用设备；设备质保至 2030-08-10，安装质保至 2028-08-10，起点与验收决定时间完全一致。
- WL-G11：打印材料包含合同条目、金额、站点、四台序列号、确切测试版本、所有权与质保后果，并明确合成数据、演示业务确认、非电子签名和不生成服务端 PDF。

### 并排对照

| 状态 | CSS 视口 | 最终证据 |
| --- | ---: | --- |
| 待客户整体验收 | 390 × 844 | `qa/ticket10-comparison-source-left-pending-right-390x844.jpg` |
| 原项目整改 | 360 × 800 | `qa/ticket10-comparison-source-left-remediation-right-360x800.jpg` |
| WL-G11 桌面打印材料 | 1440 × 1024 | `qa/ticket10-comparison-source-left-print-right-1440x1024.jpg` |
| 浏览器 print media | 1440 × 1024 | `qa/ticket10-actual-print-media-1440x1024.png` |

### 交互、响应式与打印

- 390 × 844 和 360 × 800 均无横向溢出、重复 ID 或小于 44 px 的可见按钮；移动固定主动作位于底部导航上方。
- 确认对话框初始焦点、业务后果确认、禁用主动作、Escape 关闭和焦点返回均通过；驳回必须选择四类允许原因之一并填写具体说明。
- 操作员只读复核中发现固定禁用操作条会遮挡角色恢复入口；已将只读操作条改为自然文档流并复核角色切换面板可达。
- print media 下侧栏、顶栏、移动导航和打印工具栏全部隐藏；打印文档占满页面，无横向溢出。屏幕态保留返回与浏览器打印按钮。
- 控制台 error 0、warning 0；正式实现 `npm run check` 通过（19 个测试文件、125 个测试），生产构建通过。
- 源设计板和真实截图已在同一比较输入中复核：暖白画布、陶土橙主动作、矿物灰文字、细线账本结构、圆角密度、移动顶栏与固定行动层级一致；无剩余可执行 P0、P1 或 P2 差异。

final result: passed

---

## Ticket 08 · 版本化安装合同

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-SAL07?role=sales`
- 真实实现：`http://127.0.0.1:3000/sandbox/{sandboxId}?screen=WL-SAL07`

### 覆盖状态

- WL-SAL07：合同责任列表、当前版本、人民币金额、截止和客户决定可扫描、可打开。
- WL-SAL08：确切可安装勘察引用、设备/安装/额外施工条目、草稿总额、保存与冻结后果可操作。
- WL-SAL09：当前冻结内容、七日截止、客户决定、勘察依据和 V1–V3 历史保持同一事实链。
- WL-CUS11：390/360 移动确认页明确非电子签名边界、金额、期限、历史和确认/拒绝后果；客户操作员保持只读。

### 并排对照

| 状态 | CSS 视口 | 最终证据 |
| --- | ---: | --- |
| 批准方向 ↔ 真实列表 | 1440 × 1024 | `qa/ticket08-comparison-source-left-actual-list-right.jpg` |
| 真实详情 ↔ 原型详情 | 1440 × 1024 | `qa/ticket08-comparison-detail-actual-left-prototype-right-1440x1024.jpg` |
| 真实确认 ↔ 原型确认 | 390 × 844 | `qa/ticket08-comparison-customer-actual-left-prototype-right-390x844.jpg` |
| 真实确认 ↔ 原型确认 | 360 × 800 | `qa/ticket08-comparison-customer-actual-left-prototype-right-360x800.jpg` |

### 交互与响应式

- 原型和实现均无页面级横向溢出；移动端操作目标至少 44 px，金额和决定动作在自然文档流后保持可达。
- 确认面板初始焦点、业务后果确认、禁用主动作、焦点循环、Escape 关闭和焦点返回均通过；控制台 error 0、warning 0。
- 原型生产构建与 Sites 7/7 测试通过；没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 原型保留固定演示截止与引用，真实界面使用沙箱可控时钟和数据库生成引用。

final result: passed

## Ticket 03 · 确定性沙箱生命周期

- QA 日期：2026-08-10
- 共同步骤源：`../demo-journeys.json`
- 原型：`http://127.0.0.1:4174/`
- 真实实现：`http://127.0.0.1:3010/demo`

### 覆盖状态

- WL-G01 / WL-G02：完整与快速入口使用同一确定性合成数据说明，分别进入 15 步 `WL-SAL03` 与 14 步 `WL-CUS04`；初始化包含 processing、ready、failure 和安全重试。
- WL-G04：导览抽屉呈现人物、角色、动作、对象、证据、受阻恢复和完成；关闭后导航与业务操作不变。
- WL-G08：原型状态面板可显式切换常规、60 分钟和 10 分钟提醒；重置覆盖影响说明、二次确认、processing、failure、原代次保留和 success；失效页统一表达到期与旧代次。
- 原型中的状态切换器仅用于设计验收。真实实现的时间、代次、失败和清理状态全部来自 PostgreSQL 与同源 API。

### 并排对照

| 状态 | CSS 视口 | 最终证据 |
| --- | ---: | --- |
| 完整 15 步导览 | 1440 × 1024 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-full-journey-2496x888.jpg` |
| 60 分钟提醒 | 390 × 844 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-hour-warning-750x812.jpg` |
| 重置失败与重试 | 390 × 844 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-reset-failure-780x844.jpg` |
| 到期 / 旧代次 | 360 × 800 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-03/comparison-old-link-720x800.jpg` |

### 交互与响应式

- 桌面和移动端都有持续可达的导览与沙箱状态入口；390 × 844、360 × 800 无横向溢出。
- 抽屉和重置弹窗进入时获得焦点，`Tab` / `Shift+Tab` 双向循环，`Escape` 关闭并返回触发按钮；可见交互目标至少 44 px。
- 重置关键字完整输入前主行动禁用；失败状态使用告警语义并保留原代次和重试路径。
- `npm run test:sites`：7/7 通过；`npm run build`：通过。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 原型为让评审直接进入稀有状态而保留状态切换器；生产界面不暴露这些控制。
- [P3] 生产导览使用更窄的高密度状态标记，原型保留角色头像；关键信息层级、动作顺序和完成语义一致。

final result: passed

---

## Ticket 07 · 勘察排期、不可变版本与私有证据

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-DSP02?role=dispatch`
- 真实实现：`http://127.0.0.1:3011/sandbox/{sandboxId}?screen=WL-DSP02`

### 覆盖状态

- WL-DSP02：合格候选、技能/安全资格/工作时段/冲突阻断和排期主动作均可操作。
- WL-ENG03：九项现场检查、会话草稿恢复、结果选择、正式提交与能力边界完整。
- WL-ENG04：V1/V2 不可变历史、复勘或更正原因、已锁定状态完整。
- WL-G10：上传进度、重试、草稿移除、可见范围与提交后锁定完整。

### 并排对照

| 状态 | CSS 视口 | 原型证据 | 实现证据 |
| --- | ---: | --- | --- |
| 调度候选 | 1194 × 834 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-dispatch-desktop-1194x834.png` | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-dispatch-desktop-1194x834.png` |
| 九项检查 | 390 × 844 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-engineer-mobile-390x844.png` | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-engineer-mobile-390x844.png` |
| 私有证据 | 360 × 800 | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-attachments-mobile-360x800.png` | `../../.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-attachments-mobile-360x800.png` |

### 交互与响应式

- 原型和实现均在 1194 × 834、390 × 844、360 × 800 无页面级横向溢出。
- 正式实现以真实 HTTP 和 PostgreSQL 走通 V1 整改后复勘 → 调度复勘 → JPEG 上传 → V2 可安装；原件与版本保持锁定。
- 长表单在移动端保持自然文档流和持续可见的主动作；候选、检查、附件和版本状态不依赖悬停。
- 控制台 error 0、warning 0。
- V1 提交后原型立即锁定清单、附件、更正与再次提交，并明确等待调度安排复勘；`npm run build` 与 `npm run test:sites` 7/7 通过。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 原型用模拟进度和本地会话数据演示上传；正式实现使用内容签名、私有数据库存储、对象授权与真实进度事件。

final result: passed

---

## Ticket 22 · WL-ENG09 / WL-SUP04

- 视觉真源：`../visual-targets/option-1-field-ledger.png`（1448 × 1086 px）
- 原型：`http://127.0.0.1:5173/#/app/WL-ENG09?role=engineer`、`http://127.0.0.1:5173/#/app/WL-SUP04?role=supervisor`
- 浏览器：Codex Desktop 内置浏览器，DPR 1；截图不含浏览器外框。

| 状态 | CSS 视口 | 实现光栅 | 证据 |
| --- | ---: | ---: | --- |
| `WL-ENG09` 待提交诊断 | 1440 × 1024 | 1425 × 1013 | `qa/ticket-22-diagnosis-1440x1024.png` |
| `WL-SUP04` 待判定 | 1440 × 1024 | 1440 × 1024 | `qa/ticket-22-warranty-1440x1024.png` |
| `WL-SUP04` 平板 | 1024 × 768 | 1009 × 757 | `qa/ticket-22-warranty-1024x768.png` |
| `WL-ENG09` 移动诊断 | 390 × 844 | 375 × 812 | `qa/ticket-22-diagnosis-390x844.png` |
| `WL-SUP04` 移动审批 / 焦点 | 360 × 800 | 345 × 767 | `qa/ticket-22-warranty-360x800.png`、`qa/ticket-22-warranty-decision-360x800.png` |

来源设计中心裁切为 1440 × 1024，与诊断截图按近似等比归一化、与质保截图按同像素尺寸并排，证据为：`qa/ticket-22-comparison-field-ledger-left-diagnosis-right-1440x1024.jpg`、`qa/ticket-22-comparison-field-ledger-left-warranty-right-1440x1024.jpg`。两张比较图已作为同一输入检查，不以分开的截图代替对比。

### Findings 与迭代

1. [P1] 初版 `WL-ENG09` 标题和主按钮仍包含“恢复”，会把不可变诊断与永久恢复混作一个状态。
   - 修复：改为“故障诊断记录 / 提交不可变诊断”，副标题仅列出原始症状、结论、原因、检查、证据与客户可见性。
   - 复核：重新加载并捕获四个目标尺寸；诊断确认面板明确“不永久恢复设备、关闭工单或改变 SLA”。
2. 没有剩余可执行的 P0、P1 或 P2 差异。

### 保真、行为与无障碍

- 字体、间距、颜色和表面：暖白账本、细边框、低圆角、陶土主操作、危险红和浅绿检查账本与来源的字段台账方向一致。
- 内容：左侧客户原始症状只读；`未复现` 会撤去原因选择但要求四项检查；主管页把 4 年设备质保、2 年安装质保和“服务等级仅影响 SLA”分开呈现。
- 行为：工程师与主管动作都先打开命令确认层；确认后出现不可变记录 / 主管决定，且文字明确不改变设备状态、SLA 或永久恢复。
- 响应式：390 与 360 的 `scrollWidth` 分别为 375 与 345，不超过 CSS 宽度；理由长文正常换行，固定动作和移动导航不遮挡可点击入口。
- 可达性：使用原生 radio、checkbox、textarea 与可见标签；360 px 理由 textarea 已实测获得焦点环。控制台 error 0、warning 0。

final result: passed
