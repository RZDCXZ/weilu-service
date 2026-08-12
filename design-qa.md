# Ticket 17 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 生产实现：`http://127.0.0.1:3217/` 的真实沙箱 WL-SUP02 / WL-CUS05 / WL-DSP04
- 浏览器：Codex Desktop 内置浏览器，生产构建，本地 PostgreSQL，DPR 1
- 数据与状态：周岚提交安全服务请求，罗宁以“客户无法进入现场”的客户书面证据申请暂停，许峥在 WL-SUP02 读取同一事实并完成审批

## 对照目标与证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`
- 桌面：`.scratch/ticket17-qa/supervisor-1440x1024.png`
- 紧凑桌面：`.scratch/ticket17-qa/supervisor-1194x834.png`
- 移动：`.scratch/ticket17-qa/supervisor-390x844.png`、`.scratch/ticket17-qa/supervisor-360x800.png`
- 同屏对比：`.scratch/ticket17-qa/compare-desktop.png`、`.scratch/ticket17-qa/compare-mobile.png`

参考图与实现截图在同一比较画布中检查。实现沿用参考的暖白画布、墨色大标题、陶土责任色、细线台账、低圆角、固定角色导航与移动底部导航；业务对象不同，因此按版式、层级、数字节奏、状态边界和响应式行为判断，不声称逐像素内容一致。

| 状态                    |    CSS 视口 | 核验结果                                                                                             |
| ----------------------- | ----------: | ---------------------------------------------------------------------------------------------------- |
| WL-SUP02 待审批         | 1440 × 1024 | 风险摘要、请求队列、双 SLA、暂停证据与审批动作同屏；响应/恢复并列且所有数字使用 tabular-nums         |
| WL-SUP02 待审批紧凑桌面 |  1194 × 834 | 风险队列与详情保持双栏，双 SLA 在详情内改为上下账本，分钟与小时不再逐字换行                          |
| WL-SUP02 待审批移动     |   390 × 844 | 标题、四项摘要、请求行和详情起点按责任顺序单列，无横向溢出；服务监督在固定底部导航中同时有图标和文字 |
| WL-SUP02 待审批窄屏     |   360 × 800 | 长标题与口径辅助文本完整换行，请求引用、客户、站点、当前责任和待审批状态仍可读                       |

## Findings 与修复迭代

1. [P2] 首轮 1194 × 834 中，详情仍把两个 SLA 账本横向并列，四列指标把“分钟/小时”拆成逐字换行。
   - 修复：在 1320 px 以下仅对主管详情将双 SLA 改为上下排列；1194 复截图中目标、已计、剩余、已暂停均完整显示。
2. 没有剩余可执行的 P0、P1 或 P2 视觉差异。
3. 危险红只用于真实超时/危险边界；待审批与暂停使用陶土提示，正常计时使用绿色，同时每种状态都有文字，不依赖颜色传达。
4. 所有可见图标来自 Phosphor；没有新增手写 SVG、CSS 图、字符图标、占位资产、渐变或装饰性卡片墙。

## 交互、响应式与无障碍

- 浏览器真实完成客户报修 → 调度暂停申请 → 主管读取待审批队列 → 批准暂停；批准后摘要切换为“暂停中”，恢复时钟显示暂停，辅助文案明确“响应时钟始终继续”。
- 调度原因下拉只包含客户无法进入、客户主动改期、等待付费维修决定、外部供电故障；服务商忙碌、调度遗漏、审批、缺件和采购等待均未出现。
- WL-CUS05、WL-DSP04 和 WL-SUP02 使用同一 `SlaClockPair`，均展示目标、统一起算、日历版本、已计/剩余、已暂停、动态截止、75% 预警、100% 不可撤销超时与结果；口径入口为原生 `details/summary`。
- 1440、1194、390、360 四个视口的 `scrollWidth` 均等于 `clientWidth`（分别为 1425、1179、375、345），无页面级横向溢出。
- 页面使用 `region`、标题、原生 `dl`、有标签的 `select/textarea`、`role=status/alert` 与全局 3 px 焦点环；批准/拒绝/结束暂停均为显式按钮。
- 四视口与审批交互的浏览器 console error 0、warning 0；参考和实现的桌面/移动同屏比较已在修复后复核。

final result: passed

---

# Ticket 16 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 批准原型：`http://127.0.0.1:4174/` 的 WL-ENG13 / WL-CUS08
- 生产实现：`http://127.0.0.1:3200/` 的真实沙箱 WL-ENG13 / WL-CUS08
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端身份与技能匹配、数据库不可变版本/幂等/事务约束；客户、设备和服务内容均为沙箱合成资料

## 对照目标与证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png` 与批准原型 WL-ENG13/WL-CUS08
- 工程师参考：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/ref-WL-ENG13-1440x900.jpg`
- 工程师提交表单：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/impl-WL-ENG13-form-1440x900.jpg`
- 工程师确认后锁定状态：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/impl-WL-ENG13-confirmed-1440x900.jpg`
- 客户移动参考：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/ref-WL-CUS08-360x800.jpg`
- 客户待确认：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/impl-WL-CUS08-pending-390x844.jpg`、`.scratch/weilu-service-portfolio-rc/qa/ticket-16/impl-WL-CUS08-pending-360x800.jpg`
- 客户确认后：`.scratch/weilu-service-portfolio-rc/qa/ticket-16/impl-WL-CUS08-confirmed-360x800.jpg`

批准原型提供现场账本的版式、层级与职责基线；真实实现用同一远程请求状态对照暖白画布、墨色标题、陶土主动作、细线台账、低圆角、工程师桌面双栏和客户移动固定确认动作。动态请求编号、真实版本、技能与确认结果以服务端结果为准，不做静态样例的伪像素匹配。

| 状态                                |   CSS 视口 | 页面宽 | 核验结果                                                                        |
| ----------------------------------- | ---------: | -----: | ------------------------------------------------------------------------------- |
| WL-ENG13 未提交、正式分配、技能匹配 | 1440 × 900 |   1440 | 四维状态、完整远程事实表单、逐步可见范围和后果/版本侧栏同屏；内部步骤显式区分   |
| WL-ENG13 客户已确认                 | 1440 × 900 |   1440 | 原表单不再被误认为草稿；v1 锁定、客户确认和远程履约结果保持为独立状态           |
| WL-CUS08 待确认                     |  390 × 844 |    390 | 无横向溢出；只展示 2 条客户可见步骤；固定确认区位于 65 px 底部导航上方          |
| WL-CUS08 待确认窄屏                 |  360 × 800 |    360 | 无横向溢出；标题、症状、步骤与确认后果可读；滚动尾部有足够留白，不遮挡最终内容  |
| WL-CUS08 已确认                     |  360 × 800 |    360 | 首屏显示成功状态；履约结果为远程解决、客户确认为已恢复，请求和恢复 SLA 后果清楚 |

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- 信息分离：工程师提交的不可变记录、最终履约结果与客户恢复确认在桌面和移动端都作为三个独立事实展示；提交记录不会提前显示已解决。
- 可见范围：工程师台账明确显示 2 条“客户可见”和 1 条“仅内部可见”；客户 DOM 与光栅只有 2 条公开步骤，内部事件码未泄露。
- 更正与转场：客户公开台账逐版保留症状、公开步骤、反馈、耗时与更正原因；安全升级、现场测试补充或正式转现场后，远程确认入口关闭且当前状态不互相覆盖。
- 安全与现场边界：工程师后果卡持续声明安全危险或需要现场测试必须走现场；客户未恢复文案指向同一请求下转现场，不暗示重建请求或权益。
- 视觉一致性：复用既有暖白、墨色、陶土、绿色成功、细线分隔和低圆角；图标全部来自 Phosphor，没有手写 SVG、CSS 图、字符图标或占位资产。

## 修复迭代

1. [P2] 首轮工程师提交成功后仍保留可编辑表单，角色切换草稿门禁会把已提交值误判为未提交草稿。
   - 修复：正式记录存在且未进入更正模式时，用不可变锁定面板替代表单；更正只能从当前版本显式创建，客户最终确认后不再开放更正动作。
2. [P2] 首轮客户移动页使用 `bottom` sticky，首屏会把确认区推到内容中部并遮住前置事实。
   - 修复：桌面确认区回到普通文档流；390/360 使用位于底部导航上方的 fixed 确认区，并为整页增加 280 px 尾部空间，滚动后所有步骤和后果均可读。

## 交互、状态与可访问性

- 浏览器真实完成唐唯非安全报修 → 罗宁首次响应与远程分诊 → 陈川提交 v1 → 唐唯确认恢复；确认前没有现场工单，确认后请求为已解决、恢复 SLA 停止、履约结果为远程解决。
- 390 × 844 与 360 × 800 的 `scrollWidth` 分别等于 390/360，无页面级横向溢出；关键确认 checkbox 标签、主按钮和底部导航高度分别为 44、48、65 px。
- checkbox 使用原生语义，焦点态为 3 px `#1f5f8b` 蓝色环并有 3 px offset；待确认主按钮在勾选前禁用、勾选后启用；成功使用 `role="status"`，错误使用 `role="alert"`。
- 1440 × 900、390 × 844 与 360 × 800 主路径 console error 0、warning 0；真实确认后工程师重新读取同一请求并看到 v1 锁定、客户已确认和远程解决。
- TypeScript、ESLint、服务请求 54/54 定向集成测试与转场状态 3/3 单元测试通过；最终 `npm run check` 的 206/206 全量测试及 Next.js 生产构建通过。

