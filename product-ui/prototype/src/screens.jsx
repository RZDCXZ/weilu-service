import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  Bell,
  Buildings,
  CalendarBlank,
  CaretRight,
  ChartBar,
  Check,
  CheckCircle,
  ClipboardText,
  Clock,
  Copy,
  DeviceMobile,
  DownloadSimple,
  FileArrowDown,
  FilePdf,
  FileText,
  FloppyDisk,
  Funnel,
  Gauge,
  HardDrives,
  Info,
  Lightning,
  ListChecks,
  LockKey,
  MagnifyingGlass,
  MapPin,
  Package,
  Paperclip,
  Printer,
  SealCheck,
  ShieldCheck,
  ShieldWarning,
  SpinnerGap,
  Storefront,
  UserCircle,
  UserSwitch,
  UsersThree,
  UploadSimple,
  Trash,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  auditRows,
  candidates,
  evidenceAssets,
  fullJourney,
  incidentTimeline,
  inventoryQuantities,
  metrics,
  quickJourney,
  roleConfig,
  screenGroups,
  screensById,
  stateDimensions,
  taskRows,
} from "./data.js";
import {
  Avatar,
  Button,
  EmptyState,
  EvidenceGallery,
  FactChain,
  LoadingPanel,
  PageHeader,
  PortfolioBanner,
  PriorityBadge,
  SafetyBanner,
  SlaPair,
  StateDimensions,
  Timeline,
} from "./components.jsx";
import { InstallationContractPrototype } from "./contract-prototype.jsx";
import { InstallationProjectPrototype } from "./installation-prototype.jsx";

const businessRecords = [
  { id: "SR-20260809-003", title: "青城云栖里民宿 · 第 3 台设备", type: "安全服务请求", owner: "罗宁", deadline: "响应剩余 06:42", state: "待派工", tone: "danger" },
  { id: "WO-20260808-021", title: "麓山茶舍 · 第 1 台设备", type: "工单", owner: "陈川", deadline: "恢复剩余 02:18", state: "工程师在途", tone: "warning" },
  { id: "SR-20260808-028", title: "北岸书屋 · 第 2 台设备", type: "功能降级", owner: "罗宁", deadline: "响应达标", state: "远程处理中", tone: "success" },
  { id: "WO-20260807-019", title: "栖湖营地 · 第 4 台设备", type: "完全不可用", owner: "魏清", deadline: "已超时 01:42", state: "等待备件", tone: "danger" },
  { id: "SR-20260806-025", title: "锦澜公寓 · 第 6 台设备", type: "咨询维护", owner: "罗宁", deadline: "无恢复目标", state: "客户已验收", tone: "neutral" },
];

const customerTimeline = [
  { time: "09:20", title: "你报告了焦味并停止充电", detail: "第 3 台设备已停止使用。", visibility: "客户可见", tone: "danger" },
  { time: "09:26", title: "服务请求已受理", detail: "我们已按安全危险启动响应与恢复时限。", visibility: "客户可见", tone: "danger" },
  { time: "09:31", title: "服务团队已响应", detail: "请继续保持设备停用，等待工程师到场。", visibility: "客户可见", tone: "accent" },
  { time: "09:36", title: "正在安排现场工程师", detail: "工单 WO-20260809-003 保持进行中。", visibility: "客户可见", tone: "neutral" },
];

export function PublicLanding({ onChooseMode, onOpenCatalog }) {
  return (
    <main className="public-page">
      <PortfolioBanner />
      <header className="public-header">
        <button className="wordmark" type="button"><span>维履</span><small>Weilu Service</small></button>
        <nav aria-label="公开入口导航">
          <a href="#fact-chain">事实链</a>
          <a href="#roles">角色</a>
          <a href="#evidence">可验证证据</a>
          <button type="button" onClick={onOpenCatalog}>设计覆盖</button>
        </nav>
      </header>

      <section className="hero">
        <img className="hero__illustration" src="/assets/illustrations/field-ledger-hero.jpg" alt="壁挂式交流充电设备现场安装线稿" />
        <div className="hero__copy">
          <span className="eyebrow">成都区域充电设施服务 · 公开作品集 RC</span>
          <h1>从安装需求到设备售后，<br />连接每一次承诺、现场动作和客户确认。</h1>
          <p>维履把线索、勘察、安装、设备权益、SLA、现场履约和备件责任连接成一条可操作、可核对、可审计的事实链。</p>
          <div className="hero__actions">
            <Button icon={ArrowRight} onClick={() => onChooseMode("full")}>完整演示 <small>15–20 分钟</small></Button>
            <Button variant="secondary" icon={ArrowRight} onClick={() => onChooseMode("quick")}>快速售后 <small>5–7 分钟</small></Button>
          </div>
          <div className="hero__assurance"><ShieldCheck size={18} weight="duotone" /><span>无需注册 · 独立沙箱存活 24 小时 · 所有主体与文件均为合成数据</span></div>
        </div>
        <aside className="hero-story">
          <span className="eyebrow">主演示故事</span>
          <div className="hero-story__top"><PriorityBadge tone="danger">安全危险</PriorityBadge><small>SR-20260809-003</small></div>
          <h2>青城云栖里民宿</h2>
          <p>四台 MC-AC7 设备中的第 3 台出现焦味并停止充电。</p>
          <dl><div><dt>诊断</dt><dd>接触器制造缺陷</dd></div><div><dt>责任</dt><dd>设备质保</dd></div><div><dt>履约</dt><dd>两次服务访问</dd></div></dl>
          <div className="hero-story__safety"><Warning size={18} weight="fill" />停用待检，不代表远程断电</div>
        </aside>
      </section>

      <section className="public-section fact-chain-section" id="fact-chain">
        <div className="section-intro"><span className="eyebrow">一条事实链，而不是一组孤立模块</span><h2>从承诺到证据，每一步都能回看来源与后果。</h2><p>同一业务对象跨角色保持一致编号、状态和时间线；客户事实与内部审计各自完整。</p></div>
        <FactChain />
      </section>

      <section className="public-section public-story-grid">
        <div>
          <span className="eyebrow">快速售后 · 核心复杂度</span>
          <h2>安全先于效率，状态不被压成一个“已关闭”。</h2>
          <p>设备状态、服务请求、工单、履约结果和客户确认分开表达；响应与恢复 SLA 从受理时同时起算。</p>
        </div>
        <StateDimensions />
        <SlaPair compact />
      </section>

      <section className="public-section roles-section" id="roles">
        <div className="section-intro"><span className="eyebrow">服务端签发身份</span><h2>切换角色，看到同一事实在不同职责下的真实视图。</h2><p>导航只显示当前职责；对象级动作仍由服务端授权，不是前端权限预览。</p></div>
        <div className="role-cards">
          {Object.entries(roleConfig).slice(0, 6).map(([role, config]) => (
            <article key={role}><Avatar role={role} size="lg" /><div><h3>{config.person}</h3><strong>{config.label}</strong><p>{config.scope}</p></div></article>
          ))}
        </div>
      </section>

      <section className="public-section evidence-section" id="evidence">
        <div className="section-intro"><span className="eyebrow">可验证证据</span><h2>不靠演示开关，靠业务事实证明。</h2></div>
        <div className="evidence-principles">
          {[
            [ShieldCheck, "对象级授权", "切换身份后重新验证对象与命令权限。"],
            [Clock, "双 SLA", "目标、日历、暂停、预警和超时都可下钻。"],
            [FileText, "不可变版本", "提交后通过版本与更正表达，不静默覆盖。"],
            [Package, "库存事务", "预留、发放、保管、隔离与补偿流水守恒。"],
            [ListChecks, "内部审计", "操作者、角色、差异、原因与幂等键完整。"],
          ].map(([Icon, title, text]) => <article key={title}><Icon size={25} weight="duotone" /><h3>{title}</h3><p>{text}</p></article>)}
        </div>
      </section>

      <section className="public-boundary">
        <div><span className="eyebrow">诚实边界</span><h2>真实规则，不是真实客户资料。</h2></div>
        <ul><li>公开作品集 RC，非生产用途</li><li>所有人物、地址、设备、距离与文件均为合成数据</li><li>不提供地图、遥测、远程控制、支付或电子签章</li><li>业务确认不具有电子签名法律效果</li></ul>
        <Button icon={ArrowRight} onClick={() => onChooseMode("quick")}>创建 24 小时演示沙箱</Button>
      </section>
      <footer className="public-footer"><span>维履 · Weilu Service</span><span>公开作品集 RC · 2026-08-09</span></footer>
    </main>
  );
}

export function ModeSelection({ selectedMode = "quick", onSelect, onBack }) {
  return (
    <main className="mode-page">
      <PortfolioBanner compact />
      <button type="button" className="wordmark wordmark--center"><span>维履</span><small>Weilu Service</small></button>
      <section className="mode-page__intro"><span className="eyebrow">选择演示入口</span><h1>同一份确定性数据，两条理解路径。</h1><p>模式只决定导览入口，不改变数据基线和普通业务能力。</p></section>
      <div className="mode-grid">
        <button type="button" className={`mode-card ${selectedMode === "full" ? "is-selected" : ""}`} onClick={() => onSelect("full")}>
          <div className="mode-card__icon"><Buildings size={30} weight="duotone" /></div><span className="eyebrow">15–20 分钟</span><h2>完整演示</h2><p>先查看从线索、勘察到安装验收的不可变历史，再推进当前售后。</p>
          <ol><li><CheckCircle />跨角色事实链</li><li><CheckCircle />合同与版本证据</li><li><CheckCircle />完整安全售后流程</li><li><CheckCircle />指标与内部审计</li></ol>
          <span className="mode-card__cta">选择完整演示 <ArrowRight /></span>
        </button>
        <button type="button" className={`mode-card ${selectedMode === "quick" ? "is-selected" : ""}`} onClick={() => onSelect("quick")}>
          <div className="mode-card__icon"><Lightning size={30} weight="duotone" /></div><span className="eyebrow">5–7 分钟</span><h2>快速售后</h2><p>直接定位第 3 台设备焦味故障，验证安全、SLA、派工、备件和验收。</p>
          <ol><li><CheckCircle />安全危险不可降级</li><li><CheckCircle />响应与恢复双 SLA</li><li><CheckCircle />两次现场访问</li><li><CheckCircle />客户确认与审计</li></ol>
          <span className="mode-card__cta">选择快速售后 <ArrowRight /></span>
        </button>
      </div>
      <div className="mode-page__actions"><Button variant="ghost" onClick={onBack}>返回公开入口</Button><Button icon={ArrowRight} onClick={() => onSelect(selectedMode, true)}>继续创建沙箱</Button></div>
    </main>
  );
}

export function SandboxInit({ mode = "quick", resetting = false, onReady, onBack }) {
  const [stage, setStage] = useState(0);
  const [creationState, setCreationState] = useState("processing");
  const stages = ["签发独立沙箱", "生成确定性业务历史", "建立角色身份与对象权限", "校验演示事实链"];
  useEffect(() => {
    if (creationState !== "processing") return undefined;
    const timer = window.setInterval(() => setStage((value) => Math.min(value + 1, stages.length)), 650);
    return () => window.clearInterval(timer);
  }, [creationState]);
  useEffect(() => {
    if (stage === stages.length && creationState === "processing") setCreationState("ready");
  }, [creationState, stage]);
  const retry = () => {
    setStage(0);
    setCreationState("processing");
  };
  return (
    <main className="init-page">
      <PortfolioBanner compact />
      <section className="init-card">
        <span className="eyebrow">{mode === "full" ? "完整演示" : "快速售后"} · {resetting ? "新沙箱代次" : "独立沙箱"}</span>
        <h1>{creationState === "failure" ? "沙箱创建失败" : creationState === "ready" ? "演示沙箱已就绪" : resetting ? "正在原子创建新代次" : "正在准备演示事实链"}</h1>
        <p>沙箱从创建起固定存活 24 小时，不因访问续期。两种模式使用同一份确定性合成数据，只改变推荐入口。</p>
        <ol className="init-stages">{stages.map((label, index) => <li key={label} className={creationState === "failure" ? "" : stage > index ? "is-done" : stage === index ? "is-current" : ""}><span>{creationState !== "failure" && stage > index ? <Check /> : index + 1}</span><strong>{label}</strong><small>{creationState === "failure" ? "未提交" : stage > index ? "完成" : stage === index ? "处理中" : "等待"}</small></li>)}</ol>
        {creationState === "failure" ? <div className="init-failure" role="alert"><Warning size={21} weight="duotone" /><span><strong>未签发新代次，不显示部分成功</strong><small>关联编号 WL-INIT-02F4 · {resetting ? "原代次仍保持可用。" : "可以安全重试创建。"}</small></span></div> : <div className="init-card__note"><ShieldCheck size={19} /><span>创建失败时保留重试入口与关联编号，不会用空壳页面伪装成功。</span><button type="button" onClick={() => setCreationState("failure")}>预览失败恢复</button></div>}
        <div className="init-card__actions"><Button variant="ghost" onClick={onBack}>{resetting ? "返回模式选择" : "返回选择"}</Button>{creationState === "failure" ? <Button icon={ArrowRight} onClick={retry}>安全重试创建</Button> : <Button disabled={creationState !== "ready"} icon={ArrowRight} onClick={onReady}>进入演示</Button>}</div>
      </section>
    </main>
  );
}

