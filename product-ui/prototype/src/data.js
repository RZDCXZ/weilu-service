export const roleConfig = {
  sales: {
    label: "销售",
    person: "林夏",
    scope: "商业与交付关系",
    avatar: "/assets/avatars/lin-xia.jpg",
    prefix: "SAL",
    defaultScreen: "WL-SAL01",
  },
  dispatch: {
    label: "调度",
    person: "罗宁",
    scope: "服务请求与唯一责任",
    avatar: "/assets/avatars/luo-ning.jpg",
    prefix: "DSP",
    defaultScreen: "WL-DSP01",
  },
  engineer: {
    label: "工程师",
    person: "陈川",
    scope: "本人任务与现场证据",
    avatar: "/assets/avatars/chen-chuan.jpg",
    prefix: "ENG",
    defaultScreen: "WL-ENG01",
  },
  warehouse: {
    label: "仓库人员",
    person: "何平",
    scope: "备件数量与实物责任",
    avatar: "/assets/avatars/he-ping.jpg",
    prefix: "WHS",
    defaultScreen: "WL-WHS01",
  },
  supervisor: {
    label: "主管",
    person: "许峥",
    scope: "安全、例外、指标与审计",
    avatar: "/assets/avatars/xu-zheng.jpg",
    prefix: "SUP",
    defaultScreen: "WL-SUP01",
  },
  customerAdmin: {
    label: "客户管理员",
    person: "周岚",
    scope: "青城云栖里民宿",
    avatar: "/assets/avatars/zhou-lan.jpg",
    prefix: "CUS",
    defaultScreen: "WL-CUS01",
  },
  customerOperator: {
    label: "客户操作员",
    person: "唐唯",
    scope: "青城云栖里民宿 · 操作范围",
    avatar: "/assets/avatars/tang-wei.jpg",
    prefix: "CUS",
    defaultScreen: "WL-CUS01",
  },
  reviewer: {
    label: "独立复核主管",
    person: "顾言",
    scope: "质保争议与高风险复核",
    avatar: "/assets/avatars/gu-yan.jpg",
    prefix: "SUP",
    defaultScreen: "WL-SUP05",
  },
};

const define = (role, id, priority, title, summary, primary, type = "detail") => ({
  role,
  id,
  priority,
  title,
  summary,
  primary,
  type,
});