final result: passed

---

# Ticket 15 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 批准原型：`http://127.0.0.1:4175/#/app/WL-DSP04?role=dispatch`
- 生产实现：`http://127.0.0.1:3015/sandbox/d4c4c3af-3834-51cf-b87f-8a544fa09574?screen=WL-DSP04`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端调度权限、数据库首次响应/分诊/工单唯一约束；客户、设备和联络内容均为沙箱合成资料

## 对照目标与证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png` 与可交互批准原型 WL-DSP01/WL-DSP04
- 队列 same-input comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/compare-WL-DSP03-after-response-1440x1024.png`
- 分诊详情同一“首次响应后、分诊前”状态 1440 comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/compare-WL-DSP04-after-response-1440x1024.png`
- 分诊详情同一状态 1194 comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/compare-WL-DSP04-after-response-1194x834.png`
- 分诊详情同一状态 962 comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/compare-WL-DSP04-after-response-962x834.png`
- 队列表格三视口实现证据：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP03-after-response-1440x1024.png`、`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP03-after-response-1194x834.png`、`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP03-after-response-962x834.png`
- 1194 命令面板与焦点：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP04-command-1194x834.png`
- 962 命令面板：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP04-command-962x834.png`
- 1194/962 整页证据：`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP04-1194x834-full.png`、`.scratch/weilu-service-portfolio-rc/qa/ticket-15/impl-WL-DSP04-962x834-full.png`

批准原型提供现场账本的版式、层级与职责基线；真实实现用同一个安全请求状态对照暖白画布、陶土主动作、红色安全边界、细线表格、五维状态、双 SLA 和右侧/下移命令面板。动态编号、真实计数和不可变事实文案以服务端结果为准，不做静态数据的伪像素匹配。

| 状态                                                    |    CSS 视口 | 实现内容宽 | 核验结果                                                                                   |
| ------------------------------------------------------- | ----------: | ---------: | ------------------------------------------------------------------------------------------ |
| WL-DSP03 响应后真实队列、同源筛选计数与最高风险下一行动 | 1440 × 1024 |       1440 | 表头、风险、客户对象、系统判断、权益/阻塞和唯一行动同屏；安全行优先且红色只用于真实危险    |
| WL-DSP03 同一队列窄桌面                                 |  1194 × 834 |       1194 | 队列表格 `clientWidth = scrollWidth = 916`；更新时间、计数与唯一动作完整可见               |
| WL-DSP03 同一队列横向平板                               |   962 × 834 |        962 | 队列在 744 px 内容宽内转为紧凑账本；没有页面级或表格级横向溢出                             |
| WL-DSP04 首次响应后、分诊前详情                         | 1440 × 1024 |       1425 | 详情与命令面板并列；客户症状、系统判断、权益和安全动作分区，不混写事实                     |
| WL-DSP04 同一状态窄桌面                                 |  1194 × 834 |       1179 | 次要侧栏下移并保持两列；命令面板宽 568 px、只显示一个现场履约 radio 和一个主要按钮         |
| WL-DSP04 同一状态横向平板                               |   962 × 834 |        947 | 五维状态转 2+2+1 账本；命令面板宽 731 px，完整保留安全锁定、路径和主动作；无页面级横向溢出 |

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- 队列层级：WL-DSP01 与 WL-DSP03 的数字和行来自同一查询事实集，按安全、SLA 风险、处理优先级、业务阻塞和受理时间稳定排序；真实完成分诊后四个计数同步归零。
- 详情分离：客户结构化症状和原话、系统推导严重度/优先级、受理时权益快照、响应/恢复 SLA 与已有安全动作各有明确标题，调度不会把客户观察改写成诊断。
- 安全边界：焦味请求固定显示“停用待检，不代表远程断电”；响应后不渲染严重度或优先级选择，只保留沿既有紧急工单现场履约。
- 命令层级：首次响应前只有“记录首次有效响应”；响应后只有一个履约主要动作。拒绝下拉仅包含三个合法理由，并持续提示无合同、过保、缺货和内部资源不足不是拒绝理由。
- 视觉一致性：实现复用既有暖白、墨色、陶土、低圆角和账本分隔；图标全部来自 Phosphor，没有手写 SVG、CSS 图或占位资产。

## 交互、状态与可访问性

- 浏览器真实完成客户焦味报修 → 切换罗宁 → 首次有效响应 → 安全现场分诊；响应 SLA 从“进行中”变为“已达标停止”，恢复 SLA 起点和受理时间不变，分诊沿原紧急工单继续。
- 首次响应后命令面板的 radio 数量为 1、严重度/优先级 combobox 数量为 0、正式动作数量为 1；1194 视口通过键盘聚焦“确认现场履约”并显示 3 px 蓝色焦点环。
- WL-DSP04 在 1194 × 834 的 `scrollWidth = 1179 < innerWidth 1194`，962 × 834 的 `scrollWidth = 947 < innerWidth 962`；WL-DSP03 在 1194/962 的文档宽分别等于视口宽，队列表格自身 `scrollWidth = clientWidth`，均无页面级横向溢出。
- 1440 × 1024、1194 × 834、962 × 834 主路径 console error 0、warning 0；正式命令成功后显示 `role="status"`，失败入口使用 `role="alert"` 并保留受控输入。
- Prettier、ESLint、TypeScript、服务请求 37/37 集成测试、186/186 全量测试与 Next.js 生产构建通过；规格/意图和标准/合规双轴终审均为 clean。

final result: passed

---

# Ticket 14 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 生产实现：`http://127.0.0.1:3200/sandbox/fb233df1-d02f-5e8b-9bee-6193dd249747?screen=WL-CUS06`、`WL-CUS05`、`WL-DSP10`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端身份与对象权限、数据库有效请求唯一约束；所有客户、设备、联系人和附件均为沙箱合成资料

## 对照目标与证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`（1448 × 1086）
- rendered implementation：仓库正式 Next.js 应用
- 桌面 same-input comparison：`.scratch/ticket14-qa/comparison-source-dsp10-1440x1024.png`（左侧批准现场账本，右侧真实 WL-DSP10）
- 移动 same-input comparison：`.scratch/ticket14-qa/comparison-source-cus06-390x844.png`（左侧批准方向，右侧真实 WL-CUS06 取消后果）
- 补充历史：`.scratch/ticket14-qa/cus05-history-1440x1024.png`
- 调度桌面表单：`.scratch/ticket14-qa/dsp10-assisted-1440x1024.png`
- 取消错误保留：`.scratch/ticket14-qa/cus06-cancel-error-390x844.png`
- 取消后果：`.scratch/ticket14-qa/cus06-cancel-top-390x844.png`
- 窄屏补充：`.scratch/ticket14-qa/cus06-supplement-360x800.png`
- 取消处理中：`.scratch/ticket14-qa/cus05-cancellation-pending-390x844.png`

批准图是 Field Ledger 视觉真值而非票据 14 的逐字段线框；同框比较按暖白画布、深墨正文、陶土动作、细线账本、低圆角、高密度事实区，以及客户移动/调度桌面的职责层级核验，不对动态编号和职责差异文案作伪像素判断。

| 状态                                                        |    CSS 视口 |    实现光栅 | 核验结果                                                                      |
| ----------------------------------------------------------- | ----------: | ----------: | ----------------------------------------------------------------------------- |
| WL-DSP10 有效资产、联系人快照、来源渠道、代录身份与权限边界 | 1440 × 1024 | 1425 × 1013 | 表单与右侧受理核对同屏；来源、合成资料和“代录不等于客户授权”持续可见          |
| WL-CUS06 原始报告、补充/取消页签、取消后果与错误保留        |   390 × 844 |   375 × 812 | 原报修只读；短原因返回错误且 textarea 保留“取消”；底部导航未覆盖正式动作      |
| WL-CUS06 补充表单窄屏                                       |   360 × 800 |   345 × 767 | `scrollWidth = clientWidth = 345`，没有页面级横向溢出；安全指引和版本标题清晰 |
| WL-CUS05 补充历史与取消处理中                               |   390 × 844 |   375 × 812 | 取消状态、SLA 停止和主管安全处置阻塞在首屏事实链中，不伪装成最终取消          |

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- 信息层级：WL-CUS06 把原始报修固定为只读事实，追加内容使用 V1、V2 版本；提交人、来源和时间与说明并列，原附件与补充附件分开可见。
- 取消语义：取消页在提交前解释“立即发生 / 可能需要后续处理 / 不会发生”；安全请求提交后显示取消处理中、SLA 已停止和主管安全处置阻塞，不提前产生最终取消文案。
- 调度边界：WL-DSP10 只列有效客户资产，联系人随客户过滤；页面冻结罗宁、渠道和联系人快照，并明确调度不能确认安装或服务结果。
- 视觉一致性：客户移动页与调度桌面页继续使用既有暖白、陶土、墨色、细线账本和低圆角，图标全部来自 Phosphor，没有 CSS 图、字符图标、手写 SVG 或占位资产。
- 附件可见性：通过浏览器上传合成 `mc-ac7-courtyard.jpg` 后协助报修成功；切换周岚并打开同一请求，客户详情仍显示附件名与“调度代录 · 罗宁”来源。