export function DesignCatalog({ onOpenScreen, onBack }) {
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("全部");
  const visibleGroups = useMemo(() => screenGroups.map((group) => ({
    ...group,
    screens: group.screens.filter((screen) => (priority === "全部" || screen.priority === priority) && `${screen.id}${screen.title}${screen.summary}`.toLowerCase().includes(query.toLowerCase())),
  })).filter((group) => group.screens.length), [priority, query]);
  return (
    <main className="catalog-page">
      <PortfolioBanner compact />
      <header className="catalog-header"><div><span className="eyebrow">设计交付覆盖</span><h1>维履页面地图</h1><p>全部 P0/P1 页面使用高保真模式；P2 复用同一详情、表单与列表模式。</p></div><Button variant="secondary" onClick={onBack}>返回产品入口</Button></header>
      <div className="catalog-toolbar"><label><MagnifyingGlass size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索页面 ID 或名称" /></label><div>{["全部", "P0", "P1", "P2"].map((item) => <button type="button" className={priority === item ? "is-active" : ""} key={item} onClick={() => setPriority(item)}>{item}</button>)}</div><span>{visibleGroups.reduce((sum, group) => sum + group.screens.length, 0)} 个页面/容器</span></div>
      <div className="catalog-groups">{visibleGroups.map((group) => <section key={group.label}><header><h2>{group.label}</h2><span>{group.screens.length} 个页面</span></header><div className="catalog-grid">{group.screens.map((screen) => <button type="button" key={screen.id} onClick={() => onOpenScreen(screen.id)}><span className="catalog-card__meta"><b>{screen.id}</b><PriorityBadge tone={screen.priority === "P0" ? "accent" : "neutral"}>{screen.priority}</PriorityBadge></span><strong>{screen.title}</strong><p>{screen.summary}</p><span className="catalog-card__action">打开设计稿 <ArrowRight /></span></button>)}</div></section>)}</div>
    </main>
  );
}

function SectionHeading({ eyebrow, title, action }) {
  return <div className="section-heading section-heading--inline"><div>{eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}<h3>{title}</h3></div>{action}</div>;
}

function RoleDashboard({ screen, role, actions }) {
  const records = taskRows[role] ?? taskRows.dispatch;
  const config = roleConfig[role] ?? roleConfig.dispatch;
  const nextMap = { sales: "WL-SAL03", dispatch: "WL-DSP04", engineer: "WL-ENG02", warehouse: "WL-WHS03", supervisor: "WL-SUP02", customerAdmin: "WL-CUS05", customerOperator: "WL-CUS05", reviewer: "WL-SUP05" };
  return (
    <div className="screen-content dashboard-screen">
      <PageHeader screen={screen} eyebrow={`2026 年 8 月 9 日 · ${config.person} / ${config.label}`} actions={<Button icon={ArrowRight} onClick={() => actions.navigate(nextMap[role])}>{screen.primary}</Button>} />
      {role === "dispatch" || role === "supervisor" ? <SafetyBanner>当前有 1 个安全危险事件需要保持停用待检并推进现场处置。</SafetyBanner> : null}
      <div className="dashboard-layout">
        <section className="surface task-queue"><SectionHeading eyebrow="按安全、SLA 与截止排序" title="当前责任" action={<button className="text-link" type="button">查看全部</button>} /><div className="task-list">{records.map((item, index) => <button type="button" key={item.title} onClick={() => actions.navigate(index === 0 ? nextMap[role] : screen.id)}><PriorityBadge tone={item.level.includes("安全") || item.level === "紧急" || item.level === "超时" ? "danger" : item.level.includes("SLA") ? "warning" : "neutral"}>{item.level}</PriorityBadge><span><strong>{item.title}</strong><small>{item.meta}</small></span><b>{item.state}</b><CaretRight size={18} /></button>)}</div></section>
        <aside className="dashboard-side">
          <section className="surface compact-metrics"><SectionHeading eyebrow="当前沙箱" title="业务摘要" /><dl><div><dt>进行中服务</dt><dd>8</dd></div><div><dt>SLA 风险</dt><dd>3</dd></div><div><dt>待客户确认</dt><dd>4</dd></div><div><dt>库存异常</dt><dd>2</dd></div></dl><button type="button" className="text-link" onClick={() => actions.navigate("WL-SUP10")}>查看指标口径 <ArrowRight size={15} /></button></section>
          <section className="surface recent-facts"><SectionHeading eyebrow="最近 30 分钟" title="已提交事实" /><Timeline items={incidentTimeline.slice(0, 3)} /></section>
        </aside>
      </div>
    </div>
  );
}

function IncidentScreen({ screen, actions }) {
  return (
    <div className="screen-content incident-screen">
      <PageHeader screen={screen} eyebrow="青城云栖里民宿 · 第 3 台设备" status={{ label: "安全危险", tone: "danger" }} actions={<Button icon={ArrowRight} onClick={() => actions.openCommand({ title: "派工程师到场", confirmLabel: "进入候选人", danger: true, effects: ["保留安全危险严重度与停用待检状态", "创建一张工单并保持唯一当前责任", "候选人必须同时满足技能、安全资格、时段与冲突约束"], next: "WL-DSP07" })}>派工程师到场</Button>}>
        <h2 className="incident-title">焦味并停止充电</h2>
      </PageHeader>
      <SafetyBanner />
      <StateDimensions />
      <div className="incident-grid">
        <div className="incident-grid__main">
          <div className="incident-grid__top"><SlaPair /><section className="surface next-action"><SectionHeading eyebrow="当前责任 · 罗宁 / 调度" title="下一步行动" /><Button icon={ArrowRight} onClick={() => actions.navigate("WL-DSP07")}>查看合格工程师</Button><div><button type="button" onClick={() => actions.showToast("客户联络事实已记录，响应 SLA 未被改写。")}>联系客户</button><button type="button" onClick={() => actions.openCommand({ title: "升级安全团队", danger: true })}>升级安全团队</button></div></section></div>
          <div className="incident-grid__bottom"><section className="surface"><SectionHeading eyebrow="同一对象 · 业务时间" title="事实摘要" /><Timeline items={incidentTimeline} /></section><section className="surface"><EvidenceGallery limit={2} selectable onOpen={actions.openEvidence} /></section></div>
        </div>
        <aside className="incident-facts">
          <section><SectionHeading eyebrow="不可编辑标识" title="基础信息" /><dl><div><dt>设备编号</dt><dd>AC-CHG-3-101</dd></div><div><dt>产品型号</dt><dd>MC-AC7 · 7kW</dd></div><div><dt>安装验收</dt><dd>约 180 天前</dd></div><div><dt>客户管理员</dt><dd>周岚</dd></div></dl></section>
          <section><SectionHeading eyebrow="受理时冻结" title="权益快照" /><dl><div><dt>服务等级</dt><dd>优先服务</dd></div><div><dt>设备质保</dt><dd>有效至 2027-07-17</dd></div><div><dt>安装质保</dt><dd>有效至 2027-01-18</dd></div><div><dt>服务日历</dt><dd>每日 08:00–22:00</dd></div></dl></section>
          <section><SectionHeading eyebrow="报告来源" title="请求信息" /><dl><div><dt>请求编号</dt><dd>SR-20260809-003</dd></div><div><dt>发起时间</dt><dd>2026-08-09 09:26</dd></div><div><dt>渠道</dt><dd>客户门户</dd></div><div><dt>附件</dt><dd>2 项合成资料</dd></div></dl></section>
        </aside>
      </div>
    </div>
  );
}

function CandidateScreen({ screen, actions }) {
  const [selected, setSelected] = useState(0);
  return (
    <div className="screen-content candidates-screen">
      <PageHeader screen={screen} eyebrow="WO-20260809-003 · 安全危险现场处置" actions={<Button icon={ArrowRight} onClick={() => actions.openCommand({ title: `邀请${candidates[selected].name}`, confirmLabel: "发送 5 分钟邀请", danger: true, object: "WO-20260809-003", effects: ["同时只保留一个有效派工尝试", "邀请在 5 分钟后过期", "工程师必须明确接受后才承担工单责任"], next: "WL-ENG02", nextRole: "engineer" })}>邀请{candidates[selected].name}</Button>} />
      <SafetyBanner compact>安全资格属于硬约束，主管也不能豁免。</SafetyBanner>
      <div className="candidate-layout">
        <section className="surface candidate-list"><SectionHeading eyebrow="按硬约束筛选 · 3 名候选" title="工程师候选" />{candidates.map((candidate, index) => <button key={candidate.name} type="button" className={`${selected === index ? "is-selected" : ""} ${!candidate.selected ? "is-blocked" : ""}`} onClick={() => candidate.selected && setSelected(index)}><Avatar role={index === 0 ? "engineer" : index === 1 ? "reviewer" : "customerOperator"} size="lg" /><span className="candidate-list__identity"><strong>{candidate.name}</strong><small>{candidate.distance}</small></span><span><b>产品技能</b><small>{candidate.skill}</small></span><span><b>安全资格</b><small>{candidate.safety}</small></span><span><b>工作时段</b><small>{candidate.schedule}</small></span><PriorityBadge tone={candidate.selected ? "success" : "danger"}>{candidate.match}</PriorityBadge></button>)}</section>
        <aside className="surface candidate-summary"><SectionHeading eyebrow="已选候选" title={candidates[selected].name} /><Avatar role="engineer" size="lg" /><dl><div><dt>产品技能</dt><dd>MC-AC7 · 已验证</dd></div><div><dt>安全资格</dt><dd>有效至 2027-03</dd></div><div><dt>工作时段</dt><dd>09:00–18:00</dd></div><div><dt>日程冲突</dt><dd>无冲突</dd></div><div><dt>演示距离</dt><dd>5.8 km · 非实时</dd></div></dl><div className="candidate-summary__note"><Info size={17} />不显示路线、里程承诺或预计到达时间。</div><Button icon={ArrowRight} onClick={() => actions.openCommand({ title: "邀请陈川", confirmLabel: "发送 5 分钟邀请", danger: true, next: "WL-ENG02", nextRole: "engineer" })}>邀请陈川</Button></aside>
      </div>
    </div>
  );
}

function CustomerRequestForm({ screen, actions }) {
  const [symptoms, setSymptoms] = useState(["焦味", "停止充电"]);
  const allSymptoms = ["焦味", "冒烟", "异常发热", "跳闸", "停止充电", "间歇中断"];
  const toggle = (value) => setSymptoms((items) => items.includes(value) ? items.filter((item) => item !== value) : [...items, value]);
  return (
    <div className="screen-content mobile-focus request-form-screen">
      <PageHeader screen={screen} eyebrow="青城云栖里民宿 · 第 3 台设备" />
      <SafetyBanner>闻到焦味时请立即停止使用、远离设备并保持现场可进入；如有明火请联系当地应急服务。</SafetyBanner>
      <section className="mobile-form-section"><span className="field-label">你观察到什么？</span><div className="choice-grid">{allSymptoms.map((symptom) => <button type="button" className={symptoms.includes(symptom) ? "is-selected" : ""} key={symptom} onClick={() => toggle(symptom)}>{symptoms.includes(symptom) ? <Check size={17} /> : null}{symptom}</button>)}</div></section>
      <label className="field"><span>补充说明</span><textarea defaultValue="充电约 20 分钟后闻到明显焦味，设备随后停止充电，屏幕无报错。" rows={4} /><small>请只填写合成资料，不要上传真实个人、客户或设备信息。</small></label>
      <section className="upload-zone"><Paperclip size={24} /><div><strong>添加合成图片或 PDF</strong><small>JPEG、PNG、WebP、PDF · 单文件 ≤ 10MB</small></div><button type="button" onClick={() => actions.showToast("已添加 2 个合成附件草稿，尚未提交。")}>选择文件</button></section>
      <section className="request-summary"><div><span>设备</span><strong>MC-AC7 · AC-CHG-3-101</strong></div><div><span>服务等级</span><strong>优先服务</strong></div><div><span>预计严重度</span><strong className="danger-text">安全危险</strong></div></section>
      <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-CUS03")}>返回设备</Button><Button icon={ArrowRight} onClick={() => actions.openCommand({ title: "提交安全服务请求", confirmLabel: "确认提交", danger: true, object: "AC-CHG-3-101", effects: ["设备进入停用待检，不代表远程断电", "响应与恢复 SLA 从受理时同时开始", "系统冻结当前服务合同、质保和服务等级快照"], next: "WL-CUS05" })}>提交服务请求</Button></div>
    </div>
  );
}

function CustomerRequestDetail({ screen, actions }) {
  return (
    <div className="screen-content mobile-focus customer-request-screen">
      <PageHeader screen={screen} eyebrow="SR-20260809-003 · 客户可见" status={{ label: "安全危险", tone: "danger" }} />
      <h2 className="mobile-incident-title">焦味并停止充电</h2>
      <SafetyBanner />
      <section className="customer-progress"><span className="eyebrow">当前进度</span><h3>等待工程师到场</h3><p>工程师已响应，正在确认到场安排。请继续保持第 3 台设备停用，不要自行拆卸或尝试通电。</p><dl className="customer-state-list"><div><dt>客户状态</dt><dd><strong>已受理</strong><time>09:31</time></dd></div><div><dt>请求状态</dt><dd><strong>待派遣</strong><time>09:31</time></dd></div><div><dt>履约结果</dt><dd><strong>—</strong><time>未开始</time></dd></div><div><dt>客户确认</dt><dd><strong>待确认</strong><time>未开始</time></dd></div></dl></section>
      <SlaPair compact />
      <section className="surface customer-facts"><SectionHeading eyebrow="受理时冻结" title="本次服务权益" /><dl><div><dt>服务等级</dt><dd>优先服务</dd></div><div><dt>设备质保</dt><dd>当前有效</dd></div><div><dt>费用责任</dt><dd>待现场诊断</dd></div></dl></section>
      <section className="surface"><SectionHeading eyebrow="只显示客户可见事实" title="服务时间线" /><Timeline items={customerTimeline} customer /></section>
      <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.showToast("补充入口已打开；新内容会追加，不会覆盖原报告。")}>补充情况</Button><Button onClick={() => actions.showToast("已记录联系请求，服务状态保持不变。")}>联系服务团队</Button></div>
    </div>
  );
}

