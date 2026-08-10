"use client";

import {
  ArrowRight,
  ArrowsClockwise,
  Bell,
  CaretDown,
  CheckCircle,
  ClipboardText,
  FileText,
  Gauge,
  House,
  MagnifyingGlass,
  ShieldCheck,
  Siren,
  Users,
  Warning,
  Wrench,
  X,
} from "@phosphor-icons/react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  ApiError,
  DemoAuthorizationObjectListResponse,
  DemoAuthorizationObjectResponse,
  DemoIdentityResponse,
  SandboxResponse,
} from "@/lib/demo-api";
import { cn } from "@/lib/utils";
import chenChuan from "@/product-ui/prototype/public/assets/avatars/chen-chuan.jpg";
import hePing from "@/product-ui/prototype/public/assets/avatars/he-ping.jpg";
import linXia from "@/product-ui/prototype/public/assets/avatars/lin-xia.jpg";
import luoNing from "@/product-ui/prototype/public/assets/avatars/luo-ning.jpg";
import tangWei from "@/product-ui/prototype/public/assets/avatars/tang-wei.jpg";
import guYan from "@/product-ui/prototype/public/assets/avatars/gu-yan.jpg";
import xuZheng from "@/product-ui/prototype/public/assets/avatars/xu-zheng.jpg";
import zhouLan from "@/product-ui/prototype/public/assets/avatars/zhou-lan.jpg";

type ShellState =
  | { status: "loading" }
  | {
      status: "ready";
      sandbox: SandboxResponse;
      objects: DemoAuthorizationObjectResponse[];
    }
  | { status: "error"; error: ApiError };

const identityAssets: Record<string, StaticImageData> = {
  sales: linXia,
  dispatch: luoNing,
  engineer: chenChuan,
  warehouse: hePing,
  supervisor: xuZheng,
  customer_admin: zhouLan,
  customer_operator: tangWei,
  reviewer: guYan,
};

const salesNavigation = [
  ["销售工作台", Gauge, "WL-SAL01"],
  ["线索", ClipboardText, "WL-SAL02"],
  ["客户", Users, "WL-SAL05"],
  ["安装合同", FileText, "WL-SAL07"],
  ["服务合同", ShieldCheck, "WL-SAL10"],
  ["安装跟踪", Wrench, "WL-SAL06"],
] as const;

const customerAdminNavigation = [
  ["客户概览", House, "WL-CUS01"],
  ["站点与设备", Gauge, "WL-CUS02"],
  ["服务请求详情", Wrench, "WL-CUS05"],
  ["合同与验收资料", FileText, "WL-CUS13"],
  ["成员", Users, "WL-CUS14"],
] as const;

type NavigationItem = readonly [string, typeof House, string];

const navigationByIdentity: Record<string, readonly NavigationItem[]> = {
  sales: salesNavigation,
  dispatch: [
    ["调度工作台", Gauge, "WL-DSP01"],
    ["服务请求", ClipboardText, "WL-DSP03"],
    ["工单", Wrench, "WL-DSP05"],
    ["排期", FileText, "WL-DSP02"],
    ["勘察与安装", ShieldCheck, "WL-DSP08"],
  ],
  engineer: [
    ["今日", House, "WL-ENG01"],
    ["待接受", ClipboardText, "WL-ENG02"],
    ["勘察", FileText, "WL-ENG03"],
    ["安装", Wrench, "WL-ENG05"],
    ["服务", ShieldCheck, "WL-ENG07"],
    ["我的备件", Gauge, "WL-ENG12"],
  ],
  warehouse: [
    ["仓库工作台", Gauge, "WL-WHS01"],
    ["备件申请", ClipboardText, "WL-WHS02"],
    ["库存", ShieldCheck, "WL-WHS07"],
    ["发放与退回", Wrench, "WL-WHS04"],
    ["盘点", FileText, "WL-WHS08"],
  ],
  supervisor: [
    ["主管工作台", Gauge, "WL-SUP01"],
    ["服务监督", Siren, "WL-SUP02"],
    ["审批", ClipboardText, "WL-SUP03"],
    ["运营指标", FileText, "WL-SUP10"],
    ["设备与权益", ShieldCheck, "WL-SUP08"],
    ["人员能力", Users, "WL-SUP09"],
    ["审计与导出", FileText, "WL-SUP12"],
  ],
  customer_admin: customerAdminNavigation,
  customer_operator: [
    ["客户概览", House, "WL-CUS01"],
    ["站点与设备", Gauge, "WL-CUS02"],
    ["服务请求详情", Wrench, "WL-CUS05"],
    ["合同与验收资料", FileText, "WL-CUS13"],
  ],
  reviewer: [
    ["质保争议复核", ShieldCheck, "WL-SUP05"],
    ["审计证据", FileText, "WL-SUP12"],
  ],
};