export const screenGroups = [
  {
    role: "global",
    label: "公开入口与共享容器",
    screens: [
      define("global", "WL-G00", "P0", "公开产品入口", "产品价值、事实链、主故事、角色与诚实边界", "选择演示模式", "landing"),
      define("global", "WL-G01", "P0", "演示模式选择", "完整与快速演示的时长、证据和同一数据基线", "创建演示沙箱", "choice"),
      define("global", "WL-G02", "P0", "沙箱初始化", "创建阶段、确定性合成数据与失败恢复", "进入演示", "process"),
      define("global", "WL-G03", "P0", "共享角色框架", "当前身份、导航、到期、刷新与演示边界", "切换身份", "shell"),
      define("global", "WL-G04", "P0", "主演示清单", "跨角色步骤、完成条件、证据与下一角色", "继续下一步", "journey"),
      define("global", "WL-G05", "P0", "角色切换", "人物、职责、数据范围与草稿保护", "切换角色", "command"),
      define("global", "WL-G06", "P0", "全局搜索", "在当前身份范围内搜索客户、站点、设备、请求与工单", "打开结果", "search"),
      define("global", "WL-G07", "P1", "通知中心", "安全、派工、SLA、备件和待确认事件", "打开业务对象", "list"),
      define("global", "WL-G08", "P0", "沙箱重置与到期", "重置影响、新代次、旧链接失效与到期恢复", "创建新代次", "command"),
      define("global", "WL-G09", "P0", "通用请求状态", "权限、冲突、重复命令、频率限制与服务故障", "安全重试", "states"),
      define("global", "WL-G10", "P1", "私有附件查看", "文件类型、可见范围、提交状态与更正关系", "下载 PDF", "evidence"),
      define("global", "WL-G11", "P1", "浏览器打印视图", "合同、安装验收与服务记录打印样式", "浏览器打印", "print"),
    ],
  },
  {
    role: "sales",
    label: "销售",
    screens: [
      define("sales", "WL-SAL01", "P0", "销售工作台", "待跟进线索、下一步到期、待确认合同与交付摘要", "进入最高优先待办", "dashboard"),
      define("sales", "WL-SAL02", "P1", "线索列表", "阶段、负责人、来源、下一步日期与相似项提示", "创建线索", "list"),
      define("sales", "WL-SAL03", "P0", "线索详情", "跟进、阶段历史、负责人、重复提示与关联结果", "记录本次跟进", "lead"),
      define("sales", "WL-SAL04", "P0", "线索转化", "关联客户、必要联系人、首个站点与冲突恢复", "原子转化", "form"),
      define("sales", "WL-SAL05", "P1", "客户列表", "客户类型、联系人、站点、合同与服务摘要", "打开客户", "list"),
      define("sales", "WL-SAL06", "P0", "客户详情", "联系人、站点、安装、设备、合同、服务与时间线", "新建安装合同", "customer"),
      define("sales", "WL-SAL07", "P1", "安装合同列表", "客户、站点、版本、金额、有效期与确认状态", "创建安装合同", "list"),
      define("sales", "WL-SAL08", "P0", "安装合同版本编辑", "引用勘察版本、型号数量、施工条目与总额", "发送新版本", "form"),
      define("sales", "WL-SAL09", "P0", "安装合同版本详情", "冻结内容、七日截止、客户决定与历史版本", "创建新版本", "contract"),
      define("sales", "WL-SAL10", "P1", "服务合同", "站点、覆盖设备、服务等级、有效期与版本关系", "提出续约", "detail"),
      define("sales", "WL-SAL11", "P1", "客户管理员邀请", "受邀人、客户、24 小时期限与邀请状态", "发送邀请", "form"),
      define("sales", "WL-SAL12", "P2", "资料更正提议", "原值、新值、原因与影响范围", "提交主管确认", "form"),
    ],
  },
  {
    role: "dispatch",
    label: "调度",
    screens: [
      define("dispatch", "WL-DSP01", "P0", "调度工作台", "安全请求、待分诊、待派工、邀请将过期与 SLA 风险", "进入安全请求", "dashboard"),
      define("dispatch", "WL-DSP02", "P1", "勘察与安装排期", "站点、项目、技能要求、时段与工程师冲突", "安排合格工程师", "schedule"),
      define("dispatch", "WL-DSP03", "P0", "服务请求队列", "严重度、优先级、服务等级、双 SLA 风险与状态", "进入分诊", "list"),
      define("dispatch", "WL-DSP04", "P0", "服务请求分诊详情", "客户症状、系统严重度、权益快照、双 SLA 与安全动作", "派工程师到场", "incident"),
      define("dispatch", "WL-DSP05", "P1", "工单列表", "工单状态、当前工程师、下次访问、结果与客户确认", "打开工单", "list"),
      define("dispatch", "WL-DSP06", "P0", "工单详情", "请求、SLA、派工历史、访问、备件、三维结果与时间线", "继续派工", "workorder"),
      define("dispatch", "WL-DSP07", "P0", "工程师候选与邀请", "技能、安全资格、工作时段、冲突与演示距离", "邀请陈川", "candidates"),
      define("dispatch", "WL-DSP08", "P0", "服务访问排期", "工程师、客户时间窗口、站点、访问目的与冲突", "创建访问", "schedule"),
      define("dispatch", "WL-DSP09", "P1", "转派流程", "当前责任、是否已开始、安全场景与历史", "提交转派", "command"),
      define("dispatch", "WL-DSP10", "P1", "协助报修", "客户设备、报告联系人、来源渠道与代录身份", "提交服务请求", "form"),
    ],
  },
  {
    role: "engineer",
    label: "工程师移动工作台",
    screens: [
      define("engineer", "WL-ENG01", "P0", "今日工作台", "待接受邀请、今日勘察/安装/访问、逾期草稿与安全提醒", "查看派工邀请", "dashboard"),
      define("engineer", "WL-ENG02", "P0", "派工邀请详情", "风险、设备、站点、技能匹配、时限与访问意图", "接受派工", "assignment"),
      define("engineer", "WL-ENG03", "P1", "勘察任务与清单", "授权、供电、容量、保护、线路、环境、消防与证据", "在线提交版本", "checklist"),
      define("engineer", "WL-ENG04", "P1", "勘察版本结果", "可安装/整改复勘/不可安装、证据与旧版本", "创建复勘版本", "detail"),
      define("engineer", "WL-ENG05", "P0", "安装任务", "合同范围、站点、计划设备与项目级检查", "开始安装", "checklist"),
      define("engineer", "WL-ENG06", "P0", "设备登记与安装测试", "唯一序列号、线路、保护、接地、上电与充电测试", "提交测试版本", "form"),
      define("engineer", "WL-ENG07", "P0", "工单与服务访问", "安全、SLA、客户症状、当前访问、备件与历史", "开始现场访问", "visit"),
      define("engineer", "WL-ENG08", "P0", "安全与物理隔离", "停用待检说明、隔离人/时间/方式、必检项与证据", "记录物理隔离", "isolation"),
      define("engineer", "WL-ENG09", "P0", "诊断、操作与恢复测试", "症状、诊断、原因、临时方案、功能与安全测试", "提交永久恢复", "diagnosis"),
      define("engineer", "WL-ENG10", "P0", "备件动作", "兼容 SKU、申请、替代件、保管量、使用与退回", "申请兼容备件", "parts"),
      define("engineer", "WL-ENG11", "P1", "服务记录与更正", "到离场、服务分钟、操作、附件与客户可见范围", "在线提交记录", "form"),
      define("engineer", "WL-ENG12", "P1", "我的备件保管", "已发放、已使用、待退回、待报损与关联工单", "进入核对动作", "list"),
      define("engineer", "WL-ENG13", "P1", "远程服务记录", "非安全症状、产品技能、指导步骤与客户反馈", "提交远程记录", "form"),
    ],
  },
  {
    role: "warehouse",
    label: "仓库人员",
    screens: [
      define("warehouse", "WL-WHS01", "P0", "仓库工作台", "待预留、待发放、待退回、隔离、滞留预留与低库存", "进入紧急申请", "dashboard"),
      define("warehouse", "WL-WHS02", "P0", "备件申请队列与详情", "工单、型号、SKU、完整数量、优先级与可用量", "完整预留", "list"),
      define("warehouse", "WL-WHS03", "P0", "预留与待采购", "在库、预留、可用、并发结果与替代关系", "完整预留 2 件", "inventory"),
      define("warehouse", "WL-WHS04", "P0", "备件发放", "预留、指定工程师、实物数量与责任转移", "确认发放", "inventory"),
      define("warehouse", "WL-WHS05", "P0", "退回验收", "申请量、实收 SKU/数量/状况与差异", "按实收转隔离", "inventory"),
      define("warehouse", "WL-WHS06", "P1", "隔离检查", "隔离量、检查证据、良好/损坏/遗失", "提交检查结果", "inventory"),
      define("warehouse", "WL-WHS07", "P1", "库存与 SKU 详情", "在库、预留、可用、工程师保管、隔离与阈值", "查看库存流水", "list"),
      define("warehouse", "WL-WHS08", "P1", "库存盘点", "SKU 锁定、账面量、实数、证据与差异", "提议补偿流水", "form"),
      define("warehouse", "WL-WHS09", "P1", "库存流水", "每次数量与责任变化、关联对象与幂等结果", "查看关联对象", "list"),
      define("warehouse", "WL-WHS10", "P2", "备件目录与规则", "SKU、兼容型号、预批准替代与补货阈值", "维护目录", "list"),
    ],
  },
  {
    role: "supervisor",
    label: "主管",
    screens: [
      define("supervisor", "WL-SUP01", "P0", "主管工作台", "安全事件、SLA 超时、跨流程异常、待审批与独立复核", "进入最高风险对象", "dashboard"),
      define("supervisor", "WL-SUP02", "P0", "安全与 SLA 监督", "严重度、设备状态、双 SLA、暂停、预警、超时与责任", "下钻当前事件", "supervision"),
      define("supervisor", "WL-SUP03", "P0", "审批队列", "安装变更、质保、库存改配、报损、盘点差异与资料更正", "打开审批", "list"),
      define("supervisor", "WL-SUP04", "P0", "质保判定", "权益快照、有效期、诊断、原因与证据", "判定设备质保", "approval"),
      define("supervisor", "WL-SUP05", "P1", "质保争议独立复核", "原判定、客户理由、新证据与身份分离", "形成复核记录", "approval"),
      define("supervisor", "WL-SUP06", "P1", "工单监督与例外", "转派、取消安全处置、行政关闭与未核对备件", "执行受控动作", "command"),
      define("supervisor", "WL-SUP07", "P1", "库存例外审批", "原子改配、报损、差异、人工调整与提议人", "批准或拒绝", "approval"),
      define("supervisor", "WL-SUP08", "P1", "设备与站点治理", "设备责任、退役前置、资料更正与站点停用", "提交治理命令", "detail"),
      define("supervisor", "WL-SUP09", "P1", "工程师能力与时段", "产品技能、安全资格有效期、工作时段与不可用例外", "维护能力记录", "list"),
      define("supervisor", "WL-SUP10", "P0", "运营指标", "七类指标、口径、范围、更新时间与进行中样本", "下钻构成记录", "metrics"),
      define("supervisor", "WL-SUP11", "P0", "指标下钻", "分子/分母、排除原因与关联业务对象", "打开构成对象", "list"),
      define("supervisor", "WL-SUP12", "P0", "内部审计", "操作者、当时角色、对象、动作、差异、原因与幂等键", "查看审计详情", "audit"),
      define("supervisor", "WL-SUP13", "P1", "CSV 导出", "工单、SLA、库存流水、审计与当前筛选", "生成 CSV", "command"),
      define("supervisor", "WL-SUP14", "P2", "只读政策", "服务等级、SLA 矩阵、日历版本、分类、角色与型号", "查看政策版本", "detail"),
    ],
  },
  {
    role: "customer",
    label: "客户门户",
    screens: [
      define("customer", "WL-CUS01", "P0", "客户概览", "设备状态、进行中服务、待确认事项与近期时间线", "进入当前待办", "dashboard"),
      define("customer", "WL-CUS02", "P0", "站点与设备", "全部站点、设备、状态、服务等级与活跃请求", "打开设备", "list"),
      define("customer", "WL-CUS03", "P0", "设备详情", "型号、序列号、站点、质保、服务合同与当前请求", "提交服务请求", "device"),
      define("customer", "WL-CUS04", "P0", "提交服务请求", "设备、结构化症状、说明、附件与安全提示", "提交安全服务请求", "request"),
      define("customer", "WL-CUS05", "P0", "服务请求详情", "请求/设备/工单状态、双 SLA、权益、当前动作与客户时间线", "联系服务团队", "customerRequest"),
      define("customer", "WL-CUS06", "P1", "客户补充与取消", "新症状、说明、证据、取消原因与业务后果", "追加补充", "form"),
      define("customer", "WL-CUS07", "P0", "临时方案确认", "方案内容、安全边界、恢复时限影响与工单继续", "接受临时方案", "confirmation"),
      define("customer", "WL-CUS08", "P1", "远程解决确认", "远程步骤、反馈与非安全适用范围", "确认恢复", "confirmation"),
      define("customer", "WL-CUS09", "P0", "付费维修方案", "诊断、范围、备件、工时、报价与 72 小时截止", "确认维修方案", "confirmation"),
      define("customer", "WL-CUS10", "P0", "服务验收与重开", "永久恢复证据、服务范围、客户意见与七日重开", "接受服务结果", "confirmation"),
      define("customer", "WL-CUS11", "P1", "客户时间线", "客户可见业务事实、版本、更正与确认", "打开关联对象", "timeline"),
      define("customer", "WL-CUS12", "P0", "安装验收", "四台设备测试、整改、范围与所有权/质保后果", "确认整体验收", "confirmation"),
      define("customer", "WL-CUS13", "P1", "合同与验收资料", "安装合同、服务合同、安装验收与服务记录", "浏览器打印", "list"),
      define("customer", "WL-CUS14", "P1", "客户成员", "管理员与操作员、邀请状态和最后管理员保护", "邀请客户成员", "list"),
    ],
  },
];

