"use client";

import {
  ArrowRight,
  ArrowsClockwise,
  Bell,
  CaretDown,
  CheckCircle,
  ClipboardText,
  Clock,
  FileText,
  Gauge,
  Headset,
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
import { useEffect, useRef, useState } from "react";

import { DemoJourneyPanel } from "@/components/demo/demo-journey-panel";
import { SandboxResetDialog } from "@/components/demo/sandbox-reset-dialog";
import { InstallationAcceptanceWorkspace } from "@/components/customer/installation-acceptance-workspace";
import { MembershipWorkspace } from "@/components/customer/membership-workspace";
import { CustomerRemoteResolutionWorkspace } from "@/components/customer/remote-resolution-workspace";
import { ServiceRequestWorkspace } from "@/components/customer/service-request-workspace";
import { CustomerTemporaryRestorationWorkspace } from "@/components/customer/temporary-restoration-workspace";
import { CustomerPaidRepairWorkspace } from "@/components/customer/paid-repair-workspace";
import { AssistedServiceRequestWorkspace } from "@/components/dispatch/assisted-service-request-workspace";
import { DispatchInvitationWorkspace } from "@/components/dispatch/dispatch-invitation-workspace";
import { DispatchServiceVisitsWorkspace } from "@/components/dispatch/service-visits-workspace";
import { DispatchTriageWorkspace } from "@/components/dispatch/dispatch-triage-workspace";
import { EngineerDispatchInvitationWorkspace } from "@/components/engineer/dispatch-invitation-workspace";
import { EngineerRemoteServiceWorkspace } from "@/components/engineer/remote-service-workspace";
import { EngineerPhysicalIsolationWorkspace } from "@/components/engineer/physical-isolation-workspace";
import { EngineerServiceVisitWorkspace } from "@/components/engineer/service-visit-workspace";
import { EngineerDiagnosisWorkspace } from "@/components/engineer/diagnosis-workspace";
import { InstallationContractWorkspace } from "@/components/contracts/installation-contract-workspace";
import { ServiceContractWorkspace } from "@/components/contracts/service-contract-workspace";
import { InstallationProjectWorkspace } from "@/components/installations/installation-project-workspace";
import {
  ChangeGovernanceWorkspace,
  InstallationChangePermissionWorkspace,
  SupervisorApprovalWorkspace,
} from "@/components/governance/change-governance-workspace";
import { LeadWorkspace } from "@/components/sales/lead-workspace";
import { SurveyWorkspace } from "@/components/surveys/survey-workspace";
import { SlaSupervisionWorkspace } from "@/components/supervisor/sla-supervision-workspace";
import { WarrantyClassificationWorkspace } from "@/components/supervisor/warranty-classification-workspace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  demoJourneys,
  normalizeApiError,
  readApiResponse,
  type ApiError,
  type DemoAuthorizationObjectListResponse,
  type DemoAuthorizationObjectResponse,
  type DemoIdentityResponse,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  journeyFailureKeepsPanelOpen,
  type JourneyAction,
} from "@/lib/demo-journey-state";
import { readCurrentSandboxBundle } from "@/lib/sandbox-client-api";
import {
  isSandboxUnavailableError,
  needsServerExpiryVerification,
  sandboxIdentityChanged,
  selectSandboxContextObject,
} from "@/lib/sandbox-client-state";
import {
  getSandboxLifecycle,
  type SandboxLifecycle,
} from "@/lib/sandbox-lifecycle";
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

type ExpiryVerification = "idle" | "checking" | "server-active" | "expired";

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
  ["资料更正", ArrowsClockwise, "WL-SAL12"],
  ["安装合同", FileText, "WL-SAL07"],
  ["服务合同", ShieldCheck, "WL-SAL10"],
  ["安装跟踪", Wrench, "WL-SAL06"],
] as const;

const customerAdminNavigation = [
  ["客户概览", House, "WL-CUS01"],
  ["站点与设备", Gauge, "WL-CUS02"],
  ["服务合同与权益", ShieldCheck, "WL-CUS13"],
  ["服务请求详情", Wrench, "WL-CUS05"],
  ["付费维修", FileText, "WL-CUS09"],
  ["临时方案确认", Headset, "WL-CUS07"],
  ["安装合同确认", FileText, "WL-CUS11"],
  ["安装变更", ArrowsClockwise, "WL-CUS16"],
  ["安装验收", CheckCircle, "WL-CUS12"],
  ["成员", Users, "WL-CUS14"],
] as const;

type NavigationItem = readonly [string, typeof House, string];