const factChain = [
  "线索",
  "勘察",
  "安装合同",
  "安装项目",
  "设备",
  "服务权益",
  "服务请求",
  "工单/访问",
  "备件",
  "客户验收",
];

function useRemaining(expiresAt?: string) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return useMemo(() => {
    if (!expiresAt) return "--:--";
    const remaining = Math.max(0, new Date(expiresAt).getTime() - now);
    const hours = Math.floor(remaining / 3_600_000);
    const minutes = Math.floor((remaining % 3_600_000) / 60_000);
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }, [expiresAt, now]);
}

function FullHistoryEntry() {
  return (
    <div className="screen-content">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL03</span>
            <Badge tone="accent">P0</Badge>
            <Badge tone="success">已转化</Badge>
          </div>
          <span className="eyebrow">LEAD-20260210-007 · 林夏 / 销售</span>
          <h1>线索详情</h1>
          <p>跟进、阶段历史、负责人、重复提示与关联结果</p>
        </div>
        <Button>记录本次跟进</Button>
      </header>

      <div className="detail-grid">
        <section className="surface ledger-panel">
          <span className="eyebrow">不可删除的来源记录</span>
          <h2>青城云栖里民宿</h2>
          <dl className="detail-list">
            <div>
              <dt>来源</dt>
              <dd>合作伙伴转介</dd>
            </div>
            <div>
              <dt>首次联系</dt>
              <dd>约 210 天前</dd>
            </div>
            <div>
              <dt>负责人</dt>
              <dd>林夏</dd>
            </div>
            <div>
              <dt>下一步</dt>
              <dd>已完成转化</dd>
            </div>
            <div>
              <dt>关联客户</dt>
              <dd>青城云栖里民宿</dd>
            </div>
            <div>
              <dt>首个站点</dt>
              <dd>都江堰市青城山镇 · 合成地址</dd>
            </div>
          </dl>
          <div className="permission-note">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              <strong>相似项已核对</strong>
              <small>“青城云栖民宿”名称相似，但站点与联系人不一致。</small>
            </span>
          </div>
        </section>

        <section className="surface ledger-panel">
          <span className="eyebrow">阶段历史</span>
          <h2>跟进与转化</h2>
          <ol className="timeline">
            <li>
              <time>约 210 天前</time>
              <span>
                <strong>创建线索</strong>
                <small>合作伙伴转介，计划安装 4 台设备。</small>
                <em>林夏</em>
              </span>
            </li>
            <li>
              <time>约 204 天前</time>
              <span>
                <strong>完成现场需求沟通</strong>
                <small>确认经营客户、首个站点与必要联系人。</small>
                <em>林夏</em>
              </span>
            </li>
            <li className="is-current">
              <time>约 198 天前</time>
              <span>
                <strong>线索转化</strong>
                <small>创建客户、联系人和站点；原线索保留。</small>
                <em>林夏</em>
              </span>
            </li>
          </ol>
        </section>
      </div>

      <div className="fact-chain fact-chain--shell" aria-label="业务事实链">
        {factChain.map((fact, index) => (
          <div
            className={cn("fact-chain__step", index === 0 && "is-active")}
            key={fact}
          >
            <CheckCircle size={17} weight="duotone" aria-hidden="true" />
            <span>{fact}</span>
            {index < factChain.length - 1 ? (
              <ArrowRight
                className="fact-chain__arrow"
                size={12}
                aria-hidden="true"
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickServiceEntry() {
  return (
    <div className="screen-content mobile-focus">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-CUS04</span>
            <Badge tone="accent">P0</Badge>
            <Badge>草稿</Badge>
          </div>
          <span className="eyebrow">周岚 / 客户管理员 · 青城云栖里民宿</span>
          <h1>提交服务请求</h1>
          <p>从本人客户拥有的设备选择并报告观察到的故障症状</p>
        </div>
      </header>

      <div className="safety-banner">
        <Siren size={26} weight="fill" aria-hidden="true" />
        <div>
          <strong>发现焦味时请立即停止使用设备，并等待专业人员检查。</strong>
          <span>停用待检，不代表设备已远程断电。</span>
        </div>
      </div>

      <div className="detail-grid quick-entry-grid">
        <section className="surface ledger-panel">
          <span className="eyebrow">当前设备</span>
          <h2>青城云栖里民宿 · 第 3 台设备</h2>
          <dl className="detail-list">
            <div>
              <dt>设备序列号</dt>
              <dd>AC-CHG-3-101</dd>
            </div>
            <div>
              <dt>产品型号</dt>
              <dd>MC-AC7 交流充电设备</dd>
            </div>
            <div>
              <dt>安装位置</dt>
              <dd>民宿后院停车区</dd>
            </div>
            <div>
              <dt>服务权益</dt>
              <dd>优先服务 · 设备质保有效</dd>
            </div>
          </dl>
        </section>
        <section className="surface ledger-panel next-step-panel">
          <span className="eyebrow">导览入口</span>
          <h2>报告观察到的症状</h2>
          <p>
            客户只报告可观察现象；故障严重度和处理优先级由服务端规则与授权人员判断。
          </p>
          <Button>
            继续填写服务请求 <ArrowRight size={18} aria-hidden="true" />
          </Button>
        </section>
      </div>
    </div>
  );
}

function IdentityLanding({
  identity,
  screenId,
}: {
  identity: DemoIdentityResponse;
  screenId: string;
}) {
  return (
    <div className="screen-content identity-landing">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>{screenId}</span>
            <Badge tone="accent">
              {screenId === identity.landingScreen
                ? "服务端落点"
                : "共享身份壳"}
            </Badge>
          </div>
          <span className="eyebrow">
            {identity.displayName} / {identity.role}
          </span>
          <h1>{identity.role}工作台</h1>
          <p>{identity.responsibility}</p>
        </div>
        <Button>进入最高优先待办</Button>
      </header>

      <div className="identity-summary-grid">
        <section className="surface ledger-panel identity-responsibility">
          <span className="eyebrow">当前责任</span>
          <h2>{identity.responsibility}</h2>
          <dl className="detail-list">
            <div>
              <dt>当前人物</dt>
              <dd>{identity.displayName}</dd>
            </div>
            <div>
              <dt>角色</dt>
              <dd>{identity.role}</dd>
            </div>
            <div>
              <dt>对象范围</dt>
              <dd>{identity.scope}</dd>
            </div>
            <div>
              <dt>切换落点</dt>
              <dd>{identity.landingScreen}</dd>
            </div>
          </dl>
          <div className="permission-note">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              <strong>服务端身份正在生效</strong>
              <small>
                列表、详情与命令都从当前会话重新推导对象范围；载荷中的角色或客户字段不会改变权限。
              </small>
            </span>
          </div>
        </section>

        <section className="surface ledger-panel identity-next-step">
          <span className="eyebrow">下一责任</span>
          <h2>从本角色最高优先事项继续</h2>
          <p>
            共享事实链保持不变，但这里只显示当前职责允许查看和处理的对象；不可见对象统一表现为未找到。
          </p>
          <div className="identity-rule-list">
            <span>
              <CheckCircle size={18} weight="fill" aria-hidden="true" />
              对象可见性由服务端身份与成员关系决定
            </span>
            <span>
              <CheckCircle size={18} weight="fill" aria-hidden="true" />
              可见对象上的无权动作明确返回 403
            </span>
            <span>
              <CheckCircle size={18} weight="fill" aria-hidden="true" />
              写入重新验证身份版本、CSRF 与频率窗口
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

function RequestStatesScreen({
  identity,
  onSwitchIdentity,
  onReturn,
}: {
  identity: DemoIdentityResponse;
  onSwitchIdentity(trigger: HTMLElement): void;
  onReturn(): void;
}) {
  const states = [
    {
      code: "403",
      title: "当前角色不能执行此动作",
      body: "对象可见，但当前角色没有执行权限。允许角色由对象职责决定。",
      action: "切换身份",
      onAction: onSwitchIdentity,
    },
    {
      code: "404",
      title: "未找到",
      body: "对象不存在、已过期，或不在当前身份可见范围内。",
      action: "返回工作台",
      onAction: onReturn,
    },
    {
      code: "409",
      title: "身份或记录已经变化",
      body: "旧标签页不会沿用原身份写入。刷新后可根据最新事实继续。",
      action: "刷新最新状态",
      onAction: () => window.location.reload(),
    },
    {
      code: "429",
      title: "请求过于频繁",
      body: "请按响应中的稍后重试时间继续。关联编号不会包含令牌或联系方式。",
      action: "稍后重试",
      onAction: onReturn,
    },
  ];

  return (
    <div className="screen-content request-states-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-G09</span>
            <Badge tone="accent">P0</Badge>
          </div>
          <span className="eyebrow">
            {identity.displayName} / {identity.role}
          </span>
          <h1>通用请求状态</h1>
          <p>
            {identity.scope} · {identity.responsibility} · 切换后落点{" "}
            {identity.landingScreen}
          </p>
        </div>
      </header>
      <div className="request-state-gallery">
        {states.map((state) => (
          <section className="surface request-state-card" key={state.code}>
            <span className="request-state-card__code">{state.code}</span>
            <Warning size={26} weight="duotone" aria-hidden="true" />
            <h2>{state.title}</h2>
            <p>{state.body}</p>
            <Button
              variant="secondary"
              onClick={(event) => state.onAction(event.currentTarget)}
            >
              {state.code === "409" ? (
                <ArrowsClockwise size={18} aria-hidden="true" />
              ) : null}
              {state.action}
            </Button>
          </section>
        ))}
      </div>
    </div>
  );
}

function pageHasUnsavedFormDraft() {
  return Array.from(document.forms).some((form) =>
    Array.from(form.elements).some((control) => {
      if (control instanceof HTMLInputElement) {
        if (["button", "hidden", "reset", "submit"].includes(control.type))
          return false;
        if (["checkbox", "radio"].includes(control.type))
          return control.checked !== control.defaultChecked;
        return control.value !== control.defaultValue;
      }
      if (control instanceof HTMLTextAreaElement)
        return control.value !== control.defaultValue;
      if (control instanceof HTMLSelectElement) {
        return Array.from(control.options).some(
          (option) => option.selected !== option.defaultSelected,
        );
      }
      return false;
    }),
  );
}

function RoleIdentitySwitcher({
  identities,
  currentIdentity,
  error,
  switchingIdentity,
  onClose,
  onSelect,
}: {
  identities: DemoIdentityResponse[];
  currentIdentity: DemoIdentityResponse;
  error?: ApiError;
  switchingIdentity?: string;
  onClose(): void;
  onSelect(identity: DemoIdentityResponse): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [pendingIdentity, setPendingIdentity] =
    useState<DemoIdentityResponse>();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const focusFrame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLElement>("[data-initial-focus]")
        ?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(focusFrame);
    };
  }, [onClose]);

  const requestIdentitySwitch = (identity: DemoIdentityResponse) => {
    if (
      identity.identityKey !== currentIdentity.identityKey &&
      pageHasUnsavedFormDraft()
    ) {
      setPendingIdentity(identity);
      return;
    }
    onSelect(identity);
  };

  return (
    <div
      className="identity-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="identity-switcher"
        role="dialog"
        aria-modal="true"
        aria-labelledby="identity-switcher-title"
      >
        <div className="identity-switcher__header">
          <div>
            <span className="eyebrow">服务端签发身份</span>
            <h2 id="identity-switcher-title">切换演示角色</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            data-initial-focus
            aria-label="关闭角色切换"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p className="identity-switcher__intro">
          切换后将按新身份的数据范围重新加载并进入服务端落点；对象级权限仍由服务端规则判断。
        </p>
        {pendingIdentity ? (
          <div className="identity-switcher__draft" role="alert">
            <Warning size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>当前页面有未提交草稿</strong>
              <small>
                返回页面保存草稿，或明确放弃后切换到
                {pendingIdentity.displayName}。
              </small>
            </span>
            <div>
              <Button variant="secondary" onClick={onClose}>
                返回保存草稿
              </Button>
              <Button
                onClick={() => {
                  const identity = pendingIdentity;
                  setPendingIdentity(undefined);
                  onSelect(identity);
                }}
              >
                放弃草稿并切换
              </Button>
            </div>
          </div>
        ) : null}
        {error ? (
          <div className="identity-switcher__error" role="alert">
            <Warning size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>{error.message}</strong>
              {error.correlationId ? (
                <small>关联编号：{error.correlationId}</small>
              ) : null}
            </span>
          </div>
        ) : null}
        <div className="identity-switcher__grid">
          {identities.map((identity) => {
            const isCurrent =
              currentIdentity.identityKey === identity.identityKey;
            const avatar = identityAssets[identity.identityKey] ?? zhouLan;
            return (
              <button
                type="button"
                className={isCurrent ? "is-selected" : undefined}
                key={identity.identityKey}
                disabled={Boolean(switchingIdentity)}
                onClick={() => requestIdentitySwitch(identity)}
              >
                <Image className="avatar avatar--lg" src={avatar} alt="" />
                <span>
                  <span className="identity-switcher__role-line">
                    <strong>{identity.displayName}</strong>
                    <b>{identity.role}</b>
                  </span>
                  <small>
                    {identity.scope} · 落点 {identity.landingScreen}
                  </small>
                  <em>{identity.responsibility}</em>
                </span>
                {isCurrent ? (
                  <CheckCircle size={21} weight="fill" aria-label="当前身份" />
                ) : (
                  <ArrowRight size={18} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
        <div className="identity-switcher__note">
          <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
          角色切换不是权限预览开关；未提交草稿不会跨身份保留，成功后清除旧身份页面状态，每次写入重新验证身份。
        </div>
      </section>
    </div>
  );
}

function ShellError({ error }: { error: ApiError }) {
  const expired = [
    "sandbox_not_found",
    "sandbox_session_missing",
    "sandbox_session_invalid",
  ].includes(error.error);
  const identityChanged = error.error === "identity_changed";

  return (
    <main className="expired-page">
      <div className="portfolio-banner portfolio-banner--compact">
        <strong>公开作品集 RC · 合成数据 · 非生产用途</strong>
      </div>
      <section>
        {expired ? (
          <ShieldCheck size={46} weight="duotone" aria-hidden="true" />
        ) : (
          <Warning size={46} weight="duotone" aria-hidden="true" />
        )}
        <span className="eyebrow">
          {expired ? "演示沙箱不可用" : "可恢复请求状态"}
        </span>
        <h1>
          {expired
            ? "当前代次不存在或已失效。"
            : identityChanged
              ? "身份已经变化。"
              : "暂时无法读取演示沙箱。"}
        </h1>
        <p>
          {error.message}
          {expired ? "。这里不会泄露旧对象是否曾经存在。" : null}
        </p>
        {error.correlationId ? (
          <small className="expired-page__correlation">
            关联编号：{error.correlationId}
          </small>
        ) : null}
        {expired ? (
          <Link className="button-link" href="/demo">
            创建新沙箱
          </Link>
        ) : (
          <Button onClick={() => window.location.reload()}>
            {identityChanged ? "刷新最新身份" : "安全重试"}
          </Button>
        )}
      </section>
    </main>
  );
}

export function SandboxShell({
  expectedSandboxId,
  initialScreen,
}: {
  expectedSandboxId: string;
  initialScreen?: string;
}) {
  const [state, setState] = useState<ShellState>({ status: "loading" });
  const [selectedScreen, setSelectedScreen] = useState(initialScreen);
  const [switcherOpen, setSwitcherOpen] = useState(initialScreen === "WL-G05");
  const [switchError, setSwitchError] = useState<ApiError>();
  const [switchingIdentity, setSwitchingIdentity] = useState<string>();
  const switcherReturnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      fetch("/api/sandboxes/current", {
        cache: "no-store",
        signal: controller.signal,
      }),
      fetch("/api/objects", {
        cache: "no-store",
        signal: controller.signal,
      }),
    ])
      .then(async ([sandboxResponse, objectsResponse]) => {
        const sandboxPayload = (await sandboxResponse.json()) as
          SandboxResponse | ApiError;
        if (!sandboxResponse.ok) throw sandboxPayload;
        if (
          (sandboxPayload as SandboxResponse).sandboxId !== expectedSandboxId
        ) {
          throw {
            error: "sandbox_not_found",
            message: "演示沙箱不存在或已失效",
          } satisfies ApiError;
        }
        const objectsPayload = (await objectsResponse.json()) as
          DemoAuthorizationObjectListResponse | ApiError;
        if (!objectsResponse.ok) throw objectsPayload;
        const currentSandbox = sandboxPayload as SandboxResponse;
        const authorizedObjects =
          objectsPayload as DemoAuthorizationObjectListResponse;
        if (
          authorizedObjects.identity.identityKey !==
            currentSandbox.currentIdentity.identityKey ||
          authorizedObjects.identity.identityRevision !==
            currentSandbox.identityRevision
        ) {
          throw {
            error: "identity_changed",
            message: "读取期间身份已经变化，请刷新后继续",
          } satisfies ApiError;
        }
        setState({
          status: "ready",
          sandbox: currentSandbox,
          objects: authorizedObjects.objects,
        });
      })
      .catch((error: ApiError | DOMException) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setState({
          status: "error",
          error:
            "error" in error
              ? error
              : {
                  error: "sandbox_read_failed",
                  message: "暂时无法读取演示沙箱",
                },
        });
      });
    return () => controller.abort();
  }, [expectedSandboxId]);

  const remaining = useRemaining(
    state.status === "ready" ? state.sandbox.expiresAt : undefined,
  );

  if (state.status === "loading") {
    return (
      <main className="shell-loading" aria-live="polite">
        <ShieldCheck size={38} weight="duotone" aria-hidden="true" />
        <strong>正在读取真实演示沙箱</strong>
        <span>身份、导览入口与到期时间来自 PostgreSQL。</span>
      </main>
    );
  }
  if (state.status === "error") return <ShellError error={state.error} />;

  const { sandbox, objects } = state;
  const identity = sandbox.currentIdentity;
  const contextObject =
    objects.find((object) => object.objectKey === "SR-20260809-003") ??
    objects[0];
  const avatar = identityAssets[identity.identityKey] ?? zhouLan;
  const navigation =
    navigationByIdentity[identity.identityKey] ?? salesNavigation;
  const selectedNavigationScreen = navigation.some(
    ([, , screenId]) => screenId === selectedScreen,
  );
  const activeScreen =
    selectedScreen === "WL-G03" ||
    selectedScreen === "WL-G05" ||
    selectedScreen === "WL-G09"
      ? selectedScreen
      : selectedNavigationScreen && selectedScreen
        ? selectedScreen
        : selectedScreen === identity.landingScreen
          ? selectedScreen
          : !selectedScreen &&
              ((identity.identityKey === "sales" &&
                sandbox.tourEntry === "WL-SAL03") ||
                (identity.identityKey === "customer_admin" &&
                  sandbox.tourEntry === "WL-CUS04"))
            ? sandbox.tourEntry
            : identity.landingScreen;
  const matchingNavigationIndex = navigation.findIndex(
    ([, , screenId]) => screenId === activeScreen,
  );
  const activeNavigationIndex =
    matchingNavigationIndex >= 0
      ? matchingNavigationIndex
      : activeScreen === "WL-SAL03"
        ? 1
        : activeScreen === "WL-CUS04"
          ? 2
          : 0;

  const navigateScreen = (screen: string) => {
    setSelectedScreen(screen);
    window.history.pushState(
      {},
      "",
      `/sandbox/${sandbox.sandboxId}?screen=${screen}`,
    );
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const closeSwitcher = () => {
    setSwitcherOpen(false);
    setSwitchError(undefined);
    const returnFocus =
      switcherReturnFocus.current ??
      document.querySelector<HTMLElement>("[data-identity-switch-trigger]");
    window.requestAnimationFrame(() => returnFocus?.focus());
  };

  const openSwitcher = (trigger?: HTMLElement) => {
    switcherReturnFocus.current = trigger ?? null;
    setSwitchError(undefined);
    setSwitcherOpen(true);
  };

  const switchIdentity = async (nextIdentity: DemoIdentityResponse) => {
    if (nextIdentity.identityKey === identity.identityKey) {
      closeSwitcher();
      return;
    }
    setSwitchingIdentity(nextIdentity.identityKey);
    setSwitchError(undefined);
    try {
      const response = await fetch("/api/identities/switch", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-weilu-csrf-token": sandbox.csrfToken,
        },
        body: JSON.stringify({
          identityKey: nextIdentity.identityKey,
          identityRevision: sandbox.identityRevision,
        }),
      });
      const payload = (await response.json()) as SandboxResponse | ApiError;
      if (!response.ok) throw payload;
      const switched = payload as SandboxResponse;
      window.location.replace(
        `/sandbox/${switched.sandboxId}?screen=${switched.currentIdentity.landingScreen}`,
      );
    } catch (error) {
      setSwitchError(
        error && typeof error === "object" && "error" in error
          ? (error as ApiError)
          : {
              error: "identity_switch_failed",
              message: "暂时无法切换演示身份",
            },
      );
      setSwitchingIdentity(undefined);
    }
  };

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link
          className="wordmark wordmark--app"
          href="/"
          aria-label="返回维履公开入口"
        >
          <span>维履</span>
          <small>Weilu Service</small>
        </Link>
        <nav className="sidebar__nav" aria-label={`${identity.role}一级导航`}>
          {navigation.map(([label, Icon, screenId], index) => (
            <button
              className={
                activeScreen !== "WL-G09" && index === activeNavigationIndex
                  ? "is-active"
                  : undefined
              }
              type="button"
              key={label}
              aria-current={
                activeScreen !== "WL-G09" && index === activeNavigationIndex
                  ? "page"
                  : undefined
              }
              onClick={() => navigateScreen(screenId)}
            >
              <Icon size={19} weight="duotone" aria-hidden="true" />
              {label}
            </button>
          ))}
          <button
            className={activeScreen === "WL-G09" ? "is-active" : undefined}
            type="button"
            aria-current={activeScreen === "WL-G09" ? "page" : undefined}
            onClick={() => navigateScreen("WL-G09")}
          >
            <Warning size={19} weight="duotone" aria-hidden="true" />
            请求状态
          </button>
        </nav>
        <div className="sidebar__footer">
          <button className="journey-shortcut" type="button">
            <ClipboardText size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>主演示清单</strong>
              <small>
                {sandbox.mode === "full" ? "1 / 15 步" : "1 / 10 步"}
              </small>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button
            className="identity-card"
            type="button"
            onClick={(event) => openSwitcher(event.currentTarget)}
          >
            <Image
              className="avatar avatar--md"
              src={avatar}
              alt={`${identity.displayName}，${identity.role}`}
            />
            <span>
              <strong>{identity.displayName}</strong>
              <small>{identity.role}</small>
            </span>
            <CaretDown size={15} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className="app-column">
        <header className="topbar">
          {contextObject ? (
            <button className="topbar__context" type="button">
              <span>{contextObject.customerName}</span>
              <small>
                {contextObject.title} · {contextObject.objectKey}
              </small>
            </button>
          ) : (
            <div
              className="topbar__context"
              aria-label="当前身份没有可见业务对象"
            >
              <span>当前身份范围</span>
              <small>没有可见业务对象</small>
            </div>
          )}
          <div className="topbar__mobile-brand">
            <strong>
              {identity.displayName} · {identity.role}
            </strong>
            <small>公开作品集 RC · 合成数据</small>
          </div>
          <div className="topbar__actions">
            <button
              className="topbar__portfolio"
              type="button"
              onClick={() => navigateScreen("WL-G09")}
            >
              <ShieldCheck size={15} weight="duotone" aria-hidden="true" />
              公开作品集 RC · 合成数据 · {remaining}
            </button>
            <button
              className="search-trigger"
              type="button"
              aria-label="全局搜索"
            >
              <MagnifyingGlass size={18} aria-hidden="true" />
              <span>搜索客户、设备、请求或工单</span>
              <kbd>⌘ K</kbd>
            </button>
            <button className="icon-button" type="button" aria-label="通知中心">
              <Bell size={20} aria-hidden="true" />
              <span className="unread-dot" />
            </button>
            <button
              className="topbar__identity"
              type="button"
              data-identity-switch-trigger
              aria-label={`切换当前身份：${identity.displayName}，${identity.role}`}
              onClick={(event) => openSwitcher(event.currentTarget)}
            >
              <Image className="avatar avatar--sm" src={avatar} alt="" />
              <span>
                <strong>{identity.displayName}</strong>
                <small>{identity.role}</small>
              </span>
              <CaretDown size={14} aria-hidden="true" />
            </button>
          </div>
        </header>

        <section className="app-main">
          {activeScreen === "WL-G09" ? (
            <RequestStatesScreen
              identity={identity}
              onSwitchIdentity={(trigger) => openSwitcher(trigger)}
              onReturn={() => navigateScreen(identity.landingScreen)}
            />
          ) : activeScreen === "WL-SAL03" ? (
            <FullHistoryEntry />
          ) : activeScreen === "WL-CUS04" ? (
            <QuickServiceEntry />
          ) : (
            <IdentityLanding identity={identity} screenId={activeScreen} />
          )}
        </section>

        <nav className="bottom-nav" aria-label="移动一级导航">
          {navigation.slice(0, 5).map(([label, Icon, screenId], index) => (
            <button
              className={
                activeScreen !== "WL-G09" && index === activeNavigationIndex
                  ? "is-active"
                  : undefined
              }
              type="button"
              key={label}
              onClick={() => navigateScreen(screenId)}
            >
              <Icon size={20} weight="duotone" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
      {switcherOpen ? (
        <RoleIdentitySwitcher
          identities={sandbox.availableIdentities}
          currentIdentity={identity}
          error={switchError}
          switchingIdentity={switchingIdentity}
          onClose={closeSwitcher}
          onSelect={(nextIdentity) => void switchIdentity(nextIdentity)}
        />
      ) : null}
    </main>
  );
}