export const screens = screenGroups.flatMap((group) => group.screens);
export const screensById = Object.fromEntries(screens.map((screen) => [screen.id, screen]));

export const roleNavigation = {
  sales: ["WL-SAL01", "WL-SAL02", "WL-SAL05", "WL-SAL07", "WL-SAL10", "WL-SAL06"],
  dispatch: ["WL-DSP01", "WL-DSP03", "WL-DSP05", "WL-DSP02", "WL-DSP08"],
  engineer: ["WL-ENG01", "WL-ENG02", "WL-ENG03", "WL-ENG05", "WL-ENG07", "WL-ENG12"],
  warehouse: ["WL-WHS01", "WL-WHS02", "WL-WHS07", "WL-WHS04", "WL-WHS08"],
  supervisor: ["WL-SUP01", "WL-SUP02", "WL-SUP03", "WL-SUP10", "WL-SUP08", "WL-SUP09", "WL-SUP12"],
  reviewer: ["WL-SUP05", "WL-SUP12"],
  customerAdmin: ["WL-CUS01", "WL-CUS02", "WL-CUS05", "WL-CUS13", "WL-CUS14"],
  customerOperator: ["WL-CUS01", "WL-CUS02", "WL-CUS05", "WL-CUS13"],
};

export const fullJourney = [
  { id: "WL-SAL03", role: "sales", label: "线索与客户", evidence: "原线索保留并标为已转化" },
  { id: "WL-ENG04", role: "engineer", label: "勘察版本", evidence: "已提交版本不可编辑" },
  { id: "WL-SAL09", role: "sales", label: "合同与安装", evidence: "合同引用确切勘察版本" },
  { id: "WL-CUS12", role: "customerAdmin", label: "安装验收", evidence: "所有权与质保从验收起算" },
  { id: "WL-CUS04", role: "customerAdmin", label: "当前安全故障", evidence: "安全指引与双 SLA 同时可见" },
  { id: "WL-DSP04", role: "dispatch", label: "跨角色履约", evidence: "同一请求与工单持续推进" },
  { id: "WL-SUP12", role: "supervisor", label: "验收与证明", evidence: "客户事实与内部审计分层" },
];