function AssignmentScreen({ screen, actions }) {
  return (
    <div className="screen-content mobile-focus assignment-screen">
      <PageHeader screen={screen} eyebrow="邀请剩余 03:42" status={{ label: "安全危险", tone: "danger" }} />
      <h2 className="mobile-incident-title">青城云栖里民宿 · 第 3 台设备</h2><SafetyBanner />
      <section className="assignment-summary"><img src="/assets/equipment/mc-ac7-courtyard.jpg" alt="青城云栖里民宿第 3 台 MC-AC7 设备合成图" /><dl><div><dt>访问意图</dt><dd>现场安全处置与物理隔离</dd></div><div><dt>产品技能</dt><dd>MC-AC7 · 已匹配</dd></div><div><dt>安全资格</dt><dd>有效至 2027-03</dd></div><div><dt>演示距离</dt><dd>5.8 km · 非实时</dd></div><div><dt>客户时间窗口</dt><dd>10:00–12:00</dd></div></dl></section>
      <section className="surface"><SectionHeading eyebrow="接受后的责任" title="唯一当前工程师" /><ul className="check-list"><li><CheckCircle />你将成为本工单唯一当前责任工程师</li><li><CheckCircle />需要记录到场、物理隔离和现场证据</li><li><CheckCircle />工单允许多次访问，不复制责任链</li></ul></section>
      <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.openCommand({ title: "拒绝派工", confirmLabel: "提交拒绝原因", object: "WO-20260809-003" })}>带原因拒绝</Button><Button icon={ArrowRight} onClick={() => actions.openCommand({ title: "接受派工", confirmLabel: "确认接受", danger: true, effects: ["你成为工单唯一当前工程师", "调度与客户看到派工已接受", "现场正式动作仍必须在线提交"], next: "WL-ENG07" })}>接受派工</Button></div>
    </div>
  );
}

function VisitScreen({ screen, actions }) {
  return (
    <div className="screen-content mobile-focus visit-screen">
      <PageHeader screen={screen} eyebrow="WO-20260809-003 · 第一次服务访问" status={{ label: "安全危险", tone: "danger" }} />
      <SafetyBanner /><SlaPair compact />
      <section className="surface visit-now"><SectionHeading eyebrow="当前访问 · VIS-20260809-008" title="现场安全处置" /><dl><div><dt>客户症状</dt><dd>焦味并停止充电</dd></div><div><dt>到场时间</dt><dd>尚未记录</dd></div><div><dt>已有备件</dt><dd>无</dd></div></dl><Button icon={ArrowRight} onClick={() => actions.navigate("WL-ENG08")}>记录到场并开始隔离</Button></section>
      <EvidenceGallery limit={2} selectable onOpen={actions.openEvidence} />
      <section className="surface"><SectionHeading eyebrow="历史访问" title="同一工单持续履约" /><EmptyState title="尚无已提交访问" body="第一次访问提交后会出现在此处；复访不会创建新的工单。" /></section>
    </div>
  );
}

