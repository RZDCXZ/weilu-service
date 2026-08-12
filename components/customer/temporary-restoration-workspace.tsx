"use client";

import {
  ArrowLeft,
  CheckCircle,
  Clock,
  Info,
  ShieldWarning,
  SpinnerGap,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { SlaClockPair } from "@/components/sla/sla-clock-pair";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  decideTemporaryRestoration,
  formatServiceRequestDate,
  readServiceRequest,
  readServiceRequestWorkspace,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import type {
  ServiceRequestDetail,
  ServiceRequestWorkspace,
  TemporaryRestorationProposal,
} from "@/src/server/sandbox/types";

function proposalStatusLabel(status: TemporaryRestorationProposal["status"]) {
  if (status === "accepted") return "已接受临时方案";
  if (status === "rejected") return "客户已拒绝";
  return "等待你的决定";
}

function proposalStatusTone(status: TemporaryRestorationProposal["status"]) {
  if (status === "accepted") return "success" as const;
  if (status === "rejected") return "danger" as const;
  return "accent" as const;
}

function findTemporaryRestorationDetail(requests: ServiceRequestDetail[]) {
  return requests.find((request) => {
    const proposal = request.temporaryRestoration?.proposal;
    return Boolean(
      proposal &&
      request.safetyHazard &&
      ["pending", "accepted", "rejected"].includes(proposal.status),
    );
  });
}

function deviceLabel(
  workspace: ServiceRequestWorkspace | undefined,
  deviceId: string,
) {
  const device = workspace?.devices.find(
    (candidate) => candidate.id === deviceId,
  );
  return device ? `第 ${device.ordinal} 台设备` : "同站点设备";
}

export function CustomerTemporaryRestorationWorkspace({
  sandbox,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  onNavigate?(screen: string): void;
}) {
  const [workspace, setWorkspace] = useState<ServiceRequestWorkspace>();
  const [detail, setDetail] = useState<ServiceRequestDetail>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState(
    "现场运营需要先确认四台设备的共同运行安排。",
  );
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);
  const decisionHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    void readServiceRequestWorkspace()
      .then(async (nextWorkspace) => {
        const requestIds = Array.from(
          new Set(
            nextWorkspace.devices.flatMap((device) =>
              [device.activeRequest?.id, device.latestRequest?.id].filter(
                (id): id is string => Boolean(id),
              ),
            ),
          ),
        );
        const requests = await Promise.all(requestIds.map(readServiceRequest));
        if (!active) return;
        setWorkspace(nextWorkspace);
        setDetail(findTemporaryRestorationDetail(requests));
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(
          normalizeApiError(
            cause,
            "temporary_restoration_read_failed",
            "暂时无法读取临时恢复方案",
          ),
        );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [sandbox.identityRevision, sandbox.sandboxId]);

  const proposal = detail?.temporaryRestoration?.proposal;
  const allowedDevices = useMemo(
    () =>
      proposal?.availableDeviceIds.map((deviceId) => ({
        id: deviceId,
        label: deviceLabel(workspace, deviceId),
      })) ?? [],
    [proposal?.availableDeviceIds, workspace],
  );
  const canDecide = proposal?.status === "pending";

  async function submitDecision(decision: "accept" | "reject") {
    if (!detail || !proposal || proposal.status !== "pending") return;
    const reason = rejectionReason.trim();
    if (decision === "reject" && reason.length < 5) {
      setError({
        error: "rejection_reason_required",
        message: "请至少说明 5 个字的拒绝原因，原因会保留在客户时间线中。",
      });
      return;
    }
    const payload = {
      requestId: detail.request.id,
      proposalId: proposal.id,
      expectedVersion: proposal.stateVersion,
      decision,
      rejectionReason: decision === "reject" ? reason : null,
    };
    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await decideTemporaryRestoration(
        sandbox,
        detail.request.id,
        {
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            commandKeyRef,
            commandFingerprintRef,
            payload,
          ),
          expectedVersion: proposal.stateVersion,
          proposalId: proposal.id,
          decision,
          rejectionReason: decision === "reject" ? reason : null,
        },
      );
      setDetail(result);
      setRejecting(false);
      setNotice(
        result.replayed
          ? "已返回原决定，没有重复写入。"
          : decision === "accept"
            ? "已接受临时方案；恢复 SLA 已停止，工单仍保持开放。"
            : "已拒绝临时方案；拒绝原因已记录，恢复 SLA 继续计时。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      window.requestAnimationFrame(() => decisionHeadingRef.current?.focus());
    } catch (cause: unknown) {
      setError(
        normalizeApiError(
          cause,
          "temporary_restoration_decision_failed",
          "临时恢复方案决定暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section className="temporary-restoration-workspace" aria-live="polite">
        <SpinnerGap size={25} className="animate-spin" aria-hidden="true" />
        正在读取临时恢复方案…
      </section>
    );
  }

  if (!detail || !proposal) {
    return (
      <section className="temporary-restoration-workspace">
        <header className="temporary-restoration-header">
          <div>
            <span className="eyebrow">WL-CUS07 · 客户确认</span>
            <h1>临时恢复方案</h1>
            <p>工程师完成物理隔离并提交方案后，客户才能在这里做决定。</p>
          </div>
          <Badge tone="neutral">暂无待确认</Badge>
        </header>
        {error ? (
          <div className="temporary-restoration-message is-error" role="alert">
            <Warning size={19} weight="fill" aria-hidden="true" />
            {error.message}
          </div>
        ) : (
          <section className="temporary-restoration-empty">
            <Clock size={32} weight="duotone" aria-hidden="true" />
            <strong>暂无可决定的临时方案</strong>
            <p>
              物理隔离完成并由当前工程师提出方案后，客户可见证据会出现在这里。
            </p>
          </section>
        )}
      </section>
    );
  }

  const accepted = proposal.status === "accepted";
  const rejected = proposal.status === "rejected";

  return (
    <section className="temporary-restoration-workspace">
      <header className="temporary-restoration-header">
        <div>
          <div className="temporary-restoration-meta">
            <span>WL-CUS07</span>
            <Badge tone="danger">安全临时方案</Badge>
          </div>
          <span className="eyebrow">
            {detail.request.reference} · 客户可见决定
          </span>
          <h1 ref={decisionHeadingRef} tabIndex={-1}>
            {accepted
              ? "临时方案已接受"
              : rejected
                ? "临时方案已拒绝"
                : "请决定其他三台设备是否继续服务"}
          </h1>
          <p>
            {detail.device.productModel} · {detail.device.serialNumber} · 第 3
            台设备
          </p>
        </div>
        <Badge tone={proposalStatusTone(proposal.status)}>
          {proposalStatusLabel(proposal.status)}
        </Badge>
      </header>

      {notice ? (
        <div className="temporary-restoration-message is-success" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="temporary-restoration-message is-error" role="alert">
          <Warning size={20} weight="fill" aria-hidden="true" />
          {error.message}
        </div>
      ) : null}

      <aside className="temporary-restoration-safety" role="alert">
        <ShieldWarning size={25} weight="duotone" aria-hidden="true" />
        <div>
          <strong>第 3 台设备仍停用待检</strong>
          <p>
            这不是远程断电，也不是永久恢复或客户最终验收。请不要使用、拆机或尝试复位。
          </p>
        </div>
      </aside>

      <div className="temporary-restoration-layout">
        <main>
          <section
            className="temporary-restoration-card"
            aria-labelledby="temporary-object-title"
          >
            <span className="eyebrow">1 · 确认对象</span>
            <h2 id="temporary-object-title">本次决定适用于哪台设备？</h2>
            <dl className="temporary-restoration-facts">
              <div>
                <dt>受影响设备</dt>
                <dd>第 3 台设备 · {detail.device.location}</dd>
              </div>
              <div>
                <dt>方案版本</dt>
                <dd>
                  V{proposal.version} · 提出于{" "}
                  {formatServiceRequestDate(proposal.proposedAt)}
                </dd>
              </div>
              <div>
                <dt>提出人</dt>
                <dd>{proposal.proposedBy.displayName} · 当前负责工程师</dd>
              </div>
            </dl>
          </section>

          <section
            className="temporary-restoration-card"
            aria-labelledby="temporary-facts-title"
          >
            <span className="eyebrow">2 · 当前事实</span>
            <h2 id="temporary-facts-title">已完成物理隔离，方案边界如下</h2>
            <div className="temporary-restoration-fact-block">
              <strong>可继续服务</strong>
              <div className="temporary-restoration-device-list">
                {allowedDevices.map((device) => (
                  <span key={device.id}>{device.label}</span>
                ))}
              </div>
            </div>
            <div className="temporary-restoration-fact-block is-danger">
              <strong>禁止使用</strong>
              <p>第 3 台设备 · {detail.device.location} · 停用待检</p>
            </div>
            <dl className="temporary-restoration-facts">
              <div>
                <dt>安全边界</dt>
                <dd>{proposal.safetyBoundary}</dd>
              </div>
              <div>
                <dt>有效范围</dt>
                <dd>{proposal.effectiveScope}</dd>
              </div>
              <div>
                <dt>客户可见证据</dt>
                <dd>{proposal.evidence}</dd>
              </div>
            </dl>
          </section>

          <section
            className="temporary-restoration-card"
            aria-labelledby="temporary-consequences-title"
          >
            <span className="eyebrow">3 · 业务后果</span>
            <h2 id="temporary-consequences-title">你的决定会改变什么？</h2>
            <ul className="temporary-restoration-consequences">
              <li>
                <strong>接受</strong>
                <span>其他三台设备可继续服务，恢复 SLA 停止。</span>
              </li>
              <li>
                <strong>拒绝</strong>
                <span>恢复 SLA 继续消耗，系统保留拒绝原因。</span>
              </li>
              <li>
                <strong>两者都不会</strong>
                <span>
                  不会解除第 3 台设备停用待检，不会关闭工单或形成永久恢复。
                </span>
              </li>
            </ul>
          </section>

          <section
            className="temporary-restoration-card"
            aria-labelledby="temporary-boundary-title"
          >
            <span className="eyebrow">4 · 不可替代事项</span>
            <h2 id="temporary-boundary-title">临时方案不是最终服务结果</h2>
            <div className="temporary-restoration-boundary">
              <Info size={20} weight="duotone" aria-hidden="true" />
              <p>
                后续仍需完成诊断、维修或永久恢复测试；客户最终验收会在独立步骤中记录。
              </p>
            </div>
          </section>

          {canDecide ? (
            <section
              className="temporary-restoration-decision"
              aria-labelledby="temporary-decision-title"
            >
              <span className="eyebrow">5 · 记录决定</span>
              <h2 id="temporary-decision-title">请明确选择</h2>
              {!rejecting ? (
                <div className="temporary-restoration-decision-actions">
                  <Button
                    size="lg"
                    disabled={submitting}
                    onClick={() => void submitDecision("accept")}
                  >
                    {submitting ? (
                      <SpinnerGap className="animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle aria-hidden="true" />
                    )}
                    接受临时方案
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    disabled={submitting}
                    onClick={() => {
                      setRejecting(true);
                      setError(undefined);
                    }}
                  >
                    拒绝并说明原因
                  </Button>
                </div>
              ) : (
                <form
                  className="temporary-restoration-reject-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitDecision("reject");
                  }}
                >
                  <label>
                    <span>拒绝原因</span>
                    <textarea
                      value={rejectionReason}
                      rows={4}
                      minLength={5}
                      maxLength={600}
                      onChange={(event) =>
                        setRejectionReason(event.target.value)
                      }
                    />
                    <small>{rejectionReason.length} / 600 字</small>
                  </label>
                  <div className="temporary-restoration-decision-actions">
                    <Button type="submit" size="lg" disabled={submitting}>
                      {submitting ? (
                        <SpinnerGap
                          className="animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Warning aria-hidden="true" />
                      )}
                      确认拒绝方案
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submitting}
                      onClick={() => setRejecting(false)}
                    >
                      返回选择
                    </Button>
                  </div>
                </form>
              )}
            </section>
          ) : (
            <section
              className="temporary-restoration-decision is-closed"
              role="status"
            >
              <span className="eyebrow">5 · 已记录决定</span>
              <h2>{accepted ? "客户已接受临时方案" : "客户已拒绝临时方案"}</h2>
              <p>
                {accepted
                  ? "恢复 SLA 已停止；工单保持开放，第 3 台设备仍停用待检。"
                  : `拒绝原因：${proposal.decision?.rejectionReason ?? "已记录，恢复 SLA 继续计时。"}`}
              </p>
            </section>
          )}
        </main>

        <aside className="temporary-restoration-side">
          <SlaClockPair
            sla={detail.sla}
            eyebrow={`双 SLA 时钟 · 第 ${detail.sla.cycleNumber} 周期`}
          />
          <section className="temporary-restoration-side-card">
            <span className="eyebrow">当前进度</span>
            <strong>
              {accepted
                ? "临时恢复已记录"
                : rejected
                  ? "等待新的方案版本"
                  : "等待客户决定"}
            </strong>
            <p>
              {accepted
                ? "这不是永久恢复；后续诊断和测试仍需沿同一工单继续。"
                : rejected
                  ? "恢复时限没有停止，后续方案必须由工程师创建新版本。"
                  : "提出方案不会停止恢复时限，只有客户接受才会停止当前恢复周期。"}
            </p>
          </section>
          {onNavigate ? (
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS05")}>
              <ArrowLeft size={17} aria-hidden="true" /> 返回服务请求
            </Button>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