export const quickJourney = [
  { id: "WL-CUS04", role: "customerAdmin", label: "提交焦味报修", evidence: "停用待检与安全指引" },
  { id: "WL-DSP04", role: "dispatch", label: "响应并分诊", evidence: "安全危险不可降级" },
  { id: "WL-DSP07", role: "dispatch", label: "邀请合格工程师", evidence: "技能、资格、时段、冲突全通过" },
  { id: "WL-ENG02", role: "engineer", label: "接受派工", evidence: "唯一责任转移" },
  { id: "WL-ENG08", role: "engineer", label: "物理隔离", evidence: "隔离人、时间、方式与证据" },
  { id: "WL-CUS07", role: "customerAdmin", label: "确认临时方案", evidence: "恢复时限停止，工单保持开放" },
  { id: "WL-SUP04", role: "supervisor", label: "质保判定", evidence: "接触器制造缺陷 · 设备质保" },
  { id: "WL-WHS03", role: "warehouse", label: "完整预留", evidence: "兼容接触器完整预留 2 件" },
  { id: "WL-WHS04", role: "warehouse", label: "发放备件", evidence: "责任转移至陈川" },
  { id: "WL-ENG09", role: "engineer", label: "永久恢复", evidence: "功能与安全测试完成" },
  { id: "WL-CUS10", role: "customerAdmin", label: "服务验收", evidence: "客户明确接受服务结果" },
  { id: "WL-SUP12", role: "supervisor", label: "审计证明", evidence: "命令、事实与审计原子记录" },
];