## 修复迭代

1. [P2] 初版从请求详情进入补充页时沿用了原始报修表单的症状和说明，容易把“追加”误解为重提原内容。
   - 修复：进入 WL-CUS06 时清空新增症状、说明与附件，并提供仅描述新增观察的示例提示；原始报告始终保留在左侧只读卡。
2. [P2] 首轮协助报修成功后，页面仍保留已提交的受控表单值，角色切换的草稿门禁会把它误判为未提交草稿。
   - 修复：成功结果将该表单显式标记为 clean；任一字段或附件再次变化后立即恢复草稿检测。

## 交互、状态与可访问性

- 浏览器真实完成客户焦味报修 → 补充异常发热 V1 → 请求取消；详情同时显示原报告、V1、不可降级安全状态、取消处理中、停止的 SLA 和主管安全处置阻塞。
- 短取消原因触发 `role="alert"`，输入值保持；补充和协助报修的失败分支不清空症状、说明、联系人、设备或附件状态。
- 调度真实完成两次协助报修，其中一次带合成图片；客户详情读取不可变联系人快照、模拟电话来源、罗宁代录身份和私有附件。
- 390 × 844 与 360 × 800 均无页面级横向溢出；可见按钮具备名称，checkbox 使用原生语义并由整张高于 44 px 的症状标签承载点击目标。
- 客户管理员与操作员均可补充和取消；调度对客户服务结果确认仍由服务端返回 403，界面未暴露客户专属确认动作。
- 1440 × 1024、390 × 844、360 × 800 的最终主路径 console error 0、warning 0。

final result: passed

---

# Ticket 13 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 生产实现：`http://127.0.0.1:3000/sandbox/a3b97a37-0e01-5774-b678-4b5926df728f?screen=WL-CUS05`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端客户成员关系、数据库唯一约束与事务；安全请求不是前端静态成功状态

## 对照目标与证据

- source visual truth：`/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/visual-targets/option-1-field-ledger.png`（1448 × 1086）
- rendered implementation：`/Users/why/code/fullstack-product-portfolio/weilu-service/`
- 移动 full-view same-input：`.scratch/ticket13-qa/cus05-mobile-comparison-final.png`（718 × 812；左侧批准客户移动详情裁切，右侧真实 WL-CUS05）
- 桌面 full-view same-input：`.scratch/ticket13-qa/cus03-desktop-comparison-final.png`（2099 × 800；左侧批准桌面现场账本，右侧真实 WL-CUS03）
- 移动重点区域：`.scratch/ticket13-qa/cus05-sla-390x844.png`（五维状态末段与响应/恢复双 SLA）
- 生产构建证据：`.scratch/ticket13-qa/cus05-390x844-production.png`

批准图是整套 Field Ledger 视觉真值而非 WL-CUS04 的逐字段线框，因此同框比较按相同客户安全服务状态核验版式、信息密度、字体、颜色、图像、状态与动作层级，不对动态编号和不同职责文案作伪像素判断。

| 状态                                              |   CSS 视口 |   实现光栅 | 密度归一化与证据                                                                                                          |
| ------------------------------------------------- | ---------: | ---------: | ------------------------------------------------------------------------------------------------------------------------- |
| WL-CUS02 当前客户站点、设备、质保、合同与请求     |  390 × 844 |  375 × 812 | DPR 1；内置浏览器移除 15 px 滚动槽和 32 px 浏览器边界，`.scratch/ticket13-qa/cus02-390x844.png`                           |
| WL-CUS04 焦味与停止充电、安全提示、症状与固定提交 |  390 × 844 |  375 × 812 | DPR 1，同上；`.scratch/ticket13-qa/cus04-390x844-pass1.png`                                                               |
| WL-CUS05 安全请求、五维状态与固定动作             |  390 × 844 |  375 × 812 | DPR 1；批准客户移动裁切 221 × 548 等比归一化为 327 × 812 后同框，`.scratch/ticket13-qa/cus05-mobile-comparison-final.png` |
| WL-CUS05 窄屏状态                                 |  360 × 800 |  345 × 767 | DPR 1；无页面级横向溢出，`.scratch/ticket13-qa/cus05-360x800.png`                                                         |
| WL-CUS03 设备桌面详情                             | 1440 × 900 | 1425 × 891 | DPR 1；批准桌面裁切 958 × 958 与实现都归一化到 800 px 高后同框，`.scratch/ticket13-qa/cus03-desktop-comparison-final.png` |

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- 字体与排版：沿用 Noto Sans SC/PingFang SC 字体栈、墨色正文与陶土眉题；移动标题、紧凑状态行和 SLA 数字保持清晰层级，没有异常截断或不可读字重。
- 间距与布局：桌面继续使用左侧职责导航、细线账本与低圆角；移动端 390/360 无内容横向溢出，固定动作位于 66 px 底部导航上方，五维状态在窄屏转为紧凑账本行。
- 颜色与令牌：暖白画布、深墨正文、陶土主动作、红色安全危险与绿色成功提示均复用现有令牌；安全红只用于即时危险和边界，没有把普通请求伪装成紧急。
- 图像与图标：WL-CUS03 使用真实合成 `mc-ac7-courtyard.jpg`，裁切清晰且没有拉伸；所有界面图标来自 Phosphor，没有 CSS 图、占位图、手写 SVG 或字符图标。
- 文案与内容：客户只选择可观察症状和说明，不出现严重度/优先级控件；界面持续声明“停用待检不代表远程断电”，服务请求、工单、履约结果和客户确认没有合并。

## 修复迭代

1. [P2] 首轮 WL-CUS05 在 390 × 844 中把长说明、返回按钮、成功提示、安全指引和请求标题依次堆叠，首屏看不到任何状态维度，信息密度明显低于批准客户移动账本。
   - 修复：移动详情隐藏重复说明、把返回动作改为轻量入口、压缩安全/请求标题，并把五维状态改为 68 px 的三列账本行。
   - 修复后证据：`.scratch/ticket13-qa/cus05-390x844-pass3.png` 与 `.scratch/ticket13-qa/cus05-mobile-comparison-final.png`；首屏可见设备、请求、工单三维，继续滚动紧接履约、客户确认和双 SLA。

## 交互、状态与可访问性

- 浏览器真实提交第 3 台设备焦味/停止充电后，POST 返回 201 并进入 WL-CUS05；设备标为停用待检、紧急工单、五维状态、权益快照、双 SLA 与三条客户时间线均来自同一次数据库事务。
- 取消“闻到焦味”后安全提示立即从 DOM 移除，重新选择后即时恢复；页面 radio 数量为 0，客户无法选择严重度或优先级。
- 390 × 844 的全部可见按钮高度至少 44 px；结构化症状使用原生 checkbox、描述与附件有可访问标签，错误为 `role="alert"`、成功为 `role="status"`，产品图片有具体 `alt`。
- 390 × 844 与 360 × 800 的 `scrollWidth` 分别为 375/345，与内置浏览器内容宽一致，无页面级横向溢出；固定主动作和底部导航没有重叠。
- 生产构建浏览器 console error 0，提交后详情不存在残留加载态；Prettier、ESLint、TypeScript、163/163 全量测试与 Next.js 生产构建通过。
- 自动 axe/E2E 不是本轮必要证据；语义快照、可见控件尺寸、焦点环、标签、图片替代文本、状态播报和控制台均已在内置浏览器人工核验。

final result: passed

---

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

---

# Ticket 11 设计 QA

- QA 日期：2026-08-11
- 视觉方向：方案 1「现场账本」
- 真实实现：`http://127.0.0.1:3100/sandbox/{sandboxId}?screen=WL-SAL12`、`WL-SUP03`、`WL-CUS16`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端身份、不可变合同/勘察版本、投影版本与数据库事务；没有前端静态成功开关

## 对照证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`（1448 × 1086）
- rendered implementation：`.scratch/design-qa/ticket11-reference-sized-desktop.png`（CSS 视口 1448 × 1086）
- same-input comparison：`.scratch/design-qa/ticket11-reference-comparison.png`（2896 × 1086，左侧视觉事实、右侧实现）
- same-state desktop：`.scratch/design-qa/ticket11-customer-change-desktop.png`（CSS 视口 1440 × 1024，光栅 1425 × 1013）
- same-state mobile：`.scratch/design-qa/ticket11-customer-change-mobile.png`（CSS 视口 390 × 844，光栅 375 × 812）
- responsive same-input comparison：`.scratch/design-qa/ticket11-responsive-comparison.png`（同一待双方决定安装变更，桌面与移动纵向并置）
- final supervisor gate：`.scratch/design-qa/ticket11-reinspection-candidate-final.png`（复勘候选空态、明确恢复路径与拒绝字段错误）
- final mobile gate：`.scratch/design-qa/ticket11-reinspection-mobile-final.png`（390 × 844，同一待复勘记录与完整决定面板）
- direct URL permission：`.scratch/design-qa/ticket11-operator-direct-permission-final.png`（客户操作员直达 WL-CUS16 的明确权限边界）

最终并排输入确认暖白画布、深墨正文、陶土当前项与主动作、细线账本分隔、低圆角和高密度事实区与批准方向一致。桌面把队列、原值/新值、决定后果和提议表单放在同一决策面；移动端保持同一记录状态、四项摘要、受控队列、原合同对照和底部一级导航，没有隐藏业务约束。