function IsolationScreen({ screen, actions }) {
  const [initialDraft] = useState(() => {
    const complete = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("state") === "complete";
    const defaults = {
      steps: [complete, complete, complete, complete],
      evidence: complete ? ["breaker", "loto"] : [],
      method: "breaker",
      methodDetail: "配电柜上游交流断路器已断开、上锁并挂牌。",
      correcting: false,
      correctionReason: "",
      restored: false,
    };
    if (complete) return defaults;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem("weilu-prototype-physical-isolation") ?? "null");
      if (!saved || !Array.isArray(saved.steps) || saved.steps.length !== 4 || !saved.steps.every((value) => typeof value === "boolean")) return defaults;
      const steps = saved.steps;
      const evidence = steps[3] && Array.isArray(saved.evidence)
        ? saved.evidence.filter((value) => value === "breaker" || value === "loto")
        : [];
      return {
        steps,
        evidence,
        method: saved.method === "disconnect" ? "disconnect" : "breaker",
        methodDetail: typeof saved.methodDetail === "string" && saved.methodDetail.trim() ? saved.methodDetail : defaults.methodDetail,
        correcting: saved.correcting === true,
        correctionReason: typeof saved.correctionReason === "string" ? saved.correctionReason : "",
        restored: true,
      };
    } catch {
      return defaults;
    }
  });
  const [steps, setSteps] = useState(() => initialDraft.steps);
  const [evidence, setEvidence] = useState(() => initialDraft.evidence);
  const [online, setOnline] = useState(() => window.navigator.onLine);
  const [draftNotice, setDraftNotice] = useState(() => initialDraft.restored ? "已恢复当前浏览器会话中的隔离草稿；尚未形成正式记录。" : "");
  const [method, setMethod] = useState(() => initialDraft.method);
  const [methodDetail, setMethodDetail] = useState(() => initialDraft.methodDetail);
  const [submitted, setSubmitted] = useState(false);
  const [correcting, setCorrecting] = useState(() => initialDraft.correcting);
  const [correctionReason, setCorrectionReason] = useState(() => initialDraft.correctionReason);
  const [recordVersion, setRecordVersion] = useState(1);
  const [recordCorrectionReason, setRecordCorrectionReason] = useState("");
  const labels = [
    ["确认设备与周边环境安全", "核对设备、作业区与人员处于可执行隔离的现场条件。"],
    ["断开上游交流输入电源", "记录现场断开动作，不把它表述为系统远程断电。"],
    ["上锁挂牌（LOTO）", "锁具与挂牌留在现场，并随本次隔离事实一起记录。"],
    ["验证隔离", "确认隔离状态后，下一步再选择现场证据。"],
  ];
  const evidenceOptions = [
    ["breaker", "/assets/evidence/upstream-breaker-off.jpg", "合成现场证据：已断开的上游断路器", "上游断路器已断开"],
    ["loto", "/assets/evidence/loto-lock-tag.jpg", "合成现场证据：上锁挂牌的隔离装置", "上锁挂牌（LOTO）"],
  ];
  useEffect(() => {
    const update = () => setOnline(window.navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const toggle = (index) => setSteps((values) => {
    if (index > 0 && !values[index - 1]) return values;
    if (values[3] && values[index]) setEvidence([]);
    return values.map((value, itemIndex) => itemIndex > index && value ? false : itemIndex === index ? !value : value);
  });
  const toggleEvidence = (key) => {
    if (!steps[3]) return;
    setEvidence((items) => items.includes(key) ? items.filter((item) => item !== key) : [...items, key]);
  };
  const saveDraft = () => {
    window.sessionStorage.setItem("weilu-prototype-physical-isolation", JSON.stringify({
      steps,
      evidence: steps[3] ? evidence : [],
      method,
      methodDetail,
      correcting,
      correctionReason,
      savedAt: new Date().toISOString(),
    }));
    setDraftNotice(online ? "草稿已保存在当前浏览器会话；尚未形成正式隔离记录。" : "当前离线：草稿只保存在当前浏览器会话，尚未正式提交。");
  };
  const complete = steps.every(Boolean);
  const evidenceSelectionAvailable = steps[3];
  const methodLabel = method === "breaker" ? "配电柜上游断路器断开并上锁挂牌" : "现场隔离开关断开并上锁挂牌";
  const canSubmit = complete && evidence.length > 0 && online && (!correcting || correctionReason.trim().length >= 5);
  const openSubmitConfirmation = () => {
    const isCorrection = correcting;
    const reason = correctionReason.trim();
    actions.openCommand({
      title: isCorrection ? "提交物理隔离更正版本" : "提交物理隔离记录",
      confirmLabel: isCorrection ? "确认提交更正版本" : "确认隔离已完成",
      danger: true,
      object: "VIS-20260809-008 · AC-CHG-3-101",
      effects: ["设备继续保持停用待检", "隔离人、时间、方式与证据形成不可变记录", "不代表设备已远程断电或永久恢复"],
      onConfirmed: () => {
        window.sessionStorage.removeItem("weilu-prototype-physical-isolation");
        if (isCorrection) {
          setRecordVersion((version) => version + 1);
          setRecordCorrectionReason(reason);
        }
        setSubmitted(true);
        setCorrecting(false);
        setCorrectionReason("");
        setDraftNotice(isCorrection ? "已新增带原因的更正版本；原隔离事实仍然保留。" : "隔离事实已提交并锁定；原请求仍停用待检。");
      },
    });
  };
  const startCorrection = () => {
    setCorrecting(true);
    setSteps([true, true, true, true]);
    setEvidence(["breaker", "loto"]);
    setCorrectionReason("");
    setDraftNotice("原隔离事实已锁定；请填写原因后追加更正版本。");
  };
  const cancelCorrection = () => {
    window.sessionStorage.removeItem("weilu-prototype-physical-isolation");
    setCorrecting(false);
    setCorrectionReason("");
    setDraftNotice("已保留原隔离事实，未创建更正版本。");
  };
  return (
    <div className="screen-content mobile-focus isolation-screen">
      <PageHeader screen={screen} eyebrow="步骤 3 / 4 · VIS-20260809-008" status={{ label: submitted ? "已记录" : "安全危险", tone: submitted ? "success" : "danger" }} />
      <SafetyBanner>停用待检，不代表远程断电。本页只记录到场后的物理隔离，不表示永久恢复或停止恢复 SLA。</SafetyBanner>
      {submitted && !correcting ? (
        <>
          <section className="isolation-proto-record">
            <header><span className="eyebrow">不可变现场事实 · V{recordVersion}</span><LockKey size={20} weight="duotone" /></header>
            <h3>{recordVersion === 1 ? "首次物理隔离已记录" : `物理隔离更正版本 V${recordVersion}`}</h3>
            <dl><div><dt>隔离人</dt><dd>陈川 · 工程师</dd></div><div><dt>现场确认</dt><dd>2026-08-09 10:12</dd></div><div><dt>方式</dt><dd>{methodLabel}</dd></div><div><dt>访问</dt><dd>VIS-20260809-008</dd></div></dl>
            <p>{methodDetail}</p>
            {recordCorrectionReason ? <p className="isolation-proto-record__correction">更正原因：{recordCorrectionReason}</p> : null}
            <div className="isolation-proto-record__evidence">{evidenceOptions.map(([key, src, alt, label]) => <article key={key}><img src={src} alt={alt} /><span><strong>{label}</strong><small><LockKey size={13} /> 已锁定 · 仅内部</small></span></article>)}</div>
          </section>
          {draftNotice ? <p className="isolation-proto-draft" role="status">{draftNotice}</p> : null}
          <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-ENG07")}>返回当前访问</Button><Button onClick={startCorrection}><ArrowClockwise size={18} />创建更正版本</Button></div>
        </>
      ) : (
        <>
          {correcting ? <section className="isolation-proto-correction"><div><span className="eyebrow">只追加，不覆盖</span><h3>为 V{recordVersion} 创建更正</h3><p>原隔离人、时间、方式和附件仍会保留；请说明补充或修正原因。</p></div><label className="field"><span>更正原因</span><textarea value={correctionReason} rows={3} onChange={(event) => setCorrectionReason(event.target.value)} placeholder="例如：补充现场隔离开关的位置说明。" /></label></section> : null}
          <section className="isolation-checklist"><span className="eyebrow">{correcting ? "重新核对后说明" : "按顺序完成"}</span><h3>记录物理隔离</h3>{labels.map(([label, hint], index) => <button type="button" key={label} disabled={index > 0 && !steps[index - 1]} className={steps[index] ? "is-done" : ""} aria-pressed={steps[index]} onClick={() => toggle(index)}><span>{steps[index] ? <Check size={16} weight="bold" /> : index + 1}</span><div><strong>{label}</strong><small>{steps[index] ? "已在本机草稿中完成" : index > 0 && !steps[index - 1] ? "请先完成上一步" : hint}</small></div></button>)}</section>
          <label className="field"><span>隔离方式与位置</span><select value={method} onChange={(event) => setMethod(event.target.value)}><option value="breaker">配电柜上游断路器断开并上锁挂牌</option><option value="disconnect">现场隔离开关断开并上锁挂牌</option></select><textarea value={methodDetail} rows={3} onChange={(event) => setMethodDetail(event.target.value)} /></label>
          <section className="isolation-proto-evidence"><div><span className="eyebrow">第 5 步 · 合成现场证据</span><h3>随隔离记录锁定</h3><small>{evidence.length} / 2 已选择</small></div><p>先验证隔离，再选择证据。JPEG、PNG、WebP、PDF 单文件不超过 10 MB；当前沙箱私有证据合计最多 20 份 / 25 MB；图片提交时重新编码并移除元数据。</p><div>{evidenceOptions.map(([key, src, alt, label]) => <button type="button" key={key} disabled={!evidenceSelectionAvailable} className={evidence.includes(key) ? "is-selected" : ""} aria-pressed={evidence.includes(key)} onClick={() => toggleEvidence(key)}><img src={src} alt={alt} /><span><strong>{label}</strong><small>{evidence.includes(key) ? "将随正式记录提交" : evidenceSelectionAvailable ? "未选择" : "请先完成验证隔离"}</small></span><b>{evidence.includes(key) ? <Check size={16} weight="bold" /> : null}</b></button>)}</div></section>
          <div className="upload-boundary"><Paperclip size={20} /><span><strong>仅使用合成资料</strong><small>随本次动作提交后不可替换或删除，只能创建更正版本。</small></span></div>
          <div className={`isolation-proto-connectivity ${online ? "is-online" : "is-offline"}`}><span><strong>{online ? "已联网，可正式提交" : "离线：仅保留草稿"}</strong><small>{online ? "重复提交只返回原隔离时间与结果。" : "不会把草稿显示为已完成；恢复联网后才可正式提交。"}</small></span></div>
          {draftNotice ? <p className="isolation-proto-draft" role="status">{draftNotice}</p> : null}
          <div className="mobile-sticky-action"><Button variant="secondary" onClick={correcting ? cancelCorrection : saveDraft}>{correcting ? "取消更正" : "保存草稿"}</Button><Button disabled={!canSubmit} icon={ArrowRight} onClick={openSubmitConfirmation}>{online ? correcting ? "提交更正版本" : "记录物理隔离" : "离线：仅保留草稿"}</Button></div>
        </>
      )}
    </div>
  );
}

function QualificationHandoffScreen({ screen, role, actions }) {
  const [reason, setReason] = useState(
    "当前工程师已到场但安全资格在隔离提交前失效，须由合格继任者在新的现场访问完成首次物理隔离。",
  );
  const [recorded, setRecorded] = useState(
    () =>
      new URLSearchParams(window.location.hash.split("?")[1] ?? "").get(
        "state",
      ) === "recorded",
  );
  const isSupervisor = role === "supervisor";
  const canRecord = isSupervisor && reason.trim().length >= 5 && !recorded;
  const recordHandoff = () => {
    actions.openCommand({
      title: "记录资格到期受控交接",
      confirmLabel: "确认交接并重新派工",
      danger: true,
      object: "WO-20260809-003 · 陈川 · VIS-20260809-008",
      effects: [
        "保留原到场、原责任、资格截止、主管和交接原因的不可变事实",
        "旧责任结束；继任工程师必须在新的现场访问完成 V1 物理隔离",
        "该例外只能使用一次，不能通过连续转派推迟隔离",
      ],
      onConfirmed: () => setRecorded(true),
    });
  };
  return (
    <div className="screen-content mobile-focus qualification-handoff-screen">
      <PageHeader
        screen={screen}
        eyebrow="WO-20260809-003 · 安全现场例外"
        status={{
          label: recorded ? "交接已记录" : "资格到期",
          tone: recorded ? "success" : "danger",
        }}
      />
      <SafetyBanner>
        停用待检，不代表远程断电。主管不能豁免安全资格或代替工程师完成物理隔离。
      </SafetyBanner>
      {recorded ? (
        <>
          <section className="qualification-handoff-record">
            <header>
              <span className="eyebrow">不可变受控交接事实 · 仅一次</span>
              <LockKey size={20} weight="duotone" aria-hidden="true" />
            </header>
            <h2>资格到期交接已记录</h2>
            <dl>
              <div><dt>原到场访问</dt><dd>VIS-20260809-008 · 10:12</dd></div>
              <div><dt>原当前责任</dt><dd>陈川 · 工程师</dd></div>
              <div><dt>安全资格截止</dt><dd>2026-08-09 10:11</dd></div>
              <div><dt>受控授权人</dt><dd>许峥 · 主管</dd></div>
            </dl>
            <p>{reason}</p>
            <div className="qualification-handoff-boundary">
              <ShieldWarning size={19} weight="fill" aria-hidden="true" />
              <span><strong>继任工程师必须在新的现场访问完成 V1</strong><small>在 V1 前不能离场，也不能再次转派；该交接不能串联使用。</small></span>
            </div>
          </section>
          <section className="surface qualification-handoff-next">
            <span className="eyebrow">后续现场责任</span>
            <h2>重新派工不会完成隔离</h2>
            <ul className="check-list">
              <li><CheckCircle />原到场与资格截止事实已经锁定，不能修改或删除。</li>
              <li><CheckCircle />仅安全资格有效的继任工程师可记录新的首次物理隔离。</li>
              <li><CheckCircle />提交 V1 后才恢复普通的主管转派规则。</li>
            </ul>
          </section>
          <div className="mobile-sticky-action">
            <Button variant="secondary" onClick={() => actions.navigate("WL-DSP07")}>重新派工</Button>
            <Button icon={ArrowRight} onClick={() => actions.navigate("WL-ENG08")}>继任隔离</Button>
          </div>
        </>
      ) : (
        <>
          <section className="qualification-handoff-decision">
            <span className="eyebrow">安全资格不可豁免</span>
            <h2>当前工程师已到场，但资格已失效</h2>
            <p>常规情况下，到场而未隔离的安全工单不能转派。此处只允许主管记录一次受控交接，避免让资格失效者继续执行安全程序。</p>
            <dl>
              <div><dt>当前访问</dt><dd>VIS-20260809-008 · 已到场 10:12</dd></div>
              <div><dt>当前工程师</dt><dd>陈川 · 资格截至 10:11</dd></div>
              <div><dt>隔离状态</dt><dd>V1 未提交 · 设备继续停用待检</dd></div>
              <div><dt>允许身份</dt><dd>主管 · 仅本次受控交接</dd></div>
            </dl>
          </section>
          <section className="qualification-handoff-reason">
            <label className="field">
              <span>交接原因（将写入不可变事实）</span>
              <textarea value={reason} rows={4} onChange={(event) => setReason(event.target.value)} />
            </label>
            <div className="qualification-handoff-boundary">
              <LockKey size={19} weight="duotone" aria-hidden="true" />
              <span><strong>不能以交接代替隔离</strong><small>新责任必须安排新的现场访问；若该访问未提交 V1，离场和再次转派仍会被拦截。</small></span>
            </div>
          </section>
          <div className="mobile-sticky-action">
            <Button variant="secondary" onClick={() => actions.navigate("WL-DSP06")}>返回工单</Button>
            <Button disabled={!canRecord} icon={UserSwitch} onClick={recordHandoff}>
              {isSupervisor ? "确认交接转派" : "仅主管可交接"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function DiagnosisScreen({ screen, actions }) {
  const [conclusion, setConclusion] = useState("confirmed");
  const [cause, setCause] = useState("manufacturing");
  const [visibility, setVisibility] = useState("customer");
  const [submitted, setSubmitted] = useState(false);
  const [summary, setSummary] = useState("拆检确认交流接触器触点烧蚀，无法稳定闭合。");
  const [evidence, setEvidence] = useState("接触器触点烧蚀照片、绝缘电阻测试与充电功能测试均对应第 3 台设备。");
  const submit = () => {
    actions.openCommand({
      title: conclusion === "not-reproduced" ? "记录未复现诊断" : "记录现场诊断",
      confirmLabel: "确认提交不可变诊断",
      object: "SR-20260809-003 · VIS-20260810-002",
      effects: [
        "原始客户症状、严重度与安全历史继续保留",
        "诊断、原因、检查与证据形成新的不可变工程事实",
        "不会永久恢复设备、关闭工单或改变 SLA",
      ],
      onConfirmed: () => {
        setSubmitted(true);
        actions.showToast("现场诊断已记录；质保归类与永久恢复仍需各自的独立事实。");
      },
    });
  };
  return (
    <div className="screen-content mobile-focus diagnosis-screen">
      <PageHeader screen={screen} eyebrow="第二次服务访问 · VIS-20260810-002 · 工程事实" status={{ label: submitted ? "诊断已锁定" : "设备停用待检", tone: submitted ? "success" : "danger" }} />
      <div className="diagnosis-ledger-layout">
        <aside className="diagnosis-original surface">
          <span className="eyebrow">客户报修原文 · 只读</span>
          <h2>原始观察</h2>
          <p>充电约 20 分钟后闻到焦味，随后停止充电。</p>
          <ul><li>闻到焦味</li><li>停止充电</li><li>安全危险 · 仍保留</li></ul>
          <div><ShieldWarning size={19} weight="duotone" /><span><strong>未复现不等于无风险</strong><small>原始严重度、安全历史与“停用待检”状态不会因本页诊断被改写。</small></span></div>
        </aside>
        <section className="diagnosis-ledger-form surface">
          {submitted ? <div className="diagnosis-immutable-record"><span className="eyebrow">不可变工程事实 · V1</span><LockKey size={19} weight="duotone" /><h2>{conclusion === "confirmed" ? "确认故障" : "未复现"}</h2><dl><div><dt>故障原因</dt><dd>{conclusion === "confirmed" ? ({ manufacturing: "制造 / 设备缺陷", installation: "安装缺陷", external: "外部原因", improper: "不当使用", wear: "正常磨损" }[cause]) : "未复现，不归因"}</dd></div><div><dt>可见性</dt><dd>{visibility === "customer" ? "客户可见" : "仅内部"}</dd></div></dl><p>{summary}</p><blockquote>{evidence}</blockquote><div className="diagnosis-immutable-boundary"><LockKey size={17} /><span>质保归类、永久恢复与工单结案都需要独立的后续事实，不能在此记录中自动发生。</span></div></div> : <><span className="eyebrow">新增现场诊断</span><h2>结论、原因与检查证据</h2><fieldset className="diagnosis-result-toggle"><legend>诊断结论</legend><label><input type="radio" name="diagnosis-conclusion" checked={conclusion === "confirmed"} onChange={() => setConclusion("confirmed")} /><span>确认故障</span></label><label><input type="radio" name="diagnosis-conclusion" checked={conclusion === "not-reproduced"} onChange={() => setConclusion("not-reproduced")} /><span>未复现</span></label></fieldset>{conclusion === "not-reproduced" ? <p className="diagnosis-nonreproduced">未复现后仍须完成全部安全与功能检查；本次不会降低原安全严重度或恢复设备。</p> : <fieldset className="diagnosis-cause-grid"><legend>故障原因</legend>{[["manufacturing", "制造 / 设备缺陷"], ["installation", "安装缺陷"], ["external", "外部原因"], ["improper", "不当使用"], ["wear", "正常磨损"]].map(([value, label]) => <label key={value}><input type="radio" name="cause" checked={cause === value} onChange={() => setCause(value)} /><span>{label}</span></label>)}</fieldset>}<label className="field"><span>工程师诊断</span><textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={3} /></label><section className="diagnosis-test-ledger"><SectionHeading eyebrow="诊断必要检查" title="安全与功能核对" />{[["安全隔离边界", "保留停用待检，不代表远程断电"], ["保护接地", "现场检查已完成"], ["绝缘电阻", "测试记录已关联"], ["充电功能", "必要功能检查已完成"]].map(([item, note]) => <label key={item}><input type="checkbox" defaultChecked /><span><strong>{item}</strong><small>{note}</small></span><b>已核对</b></label>)}</section><label className="field"><span>可核验证据说明</span><textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} rows={3} /></label><fieldset className="diagnosis-result-toggle"><legend>客户可见性</legend><label><input type="radio" name="visibility" checked={visibility === "customer"} onChange={() => setVisibility("customer")} /><span>客户可见</span></label><label><input type="radio" name="visibility" checked={visibility === "internal"} onChange={() => setVisibility("internal")} /><span>仅内部</span></label></fieldset></>}
        </section>
      </div>
      {!submitted ? <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-ENG08")}>查看隔离事实</Button><Button icon={ArrowRight} onClick={submit}>提交不可变诊断</Button></div> : <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-ENG07")}>返回服务访问</Button><Button icon={ArrowRight} onClick={() => actions.navigate("WL-SUP04")}>交由主管质保判定</Button></div>}
    </div>
  );
}

function WarrantyClassificationScreen({ screen, role, actions }) {
  const reviewer = screen.id === "WL-SUP05" || role === "reviewer";
  const [classification, setClassification] = useState("device_warranty");
  const [recorded, setRecorded] = useState(false);
  const [rationale, setRationale] = useState(reviewer ? "核验客户在七日窗口内提交的异议和补充证据；本记录引用原判定，并更新当前费用效力。" : "工程诊断为制造 / 设备缺陷，且受理快照中的设备质保期仍在有效窗口内。");
  const submit = () => actions.openCommand({
    title: reviewer ? "形成独立质保复核" : "记录质保费用归类",
    confirmLabel: reviewer ? "确认形成复核记录" : "确认记录费用归类",
    object: "SR-20260809-003 · 诊断 V1 · 权益快照 V1",
    effects: reviewer
      ? ["新增一条引用客户异议与原判定的独立复核记录", "本次结论成为当前费用效力，原主管判定、工程诊断和证据保持不变", "不会改变设备状态、SLA 或永久恢复"]
      : ["以冻结的设备 / 安装质保期和不可变故障原因记录费用归类", "服务等级仍只影响 SLA，不参与质保资格", "不会修改诊断、设备状态或永久恢复"],
    onConfirmed: () => { setRecorded(true); actions.showToast(reviewer ? "独立复核已记录；当前费用效力已更新，原判定未被覆盖。" : "质保费用归类已记录；工程与履约状态未改变。"); },
  });
  return <div className="screen-content mobile-focus warranty-prototype-screen"><PageHeader screen={screen} eyebrow={reviewer ? "WL-SUP05 · 独立身份 · 引用而不覆盖" : "WL-SUP04 · 主管权限 · 冻结权益快照"} status={{ label: recorded ? "已记录" : reviewer ? "可复核" : "待判定", tone: recorded ? "success" : "warning" }} />
    <div className="warranty-prototype-layout"><aside className="warranty-prototype-queue surface"><span className="eyebrow">诊断队列 · 1 条</span><button className="is-selected" type="button"><strong>SR-20260809-003</strong><span>青城云栖里 · 第 3 台</span><small>{reviewer ? "原判定：客户付费" : "制造 / 设备缺陷"}</small><PriorityBadge tone={reviewer ? "warning" : "danger"}>{reviewer ? "客户已提出异议" : "安全历史保留"}</PriorityBadge></button></aside><section className="warranty-prototype-evidence surface"><span className="eyebrow">不可变工程事实</span><h2>诊断 V1 · 确认故障</h2><dl><div><dt>原始客户症状</dt><dd>闻到焦味、停止充电</dd></div><div><dt>故障原因</dt><dd>{reviewer ? "外部原因（原诊断）" : "制造 / 设备缺陷"}</dd></div><div><dt>现场证据</dt><dd>接触器触点烧蚀照片、绝缘与功能测试</dd></div><div><dt>安全边界</dt><dd>设备继续停用待检</dd></div></dl><blockquote>主管与独立复核人只能引用工程诊断和证据，不能编辑或把费用归类当成永久恢复。</blockquote><div className="warranty-prototype-lock"><LockKey size={17} />工程事实不可覆盖</div></section><section className="warranty-prototype-decision surface"><span className="eyebrow">受理时冻结的权益快照</span><h2>质保与费用归类</h2><dl className="warranty-prototype-dates"><div><dt>设备质保 · 4 年</dt><dd>2026-08-01 — 2030-08-01</dd></div><div><dt>安装质保 · 2 年</dt><dd>2026-08-01 — 2028-08-01</dd></div><div><dt>服务等级</dt><dd>优先服务 <small>只影响 SLA，不参与本次质保资格</small></dd></div></dl>{reviewer ? <div className="warranty-prototype-original"><PriorityBadge tone="warning">原判定：客户付费</PriorityBadge><p>周岚在 7 天窗口内提出异议 · 许峥原判定 V1</p><small>客户补充配电柜巡检照片和维护记录；顾言可据此形成不同的当前费用效力。</small></div> : null}{recorded ? <div className="warranty-prototype-recorded"><CheckCircle size={20} weight="duotone" /><span><strong>{reviewer ? "独立复核记录" : "主管质保决定"}</strong><small>当前费用效力：{classification === "device_warranty" ? "设备质保" : classification === "installation_warranty" ? "安装质保" : "客户付费"} · 不会改变诊断、SLA 或设备状态</small></span></div> : <fieldset><legend>{reviewer ? "独立复核结论" : "主管费用归类"}</legend>{(reviewer ? [["device_warranty", "设备质保（独立复核后成为当前效力）"], ["installation_warranty", "安装质保"], ["customer_paid", "客户付费（维持原判定）"]] : [["device_warranty", "设备质保（原因与有效期均符合）"], ["installation_warranty", "安装质保"], ["customer_paid", "客户付费"]]).map(([value, label]) => <label key={value}><input type="radio" name="warranty-classification" checked={classification === value} onChange={() => setClassification(value)} /><span>{label}</span></label>)}<label className="field"><span>可核验理由</span><textarea rows={4} value={rationale} onChange={(event) => setRationale(event.target.value)} /></label></fieldset>}</section></div>
    {!recorded ? <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-SUP02")}>返回服务监督</Button><Button icon={ArrowRight} onClick={submit}>{reviewer ? "形成独立复核" : "记录质保归类"}</Button></div> : <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.navigate("WL-SUP12")}>查看审计记录</Button><Button icon={ArrowRight} onClick={() => actions.navigate("WL-ENG09")}>返回工程诊断</Button></div>}
  </div>;
}

function InventoryScreen({ screen, actions }) {
  const stage = screen.id === "WL-WHS03" ? "reserve" : screen.id === "WL-WHS04" ? "issue" : screen.id === "WL-WHS05" ? "return" : "inspect";
  const copy = {
    reserve: { title: "完整预留兼容接触器", label: "完整预留 2 件", effects: ["可用量从 8 降为 6", "不允许部分预留", "预留关联 WO-20260809-003"] },
    issue: { title: "向陈川发放 2 件", label: "确认发放", effects: ["2 件离开在库与预留", "实物责任转移至陈川", "重复提交返回原发放结果"] },
    return: { title: "按实收转入隔离", label: "实收 1 件并转隔离", effects: ["实收 1 件进入隔离，不直接回到在库", "未收数量继续由陈川保管", "差异形成不可变流水"] },
    inspect: { title: "提交隔离检查结果", label: "转回在库", effects: ["良好件转回在库", "损坏或遗失需要不同主管审批", "原隔离流水保持不变"] },
  }[stage];
  return (
    <div className="screen-content inventory-screen">
      <PageHeader screen={screen} eyebrow="MC-C20 · 兼容 MC-AC7" status={{ label: stage === "reserve" ? "紧急申请" : stage === "issue" ? "已完整预留" : "实物核对", tone: stage === "reserve" ? "danger" : "warning" }} actions={<Button icon={ArrowRight} onClick={() => actions.openCommand({ title: copy.title, confirmLabel: copy.label, object: "MC-C20 × 2 · WO-20260809-003", effects: copy.effects, next: stage === "reserve" ? "WL-WHS04" : stage === "issue" ? "WL-ENG09" : "WL-WHS06" })}>{copy.label}</Button>} />
      <section className="inventory-equation">{inventoryQuantities.map((item, index) => <div key={item.label} className={index === 2 ? "is-result" : ""}><span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small></div>)}</section>
      <div className="inventory-layout">
        <section className="surface"><SectionHeading eyebrow="数量守恒" title={copy.title} /><div className="custody-flow">{["申请", "完整预留", "发放给陈川", "现场使用", "退回隔离", "检查/补偿"].map((item, index) => <span key={item} className={index <= (stage === "reserve" ? 1 : stage === "issue" ? 2 : stage === "return" ? 4 : 5) ? "is-active" : ""}><i>{index + 1}</i><b>{item}</b></span>)}</div><dl className="detail-list"><div><dt>申请编号</dt><dd>PR-20260809-011</dd></div><div><dt>关联工单</dt><dd>WO-20260809-003</dd></div><div><dt>设备型号</dt><dd>MC-AC7</dd></div><div><dt>申请量</dt><dd>2 件 · 必须完整满足</dd></div><div><dt>指定工程师</dt><dd>陈川</dd></div><div><dt>优先级</dt><dd>安全危险</dd></div></dl></section>
        <aside className="surface inventory-ledger"><SectionHeading eyebrow="只追加流水" title="最近数量与责任变化" /><Timeline items={[{ time: "09:52", title: "申请 2 件", detail: "陈川提交兼容接触器申请。", actor: "PR-20260809-011" }, { time: "10:01", title: "可用量校验", detail: "在库 8 − 已预留 0 = 可用 8。", actor: "服务端事务" }, { time: "10:04", title: stage === "reserve" ? "等待完整预留" : "已完整预留 2 件", detail: "不产生部分预留。", actor: "何平 / 仓库人员", tone: "accent" }]} /></aside>
      </div>
    </div>
  );
}

function MetricsScreen({ screen, actions }) {
  const chartData = [{ name: "周一", value: 92 }, { name: "周二", value: 89 }, { name: "周三", value: 96 }, { name: "周四", value: 91 }, { name: "周五", value: 94 }, { name: "周六", value: 93 }, { name: "周日", value: 93 }];
  return (
    <div className="screen-content metrics-screen">
      <PageHeader screen={screen} eyebrow="范围：当前沙箱 · 更新于 2026-08-09 10:15" actions={<Button variant="secondary" icon={FileArrowDown} onClick={() => actions.navigate("WL-SUP13")}>导出当前筛选 CSV</Button>} />
      <div className="metric-grid">{metrics.map((metric, index) => <button type="button" key={metric.label} onClick={() => actions.navigate("WL-SUP11")}><span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.detail}</small><b className={metric.change.startsWith("-") ? "is-down" : ""}>{metric.change}</b><ArrowRight size={17} /></button>)}</div>
      <div className="metrics-layout"><section className="surface metric-chart"><SectionHeading eyebrow="首次响应达标率 · 近 7 个业务日" title="每个数字都能下钻对账" /><div className="chart-wrapper" aria-label="首次响应达标率柱状图，周一至周日分别为 92、89、96、91、94、93、93 百分比"><ResponsiveContainer width="100%" height={260}><BarChart data={chartData} margin={{ top: 12, right: 8, bottom: 0, left: -20 }}><CartesianGrid stroke="#e0d7ca" vertical={false} /><XAxis dataKey="name" tickLine={false} axisLine={false} /><YAxis domain={[80, 100]} tickLine={false} axisLine={false} /><Tooltip cursor={{ fill: "#f1e8dc" }} contentStyle={{ border: "1px solid #d8cfc3", borderRadius: 4 }} /><Bar dataKey="value" fill="#b6521c" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div><div className="metric-definition"><strong>口径</strong><p>在目标响应时限内完成首次人工响应的已受理服务请求数 ÷ 同期已受理服务请求总数。</p><span>进行中样本：2 · 排除：0</span></div></section><section className="surface"><SectionHeading eyebrow="当前构成样本" title="风险记录" /><div className="task-list">{businessRecords.slice(0, 4).map((record) => <button type="button" key={record.id} onClick={() => actions.navigate("WL-SUP11")}><PriorityBadge tone={record.tone}>{record.deadline}</PriorityBadge><span><strong>{record.title}</strong><small>{record.id} · {record.type}</small></span><b>{record.state}</b><CaretRight /></button>)}</div></section></div>
    </div>
  );
}

function AuditScreen({ screen, actions }) {
  const [selected, setSelected] = useState(0);
  return (
    <div className="screen-content audit-screen">
      <PageHeader screen={screen} eyebrow="仅内部可见 · 当前筛选 5 条" actions={<Button variant="secondary" icon={DownloadSimple} onClick={() => actions.showToast("已生成当前筛选 CSV，共 5 行；未创建 Excel 文件。")}>导出 CSV</Button>} />
      <div className="filter-row"><label><MagnifyingGlass size={17} /><input placeholder="搜索对象、操作者或动作" /></label><button type="button"><CalendarBlank size={17} />2026-08-09</button><button type="button"><Funnel size={17} />安全服务请求</button><button type="button">清除筛选</button></div>
      <div className="audit-layout"><section className="surface audit-table"><table><thead><tr><th>时间</th><th>操作者 / 当时角色</th><th>动作</th><th>对象</th><th>原因</th></tr></thead><tbody>{auditRows.map((row, index) => <tr key={`${row.time}-${row.action}`} className={selected === index ? "is-selected" : ""} onClick={() => setSelected(index)}><td>{row.time}</td><td><strong>{row.actor}</strong><small>{row.role}</small></td><td>{row.action}</td><td><button type="button">{row.object}</button></td><td>{row.reason}</td></tr>)}</tbody></table></section><aside className="surface audit-detail"><SectionHeading eyebrow="审计详情" title={auditRows[selected].action} /><dl><div><dt>完成时间</dt><dd>{auditRows[selected].time}</dd></div><div><dt>操作者</dt><dd>{auditRows[selected].actor} / {auditRows[selected].role}</dd></div><div><dt>业务对象</dt><dd>{auditRows[selected].object}</dd></div><div><dt>原因</dt><dd>{auditRows[selected].reason}</dd></div><div><dt>关联编号</dt><dd>COR-0809-2F8K</dd></div><div><dt>幂等键</dt><dd>{auditRows[selected].key}</dd></div></dl><div className="diff-block"><span className="eyebrow">差异</span><code>request.status: “草稿” → “已受理”</code><code>device.status: “在用” → “停用待检”</code></div><Button variant="secondary" icon={Copy} onClick={() => actions.showToast("关联编号已复制。")}>复制关联编号</Button></aside></div>
    </div>
  );
}

function ConfirmationScreen({ screen, role, actions }) {
  const isOperator = role === "customerOperator";
  const configs = {
    "WL-CUS07": { title: "其他三台设备继续服务", amount: null, consequences: ["第 3 台设备继续停用待检", "仅允许其他三台设备继续服务", "恢复时限暂停，工单保持开放"], confirm: "接受临时方案" },
    "WL-CUS08": { title: "远程步骤已完成", amount: null, consequences: ["仅适用于非安全症状", "确认后进入服务验收", "不改写已有服务记录"], confirm: "确认远程恢复" },
    "WL-CUS09": { title: "更换交流接触器与现场复测", amount: "¥1,280", consequences: ["这是人民币报价与授权决定，不包含支付", "确认后服务团队安排备件与复访", "72 小时内可决定"], confirm: "确认付费维修方案", restricted: isOperator },
    "WL-CUS10": { title: "第 3 台设备已永久恢复", amount: null, consequences: ["本次服务结果记为客户已验收", "工单可进入终结前库存核对", "七日内同设备同症状可重开"], confirm: "接受服务结果" },
    "WL-CUS12": { title: "四台 MC-AC7 安装整体验收", amount: "¥32,800", consequences: ["设备所有权从验收时转移给客户", "设备质保与安装质保从验收时起算", "这是演示业务确认，非电子签名"], confirm: "确认整体验收", restricted: isOperator },
  };
  const config = configs[screen.id] ?? configs["WL-CUS10"];
  return (
    <div className="screen-content mobile-focus confirmation-screen">
      <PageHeader screen={screen} eyebrow="演示业务确认 · 非电子签名" status={{ label: screen.id === "WL-CUS09" ? "72 小时内决定" : "待客户决定", tone: "warning" }} />
      {screen.id === "WL-CUS07" ? <SafetyBanner>第 3 台设备仍须停用待检；本方案不代表远程断电或永久恢复。</SafetyBanner> : null}
      <section className="confirmation-summary"><span className="eyebrow">当前版本 V3 · 不可变</span><h2>{config.title}</h2>{config.amount ? <strong className="confirmation-amount">{config.amount}</strong> : null}<p>{screen.id === "WL-CUS12" ? "安装范围、四台设备测试与整改记录均已完成。" : screen.id === "WL-CUS09" ? "诊断：接触器制造缺陷；备件、工时与现场复测范围如下。" : "请确认你理解当前结果、适用范围与后续影响。"}</p></section>
      {screen.id === "WL-CUS10" || screen.id === "WL-CUS12" ? <EvidenceGallery limit={screen.id === "WL-CUS10" ? 2 : 3} selectable onOpen={actions.openEvidence} /> : null}
      <section className="surface consequence-list"><SectionHeading eyebrow="确认后的业务后果" title="请逐项理解" /><ul>{config.consequences.map((item) => <li key={item}><CheckCircle size={20} weight="duotone" />{item}</li>)}</ul></section>
      {config.restricted ? <div className="permission-explanation"><ShieldWarning size={22} /><div><strong>当前角色不能执行此确认</strong><p>客户操作员可以查看资料，但只有客户管理员周岚可以确认合同、安装或付费维修方案。</p></div><Button variant="secondary" onClick={() => actions.openRoleSwitcher()}>切换到周岚</Button></div> : <label className="acknowledge"><input type="checkbox" defaultChecked /><span>我已阅读当前版本、确认范围与业务后果</span></label>}
      <div className="mobile-sticky-action"><Button variant="secondary" onClick={() => actions.openCommand({ title: `拒绝${screen.title.replace("与重开", "")}`, confirmLabel: "提交拒绝理由", object: screen.id })}>带原因拒绝</Button><Button disabled={config.restricted} icon={ArrowRight} onClick={() => actions.openCommand({ title: config.confirm, confirmLabel: config.confirm, object: screen.id, effects: config.consequences, next: screen.id === "WL-CUS10" ? "WL-SUP12" : undefined, nextRole: screen.id === "WL-CUS10" ? "supervisor" : undefined })}>{config.confirm}</Button></div>
    </div>
  );
}

function TemporaryRestorationConfirmationScreen({ screen, actions }) {
  const [decision, setDecision] = useState("pending");
  const [rejecting, setRejecting] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState(
    "现场运营需要先确认四台设备的共同运行安排。",
  );

  const isAccepted = decision === "accepted";
  const isRejected = decision === "rejected";
  const submitDecision = (nextDecision) => {
    const rejectionReason = reason.trim();
    if (nextDecision === "rejected" && rejectionReason.length < 5) return;
    actions.openCommand({
      title: nextDecision === "accepted" ? "接受临时方案" : "拒绝临时方案",
      confirmLabel: nextDecision === "accepted" ? "确认接受临时方案" : "确认拒绝方案",
      object: "SR-20260809-003 · 临时方案 V3",
      effects:
        nextDecision === "accepted"
          ? [
              "其他三台设备继续服务",
              "当前恢复 SLA 停止，工单保持开放",
              "第 3 台设备继续停用待检，不形成永久恢复",
            ]
          : [
              `拒绝原因写入客户时间线：${rejectionReason}`,
              "恢复 SLA 继续计时",
              "工程师需要提出新的方案版本，旧决定不会被改写",
            ],
      onConfirmed: () => {
        setDecision(nextDecision);
        setRejecting(false);
        setAcknowledged(false);
        actions.showToast(
          nextDecision === "accepted"
            ? "临时方案已接受；恢复 SLA 停止，工单仍保持开放。"
            : "临时方案已拒绝；拒绝原因已记录，恢复 SLA 继续计时。",
        );
      },
    });
  };

  return (
    <div className="screen-content mobile-focus temporary-prototype-screen">
      <PageHeader
        screen={screen}
        eyebrow="WL-CUS07 · 客户可见决定 · 非电子签名"
        status={{
          label: isAccepted ? "已接受临时方案" : isRejected ? "已拒绝" : "等待客户决定",
          tone: isAccepted ? "success" : isRejected ? "danger" : "warning",
        }}
      />
      <SafetyBanner>
        第 3 台设备仍须停用待检；本方案不代表远程断电、永久恢复或客户最终验收。
      </SafetyBanner>

      <section className="surface temporary-prototype-summary">
        <span className="eyebrow">当前方案 V3 · 物理隔离已完成</span>
        <h2>{isAccepted ? "临时方案已接受" : isRejected ? "临时方案已拒绝" : "请决定其他三台设备是否继续服务"}</h2>
        <p>SR-20260809-003 · 第 3 台设备 · MC-AC7 · 青城云栖里民宿</p>
      </section>

      <section className="surface temporary-prototype-card">
        <span className="eyebrow">1 · 确认对象</span>
        <h2>这次决定适用于哪台设备？</h2>
        <dl className="detail-list">
          <div><dt>影响对象</dt><dd>第 3 台设备 · 充电区 C</dd></div>
          <div><dt>提出人</dt><dd>陈川 · 当前负责工程师</dd></div>
          <div><dt>提出时间</dt><dd>2026-08-09 10:12 · Asia/Shanghai</dd></div>
        </dl>
      </section>

      <section className="surface temporary-prototype-card">
        <span className="eyebrow">2 · 当前事实</span>
        <h2>已完成物理隔离，方案边界如下</h2>
        <div className="temporary-prototype-fact is-safe"><strong>可继续服务</strong><span>第 1、2、4 台设备</span></div>
        <div className="temporary-prototype-fact is-danger"><strong>禁止使用</strong><span>第 3 台设备 · 停用待检</span></div>
        <dl className="detail-list">
          <div><dt>安全边界</dt><dd>仅允许已完成隔离确认的其他三台设备继续服务。</dd></div>
          <div><dt>有效范围</dt><dd>本次临时运行安排，不改变故障设备或永久恢复状态。</dd></div>
          <div><dt>客户可见证据</dt><dd>物理隔离记录 V1、两份锁定现场照片、提出人和时间。</dd></div>
        </dl>
      </section>

      <section className="surface consequence-list temporary-prototype-card">
        <SectionHeading eyebrow="3 · 业务后果" title="你的决定会改变什么？" />
        <ul>
          <li><CheckCircle size={20} weight="duotone" /><span><strong>接受</strong>其他三台设备继续服务，恢复 SLA 停止。</span></li>
          <li><CheckCircle size={20} weight="duotone" /><span><strong>拒绝</strong>恢复 SLA 继续计时，拒绝原因被保留。</span></li>
          <li><ShieldWarning size={20} weight="duotone" /><span><strong>两者都不会</strong>解除第 3 台设备停用待检、关闭工单或形成永久恢复。</span></li>
        </ul>
      </section>

      <section className="surface temporary-prototype-card">
        <span className="eyebrow">4 · 不可替代事项</span>
        <h2>临时方案不是最终服务结果</h2>
        <p>后续仍需完成诊断、维修或永久恢复测试；客户最终验收会在独立步骤中记录。</p>
      </section>

      {decision === "pending" ? (
        <section className="surface temporary-prototype-decision">
          <span className="eyebrow">5 · 记录决定</span>
          <h2>请明确选择</h2>
          {!rejecting ? (
            <>
              <label className="acknowledge">
                <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
                <span>我已阅读当前版本、确认范围与业务后果</span>
              </label>
              <div className="mobile-sticky-action">
                <Button variant="secondary" disabled={!acknowledged} onClick={() => setRejecting(true)}>拒绝并说明原因</Button>
                <Button disabled={!acknowledged} icon={ArrowRight} onClick={() => submitDecision("accepted")}>接受临时方案</Button>
              </div>
            </>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); submitDecision("rejected"); }}>
              <label className="field"><span>拒绝原因（会写入客户时间线）</span><textarea rows={4} minLength={5} maxLength={600} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
              <div className="mobile-sticky-action"><Button type="button" variant="secondary" onClick={() => setRejecting(false)}>返回选择</Button><Button type="submit" disabled={reason.trim().length < 5} icon={ArrowRight}>确认拒绝方案</Button></div>
            </form>
          )}
        </section>
      ) : (
        <section className="surface temporary-prototype-decision is-closed" role="status">
          <span className="eyebrow">5 · 已记录决定</span>
          <h2>{isAccepted ? "客户已接受临时方案" : "客户已拒绝临时方案"}</h2>
          <p>{isAccepted ? "恢复 SLA 已停止；工单保持开放，第 3 台设备仍停用待检。" : `拒绝原因：${reason}`}</p>
        </section>
      )}
    </div>
  );
}

function LeadScreen({ screen, actions }) {
  return (
    <div className="screen-content lead-screen"><PageHeader screen={screen} eyebrow="LEAD-20260210-007 · 林夏 / 销售" status={{ label: "已转化", tone: "success" }} actions={<Button onClick={() => actions.openCommand({ title: "记录本次跟进", object: "LEAD-20260210-007" })}>记录本次跟进</Button>} /><div className="detail-grid"><section className="surface"><SectionHeading eyebrow="不可删除的来源记录" title="青城云栖里民宿" /><dl className="detail-list"><div><dt>来源</dt><dd>合作伙伴转介</dd></div><div><dt>首次联系</dt><dd>约 210 天前</dd></div><div><dt>负责人</dt><dd>林夏</dd></div><div><dt>下一步</dt><dd>已完成转化</dd></div><div><dt>关联客户</dt><dd>青城云栖里民宿</dd></div><div><dt>首个站点</dt><dd>都江堰市青城山镇 · 合成地址</dd></div></dl><div className="duplicate-note"><Info size={18} /><span><strong>相似项已核对</strong><small>“青城云栖民宿”名称相似，但站点与联系人不一致。</small></span></div></section><section className="surface"><SectionHeading eyebrow="阶段历史" title="跟进与转化" /><Timeline items={[{ time: "约 210 天前", title: "创建线索", detail: "合作伙伴转介，计划安装 4 台设备。", actor: "林夏" }, { time: "约 204 天前", title: "完成现场需求沟通", detail: "确认经营客户、首个站点与必要联系人。", actor: "林夏" }, { time: "约 198 天前", title: "原子转化", detail: "创建客户、联系人和站点；原线索保留。", actor: "林夏", tone: "accent" }]} /></section></div><FactChain active="线索" /></div>
  );
}

function ContractScreen({ screen, actions }) {
  return (
    <div className="screen-content contract-screen"><PageHeader screen={screen} eyebrow="ICV-20260218-003 · 当前版本 V3" status={{ label: "客户已确认", tone: "success" }} actions={<Button variant="secondary" onClick={() => actions.openCommand({ title: "创建安装合同新版本", object: "ICV-20260218-003 V3", effects: ["当前 V3 保持不可变", "新版本从草稿开始", "客户需要重新确认新版本"] })}>创建新版本</Button>} /><div className="contract-summary"><div><span>最终金额</span><strong>¥32,800</strong><small>演示业务确认 · 非电子签名</small></div><div><span>引用勘察</span><strong>SV-20260214-002 · V2</strong><small>可安装 · 已提交</small></div><div><span>确认时间</span><strong>约 190 天前</strong><small>周岚 / 客户管理员</small></div><div><span>有效期</span><strong>7 天</strong><small>确认时未过期</small></div></div><div className="detail-grid"><section className="surface"><SectionHeading eyebrow="冻结内容" title="设备与施工范围" /><table className="simple-table"><thead><tr><th>条目</th><th>数量</th><th>单价</th><th>小计</th></tr></thead><tbody><tr><td>MC-AC7 交流充电设备</td><td>4</td><td>¥6,200</td><td>¥24,800</td></tr><tr><td>标准安装施工</td><td>4</td><td>¥1,200</td><td>¥4,800</td></tr><tr><td>额外线缆与保护施工</td><td>1</td><td>¥3,200</td><td>¥3,200</td></tr></tbody><tfoot><tr><td colSpan="3">合同总额</td><td>¥32,800</td></tr></tfoot></table></section><section className="surface"><SectionHeading eyebrow="版本与引用" title="不可变版本历史" /><Timeline items={[{ time: "V1", title: "首次发送", detail: "客户要求补充雨棚下线路保护说明。", actor: "林夏" }, { time: "V2", title: "已撤回", detail: "发现引用了旧勘察版本。", actor: "林夏" }, { time: "V3", title: "客户已确认", detail: "引用 SV-20260214-002 V2，金额 ¥32,800。", actor: "周岚", tone: "accent" }]} /></section></div></div>
  );
}

function GenericListScreen({ screen, actions }) {
  const [filter, setFilter] = useState("当前待办");
  return (
    <div className="screen-content generic-list-screen"><PageHeader screen={screen} eyebrow="默认按当前角色任务排序" actions={<Button icon={ArrowRight} onClick={() => actions.openCommand({ title: screen.primary, object: screen.id })}>{screen.primary}</Button>} /><div className="filter-row"><label><MagnifyingGlass size={17} /><input placeholder={`搜索${screen.title.replace("列表", "")}`} /></label>{["当前待办", "全部", "异常"].map((item) => <button type="button" key={item} className={filter === item ? "is-active" : ""} onClick={() => setFilter(item)}>{item}</button>)}<button type="button"><Funnel size={17} />更多筛选</button></div><section className="surface data-list"><div className="data-list__head"><span>风险 / 截止</span><span>业务对象</span><span>当前责任</span><span>状态</span><span /></div>{businessRecords.map((record) => <button type="button" key={record.id} onClick={() => actions.navigate(screen.role === "dispatch" ? "WL-DSP04" : screen.role === "customer" ? "WL-CUS05" : screen.id)}><PriorityBadge tone={record.tone}>{record.deadline}</PriorityBadge><span><strong>{record.title}</strong><small>{record.id} · {record.type}</small></span><span>{record.owner}</span><b>{record.state}</b><ArrowRight size={17} /></button>)}</section><div className="pagination"><span>显示 1–5 / 22</span><div><button disabled type="button">上一页</button><button type="button">下一页</button></div></div></div>
  );
}

function GenericFormScreen({ screen, actions }) {
  return (
    <div className="screen-content form-screen"><PageHeader screen={screen} eyebrow="草稿保存在当前沙箱与浏览器会话" /><div className="form-layout"><form className="surface structured-form" onSubmit={(event) => event.preventDefault()}><SectionHeading eyebrow="当前版本 V1 · 草稿" title={screen.title} /><div className="form-grid"><label className="field"><span>业务对象</span><select defaultValue="demo"><option value="demo">青城云栖里民宿 · 第 3 台设备</option></select></label><label className="field"><span>责任角色</span><input defaultValue={screen.role === "sales" ? "林夏 / 销售" : screen.role === "engineer" ? "陈川 / 工程师" : "当前身份"} /></label><label className="field field--wide"><span>范围与说明</span><textarea rows={5} defaultValue={screen.summary} /></label><label className="field"><span>生效时间</span><input type="datetime-local" defaultValue="2026-08-09T10:15" /></label><label className="field"><span>可见范围</span><select defaultValue="internal"><option value="internal">仅内部</option><option value="customer">客户可见</option></select></label></div><div className="upload-zone"><Paperclip size={24} /><div><strong>添加合成证据</strong><small>随业务动作提交后不可替换或删除</small></div><button type="button">选择文件</button></div><div className="form-actions"><Button variant="secondary" onClick={() => actions.showToast("草稿已保存于当前浏览器会话。")}>保存草稿</Button><Button icon={ArrowRight} onClick={() => actions.openCommand({ title: screen.primary, object: screen.id })}>{screen.primary}</Button></div></form><aside className="surface consequence-panel"><SectionHeading eyebrow="提交边界" title="动作后果" /><ul className="check-list"><li><CheckCircle />生成新的不可变业务版本</li><li><CheckCircle />业务事实与审计在同一事务提交</li><li><CheckCircle />版本冲突时显示最新状态，不允许强制覆盖</li><li><CheckCircle />相同命令重试返回原完成结果</li></ul><div className="upload-boundary"><ShieldCheck size={20} /><span><strong>仅使用合成资料</strong><small>请勿上传真实个人、客户、设备或机密信息。</small></span></div></aside></div></div>
  );
}

function GenericDetailScreen({ screen, actions }) {
  return (
    <div className="screen-content generic-detail-screen"><PageHeader screen={screen} eyebrow="青城云栖里民宿 · 确定性合成记录" status={{ label: screen.priority === "P0" ? "当前对象" : "已提交", tone: screen.priority === "P0" ? "accent" : "neutral" }} actions={<Button icon={ArrowRight} onClick={() => actions.openCommand({ title: screen.primary, object: screen.id })}>{screen.primary}</Button>} /><FactChain compact active={screen.role === "sales" ? "安装合同" : screen.role === "engineer" ? "工单/访问" : screen.role === "customer" ? "客户验收" : "服务请求"} /><div className="detail-grid"><section className="surface"><SectionHeading eyebrow="当前资料" title={screen.title} /><dl className="detail-list"><div><dt>业务编号</dt><dd>{screen.id.replace("WL-", "OBJ-")}-003</dd></div><div><dt>客户</dt><dd>青城云栖里民宿</dd></div><div><dt>当前责任</dt><dd>{screen.role === "sales" ? "林夏" : screen.role === "engineer" ? "陈川" : screen.role === "warehouse" ? "何平" : screen.role === "supervisor" ? "许峥" : "周岚"}</dd></div><div><dt>状态</dt><dd>进行中</dd></div><div><dt>最近更新</dt><dd>2026-08-09 10:15</dd></div><div><dt>版本</dt><dd>V3 · 已提交</dd></div></dl><div className="permission-note"><ShieldCheck size={18} /><span>当前对象可见；命令提交时仍会重新检查角色与对象权限。</span></div></section><section className="surface"><SectionHeading eyebrow="版本与更正" title="业务时间线" /><Timeline items={[{ time: "约 180 天前", title: "创建记录", detail: "由上游业务事实产生。", actor: "服务端规则" }, { time: "约 179 天前", title: "提交 V2", detail: "内容冻结，不可静默覆盖。", actor: "当前责任人" }, { time: "2026-08-09", title: "当前状态更新", detail: screen.summary, actor: "已授权角色", tone: "accent" }]} /></section></div></div>
  );
}

function SupervisionScreen({ screen, actions }) {
  return <div className="screen-content supervision-screen"><PageHeader screen={screen} eyebrow="全部安全与 SLA 风险 · 当前沙箱" actions={<Button icon={ArrowRight} onClick={() => actions.navigate("WL-DSP04")}>下钻当前事件</Button>} /><SafetyBanner>主管可以干预责任与审批，但不能代替客户确认、豁免安全资格或改写 SLA 超时。</SafetyBanner><div className="supervision-grid"><section className="surface"><SectionHeading eyebrow="按风险排序" title="安全与 SLA 监督" /><div className="task-list">{businessRecords.map((record) => <button type="button" key={record.id} onClick={() => actions.navigate("WL-DSP04")}><PriorityBadge tone={record.tone}>{record.deadline}</PriorityBadge><span><strong>{record.title}</strong><small>{record.id} · {record.type}</small></span><b>{record.state}</b><CaretRight /></button>)}</div></section><section className="surface"><SlaPair /><SectionHeading eyebrow="不可撤销事实" title="超时与暂停" /><dl className="detail-list"><div><dt>响应已超时</dt><dd>1</dd></div><div><dt>恢复已超时</dt><dd>1</dd></div><div><dt>客户原因暂停</dt><dd>2</dd></div><div><dt>服务商延误</dt><dd>不允许暂停</dd></div></dl></section></div></div>;
}

function StatesScreen({ screen, actions }) {
  const states = [{ code: "403", title: "当前角色不能执行此动作", body: "对象可见，但当前角色没有执行权限。允许角色：客户管理员。", action: "切换角色" }, { code: "404", title: "未找到", body: "对象不存在、已过期，或不在当前身份可见范围内。", action: "返回工作台" }, { code: "409", title: "该记录已被更新", body: "许峥于 10:12 完成了最新动作。刷新后可根据最新状态继续。", action: "刷新最新状态" }, { code: "429", title: "请求过于频繁", body: "请在 42 秒后重试。关联编号：COR-0809-2F8K。", action: "稍后重试" }];
  return <div className="screen-content states-screen"><PageHeader screen={screen} eyebrow="空、错、慢、权限与冲突状态" /><div className="state-gallery">{states.map((state) => <section className="surface" key={state.code}><span>{state.code}</span><Warning size={25} weight="duotone" /><h3>{state.title}</h3><p>{state.body}</p><Button variant="secondary" onClick={() => actions.showToast(`${state.action}已执行，未产生重复业务事实。`)}>{state.action}</Button></section>)}</div></div>;
}

function EvidenceScreen({ screen, actions }) {
  return <div className="screen-content evidence-screen"><PageHeader screen={screen} eyebrow="文件可见性与更正关系" actions={<Button variant="secondary" icon={DownloadSimple} onClick={() => actions.showToast("PDF 已准备下载；系统未宣称提供病毒扫描。")}>下载 PDF</Button>} /><EvidenceGallery selectable onOpen={actions.openEvidence} /><div className="surface evidence-rules"><SectionHeading eyebrow="附件边界" title="提交状态与可见范围" /><ul className="check-list"><li><CheckCircle />图片已重新编码并移除 EXIF</li><li><CheckCircle />随业务动作提交后不可替换或删除</li><li><CheckCircle />PDF 只允许下载查看，不伪装在线预览</li><li><CheckCircle />更正通过新版本关联原附件</li></ul></div></div>;
}

function PrintScreen({ screen, actions }) {
  return <div className="screen-content print-screen"><div className="print-toolbar"><Button variant="secondary" onClick={() => actions.navigate("WL-CUS13")}>返回资料</Button><Button icon={Printer} onClick={() => window.print()}>浏览器打印</Button></div><article className="print-document"><header><span className="wordmark"><b>维履</b><small>Weilu Service</small></span><div><strong>安装验收记录</strong><small>演示业务确认 · 非电子签名</small></div></header><h1>青城云栖里民宿 · 四台 MC-AC7 安装</h1><dl><div><dt>安装项目</dt><dd>IP-20260220-003</dd></div><div><dt>合同版本</dt><dd>ICV-20260218-003 V3</dd></div><div><dt>合同金额</dt><dd>¥32,800</dd></div><div><dt>验收时间</dt><dd>约 180 天前</dd></div></dl><table className="simple-table"><thead><tr><th>设备编号</th><th>位置</th><th>安装测试</th><th>结果</th></tr></thead><tbody>{[1,2,3,4].map((item) => <tr key={item}><td>AC-CHG-3-10{item}</td><td>民宿停车区 {item} 号位</td><td>线路、保护、接地、上电、充电与访问控制</td><td>通过</td></tr>)}</tbody></table><section><h2>业务后果</h2><p>客户确认整体验收后，设备所有权转移给客户，设备质保与安装质保从验收时间起算。</p></section><footer>公开作品集 RC · 合成数据 · 不具有电子签名法律效果</footer></article></div>;
}

const surveyChecklist = [
  ["authorization", "现场授权", "业主、联系人与入场授权"],
  ["property", "物业条件", "许可范围与施工时段"],
  ["power", "供电现状", "电源制式与现场状态"],
  ["capacity", "容量评估", "现场测得条件与容量判断"],
  ["protection", "保护条件", "上游保护与独立回路"],
  ["route", "线路路径", "走线路径与施工障碍"],
  ["location", "安装位置", "维护、通行与安装空间"],
  ["environment", "环境条件", "遮雨、通风与防撞"],
  ["fire", "消防风险", "可观察风险与待处理项"],
];

const surveyCandidates = [
  { name: "陈川", key: "chen", eligible: true, reason: "MC-AC7 与现场勘察能力匹配 · 安全资格有效至 2027-03 · 无冲突" },
  { name: "林夏", key: "lin", eligible: false, reason: "缺少 MC-AC7 产品与现场勘察能力" },
  { name: "赵彬", key: "zhao", eligible: false, reason: "安全作业资格将在计划作业前失效" },
  { name: "孙伟", key: "sun", eligible: false, reason: "计划时段已有已确认任务冲突" },
];

function SurveyFactStrip() {
  return <div className="survey-proto-facts"><span><ClipboardText size={17} weight="duotone" /><strong>SV-001</strong><small>青城云栖里 · 待勘察</small></span><span><MapPin size={17} weight="duotone" /><strong>民宿后院停车区</strong><small>成都市青羊区合成演示地址</small></span><span><Clock size={17} weight="duotone" /><strong>可入场时段</strong><small>08 月 10 日 10:00–12:00</small></span></div>;
}

function SurveyDispatchPrototype({ screen, actions }) {
  const [selected, setSelected] = useState("chen");
  const [scheduled, setScheduled] = useState(false);
  return <div className="screen-content survey-proto"><PageHeader screen={screen} eyebrow="现场账本 / Survey ledger" status={{ label: scheduled ? "已排期" : "待排期", tone: scheduled ? "success" : "accent" }} />
    <div className="survey-proto-layout"><div className="survey-proto-main"><SurveyFactStrip /><section className="surface survey-proto-card"><div className="survey-proto-heading"><div><span className="eyebrow">硬约束核验</span><h2>选择可安全派遣的工程师</h2></div><PriorityBadge tone="warning">08 月 10 日</PriorityBadge></div><div className="survey-proto-requirements"><span><ShieldCheck size={18} />MC-AC7 · 现场勘察</span><span><CalendarBlank size={18} />低压电气安全资格</span></div><div className="survey-proto-candidates" role="radiogroup">{surveyCandidates.map((candidate) => <label className={candidate.eligible ? "is-eligible" : "is-blocked"} key={candidate.key}><input type="radio" name="proto-engineer" checked={selected === candidate.key} disabled={!candidate.eligible || scheduled} onChange={() => setSelected(candidate.key)} /><UserCircle size={30} weight="duotone" /><span><strong>{candidate.name}</strong><small>{candidate.reason}</small></span><PriorityBadge tone={candidate.eligible ? "success" : "danger"}>{candidate.eligible ? "可派遣" : "不可派遣"}</PriorityBadge></label>)}</div><div className="survey-proto-actions"><span>推荐时段：08 月 10 日 10:00–12:00</span><Button disabled={scheduled} icon={ArrowRight} onClick={() => { setScheduled(true); actions.showToast("陈川已排期；服务端已重新核验能力、资格、窗口与冲突。"); }}>{scheduled ? "排期已锁定" : "确认排期"}</Button></div></section></div><aside className="surface survey-proto-side"><span className="eyebrow">派遣原则</span><h2>四项约束全部通过</h2><ul className="check-list"><li><CheckCircle />产品与现场能力匹配</li><li><CheckCircle />安全资质在作业时段有效</li><li><CheckCircle />符合客户可入场窗口</li><li><CheckCircle />与已确认任务无冲突</li></ul><p>主管也不能绕过硬约束；提交时服务端再次核验。</p></aside></div>
  </div>;
}

function SurveyEngineerPrototype({ screen, actions }) {
  const [values, setValues] = useState(() => Object.fromEntries(surveyChecklist.map(([key]) => [key, "已核验，现场条件记录完整。"])));
  const [result, setResult] = useState("remediation");
  const [conclusion, setConclusion] = useState("上游保护与防撞条件需整改，完成后安排复勘。");
  const [notice, setNotice] = useState(() => window.sessionStorage.getItem("weilu-survey-prototype-draft") ? "已恢复当前浏览器中的勘察草稿" : "草稿尚未保存");
  const [locked, setLocked] = useState(screen.id !== "WL-ENG03");
  const [attachments, setAttachments] = useState([
    { id: "a1", name: "配电箱与上游保护.jpg", type: "image", state: screen.id === "WL-ENG03" ? "draft" : "submitted", visibility: "客户可见", src: evidenceAssets[0].src },
    { id: "a2", name: "现场测量记录.pdf", type: "pdf", state: screen.id === "WL-ENG03" ? "draft" : "submitted", visibility: "仅内部" },
  ]);
  const [upload, setUpload] = useState(null);
  const [versions, setVersions] = useState(screen.id === "WL-ENG04" || screen.id === "WL-G10" ? [{ number: 1, kind: "初次勘察", result: "整改后复勘", conclusion: "上游保护与防撞条件需整改，完成后安排复勘。", time: "08 月 09 日 16:42" }] : []);
  const [correction, setCorrection] = useState(false);
  const inputRef = useRef(null);

  const saveDraft = () => {
    window.sessionStorage.setItem("weilu-survey-prototype-draft", JSON.stringify({ values, result, conclusion }));
    setNotice("草稿已保存到当前沙箱与浏览器会话 · 18:42");
    actions.showToast("草稿已保存；刷新本页仍可恢复。" );
  };
  const startUpload = (file) => {
    if (!file || locked) return;
    const item = { file, id: crypto.randomUUID(), progress: 12, failed: false };
    setUpload(item);
    window.setTimeout(() => setUpload((current) => current ? { ...current, progress: 58 } : current), 260);
    window.setTimeout(() => {
      setAttachments((items) => [...items, { id: item.id, name: file.name, type: file.type === "application/pdf" ? "pdf" : "image", state: "draft", visibility: "仅内部", src: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }]);
      setUpload(null);
      actions.showToast("附件已通过类型与签名检查；图片元数据已移除。" );
    }, 720);
  };
  const submit = () => {
    if (locked) return;
    const nextNumber = versions.length + 1;
    setVersions((items) => [...items, { number: nextNumber, kind: correction ? "更正" : items.length ? "复勘" : "初次勘察", result: result === "installable" ? "可安装" : result === "not" ? "不可安装" : "整改后复勘", conclusion, time: "08 月 10 日 18:46" }]);
    setAttachments((items) => items.map((item) => ({ ...item, state: "submitted" })));
    setCorrection(false);
    setLocked(true);
    setNotice(`V${nextNumber} 已提交，清单、结论与附件现已锁定`);
    actions.showToast(`勘察 V${nextNumber} 已形成不可变记录。`);
  };

  return <div className="screen-content survey-proto survey-proto--engineer"><PageHeader screen={screen} eyebrow="现场账本 / 陈川 · 当前被派遣工程师" status={{ label: versions.length ? `${versions.length} 个版本` : "当前草稿", tone: versions.length ? "success" : "accent" }} />
    <nav className="survey-proto-tabs"><button className={screen.id === "WL-ENG03" ? "is-active" : ""} onClick={() => actions.navigate("WL-ENG03")}>现场记录</button><button className={screen.id === "WL-ENG04" ? "is-active" : ""} onClick={() => actions.navigate("WL-ENG04")}>版本与复勘</button><button className={screen.id === "WL-G10" ? "is-active" : ""} onClick={() => actions.navigate("WL-G10")}>私有附件</button></nav>
    <div className="survey-proto-layout"><div className="survey-proto-main"><SurveyFactStrip /><div className="survey-proto-draft"><FloppyDisk size={18} /><span>{notice}</span></div>{locked ? <div className="survey-proto-draft"><LockKey size={18} /><span>当前版本与附件已锁定；由调度安排复勘后才会创建新的现场草稿。</span></div> : null}<section className="surface survey-proto-card"><div className="survey-proto-heading"><div><span className="eyebrow">WL-ENG03 · 现场记录</span><h2>逐项完成勘察清单</h2></div><PriorityBadge tone="warning">9 项</PriorityBadge></div><div className="survey-proto-checklist">{surveyChecklist.map(([key, label, hint], index) => <label key={key}><span><b>{String(index + 1).padStart(2, "0")}</b><strong>{label}</strong><small>{hint}</small></span><textarea disabled={locked} rows={2} value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} /></label>)}</div><fieldset disabled={locked} className="survey-proto-results"><legend>现场结论</legend>{[["installable", "可安装"], ["remediation", "整改后复勘"], ["not", "不可安装"]].map(([value, label]) => <label key={value}><input type="radio" name="proto-result" checked={result === value} onChange={() => setResult(value)} /><span>{label}</span></label>)}</fieldset><label className="field"><span>结论说明</span><textarea disabled={locked} rows={3} value={conclusion} onChange={(event) => setConclusion(event.target.value)} /></label>{correction ? <label className="field survey-proto-correction"><span>更正原因（将创建新版本）</span><textarea disabled={locked} rows={2} defaultValue="补充现场测量记录，原版本继续保留。" /></label> : null}<div className="survey-proto-sticky"><Button disabled={locked} variant="secondary" icon={FloppyDisk} onClick={saveDraft}>保存草稿</Button><Button disabled={locked} icon={ArrowRight} onClick={submit}>{correction ? "提交更正版本" : versions.length ? "提交复勘版本" : "正式提交 V1"}</Button></div></section>
      <section className="surface survey-proto-card"><div className="survey-proto-heading"><div><span className="eyebrow">私有证据 · WL-G10</span><h2>现场附件</h2></div><PriorityBadge>{attachments.length} / 20</PriorityBadge></div><p className="survey-proto-help">JPEG、PNG、WebP、PDF · 单文件 10MB · 沙箱合计 25MB。图片重新编码并移除元数据，PDF 始终下载。</p><div className="survey-proto-upload"><input disabled={locked} ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => startUpload(event.target.files?.[0])} /><Button disabled={locked} variant="secondary" icon={UploadSimple} onClick={() => inputRef.current?.click()}>选择附件</Button></div>{upload ? <div className="survey-proto-upload-row"><Paperclip size={18} /><span><strong>{upload.file.name}</strong><small>上传 {upload.progress}%</small></span><progress max="100" value={upload.progress} /></div> : null}<div className="survey-proto-files">{attachments.map((item) => <div key={item.id}>{item.type === "pdf" ? <FilePdf size={22} weight="duotone" /> : item.src ? <img src={item.src} alt="合成现场证据缩略图" /> : <Paperclip size={22} />}<span><strong>{item.name}</strong><small>{item.visibility} · {item.state === "submitted" ? "已锁定" : "草稿"}</small></span>{item.state === "draft" && !locked ? <button className="icon-button" onClick={() => setAttachments((items) => items.filter((candidate) => candidate.id !== item.id))} aria-label={`移除 ${item.name}`}><Trash size={18} /></button> : <LockKey size={18} />}</div>)}</div></section>
      <section className="surface survey-proto-card"><div className="survey-proto-heading"><div><span className="eyebrow">不可变事实链</span><h2>勘察版本</h2></div><PriorityBadge tone="success">{versions.length} 个版本</PriorityBadge></div><div className="survey-proto-versions">{versions.map((version) => <article key={version.number}><div>V{version.number}</div><span><strong>{version.result}</strong><small>{version.kind} · {version.time} · 陈川提交</small><p>{version.conclusion}</p><button disabled={locked} className="text-link" onClick={() => { setCorrection(true); window.scrollTo({ top: 160, behavior: "smooth" }); }}>基于此版本更正</button></span><LockKey size={18} /></article>)}</div>{!versions.length ? <div className="empty-state"><p>正式提交后，初次勘察将成为 V1。</p></div> : null}</section></div>
      <aside className="surface survey-proto-side"><ShieldCheck size={28} weight="duotone" /><span className="eyebrow">责任边界</span><h2>工程师记录现场事实</h2><p>系统记录工程师现场结论，不自动完成电气设计或官方合规判定。</p><div className="survey-proto-boundary"><Warning size={18} /><span><strong>仅当前被派遣工程师可提交</strong><small>已提交版本和附件不可修改；复勘与更正会创建新版本。</small></span></div></aside></div>
  </div>;
}