export const incidentTimeline = [
  { time: "09:20", title: "客户发现", detail: "充电中闻到焦味，随后停止充电。", actor: "周岚 / 客户管理员", tone: "danger" },
  { time: "09:26", title: "请求已受理", detail: "系统确定为安全危险，并冻结服务权益快照。", actor: "服务端规则", tone: "danger" },
  { time: "09:31", title: "首次响应", detail: "罗宁确认风险，设备进入停用待检。", actor: "罗宁 / 调度", tone: "accent" },
  { time: "09:36", title: "创建紧急工单", detail: "WO-20260809-003 等待合格工程师接受。", actor: "服务端规则", tone: "neutral" },
];

export const stateDimensions = [
  { label: "设备状态", value: "停用待检", note: "不代表远程断电", tone: "danger" },
  { label: "请求状态", value: "已受理", note: "09:26", tone: "neutral" },
  { label: "工单状态", value: "待派工", note: "WO-20260809-003", tone: "warning" },
  { label: "履约结果", value: "—", note: "尚未开始", tone: "neutral" },
  { label: "客户确认", value: "待确认", note: "尚未开始", tone: "neutral" },
];

export const evidenceAssets = [
  { src: "/assets/evidence/upstream-breaker-off.jpg", title: "上游断路器已断开", meta: "陈川 · 10:08 · 内部与客户可见" },
  { src: "/assets/evidence/loto-lock-tag.jpg", title: "已上锁挂牌（LOTO）", meta: "陈川 · 10:12 · 内部与客户可见" },
  { src: "/assets/evidence/contactor-defect.jpg", title: "接触器端子异常", meta: "陈川 · 13:44 · 仅内部" },
  { src: "/assets/evidence/safety-meter-test.jpg", title: "更换后安全测试", meta: "陈川 · 次日 14:18 · 客户可见" },
  { src: "/assets/evidence/quarantined-contactor.jpg", title: "拆下件已转隔离", meta: "何平 · 次日 15:02 · 仅内部" },
];

