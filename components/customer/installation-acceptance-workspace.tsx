"use client";

import {
  ArrowRight,
  CheckCircle,
  ClipboardText,
  FileText,
  LockKey,
  Printer,
  ShieldCheck,
  ShieldWarning,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  acceptInstallationProject,
  readInstallationProjects,
  rejectInstallationProject,
} from "@/lib/installation-project-api";
import type {
  InstallationAcceptanceRejectionReason,
  InstallationDevice,
  InstallationProject,
} from "@/src/server/sandbox/types";

type AcceptanceScreenId = "WL-CUS12" | "WL-G11";
type DecisionMode = "accept" | "reject";

const rejectionReasons: ReadonlyArray<{
  value: InstallationAcceptanceRejectionReason;
  label: string;
}> = [
  { value: "delivery_deviation", label: "交付偏差" },
  { value: "cosmetic_damage", label: "外观损伤" },
  { value: "site_not_restored", label: "场地未恢复" },
  { value: "material_missing", label: "材料缺失" },
];

const statusLabels: Record<InstallationProject["status"], string> = {
  pending_schedule: "待排期",
  scheduled: "已排期",
  installing: "安装中",
  pending_customer_acceptance: "待客户验收",
  completed: "已完成",
  remediation: "整改中",
  suspended: "已暂停",
  cancelled: "已取消",
};

function rejectionReasonLabel(
  reasonCode: InstallationAcceptanceRejectionReason | null,
) {
  return rejectionReasons.find((reason) => reason.value === reasonCode)?.label;
}

function acceptanceDeviceTest(
  project: InstallationProject,
  device: InstallationDevice,
) {
  const snapshot = project.acceptance?.current.deviceTestSnapshot.find(
    (item) => item.deviceId === device.id,
  );
  return snapshot
    ? device.testVersions.find(
        (version) => version.id === snapshot.testVersionId,
      )
    : device.testVersions[0];
}

function formatRenminbi(amountMinor: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function acceptanceError(error: unknown, fallback: string) {
  return normalizeApiError(error, "installation_acceptance_failed", fallback);
}

function useRetryableIdempotencyKey() {
  const attemptRef = useRef<{ signature: string; key: string } | undefined>(
    undefined,
  );
  const keyFor = useCallback((payload: unknown) => {
    const signature = JSON.stringify(payload);
    if (attemptRef.current?.signature === signature) {
      return attemptRef.current.key;
    }
    const key = crypto.randomUUID();
    attemptRef.current = { signature, key };
    return key;
  }, []);
  const clear = useCallback(() => {
    attemptRef.current = undefined;
  }, []);
  return { clear, keyFor };
}

function AcceptanceErrorNotice({ error }: { error?: ApiError }) {
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) noticeRef.current?.focus();
  }, [error]);
  if (!error) return null;
  return (
    <div
      className="acceptance-error"
      ref={noticeRef}
      role="alert"
      tabIndex={-1}
    >
      <Warning size={19} weight="duotone" aria-hidden="true" />
      <span>
        <strong>{error.message}</strong>
        {error.correlationId ? (
          <small>关联编号：{error.correlationId}</small>
        ) : null}
      </span>
    </div>
  );
}

