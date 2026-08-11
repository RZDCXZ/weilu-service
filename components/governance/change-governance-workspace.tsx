"use client";

import {
  ArrowRight,
  ArrowsClockwise,
  CalendarCheck,
  CheckCircle,
  ClipboardText,
  FileText,
  LockKey,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MembershipWorkspace } from "@/components/customer/membership-workspace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { readCustomer, type CustomerDetail } from "@/lib/customer-api";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  createDataCorrection,
  createInstallationChange,
  executeDataCorrectionCommand,
  executeInstallationChangeCommand,
  readDataCorrections,
  readInstallationChanges,
} from "@/lib/governance-api";
import { readInstallationProjects } from "@/lib/installation-project-api";
import { readSurveyTask, readSurveyTasks } from "@/lib/survey-api";
import {
  executeServiceContractCommand,
  formatServiceContractDate,
  readServiceContracts,
} from "@/lib/service-contract-api";
import type {
  DataCorrection,
  InstallationChange,
  InstallationProject,
  ServiceContract,
  SurveyVersion,
} from "@/src/server/sandbox/types";

type GovernanceScreenId = "WL-SAL12" | "WL-SUP03" | "WL-CUS16";
type SelectedRecord =
  { kind: "installation"; id: string } | { kind: "correction"; id: string };

const statusLabels = {
  pending: "待双方决定",
  approved: "已批准",
  rejected: "已拒绝",
} as const;