const navigationByIdentity: Record<string, readonly NavigationItem[]> = {
  sales: salesNavigation,
  dispatch: [
    ["调度工作台", Gauge, "WL-DSP01"],
    ["服务请求队列", Siren, "WL-DSP03"],
    ["协助报修", ClipboardText, "WL-DSP10"],
    ["候选与邀请", Wrench, "WL-DSP07"],
    ["工单", FileText, "WL-DSP05"],
    ["服务访问", ShieldCheck, "WL-DSP08"],
  ],
  engineer: [
    ["今日", House, "WL-ENG01"],
    ["待接受", ClipboardText, "WL-ENG02"],
    ["勘察", FileText, "WL-ENG03"],
    ["安装", Wrench, "WL-ENG05"],
    ["服务", ShieldCheck, "WL-ENG07"],
    ["诊断", FileText, "WL-ENG09"],
    ["远程服务", Headset, "WL-ENG13"],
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
    ["质保判定", ShieldCheck, "WL-SUP04"],
    ["工单例外", Wrench, "WL-SUP06"],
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
    ["付费维修", FileText, "WL-CUS09"],
    ["临时方案确认", Headset, "WL-CUS07"],
    ["安装合同确认", FileText, "WL-CUS11"],
    ["服务合同与权益", ShieldCheck, "WL-CUS13"],
  ],
  reviewer: [
    ["质保争议复核", ShieldCheck, "WL-SUP05"],
    ["审计证据", FileText, "WL-SUP12"],
  ],
};

function useSandboxLifecycle(
  expiresAt?: string,
  clockOffsetMs = 0,
): SandboxLifecycle {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const interval = window.setInterval(tick, 30_000);
    const expiresAtMs = new Date(expiresAt).getTime();
    const thresholdTimers = [60 * 60_000, 10 * 60_000, 0].flatMap(
      (threshold) => {
        const delay = expiresAtMs - (Date.now() + clockOffsetMs) - threshold;
        return delay > 0 ? [window.setTimeout(tick, delay)] : [];
      },
    );
    return () => {
      window.clearInterval(interval);
      thresholdTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [clockOffsetMs, expiresAt]);

  return expiresAt
    ? getSandboxLifecycle(expiresAt, now + clockOffsetMs)
    : {
        phase: "normal",
        remainingMs: Number.POSITIVE_INFINITY,
        display: "--:--",
      };
}

function journeyProgress(sandbox: SandboxResponse) {
  return (
    sandbox.journey ?? {
      revision: 0,
      currentStep: 0,
      completedSteps: [],
      dismissed: false,
      status: "active" as const,
    }
  );
}

function sandboxSnapshotIdentityChanged(
  current: SandboxResponse,
  next: SandboxResponse,
) {
  return sandboxIdentityChanged(
    {
      identityKey: current.currentIdentity.identityKey,
      identityRevision: current.identityRevision,
    },
    {
      identityKey: next.currentIdentity.identityKey,
      identityRevision: next.identityRevision,
    },
  );
}

function restoreVisibleTriggerFocus(
  preferred: HTMLElement | null,
  selector: string,
) {
  window.requestAnimationFrame(() => {
    const fallback = Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    ).find((candidate) => candidate.getClientRects().length > 0);
    const target =
      preferred && preferred.getClientRects().length > 0 ? preferred : fallback;
    target?.focus();
  });
}

async function requestIdentitySwitch(
  sandbox: SandboxResponse,
  identityKey: string,
) {
  const response = await fetch("/api/identities/switch", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify({
      identityKey,
      identityRevision: sandbox.identityRevision,
    }),
  });
  return readApiResponse<SandboxResponse>(
    response,
    "identity_switch_failed",
    "暂时无法切换演示身份",
  );
}

async function requestJourneyUpdate(
  sandbox: SandboxResponse,
  action: JourneyAction,
  stepIndex?: number,
) {
  const progress = journeyProgress(sandbox);
  const body =
    action === "select" || action === "complete"
      ? { action, revision: progress.revision, stepIndex }
      : { action, revision: progress.revision };
  const response = await fetch("/api/journey", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify(body),
  });
  return readApiResponse<SandboxResponse>(
    response,
    "journey_update_failed",
    "暂时无法更新主演示进度",
  );
}

