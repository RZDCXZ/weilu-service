import {
  ArrowRight,
  Bell,
  BookOpenText,
  Briefcase,
  CaretDown,
  Check,
  CheckCircle,
  ClipboardText,
  Clock,
  Copy,
  DeviceMobile,
  DotsThree,
  DownloadSimple,
  FileText,
  Gauge,
  HardDrives,
  House,
  ListChecks,
  MagnifyingGlass,
  MapPin,
  Package,
  Printer,
  ShieldCheck,
  ShieldWarning,
  SignOut,
  SlidersHorizontal,
  SpinnerGap,
  Storefront,
  UserCircle,
  UserSwitch,
  UsersThree,
  Warning,
  Wrench,
  X,
} from "@phosphor-icons/react";
import { evidenceAssets, fullJourney, quickJourney, roleConfig, roleNavigation, screensById, stateDimensions } from "./data.js";

export function Button({ children, variant = "primary", icon: Icon, className = "", ...props }) {
  return (
    <button className={`button button--${variant} ${className}`.trim()} {...props}>
      <span>{children}</span>
      {Icon ? <Icon size={18} weight="bold" aria-hidden="true" /> : null}
    </button>
  );
}

export function IconButton({ label, children, className = "", ...props }) {
  return (
    <button className={`icon-button ${className}`.trim()} aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}

export function Avatar({ role, size = "md", className = "" }) {
  const config = roleConfig[role] ?? roleConfig.dispatch;
  return (
    <img
      className={`avatar avatar--${size} ${className}`.trim()}
      src={config.avatar}
      alt={`${config.person}，${config.label}`}
      width={size === "sm" ? 28 : size === "lg" ? 48 : 36}
      height={size === "sm" ? 28 : size === "lg" ? 48 : 36}
    />
  );
}

export function PriorityBadge({ children, tone = "neutral" }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function PortfolioBanner({ compact = false, onReset }) {
  return (
    <div className={`portfolio-banner ${compact ? "portfolio-banner--compact" : ""}`}>
      <div className="portfolio-banner__facts">
        <ShieldCheck size={17} weight="duotone" aria-hidden="true" />
        <strong>公开作品集 RC</strong>
        <span aria-hidden="true">·</span>
        <span>合成数据</span>
        <span aria-hidden="true">·</span>
        <span>Asia/Shanghai</span>
      </div>
      <button type="button" className="portfolio-banner__expiry" onClick={onReset}>
        剩余 <strong>23:47</strong>
      </button>
    </div>
  );
}

export const factChain = [
  ["线索", UsersThree],
  ["勘察", ClipboardText],
  ["安装合同", FileText],
  ["安装项目", Briefcase],
  ["设备", HardDrives],
  ["服务权益", ShieldCheck],
  ["服务请求", Bell],
  ["工单/访问", Wrench],
  ["备件", Package],
  ["客户验收", CheckCircle],
];

export function FactChain({ compact = false, active = "服务请求" }) {
  return (
    <div className={`fact-chain ${compact ? "fact-chain--compact" : ""}`} aria-label="业务事实链">
      {factChain.map(([label, Icon], index) => (
        <div className={`fact-chain__step ${label === active ? "is-active" : ""}`} key={label}>
          <Icon size={compact ? 16 : 20} weight="duotone" aria-hidden="true" />
          <span>{label}</span>
          {index < factChain.length - 1 ? <ArrowRight className="fact-chain__arrow" size={15} aria-hidden="true" /> : null}
        </div>
      ))}
    </div>
  );
}

export function SafetyBanner({ compact = false, children = "停用待检，不代表远程断电" }) {
  return (
    <div className={`safety-banner ${compact ? "safety-banner--compact" : ""}`} role="alert">
      <Warning size={compact ? 18 : 22} weight="fill" aria-hidden="true" />
      <div>
        <strong>安全危险</strong>
        <span>{children}</span>
      </div>
    </div>
  );
}

export function StateDimensions({ items = stateDimensions }) {
  return (
    <section className="state-dimensions" aria-label="状态维度">
      {items.map((item) => (
        <div className={`state-dimension state-dimension--${item.tone}`} key={item.label}>
          <span className="state-dimension__label">{item.label}</span>
          <strong>{item.value}</strong>
          <span className="state-dimension__note">{item.note}</span>
        </div>
      ))}
    </section>
  );
}

export function SlaPair({ compact = false, recoveryPaused = false }) {
  return (
    <section className={`sla-pair ${compact ? "sla-pair--compact" : ""}`} aria-label="响应与恢复服务时限">
      <div className="section-heading section-heading--inline">
        <div>
          <span className="eyebrow">服务等级 · 优先服务</span>
          <h3>SLA 承诺</h3>
        </div>
        <button type="button" className="text-link">查看口径</button>
      </div>
      <div className="sla-pair__grid">
        <div className="sla-clock sla-clock--danger">
          <div className="sla-clock__top"><span>首次响应</span><span>目标 15 分钟</span></div>
          <strong>{compact ? "06:42" : "00:06:42"}</strong>
          <div className="sla-progress"><span style={{ width: "56%" }} /></div>
          <div className="sla-clock__meta"><span>开始 09:26</span><span>剩余</span></div>
        </div>
        <div className={`sla-clock ${recoveryPaused ? "sla-clock--paused" : ""}`}>
          <div className="sla-clock__top"><span>永久恢复</span><span>目标 8 自然小时</span></div>
          <strong>{recoveryPaused ? "已暂停" : compact ? "07:31" : "07:31:20"}</strong>
          <div className="sla-progress"><span style={{ width: recoveryPaused ? "28%" : "11%" }} /></div>
          <div className="sla-clock__meta"><span>{recoveryPaused ? "等待客户临时方案决定" : "开始 09:26"}</span><span>{recoveryPaused ? "合规暂停" : "剩余"}</span></div>
        </div>
      </div>
    </section>
  );
}

export function PageHeader({ screen, eyebrow, status, actions, children }) {
  return (
    <header className="page-header">
      <div className="page-header__main">
        <div className="page-header__meta">
          <span>{screen?.id}</span>
          {screen?.priority ? <PriorityBadge tone={screen.priority === "P0" ? "accent" : "neutral"}>{screen.priority}</PriorityBadge> : null}
          {status ? <PriorityBadge tone={status.tone ?? "neutral"}>{status.label ?? status}</PriorityBadge> : null}
        </div>
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1>{screen?.title}</h1>
        <p>{screen?.summary}</p>
        {children}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

export function EvidenceGallery({ limit = 5, selectable = false, onOpen }) {
  return (
    <section className="evidence-gallery">
      <div className="section-heading section-heading--inline">
        <div>
          <span className="eyebrow">不可变记录</span>
          <h3>证据链</h3>
        </div>
        <PriorityBadge tone="success">{Math.min(limit, evidenceAssets.length)} 项已提交</PriorityBadge>
      </div>
      <div className="evidence-gallery__grid">
        {evidenceAssets.slice(0, limit).map((asset) => (
          <button
            className={`evidence-card ${selectable ? "evidence-card--selectable" : ""}`}
            type="button"
            key={asset.src}
            onClick={() => onOpen?.(asset)}
          >
            <img src={asset.src} alt={asset.title} loading="lazy" />
            <span className="evidence-card__copy">
              <strong>{asset.title}</strong>
              <small>{asset.meta}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Timeline({ items, customer = false }) {
  return (
    <ol className={`timeline ${customer ? "timeline--customer" : ""}`}>
      {items.map((item, index) => (
        <li className={`timeline__item timeline__item--${item.tone ?? "neutral"}`} key={`${item.time}-${item.title}-${index}`}>
          <time>{item.time}</time>
          <div>
            <div className="timeline__title">
              <strong>{item.title}</strong>
              {item.visibility ? <PriorityBadge>{item.visibility}</PriorityBadge> : null}
            </div>
            <p>{item.detail}</p>
            {item.actor ? <small>{item.actor}</small> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function EmptyState({ icon: Icon = ListChecks, title = "当前没有待处理事项", body = "新的任务会在已提交业务事件产生后出现在这里。", action }) {
  return (
    <div className="empty-state">
      <Icon size={36} weight="duotone" aria-hidden="true" />
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function Sidebar({ role, currentScreen, onNavigate, onOpenSwitcher, onOpenJourney }) {
  const current = roleConfig[role] ?? roleConfig.dispatch;
  const nav = roleNavigation[role] ?? roleNavigation.dispatch;
  return (
    <aside className="sidebar">
      <button type="button" className="wordmark wordmark--app" onClick={() => onNavigate("WL-G00")}>
        <span>维履</span><small>Weilu Service</small>
      </button>
      <nav className="sidebar__nav" aria-label={`${current.label}一级导航`}>
        {nav.map((id) => {
          const screen = screensById[id];
          const Icon = screen.type === "dashboard" ? House : screen.type === "list" ? ClipboardText : screen.type === "metrics" ? Gauge : screen.type === "audit" ? BookOpenText : Wrench;
          return (
            <button className={currentScreen === id ? "is-active" : ""} type="button" key={id} onClick={() => onNavigate(id)}>
              <Icon size={20} weight={currentScreen === id ? "fill" : "regular"} aria-hidden="true" />
              <span>{screen.title.replace("列表与详情", "").replace("列表", "")}</span>
            </button>
          );
        })}
      </nav>
      <div className="sidebar__footer">
        <button type="button" className="journey-shortcut" onClick={onOpenJourney}>
          <ListChecks size={19} weight="duotone" aria-hidden="true" />
          <span><strong>主演示清单</strong><small>4 / 12 步</small></span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        <button type="button" className="identity-card" onClick={onOpenSwitcher}>
          <Avatar role={role} />
          <span><strong>{current.person}</strong><small>{current.label}</small></span>
          <CaretDown size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}

export function Topbar({ role, onOpenSearch, onOpenNotifications, onOpenSwitcher, onOpenCatalog, onReset }) {
  const current = roleConfig[role] ?? roleConfig.dispatch;
  return (
    <header className="topbar">
      <div className="topbar__context-stack">
        <button type="button" className="topbar__context" onClick={onOpenCatalog}>
          <span>青城云栖里民宿</span>
          <small>第 3 台设备 · SR-20260809-003</small>
        </button>
        <button type="button" className="topbar__portfolio topbar__portfolio--mobile" onClick={onReset}>
          <span className="topbar__mobile-identity">维履 · {current.person} / {current.label}</span>
          <span className="topbar__mobile-meta"><ShieldCheck size={12} weight="duotone" aria-hidden="true" />公开作品集 RC · 合成数据 · 剩余 23:47</span>
        </button>
      </div>
      <div className="topbar__actions">
        <button type="button" className="topbar__portfolio topbar__portfolio--desktop" onClick={onReset}>
          <ShieldCheck size={14} weight="duotone" aria-hidden="true" />
          <span>公开作品集 RC · 合成数据 · 23:47</span>
        </button>
        <button type="button" className="search-trigger" aria-label="全局搜索" onClick={onOpenSearch}>
          <MagnifyingGlass size={18} aria-hidden="true" />
          <span>搜索客户、设备、请求或工单</span>
          <kbd>⌘ K</kbd>
        </button>
        <IconButton label="通知中心" onClick={onOpenNotifications}>
          <Bell size={20} />
          <span className="unread-dot" />
        </IconButton>
        <button type="button" className="topbar__identity" aria-label={`切换当前身份：${current.person}，${current.label}`} onClick={onOpenSwitcher}>
          <Avatar role={role} size="sm" />
          <span><strong>{current.person}</strong><small>{current.label}</small></span>
          <CaretDown size={14} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

export function BottomNav({ role, currentScreen, onNavigate }) {
  const nav = (roleNavigation[role] ?? roleNavigation.customerAdmin).slice(0, 5);
  const icons = [House, ClipboardText, Wrench, BookOpenText, UserCircle];
  const shortLabels = role === "engineer"
    ? ["今日", "待接受", "勘察", "安装", "服务"]
    : ["概览", "设备", "服务", "资料", role === "customerAdmin" ? "成员" : "我的"];
  return (
    <nav className="bottom-nav" aria-label="移动端一级导航">
      {nav.map((id, index) => {
        const Icon = icons[index] ?? House;
        const screen = screensById[id];
        return (
          <button type="button" key={id} className={currentScreen === id ? "is-active" : ""} onClick={() => onNavigate(id)}>
            <Icon size={21} weight={currentScreen === id ? "fill" : "regular"} aria-hidden="true" />
            <span>{shortLabels[index] ?? screen.title}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function RoleSwitcher({ open, currentRole, onClose, onSelect }) {
  if (!open) return null;
  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal role-switcher" role="dialog" aria-modal="true" aria-labelledby="role-switcher-title">
        <div className="modal__header">
          <div><span className="eyebrow">服务端签发身份</span><h2 id="role-switcher-title">切换演示角色</h2></div>
          <IconButton label="关闭角色切换" onClick={onClose}><X size={20} /></IconButton>
        </div>
        <p className="modal__intro">切换后将按新身份的数据范围重新加载；对象级权限仍由服务端规则判断。</p>
        <div className="role-switcher__grid">
          {Object.entries(roleConfig).map(([key, config]) => (
            <button type="button" key={key} className={currentRole === key ? "is-selected" : ""} onClick={() => onSelect(key)}>
              <Avatar role={key} size="lg" />
              <span><strong>{config.person}</strong><b>{config.label}</b><small>{config.scope}</small></span>
              {currentRole === key ? <CheckCircle size={21} weight="fill" aria-label="当前身份" /> : <ArrowRight size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <div className="role-switcher__note"><ShieldCheck size={18} />角色切换不是权限预览开关，每次写入仍会重新验证身份。</div>
      </section>
    </div>
  );
}

export function SearchOverlay({ open, query, setQuery, onClose, onSelect }) {
  if (!open) return null;
  const options = [
    { type: "服务请求", title: "SR-20260809-003", detail: "青城云栖里民宿 · 第 3 台设备 · 安全危险", screen: "WL-DSP04" },
    { type: "工单", title: "WO-20260809-003", detail: "焦味并停止充电 · 待派工", screen: "WL-DSP06" },
    { type: "设备", title: "AC-CHG-3-101", detail: "MC-AC7 · 青城云栖里民宿 · 停用待检", screen: "WL-CUS03" },
    { type: "客户", title: "青城云栖里民宿", detail: "经营客户 · 4 台设备 · 1 个进行中服务", screen: "WL-SAL06" },
  ].filter((item) => `${item.title}${item.detail}${item.type}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="overlay overlay--search" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="search-modal" role="dialog" aria-modal="true" aria-label="全局搜索">
        <div className="search-modal__input">
          <MagnifyingGlass size={22} aria-hidden="true" />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索客户、站点、序列号、服务请求号或工单号" />
          <button type="button" onClick={onClose}>Esc</button>
        </div>
        <div className="search-modal__scope"><ShieldCheck size={16} />仅显示当前身份有权查看的对象，不可见对象不会出现在结果数量中。</div>
        <div className="search-results">
          {options.length ? options.map((item) => (
            <button type="button" key={item.title} onClick={() => onSelect(item.screen)}>
              <span className="search-results__type">{item.type}</span>
              <span><strong>{item.title}</strong><small>{item.detail}</small></span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          )) : <EmptyState icon={MagnifyingGlass} title="当前范围内没有结果" body="检查编号或名称，其他客户与其他沙箱不会出现在结果中。" />}
        </div>
      </section>
    </div>
  );
}

export function NotificationPanel({ open, onClose, onSelect }) {
  if (!open) return null;
  const notifications = [
    { tone: "danger", title: "新的安全危险服务请求", detail: "青城云栖里民宿 · 第 3 台设备", time: "09:26", screen: "WL-DSP04" },
    { tone: "warning", title: "派工邀请将在 3 分钟后到期", detail: "陈川 · WO-20260809-003", time: "09:38", screen: "WL-DSP07" },
    { tone: "neutral", title: "兼容接触器已完整预留", detail: "MC-C20 × 2 · 何平", time: "昨天", screen: "WL-WHS03" },
  ];
  return (
    <div className="drawer-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="通知中心">
        <div className="drawer__header"><div><span className="eyebrow">站内事件</span><h2>通知中心</h2></div><IconButton label="关闭通知" onClick={onClose}><X size={20} /></IconButton></div>
        <p className="drawer__note">标为已读只改变通知状态，不代表接受、批准或完成任务。</p>
        <div className="notification-list">
          {notifications.map((item) => (
            <button type="button" key={item.title} onClick={() => onSelect(item.screen)}>
              <span className={`notification-list__mark notification-list__mark--${item.tone}`} />
              <span><strong>{item.title}</strong><small>{item.detail}</small><time>{item.time}</time></span>
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}

export function DemoJourney({ open, mode = "quick", currentScreen, onClose, onSelect }) {
  if (!open) return null;
  const journey = mode === "full" ? fullJourney : quickJourney;
  const currentIndex = Math.max(0, journey.findIndex((step) => step.id === currentScreen));
  return (
    <div className="drawer-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="drawer drawer--journey" role="dialog" aria-modal="true" aria-label="主演示清单">
        <div className="drawer__header"><div><span className="eyebrow">{mode === "full" ? "完整演示 · 15–20 分钟" : "快速售后 · 5–7 分钟"}</span><h2>主演示清单</h2></div><IconButton label="关闭演示清单" onClick={onClose}><X size={20} /></IconButton></div>
        <div className="journey-progress"><span style={{ width: `${((currentIndex + 1) / journey.length) * 100}%` }} /><small>{currentIndex + 1} / {journey.length} 步</small></div>
        <ol className="journey-list">
          {journey.map((step, index) => {
            const config = roleConfig[step.role];
            const done = index < currentIndex;
            const active = index === currentIndex;
            return (
              <li key={`${step.id}-${index}`} className={`${done ? "is-done" : ""} ${active ? "is-active" : ""}`}>
                <button type="button" onClick={() => onSelect(step)}>
                  <span className="journey-list__index">{done ? <Check size={15} weight="bold" /> : index + 1}</span>
                  <Avatar role={step.role} size="sm" />
                  <span><strong>{step.label}</strong><small>{config.person} / {config.label}</small><em>{step.evidence}</em></span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
      </aside>
    </div>
  );
}

export function CommandModal({ command, onClose, onConfirm }) {
  if (!command) return null;
  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal command-modal" role="dialog" aria-modal="true" aria-labelledby="command-title">
        <div className="modal__header">
          <div><span className="eyebrow">业务命令 · 预期版本 V{command.version ?? 7}</span><h2 id="command-title">{command.title}</h2></div>
          <IconButton label="关闭命令面板" onClick={onClose}><X size={20} /></IconButton>
        </div>
        {command.danger ? <SafetyBanner compact>{command.safety ?? "此动作不会远程断电，必须保留现场安全证据。"}</SafetyBanner> : null}
        <div className="command-modal__object">
          <span>影响对象</span><strong>{command.object ?? "SR-20260809-003 · WO-20260809-003"}</strong>
        </div>
        <div className="command-modal__consequences">
          <span className="eyebrow">提交后的业务后果</span>
          <ul>{(command.effects ?? ["形成不可变业务事实与审计记录", "相关角色收到站内通知", "重复提交将返回原业务结果"]).map((item) => <li key={item}><CheckCircle size={18} weight="duotone" />{item}</li>)}</ul>
        </div>
        <label className="field"><span>原因 / 现场说明</span><textarea defaultValue={command.reason ?? "已核对当前对象、版本与现场证据，确认执行此业务动作。"} rows={3} /></label>
        <div className="command-modal__actions"><Button variant="secondary" onClick={onClose}>取消</Button><Button icon={ArrowRight} onClick={() => onConfirm(command)}>{command.confirmLabel ?? command.title}</Button></div>
      </section>
    </div>
  );
}

export function EvidenceViewer({ asset, onClose }) {
  if (!asset) return null;
  return (
    <div className="overlay evidence-viewer" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-modal="true" aria-label={asset.title}>
        <div className="modal__header"><div><span className="eyebrow">已提交 · 不可替换或删除</span><h2>{asset.title}</h2></div><IconButton label="关闭证据查看" onClick={onClose}><X size={20} /></IconButton></div>
        <img src={asset.src} alt={asset.title} />
        <div className="evidence-viewer__meta"><span>{asset.meta}</span><PriorityBadge tone="success">已重新编码 · EXIF 已移除</PriorityBadge></div>
      </section>
    </div>
  );
}

export function LoadingPanel({ label = "状态正在更新" }) {
  return <div className="loading-panel"><SpinnerGap size={22} className="spin" /><span><strong>{label}</strong><small>最近刷新 10:15:04 · 可手动刷新</small></span></div>;
}

export function Toast({ message, onClose }) {
  if (!message) return null;
  return (
    <div className="toast" role="status">
      <CheckCircle size={21} weight="fill" />
      <span><strong>业务动作已完成</strong><small>{message}</small></span>
      <IconButton label="关闭提示" onClick={onClose}><X size={17} /></IconButton>
    </div>
  );
}

export const sharedIcons = {
  ArrowRight,
  Bell,
  CheckCircle,
  Clock,
  Copy,
  DeviceMobile,
  DownloadSimple,
  FileText,
  Gauge,
  MapPin,
  Package,
  Printer,
  ShieldCheck,
  ShieldWarning,
  SlidersHorizontal,
  Storefront,
  UserSwitch,
  Warning,
  Wrench,
};