## 结果

- WL-SAL12 通过真实表单提出客户主体名称更正；记录原值、新值、原因、林夏、目标投影版本与受限影响范围，主管批准后当前客户投影更新而历史合同客户名保持原值。
- WL-SUP03 默认显示范围与资料队列，同时保留原有“客户成员邀请”页签；主管可独立批准/拒绝资料更正与安装变更，页面不提供客户管理员代办入口。
- WL-CUS16 在无安装项目时引导先确认合同；项目建立后可提出型号、数量、位置与原因，系统在输入阶段提示是否触发复勘，提交后分别显示客户管理员、主管和复勘三个决定维度。
- 浏览器主路径完成销售提议 → 主管批准资料更正，以及客户确认合同 → 提出安装数量 4→3 → 客户管理员确认 → 主管批准；最终页面仍并列显示原合同 4 台和当前范围 3 台。
- 真实 PostgreSQL 集成测试覆盖双方任意顺序、角色不可代办、客户操作员 403、拒绝、复勘新旧版本链、陈旧版本、并发决定、资料历史保护、已交付站点限制、事务回滚，以及批准范围对后续设备登记数量的实际约束。
- 1440 × 1024 与 390 × 844 使用同一沙箱、同一 ICH 记录和同一“待双方决定”状态；移动端主操作增加底部安全留白后不再被固定导航遮挡。
- 复勘关联改为系统筛选的候选下拉；无合格版本时给出工程师复勘路径，读取失败时保留关联编号和“重新读取”动作，不暴露手填 UUID。
- 短拒绝原因以内联 `role="alert"` 呈现并把焦点移回 textarea；客户操作员直达页不加载受控记录，身份切换对话框初始焦点落在关闭按钮。最终浏览器主路径 console error 0、warning 0。
- Prettier、ESLint、TypeScript、真实 PostgreSQL/HTTP 全量测试 135/135 与 Next.js 生产构建全部通过；规格/意图和标准/合规双轴终审均为 clean。

## 修复迭代

1. [P1] 首轮 390 × 844 核验中，位于长表单末尾的“提交安装变更”会滚入固定底部导航下方，指针操作命中相邻导航项。
   - 修复：移动端治理工作区增加 88 px 底部安全留白，使浏览器可把正式提交动作完整滚入可交互区域。
   - 复核：相同表单以普通指针点击成功创建 `ICH-20260811-001`，URL 保持 `WL-CUS16`，随后可完成客户与主管两次独立决定。
2. [P2] 主管既有 WL-SUP03 已承载恢复管理员邀请，直接替换会丢失既有审批能力。
   - 修复：增加“范围与资料 / 客户成员邀请”双页签，默认进入票据 11 队列，原成员恢复流程原样复用。
   - 复核：浏览器在同一主管页面可切换两类审批；后端权限和各自组件状态彼此独立。
3. [P1] 双轴审查发现项目版本冲突会把旧变更改成“已拒绝”，同时复勘关联依赖手填内部 UUID。
   - 修复：陈旧命令仅返回版本冲突，不改写旧变更或事件；待处理唯一约束纳入目标项目版本，允许基于新版本重新提议。复勘入口只显示同站点、明确纠正原版本且结论可安装的候选。
   - 复核：真实 PostgreSQL/HTTP 测试证明旧记录保持 pending、安装范围不变，新项目版本可产生独立变更；主管页在无候选时保持关联动作禁用并显示下一步。
4. [P1] 合规终审发现资料更正越权决定缺少 denied 审计，短拒绝原因没有聚焦首错，候选读取错误没有保留关联编号与恢复动作。
   - 修复：越权决定在同事务写入 denied 审计；拒绝校验聚焦 textarea；候选错误使用 `CorrelationError` 结构并提供重新读取。
   - 复核：定向测试验证销售越权审批返回 403 且审计可追溯；桌面语义快照标记拒绝 textarea 为 active，角色对话框首焦点与操作员直达权限均通过。

final result: passed

---

# Ticket 09 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-DSP02?role=dispatch`
- 真实实现：`http://127.0.0.1:3000/sandbox/84f853a6-ba6b-5a2e-ad8b-6524b9825052?screen=WL-DSP02`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 HTTP 命令、服务端当前身份、排期约束、唯一序列号与不可变测试版本

## 对照证据

并排证据均为左侧交互原型、右侧正式实现，使用相同 CSS 视口和同一任务状态。

| 状态              |   CSS 视口 | 最终证据                                                                                                |
| ----------------- | ---------: | ------------------------------------------------------------------------------------------------------- |
| WL-DSP02 安装排期 | 1194 × 834 | `product-ui/prototype/qa/ticket09-comparison-prototype-left-actual-right-1194x834.png`                  |
| WL-DSP02 移动窄屏 |  390 × 844 | `product-ui/prototype/qa/ticket09-comparison-prototype-left-actual-right-390x844.png`                   |
| WL-ENG05 安装任务 |  390 × 844 | `product-ui/prototype/qa/ticket09-comparison-engineer-prototype-left-actual-right-390x844.png`          |
| WL-ENG06 设备登记 |  360 × 800 | `product-ui/prototype/qa/ticket09-comparison-device-prototype-left-actual-right-360x800.png`            |
| WL-ENG06 测试空态 |  360 × 800 | `product-ui/prototype/qa/ticket09-comparison-device-safe-empty-prototype-left-actual-right-360x800.png` |

## 结果

- WL-DSP02 从真实候选查询显示技能、低压安全资格、站点时段和既有任务冲突；浏览器命令把陈川排入项目，提交后以服务端状态锁定排期。
- WL-ENG05 只向当前获派工程师展示已确认合同 V3、四个计划设备槽位和项目级检查；“开始安装”使用真实状态版本并进入设备登记。
- WL-ENG06 在 360 × 800 验证序列号、位置、铭牌输入，保存后刷新可从当前沙箱和浏览器会话恢复草稿；登记成功才出现设备身份和九项测试。
- 重复序列号由 PostgreSQL 唯一约束返回冲突，`role="alert"` 自动获得焦点；测试 V1 提交后全部字段禁用，更正产生保留 V1 的 V2，最新失败版本正确显示“技术未完成”。
- 固定主动作在移动底部导航上方持续可达；事实、表单、九项测试和边界卡在 1194 × 834、390 × 844、360 × 800 均无重叠或页面级横向溢出。
- 暖白画布、深墨正文、陶土动作色、细线账本分隔、Phosphor 图标、低圆角与既定 Field Ledger 方向一致；没有 CSS 绘图、占位资产或自制 SVG。
- 设备与项目检查默认全部未确认；九项设备测试必须逐项显式通过或失败后才能提交，空态固定主动作保持禁用并显示剩余项数。
- 草稿键按设备和测试模式隔离；相同失败请求保留幂等键以便安全重试，载荷变化后生成新键。
- 浏览器主路径未出现可见运行错误；Prettier、ESLint、TypeScript、118 项全量测试、Next.js 生产构建、原型生产构建与 Sites 7/7 测试全部通过。

## 修复迭代

1. [P1] 首轮移动对照中，正式调度页把“派遣原则”排在项目事实与候选列表之前，阻断首屏任务；深色卡标题还继承了不可用的颜色变量。
   - 修复：只有工程师现场页在窄屏前置证据边界；调度页保持事实 → 决策 → 原则顺序，并为深色卡使用明确浅色令牌。
   - 复核：390 × 844 同框对照中项目事实和当前排期先出现，原则卡保持可读且不覆盖底部导航。
2. [P1] 浏览器提交测试更正后，接口按新到旧返回 `[V2, V1]`，界面却用数组末项作为最新版本，导致仍显示 V1。
   - 修复：设备槽位和测试编辑器统一读取索引 0 的当前不可变版本。
   - 复核：V2 失败项、锁定标题和设备账本同时显示 V2，技术完成门禁保持未通过。
3. [P2] 初版序列号冲突只渲染错误文案，没有把键盘焦点带到结果。
   - 修复：共享安装错误提示增加 `tabIndex=-1`，错误出现时聚焦告警。
   - 复核：重复 `MCA7-QA-0001` 返回冲突后，浏览器语义快照标记告警为 active，表单输入仍保留。

没有剩余可执行的 P0、P1 或 P2 差异。

final result: passed

---

# Ticket 08 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-SAL07?role=sales`
- 真实实现：`http://127.0.0.1:3000/sandbox/{sandboxId}?screen=WL-SAL07`
- 浏览器：Codex Desktop 内置浏览器
- 数据与时间：fresh PostgreSQL、真实同源 HTTP、服务端身份、可控时间、不可变合同版本、审计和安装项目事务

## 对照证据

| 状态                        |    CSS 视口 | 最终证据                                                                                       |
| --------------------------- | ----------: | ---------------------------------------------------------------------------------------------- |
| 批准方向 ↔ 真实列表         | 1440 × 1024 | `product-ui/prototype/qa/ticket08-comparison-source-left-actual-list-right.jpg`                |
| 真实冻结详情 ↔ 原型冻结详情 | 1440 × 1024 | `product-ui/prototype/qa/ticket08-comparison-detail-actual-left-prototype-right-1440x1024.jpg` |
| 真实客户确认 ↔ 原型客户确认 |   390 × 844 | `product-ui/prototype/qa/ticket08-comparison-customer-actual-left-prototype-right-390x844.jpg` |
| 真实客户确认 ↔ 原型客户确认 |   360 × 800 | `product-ui/prototype/qa/ticket08-comparison-customer-actual-left-prototype-right-360x800.jpg` |