export const taskRows = {
  sales: [
    { level: "今天", title: "青城云栖里 · 服务合同续约待跟进", meta: "周岚 · 17:00 前", state: "待跟进" },
    { level: "2 天", title: "锦澜公寓 · 安装合同版本待客户确认", meta: "¥46,200 · V3", state: "待确认" },
    { level: "本周", title: "3 条线索缺少下一步日期", meta: "负责人：林夏", state: "需补充" },
  ],
  dispatch: [
    { level: "安全危险", title: "青城云栖里 · 第 3 台设备焦味", meta: "响应剩余 08:24 · SR-20260809-003", state: "待派工" },
    { level: "SLA 82%", title: "麓山茶舍 · 完全不可用", meta: "恢复剩余 02:18:40", state: "工程师在途" },
    { level: "邀请 01:12", title: "北岸书屋 · 派工邀请将过期", meta: "候选：魏清", state: "待接受" },
  ],
  engineer: [
    { level: "剩余 03:42", title: "青城云栖里 · 安全服务邀请", meta: "焦味并停止充电 · 演示距离 5.8 km", state: "待接受" },
    { level: "14:00", title: "锦澜公寓 · 安装测试", meta: "4 台 MC-AC7", state: "今日" },
    { level: "草稿", title: "麓山茶舍 · 服务记录", meta: "恢复于 08:52", state: "待提交" },
  ],
  warehouse: [
    { level: "紧急", title: "接触器 MC-C20 · 申请 2 件", meta: "WO-20260809-003 · 可用 6", state: "待预留" },
    { level: "今天", title: "防水接头 MC-G04 · 已预留 4 件", meta: "工程师：陈川", state: "待发放" },
    { level: "48h+", title: "漏电保护模块 MC-R11 · 滞留预留", meta: "申请量 1 · 可用 2", state: "需核对" },
  ],
  supervisor: [
    { level: "安全危险", title: "青城云栖里 · 第 3 台设备", meta: "响应达标 · 恢复计时中", state: "监督中" },
    { level: "超时", title: "栖湖营地 · 恢复 SLA 已超时", meta: "库存延误不暂停 SLA", state: "需干预" },
    { level: "独立复核", title: "锦澜公寓 · 质保争议", meta: "原判定人：许峥", state: "顾言待复核" },
  ],
  customerAdmin: [
    { level: "安全", title: "第 3 台设备 · 焦味并停止充电", meta: "设备停用待检 · 工程师将到场", state: "进行中" },
    { level: "待确认", title: "其他三台继续服务临时方案", meta: "不会恢复第 3 台设备", state: "待决定" },
    { level: "本月", title: "服务合同将在 24 天后到期", meta: "优先服务 · 4 台设备", state: "待续约" },
  ],
  customerOperator: [
    { level: "安全", title: "第 3 台设备 · 焦味并停止充电", meta: "设备停用待检 · 工程师将到场", state: "进行中" },
    { level: "可执行", title: "补充现场观察或上传合成证据", meta: "SR-20260809-003", state: "可补充" },
  ],
};