function statusTone(status: "pending" | "approved" | "rejected") {
  return status === "approved"
    ? "success"
    : status === "rejected"
      ? "danger"
      : "accent";
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function GovernanceError({ error }: { error?: ApiError }) {
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  if (!error) return null;
  return (
    <div className="governance-error" ref={errorRef} role="alert" tabIndex={-1}>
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

function ScopeComparison({ change }: { change: InstallationChange }) {
  const rows = [
    [
      "设备型号",
      change.originalScope.productModel,
      change.proposedScope.productModel,
    ],
    [
      "安装数量",
      `${change.originalScope.quantity} 台`,
      `${change.proposedScope.quantity} 台`,
    ],
    ["安装位置", change.originalScope.location, change.proposedScope.location],
  ];
  return (
    <div className="governance-comparison" aria-label="原合同与拟议范围对照">
      <div aria-hidden="true">
        <b>字段</b>
        <b>原合同范围</b>
        <b>拟议当前范围</b>
      </div>
      {rows.map(([label, before, after]) => (
        <div key={label}>
          <strong>{label}</strong>
          <span>{before}</span>
          <span className={before === after ? undefined : "is-changed"}>
            {after}
          </span>
        </div>
      ))}
    </div>
  );
}

function InstallationChangeDetail({ change }: { change: InstallationChange }) {
  return (
    <article className="surface governance-record-detail">
      <header className="governance-record-header">
        <div>
          <span className="eyebrow">安装范围变更 · {change.reference}</span>
          <h2>{change.project.reference}</h2>
          <p>{change.reason}</p>
        </div>
        <Badge tone={statusTone(change.status)}>
          {statusLabels[change.status]}
        </Badge>
      </header>

      <ScopeComparison change={change} />

      <div className="governance-decision-grid">
        <span>
          <small>客户管理员</small>
          <strong>
            {change.decisions.customer
              ? change.decisions.customer.decision === "approved"
                ? "已确认"
                : "已拒绝"
              : "待决定"}
          </strong>
          <em>{change.decisions.customer?.displayName ?? "不可由主管代办"}</em>
        </span>
        <span>
          <small>主管</small>
          <strong>
            {change.decisions.supervisor
              ? change.decisions.supervisor.decision === "approved"
                ? "已批准"
                : "已拒绝"
              : "待决定"}
          </strong>
          <em>{change.decisions.supervisor?.displayName ?? "独立决定"}</em>
        </span>
        <span>
          <small>复勘约束</small>
          <strong>
            {change.requiresReinspection ? "必须复勘" : "无需复勘"}
          </strong>
          <em>
            {change.surveyRelationship.replacementVersion
              ? `已关联 V${change.surveyRelationship.replacementVersion.versionNumber}`
              : change.requiresReinspection
                ? "等待新可安装版本"
                : `沿用 V${change.surveyRelationship.originalVersion.versionNumber}`}
          </em>
        </span>
      </div>

      <section className="governance-trace">
        <div>
          <LockKey size={19} weight="duotone" aria-hidden="true" />
          <span>
            <strong>原合同版本保持不可变</strong>
            <small>
              合同版本 {change.originalContractVersionId.slice(0, 8)} ·
              只在双方确认后更新当前安装范围投影
            </small>
          </span>
        </div>
        <ol>
          {change.events.slice(-4).map((event) => (
            <li key={event.id}>
              <span>{event.summary}</span>
              <time>{formatTime(event.occurredAt)}</time>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}

function DataCorrectionDetail({ correction }: { correction: DataCorrection }) {
  return (
    <article className="surface governance-record-detail">
      <header className="governance-record-header">
        <div>
          <span className="eyebrow">资料更正 · {correction.reference}</span>
          <h2>
            {correction.targetType === "customer_name"
              ? "客户主体名称"
              : "已交付站点地址"}
          </h2>
          <p>{correction.reason}</p>
        </div>
        <Badge tone={statusTone(correction.status)}>
          {statusLabels[correction.status]}
        </Badge>
      </header>

      <div className="governance-value-change">
        <span>
          <small>原值</small>
          <strong>{correction.originalValue}</strong>
        </span>
        <ArrowRight size={20} aria-hidden="true" />
        <span>
          <small>新值</small>
          <strong>{correction.newValue}</strong>
        </span>
      </div>

      <dl className="governance-facts">
        <div>
          <dt>提议人</dt>
          <dd>{correction.proposedBy.displayName}</dd>
        </div>
        <div>
          <dt>批准人</dt>
          <dd>{correction.approvedBy?.displayName ?? "待主管决定"}</dd>
        </div>
        <div>
          <dt>目标投影版本</dt>
          <dd>V{correction.targetProjectionVersion}</dd>
        </div>
        <div>
          <dt>提议时间</dt>
          <dd>{formatTime(correction.proposedAt)}</dd>
        </div>
      </dl>

      <section className="governance-trace">
        <div>
          <ShieldCheck size={19} weight="duotone" aria-hidden="true" />
          <span>
            <strong>影响范围受限</strong>
            <small>{correction.affectedScope.join(" · ")}</small>
          </span>
        </div>
        <p>历史合同、联系人、验收、设备与服务事实不会被这次更正覆盖。</p>
      </section>
    </article>
  );
}

function RecordQueue({
  changes,
  corrections,
  selected,
  onSelect,
}: {
  changes: InstallationChange[];
  corrections: DataCorrection[];
  selected?: SelectedRecord;
  onSelect(value: SelectedRecord): void;
}) {
  const records = [
    ...changes.map((change) => ({
      kind: "installation" as const,
      id: change.id,
      reference: change.reference,
      title: `${change.project.reference} · 安装范围`,
      status: change.status,
      time: change.proposedAt,
      hint: change.requiresReinspection ? "需复勘" : "原合同不变",
    })),
    ...corrections.map((correction) => ({
      kind: "correction" as const,
      id: correction.id,
      reference: correction.reference,
      title:
        correction.targetType === "customer_name"
          ? "客户主体名称更正"
          : "已交付站点地址更正",
      status: correction.status,
      time: correction.proposedAt,
      hint: "仅当前投影",
    })),
  ].sort((left, right) => right.time.localeCompare(left.time));

  return (
    <section className="surface governance-queue">
      <div className="governance-section-heading">
        <div>
          <span className="eyebrow">待办与历史</span>
          <h2>受控记录</h2>
        </div>
        <Badge tone="neutral">{records.length} 条</Badge>
      </div>
      {records.length === 0 ? (
        <div className="governance-empty-records">
          <ClipboardText size={24} weight="duotone" aria-hidden="true" />
          <strong>当前没有变更记录</strong>
          <small>提交后会在这里保留原值、决定与影响范围。</small>
        </div>
      ) : (
        <div className="governance-record-list">
          {records.map((record) => (
            <button
              className={
                selected?.kind === record.kind && selected.id === record.id
                  ? "is-active"
                  : undefined
              }
              type="button"
              key={`${record.kind}-${record.id}`}
              onClick={() => onSelect({ kind: record.kind, id: record.id })}
            >
              <span>
                <small>{record.reference}</small>
                <strong>{record.title}</strong>
                <em>{record.hint}</em>
              </span>
              <Badge tone={statusTone(record.status)}>
                {statusLabels[record.status]}
              </Badge>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function DataCorrectionForm({
  sandbox,
  customer,
  pending,
  onPending,
  onCreated,
  onError,
}: {
  sandbox: SandboxResponse;
  customer: CustomerDetail;
  pending: boolean;
  onPending(value: boolean): void;
  onCreated(): Promise<void>;
  onError(error?: ApiError): void;
}) {
  const [targetType, setTargetType] = useState<
    "customer_name" | "site_address"
  >("customer_name");
  const site = customer.sites[0];
  const originalValue =
    targetType === "customer_name"
      ? customer.customer.displayName
      : site?.address;
  const projectionVersion =
    targetType === "customer_name"
      ? customer.customer.projectionVersion
      : site?.projectionVersion;
  const [newValue, setNewValue] = useState("");
  const [reason, setReason] = useState("");
  const canSubmit =
    !pending &&
    Boolean(originalValue) &&
    newValue.trim().length >= 2 &&
    newValue.trim() !== originalValue &&
    reason.trim().length >= 8;

  const submit = async () => {
    if (!canSubmit || !projectionVersion) return;
    onPending(true);
    onError(undefined);
    try {
      await createDataCorrection(sandbox, {
        targetType,
        customerKey: customer.customer.key,
        siteId: targetType === "site_address" ? (site?.id ?? null) : null,
        expectedProjectionVersion: projectionVersion,
        idempotencyKey: crypto.randomUUID(),
        newValue: newValue.trim(),
        reason: reason.trim(),
      });
      setNewValue("");
      setReason("");
      await onCreated();
    } catch (error) {
      onError(
        normalizeApiError(
          error,
          "data_correction_create_failed",
          "资料更正提议暂时无法提交",
        ),
      );
    } finally {
      onPending(false);
    }
  };

  return (
    <section className="surface governance-command-panel">
      <div className="governance-section-heading">
        <div>
          <span className="eyebrow">WL-SAL12 · 销售提议</span>
          <h2>提出资料更正</h2>
        </div>
        <FileText size={23} weight="duotone" aria-hidden="true" />
      </div>
      <label>
        <span>更正对象</span>
        <select
          value={targetType}
          onChange={(event) => {
            setTargetType(event.target.value as typeof targetType);
            setNewValue("");
          }}
        >
          <option value="customer_name">客户主体名称</option>
          <option value="site_address">已交付站点地址</option>
        </select>
      </label>
      <label>
        <span>原值 · 只读</span>
        <input value={originalValue ?? "暂无站点"} readOnly />
      </label>
      <label>
        <span>新值</span>
        <input
          value={newValue}
          placeholder={
            targetType === "customer_name"
              ? "填写更正后的主体名称"
              : "填写更正后的完整地址"
          }
          onChange={(event) => setNewValue(event.target.value)}
        />
      </label>
      <label>
        <span>更正原因</span>
        <textarea
          value={reason}
          rows={3}
          placeholder="说明资料错误来源及为何不应改写历史事实（至少 8 字）"
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="governance-command-effect">
        <LockKey size={18} weight="duotone" aria-hidden="true" />
        <span>
          <strong>主管批准前不会生效</strong>
          <small>仅更新当前客户或站点投影；历史业务记录保持原样。</small>
        </span>
      </div>
      <Button disabled={!canSubmit} onClick={submit}>
        {pending ? "正在提交…" : "提交主管确认"}
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </section>
  );
}

function InstallationChangeForm({
  sandbox,
  project,
  pending,
  onPending,
  onCreated,
  onError,
}: {
  sandbox: SandboxResponse;
  project: InstallationProject;
  pending: boolean;
  onPending(value: boolean): void;
  onCreated(): Promise<void>;
  onError(error?: ApiError): void;
}) {
  const originalDevice = project.plannedDevices[0];
  const currentLocation = project.approvedLocation ?? project.site.name;
  const [model, setModel] = useState(originalDevice?.productModel ?? "");
  const [quantity, setQuantity] = useState(originalDevice?.quantity ?? 1);
  const [location, setLocation] = useState(currentLocation);
  const [reason, setReason] = useState("");
  const requiresReinspection =
    model.trim() !== originalDevice?.productModel ||
    quantity > (originalDevice?.quantity ?? 0) ||
    location.trim() !== currentLocation;
  const changed =
    model.trim() !== originalDevice?.productModel ||
    quantity !== originalDevice?.quantity ||
    location.trim() !== currentLocation;
  const canSubmit =
    !pending &&
    changed &&
    model.trim().length >= 2 &&
    quantity > 0 &&
    location.trim().length >= 2 &&
    reason.trim().length >= 8;

  const submit = async () => {
    if (!canSubmit) return;
    onPending(true);
    onError(undefined);
    try {
      await createInstallationChange(sandbox, {
        projectId: project.id,
        expectedProjectVersion: project.stateVersion,
        idempotencyKey: crypto.randomUUID(),
        proposedModel: model.trim(),
        proposedQuantity: quantity,
        proposedLocation: location.trim(),
        reason: reason.trim(),
      });
      setReason("");
      await onCreated();
    } catch (error) {
      onError(
        normalizeApiError(
          error,
          "installation_change_create_failed",
          "安装变更提议暂时无法提交",
        ),
      );
    } finally {
      onPending(false);
    }
  };

  return (
    <section className="surface governance-command-panel">
      <div className="governance-section-heading">
        <div>
          <span className="eyebrow">WL-CUS16 · 客户管理员</span>
          <h2>提出安装范围变更</h2>
        </div>
        <ArrowsClockwise size={23} weight="duotone" aria-hidden="true" />
      </div>
      <div className="governance-form-grid">
        <label>
          <span>拟议型号</span>
          <input
            value={model}
            onChange={(event) => setModel(event.target.value)}
          />
        </label>
        <label>
          <span>拟议数量</span>
          <input
            min={1}
            type="number"
            value={quantity}
            onChange={(event) => setQuantity(Number(event.target.value))}
          />
        </label>
      </div>
      <label>
        <span>拟议安装位置</span>
        <input
          value={location}
          onChange={(event) => setLocation(event.target.value)}
        />
      </label>
      <label>
        <span>变更原因</span>
        <textarea
          value={reason}
          rows={3}
          placeholder="说明现场或客户条件变化（至少 8 字）"
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div
        className={
          requiresReinspection
            ? "governance-command-effect is-warning"
            : "governance-command-effect"
        }
      >
        {requiresReinspection ? (
          <Warning size={18} weight="duotone" aria-hidden="true" />
        ) : (
          <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
        )}
        <span>
          <strong>
            {requiresReinspection ? "系统将要求新复勘版本" : "当前变化无需复勘"}
          </strong>
          <small>客户管理员与主管必须分别确认，任何一方都不能代办。</small>
        </span>
      </div>
      <Button disabled={!canSubmit} onClick={submit}>
        {pending ? "正在提交…" : "提交安装变更"}
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </section>
  );
}

function DecisionPanel({
  sandbox,
  screenId,
  selectedChange,
  selectedCorrection,
  pending,
  onPending,
  onCompleted,
  onError,
}: {
  sandbox: SandboxResponse;
  screenId: GovernanceScreenId;
  selectedChange?: InstallationChange;
  selectedCorrection?: DataCorrection;
  pending: boolean;
  onPending(value: boolean): void;
  onCompleted(): Promise<void>;
  onError(error?: ApiError): void;
}) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const record = selectedChange ?? selectedCorrection;
  const isCustomer = screenId === "WL-CUS16";
  const alreadyDecided = selectedChange
    ? isCustomer
      ? Boolean(selectedChange.decisions.customer)
      : Boolean(selectedChange.decisions.supervisor)
    : false;
  if (
    !record ||
    record.status !== "pending" ||
    screenId === "WL-SAL12" ||
    (isCustomer && !selectedChange) ||
    alreadyDecided
  ) {
    return null;
  }

  const decide = async (approved: boolean) => {
    if (!approved && reason.trim().length < 4) {
      setReasonError("请至少填写 4 个字，说明拒绝原因。");
      window.requestAnimationFrame(() => reasonRef.current?.focus());
      return;
    }
    setReasonError(undefined);
    onPending(true);
    onError(undefined);
    try {
      if (selectedChange) {
        await executeInstallationChangeCommand(sandbox, {
          changeId: selectedChange.id,
          commandKey: isCustomer
            ? approved
              ? "customer-confirm"
              : "customer-reject"
            : approved
              ? "supervisor-approve"
              : "supervisor-reject",
          expectedVersion: selectedChange.stateVersion,
          idempotencyKey: crypto.randomUUID(),
          ...(approved ? {} : { reason: reason.trim() }),
        });
      } else if (selectedCorrection && !isCustomer) {
        await executeDataCorrectionCommand(sandbox, {
          correctionId: selectedCorrection.id,
          commandKey: approved ? "approve" : "reject",
          expectedVersion: selectedCorrection.stateVersion,
          idempotencyKey: crypto.randomUUID(),
          ...(approved ? {} : { reason: reason.trim() }),
        });
      }
      setReason("");
      await onCompleted();
    } catch (error) {
      onError(
        normalizeApiError(
          error,
          "governance_decision_failed",
          "当前决定暂时无法提交，请读取最新记录后重试",
        ),
      );
    } finally {
      onPending(false);
    }
  };

  return (
    <section className="surface governance-decision-panel">
      <span className="eyebrow">
        {isCustomer ? "客户管理员决定" : "主管独立决定"}
      </span>
      <h2>{isCustomer ? "确认拟议安装范围" : "核对后批准或拒绝"}</h2>
      <ul>
        <li>原值、新值、理由与影响范围将随决定一并保留。</li>
        <li>
          {selectedChange
            ? "批准不改写原合同；满足双方决定及复勘约束后才更新当前范围。"
            : "批准只更新当前资料投影，不回写历史合同或交付事实。"}
        </li>
      </ul>
      <label>
        <span>拒绝原因</span>
        <textarea
          ref={reasonRef}
          aria-describedby={reasonError ? "governance-reason-error" : undefined}
          aria-invalid={Boolean(reasonError)}
          value={reason}
          rows={2}
          placeholder="拒绝时至少填写 4 个字"
          onChange={(event) => {
            setReason(event.target.value);
            if (event.target.value.trim().length >= 4) {
              setReasonError(undefined);
            }
          }}
        />
        {reasonError ? (
          <small
            className="governance-field-error"
            id="governance-reason-error"
            role="alert"
          >
            {reasonError}
          </small>
        ) : null}
      </label>
      <div className="governance-decision-actions">
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => decide(false)}
        >
          <X size={16} aria-hidden="true" />
          拒绝
        </Button>
        <Button disabled={pending} onClick={() => decide(true)}>
          <CheckCircle size={16} weight="fill" aria-hidden="true" />
          {isCustomer ? "确认变更" : "批准记录"}
        </Button>
      </div>
    </section>
  );
}

function ReinspectionLinkPanel({
  sandbox,
  change,
  pending,
  onPending,
  onCompleted,
  onError,
}: {
  sandbox: SandboxResponse;
  change: InstallationChange;
  pending: boolean;
  onPending(value: boolean): void;
  onCompleted(): Promise<void>;
  onError(error?: ApiError): void;
}) {
  const [surveyVersionId, setSurveyVersionId] = useState("");
  const [candidates, setCandidates] = useState<SurveyVersion[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [candidateError, setCandidateError] = useState<ApiError>();
  const [candidateReloadVersion, setCandidateReloadVersion] = useState(0);
  const canLink = !pending && Boolean(surveyVersionId);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        setLoadingCandidates(true);
        setCandidateError(undefined);
        try {
          const taskList = await readSurveyTasks();
          const relatedTasks = taskList.tasks.filter(
            (task) =>
              task.customer.key === change.project.customerKey &&
              task.site.id === change.project.siteId,
          );
          const details = await Promise.all(
            relatedTasks.map((task) =>
              readSurveyTask(task.id, crypto.randomUUID()),
            ),
          );
          const nextCandidates = details
            .flatMap((detail) => detail.versions)
            .filter(
              (version) =>
                version.revisionKind === "reinspection" &&
                version.correctsVersionId ===
                  change.surveyRelationship.originalVersion.id &&
                version.result === "installable",
            );
          if (cancelled) return;
          setCandidates(nextCandidates);
          setSurveyVersionId(nextCandidates[0]?.id ?? "");
          setCandidateError(undefined);
        } catch (error) {
          if (cancelled) return;
          setCandidateError(
            normalizeApiError(
              error,
              "survey_candidates_failed",
              "暂时无法读取复勘候选，请稍后重试。",
            ),
          );
        } finally {
          if (!cancelled) setLoadingCandidates(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    change.project.customerKey,
    change.project.siteId,
    change.surveyRelationship.originalVersion.id,
    candidateReloadVersion,
  ]);

  const linkSurvey = async () => {
    if (!canLink) return;
    onPending(true);
    onError(undefined);
    try {
      await executeInstallationChangeCommand(sandbox, {
        changeId: change.id,
        commandKey: "link-survey",
        expectedVersion: change.stateVersion,
        idempotencyKey: crypto.randomUUID(),
        surveyVersionId: surveyVersionId.trim(),
      });
      setSurveyVersionId("");
      await onCompleted();
    } catch (error) {
      onError(
        normalizeApiError(
          error,
          "installation_change_survey_link_failed",
          "复勘版本暂时无法关联，请核对版本关系后重试",
        ),
      );
    } finally {
      onPending(false);
    }
  };

  return (
    <section className="surface governance-command-panel">
      <div className="governance-section-heading">
        <div>
          <span className="eyebrow">WL-SUP03 · 复勘约束</span>
          <h2>关联新复勘版本</h2>
        </div>
        <ClipboardText size={23} weight="duotone" aria-hidden="true" />
      </div>
      <p className="governance-command-copy">
        系统只列出同一站点、明确纠正原勘察版本且结论为“可安装”的候选。
      </p>
      <label>
        <span>可关联复勘版本</span>
        <select
          value={surveyVersionId}
          onChange={(event) => setSurveyVersionId(event.target.value)}
        >
          <option value="">
            {loadingCandidates
              ? "正在读取复勘候选…"
              : candidates.length === 0
                ? "暂无合格复勘版本"
                : "请选择复勘版本"}
          </option>
          {candidates.map((version) => (
            <option key={version.id} value={version.id}>
              V{version.versionNumber} · {version.conclusion}
            </option>
          ))}
        </select>
        {candidateError ? (
          <span className="governance-candidate-error" role="alert">
            <small className="governance-field-error">
              {candidateError.message}
              {candidateError.correlationId
                ? ` 关联编号：${candidateError.correlationId}`
                : ""}
            </small>
            <Button
              variant="secondary"
              onClick={() =>
                setCandidateReloadVersion((version) => version + 1)
              }
            >
              重新读取
            </Button>
          </span>
        ) : candidates.length === 0 && !loadingCandidates ? (
          <small>请先由工程师提交安装条件复勘，再回到本页关联。</small>
        ) : null}
      </label>
      <Button disabled={!canLink} onClick={linkSurvey}>
        {pending ? "正在关联…" : "关联复勘版本"}
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </section>
  );
}

export function ChangeGovernanceWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: GovernanceScreenId;
  onNavigate?(screen: string): void;
}) {
  const [changes, setChanges] = useState<InstallationChange[]>([]);
  const [corrections, setCorrections] = useState<DataCorrection[]>([]);
  const [projects, setProjects] = useState<InstallationProject[]>([]);
  const [customer, setCustomer] = useState<CustomerDetail>();
  const [selected, setSelected] = useState<SelectedRecord>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();

  const load = useCallback(async () => {
    try {
      const [nextChanges, nextCorrections, nextProjects, nextCustomer] =
        await Promise.all([
          screenId === "WL-CUS16" || screenId === "WL-SUP03"
            ? readInstallationChanges()
            : Promise.resolve({ changes: [] }),
          screenId === "WL-SAL12" || screenId === "WL-SUP03"
            ? readDataCorrections()
            : Promise.resolve({ corrections: [] }),
          screenId === "WL-CUS16"
            ? readInstallationProjects()
            : Promise.resolve({ projects: [] }),
          screenId === "WL-SAL12"
            ? readCustomer("qingcheng-yunqili")
            : Promise.resolve(undefined),
        ]);
      setError(undefined);
      setChanges(nextChanges.changes);
      setCorrections(nextCorrections.corrections);
      setProjects(nextProjects.projects);
      setCustomer(nextCustomer);
      const firstChange = nextChanges.changes[0];
      const firstCorrection = nextCorrections.corrections[0];
      setSelected(
        firstChange
          ? { kind: "installation", id: firstChange.id }
          : firstCorrection
            ? { kind: "correction", id: firstCorrection.id }
            : undefined,
      );
    } catch (loadError) {
      setError(
        normalizeApiError(
          loadError,
          "governance_workspace_failed",
          "暂时无法读取受控变更记录",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [screenId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedChange = useMemo(
    () =>
      selected?.kind === "installation"
        ? changes.find((change) => change.id === selected.id)
        : undefined,
    [changes, selected],
  );
  const selectedCorrection = useMemo(
    () =>
      selected?.kind === "correction"
        ? corrections.find((correction) => correction.id === selected.id)
        : undefined,
    [corrections, selected],
  );
  const pendingCount = [...changes, ...corrections].filter(
    (record) => record.status === "pending",
  ).length;
  const requiresReinspectionCount = changes.filter(
    (change) =>
      change.status === "pending" &&
      change.requiresReinspection &&
      !change.surveyRelationship.replacementVersion,
  ).length;
  const title =
    screenId === "WL-SAL12"
      ? "资料更正提议"
      : screenId === "WL-CUS16"
        ? "安装变更确认"
        : "变更与更正审批";
  const project = projects[0];

  if (loading) {
    return (
      <div className="governance-loading" role="status">
        <ArrowsClockwise size={25} weight="duotone" aria-hidden="true" />
        <strong>正在读取不可变记录与当前投影…</strong>
      </div>
    );
  }

  return (
    <div className="governance-workspace">
      <header className="governance-page-header">
        <div>
          <span className="eyebrow">{screenId} · 现场账本</span>
          <h1>{title}</h1>
          <p>
            原始事实不被覆盖；提议、独立决定、复勘关系与最终影响范围持续可追溯。
          </p>
        </div>
        <Badge tone="neutral">合成数据 · 当前投影</Badge>
      </header>

      <GovernanceError error={error} />

      <section className="governance-summary" aria-label="变更与更正摘要">
        <span>
          <small>待决定</small>
          <strong>{pendingCount}</strong>
          <em>需由对应角色在线提交</em>
        </span>
        <span>
          <small>等待复勘</small>
          <strong>{requiresReinspectionCount}</strong>
          <em>新版本必须结论可安装</em>
        </span>
        <span>
          <small>原合同</small>
          <strong>锁定</strong>
          <em>历史版本永不回写</em>
        </span>
        <span>
          <small>并发控制</small>
          <strong>版本化</strong>
          <em>陈旧决定会被安全拒绝</em>
        </span>
      </section>

      {screenId === "WL-CUS16" && !project ? (
        <section className="surface governance-no-project">
          <FileText size={28} weight="duotone" aria-hidden="true" />
          <div>
            <h2>尚无可变更的安装项目</h2>
            <p>请先确认安装合同；项目创建后才能对型号、数量或位置提出变更。</p>
          </div>
          <Button variant="secondary" onClick={() => onNavigate?.("WL-CUS11")}>
            前往合同确认
          </Button>
        </section>
      ) : (
        <div className="governance-layout">
          <div className="governance-main-column">
            <RecordQueue
              changes={changes}
              corrections={corrections}
              selected={selected}
              onSelect={setSelected}
            />
            {selectedChange ? (
              <InstallationChangeDetail change={selectedChange} />
            ) : selectedCorrection ? (
              <DataCorrectionDetail correction={selectedCorrection} />
            ) : null}
          </div>

          <aside className="governance-side-column">
            {screenId === "WL-SUP03" &&
            selectedChange?.status === "pending" &&
            selectedChange.requiresReinspection &&
            !selectedChange.surveyRelationship.replacementVersion ? (
              <ReinspectionLinkPanel
                sandbox={sandbox}
                change={selectedChange}
                pending={pending}
                onPending={setPending}
                onCompleted={load}
                onError={setError}
              />
            ) : null}
            <DecisionPanel
              sandbox={sandbox}
              screenId={screenId}
              selectedChange={selectedChange}
              selectedCorrection={selectedCorrection}
              pending={pending}
              onPending={setPending}
              onCompleted={load}
              onError={setError}
            />
            {screenId === "WL-SAL12" && customer ? (
              <DataCorrectionForm
                sandbox={sandbox}
                customer={customer}
                pending={pending}
                onPending={setPending}
                onCreated={load}
                onError={setError}
              />
            ) : null}
            {screenId === "WL-CUS16" && project ? (
              <InstallationChangeForm
                sandbox={sandbox}
                project={project}
                pending={pending}
                onPending={setPending}
                onCreated={load}
                onError={setError}
              />
            ) : null}
            {screenId === "WL-SUP03" &&
            !selectedChange &&
            !selectedCorrection ? (
              <section className="surface governance-command-panel">
                <ShieldCheck size={24} weight="duotone" aria-hidden="true" />
                <h2>当前队列已处理</h2>
                <p>新的安装变更或资料更正提交后会出现在这里。</p>
              </section>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}

export function InstallationChangePermissionWorkspace({
  onOpenRoleSwitcher,
}: {
  onOpenRoleSwitcher(): void;
}) {
  return (
    <div className="governance-workspace">
      <header className="governance-page-header">
        <div>
          <span className="eyebrow">WL-CUS16 · 权限边界</span>
          <h1>无法访问安装变更</h1>
          <p>
            客户操作员可参与日常协作，但不能代表客户管理员提出或确认安装范围变更。
          </p>
        </div>
        <Badge tone="danger">需要客户管理员</Badge>
      </header>
      <section className="surface governance-no-project governance-permission-panel">
        <LockKey size={28} weight="duotone" aria-hidden="true" />
        <div>
          <h2>当前身份没有此操作权限</h2>
          <p>请切换至客户管理员；直接访问该地址也不会展示或提交受控变更。</p>
        </div>
        <Button variant="secondary" onClick={onOpenRoleSwitcher}>
          切换身份
        </Button>
      </section>
    </div>
  );
}

function ServiceContractTerminationApprovalWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [contracts, setContracts] = useState<ServiceContract[]>([]);
  const [asOf, setAsOf] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [loadUnavailable, setLoadUnavailable] = useState(false);
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const noticeRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef(new Map<string, string>());

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  const load = useCallback(async () => {
    const workspace = await readServiceContracts();
    setLoadUnavailable(false);
    setAsOf(workspace.asOf);
    setContracts(
      workspace.contracts.filter(
        (contract) =>
          contract.status === "active" &&
          Date.parse(contract.effectiveEndsAt) > Date.parse(workspace.asOf) &&
          contract.termination?.status === "pending",
      ),
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readServiceContracts()
      .then((workspace) => {
        if (cancelled) return;
        setLoadUnavailable(false);
        setAsOf(workspace.asOf);
        setContracts(
          workspace.contracts.filter(
            (contract) =>
              contract.status === "active" &&
              Date.parse(contract.effectiveEndsAt) >
                Date.parse(workspace.asOf) &&
              contract.termination?.status === "pending",
          ),
        );
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setLoadUnavailable(true);
        setError(
          normalizeApiError(
            reason,
            "service_contract_read_failed",
            "暂时无法读取待审批的服务合同终止申请",
          ),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sandbox.sandboxId, sandbox.currentIdentity.identityKey]);

  const retryLoad = async () => {
    setLoading(true);
    setError(undefined);
    try {
      await load();
    } catch (reason: unknown) {
      setLoadUnavailable(true);
      setError(
        normalizeApiError(
          reason,
          "service_contract_read_failed",
          "暂时无法读取待审批的服务合同终止申请",
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const approve = async (contract: ServiceContract) => {
    const scope = `${contract.id}:${contract.stateVersion}:approve-termination`;
    const idempotencyKey = keysRef.current.get(scope) ?? crypto.randomUUID();
    keysRef.current.set(scope, idempotencyKey);
    setPending(scope);
    setError(undefined);
    setNotice(undefined);
    let result;
    try {
      result = await executeServiceContractCommand(sandbox, {
        contractId: contract.id,
        commandKey: "approve-termination",
        expectedVersion: contract.stateVersion,
        idempotencyKey,
      });
    } catch (reason: unknown) {
      const normalized = normalizeApiError(
        reason,
        "service_contract_termination_approval_failed",
        "暂时无法批准服务合同终止申请",
      );
      setError(normalized);
      if (
        normalized.error === "version_conflict" ||
        normalized.error === "service_contract_termination_invalid"
      ) {
        try {
          await load();
        } catch {
          setLoadUnavailable(true);
          setError({
            ...normalized,
            message: "审批事实已发生变化，但最新队列暂时无法读取，请重新加载。",
          });
        }
      }
      setPending(undefined);
      return;
    }

    keysRef.current.delete(scope);
    setContracts((current) =>
      current.filter((item) => item.id !== result.contract.id),
    );
    setNotice(
      `${result.contract.reference} V${result.contract.versionNumber} 的提前终止已批准。`,
    );
    try {
      await load();
    } catch {
      setLoadUnavailable(true);
      setError({
        error: "service_contract_approval_refresh_failed",
        message: "批准已记录，但最新审批队列暂时无法刷新，请重新读取。",
      });
    } finally {
      setPending(undefined);
    }
  };

  return (
    <div className="governance-workspace service-contract-approval-workspace">
      <header className="governance-page-header">
        <div>
          <span className="eyebrow">WL-SUP03 · 服务合同终止</span>
          <h1>提前终止审批</h1>
          <p>
            独立核对销售提交的终止原因和生效方式；批准前，设备仍按当前服务合同享有增强权益。
          </p>
        </div>
        <Badge
          tone={
            !loading && !loadUnavailable && contracts.length > 0
              ? "accent"
              : "neutral"
          }
        >
          {loading
            ? "正在读取"
            : loadUnavailable
              ? "队列待确认"
              : `${contracts.length} 项待审批`}
        </Badge>
      </header>

      <GovernanceError error={error} />
      {notice ? (
        <div
          className="service-contract-notice"
          ref={noticeRef}
          role="status"
          tabIndex={-1}
        >
          <CheckCircle size={19} weight="duotone" aria-hidden="true" />
          {notice}
        </div>
      ) : null}

      {loading ? (
        <section
          className="surface service-contract-approval-empty"
          aria-live="polite"
        >
          <ArrowsClockwise size={28} weight="duotone" aria-hidden="true" />
          <strong>正在读取终止审批队列</strong>
        </section>
      ) : loadUnavailable ? (
        <section className="surface service-contract-approval-empty">
          <Warning size={30} weight="duotone" aria-hidden="true" />
          <strong>审批队列尚未确认</strong>
          <span>读取失败不代表当前没有待审批事项。</span>
          <Button variant="secondary" onClick={() => void retryLoad()}>
            重新读取
          </Button>
        </section>
      ) : contracts.length === 0 ? (
        <section className="surface service-contract-approval-empty">
          <ShieldCheck size={30} weight="duotone" aria-hidden="true" />
          <strong>暂无待审批的服务合同终止</strong>
          <span>销售提交新的提前终止申请后，会在此处等待独立批准。</span>
        </section>
      ) : (
        <section
          className="service-contract-approval-list"
          aria-label="待审批的服务合同终止"
        >
          {contracts.map((contract) => {
            const termination = contract.termination;
            if (!termination || termination.status !== "pending") return null;
            const scope = `${contract.id}:${contract.stateVersion}:approve-termination`;
            return (
              <article
                className="surface service-contract-approval-card"
                key={contract.id}
              >
                <header>
                  <span>
                    <small>
                      {contract.reference} · V{contract.versionNumber}
                    </small>
                    <strong>{contract.customer.displayName}</strong>
                    <em>
                      {contract.site.name} · {contract.devices.length}{" "}
                      台覆盖设备
                    </em>
                  </span>
                  <Badge tone="accent">待主管批准</Badge>
                </header>
                <dl>
                  <div>
                    <dt>生效方式</dt>
                    <dd>
                      {termination.effectiveMode === "upon_approval"
                        ? "主管批准时立即生效"
                        : termination.effectiveAt &&
                            asOf &&
                            Date.parse(termination.effectiveAt) <=
                              Date.parse(asOf)
                          ? "预约时点已过；批准时生效"
                          : `预约 ${formatServiceContractDate(termination.effectiveAt!)}`}
                    </dd>
                  </div>
                  <div>
                    <dt>原合同终止日</dt>
                    <dd>{formatServiceContractDate(contract.endsAt)}</dd>
                  </div>
                  <div>
                    <dt>提交人</dt>
                    <dd>{termination.proposedBy.displayName}</dd>
                  </div>
                </dl>
                <div className="service-contract-approval-reason">
                  <CalendarCheck
                    size={20}
                    weight="duotone"
                    aria-hidden="true"
                  />
                  <span>
                    <small>终止原因</small>
                    <strong>{termination.reason}</strong>
                  </span>
                </div>
                <footer>
                  <span>
                    批准决定会进入不可变审计时间线，并据所选方式确定实际权益结束时间。
                  </span>
                  <Button
                    disabled={Boolean(pending)}
                    onClick={() => void approve(contract)}
                  >
                    {pending === scope ? "正在批准…" : "批准提前终止"}
                  </Button>
                </footer>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

export function SupervisorApprovalWorkspace({
  sandbox,
  onOpenRoleSwitcher,
}: {
  sandbox: SandboxResponse;
  onOpenRoleSwitcher(): void;
}) {
  const [tab, setTab] = useState<
    "governance" | "service-contract" | "membership"
  >("governance");
  const tabs = ["governance", "service-contract", "membership"] as const;
  const selectTab = (next: (typeof tabs)[number]) => {
    setTab(next);
    requestAnimationFrame(() =>
      document.getElementById(`supervisor-tab-${next}`)?.focus(),
    );
  };
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = tabs.indexOf(tab);
    const nextIndex =
      event.key === "ArrowRight"
        ? (currentIndex + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (currentIndex - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    selectTab(tabs[nextIndex]);
  };
  return (
    <div className="supervisor-approval-workspace">
      <div className="governance-tabs" role="tablist" aria-label="主管审批类别">
        <button
          id="supervisor-tab-governance"
          className={tab === "governance" ? "is-active" : undefined}
          type="button"
          role="tab"
          aria-selected={tab === "governance"}
          aria-controls="supervisor-panel-governance"
          tabIndex={tab === "governance" ? 0 : -1}
          onClick={() => selectTab("governance")}
          onKeyDown={handleTabKeyDown}
        >
          范围与资料
        </button>
        <button
          id="supervisor-tab-service-contract"
          className={tab === "service-contract" ? "is-active" : undefined}
          type="button"
          role="tab"
          aria-selected={tab === "service-contract"}
          aria-controls="supervisor-panel-service-contract"
          tabIndex={tab === "service-contract" ? 0 : -1}
          onClick={() => selectTab("service-contract")}
          onKeyDown={handleTabKeyDown}
        >
          服务合同终止
        </button>
        <button
          id="supervisor-tab-membership"
          className={tab === "membership" ? "is-active" : undefined}
          type="button"
          role="tab"
          aria-selected={tab === "membership"}
          aria-controls="supervisor-panel-membership"
          tabIndex={tab === "membership" ? 0 : -1}
          onClick={() => selectTab("membership")}
          onKeyDown={handleTabKeyDown}
        >
          客户成员邀请
        </button>
      </div>
      <div
        id="supervisor-panel-governance"
        role="tabpanel"
        aria-labelledby="supervisor-tab-governance"
        hidden={tab !== "governance"}
        tabIndex={0}
      >
        {tab === "governance" ? (
          <ChangeGovernanceWorkspace sandbox={sandbox} screenId="WL-SUP03" />
        ) : null}
      </div>
      <div
        id="supervisor-panel-service-contract"
        role="tabpanel"
        aria-labelledby="supervisor-tab-service-contract"
        hidden={tab !== "service-contract"}
        tabIndex={0}
      >
        {tab === "service-contract" ? (
          <ServiceContractTerminationApprovalWorkspace sandbox={sandbox} />
        ) : null}
      </div>
      <div
        id="supervisor-panel-membership"
        role="tabpanel"
        aria-labelledby="supervisor-tab-membership"
        hidden={tab !== "membership"}
        tabIndex={0}
      >
        {tab === "membership" ? (
          <MembershipWorkspace
            sandbox={sandbox}
            customerKey="qingcheng-yunqili"
            screenId="WL-SUP03"
            onOpenRoleSwitcher={onOpenRoleSwitcher}
          />
        ) : null}
      </div>
    </div>
  );
}