桌面截图在同一 1440 × 1024 CSS 视口、同一 0.5 捕获密度下归一化为 1440 × 1024；移动截图使用 DPR 1 的精确 390 × 844 与 360 × 800。并排输入确认暖白画布、深墨正文、陶土主动作、细线分隔、低圆角和紧凑账本密度与批准方向一致；金额、状态、截止、版本与业务后果保持同一层级。

## 结果

- WL-SAL07/08/09 从真实接口读取同客户站点的确切可安装勘察版本、设备/安装/额外施工条目、人民币总额、当前冻结版本、七日截止、客户决定和完整历史；编辑页只保留一个主要发送动作。
- WL-CUS11 明确标注“演示业务确认 · 非电子签名”，不出现付款、发票、税务、数字证书或第三方回执；客户操作员保持只读，客户管理员可从确认面板确认或拒绝。
- 确认面板初始焦点进入确认复选框，未确认后果前主动作禁用，`Tab` / `Shift+Tab` 循环，`Escape` 关闭并把焦点返回触发按钮；390 与 360 视口无横向溢出，可见操作目标至少 44 px。
- 浏览器真实路径控制台 error 0、warning 0；受控集成测试覆盖发送、撤回、拒绝、七日过期、新版本、错误勘察引用、操作员 403、陈旧版本、幂等和并发确认。
- Prettier、ESLint、TypeScript、109 项全量测试、Next.js 生产构建、原型生产构建和 Sites 7/7 测试通过。

## 修复迭代

1. [P1] 初版确认面板关闭时没有可靠返回触发按钮，键盘用户会丢失操作上下文。
   - 修复：打开时保存原焦点，关闭或卸载后恢复；同时保留初始焦点、焦点循环和 Escape 行为。
   - 复核：确认与拒绝入口均可关闭并回到原按钮，未勾选业务后果前无法提交。
2. [P1] 全量清理回归发现合同版本对角色预设的外键没有参与沙箱级联，旧代次无法完成物理删除。
   - 修复：合同版本、时间线、命令与审计的身份外键沿用既有角色预设级联约定；后台批处理测试同步覆盖合同过期时钟。
   - 复核：沙箱清理、勘察附件清理和 worker 21 项定向测试通过，完整测试集通过。
3. [P2] 编辑页首版同时在页头和汇总栏提供发送主动作，削弱账本页面的行动优先级。
   - 修复：仅保留汇总栏中的“发送冻结版本”，保存草稿维持次要动作。
   - 复核：桌面编辑页每屏只有一个发送主动作，冻结后只显示不可编辑边界。
4. [P1] 双轴审查发现冻结条目仍可插入、客户可见新草稿，且网络丢失确认响应后的界面重试会生成新幂等键。
   - 修复：冻结触发器覆盖 INSERT/UPDATE/DELETE、草稿条目改挂与非法状态降级；客户查询只选择最近非草稿版本并隐藏草稿时间线；沙箱请求重放不重复播种；前端按合同版本与命令保留幂等键直到收到服务端响应。错误面板同时展示关联编号、明确恢复动作，客户拒绝改用中性状态色。
   - 复核：真实 PostgreSQL 回归测试证明冻结后追加、改挂和降级均被拒绝，重放请求不会复活已撤回版本，客户列表/详情/时间线不泄露 V4 草稿；服务端同键仍返回原确认结果，前端网络重试复用同键。

### Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 原型使用固定演示截止时间，真实实现从沙箱可控时钟计算七个自然日；状态、期限语义和界面层级一致。

final result: passed

# Ticket 04 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4174/#/app/WL-SAL03?role=sales`
- 真实实现：`http://localhost:3004/sandbox/{sandboxId}?screen=WL-SAL03`
- 浏览器：Codex Desktop 内置浏览器
- 数据与时间：真实同源 API、PostgreSQL 沙箱查询与数据库时钟；页面没有保留原型静态线索记录

## 对照证据

并排证据左侧为批准原型，右侧为真实实现；两侧使用相同 CSS 视口与主演示线索状态。

| 状态                                      |    CSS 视口 | 对照证据                                                                            |
| ----------------------------------------- | ----------: | ----------------------------------------------------------------------------------- |
| WL-SAL03 线索详情、来源、阶段历史与事实链 | 1440 × 1024 | `.scratch/weilu-service-portfolio-rc/qa/ticket-04/comparison-desktop-2880x1024.jpg` |
| WL-SAL03 窄屏详情、垂直事实链与底部导航   |   390 × 844 | `.scratch/weilu-service-portfolio-rc/qa/ticket-04/comparison-narrow-780x844.jpg`    |

补充实现证据：

- `.scratch/weilu-service-portfolio-rc/qa/ticket-04/actual-list-narrow.jpg`
- `.scratch/weilu-service-portfolio-rc/qa/ticket-04/actual-create-dialog-narrow.jpg`

## 结果

- 字体与密度：沿用产品本地 Noto Sans SC、暖白画布、深墨正文、陶土动作色、4–6 px 小圆角和账本式分隔；1440 × 1024 下维持任务标题、事实链、当前责任与时间线的清楚层级。
- 事实链：实现把原型静态条目替换为真实来源、跟进数量和当前阶段；客户/站点明确显示为“待转化”，不会仅凭阶段推断尚未持久化的关联结果。详情同时查询不可变跟进、负责人历史、阶段历史与业务时间线。
- 表单错误与焦点：创建弹窗初始焦点进入需求主体；空提交使用原生中文校验并把焦点留在首个错误字段；丢失命令缺少原因时焦点进入原因字段；负责人和阶段命令分别聚焦到新负责人及转换确认。
- 空与筛选无结果：以“贺敏 + 已转化 + 已到期”真实查询得到 0 条，显示清除筛选恢复动作；工作台“已到期跟进”计数 5，下钻结果同为 5 条。
- 命令结果：浏览器主路径完成创建、记录跟进、变更负责人、新建 → 已联系 → 已合格、带原因标记丢失；每次结果都回显完成状态、当前版本，并追加负责人、阶段、跟进和时间线事实。
- 响应式：390 × 844 下事实链改为纵向账本，命令表单改为底部表单，列表改为单列记录卡；文档宽度与视口内容宽度一致，无页面级横向溢出。
- 运行状态：真实实现浏览器 console error 0、warning 0；格式、lint、类型检查、84 项全量测试和 Next.js 生产构建通过。

## 修复迭代

1. [P1] 初版窄屏列表仍保留 940 px 桌面表格，虽然可在局部滚动，但页面滚动宽度达到 897 px，任务卡难以扫描。
   - 修复：在 760 px 以下把表头隐藏、每行改为带字段标签的单列记录卡，并保持详情动作独立可聚焦。
   - 复核：390 × 844 下文档宽度 375 px、首张记录卡宽度 343 px，页面级横向溢出为 0。
2. [P1] 新增 CRM 子表最初会以跨表外键阻挡到期沙箱级联清理。
   - 修复：同一沙箱内指向负责人和身份预设的外键显式随沙箱边界级联，线索、跟进、历史、时间线、审计与幂等记录保持同代次清理。
   - 复核：原有清理集成测试重新覆盖重置、到期、批次、重试和完成路径，不再出现 CRM 外键残留。
3. [P1] 终审发现主演示线索与事实链仅凭“已转化”阶段宣称已建立客户、联系人和站点关系，但本票据没有持久化这些下游关系。
   - 修复：主演示线索停在真实可证明的“已合格”，阶段与时间线止于等待后续转化票据；事实链不再推断关系或勘察版本，主演示步骤同步改为查看推进事实。
   - 复核：真实 PostgreSQL 集成测试断言主演示历史仅为新建 → 已联系 → 已合格，页面显示“客户 / 站点：待转化”。
4. [P2] 初版指标卡只显示简短标签，未完整说明沙箱范围、截止时间和逐项计算定义。
   - 修复：工作台明确“当前沙箱当前代次（创建至今）”及统一截止/更新时间；每张卡分别说明全部、未终结逾期、上海自然日今日到期和当前已合格口径。
   - 复核：四张卡仍由同一次真实查询返回并可下钻到构成记录，口径、范围和时间在首屏同时可见。
5. [P1] 终审发现筛选与命令表单控件为 42 px，局部焦点轮廓误用了陶土业务色。
   - 修复：控件最小高度调整为 44 px，局部 `focus-visible` 统一为设计系统 3 px 蓝色焦点。
   - 复核：390 × 844 下表单触控目标与键盘焦点均符合 `DESIGN_SYSTEM.md`。

final result: passed

---

# Ticket 05 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 真实实现：`http://localhost:3005/sandbox/{sandboxId}?screen=WL-SAL04`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：真实同源 API、PostgreSQL 沙箱关系与数据库事务；表单、相似项、客户列表和详情均未使用静态成功开关