export const candidates = [
  { name: "陈川", avatar: "/assets/avatars/chen-chuan.jpg", skill: "MC-AC7 · 已验证", safety: "高压安全资格 · 2027-03", schedule: "无冲突 · 10:20 可到", distance: "演示距离 5.8 km", match: "全部硬约束通过", selected: true },
  { name: "蒋舟", avatar: "/assets/avatars/gu-yan.jpg", skill: "MC-AC7 · 已验证", safety: "高压安全资格 · 2026-12", schedule: "11:30 前有安装任务", distance: "演示距离 3.2 km", match: "时段冲突", selected: false },
  { name: "黎源", avatar: "/assets/avatars/tang-wei.jpg", skill: "MC-AC7 · 待复核", safety: "资格已于 2026-07 到期", schedule: "当前空闲", distance: "演示距离 2.7 km", match: "安全资格不通过", selected: false },
];

export const metrics = [
  { label: "首次响应达标率", value: "93.3%", detail: "28 / 30 个已受理请求", change: "+1.8%" },
  { label: "永久恢复达标率", value: "86.4%", detail: "19 / 22 个有恢复目标工单", change: "-2.1%" },
  { label: "首次访问恢复率", value: "68.2%", detail: "15 / 22 张已到场工单", change: "+4.5%" },
  { label: "安全事件处理中", value: "2", detail: "含 1 个当前沙箱主演示事件", change: "进行中" },
  { label: "库存核对完成率", value: "95.5%", detail: "21 / 22 张终结工单", change: "+0.7%" },
  { label: "客户验收接受率", value: "88.9%", detail: "16 / 18 个已决定结果", change: "稳定" },
  { label: "待独立复核", value: "1", detail: "质保争议 · 顾言", change: "需处理" },
];

export const auditRows = [
  { time: "2026-08-09 09:26:12", actor: "周岚", role: "客户管理员", action: "提交服务请求", object: "SR-20260809-003", reason: "焦味并停止充电", key: "cmd_7V4…K2" },
  { time: "2026-08-09 09:26:12", actor: "服务端", role: "系统规则", action: "冻结权益快照", object: "ENT-20260809-003", reason: "受理服务请求", key: "cmd_7V4…K2" },
  { time: "2026-08-09 09:31:06", actor: "罗宁", role: "调度", action: "确认首次响应", object: "SR-20260809-003", reason: "已联系客户并说明安全边界", key: "cmd_T21…M8" },
  { time: "2026-08-09 09:36:20", actor: "罗宁", role: "调度", action: "创建紧急工单", object: "WO-20260809-003", reason: "需现场物理隔离", key: "cmd_3BN…R4" },
  { time: "2026-08-09 10:12:44", actor: "陈川", role: "工程师", action: "记录物理隔离", object: "VIS-20260809-008", reason: "上游断路器断开并上锁挂牌", key: "cmd_Q14…C9" },
];

export const inventoryQuantities = [
  { label: "在库", value: 8, note: "仓库实物" },
  { label: "已预留", value: 2, note: "本工单 2" },
  { label: "可用", value: 6, note: "在库 − 预留" },
  { label: "工程师保管", value: 1, note: "陈川 1" },
  { label: "隔离", value: 1, note: "待检查 1" },
];