function AcceptanceDecisionDialog({
  mode,
  project,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  mode: DecisionMode;
  project: InstallationProject;
  pending: boolean;
  error?: ApiError;
  onClose(): void;
  onSubmit(input?: {
    reasonCode: InstallationAcceptanceRejectionReason;
    reasonDetail: string;
  }): void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [reasonCode, setReasonCode] =
    useState<InstallationAcceptanceRejectionReason>("delivery_deviation");
  const [reasonDetail, setReasonDetail] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>("input, select")?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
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
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose, pending]);

  const canSubmit =
    acknowledged &&
    !pending &&
    (mode === "accept" || reasonDetail.trim().length >= 4);

  return (
    <div className="contract-dialog-overlay" role="presentation">
      <div
        className="contract-dialog acceptance-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="installation-acceptance-decision-title"
        aria-describedby="installation-acceptance-decision-effect"
      >
        <div className="contract-dialog__header">
          <div>
            <span className="eyebrow">WL-CUS12 · 整个安装项目</span>
            <h2 id="installation-acceptance-decision-title">
              {mode === "accept" ? "接受安装交付" : "驳回并进入整改"}
            </h2>
          </div>
          <button
            type="button"
            aria-label="关闭安装验收对话框"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="contract-dialog__amount">
          <span>
            {project.customer.displayName} · {project.devices.length}{" "}
            台设备整体决定
          </span>
          <strong>
            {formatRenminbi(project.contractScope.totalAmountMinor)}
          </strong>
          <small>
            安装合同 V{project.contractScope.versionNumber} · 项目版本{" "}
            {project.stateVersion}
          </small>
        </div>
        {mode === "reject" ? (
          <div className="acceptance-dialog__reason">
            <label>
              <span>允许的交付原因</span>
              <select
                value={reasonCode}
                onChange={(event) =>
                  setReasonCode(
                    event.target.value as InstallationAcceptanceRejectionReason,
                  )
                }
              >
                {rejectionReasons.map((reason) => (
                  <option value={reason.value} key={reason.value}>
                    {reason.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>具体偏差或缺失</span>
              <textarea
                rows={4}
                value={reasonDetail}
                onChange={(event) => setReasonDetail(event.target.value)}
                placeholder="说明需要在原安装项目中整改的交付问题"
              />
            </label>
          </div>
        ) : null}
        <div
          className="contract-business-boundary"
          id="installation-acceptance-decision-effect"
        >
          <ShieldCheck size={22} weight="duotone" aria-hidden="true" />
          <span>
            <strong>这是演示业务确认，不是电子签名。</strong>
            <small>
              {mode === "accept"
                ? "接受会原子完成项目、转移全部设备所有权，并从同一时刻启动四年设备质保与两年安装质保。"
                : "驳回只适用于交付偏差、外观损伤、场地未恢复或材料缺失；项目会进入整改，不创建新项目。"}
            </small>
          </span>
        </div>
        <label className="contract-dialog__acknowledgement">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>
            我已核对 {project.devices.length}{" "}
            台设备、测试版本、合同金额和上述业务后果
          </span>
        </label>
        <AcceptanceErrorNotice error={error} />
        <div className="contract-dialog__actions">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            返回核对
          </Button>
          <Button
            disabled={!canSubmit}
            variant={mode === "reject" ? "secondary" : "default"}
            onClick={() =>
              onSubmit(
                mode === "reject"
                  ? { reasonCode, reasonDetail: reasonDetail.trim() }
                  : undefined,
              )
            }
          >
            {pending
              ? "正在提交…"
              : mode === "accept"
                ? "接受整个安装项目"
                : "驳回并进入整改"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function TechnicalEvidence({ project }: { project: InstallationProject }) {
  return (
    <section className="surface acceptance-evidence">
      <header className="acceptance-section-heading">
        <div>
          <span className="eyebrow">确切测试版本</span>
          <h2>{project.devices.length} 台待验收设备与项目级交付检查</h2>
        </div>
        <Badge tone={project.technicalComplete ? "success" : "danger"}>
          {project.technicalComplete ? "全部强制测试通过" : "技术未完成"}
        </Badge>
      </header>
      <div className="acceptance-device-list">
        {project.devices.map((device, index) => {
          const latest = device.testVersions[0];
          return (
            <article key={device.id}>
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span>
                <strong>{device.serialNumber}</strong>
                <small>
                  {device.productModel} · {device.location}
                </small>
              </span>
              <span>
                <strong>
                  {latest ? `安装测试 V${latest.versionNumber}` : "尚无测试"}
                </strong>
                <small>{latest?.submittedBy.displayName ?? "等待工程师"}</small>
              </span>
              <Badge tone={latest?.passed ? "success" : "danger"}>
                {latest?.passed ? "九项通过" : "未通过"}
              </Badge>
            </article>
          );
        })}
      </div>
      <div className="acceptance-project-checks">
        <ClipboardText size={24} weight="duotone" aria-hidden="true" />
        <span>
          <strong>
            项目级检查 V{project.projectChecks?.current.versionNumber ?? "—"}
          </strong>
          <small>场地恢复、设备与安全标识、使用说明</small>
        </span>
        <Badge
          tone={project.projectChecks?.current.passed ? "success" : "danger"}
        >
          {project.projectChecks?.current.passed ? "三项通过" : "未通过"}
        </Badge>
      </div>
    </section>
  );
}

function AcceptanceConsequences({ project }: { project: InstallationProject }) {
  const consequences = [
    `一次决定整个项目，不支持部分接受 ${project.devices.length} 台设备`,
    `全部设备同时归属 ${project.customer.displayName} 与 ${project.site.name}`,
    "验收时同步启动四年设备质保与两年安装质保",
    "业务事实、客户时间线和内部审计在同一事务提交",
  ];
  return (
    <section className="surface acceptance-consequences">
      <span className="eyebrow">接受后的业务后果</span>
      <h2>请逐项理解</h2>
      <ul>
        {consequences.map((consequence) => (
          <li key={consequence}>
            <CheckCircle size={20} weight="duotone" aria-hidden="true" />
            {consequence}
          </li>
        ))}
      </ul>
      <div>
        <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
        <span>
          <strong>演示业务确认</strong>
          <small>不生成电子签章、第三方回执、付款或服务端 PDF。</small>
        </span>
      </div>
    </section>
  );
}

function RemediationNotice({ project }: { project: InstallationProject }) {
  const rejection = project.acceptance?.current;
  const reasonLabel = rejectionReasonLabel(
    rejection?.rejectionReasonCode ?? null,
  );
  return (
    <section className="surface acceptance-remediation" role="status">
      <ShieldWarning size={30} weight="duotone" aria-hidden="true" />
      <span className="eyebrow">原安装项目整改</span>
      <h2>客户已驳回整体交付，等待工程师完成整改</h2>
      <dl>
        <div>
          <dt>驳回原因</dt>
          <dd>{reasonLabel ?? "交付问题"}</dd>
        </div>
        <div>
          <dt>具体说明</dt>
          <dd>{rejection?.rejectionDetail}</dd>
        </div>
        <div>
          <dt>决定时间</dt>
          <dd>{rejection ? formatDateTime(rejection.decidedAt) : "—"}</dd>
        </div>
        <div>
          <dt>下一责任</dt>
          <dd>
            {project.assignedEngineer?.displayName ?? "当前获派工程师"} / 工程师
            · 新项目级检查版本后重新提交
          </dd>
        </div>
      </dl>
      <p>设备仍为待验收，所有权与两类质保均未起算。</p>
    </section>
  );
}

function CompletedNotice({
  project,
  onPrint,
}: {
  project: InstallationProject;
  onPrint(): void;
}) {
  const acceptance = project.acceptance?.current;
  return (
    <section className="surface acceptance-completed" role="status">
      <CheckCircle size={34} weight="fill" aria-hidden="true" />
      <span className="eyebrow">整体验收已完成</span>
      <h2>
        {project.devices.length} 台设备已归属客户和站点，质保从同一时刻起算
      </h2>
      <dl>
        <div>
          <dt>验收时间</dt>
          <dd>{acceptance ? formatDateTime(acceptance.decidedAt) : "—"}</dd>
        </div>
        <div>
          <dt>设备质保至</dt>
          <dd>
            {project.devices[0]?.warranty
              ? formatDateTime(project.devices[0].warranty.endsAt)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>安装质保至</dt>
          <dd>
            {project.installationWarranty
              ? formatDateTime(project.installationWarranty.endsAt)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>确认人</dt>
          <dd>{acceptance?.decidedBy.displayName} / 客户管理员</dd>
        </div>
      </dl>
      <Button onClick={onPrint}>
        <Printer size={18} aria-hidden="true" />
        打印合同与验收记录
      </Button>
    </section>
  );
}

function InstallationAcceptancePrint({
  project,
  onBack,
}: {
  project: InstallationProject;
  onBack(): void;
}) {
  const acceptance = project.acceptance?.current;
  const productModels = Array.from(
    new Set(
      project.devices.length > 0
        ? project.devices.map((device) => device.productModel)
        : project.plannedDevices.map((device) => device.productModel),
    ),
  ).join(" / ");
  const projectTest = acceptance
    ? project.projectChecks?.versions.find(
        (version) => version.id === acceptance.projectTestVersionId,
      )
    : project.projectChecks?.current;
  const acceptanceStatus =
    acceptance?.decision === "accepted"
      ? "整体接受"
      : acceptance?.decision === "rejected"
        ? project.status === "remediation"
          ? "整体驳回 · 整改中"
          : "上次整体驳回 · 待重新验收"
        : "待客户验收";
  const acceptanceEffect =
    acceptance?.decision === "accepted"
      ? `客户管理员 ${acceptance.decidedBy.displayName} 一次性接受整个项目；${project.devices.length} 台设备同时归属客户和站点，四年设备质保与两年安装质保从 ${formatDateTime(acceptance.decidedAt)} 起算。`
      : acceptance?.decision === "rejected"
        ? `客户管理员 ${acceptance.decidedBy.displayName} 因“${rejectionReasonLabel(acceptance.rejectionReasonCode) ?? "交付问题"}”驳回整个项目：${acceptance.rejectionDetail} 设备保持待验收，所有权与两类质保均未起算。`
        : "当前仅为安装合同与技术交付资料，不代表客户已经接受，也不会提前转移所有权或启动质保。";
  return (
    <div className="screen-content installation-print-screen">
      <div className="print-toolbar">
        <Button variant="secondary" onClick={onBack}>
          返回安装验收
        </Button>
        <Button onClick={() => window.print()}>
          <Printer size={18} aria-hidden="true" />
          浏览器打印
        </Button>
      </div>
      <article className="installation-print-document">
        <header>
          <span className="installation-print-wordmark">
            <b>维履</b>
            <small>Weilu Service</small>
          </span>
          <div>
            <strong>安装合同与验收记录</strong>
            <small>演示业务确认 · 非电子签名</small>
          </div>
        </header>
        <h1>
          {project.customer.displayName} · {project.devices.length} 台
          {productModels ? ` ${productModels} 安装` : "设备安装"}
        </h1>
        <dl>
          <div>
            <dt>安装项目</dt>
            <dd>{project.reference}</dd>
          </div>
          <div>
            <dt>合同版本</dt>
            <dd>V{project.contractScope.versionNumber}</dd>
          </div>
          <div>
            <dt>合同金额</dt>
            <dd>{formatRenminbi(project.contractScope.totalAmountMinor)}</dd>
          </div>
          <div>
            <dt>站点</dt>
            <dd>{project.site.name}</dd>
          </div>
          <div>
            <dt>验收状态</dt>
            <dd>{acceptanceStatus}</dd>
          </div>
          <div>
            <dt>验收时间</dt>
            <dd>
              {acceptance ? formatDateTime(acceptance.decidedAt) : "尚未发生"}
            </dd>
          </div>
          <div>
            <dt>项目级检查</dt>
            <dd>
              {projectTest
                ? `V${projectTest.versionNumber} · ${projectTest.passed ? "三项通过" : "未通过"}`
                : "尚未提交"}
            </dd>
          </div>
        </dl>
        <section>
          <h2>冻结合同条目</h2>
          <table>
            <thead>
              <tr>
                <th>条目</th>
                <th>数量</th>
                <th>单价</th>
                <th>小计</th>
              </tr>
            </thead>
            <tbody>
              {project.contractScope.items.map((item) => (
                <tr key={item.id}>
                  <td>{item.description}</td>
                  <td>{item.quantity}</td>
                  <td>{formatRenminbi(item.unitPriceMinor)}</td>
                  <td>{formatRenminbi(item.lineTotalMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>设备与确切安装测试版本</h2>
          <table>
            <thead>
              <tr>
                <th>序列号</th>
                <th>安装位置</th>
                <th>测试版本</th>
                <th>状态 / 质保</th>
              </tr>
            </thead>
            <tbody>
              {project.devices.map((device) => {
                const testVersion = acceptanceDeviceTest(project, device);
                return (
                  <tr key={device.id}>
                    <td>{device.serialNumber}</td>
                    <td>{device.location}</td>
                    <td>
                      {testVersion
                        ? `V${testVersion.versionNumber} · ${testVersion.passed ? "九项通过" : "测试未通过"}`
                        : "尚未提交"}
                    </td>
                    <td>
                      {device.status === "active" ? "在用" : "待验收"}
                      {device.warranty
                        ? ` · 至 ${formatDateTime(device.warranty.endsAt)}`
                        : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="installation-print-effect">
          <h2>演示业务确认与后果</h2>
          <p>{acceptanceEffect}</p>
        </section>
        <footer>
          公开作品集 RC · 确定性合成数据 · 演示业务确认 · 非电子签名 ·
          本系统不生成服务端 PDF 或虚构电子签章
        </footer>
      </article>
    </div>
  );
}

export function InstallationAcceptanceWorkspace({
  sandbox,
  screenId,
  onNavigate,
  onOpenRoleSwitcher,
}: {
  sandbox: SandboxResponse;
  screenId: AcceptanceScreenId;
  onNavigate(screen: string): void;
  onOpenRoleSwitcher(): void;
}) {
  const [project, setProject] = useState<InstallationProject>();
  const [loading, setLoading] = useState(true);
  const [loadRevision, setLoadRevision] = useState(0);
  const [loadError, setLoadError] = useState<ApiError>();
  const [commandError, setCommandError] = useState<ApiError>();
  const [decisionMode, setDecisionMode] = useState<DecisionMode>();
  const [pending, setPending] = useState(false);
  const { clear: clearIdempotency, keyFor } = useRetryableIdempotencyKey();

  useEffect(() => {
    let cancelled = false;
    void readInstallationProjects()
      .then((result) => {
        if (!cancelled) setProject(result.projects[0]);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            acceptanceError(error, "暂时无法读取安装合同与验收状态"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadRevision, sandbox.identityRevision]);

  const retryLoad = () => {
    setLoading(true);
    setLoadError(undefined);
    setLoadRevision((revision) => revision + 1);
  };

  const isCustomerAdmin =
    sandbox.currentIdentity.identityKey === "customer_admin";
  const canDecide =
    project?.status === "pending_customer_acceptance" &&
    project.technicalComplete;
  const plannedDeviceCount = useMemo(
    () =>
      project?.plannedDevices.reduce(
        (total, planned) => total + planned.quantity,
        0,
      ) ?? 0,
    [project],
  );

  const submitDecision = async (input?: {
    reasonCode: InstallationAcceptanceRejectionReason;
    reasonDetail: string;
  }) => {
    if (!project || !decisionMode || pending) return;
    const payload = {
      command: decisionMode,
      projectId: project.id,
      expectedVersion: project.stateVersion,
      ...(input ?? {}),
    };
    setPending(true);
    setCommandError(undefined);
    try {
      const commandInput = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
        idempotencyKey: keyFor(payload),
      };
      const result =
        decisionMode === "accept"
          ? await acceptInstallationProject(sandbox, commandInput)
          : await rejectInstallationProject(sandbox, {
              ...commandInput,
              reasonCode: input!.reasonCode,
              reasonDetail: input!.reasonDetail,
            });
      setProject(result.project);
      setDecisionMode(undefined);
      clearIdempotency();
      try {
        const refreshed = await readInstallationProjects();
        setProject(
          refreshed.projects.find((item) => item.id === project.id) ??
            result.project,
        );
      } catch (error) {
        setCommandError(
          acceptanceError(
            error,
            "验收决定已提交，但最新状态刷新失败；当前显示命令返回结果。",
          ),
        );
      }
    } catch (error) {
      setCommandError(acceptanceError(error, "验收决定未提交，请核对后重试"));
    } finally {
      setPending(false);
    }
  };

  if (loading) {
    return (
      <div className="screen-content acceptance-loading" aria-live="polite">
        <ShieldCheck size={32} weight="duotone" aria-hidden="true" />
        <strong>正在核对安装交付事实</strong>
        <span>合同、设备、测试版本与当前客户权限均来自服务端。</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="screen-content acceptance-empty">
        <AcceptanceErrorNotice error={loadError} />
        <Button variant="secondary" onClick={retryLoad}>
          重新读取
        </Button>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="screen-content acceptance-empty">
        <FileText size={34} weight="duotone" aria-hidden="true" />
        <span className="eyebrow">WL-CUS12 · 安装验收</span>
        <h1>尚无可供客户验收的安装项目</h1>
        <p>安装合同确认后，调度与工程师会完成安装及技术交付。</p>
        <Button onClick={() => onNavigate("WL-CUS11")}>
          查看安装合同
          <ArrowRight size={17} aria-hidden="true" />
        </Button>
      </div>
    );
  }

  if (screenId === "WL-G11") {
    return (
      <InstallationAcceptancePrint
        project={project}
        onBack={() => onNavigate("WL-CUS12")}
      />
    );
  }

  return (
    <div className="screen-content acceptance-workspace">
      <header className="acceptance-page-header">
        <div>
          <span className="eyebrow">WL-CUS12 · 客户安装验收</span>
          <h1>{project.customer.displayName}安装交付</h1>
          <p>
            一次核对整个项目的合同范围、{project.devices.length}
            台设备与不可变技术证据。
          </p>
        </div>
        <Badge
          tone={
            project.status === "completed"
              ? "success"
              : project.status === "remediation"
                ? "danger"
                : "neutral"
          }
        >
          {statusLabels[project.status]}
        </Badge>
      </header>

      <section className="acceptance-summary" aria-label="安装验收摘要">
        <span>
          <small>安装合同</small>
          <strong>V{project.contractScope.versionNumber}</strong>
          <em>{project.reference}</em>
        </span>
        <span>
          <small>合同金额</small>
          <strong>
            {formatRenminbi(project.contractScope.totalAmountMinor)}
          </strong>
          <em>人民币 · 冻结范围</em>
        </span>
        <span>
          <small>交付设备</small>
          <strong>
            {project.devices.length} / {plannedDeviceCount} 台
          </strong>
          <em>{project.site.name}</em>
        </span>
        <span>
          <small>决定范围</small>
          <strong>整个项目</strong>
          <em>不支持部分验收</em>
        </span>
      </section>

      {!project.technicalComplete ? (
        <section className="surface acceptance-technical-block" role="alert">
          <LockKey size={30} weight="duotone" aria-hidden="true" />
          <span className="eyebrow">决定尚未开放</span>
          <h2>必须先通过所有强制技术测试</h2>
          <p>
            当前页面只提供证据核对。接受和驳回都不会出现，避免把交付决定误用为绕过技术测试的通道。
          </p>
        </section>
      ) : null}

      {project.status === "remediation" ? (
        <RemediationNotice project={project} />
      ) : null}
      {project.status === "completed" ? (
        <CompletedNotice
          project={project}
          onPrint={() => onNavigate("WL-G11")}
        />
      ) : null}

      <div className="acceptance-layout">
        <TechnicalEvidence project={project} />
        <AcceptanceConsequences project={project} />
      </div>

      {!isCustomerAdmin && canDecide ? (
        <section className="surface acceptance-permission">
          <LockKey size={26} weight="duotone" aria-hidden="true" />
          <span>
            <strong>客户操作员只能核对，不能作出验收决定</strong>
            <small>
              切换至客户管理员周岚，由她代表客户接受或驳回整个安装项目。
            </small>
          </span>
          <Button variant="secondary" onClick={onOpenRoleSwitcher}>
            切换到周岚
          </Button>
        </section>
      ) : null}

      <AcceptanceErrorNotice error={commandError} />

      {canDecide ? (
        <div
          className={`acceptance-sticky-actions ${
            isCustomerAdmin ? "" : "acceptance-sticky-actions--readonly"
          }`}
        >
          <span>
            <strong>整个安装项目 · {project.devices.length} 台设备</strong>
            <small>决定会以当前项目版本 {project.stateVersion} 原子提交</small>
          </span>
          <Button
            variant="secondary"
            disabled={!isCustomerAdmin}
            onClick={() => {
              setCommandError(undefined);
              setDecisionMode("reject");
            }}
          >
            驳回并整改
          </Button>
          <Button
            disabled={!isCustomerAdmin}
            onClick={() => {
              setCommandError(undefined);
              setDecisionMode("accept");
            }}
          >
            接受整个项目
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {decisionMode ? (
        <AcceptanceDecisionDialog
          mode={decisionMode}
          project={project}
          pending={pending}
          error={commandError}
          onClose={() => {
            if (!pending) setDecisionMode(undefined);
          }}
          onSubmit={(input) => void submitDecision(input)}
        />
      ) : null}
    </div>
  );
}