## 对照证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`
- rendered implementation：`.scratch/weilu-service-portfolio-rc/qa/ticket-05/actual-conversion-desktop-1440x1024.png`
- same-input comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-05/comparison-source-implementation.png`（2880 × 1024，左侧参考、右侧实现）
- mobile implementation：`.scratch/weilu-service-portfolio-rc/qa/ticket-05/actual-conversion-mobile-390x844.png`（CSS 视口 390 × 844，光栅 390 × 844）

对照迭代先检查桌面双栏层级，再检查移动长表单。首版窄屏把关系预览排在输入之前，首屏无法开始任务；修复后输入表单位于预览之前，原子提交动作持续可见，桌面仍保持输入与关系链并列。最终并排输入确认暖白画布、深墨正文、陶土动作色、紧凑账本分隔、4–6 px 小圆角和高密度信息层级与批准方向一致。

## 结果

- WL-SAL04 的新建/既有关联、经营/个人客户字段、必要联系人、首站点和提交前关系预览可操作；选择客户相似项只切换为显式关联，仍须销售提交确认。
- 客户名“青城云栖里”、联系人“周岚”和站点“青城云栖里民宿停车区”分别显示名称、联系人和站点相似提示；三类提示均不自动合并或阻止新建。
- 浏览器主路径验证原子转化后进入 WL-SAL06，并可从 WL-SAL05 读取真实客户类型、来源线索、联系人、站点、服务/安装合同摘要；联系人明确显示未自动获得门户权限。
- 空提交聚焦第一个缺失的经营登记号，浏览器原生错误可见；客户称谓、联系人和站点值保持不变。API 冲突区使用 `role="alert"` 并保留当前选择与同载荷幂等键。
- 1440 × 1024 下关系链、相似项和主动作同时可见；390 × 844 下长表单先输入后预览，固定动作高度 46 px，文档内容宽度与视口一致，无页面级横向溢出。
- 空客户查询使用既有空状态和重新读取动作；非法阶段显示不可转化状态，不渲染可提交表单。
- 浏览器 console error 0、warning 0；Prettier、ESLint、TypeScript、91 项全量测试和 Next.js 生产构建通过。

## 修复迭代

1. [P1] 首版 1100 px 以下把关系预览放在表单之前，390 × 844 首屏只有关系卡，无法快速开始输入。
   - 修复：窄屏将表单排在第一行，关系预览与相似项排在其后；原子提交保持在视口底部。
   - 复核：390 × 844 首屏显示客户归属、关系模式和主动作；页面级横向溢出为 0。
2. [P1] 终审 lint 发现输入变更 effect 同步更新幂等键，会造成级联渲染。
   - 修复：提交时对命令载荷生成稳定指纹；载荷改变才生成新键，同载荷失败重试继续使用原键。
   - 复核：ESLint、TypeScript 与全量测试通过，输入保留和安全重试语义不变。
3. [P1] 双轴终审发现沙箱重置仍调用 v4 provisioning，目标代次会缺少 v5/v6 的 CRM 线索和客户种子。
   - 修复：0010 前向替换重置事务，目标代次统一经 v6 provision；新增真实 PostgreSQL 测试覆盖重置后读取线索/客户并继续转化。
   - 复核：重置后的已合格线索、客户、联系人和站点均存在，原子转化成功。
4. [P1] 客户详情选择最初只存于组件状态，复制或刷新 WL-SAL06 URL 会静默回到默认客户。
   - 修复：列表打开和转化成功都把校验后的 `customer` 键写入 URL，服务端路由恢复该键并由同沙箱客户 API 验证；客户详情统一高亮“客户”导航。
   - 复核：打开锦官里合成客户后刷新仍显示同一客户，随后从列表打开青城云栖里时 URL 与标题同步；控制台无错误或警告。
5. [P2] 相似项 API 最初拒绝 1 字符编辑中状态，180 ms 停顿会被前端误报为读取失败。
   - 修复：查询接受非空短输入，数据库仅在裁剪后至少 2 字符时执行相似匹配。
   - 复核：1 字符查询返回 200 和空的三类提示，不进入错误态。

final result: passed

---

# Ticket 06 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 真实实现：`http://127.0.0.1:3210/sandbox/{sandboxId}?screen=WL-CUS14`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端身份与数据库事务；邀请、成员、权限解释和结果状态均未使用前端静态成功开关

## 对照证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`
- rendered implementation：`.scratch/weilu-service-portfolio-rc/qa/ticket-06/actual-customer-members-desktop-1440x1024.png`（CSS 视口 1440 × 1024，完整页面光栅 1425 × 1475）
- same-input comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-06/comparison-source-implementation.png`（左侧批准方向、右侧同一 WL-CUS14 成员状态）
- mobile membership 390：`.scratch/weilu-service-portfolio-rc/qa/ticket-06/actual-customer-members-mobile-390x844.png`（CSS 视口 390 × 844，完整页面光栅 375 × 2165）
- mobile membership 360：`.scratch/weilu-service-portfolio-rc/qa/ticket-06/actual-customer-members-mobile-360x800.png`（CSS 视口 360 × 800，完整页面光栅 345 × 2165）
- mobile confirmation：`.scratch/weilu-service-portfolio-rc/qa/ticket-06/actual-deactivate-dialog-mobile-360x800.png`

最终并排输入确认暖白画布、深墨正文、陶土主动作、细线账本分隔、紧凑标题和低圆角与批准方向一致。成员为空时保留宽阔事实区，邀请表单保持唯一主动作；存在成员时列表、角色、状态、版本和最后管理员禁用原因形成高密度但可扫描的纵向账本。

## 结果

- WL-SAL11 从真实客户详情进入，销售只可在尚无有效管理员的已转化客户上发出首位管理员邀请；浏览器提交后显示 24 小时截止、待接受状态和 `tokenVisible: false` 边界，页面及响应均不出现令牌明文。
- WL-CUS14 展示周岚与唐唯的真实成员关系，以及已接受、已过期、已撤销和新建待接受邀请；撤销确认明确说明原令牌立即失效，停用确认保留业务原因并说明历史关系与最后管理员事务复核。
- 周岚作为唯一有效管理员时停用按钮禁用并说明“至少保留一名有效客户管理员”；唐唯停用成功后成员记录保留为已停用、版本递增，访问适配器同步失效。
- 客户操作员导航不含“成员”；直接访问 WL-CUS14 时真实 API 返回 403，页面解释其仍可查看本客户资料、提交服务请求和执行服务验收，但不能管理成员。合同、安装、维修和成员直接命令边界另由真实 HTTP 集成测试覆盖。
- WL-SUP03 只有客户恰好一名有效管理员时提供带原因的恢复管理员邀请；浏览器提交后显示原因、待接受与截止，不展示令牌，也没有代替接受或业务确认入口。
- WL-CUS14 在 1440 × 1024、390 × 844 和 360 × 800 三个视口使用同一沙箱、同一客户管理员身份、同一成员与邀请状态；三者均无页面级横向溢出。可见交互目标低于 44 px 的数量为 0，未命名按钮 0，缺少 `alt` 的图片 0，控制台 error/warning 0。
- Prettier、ESLint、TypeScript、97 项全量测试和 Next.js 生产构建通过；其中 6 项 Ticket 06 集成测试覆盖 HTTP、真实 PostgreSQL、跨客户令牌、邀请终态、独立邀请接受限流、幂等重试、重置、单用户单客户约束、恢复邀请、主管代接受拒绝审计、操作员 403 和并发最后管理员保护。

## 修复迭代

1. [P1] 初版演示种子只有有效成员，WL-CUS14 无法在同一状态核对邀请的四种终态。
   - 修复：在每个新代次和重置代次中确定性播种已接受、已过期和已撤销邀请；待接受状态由真实表单命令创建。
   - 复核：客户管理员页面同屏显示四种状态，数据库令牌列只有 64 位散列且响应没有令牌字段。
2. [P1] 初版成员头像用称谓首字生成圆形占位，违反既定真实资产边界。
   - 修复：周岚与唐唯复用产品已有头像，其他受邀成员使用 Phosphor 标准人物图标，不绘制假头像资产。
   - 复核：桌面与移动截图均无占位图、拉伸或缺失替代文本。
3. [P2] 首轮 360 × 800 检查发现邀请记录“撤销”按钮高 40 px。
   - 修复：邀请行命令统一提升到至少 44 px，并保留清楚的键盘焦点轮廓。
   - 复核：移动端所有可见按钮、链接与输入的宽高门槛检查返回 0 项。
4. [P1] 首轮复审发现公开邀请接受边界没有独立限流，且演示身份代接受的 403 未留下拒绝审计。
   - 修复：增加按沙箱持久化的数据库限流桶；主管或服务商携带演示会话尝试代接受时，服务端按邀请记录 `service_identity_cannot_accept_invitation`，且安全元数据不含令牌。
   - 复核：同一窗口第 5 次请求返回 429 与 `Retry-After`，主管代接受返回 403 并产生一条 `denied` 审计；表单和确认面板提交失败后焦点进入首个错误提示。

final result: passed

---

# Ticket 07 设计 QA

- QA 日期：2026-08-10
- 视觉方向：方案 1「现场账本」
- 原型：`http://127.0.0.1:4173/#/app/WL-DSP02?role=dispatch`
- 真实实现：`http://127.0.0.1:3011/sandbox/{sandboxId}?screen=WL-DSP02`
- 浏览器：Codex Desktop 内置浏览器，DPR 1
- 数据与时间：fresh PostgreSQL、真实同源 API、服务端身份、排期约束、不可变版本与私有附件存储

