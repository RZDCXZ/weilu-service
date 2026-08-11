"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Clock,
  Headset,
  ListChecks,
  ShieldCheck,
  Siren,
  SpinnerGap,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  decideDispatchTriage,
  dispatchRemoteOnsiteTransitionRequired,
  dispatchPriorityLabels,
  dispatchSeverityLabels,
  dispatchSymptomLabels,
  moveRemoteServiceOnsite,
  readDispatchServiceRequest,
  readDispatchTriageQueue,
  recordDispatchFirstResponse,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  formatServiceMinutes,
  formatServiceRequestDate,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import {
  defaultRemoteOnsiteFallbackReason,
  remoteOnsiteFallbackReason,
  remoteServiceRequiresOnsiteTest,
} from "@/lib/remote-service-api";
import type {
  DispatchServiceRequestDetail,
  DispatchTriageQueue,
  ServiceRequestDetail,
} from "@/src/server/sandbox/types";

type ScreenId = "WL-DSP01" | "WL-DSP03" | "WL-DSP04";
type QueueFilter = DispatchTriageQueue["filter"];
type Severity = ServiceRequestDetail["request"]["severity"];
type Priority = ServiceRequestDetail["request"]["priority"];

const queueFilters: Array<{
  value: QueueFilter;
  label: string;
  count: keyof DispatchTriageQueue["counts"];
}> = [
  { value: "all", label: "全部待分诊", count: "all" },
  { value: "safety", label: "安全危险", count: "safety" },
  { value: "sla_risk", label: "SLA 风险", count: "slaRisk" },
  {
    value: "business_blocked",
    label: "业务阻塞",
    count: "businessBlocked",
  },
];

const riskLabels = {
  breached: "已超时",
  at_risk: "临近时限",
  on_track: "时限正常",
  stopped: "已停止",
  not_applicable: "无目标",
} as const;

const blockageLabels = {
  safety_stop: "安全停用",
  full_service_blocked: "完全阻塞",
  partial_degradation: "部分受限",
  consultation: "无业务阻塞",
} as const;

const rejectionReasons = [
  ["invalid_customer_device_relationship", "客户设备关系无效"],
  ["not_charging_device_after_sales", "非充电设备售后事项"],
  ["no_meaningful_content", "明显无有效内容"],
] as const;

const defaultResponseSummary =
  "已联系客户核对症状与当前安全状态，并确认下一步处理窗口。";

type CommandField =
  | "responseSummary"
  | "severityReason"
  | "priorityReason"
  | "rejectionDetail"
  | "onsiteFallbackReason";

const commandFieldIds: Record<CommandField, string> = {
  responseSummary: "dispatch-response-summary",
  severityReason: "dispatch-severity-reason",
  priorityReason: "dispatch-priority-reason",
  rejectionDetail: "dispatch-rejection-detail",
  onsiteFallbackReason: "dispatch-onsite-fallback-reason",
};

function riskTone(risk: string) {
  return risk === "breached"
    ? "danger"
    : risk === "at_risk"
      ? "accent"
      : "neutral";
}

function currentStateLabel(detail: DispatchServiceRequestDetail) {
  if (detail.triageSupersession) return "安全升级 · 紧急现场履约";
  if (detail.remoteOnsiteFallback) return "已转入现场履约";
  if (dispatchRemoteOnsiteTransitionRequired(detail)) return "等待转现场";
  if (detail.triageDecision?.decision === "rejected") return "服务商已合法拒绝";
  if (detail.triageDecision?.decision === "remote") return "远程履约中";
  if (detail.triageDecision?.decision === "onsite") return "现场工单继续";
  if (detail.firstResponse) return "等待分诊决定";
  return "等待首次有效响应";
}

function queueRowTitle(item: DispatchTriageQueue["items"][number]) {
  return `${item.customer.displayName} · ${item.device.productModel}`;
}

function ApiErrorContent({ value }: { value: ApiError }) {
  return (
    <>
      <span>{value.message}</span>
      {value.correlationId ? (
        <small>关联编号：{value.correlationId}</small>
      ) : null}
    </>
  );
}

