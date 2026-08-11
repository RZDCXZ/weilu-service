"use client";

import {
  ArrowRight,
  Check,
  CheckCircle,
  Clock,
  Headset,
  Info,
  ShieldWarning,
  SpinnerGap,
  Wrench,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { confirmCustomerRemoteResolution } from "@/lib/remote-service-api";
import {
  formatServiceRequestDate,
  readServiceRequest,
  readServiceRequestWorkspace,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import type { ServiceRequestDetail } from "@/src/server/sandbox/types";

function latestRecord(detail: ServiceRequestDetail) {
  return detail.remoteServiceRecords.at(-1);
}

function requiresOnsiteTest(detail: ServiceRequestDetail) {
  const onsiteSymptoms = new Set(["visible_damage", "connector_problem"]);
  return (
    detail.request.symptoms.some((symptom) => onsiteSymptoms.has(symptom)) ||
    detail.supplements.some((supplement) =>
      supplement.symptoms.some((symptom) => onsiteSymptoms.has(symptom)),
    )
  );
}

export function CustomerRemoteResolutionWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [detail, setDetail] = useState<ServiceRequestDetail>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    readServiceRequestWorkspace()
      .then(async (workspace) => {
        const requestIds = Array.from(
          new Set(
            workspace.devices.flatMap((device) =>
              [device.activeRequest?.id, device.latestRequest?.id].filter(
                (id): id is string => Boolean(id),
              ),
            ),
          ),
        );
        const requests = await Promise.all(
          requestIds.map((requestId) => readServiceRequest(requestId)),
        );
        return (
          requests.find(
            (request) =>
              request.remoteServiceRecords.length > 0 &&
              !request.customerConfirmation &&
              !request.remoteOnsiteFallback &&
              request.request.severity !== "safety_hazard" &&
              !request.workOrder &&
              !requiresOnsiteTest(request),
          ) ??
          requests.find(
            (request) =>
              request.remoteServiceRecords.length > 0 &&
              Boolean(request.remoteOnsiteFallback),
          ) ??
          requests.find((request) => request.remoteServiceRecords.length > 0)
        );
      })
      .then((result) => active && setDetail(result))
      .catch(
        (cause) =>
          active &&
          setError(
            normalizeApiError(
              cause,
              "customer_remote_resolution_list_failed",
              "暂时无法读取恢复确认",
            ),
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const record = detail ? latestRecord(detail) : undefined;
  const confirmed = detail?.customerConfirmation?.result === "accepted";
  const movedOnsite = Boolean(detail?.remoteOnsiteFallback);
  const safetyEscalated = Boolean(
    detail?.request.severity === "safety_hazard" ||
    detail?.workOrder?.emergency,
  );
  const onsiteTestRequired = detail ? requiresOnsiteTest(detail) : false;
  const remoteConfirmationClosed =
    movedOnsite || safetyEscalated || onsiteTestRequired;

  async function confirmRestored() {
    if (!detail || !record) return;
    if (!acknowledged) {
      setError({
        error: "confirmation_required",
        message: "请先确认设备当前功能确实已经恢复。",
      });
      return;
    }
    const payload = {
      expectedVersion: detail.request.stateVersion,
      remoteRecordId: record.id,
      expectedRecordVersion: record.version,
    };
    setSubmitting(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await confirmCustomerRemoteResolution(
        sandbox,
        detail.request.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            commandKeyRef,
            commandFingerprintRef,
            payload,
          ),
        },
      );
      setDetail(result);
      setSuccess(
        result.replayed
          ? "已返回同一次确认结果，没有重复处理。"
          : "已确认功能恢复，服务请求已按远程解决完成。",
      );
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "customer_remote_resolution_confirmation_failed",
          "恢复确认暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section
        className="remote-customer-workspace remote-loading"
        aria-live="polite"
      >
        <SpinnerGap size={24} className="animate-spin" aria-hidden="true" />
        正在读取恢复确认…
      </section>
    );
  }

  if (!detail || !record) {
    return (
      <section className="remote-customer-workspace">
        <header className="remote-page-header">
          <div>
            <span className="eyebrow">WL-CUS08 · 客户确认</span>
            <h1>远程解决确认</h1>
            <p>查看工程师对客户公开的指导，并确认设备是否恢复。</p>
          </div>
          <Badge tone="neutral">当前无待确认</Badge>
        </header>
        {error ? (
          <div className="remote-alert is-error" role="alert">
            {error.message}
          </div>
        ) : (
          <div className="remote-empty-state">
            <Headset size={32} weight="duotone" aria-hidden="true" />
            <strong>暂无需要确认的远程服务</strong>
            <p>工程师提交正式记录后，客户可见步骤会出现在这里。</p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="remote-customer-workspace">
      <header className="remote-page-header remote-customer-header">
        <div>
          <span className="eyebrow">WL-CUS08 · 客户恢复确认</span>
          <h1>
            {confirmed
              ? "功能已确认恢复"
              : safetyEscalated
                ? "安全升级，已转现场处置"
                : onsiteTestRequired
                  ? "需要现场检查，远程确认已关闭"
                  : movedOnsite
                    ? "已转入现场服务"
                    : "请确认设备是否恢复"}
          </h1>
          <p>
            {detail.request.reference} · {detail.device.productModel}
          </p>
        </div>
        <Badge
          tone={
            safetyEscalated
              ? "danger"
              : confirmed || movedOnsite || onsiteTestRequired
                ? "success"
                : "accent"
          }
        >
          {confirmed
            ? "已完成"
            : safetyEscalated
              ? "安全现场处置"
              : onsiteTestRequired
                ? "等待转现场"
                : movedOnsite
                  ? "现场履约中"
                  : "等待你的确认"}
        </Badge>
      </header>

      {success ? (
        <div className="remote-alert is-success" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          {success}
        </div>
      ) : null}
      {error ? (
        <div className="remote-alert is-error" role="alert">
          {error.message}
        </div>
      ) : null}

      {detail.remoteOnsiteFallback ? (
        <div className="remote-confirmed-banner remote-onsite-banner">
          <Wrench size={24} weight="duotone" aria-hidden="true" />
          <div>
            <strong>远程确认已关闭，沿同一请求转入现场服务</strong>
            <span>
              {detail.remoteOnsiteFallback.customerSummary} ·
              工单已创建，原远程记录继续保留。
            </span>
          </div>
        </div>
      ) : null}
      {safetyEscalated ? (
        <div className="remote-alert is-error" role="status">
          <ShieldWarning size={22} weight="duotone" aria-hidden="true" />
          已补报安全危险，远程恢复确认关闭；请保持设备停用并等待现场处置。
        </div>
      ) : null}
      {!safetyEscalated && onsiteTestRequired && !movedOnsite ? (
        <div className="remote-alert is-success" role="status">
          <Wrench size={22} weight="duotone" aria-hidden="true" />
          补充症状需要现场检查或测试，远程恢复确认已关闭；调度将沿同一请求转入现场服务。
        </div>
      ) : null}

      <div className="remote-customer-ledger">
        <div className="remote-customer-summary">
          <span>
            <Clock size={18} aria-hidden="true" />
            工程师用时 {record.durationMinutes} 分钟
          </span>
          <span>记录 v{record.version}</span>
          <span>{formatServiceRequestDate(record.submittedAt)}</span>
        </div>

        <section className="remote-customer-card">
          <span className="eyebrow">本次问题</span>
          <h2>工程师记录的客户症状</h2>
          <p>{record.customerSymptoms}</p>
        </section>

        <section className="remote-customer-card">
          <div className="remote-section-heading">
            <div>
              <span className="eyebrow">对客户公开</span>
              <h2>本次指导步骤</h2>
            </div>
            <Badge tone="neutral">{record.guidanceSteps.length} 步</Badge>
          </div>
          <ol className="remote-customer-steps">
            {record.guidanceSteps.map((step, index) => (
              <li key={index}>
                <span>{index + 1}</span>
                <p>{step.instruction}</p>
              </li>
            ))}
          </ol>
          <div className="remote-customer-feedback">
            <small>工程师记录的即时反馈</small>
            <p>{record.customerFeedback}</p>
          </div>
        </section>

        {detail.remoteServiceRecords.length > 1 ? (
          <section className="remote-customer-card">
            <div className="remote-section-heading">
              <div>
                <span className="eyebrow">公开版本台账</span>
                <h2>全部客户可见记录</h2>
              </div>
              <Badge tone="neutral">
                {detail.remoteServiceRecords.length} 版
              </Badge>
            </div>
            <ol className="remote-version-list remote-customer-version-list">
              {detail.remoteServiceRecords.map((version) => (
                <li key={version.id}>
                  <div>
                    <strong>v{version.version}</strong>
                    <Badge
                      tone={version.id === record.id ? "success" : "neutral"}
                    >
                      {version.id === record.id ? "当前版本" : "历史版本"}
                    </Badge>
                  </div>
                  <small>{formatServiceRequestDate(version.submittedAt)}</small>
                  <p>
                    <strong>症状记录：</strong>
                    {version.customerSymptoms}
                  </p>
                  <ol className="remote-customer-history-steps">
                    {version.guidanceSteps.map((step, stepIndex) => (
                      <li key={stepIndex}>
                        <span>{stepIndex + 1}</span>
                        {step.instruction}
                      </li>
                    ))}
                  </ol>
                  <p>
                    <strong>即时反馈：</strong>
                    {version.customerFeedback}
                  </p>
                  <small>本版远程服务用时 {version.durationMinutes} 分钟</small>
                  {version.correctionReason ? (
                    <p className="remote-correction-reason">
                      更正原因：{version.correctionReason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {!remoteConfirmationClosed ? (
          <section className="remote-consequence-card">
            <Info size={22} weight="duotone" aria-hidden="true" />
            <div>
              <span className="eyebrow">确认会发生什么</span>
              <h2>确认后，才完成远程解决</h2>
              <ul>
                <li>形成“远程解决”履约结果，不创建现场工单。</li>
                <li>停止恢复时限计时，并将本服务请求标记为已解决。</li>
                <li>不会删除或改写工程师已经提交的服务记录。</li>
              </ul>
            </div>
          </section>
        ) : null}

        <section
          className="remote-result-dimensions"
          aria-label="履约与客户确认状态"
        >
          <article>
            <small>服务履约结果</small>
            <strong>
              {detail.fulfillmentResult?.type === "remote_resolution"
                ? "远程解决"
                : safetyEscalated
                  ? "安全现场履约"
                  : onsiteTestRequired
                    ? "现场检查必需"
                    : movedOnsite
                      ? "现场履约中"
                      : "等待确认"}
            </strong>
          </article>
          <article>
            <small>客户恢复确认</small>
            <strong>
              {confirmed
                ? "已确认恢复"
                : remoteConfirmationClosed
                  ? "已关闭"
                  : "尚未确认"}
            </strong>
          </article>
        </section>

        {!confirmed && !remoteConfirmationClosed ? (
          <div className="remote-customer-action">
            <label className="remote-confirm-check">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              <span>
                <Check size={18} aria-hidden="true" />
                我已实际检查，设备当前功能已经恢复
              </span>
            </label>
            <Button
              size="lg"
              disabled={!acknowledged || submitting}
              onClick={() => void confirmRestored()}
            >
              {submitting ? (
                <SpinnerGap className="animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle aria-hidden="true" />
              )}
              确认功能已恢复
              <ArrowRight aria-hidden="true" />
            </Button>
            <small>
              如果功能未恢复，请不要确认；调度会在同一请求下转入现场服务。
            </small>
          </div>
        ) : confirmed ? (
          <div className="remote-confirmed-banner">
            <CheckCircle size={24} weight="fill" aria-hidden="true" />
            <div>
              <strong>确认已记录</strong>
              <span>恢复 SLA 已停止，服务请求已解决。</span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