## 对照证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`
- same-input comparison：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/comparison-source-prototype-implementation.png`
- prototype desktop 1194 × 834：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-dispatch-desktop-1194x834.png`
- implementation desktop 1194 × 834：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-dispatch-desktop-1194x834.png`
- prototype mobile 390 × 844：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-engineer-mobile-390x844.png`
- implementation mobile 390 × 844：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-engineer-mobile-390x844.png`
- prototype attachments 360 × 800：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/prototype-attachments-mobile-360x800.png`
- implementation attachments 360 × 800：`.scratch/weilu-service-portfolio-rc/qa/ticket-07/implementation-attachments-mobile-360x800.png`

最终并排输入确认暖白画布、深墨正文、陶土主动作、细线账本分隔、紧凑标题和低圆角与批准方向一致。桌面调度将硬约束、候选工程师和排期事实放在同一决策面；移动工程师流把九项检查、草稿、证据与正式提交按现场操作顺序纵向组织。

## 结果

- WL-DSP02 以真实产品技能、安全资格、可用时段和站点访问冲突判断候选人；被阻断工程师显示逐项原因，服务端在提交时重新校验全部约束。
- WL-ENG03 在 390 × 844 完成九项检查、会话草稿保存与刷新恢复；初次提交形成不可变 V1「整改后复勘」。
- V1 提交后表单与附件均锁定，调度通过“安排复勘”创建下一任务；陈川上传真实 JPEG 后提交 V2「可安装」，WL-ENG04 同时保留 V1、V2、复勘原因和锁定证据。
- WL-G10 显示当前草稿与已提交证据的可见范围、上传进度、失败重试和锁定状态；360 × 800 下无页面级横向溢出。
- 系统明确说明只记录工程师现场结论，不自动完成电气设计或官方合规判定。
- 浏览器主路径使用真实 HTTP 与 PostgreSQL 完成排期、草稿恢复、V1、复勘、上传和 V2；控制台 error 0、warning 0。
- Prettier、ESLint、TypeScript、103 项全量测试和 Next.js 生产构建通过；Ticket 07 的 6 项集成测试覆盖候选硬约束、并发排期、当前工程师、草稿与版本、内容签名、配额、EXIF、PDF、跨对象/可见范围授权、幂等上传和清理。

## 修复迭代

1. [P1] 首版默认选中首个合格工程师，导致演示人物陈川没有当前任务。
   - 修复：陈川合格时优先作为界面默认候选；服务端仍对任何被选工程师执行全部硬约束。
   - 复核：调度后切换陈川可立即进入 WL-ENG03，其他候选仍可显式选择。
2. [P1] 首版在 V1 提交后仍显示上传与提交控件，而服务端正确要求先安排复勘。
   - 修复：已提交任务锁定整个检查与附件区，并在调度端提供“安排复勘”动作创建新草稿任务。
   - 复核：原件不可删改；复勘排期后新附件和 V2 提交成功。
3. [P2] 安全资格有效期最初直接显示 ISO 时间，现场扫描效率较低。
   - 修复：候选工程师资格统一格式化为本地日期，过期原因仍由服务端事实返回。
   - 复核：桌面候选账本可快速比较有效期、技能与时段。
4. [P1] 已提交字段虽被 `fieldset` 锁定，角色切换检测仍把后代控件误判为未保存草稿。
   - 修复：离开页面前的草稿检测忽略所有匹配 `:disabled` 的控件。
   - 复核：V1/V2 提交后可正常切换调度与工程师角色，草稿态仍保留离开提醒。
5. [P0] 双轴评审发现客户凭已知附件 ID 可直接下载标记为客户可见、但尚未提交的草稿证据。
   - 修复：直接读取与列表统一要求客户证据已绑定不可变版本；每次仍重新核验沙箱、客户成员关系、对象和可见范围。
   - 复核：客户管理员读取草稿附件返回 404，提交后读取同一附件成功；内部附件保持 404。
6. [P1] 转派后的旧工程师仍可经任务详情或附件直链读取旧任务。
   - 修复：任务详情、附件列表与附件下载统一限定 `assignment.is_current`。
   - 复核：测试先以陈川上传草稿，再转派郭宇；陈川保存、详情和直链读取分别返回 403/403/404。
7. [P1] 候选资格在读写两处重复，且可把没有演示提交身份的候选排入任务；不同任务并发时也缺少工程师级串行化。
   - 修复：抽取共享的阻断原因函数，在候选读取和提交复核使用同一规则；无提交身份成为阻断项，排期事务锁定工程师行后再重查冲突。
   - 复核：郭宇显示不可派遣；两个重叠任务并发安排陈川时仅一项成功，另一项以“已有排期冲突”拒绝。
8. [P2] 评审发现原型 V1 提交后仍可继续上传/提交，且正式与原型的粘性操作条使用了设计系统禁用的阴影与背景模糊。
   - 修复：原型提交后锁定清单、附件、更正和提交，提示等待调度复勘；两处操作条改为实色账本表面。
   - 复核：原型生产构建与 Sites 7/7 测试通过，正式实现的已提交锁定语义保持一致。

final result: passed

---

# Ticket 12 · 服务合同与设备权益 Design QA

## 比较目标

- Source visual truth: `/Users/why/code/fullstack-product-portfolio/weilu-service/product-ui/visual-targets/option-1-field-ledger.png`
- Implementation route: `http://127.0.0.1:3100/sandbox/1de6d4e7-228b-54df-b36b-bf1eb1244c25?screen=WL-CUS13`
- Implementation state: fresh v12 沙箱；客户管理员周岚；确定性服务合同 `SC-20260314-001` V1 已确认且当前有效；4 台设备为优先服务；设备质保与安装质保分别展示。
- Theme / timezone: light；`Asia/Shanghai`

## 尺寸与密度

| Artifact                |    CSS viewport | Pixel dimensions | DPR / normalization         |
| ----------------------- | --------------: | ---------------: | --------------------------- |
| Source visual truth     | source artboard |      1448 × 1086 | 原图，未缩放保存            |
| Desktop implementation  |     1440 × 1024 |      1440 × 1024 | DPR 1；CDP viewport capture |
| Mobile implementation A |       390 × 844 |        390 × 844 | DPR 1；CDP viewport capture |
| Mobile implementation B |       360 × 800 |        360 × 800 | DPR 1；CDP viewport capture |

Implementation evidence:

- `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-desktop-1440x1024.png`
- `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-mobile-390x844.png`
- `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-mobile-360x800.png`

Combined comparison evidence:

- `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-comparison-desktop.png`
- `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-comparison-mobile.png`

Desktop comparison normalizes both sides to 1086 px height on one canvas. Mobile focused comparison uses the source artboard's mobile panels and the 390 × 844 implementation on one canvas. The source mobile panels show a different business object, so the focused pass judges the approved visual language, hierarchy, density, navigation and responsive behavior rather than claiming pixel-for-pixel content identity.

## Full-view comparison

- Information architecture: passes. Both source and implementation use a fixed role navigation, compact top context, ledger-like dividers, a clear page responsibility and a dense primary record surface.
- Layout and spacing: passes. Desktop keeps a narrow version rail and a wide fact record; 18–30 px page rhythm, 1 px dividers and 4–6 px radii match the design system. No decorative card wall, gradient or unnecessary shadow was introduced.
- Typography: passes. Local Noto Sans SC/PingFang fallback, restrained heading scale, tabular dates, 11–14 px dense labels and clear title hierarchy match the field-ledger direction. No clipped essential text was observed at the three required viewports.
- Colors/tokens: passes. Canvas, surface, line, clay, warning and success states map to the approved tokens. Safety red was not repurposed as brand decoration.
- Image quality/assets: passes. No new raster illustration is required for this operational screen. The existing synthetic identity avatar remains sharp; visible icons use Phosphor consistently. No emoji, CSS art, handcrafted SVG or placeholder asset was introduced.
- Copy/content: passes. Service level, service calendar, SLA policy, contractual/effective period, device warranty and installation warranty are named separately. The cost-responsibility boundary is explicit and does not imply that priority service changes warranty coverage.

## Focused mobile comparison

- At 390 × 844 and 360 × 800 the desktop two-column ledger becomes a single ordered record without hiding status, contract version or the boundary between service and warranties.
- Bottom navigation remains fixed above the viewport edge, all visible targets meet the 44 px interaction target, and the active `服务合同与权益` item is both icon- and text-identified.
- The header, fact boundary, version selector and active contract remain readable without horizontal overflow or overlap.
- Long customer/site labels truncate only in the compact version row; the complete value remains visible in the selected contract detail.

## Interaction and accessibility evidence

- Browser-rendered deterministic baseline: a fresh v12 sandbox immediately exposes the 180-days-ago installation acceptance, 4 active devices and current V1 priority-service contract to sales and customer-admin identities.
- Browser-rendered sales workflow: selected a same-customer/same-site group containing 4 accepted active devices and submitted a proposal successfully; customer administrator confirmed the exact version and the page recomputed current entitlements.
- Early-termination form: defaults to “主管批准时立即生效”; submitting a blank reason focuses the reason input and renders the minimum-length error beside the field.
- Browser-rendered operator boundary: customer operator saw the same contract and device facts with an explicit read-only explanation and no confirmation action.
- Keyboard/focus: native labels are associated with selects, date-time inputs and checkboxes; `:focus-visible` remains a 3 px blue outline separate from business status colors.
- Console: no warning or error entries after desktop, 390 × 844 and 360 × 800 captures.