async function requestAuthorizedObjects(sandbox: SandboxResponse) {
  const response = await fetch("/api/objects", { cache: "no-store" });
  const authorized = await readApiResponse<DemoAuthorizationObjectListResponse>(
    response,
    "authorization_read_failed",
    "暂时无法读取新身份的数据范围",
  );
  if (
    authorized.identity.identityKey !== sandbox.currentIdentity.identityKey ||
    authorized.identity.identityRevision !== sandbox.identityRevision
  ) {
    throw {
      error: "identity_changed",
      message: "读取期间身份已经变化，请刷新后继续",
    } satisfies ApiError;
  }
  return authorized.objects;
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
  return Array.from(document.forms).some(
    (form) =>
      form.dataset.draftClean !== "true" &&
      Array.from(form.elements).some((control) => {
        if (control.matches(":disabled")) return false;
        if (control instanceof HTMLInputElement) {
          if (control.disabled) return false;
          if (["button", "hidden", "reset", "submit"].includes(control.type))
            return false;
          if (["checkbox", "radio"].includes(control.type))
            return control.checked !== control.defaultChecked;
          return control.value !== control.defaultValue;
        }
        if (control instanceof HTMLTextAreaElement) {
          if (control.disabled) return false;
          return control.value !== control.defaultValue;
        }
        if (control instanceof HTMLSelectElement) {
          if (control.disabled) return false;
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
  const expired = isSandboxUnavailableError(error);
  const identityChanged = error.error === "identity_changed";

  return (
    <main className="expired-page">
      <div className="portfolio-banner portfolio-banner--compact">
        <span className="portfolio-banner__facts">
          <ShieldCheck size={15} weight="duotone" aria-hidden="true" />
          <strong>公开作品集 RC · 合成数据</strong>
        </span>
        <span className="portfolio-banner__expiry">
          {expired ? (
            <>
              剩余 <strong>00:00</strong>
            </>
          ) : (
            "非生产用途"
          )}
        </span>
      </div>
      <section role={expired ? "status" : undefined}>
        {expired ? (
          <Clock size={46} weight="duotone" aria-hidden="true" />
        ) : (
          <Warning size={46} weight="duotone" aria-hidden="true" />
        )}
        <span className="eyebrow">
          {expired ? "expired · 已到期 / 旧代次" : "可恢复请求状态"}
        </span>
        <h1>
          {expired
            ? "演示沙箱不存在或已失效。"
            : identityChanged
              ? "身份已经变化。"
              : "暂时无法读取演示沙箱。"}
        </h1>
        <p>
          {expired
            ? "沙箱从创建起固定存活 24 小时，访问不会续期；重置后的旧链接也统一返回此状态，不泄露旧对象是否曾经存在。"
            : error.message}
        </p>
        {expired ? (
          <div className="expired-page__boundary">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              数据库与私有文件按沙箱代次由可重入、幂等后台任务清理；页面读取不是到期事实的唯一触发器。
            </span>
          </div>
        ) : null}
        {error.correlationId ? (
          <small className="expired-page__correlation">
            关联编号：{error.correlationId}
          </small>
        ) : null}
        {expired ? (
          <div className="expired-page__actions">
            <Link className="button-link button-link--secondary" href="/">
              返回公开入口
            </Link>
            <Link className="button-link" href="/demo">
              创建新沙箱
            </Link>
          </div>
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
  initialCustomerKey,
  initialRequestId,
  initialWorkOrderId,
}: {
  expectedSandboxId: string;
  initialScreen?: string;
  initialCustomerKey?: string;
  initialRequestId?: string;
  initialWorkOrderId?: string;
}) {
  const [state, setState] = useState<ShellState>({ status: "loading" });
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [expiryVerification, setExpiryVerification] =
    useState<ExpiryVerification>("idle");
  const [expiryCheckRevision, setExpiryCheckRevision] = useState(0);
  const [selectedScreen, setSelectedScreen] = useState(initialScreen);
  const [selectedCustomerKey, setSelectedCustomerKey] = useState(
    initialCustomerKey ?? "qingcheng-yunqili",
  );
  const [selectedRequestId, setSelectedRequestId] = useState(initialRequestId);
  const [selectedWorkOrderId, setSelectedWorkOrderId] =
    useState(initialWorkOrderId);
  const [switcherOpen, setSwitcherOpen] = useState(initialScreen === "WL-G05");
  const [switchError, setSwitchError] = useState<ApiError>();
  const [switchingIdentity, setSwitchingIdentity] = useState<string>();
  const [journeyOpen, setJourneyOpen] = useState(initialScreen === "WL-G04");
  const [journeyError, setJourneyError] = useState<ApiError>();
  const [journeyPending, setJourneyPending] = useState<JourneyAction>();
  const [resetOpen, setResetOpen] = useState(initialScreen === "WL-G08");
  const switcherReturnFocus = useRef<HTMLElement | null>(null);
  const journeyReturnFocus = useRef<HTMLElement | null>(null);
  const resetReturnFocus = useRef<HTMLElement | null>(null);
  const latestStateRef = useRef(state);
  const clockOffsetRef = useRef(clockOffsetMs);

  useEffect(() => {
    latestStateRef.current = state;
  }, [state]);

  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs;
  }, [clockOffsetMs]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    void readCurrentSandboxBundle(expectedSandboxId, {
      signal: controller.signal,
    })
      .then(({ sandbox: currentSandbox, objects, clockOffsetMs: offset }) => {
        if (cancelled) return;
        if (offset !== undefined) setClockOffsetMs(offset);
        setState({
          status: "ready",
          sandbox: currentSandbox,
          objects,
        });
        if (!["WL-G05", "WL-G08"].includes(initialScreen ?? "")) {
          setJourneyOpen(
            (isOpen) => isOpen || currentSandbox.journey?.dismissed !== true,
          );
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: "error",
          error: normalizeApiError(
            error,
            "sandbox_read_failed",
            "暂时无法读取演示沙箱",
          ),
        });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [expectedSandboxId, initialScreen]);

  const lifecycle = useSandboxLifecycle(
    state.status === "ready" ? state.sandbox.expiresAt : undefined,
    clockOffsetMs,
  );

  useEffect(() => {
    const latestState = latestStateRef.current;
    if (latestState.status !== "ready") return;
    if (!needsServerExpiryVerification(lifecycle.phase)) return;

    let cancelled = false;
    let retryTimer: number | undefined;
    const controller = new AbortController();
    const previousSandbox = latestState.sandbox;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return undefined;
        setExpiryVerification("checking");
        return readCurrentSandboxBundle(expectedSandboxId, {
          signal: controller.signal,
        });
      })
      .then((result) => {
        if (!result) return;
        if (cancelled) return;
        const { sandbox: current, objects, clockOffsetMs: offset } = result;
        const effectiveOffset = offset ?? clockOffsetRef.current;
        if (offset !== undefined) setClockOffsetMs(offset);
        setState({ status: "ready", sandbox: current, objects });
        if (sandboxSnapshotIdentityChanged(previousSandbox, current)) {
          setSelectedScreen(current.currentIdentity.landingScreen);
          window.history.replaceState(
            {},
            "",
            `/sandbox/${current.sandboxId}?screen=${current.currentIdentity.landingScreen}`,
          );
        }

        const verifiedLifecycle = getSandboxLifecycle(
          current.expiresAt,
          Date.now() + effectiveOffset,
        );
        if (verifiedLifecycle.phase !== "expired") {
          setExpiryVerification("idle");
          return;
        }

        setExpiryVerification("server-active");
        retryTimer = window.setTimeout(() => {
          setExpiryCheckRevision((revision) => revision + 1);
        }, 15_000);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const normalized = normalizeApiError(
          error,
          "sandbox_read_failed",
          "暂时无法向服务端核对沙箱到期状态",
        );
        if (isSandboxUnavailableError(normalized)) {
          setExpiryVerification("expired");
          return;
        }
        setState({ status: "error", error: normalized });
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [expectedSandboxId, expiryCheckRevision, lifecycle.phase]);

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
  if (lifecycle.phase === "expired" && expiryVerification === "expired") {
    return (
      <ShellError
        error={{
          error: "sandbox_not_found",
          message: "当前沙箱代次已经到期，请从公开入口创建新沙箱",
        }}
      />
    );
  }
  const identity = sandbox.currentIdentity;
  const contextObject = selectSandboxContextObject(
    sandbox.seed.referenceNumbers,
    objects,
  );
  const expiryBeingVerified =
    lifecycle.phase === "expired" && expiryVerification !== "expired";
  const serverStillActive = expiryVerification === "server-active";
  const avatar = identityAssets[identity.identityKey] ?? zhouLan;
  const navigation =
    navigationByIdentity[identity.identityKey] ?? salesNavigation;
  const journeyDefinition = demoJourneys[sandbox.mode];
  const journey = journeyProgress(sandbox);
  const completedJourneySteps = new Set(journey.completedSteps).size;
  const selectedNavigationScreen = navigation.some(
    ([, , screenId]) => screenId === selectedScreen,
  );
  const selectedJourneyScreen = journeyDefinition.steps.some(
    (step) =>
      step.identity === identity.identityKey &&
      (step.screen === selectedScreen ||
        step.relatedScreens.includes(selectedScreen ?? "")),
  );
  const selectedIdentityWorkflowScreen =
    (identity.identityKey === "sales" &&
      [
        "WL-SAL03",
        "WL-SAL04",
        "WL-SAL07",
        "WL-SAL08",
        "WL-SAL09",
        "WL-SAL10",
        "WL-SAL11",
        "WL-SAL12",
      ].includes(selectedScreen ?? "")) ||
    (["customer_admin", "customer_operator"].includes(identity.identityKey) &&
      [
        "WL-CUS02",
        "WL-CUS03",
        "WL-CUS04",
        "WL-CUS05",
        "WL-CUS06",
        "WL-CUS07",
        "WL-CUS08",
        "WL-CUS11",
        "WL-CUS12",
        "WL-CUS13",
        "WL-CUS16",
        "WL-G11",
      ].includes(selectedScreen ?? "")) ||
    (identity.identityKey === "customer_operator" &&
      selectedScreen === "WL-CUS14") ||
    (identity.identityKey === "dispatch" &&
      [
        "WL-DSP01",
        "WL-DSP03",
        "WL-DSP04",
        "WL-DSP05",
        "WL-DSP06",
        "WL-DSP07",
        "WL-DSP08",
        "WL-DSP09",
        "WL-DSP10",
      ].includes(selectedScreen ?? "")) ||
    (identity.identityKey === "engineer" &&
      [
        "WL-ENG01",
        "WL-ENG02",
        "WL-ENG03",
        "WL-ENG04",
        "WL-ENG05",
        "WL-ENG06",
        "WL-ENG07",
        "WL-ENG08",
        "WL-ENG13",
        "WL-G10",
      ].includes(selectedScreen ?? ""));
  const activeScreen =
    selectedScreen === "WL-G03" ||
    selectedScreen === "WL-G05" ||
    selectedScreen === "WL-G09"
      ? selectedScreen
      : (selectedNavigationScreen ||
            selectedJourneyScreen ||
            selectedIdentityWorkflowScreen) &&
          selectedScreen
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
    identity.identityKey === "sales" && activeScreen === "WL-SAL06"
      ? 2
      : identity.identityKey === "dispatch" && activeScreen === "WL-DSP04"
        ? navigation.findIndex(([, , screenId]) => screenId === "WL-DSP03")
        : identity.identityKey === "engineer" && activeScreen === "WL-ENG06"
          ? navigation.findIndex(([, , screenId]) => screenId === "WL-ENG05")
          : matchingNavigationIndex >= 0
            ? matchingNavigationIndex
            : ["WL-SAL03", "WL-SAL04"].includes(activeScreen)
              ? 1
              : ["WL-CUS03", "WL-CUS04", "WL-CUS06"].includes(activeScreen)
                ? navigation.findIndex(
                    ([, , screenId]) => screenId === "WL-CUS02",
                  )
                : 0;

  const navigateScreen = (
    screen: string,
    routeState?: {
      customerKey?: string;
      requestId?: string;
      workOrderId?: string;
    },
  ) => {
    setSelectedScreen(screen);
    if (routeState?.customerKey) {
      setSelectedCustomerKey(routeState.customerKey);
    }
    if (routeState?.requestId) {
      setSelectedRequestId(routeState.requestId);
    }
    if (routeState?.workOrderId) {
      setSelectedWorkOrderId(routeState.workOrderId);
    }
    const query = new URLSearchParams({ screen });
    if (routeState?.customerKey) query.set("customer", routeState.customerKey);
    if (routeState?.requestId) query.set("request", routeState.requestId);
    if (routeState?.workOrderId) query.set("workOrder", routeState.workOrderId);
    window.history.pushState(
      {},
      "",
      `/sandbox/${sandbox.sandboxId}?${query.toString()}`,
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
      const switched = await requestIdentitySwitch(
        sandbox,
        nextIdentity.identityKey,
      );
      window.location.replace(
        `/sandbox/${switched.sandboxId}?screen=${switched.currentIdentity.landingScreen}`,
      );
    } catch (error: unknown) {
      setSwitchError(
        normalizeApiError(
          error,
          "identity_switch_failed",
          "暂时无法切换演示身份",
        ),
      );
      setSwitchingIdentity(undefined);
    }
  };

  const restoreJourneyFocus = () => {
    restoreVisibleTriggerFocus(
      journeyReturnFocus.current,
      "[data-journey-trigger]",
    );
  };

  const objectsForSandboxSnapshot = async (nextSandbox: SandboxResponse) =>
    sandboxSnapshotIdentityChanged(sandbox, nextSandbox)
      ? requestAuthorizedObjects(nextSandbox)
      : objects;

  const refreshCurrentSandbox = async () => {
    const refreshed = await readCurrentSandboxBundle(expectedSandboxId);
    if (refreshed.clockOffsetMs !== undefined) {
      setClockOffsetMs(refreshed.clockOffsetMs);
    }
    setState({
      status: "ready",
      sandbox: refreshed.sandbox,
      objects: refreshed.objects,
    });
    if (sandboxSnapshotIdentityChanged(sandbox, refreshed.sandbox)) {
      const landingScreen = refreshed.sandbox.currentIdentity.landingScreen;
      setSelectedScreen(landingScreen);
      window.history.replaceState(
        {},
        "",
        `/sandbox/${refreshed.sandbox.sandboxId}?screen=${landingScreen}`,
      );
    }
    return refreshed;
  };

  const recoverJourneyFailure = async (
    error: unknown,
    action: JourneyAction,
    fallbackError: string,
    fallbackMessage: string,
  ) => {
    let normalized = normalizeApiError(error, fallbackError, fallbackMessage);
    if (
      normalized.error === "journey_revision_mismatch" ||
      normalized.error === "identity_changed"
    ) {
      try {
        await refreshCurrentSandbox();
      } catch (refreshError) {
        normalized = normalizeApiError(
          refreshError,
          "journey_refresh_failed",
          "暂时无法读取最新主演示进度",
        );
      }
    }
    setJourneyError(normalized);
    setJourneyOpen(journeyFailureKeepsPanelOpen(action));
  };

  const openJourney = (trigger?: HTMLElement) => {
    if (journeyPending) return;
    journeyReturnFocus.current = trigger ?? null;
    setJourneyError(undefined);
    setJourneyOpen(true);
    if (journey.dismissed) {
      setJourneyPending("resume");
      void (async () => {
        try {
          const resumed = await requestJourneyUpdate(sandbox, "resume");
          const nextObjects = await objectsForSandboxSnapshot(resumed);
          setState({ status: "ready", sandbox: resumed, objects: nextObjects });
        } catch (error) {
          await recoverJourneyFailure(
            error,
            "resume",
            "journey_resume_failed",
            "暂时无法恢复主演示进度",
          );
        } finally {
          setJourneyPending(undefined);
        }
      })();
    }
  };

  const closeJourney = () => {
    if (journeyPending) return;
    setJourneyOpen(false);
    setJourneyError(undefined);
    restoreJourneyFocus();
    setJourneyPending("dismiss");
    void (async () => {
      try {
        const dismissed = await requestJourneyUpdate(sandbox, "dismiss");
        const nextObjects = await objectsForSandboxSnapshot(dismissed);
        setState({ status: "ready", sandbox: dismissed, objects: nextObjects });
      } catch (error) {
        await recoverJourneyFailure(
          error,
          "dismiss",
          "journey_dismiss_failed",
          "主演示清单已关闭，但暂时无法保存关闭状态",
        );
      } finally {
        setJourneyPending(undefined);
      }
    })();
  };

  const resumeJourney = () => {
    if (journeyPending) return;
    setJourneyPending("resume");
    setJourneyError(undefined);
    void (async () => {
      try {
        await refreshCurrentSandbox();
      } catch (error) {
        setJourneyError(
          normalizeApiError(
            error,
            "journey_resume_failed",
            "暂时无法读取最新主演示进度",
          ),
        );
      } finally {
        setJourneyPending(undefined);
      }
    })();
  };

  const moveToJourneyScreen = (
    nextSandbox: SandboxResponse,
    nextObjects: DemoAuthorizationObjectResponse[],
    screen: string,
  ) => {
    setState({ status: "ready", sandbox: nextSandbox, objects: nextObjects });
    setSelectedScreen(screen);
    setJourneyOpen(false);
    window.history.pushState(
      {},
      "",
      `/sandbox/${nextSandbox.sandboxId}?screen=${screen}`,
    );
    window.scrollTo({ top: 0, behavior: "auto" });
    restoreJourneyFocus();
  };

  const selectJourneyStep = async (stepIndex: number) => {
    const step = journeyDefinition.steps[stepIndex];
    if (!step || journeyPending) return;
    setJourneyPending("select");
    setJourneyError(undefined);
    let workingSandbox = sandbox;
    try {
      let nextObjects = objects;
      if (step.identity !== identity.identityKey) {
        const targetIdentity = sandbox.availableIdentities.find(
          (candidate) => candidate.identityKey === step.identity,
        );
        if (!targetIdentity) {
          throw {
            error: "journey_identity_unavailable",
            message: `当前沙箱没有 ${step.person} 的${step.role}身份`,
          } satisfies ApiError;
        }
        workingSandbox = await requestIdentitySwitch(
          sandbox,
          targetIdentity.identityKey,
        );
      }
      const selected = await requestJourneyUpdate(
        workingSandbox,
        "select",
        stepIndex,
      );
      nextObjects = await objectsForSandboxSnapshot(selected);
      moveToJourneyScreen(selected, nextObjects, step.screen);
    } catch (error: unknown) {
      if (workingSandbox.currentIdentity.identityKey !== identity.identityKey) {
        window.location.replace(
          `/sandbox/${workingSandbox.sandboxId}?screen=${step.screen}`,
        );
        return;
      }
      await recoverJourneyFailure(
        error,
        "select",
        "journey_select_failed",
        "暂时无法打开所选主演示步骤",
      );
    } finally {
      setJourneyPending(undefined);
    }
  };

  const completeJourneyStep = (stepIndex: number) => {
    if (journeyPending) return;
    setJourneyPending("complete");
    setJourneyError(undefined);
    void (async () => {
      try {
        const completed = await requestJourneyUpdate(
          sandbox,
          "complete",
          stepIndex,
        );
        const nextObjects = await objectsForSandboxSnapshot(completed);
        setState({ status: "ready", sandbox: completed, objects: nextObjects });
      } catch (error) {
        await recoverJourneyFailure(
          error,
          "complete",
          "journey_complete_failed",
          "暂时无法记录本步完成状态",
        );
      } finally {
        setJourneyPending(undefined);
      }
    })();
  };

  const closeReset = () => {
    setResetOpen(false);
    restoreVisibleTriggerFocus(
      resetReturnFocus.current,
      "[data-sandbox-status-trigger]",
    );
  };

  const openReset = (trigger?: HTMLElement) => {
    resetReturnFocus.current = trigger ?? null;
    setResetOpen(true);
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
          <button
            className="journey-shortcut"
            type="button"
            data-journey-trigger
            aria-haspopup="dialog"
            onClick={(event) => openJourney(event.currentTarget)}
          >
            <ClipboardText size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>主演示清单</strong>
              <small>
                {completedJourneySteps} / {journeyDefinition.steps.length} 步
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
          <button
            className="topbar__mobile-brand"
            type="button"
            data-sandbox-status-trigger
            aria-haspopup="dialog"
            aria-label={`公开作品集 RC，合成数据，沙箱状态剩余 ${lifecycle.display}，打开重置选项`}
            onClick={(event) => openReset(event.currentTarget)}
          >
            <strong>
              {identity.displayName} · {identity.role}
            </strong>
            <small>RC · 合成数据 · 剩余 {lifecycle.display}</small>
          </button>
          <div className="topbar__actions">
            <button
              className="icon-button topbar__journey"
              type="button"
              data-journey-trigger
              aria-haspopup="dialog"
              aria-label={`打开主演示清单，已完成 ${completedJourneySteps} / ${journeyDefinition.steps.length} 步`}
              onClick={(event) => openJourney(event.currentTarget)}
            >
              <ClipboardText size={20} weight="duotone" aria-hidden="true" />
            </button>
            <button
              className={cn(
                "topbar__portfolio",
                lifecycle.phase === "hour" && "is-warning",
                lifecycle.phase === "ten" && "is-danger",
              )}
              type="button"
              data-sandbox-status-trigger
              aria-haspopup="dialog"
              onClick={(event) => openReset(event.currentTarget)}
            >
              <ShieldCheck size={15} weight="duotone" aria-hidden="true" />
              公开作品集 RC · 合成数据 · {lifecycle.display}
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

        {lifecycle.phase === "hour" ||
        lifecycle.phase === "ten" ||
        expiryBeingVerified ? (
          <div
            className={cn(
              "sandbox-expiry-notice",
              (lifecycle.phase === "ten" || expiryBeingVerified) && "is-urgent",
            )}
          >
            <span className="sr-only" role="status">
              {expiryBeingVerified
                ? serverStillActive
                  ? "服务端确认当前沙箱代次仍然有效"
                  : "正在向服务端核对当前沙箱是否到期"
                : lifecycle.phase === "ten"
                  ? "沙箱将在十分钟内到期"
                  : "沙箱将在一小时内到期"}
            </span>
            <Warning size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>
                {expiryBeingVerified
                  ? serverStillActive
                    ? "服务端确认当前代次仍有效"
                    : "正在核对沙箱到期状态"
                  : lifecycle.phase === "ten"
                    ? "沙箱即将到期"
                    : "沙箱将在一小时内到期"}
              </strong>
              <small>
                {expiryBeingVerified
                  ? serverStillActive
                    ? "本地倒计时已到零；页面将继续依据服务端事实定期重验。"
                    : "本地倒计时已到零；确认服务端事实前不会判定旧链接失效。"
                  : `剩余 ${lifecycle.display}；到期后当前代次和旧链接将统一失效。`}
              </small>
            </span>
            <button
              type="button"
              data-sandbox-status-trigger
              aria-haspopup="dialog"
              onClick={(event) => openReset(event.currentTarget)}
            >
              查看与重置
            </button>
          </div>
        ) : null}

        <section className="app-main">
          {activeScreen === "WL-G09" ? (
            <RequestStatesScreen
              identity={identity}
              onSwitchIdentity={(trigger) => openSwitcher(trigger)}
              onReturn={() => navigateScreen(identity.landingScreen)}
            />
          ) : activeScreen === "WL-DSP02" &&
            identity.identityKey === "dispatch" ? (
            <InstallationProjectWorkspace
              sandbox={sandbox}
              screenId="WL-DSP02"
              onNavigate={navigateScreen}
            />
          ) : ["WL-DSP05", "WL-DSP06", "WL-DSP08", "WL-DSP09"].includes(
              activeScreen,
            ) && identity.identityKey === "dispatch" ? (
            <DispatchServiceVisitsWorkspace
              key={activeScreen}
              sandbox={sandbox}
              screenId={
                activeScreen as
                  "WL-DSP05" | "WL-DSP06" | "WL-DSP08" | "WL-DSP09"
              }
              initialWorkOrderId={selectedWorkOrderId}
              onNavigate={navigateScreen}
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : activeScreen === "WL-SUP06" &&
            identity.identityKey === "supervisor" ? (
            <DispatchServiceVisitsWorkspace
              key={activeScreen}
              sandbox={sandbox}
              screenId="WL-SUP06"
              initialWorkOrderId={selectedWorkOrderId}
              onNavigate={navigateScreen}
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : activeScreen === "WL-DSP07" &&
            identity.identityKey === "dispatch" ? (
            <DispatchInvitationWorkspace
              sandbox={sandbox}
              requestId={selectedRequestId ?? contextObject?.id}
              onNavigate={navigateScreen}
            />
          ) : ["WL-ENG01", "WL-ENG02"].includes(activeScreen) &&
            identity.identityKey === "engineer" ? (
            <EngineerDispatchInvitationWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-ENG01" | "WL-ENG02"}
              onNavigate={navigateScreen}
            />
          ) : ["WL-ENG05", "WL-ENG06"].includes(activeScreen) &&
            identity.identityKey === "engineer" ? (
            <InstallationProjectWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-ENG05" | "WL-ENG06"}
              onNavigate={navigateScreen}
            />
          ) : ["WL-ENG03", "WL-ENG04", "WL-G10"].includes(activeScreen) &&
            identity.identityKey === "engineer" ? (
            <SurveyWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-ENG03" | "WL-ENG04" | "WL-G10"}
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-ENG13" &&
            identity.identityKey === "engineer" ? (
            <EngineerRemoteServiceWorkspace sandbox={sandbox} />
          ) : activeScreen === "WL-ENG07" &&
            identity.identityKey === "engineer" ? (
            <EngineerServiceVisitWorkspace
              sandbox={sandbox}
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-ENG08" &&
            identity.identityKey === "engineer" ? (
            <EngineerPhysicalIsolationWorkspace
              sandbox={sandbox}
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-ENG09" &&
            identity.identityKey === "engineer" ? (
            <EngineerDiagnosisWorkspace
              sandbox={sandbox}
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-SAL11" &&
            identity.identityKey === "sales" ? (
            <MembershipWorkspace
              sandbox={sandbox}
              customerKey={selectedCustomerKey}
              screenId="WL-SAL11"
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : activeScreen === "WL-CUS14" &&
            ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) ? (
            <MembershipWorkspace
              sandbox={sandbox}
              customerKey="qingcheng-yunqili"
              screenId="WL-CUS14"
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : activeScreen === "WL-SAL10" &&
            identity.identityKey === "sales" ? (
            <ServiceContractWorkspace sandbox={sandbox} screenId="WL-SAL10" />
          ) : activeScreen === "WL-CUS13" &&
            ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) ? (
            <ServiceContractWorkspace sandbox={sandbox} screenId="WL-CUS13" />
          ) : activeScreen === "WL-SUP02" &&
            identity.identityKey === "supervisor" ? (
            <SlaSupervisionWorkspace sandbox={sandbox} />
          ) : ["WL-SUP04", "WL-SUP05"].includes(activeScreen) &&
            ["supervisor", "reviewer"].includes(identity.identityKey) ? (
            <WarrantyClassificationWorkspace sandbox={sandbox} />
          ) : activeScreen === "WL-SUP03" &&
            identity.identityKey === "supervisor" ? (
            <SupervisorApprovalWorkspace
              sandbox={sandbox}
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : activeScreen === "WL-SAL12" &&
            identity.identityKey === "sales" ? (
            <ChangeGovernanceWorkspace
              sandbox={sandbox}
              screenId="WL-SAL12"
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-CUS16" &&
            identity.identityKey === "customer_admin" ? (
            <ChangeGovernanceWorkspace
              sandbox={sandbox}
              screenId="WL-CUS16"
              onNavigate={navigateScreen}
            />
          ) : activeScreen === "WL-CUS16" &&
            identity.identityKey === "customer_operator" ? (
            <InstallationChangePermissionWorkspace
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : identity.identityKey === "sales" &&
            ["WL-SAL07", "WL-SAL08", "WL-SAL09"].includes(activeScreen) ? (
            <InstallationContractWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-SAL07" | "WL-SAL08" | "WL-SAL09"}
              onNavigate={navigateScreen}
            />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) && ["WL-CUS12", "WL-G11"].includes(activeScreen) ? (
            <InstallationAcceptanceWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-CUS12" | "WL-G11"}
              onNavigate={navigateScreen}
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) && activeScreen === "WL-CUS11" ? (
            <InstallationContractWorkspace
              sandbox={sandbox}
              screenId="WL-CUS11"
              onNavigate={navigateScreen}
            />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) && activeScreen === "WL-CUS08" ? (
            <CustomerRemoteResolutionWorkspace sandbox={sandbox} />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) && activeScreen === "WL-CUS07" ? (
            <CustomerTemporaryRestorationWorkspace
              sandbox={sandbox}
              onNavigate={navigateScreen}
            />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) && activeScreen === "WL-CUS09" ? (
            <CustomerPaidRepairWorkspace
              sandbox={sandbox}
              onNavigate={navigateScreen}
              onOpenRoleSwitcher={() => openSwitcher()}
            />
          ) : identity.identityKey === "sales" &&
            [
              "WL-SAL01",
              "WL-SAL02",
              "WL-SAL03",
              "WL-SAL04",
              "WL-SAL05",
              "WL-SAL06",
            ].includes(activeScreen) ? (
            <LeadWorkspace
              sandbox={sandbox}
              screenId={
                activeScreen as
                  | "WL-SAL01"
                  | "WL-SAL02"
                  | "WL-SAL03"
                  | "WL-SAL04"
                  | "WL-SAL05"
                  | "WL-SAL06"
              }
              primaryLeadReference={sandbox.seed.referenceNumbers.lead}
              initialCustomerKey={selectedCustomerKey}
              onNavigate={navigateScreen}
            />
          ) : ["customer_admin", "customer_operator"].includes(
              identity.identityKey,
            ) &&
            [
              "WL-CUS02",
              "WL-CUS03",
              "WL-CUS04",
              "WL-CUS05",
              "WL-CUS06",
            ].includes(activeScreen) ? (
            <ServiceRequestWorkspace
              sandbox={sandbox}
              screenId={
                activeScreen as
                  "WL-CUS02" | "WL-CUS03" | "WL-CUS04" | "WL-CUS05" | "WL-CUS06"
              }
              onNavigate={navigateScreen}
            />
          ) : identity.identityKey === "dispatch" &&
            ["WL-DSP01", "WL-DSP03", "WL-DSP04"].includes(activeScreen) ? (
            <DispatchTriageWorkspace
              sandbox={sandbox}
              screenId={activeScreen as "WL-DSP01" | "WL-DSP03" | "WL-DSP04"}
              onNavigate={navigateScreen}
            />
          ) : identity.identityKey === "dispatch" &&
            activeScreen === "WL-DSP10" ? (
            <AssistedServiceRequestWorkspace sandbox={sandbox} />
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
      {journeyOpen && !switcherOpen && !resetOpen ? (
        <DemoJourneyPanel
          definition={journeyDefinition}
          progress={journey}
          currentIdentity={identity}
          error={journeyError}
          pendingAction={journeyPending}
          onClose={closeJourney}
          onResume={resumeJourney}
          onSelect={(stepIndex) => void selectJourneyStep(stepIndex)}
          onComplete={completeJourneyStep}
        />
      ) : null}
      {resetOpen && !switcherOpen ? (
        <SandboxResetDialog sandbox={sandbox} onClose={closeReset} />
      ) : null}
    </main>
  );
}