export function DispatchTriageWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: ScreenId;
  onNavigate: (screen: string) => void;
}) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [queue, setQueue] = useState<DispatchTriageQueue>();
  const [detail, setDetail] = useState<DispatchServiceRequestDetail>();
  const [selectedRequestId, setSelectedRequestId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [queueReloadKey, setQueueReloadKey] = useState(0);
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [warning, setWarning] = useState<ApiError>();
  const [queueError, setQueueError] = useState<ApiError>();
  const [detailError, setDetailError] = useState<ApiError>();
  const [fieldError, setFieldError] = useState<{
    field: CommandField;
    message: string;
  }>();
  const [success, setSuccess] = useState<string>();
  const [responseChannel, setResponseChannel] = useState<
    "simulated_phone" | "portal_follow_up" | "in_person"
  >("simulated_phone");
  const [responseSummary, setResponseSummary] = useState(
    defaultResponseSummary,
  );
  const [severity, setSeverity] = useState<Severity>("consultation");
  const [priority, setPriority] = useState<Priority>("normal");
  const [severityReason, setSeverityReason] = useState("");
  const [priorityReason, setPriorityReason] = useState("");
  const [decision, setDecision] = useState<"remote" | "onsite" | "reject">(
    "remote",
  );
  const [rejectionReason, setRejectionReason] = useState<
    (typeof rejectionReasons)[number][0]
  >("invalid_customer_device_relationship");
  const [rejectionDetail, setRejectionDetail] = useState("");
  const [onsiteFallbackReason, setOnsiteFallbackReason] = useState(
    defaultRemoteOnsiteFallbackReason,
  );
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let requesting = false;
    const loadQueue = async () => {
      if (requesting || controller.signal.aborted) return;
      requesting = true;
      try {
        const result = await readDispatchTriageQueue(filter, controller.signal);
        setQueue(result);
        setQueueError(undefined);
        setSelectedRequestId(
          (current) =>
            current ??
            result.items[0]?.request.id ??
            result.remoteFollowups?.[0]?.request.id,
        );
      } catch (caught: unknown) {
        if (controller.signal.aborted) return;
        setQueueError(
          normalizeApiError(
            caught,
            "dispatch_triage_queue_failed",
            "暂时无法读取调度分诊队列",
          ),
        );
      } finally {
        requesting = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadQueue();
    };
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setQueue(undefined);
      setQueueError(undefined);
      void loadQueue();
    });
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [filter, queueReloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  useEffect(() => {
    if (screenId !== "WL-DSP04" || !selectedRequestId) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setDetailLoading(true);
      setDetail(undefined);
      setDetailError(undefined);
      setError(undefined);
      setWarning(undefined);
      setSuccess(undefined);
      setFieldError(undefined);
      setResponseChannel("simulated_phone");
      setResponseSummary(defaultResponseSummary);
      setSeverityReason("");
      setPriorityReason("");
      setRejectionReason("invalid_customer_device_relationship");
      setRejectionDetail("");
      setOnsiteFallbackReason(defaultRemoteOnsiteFallbackReason);
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      void readDispatchServiceRequest(selectedRequestId, controller.signal)
        .then((result) => {
          setDetail(result);
          setSeverity(result.systemAssessment.severity);
          setPriority(result.systemAssessment.priority);
          setDecision(
            result.systemAssessment.severity === "safety_hazard"
              ? "onsite"
              : "remote",
          );
          setOnsiteFallbackReason(remoteOnsiteFallbackReason(result));
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          setDetailError(
            normalizeApiError(
              caught,
              "dispatch_service_request_detail_failed",
              "暂时无法读取调度分诊详情",
            ),
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setDetailLoading(false);
        });
    });
    return () => controller.abort();
  }, [detailReloadKey, screenId, selectedRequestId]);

  const openRequest = (requestId: string) => {
    setSelectedRequestId(requestId);
    setDetail(undefined);
    setSuccess(undefined);
    setError(undefined);
    onNavigate("WL-DSP04");
  };

  const refreshQueue = () =>
    readDispatchTriageQueue(filter).then((result) => setQueue(result));

  const refreshQueueAfterCommand = async () => {
    try {
      await refreshQueue();
      setWarning(undefined);
    } catch (caught: unknown) {
      setWarning(
        normalizeApiError(
          caught,
          "dispatch_triage_queue_failed",
          "命令已保存，但队列暂时无法刷新；返回队列时可重试。",
        ),
      );
    }
  };

  const showFieldError = (field: CommandField, message: string) => {
    setFieldError({ field, message });
    setError({ error: "invalid_field", message });
    requestAnimationFrame(() =>
      document.getElementById(commandFieldIds[field])?.focus(),
    );
  };

  const submitFirstResponse = async () => {
    if (!detail) return;
    const summary = responseSummary.trim();
    if (summary.length < 5 || summary.length > 600) {
      showFieldError("responseSummary", "请记录 5–600 个字的有效联络摘要。");
      return;
    }
    const payload = {
      expectedVersion: detail.request.stateVersion,
      channel: responseChannel,
      summary,
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      commandKeyRef,
      commandFingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    setFieldError(undefined);
    try {
      const result = await recordDispatchFirstResponse(
        sandbox,
        detail.request.id,
        { idempotencyKey, ...payload },
      );
      setDetail(result);
      setSeverity(result.systemAssessment.severity);
      setPriority(result.systemAssessment.priority);
      setDecision(
        result.systemAssessment.severity === "safety_hazard"
          ? "onsite"
          : "remote",
      );
      setSuccess(
        result.replayed
          ? "已返回原首次响应结果。"
          : "首次有效响应已记录，响应 SLA 已独立停止。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      await refreshQueueAfterCommand();
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        "dispatch_first_response_failed",
        "首次响应暂时无法记录，请安全重试",
      );
      setError(normalized);
      if (
        normalized.error === "service_request_changed" ||
        normalized.error === "first_response_already_recorded"
      ) {
        try {
          const latest = await readDispatchServiceRequest(detail.request.id);
          setDetail(latest);
          setSeverity(latest.systemAssessment.severity);
          setPriority(latest.systemAssessment.priority);
          setSeverityReason("");
          setPriorityReason("");
          setRejectionDetail("");
          setDecision(
            latest.systemAssessment.severity === "safety_hazard"
              ? "onsite"
              : "remote",
          );
          commandKeyRef.current = undefined;
          commandFingerprintRef.current = undefined;
        } catch (refreshCaught: unknown) {
          setError(
            normalizeApiError(
              refreshCaught,
              "dispatch_service_request_detail_failed",
              "业务事实已变化，但最新详情暂时无法读取，请重试。",
            ),
          );
          return;
        }
        await refreshQueueAfterCommand();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const severityChanged = detail
    ? severity !== detail.systemAssessment.severity
    : false;
  const priorityChanged = detail
    ? priority !== detail.systemAssessment.priority
    : false;

  const submitTriage = async () => {
    if (!detail) return;
    if (
      severityChanged &&
      (severityReason.trim().length < 5 || severityReason.trim().length > 600)
    ) {
      showFieldError(
        "severityReason",
        "覆盖系统严重度时必须填写 5–600 个字的事实原因。",
      );
      return;
    }
    if (
      priorityChanged &&
      (priorityReason.trim().length < 5 || priorityReason.trim().length > 600)
    ) {
      showFieldError(
        "priorityReason",
        "覆盖处理优先级时必须填写 5–600 个字的事实原因。",
      );
      return;
    }
    if (
      decision === "reject" &&
      (rejectionDetail.trim().length < 5 || rejectionDetail.trim().length > 600)
    ) {
      showFieldError(
        "rejectionDetail",
        "拒绝时必须保存 5–600 个字的明确事实说明。",
      );
      return;
    }
    const decisionInput =
      decision === "reject"
        ? {
            kind: "reject" as const,
            reasonCode: rejectionReason,
            reasonDetail: rejectionDetail.trim(),
          }
        : { kind: decision };
    const payload = {
      expectedVersion: detail.request.stateVersion,
      severity,
      priority,
      severityOverrideReason: severityChanged ? severityReason.trim() : null,
      priorityOverrideReason: priorityChanged ? priorityReason.trim() : null,
      decision: decisionInput,
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      commandKeyRef,
      commandFingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    setFieldError(undefined);
    try {
      const result = await decideDispatchTriage(sandbox, detail.request.id, {
        idempotencyKey,
        ...payload,
      });
      setDetail(result);
      setSuccess(
        result.replayed
          ? "已返回原分诊结果。"
          : decision === "onsite"
            ? "现场履约已确认，并沿唯一工单继续。"
            : decision === "remote"
              ? "远程履约路径已确认。"
              : "服务请求已按合法理由拒绝并保存明确事实。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      await refreshQueueAfterCommand();
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        "dispatch_triage_failed",
        "分诊决定暂时无法提交，请安全重试",
      );
      setError(normalized);
      if (
        normalized.error === "service_request_changed" ||
        normalized.error === "triage_already_decided"
      ) {
        try {
          const latest = await readDispatchServiceRequest(detail.request.id);
          setDetail(latest);
          setSeverity(latest.systemAssessment.severity);
          setPriority(latest.systemAssessment.priority);
          setSeverityReason("");
          setPriorityReason("");
          setRejectionDetail("");
          setDecision(
            latest.systemAssessment.severity === "safety_hazard"
              ? "onsite"
              : "remote",
          );
          commandKeyRef.current = undefined;
          commandFingerprintRef.current = undefined;
        } catch (refreshCaught: unknown) {
          setError(
            normalizeApiError(
              refreshCaught,
              "dispatch_service_request_detail_failed",
              "业务事实已变化，但最新详情暂时无法读取，请重试。",
            ),
          );
          return;
        }
        await refreshQueueAfterCommand();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitOnsiteFallback = async () => {
    if (!detail) return;
    const reason = onsiteFallbackReason.trim();
    if (reason.length < 5 || reason.length > 600) {
      showFieldError(
        "onsiteFallbackReason",
        "请填写 5–600 个字的现场转派事实原因。",
      );
      return;
    }
    const payload = {
      expectedVersion: detail.request.stateVersion,
      reason,
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      commandKeyRef,
      commandFingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    setFieldError(undefined);
    try {
      const result = await moveRemoteServiceOnsite(sandbox, detail.request.id, {
        idempotencyKey,
        ...payload,
      });
      setDetail(result);
      setSuccess(
        result.replayed
          ? "已返回原现场转派结果。"
          : "已沿同一服务请求转入现场履约，权益快照与远程记录继续保留。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      await refreshQueueAfterCommand();
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        "remote_onsite_fallback_failed",
        "暂时无法转入现场服务，请安全重试",
      );
      setError(normalized);
      if (normalized.error === "service_request_changed") {
        try {
          setDetail(await readDispatchServiceRequest(detail.request.id));
          commandKeyRef.current = undefined;
          commandFingerprintRef.current = undefined;
        } catch (refreshCaught: unknown) {
          setError(
            normalizeApiError(
              refreshCaught,
              "dispatch_service_request_detail_failed",
              "业务事实已变化，但最新详情暂时无法读取，请重试。",
            ),
          );
        }
        await refreshQueueAfterCommand();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const currentQueueItems = queue?.items ?? [];
  const remoteFollowups = queue?.remoteFollowups ?? [];
  const dashboardItems =
    screenId === "WL-DSP01" ? currentQueueItems.slice(0, 5) : currentQueueItems;

  if (screenId === "WL-DSP04") {
    if (!selectedRequestId && !loading && queueError) {
      return (
        <div className="dispatch-triage-workspace dispatch-triage-empty">
          <Warning size={38} weight="duotone" aria-hidden />
          <h1>待分诊队列暂时不可用</h1>
          <p role="alert">
            <ApiErrorContent value={queueError} />
          </p>
          <div className="dispatch-empty-actions">
            <Button onClick={() => setQueueReloadKey((current) => current + 1)}>
              重试读取
            </Button>
            <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
              返回服务请求队列
            </Button>
          </div>
        </div>
      );
    }
    if (
      !selectedRequestId &&
      !loading &&
      !queueError &&
      !currentQueueItems.length &&
      !remoteFollowups.length
    ) {
      return (
        <div className="dispatch-triage-workspace dispatch-triage-empty">
          <ListChecks size={38} weight="duotone" aria-hidden />
          <h1>当前没有待分诊服务请求</h1>
          <p>
            客户或调度完成报修后，请求会按安全、SLA 风险和业务阻塞进入这里。
          </p>
          <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
            返回服务请求队列
          </Button>
        </div>
      );
    }
    if (detailLoading) {
      return (
        <div
          className="dispatch-triage-workspace dispatch-triage-loading"
          role="status"
        >
          <SpinnerGap
            size={26}
            className="service-request-spinner"
            aria-hidden
          />
          正在读取分诊事实…
        </div>
      );
    }
    if (!detail) {
      return (
        <div className="dispatch-triage-workspace dispatch-triage-empty">
          <Warning size={38} weight="duotone" aria-hidden />
          <h1>分诊详情暂时不可用</h1>
          <p role="alert">
            {detailError ? (
              <ApiErrorContent value={detailError} />
            ) : (
              "无法读取这条服务请求的最新事实。"
            )}
          </p>
          <div className="dispatch-empty-actions">
            <Button
              onClick={() => setDetailReloadKey((current) => current + 1)}
            >
              重试读取
            </Button>
            <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
              返回服务请求队列
            </Button>
          </div>
        </div>
      );
    }
    return (
      <DispatchDetail
        detail={detail}
        error={error}
        warning={warning}
        fieldError={fieldError}
        success={success}
        submitting={submitting}
        responseChannel={responseChannel}
        responseSummary={responseSummary}
        severity={severity}
        priority={priority}
        severityReason={severityReason}
        priorityReason={priorityReason}
        decision={decision}
        rejectionReason={rejectionReason}
        rejectionDetail={rejectionDetail}
        onsiteFallbackReason={onsiteFallbackReason}
        severityChanged={severityChanged}
        priorityChanged={priorityChanged}
        onBack={() => {
          setQueueReloadKey((current) => current + 1);
          setWarning(undefined);
          onNavigate("WL-DSP03");
        }}
        onResponseChannel={setResponseChannel}
        onResponseSummary={(value) => {
          setResponseSummary(value);
          if (fieldError?.field === "responseSummary") setFieldError(undefined);
        }}
        onSeverity={setSeverity}
        onPriority={setPriority}
        onSeverityReason={(value) => {
          setSeverityReason(value);
          if (fieldError?.field === "severityReason") setFieldError(undefined);
        }}
        onPriorityReason={(value) => {
          setPriorityReason(value);
          if (fieldError?.field === "priorityReason") setFieldError(undefined);
        }}
        onDecision={setDecision}
        onRejectionReason={setRejectionReason}
        onRejectionDetail={(value) => {
          setRejectionDetail(value);
          if (fieldError?.field === "rejectionDetail") setFieldError(undefined);
        }}
        onOnsiteFallbackReason={(value) => {
          setOnsiteFallbackReason(value);
          if (fieldError?.field === "onsiteFallbackReason")
            setFieldError(undefined);
        }}
        onSubmitFirstResponse={submitFirstResponse}
        onSubmitTriage={submitTriage}
        onSubmitOnsiteFallback={submitOnsiteFallback}
      />
    );
  }

  return (
    <div className="dispatch-triage-workspace">
      <header className="dispatch-triage-header">
        <div>
          <div className="dispatch-triage-meta">
            <span>{screenId}</span>
            <Badge tone="accent">罗宁 / 调度</Badge>
          </div>
          <span className="eyebrow">
            按安全、SLA 风险、处理优先级与业务阻塞排序
          </span>
          <h1>{screenId === "WL-DSP01" ? "调度工作台" : "服务请求队列"}</h1>
          <p>
            统计与列表来自同一待分诊事实集；首次响应、分诊决定和现场工单分别留痕。
            {queue
              ? ` 更新于 ${formatServiceRequestDate(queue.asOf)}，页面可见时自动刷新。`
              : ""}
          </p>
        </div>
        {currentQueueItems[0] ? (
          <Button onClick={() => openRequest(currentQueueItems[0].request.id)}>
            进入最高风险请求 <ArrowRight size={17} aria-hidden />
          </Button>
        ) : remoteFollowups[0] ? (
          <Button onClick={() => openRequest(remoteFollowups[0].request.id)}>
            跟进远程待确认 <ArrowRight size={17} aria-hidden />
          </Button>
        ) : null}
      </header>

      {(queue?.counts.safety ?? 0) > 0 ? (
        <div className="dispatch-safety-banner" role="alert">
          <Siren size={24} weight="fill" aria-hidden />
          <div>
            <strong>当前有 {queue?.counts.safety} 个安全危险请求</strong>
            <p>立即保持设备停用并推进现场处置。停用待检，不代表远程断电。</p>
          </div>
        </div>
      ) : null}

      <div className="dispatch-queue-filters" aria-label="调度队列筛选">
        {queueFilters.map((item) => (
          <button
            key={item.value}
            type="button"
            className={filter === item.value ? "is-active" : undefined}
            aria-pressed={filter === item.value}
            onClick={() => {
              setLoading(true);
              setFilter(item.value);
            }}
          >
            <span>{item.label}</span>
            <strong>{queue?.counts[item.count] ?? "—"}</strong>
          </button>
        ))}
      </div>

      {queueError ? (
        <div className="dispatch-command-message is-error" role="alert">
          <ApiErrorContent value={queueError} />
        </div>
      ) : null}
      {loading ? (
        <div className="dispatch-triage-loading" role="status">
          <SpinnerGap
            size={24}
            className="service-request-spinner"
            aria-hidden
          />
          正在核对待分诊事实…
        </div>
      ) : queueError ? (
        <div className="dispatch-triage-empty">
          <Warning size={36} weight="duotone" aria-hidden />
          <h2>待分诊队列暂时不可用</h2>
          <p>不会用旧筛选结果代替当前真实队列。</p>
          <Button onClick={() => setQueueReloadKey((current) => current + 1)}>
            重试读取
          </Button>
        </div>
      ) : dashboardItems.length ? (
        <section className="dispatch-queue-surface" aria-label="待分诊服务请求">
          <div className="dispatch-queue-head" aria-hidden>
            <span>风险 / 双 SLA</span>
            <span>客户症状与对象</span>
            <span>系统判断</span>
            <span>权益 / 阻塞</span>
            <span>唯一下一行动</span>
          </div>
          <div className="dispatch-queue-rows">
            {dashboardItems.map((item) => (
              <button
                type="button"
                key={item.request.id}
                className={
                  item.request.severity === "safety_hazard"
                    ? "is-safety"
                    : undefined
                }
                onClick={() => openRequest(item.request.id)}
              >
                <span className="dispatch-queue-risk">
                  <Badge tone={riskTone(item.sla.highestRisk)}>
                    {riskLabels[item.sla.highestRisk]}
                  </Badge>
                  <small>响应 {riskLabels[item.sla.responseRisk]}</small>
                  <small>恢复 {riskLabels[item.sla.restorationRisk]}</small>
                </span>
                <span className="dispatch-queue-object">
                  <strong>{queueRowTitle(item)}</strong>
                  <small>
                    {item.request.reference} · {item.site.name}
                  </small>
                  <span>
                    {item.request.symptoms
                      .map((symptom) => dispatchSymptomLabels[symptom])
                      .join("、")}
                  </span>
                </span>
                <span className="dispatch-queue-assessment">
                  <strong>
                    {dispatchSeverityLabels[item.systemAssessment.severity]}
                  </strong>
                  <small>
                    {dispatchPriorityLabels[item.systemAssessment.priority]}
                    优先级
                  </small>
                </span>
                <span className="dispatch-queue-entitlement">
                  <strong>
                    {item.entitlementSnapshot.serviceLevel === "priority"
                      ? "优先服务"
                      : "标准服务"}
                  </strong>
                  <small>{blockageLabels[item.businessBlockage]}</small>
                </span>
                <span className="dispatch-queue-action">
                  {item.allowedActions.recordFirstResponse
                    ? "记录首次响应"
                    : "完成分诊"}
                  <ArrowRight size={17} aria-hidden />
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="dispatch-triage-empty">
          <CheckCircle size={36} weight="duotone" aria-hidden />
          <h2>此筛选下没有待分诊请求</h2>
          <p>计数为 0，列表也保持为空；不会显示与筛选不一致的演示行。</p>
        </div>
      )}
      {!loading && !queueError && remoteFollowups.length ? (
        <section
          className="dispatch-remote-followups"
          aria-labelledby="dispatch-remote-followups-title"
        >
          <header>
            <div>
              <span className="eyebrow">远程履约后续</span>
              <h2 id="dispatch-remote-followups-title">待处理后续</h2>
            </div>
            <Badge tone="accent">{remoteFollowups.length} 项</Badge>
          </header>
          <div>
            {remoteFollowups.map((item) => (
              <button
                type="button"
                key={item.request.id}
                onClick={() => openRequest(item.request.id)}
              >
                <span>
                  <strong>
                    {item.customer.displayName} · {item.device.productModel}
                  </strong>
                  <small>
                    {item.request.reference} ·
                    {item.remoteServiceRecords.length > 0
                      ? ` 远程记录 v${item.remoteServiceRecords.at(-1)?.version}`
                      : " 现场检查必需"}
                  </small>
                </span>
                <span>
                  {remoteServiceRequiresOnsiteTest(item)
                    ? "现场检查必需 · 沿同一请求转现场"
                    : "客户未确认 · 可沿同一请求转现场"}
                  <ArrowRight size={17} aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {screenId === "WL-DSP01" && currentQueueItems.length > 5 ? (
        <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
          查看全部 {queue?.counts.all} 个待分诊请求
        </Button>
      ) : null}
    </div>
  );
}

type DispatchDetailProps = {
  detail: DispatchServiceRequestDetail;
  error?: ApiError;
  warning?: ApiError;
  fieldError?: { field: CommandField; message: string };
  success?: string;
  submitting: boolean;
  responseChannel: "simulated_phone" | "portal_follow_up" | "in_person";
  responseSummary: string;
  severity: Severity;
  priority: Priority;
  severityReason: string;
  priorityReason: string;
  decision: "remote" | "onsite" | "reject";
  rejectionReason: (typeof rejectionReasons)[number][0];
  rejectionDetail: string;
  onsiteFallbackReason: string;
  severityChanged: boolean;
  priorityChanged: boolean;
  onBack: () => void;
  onResponseChannel: (value: DispatchDetailProps["responseChannel"]) => void;
  onResponseSummary: (value: string) => void;
  onSeverity: (value: Severity) => void;
  onPriority: (value: Priority) => void;
  onSeverityReason: (value: string) => void;
  onPriorityReason: (value: string) => void;
  onDecision: (value: DispatchDetailProps["decision"]) => void;
  onRejectionReason: (value: DispatchDetailProps["rejectionReason"]) => void;
  onRejectionDetail: (value: string) => void;
  onOnsiteFallbackReason: (value: string) => void;
  onSubmitFirstResponse: () => void;
  onSubmitTriage: () => void;
  onSubmitOnsiteFallback: () => void;
};

function DispatchDetail(props: DispatchDetailProps) {
  const { detail } = props;
  const safety = detail.systemAssessment.severity === "safety_hazard";
  const stateDimensions = useMemo(
    () => [
      [
        "设备",
        detail.device.status === "inactive_pending_inspection"
          ? "停用待检"
          : "保持现状",
        detail.device.serialNumber,
      ],
      [
        "服务请求",
        detail.request.status === "rejected"
          ? "已拒绝"
          : detail.triageDecision
            ? "履约中"
            : "待分诊",
        `V${detail.request.stateVersion}`,
      ],
      [
        "现场工单",
        detail.workOrder ? "唯一工单已创建" : "尚未创建",
        detail.workOrder?.reference ?? "—",
      ],
      [
        "履约结果",
        detail.triageSupersession
          ? "安全现场路径"
          : detail.remoteOnsiteFallback
            ? "现场履约"
            : dispatchRemoteOnsiteTransitionRequired(detail)
              ? "现场检查必需"
              : detail.fulfillmentResult?.type === "provider_rejected"
                ? "服务商已拒绝"
                : detail.triageDecision?.decision === "remote"
                  ? "远程路径"
                  : detail.triageDecision?.decision === "onsite"
                    ? "现场路径"
                    : "待决定",
        "与请求状态分开",
      ],
      [
        "客户确认",
        detail.customerConfirmation?.result === "not_applicable"
          ? "不适用"
          : detail.customerConfirmation?.result === "accepted"
            ? "已确认恢复"
            : detail.remoteOnsiteFallback
              ? "远程确认已关闭"
              : dispatchRemoteOnsiteTransitionRequired(detail)
                ? "远程确认已关闭"
                : "尚未开始",
        "独立状态",
      ],
    ],
    [detail],
  );
  const responseStatus = detail.sla.responseResult
    ? detail.sla.responseResult === "met"
      ? "已达标停止"
      : "已超时停止"
    : "进行中";
  const restorationStatus = detail.sla.restorationResult
    ? detail.sla.restorationResult === "cancelled"
      ? "已取消"
      : detail.sla.restorationResult === "met"
        ? "已达标停止"
        : "已超时停止"
    : detail.sla.restorationDueAt
      ? "进行中"
      : "无目标";

  return (
    <div className="dispatch-triage-workspace dispatch-detail-workspace">
      <button
        type="button"
        className="dispatch-back-link"
        onClick={props.onBack}
      >
        <ArrowLeft size={17} aria-hidden /> 返回服务请求队列
      </button>
      <header className="dispatch-detail-header">
        <div>
          <div className="dispatch-triage-meta">
            <span>WL-DSP04</span>
            <Badge tone={safety ? "danger" : "accent"}>
              {dispatchSeverityLabels[detail.systemAssessment.severity]}
            </Badge>
          </div>
          <span className="eyebrow">
            {detail.customer.displayName} · {detail.site.name}
          </span>
          <h1>
            {detail.request.symptoms
              .map((item) => dispatchSymptomLabels[item])
              .join("并")}
          </h1>
          <p>
            {detail.request.reference} · 受理于{" "}
            {formatServiceRequestDate(detail.request.acceptedAt)} ·
            当前责任：罗宁 / 调度
          </p>
        </div>
        <Badge tone={detail.triageDecision ? "success" : "neutral"}>
          {currentStateLabel(detail)}
        </Badge>
      </header>

      {safety ? (
        <div className="dispatch-safety-banner" role="alert">
          <Warning size={25} weight="fill" aria-hidden />
          <div>
            <strong>电气火灾风险：保持设备停用，安全危险不可降级</strong>
            <p>沿既有紧急工单推进现场处置。停用待检，不代表远程断电。</p>
          </div>
        </div>
      ) : null}

      <section className="dispatch-state-dimensions" aria-label="五维状态">
        {stateDimensions.map(([label, value, hint]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{hint}</small>
          </article>
        ))}
      </section>

      <div className="dispatch-detail-layout">
        <div className="dispatch-detail-main">
          <section className="dispatch-sla-pair">
            <header>
              <div>
                <span className="eyebrow">双 SLA · 起点不可改写</span>
                <h2>响应与恢复时限</h2>
              </div>
              <Clock size={23} weight="duotone" aria-hidden />
            </header>
            <div>
              <article>
                <span>首次响应</span>
                <strong>{responseStatus}</strong>
                <dl>
                  <div>
                    <dt>目标</dt>
                    <dd>
                      {formatServiceMinutes(detail.sla.responseTargetMinutes)}
                    </dd>
                  </div>
                  <div>
                    <dt>开始</dt>
                    <dd>
                      {formatServiceRequestDate(detail.sla.responseStartedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt>截止</dt>
                    <dd>
                      {formatServiceRequestDate(detail.sla.responseDueAt)}
                    </dd>
                  </div>
                </dl>
              </article>
              <article>
                <span>服务恢复</span>
                <strong>{restorationStatus}</strong>
                <dl>
                  <div>
                    <dt>目标</dt>
                    <dd>
                      {detail.sla.restorationTargetMinutes
                        ? formatServiceMinutes(
                            detail.sla.restorationTargetMinutes,
                          )
                        : "无"}
                    </dd>
                  </div>
                  <div>
                    <dt>开始</dt>
                    <dd>
                      {detail.sla.restorationStartedAt
                        ? formatServiceRequestDate(
                            detail.sla.restorationStartedAt,
                          )
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>截止</dt>
                    <dd>
                      {detail.sla.restorationDueAt
                        ? formatServiceRequestDate(detail.sla.restorationDueAt)
                        : "—"}
                    </dd>
                  </div>
                </dl>
              </article>
            </div>
          </section>

          <section className="dispatch-fact-section">
            <header>
              <span className="eyebrow">客户原始观察 · 不与系统判断混写</span>
              <h2>客户症状与报告</h2>
            </header>
            <div className="dispatch-symptom-tags">
              {detail.request.symptoms.map((item) => (
                <span key={item}>{dispatchSymptomLabels[item]}</span>
              ))}
            </div>
            <p>{detail.request.description}</p>
            <dl>
              <div>
                <dt>报告人</dt>
                <dd>{detail.request.contactSnapshot.displayName}</dd>
              </div>
              <div>
                <dt>来源</dt>
                <dd>
                  {detail.request.origin.type === "assisted"
                    ? "调度协助报修"
                    : "客户门户"}
                </dd>
              </div>
              <div>
                <dt>附件</dt>
                <dd>{detail.request.attachments.length} 项合成资料</dd>
              </div>
            </dl>
          </section>

          <div className="dispatch-fact-grid">
            <section className="dispatch-fact-section">
              <header>
                <span className="eyebrow">系统推导 · 分诊前基线</span>
                <h2>严重度与处理优先级</h2>
              </header>
              <dl>
                <div>
                  <dt>系统严重度</dt>
                  <dd>
                    {dispatchSeverityLabels[detail.systemAssessment.severity]}
                  </dd>
                </div>
                <div>
                  <dt>处理优先级</dt>
                  <dd>
                    {dispatchPriorityLabels[detail.systemAssessment.priority]}
                  </dd>
                </div>
                <div>
                  <dt>责任边界</dt>
                  <dd>资源、人员或库存不足不改变严重度</dd>
                </div>
              </dl>
            </section>
            <section className="dispatch-fact-section">
              <header>
                <span className="eyebrow">已有安全动作</span>
                <h2>安全事实</h2>
              </header>
              <dl>
                <div>
                  <dt>危险事实</dt>
                  <dd>{detail.safetyHazard ? "已建立，保持开放" : "未触发"}</dd>
                </div>
                <div>
                  <dt>设备动作</dt>
                  <dd>
                    {detail.safetyGuidance
                      ?.deviceMarkedInactivePendingInspection
                      ? "已标记停用待检"
                      : "保持现状"}
                  </dd>
                </div>
                <div>
                  <dt>远程断电</dt>
                  <dd>未宣称</dd>
                </div>
              </dl>
            </section>
          </div>

          <section className="dispatch-timeline-section">
            <header>
              <span className="eyebrow">同一对象 · 业务时间</span>
              <h2>事实时间线</h2>
            </header>
            <ol>
              {detail.timeline
                .slice()
                .reverse()
                .map((item) => (
                  <li key={item.id}>
                    <span />
                    <div>
                      <strong>{item.summary}</strong>
                      <small>
                        {formatServiceRequestDate(item.occurredAt)} ·{" "}
                        {item.actorKey ?? "系统规则"}
                      </small>
                    </div>
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <aside className="dispatch-detail-side">
          <section className="dispatch-entitlement-section">
            <header>
              <span className="eyebrow">受理时冻结 · 不随合同变化</span>
              <h2>权益快照</h2>
            </header>
            <dl>
              <div>
                <dt>服务等级</dt>
                <dd>
                  {detail.entitlementSnapshot.serviceLevel === "priority"
                    ? "优先服务"
                    : "标准服务"}
                </dd>
              </div>
              <div>
                <dt>合同</dt>
                <dd>
                  {detail.entitlementSnapshot.contractId
                    ? `V${detail.entitlementSnapshot.contractVersionNumber}`
                    : "无合同，仍继续受理"}
                </dd>
              </div>
              <div>
                <dt>设备质保</dt>
                <dd>
                  {detail.entitlementSnapshot.deviceWarranty
                    ? "已冻结"
                    : "无有效快照"}
                </dd>
              </div>
              <div>
                <dt>费用责任</dt>
                <dd>待诊断</dd>
              </div>
            </dl>
          </section>
          <section
            className="dispatch-command-panel"
            aria-labelledby="dispatch-command-title"
          >
            <header>
              <span className="eyebrow">当前责任 · 罗宁 / 调度</span>
              <h2 id="dispatch-command-title">唯一下一行动</h2>
              <p>
                预期版本 V{detail.request.stateVersion}
                ；冲突时读取最新事实，不允许强制覆盖。
              </p>
            </header>
            {props.error ? (
              <div className="dispatch-command-message is-error" role="alert">
                <ApiErrorContent value={props.error} />
              </div>
            ) : null}
            {props.warning ? (
              <div
                className="dispatch-command-message is-warning"
                role="status"
              >
                <ApiErrorContent value={props.warning} />
              </div>
            ) : null}
            {props.success ? (
              <div
                className="dispatch-command-message is-success"
                role="status"
              >
                <CheckCircle size={18} aria-hidden />
                {props.success}
              </div>
            ) : null}
            {detail.triageSupersession ? (
              <div className="dispatch-decision-result">
                <Siren size={26} weight="duotone" aria-hidden />
                <strong>原分诊已被安全升级取代</strong>
                <p>
                  客户新增安全症状后，当前路径固定为紧急现场履约；原分诊事实仍保留在时间线与审计中。
                </p>
                <small>
                  升级于{" "}
                  {formatServiceRequestDate(
                    detail.triageSupersession.supersededAt,
                  )}
                  {detail.workOrder ? ` · ${detail.workOrder.reference}` : ""}
                </small>
              </div>
            ) : detail.remoteOnsiteFallback ? (
              <div className="dispatch-decision-result">
                <Wrench size={26} weight="duotone" aria-hidden />
                <strong>已沿同一请求转入现场履约</strong>
                <p>
                  {detail.remoteOnsiteFallback.reason ??
                    detail.remoteOnsiteFallback.customerSummary}
                </p>
                <small>
                  {formatServiceRequestDate(
                    detail.remoteOnsiteFallback.transitionedAt,
                  )}
                  {detail.workOrder ? ` · ${detail.workOrder.reference}` : ""}
                </small>
              </div>
            ) : detail.triageDecision?.decision === "remote" &&
              (detail.remoteServiceRecords.length > 0 ||
                remoteServiceRequiresOnsiteTest(detail)) &&
              detail.customerConfirmation?.result !== "accepted" ? (
              <div className="dispatch-command-form">
                <div className="dispatch-first-response-fact">
                  <Headset size={19} aria-hidden />
                  <span>
                    <strong>
                      {remoteServiceRequiresOnsiteTest(detail)
                        ? "补充症状要求现场检查或测试"
                        : `远程记录 v${detail.remoteServiceRecords.at(-1)?.version} 已提交`}
                    </strong>
                    <small>
                      {remoteServiceRequiresOnsiteTest(detail)
                        ? "远程记录与确认已关闭；必须沿原请求转入现场。"
                        : "客户尚未确认恢复；如远程路径无法闭环，可沿原请求转现场。"}
                    </small>
                  </span>
                </div>
                <label>
                  <span>转现场事实原因</span>
                  <textarea
                    id="dispatch-onsite-fallback-reason"
                    rows={4}
                    maxLength={600}
                    value={props.onsiteFallbackReason}
                    aria-invalid={
                      props.fieldError?.field === "onsiteFallbackReason"
                    }
                    aria-describedby={
                      props.fieldError?.field === "onsiteFallbackReason"
                        ? "dispatch-onsite-fallback-reason-error"
                        : "dispatch-onsite-fallback-reason-help"
                    }
                    onChange={(event) =>
                      props.onOnsiteFallbackReason(event.target.value)
                    }
                  />
                  <small id="dispatch-onsite-fallback-reason-help">
                    创建一张现场工单；保留同一服务请求、权益快照与远程记录。
                  </small>
                  {props.fieldError?.field === "onsiteFallbackReason" ? (
                    <small
                      className="dispatch-field-error"
                      id="dispatch-onsite-fallback-reason-error"
                    >
                      {props.fieldError.message}
                    </small>
                  ) : null}
                </label>
                <Button
                  disabled={props.submitting}
                  onClick={props.onSubmitOnsiteFallback}
                >
                  {props.submitting ? (
                    <SpinnerGap
                      className="service-request-spinner"
                      aria-hidden
                    />
                  ) : (
                    <Wrench aria-hidden />
                  )}
                  转入现场服务
                </Button>
              </div>
            ) : detail.triageDecision ? (
              <div className="dispatch-decision-result">
                <ShieldCheck size={26} weight="duotone" aria-hidden />
                <strong>分诊决定已冻结</strong>
                <p>
                  {detail.triageDecision.decision === "onsite"
                    ? `现场履约 · ${detail.workOrder?.reference}`
                    : detail.triageDecision.decision === "remote"
                      ? "远程履约"
                      : `合法拒绝 · ${detail.triageDecision.rejectionReasonDetail}`}
                </p>
                <small>
                  决定人 {detail.triageDecision.decidedBy.displayName} ·{" "}
                  {formatServiceRequestDate(detail.triageDecision.decidedAt)}
                </small>
              </div>
            ) : !detail.firstResponse ? (
              <div className="dispatch-command-form">
                <label>
                  <span>有效响应渠道</span>
                  <select
                    value={props.responseChannel}
                    onChange={(event) =>
                      props.onResponseChannel(
                        event.target
                          .value as DispatchDetailProps["responseChannel"],
                      )
                    }
                  >
                    <option value="simulated_phone">模拟电话</option>
                    <option value="portal_follow_up">门户回访</option>
                    <option value="in_person">现场沟通</option>
                  </select>
                </label>
                <label>
                  <span>联络事实摘要</span>
                  <textarea
                    id="dispatch-response-summary"
                    rows={4}
                    maxLength={600}
                    value={props.responseSummary}
                    aria-invalid={props.fieldError?.field === "responseSummary"}
                    aria-describedby={
                      props.fieldError?.field === "responseSummary"
                        ? "dispatch-response-summary-error"
                        : "dispatch-response-summary-help"
                    }
                    onChange={(event) =>
                      props.onResponseSummary(event.target.value)
                    }
                  />
                  <small id="dispatch-response-summary-help">
                    只记录有效联络事实；分诊或建单不会替代首次响应。
                  </small>
                  {props.fieldError?.field === "responseSummary" ? (
                    <small
                      className="dispatch-field-error"
                      id="dispatch-response-summary-error"
                    >
                      {props.fieldError.message}
                    </small>
                  ) : null}
                </label>
                <Button
                  disabled={props.submitting}
                  onClick={props.onSubmitFirstResponse}
                >
                  {props.submitting ? (
                    <SpinnerGap
                      className="service-request-spinner"
                      aria-hidden
                    />
                  ) : (
                    <Headset aria-hidden />
                  )}
                  记录首次有效响应
                </Button>
              </div>
            ) : (
              <div className="dispatch-command-form">
                <div className="dispatch-first-response-fact">
                  <CheckCircle size={19} aria-hidden />
                  <span>
                    <strong>首次响应已冻结</strong>
                    <small>
                      {formatServiceRequestDate(
                        detail.firstResponse.respondedAt,
                      )}{" "}
                      · {detail.firstResponse.summary}
                    </small>
                  </span>
                </div>
                {safety ? (
                  <div className="dispatch-locked-assessment">
                    <Siren size={20} weight="fill" aria-hidden />
                    <span>
                      <strong>安全危险 / 紧急</strong>
                      <small>
                        不显示降级选项，只能沿既有紧急工单现场履约。
                      </small>
                    </span>
                  </div>
                ) : (
                  <div className="dispatch-assessment-fields">
                    <label>
                      <span>最终严重度</span>
                      <select
                        value={props.severity}
                        onChange={(event) =>
                          props.onSeverity(event.target.value as Severity)
                        }
                      >
                        {Object.entries(dispatchSeverityLabels)
                          .filter(([value]) => value !== "safety_hazard")
                          .map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      <span>最终优先级</span>
                      <select
                        value={props.priority}
                        onChange={(event) =>
                          props.onPriority(event.target.value as Priority)
                        }
                      >
                        {Object.entries(dispatchPriorityLabels).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  </div>
                )}
                {props.severityChanged ? (
                  <label>
                    <span>严重度覆盖原因</span>
                    <textarea
                      id="dispatch-severity-reason"
                      rows={3}
                      maxLength={600}
                      value={props.severityReason}
                      aria-invalid={
                        props.fieldError?.field === "severityReason"
                      }
                      aria-describedby={
                        props.fieldError?.field === "severityReason"
                          ? "dispatch-severity-reason-error"
                          : undefined
                      }
                      onChange={(event) =>
                        props.onSeverityReason(event.target.value)
                      }
                    />
                    {props.fieldError?.field === "severityReason" ? (
                      <small
                        className="dispatch-field-error"
                        id="dispatch-severity-reason-error"
                      >
                        {props.fieldError.message}
                      </small>
                    ) : null}
                  </label>
                ) : null}
                {props.priorityChanged ? (
                  <label>
                    <span>优先级覆盖原因</span>
                    <textarea
                      id="dispatch-priority-reason"
                      rows={3}
                      maxLength={600}
                      value={props.priorityReason}
                      aria-invalid={
                        props.fieldError?.field === "priorityReason"
                      }
                      aria-describedby={
                        props.fieldError?.field === "priorityReason"
                          ? "dispatch-priority-reason-error"
                          : undefined
                      }
                      onChange={(event) =>
                        props.onPriorityReason(event.target.value)
                      }
                    />
                    {props.fieldError?.field === "priorityReason" ? (
                      <small
                        className="dispatch-field-error"
                        id="dispatch-priority-reason-error"
                      >
                        {props.fieldError.message}
                      </small>
                    ) : null}
                  </label>
                ) : null}
                <fieldset className="dispatch-path-options">
                  <legend>履约路径</legend>
                  {!safety ? (
                    <label>
                      <input
                        type="radio"
                        name="dispatch-path"
                        checked={props.decision === "remote"}
                        onChange={() => props.onDecision("remote")}
                      />
                      <span>
                        <strong>远程履约</strong>
                        <small>不创建现场工单</small>
                      </span>
                    </label>
                  ) : null}
                  <label>
                    <input
                      type="radio"
                      name="dispatch-path"
                      checked={props.decision === "onsite"}
                      onChange={() => props.onDecision("onsite")}
                    />
                    <span>
                      <strong>现场履约</strong>
                      <small>
                        {safety ? "沿既有紧急工单继续" : "原子创建最多一张工单"}
                      </small>
                    </span>
                  </label>
                  {!safety ? (
                    <label>
                      <input
                        type="radio"
                        name="dispatch-path"
                        checked={props.decision === "reject"}
                        onChange={() => props.onDecision("reject")}
                      />
                      <span>
                        <strong>按合法理由拒绝</strong>
                        <small>保存明确拒绝事实</small>
                      </span>
                    </label>
                  ) : null}
                </fieldset>
                {props.decision === "reject" ? (
                  <div className="dispatch-rejection-fields">
                    <label>
                      <span>合法拒绝理由</span>
                      <select
                        value={props.rejectionReason}
                        onChange={(event) =>
                          props.onRejectionReason(
                            event.target
                              .value as DispatchDetailProps["rejectionReason"],
                          )
                        }
                      >
                        {rejectionReasons.map(([value, label]) => (
                          <option value={value} key={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>事实说明</span>
                      <textarea
                        id="dispatch-rejection-detail"
                        rows={3}
                        maxLength={600}
                        value={props.rejectionDetail}
                        aria-invalid={
                          props.fieldError?.field === "rejectionDetail"
                        }
                        aria-describedby={
                          props.fieldError?.field === "rejectionDetail"
                            ? "dispatch-rejection-detail-error"
                            : undefined
                        }
                        onChange={(event) =>
                          props.onRejectionDetail(event.target.value)
                        }
                      />
                      {props.fieldError?.field === "rejectionDetail" ? (
                        <small
                          className="dispatch-field-error"
                          id="dispatch-rejection-detail-error"
                        >
                          {props.fieldError.message}
                        </small>
                      ) : null}
                    </label>
                    <p>
                      <Warning size={17} aria-hidden />
                      无合同、过保、缺货、人员或内部资源不足不是拒绝理由。
                    </p>
                  </div>
                ) : null}
                <Button
                  variant={props.decision === "reject" ? "danger" : "default"}
                  disabled={props.submitting}
                  onClick={props.onSubmitTriage}
                >
                  {props.submitting ? (
                    <SpinnerGap
                      className="service-request-spinner"
                      aria-hidden
                    />
                  ) : props.decision === "onsite" ? (
                    <Wrench aria-hidden />
                  ) : (
                    <ArrowRight aria-hidden />
                  )}
                  {props.decision === "onsite"
                    ? "确认现场履约"
                    : props.decision === "remote"
                      ? "确认远程履约"
                      : "按合法理由拒绝"}
                </Button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