export function ScreenRenderer({ screenId, role, actions }) {
  const screen = screensById[screenId] ?? screensById["WL-DSP04"];
  if (["WL-SAL07", "WL-SAL08", "WL-SAL09", "WL-CUS11"].includes(screen.id)) return <InstallationContractPrototype screen={screen} role={role} actions={actions} />;
  if (["WL-DSP02", "WL-ENG05", "WL-ENG06"].includes(screen.id)) return <InstallationProjectPrototype screen={screen} actions={actions} />;
  if (screen.id === "WL-DSP02") return <SurveyDispatchPrototype screen={screen} actions={actions} />;
  if (["WL-ENG03", "WL-ENG04", "WL-G10"].includes(screen.id)) return <SurveyEngineerPrototype screen={screen} actions={actions} />;
  if (screen.type === "dashboard") return <RoleDashboard screen={screen} role={role} actions={actions} />;
  if (screen.id === "WL-DSP04") return <IncidentScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-DSP07") return <CandidateScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-CUS04") return <CustomerRequestForm screen={screen} actions={actions} />;
  if (screen.id === "WL-CUS05") return <CustomerRequestDetail screen={screen} actions={actions} />;
  if (screen.id === "WL-ENG02") return <AssignmentScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-ENG07") return <VisitScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-ENG08") return <IsolationScreen screen={screen} actions={actions} />;
  if (["WL-DSP09", "WL-SUP06"].includes(screen.id)) return <QualificationHandoffScreen screen={screen} role={role} actions={actions} />;
  if (screen.id === "WL-ENG09") return <DiagnosisScreen screen={screen} actions={actions} />;
  if (["WL-SUP04", "WL-SUP05"].includes(screen.id)) return <WarrantyClassificationScreen screen={screen} role={role} actions={actions} />;
  if (["WL-WHS03", "WL-WHS04", "WL-WHS05", "WL-WHS06"].includes(screen.id)) return <InventoryScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-SUP10") return <MetricsScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-SUP12") return <AuditScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-CUS07") return <TemporaryRestorationConfirmationScreen screen={screen} actions={actions} />;
  if (["WL-CUS08", "WL-CUS09", "WL-CUS10", "WL-CUS12"].includes(screen.id)) return <ConfirmationScreen screen={screen} role={role} actions={actions} />;
  if (screen.id === "WL-SAL03") return <LeadScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-SUP02") return <SupervisionScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-G09") return <StatesScreen screen={screen} actions={actions} />;
  if (screen.id === "WL-G11") return <PrintScreen screen={screen} actions={actions} />;
  if (screen.type === "list" || screen.type === "schedule" || screen.type === "search" || screen.type === "timeline") return <GenericListScreen screen={screen} actions={actions} />;
  if (["form", "checklist", "request"].includes(screen.type)) return <GenericFormScreen screen={screen} actions={actions} />;
  return <GenericDetailScreen screen={screen} actions={actions} />;
}

export function ExpiredScreen({ onBack }) {
  return <main className="expired-page"><PortfolioBanner compact remaining="00:00" tone="danger" /><section role="status"><Clock size={46} weight="duotone" /><span className="eyebrow">expired · 已到期 / 旧代次</span><h1>演示沙箱不存在或已失效。</h1><p>沙箱从创建起固定存活 24 小时，访问不会续期；重置后的旧链接也统一返回此状态，不泄露旧对象是否曾经存在。</p><div className="expired-page__boundary"><ShieldCheck size={18} /><span>数据库与私有文件按沙箱代次由可重入、幂等后台任务清理；页面读取不是到期事实的唯一触发器。</span></div><div className="expired-page__actions"><Button variant="secondary" onClick={onBack}>返回公开入口</Button><Button icon={ArrowRight} onClick={onBack}>创建新沙箱</Button></div></section></main>;
}