## Comparison history

### Pass 1 — blocked

- [P1] Customer-admin mobile navigation could not reach `WL-CUS13` from ordinary navigation because the shell rendered only the first five customer-admin items and the service-contract item was seventh.
- Evidence: `/Users/why/.codex/visualizations/2026/08/11/019fee68-ed0e-7d12-8cec-33af0b5efdd6/ticket12-mobile-390x844-pass1.png`
- Fix: moved `服务合同与权益` into the first three customer-admin navigation items in `components/demo/sandbox-shell.tsx`; desktop and mobile use the same canonical order.

### Pass 2 — passed

- Post-fix evidence: exact-size 390 × 844 and 360 × 800 captures show the active service-contract item in the fixed bottom navigation.
- The revised combined desktop and focused mobile comparisons contain no actionable P0/P1/P2 typography, spacing, color, imagery, copy, interaction or responsive findings.

### Pass 3 — passed after dual-axis review

- Restored Ticket 03–11 QA history and appended Ticket 12 instead of replacing the repository trace.
- Raised contract and entitlement status text to 12 px, replaced the nested `main` landmark with a labelled `section`, and verified the reason-field error is inline and focused.
- Restored the existing `WL-SUP08 · 设备与权益` navigation item without replacing its placeholder behavior, and added a dedicated `服务合同终止` queue to the existing `WL-SUP03 · 审批` workspace so the sales proposal has an executable supervisor decision path.
- Added “批准时立即生效 / 预约未来时点” termination modes and now displays both the original contractual end and any actual early end.
- Recreated a fresh PostgreSQL QA database from migrations, captured the three exact viewports again, rebuilt both combined comparisons, and observed zero console warning/error entries.

### Pass 4 — passed after supervisor workflow review

- Made the `WL-SUP03` termination queue distinguish unavailable data from a confirmed empty state and added an explicit retry path.
- Preserved successful approval locally even if the follow-up refresh fails; version conflicts now return 409 and refresh the latest queue facts.
- Scheduled termination approval that occurs after the requested instant takes effect at the approval instant, never retroactively; expired contracts are not shown as actionable approvals.
- Completed the three-tab ARIA relationship, roving tab stop and Arrow/Home/End keyboard behavior, and raised dense approval labels to 11 px.
- Projected an approved contract whose effective end has arrived as `已提前终止 · 标准服务` immediately, so the ledger status agrees with the date-derived device entitlements before the background status job runs.

## Findings

No actionable P0, P1 or P2 findings remain.

## Open questions

None.

## Implementation checklist

- [x] Desktop 1440 × 1024, customer-admin active-contract state
- [x] Mobile 390 × 844, same state
- [x] Mobile 360 × 800, same state
- [x] Service level / SLA separated from both warranty periods
- [x] Sales proposal and customer-admin confirmation tested in browser
- [x] Customer-operator read-only state tested in browser
- [x] Browser console checked
- [x] Combined source/implementation comparison inspected after the navigation fix
- [x] Fresh v12 deterministic service-contract history checked in the browser
- [x] Immediate-termination field validation and focus checked in the browser

## Follow-up polish

No P3 polish is required for ticket acceptance.

final result: passed

---

# Ticket 22 · 诊断与质保判定 Design QA

- QA 日期：2026-08-12
- 视觉方向：方案 1「现场账本」
- 已核验原型：`http://127.0.0.1:5173/#/app/WL-ENG09?role=engineer`、`http://127.0.0.1:5173/#/app/WL-SUP04?role=supervisor`
- 状态：第 3 台设备安全危险、停用待检；工程师待提交诊断 / 主管待记录质保归类；全部资料为合成数据。

## 对照目标与证据

- source visual truth：`product-ui/visual-targets/option-1-field-ledger.png`（1448 × 1086 px）
- 最终诊断桌面：`product-ui/prototype/qa/ticket-22-diagnosis-1440x1024.png`（CSS 1440 × 1024；光栅 1425 × 1013）
- 最终主管桌面：`product-ui/prototype/qa/ticket-22-warranty-1440x1024.png`（CSS / 光栅 1440 × 1024）
- 平板：`product-ui/prototype/qa/ticket-22-warranty-1024x768.png`（CSS 1024 × 768；光栅 1009 × 757）
- 移动诊断：`product-ui/prototype/qa/ticket-22-diagnosis-390x844.png`（CSS 390 × 844；光栅 375 × 812）
- 移动质保：`product-ui/prototype/qa/ticket-22-warranty-360x800.png` 与 `product-ui/prototype/qa/ticket-22-warranty-decision-360x800.png`（CSS 360 × 800；光栅 345 × 767）
- 同屏比较：`product-ui/prototype/qa/ticket-22-comparison-field-ledger-left-diagnosis-right-1440x1024.jpg`、`product-ui/prototype/qa/ticket-22-comparison-field-ledger-left-warranty-right-1440x1024.jpg`

两张同屏比较均将来源设计板中心裁切归一化为 1440 × 1024，再与同状态的浏览器实现并排；诊断截图的 1425 × 1013 内容区仅按 1.01 倍等比近似归一化，以排除内置浏览器边界差异。来源是跨端设计板而不是同一业务对象，故按台账结构、信息层级、间距、令牌和交互边界复核，而不作内容逐像素宣称。

## 全景与聚焦复核

- 桌面诊断把客户原始观察固定为左侧只读事实，将结论、原因、四项检查、证据和可见性置于独立工程记录；陶土选择态、矿物灰文字、1 px 暖灰分隔线、低圆角和暖白表面与来源方向一致。
- 桌面主管页保持队列、不可变工程事实、冻结质保快照三栏。设备质保四年、安装质保两年和服务等级被明确分隔；服务等级仅标注 SLA，不混入费用归类。
- 390 × 844 诊断首屏和 360 × 800 质保首屏均为单列责任顺序，文档 `scrollWidth` 分别为 375 / 345，小于 CSS 视口 390 / 360，无页面级横向溢出。窄屏理由框中的长文按词组换行，固定操作条仍保留两个可见动作。
- 重点区域已经在上述同屏对照中清晰可读；额外的 360 × 800 理由框焦点截图用于核验无线性截断、焦点环和审批选项的触达性，未另做脱离上下文的微观裁片。

## 必验保真面

- 字体与排版：紧凑中文标题、11–14 px 标签和正常正文层级清晰；长理由在移动端不横向裁切。
- 间距与布局：桌面使用固定角色侧栏、账本分栏和低圆角细边框；平板仍保留三列证据层级，手机转换为单列。
- 颜色与令牌：暖白、矿物灰、陶土主动作、危险红安全边界和浅绿检查账本均保持语义用途；没有装饰性渐变、阴影卡片墙或手写图形。
- 图像与图标：本次没有新增图片资产；可见图标继续使用既有 Phosphor 图标与真实头像，不以 CSS / SVG 占位替代来源资产。
- 文案与内容：原症状、未复现、故障原因、质保期、服务等级、主管判定和永久恢复均为独立事实；没有把“未复现”写成客户误报，也没有以费用归类暗示设备恢复。

## 交互与无障碍证据

- `未复现` 切换会移除故障原因选择，并显示“仍须完成全部安全与功能检查；不会降低严重度或恢复设备”。
- 工程师提交与主管记录均先进入确认面板；确认面板逐项说明原症状/安全历史保留、冻结权益、服务等级只影响 SLA，以及不会改变设备状态、SLA 或永久恢复。确认后分别显示不可变诊断记录和主管质保决定。
- 原生 `radio`、`checkbox`、`textarea` 具有关联标签；360 px 理由框被聚焦后有清晰焦点环，移动端动作和底部一级导航可见。
- 浏览器日志只有 Vite / React 的信息与调试条目，`error` 0、`warning` 0。

## 比较迭代历史

### Pass 1 — blocked

- [P1] `WL-ENG09` 的原型标题和主动作仍写成“诊断、操作与恢复测试 / 提交永久恢复”，会把本 ticket 的诊断事实与永久恢复混为同一操作。
- 修复：将原型元数据改为“故障诊断记录 / 提交不可变诊断”，并将副标题明确为症状、结论、原因、检查、证据与客户可见性。

### Pass 2 — passed

- 重新捕获上述桌面、平板、390 × 844 与 360 × 800 状态，并在同一比较输入中复核两张字段台账对照图。
- 未发现剩余可执行的 P0、P1 或 P2 视觉或信息层级问题。

## Findings

- 没有剩余可执行的 P0、P1 或 P2 差异。
- [P3] 来源设计板展示的是完整作品集入口、桌面调度和两张移动卡片，实际页面展示指定的诊断/质保工作台；这属于目标画布范围差异，已通过一致的台账令牌、密度与责任结构处理。

## Implementation checklist

- [x] WL-ENG09 原症状、诊断、原因、检查、证据和可见性分区
- [x] WL-SUP04 设备 / 安装质保期、服务等级、证据与费用归类分区
- [x] 1440 × 1024、1024 × 768、390 × 844、360 × 800 浏览器核验
- [x] 同屏来源 / 实现对照与移动焦点、长文换行检查
- [x] 未复现、工程师提交、主管确认和已记录状态走通
- [x] 浏览器控制台检查

final result: passed
