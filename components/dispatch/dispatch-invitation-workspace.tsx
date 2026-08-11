"use client";

import {
  ArrowClockwise,
  CheckCircle,
  Clock,
  MapPin,
  ShieldWarning,
  SpinnerGap,
  UserPlus,
  Warning,
  XCircle,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { InvitationCountdown } from "@/components/dispatch/invitation-countdown";
import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  createDispatchInvitation,
  readDispatchServiceRequest,
  readDispatchWorkOrderCandidates,
  withdrawDispatchInvitation,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  DispatchEngineerCandidate,
  DispatchInvitation,
  DispatchWorkOrderCandidates,
} from "@/src/server/sandbox/types";

function invitationTone(invitation: DispatchInvitation) {
  return invitation.status === "active" ? "accent" : "neutral";
}

function candidateReasons(candidate: DispatchEngineerCandidate) {
  return candidate.ineligibilityReasons.length > 0
    ? candidate.ineligibilityReasons.join("；")
    : "满足所有硬约束";
}

export function DispatchInvitationWorkspace({
  sandbox,
  requestId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  requestId?: string;
  onNavigate(screen: string): void;
}) {
  const [workspace, setWorkspace] = useState<DispatchWorkOrderCandidates>();
  const [loading, setLoading] = useState(() => Boolean(requestId));
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [submitting, setSubmitting] = useState<"invite" | "withdraw">();
  const [confirmation, setConfirmation] = useState<"invite" | "withdraw">();
  const [candidateToInvite, setCandidateToInvite] =
    useState<DispatchEngineerCandidate>();
  const inviteKeyRef = useRef<string | undefined>(undefined);
  const inviteFingerprintRef = useRef<string | undefined>(undefined);
  const withdrawKeyRef = useRef<string | undefined>(undefined);
  const withdrawFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!requestId) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void readDispatchServiceRequest(requestId, controller.signal)
      .then((detail) => {
        if (!detail.workOrder) {
          throw {
            error: "dispatch_work_order_missing",
            message: "该服务请求尚未形成现场工单，不能开始派工。",
          } satisfies ApiError;
        }
        return readDispatchWorkOrderCandidates(
          detail.workOrder.id,
          controller.signal,
        );
      })
      .then((result) => {
        if (!active) return;
        setWorkspace(result);
        setError(undefined);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(
          normalizeApiError(
            cause,
            "dispatch_invitation_candidates_failed",
            "暂时无法读取工程师候选与硬约束",
          ),
        );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey, requestId, sandbox.identityRevision, sandbox.sandboxId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setReloadKey((current) => current + 1);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  async function invite(candidate: DispatchEngineerCandidate) {
    if (!workspace || !candidate.eligible || workspace.activeInvitation) return;
    const payload = {
      expectedVersion: workspace.workOrder.stateVersion,
      candidateId: candidate.id,
    };
    setSubmitting("invite");
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await createDispatchInvitation(
        sandbox,
        workspace.workOrder.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            inviteKeyRef,
            inviteFingerprintRef,
            payload,
          ),
        },
      );
      setWorkspace((current) =>
        current
          ? {
              ...current,
              workOrder: result.workOrder,
              activeInvitation: result.invitation,
            }
          : current,
      );
      setSuccess(
        result.replayed
          ? "已返回原派工邀请，不会重复创建尝试。"
          : `已邀请${result.invitation.engineer.displayName}；等待其明确接受或带原因拒绝。`,
      );
      setCandidateToInvite(undefined);
      setConfirmation(undefined);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "dispatch_invitation_create_failed",
          "派工邀请暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  async function withdraw() {
    const invitation = workspace?.activeInvitation;
    if (!workspace || !invitation) return;
    const payload = { expectedVersion: invitation.stateVersion };
    setSubmitting("withdraw");
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await withdrawDispatchInvitation(sandbox, invitation.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          withdrawKeyRef,
          withdrawFingerprintRef,
          payload,
        ),
      });
      setWorkspace((current) =>
        current
          ? {
              ...current,
              workOrder: result.workOrder,
              activeInvitation: null,
            }
          : current,
      );
      setSuccess(
        result.replayed
          ? "已返回原撤回结果，派工尝试没有重复变更。"
          : "已撤回未接受的派工邀请；工单已回到待派工。",
      );
      setConfirmation(undefined);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "dispatch_invitation_withdraw_failed",
          "派工邀请暂时无法撤回，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  if (!requestId) {
    return (
      <section className="dispatch-invitation-workspace dispatch-invitation-empty">
        <Warning size={30} weight="duotone" aria-hidden="true" />
        <h1>暂时不能开始派工</h1>
        <p>当前没有可用于派工的现场工单；请先从服务请求完成现场分诊。</p>
        <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
          返回服务请求队列
        </Button>
      </section>
    );
  }

  if (loading) {
    return (
      <section
        className="dispatch-invitation-workspace dispatch-invitation-loading"
        aria-live="polite"
      >
        <SpinnerGap className="animate-spin" size={25} aria-hidden="true" />
        正在核对候选人的技能、资格、时段与冲突…
      </section>
    );
  }

  if (!workspace) {
    return (
      <section className="dispatch-invitation-workspace dispatch-invitation-empty">
        <Warning size={30} weight="duotone" aria-hidden="true" />
        <h1>暂时不能开始派工</h1>
        <p>{error?.message ?? "请刷新最新服务请求后继续。"}</p>
        <Button variant="secondary" onClick={() => onNavigate("WL-DSP03")}>
          返回服务请求队列
        </Button>
      </section>
    );
  }

  const activeInvitation = workspace.activeInvitation;
  const safety = workspace.workOrder.risk.safetyHazard;

  return (
    <section className="dispatch-invitation-workspace">
      <header className="dispatch-invitation-header">
        <div>
          <div className="dispatch-invitation-meta">
            <span>WL-DSP07</span>
            <Badge tone={safety ? "danger" : "accent"}>
              {safety ? "安全现场工单" : "现场工单"}
            </Badge>
          </div>
          <span className="eyebrow">
            {workspace.workOrder.reference} · {workspace.workOrder.site.name}
          </span>
          <h1>工程师候选与邀请</h1>
          <p>
            先执行硬约束，再以演示距离作确定性排序。演示距离不代表真实坐标、路线、里程或
            ETA。
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setLoading(true);
            setReloadKey((current) => current + 1);
          }}
          disabled={Boolean(submitting)}
        >
          <ArrowClockwise size={18} aria-hidden="true" />
          刷新约束
        </Button>
      </header>

      {safety ? (
        <aside className="dispatch-invitation-safety" role="alert">
          <ShieldWarning size={25} weight="fill" aria-hidden="true" />
          <span>
            <strong>安全危险必须由安全资格在访问期间有效的工程师承接</strong>
            <small>主管不能豁免安全资格；停用待检，不代表远程断电。</small>
          </span>
        </aside>
      ) : null}

      {error ? (
        <div className="dispatch-invitation-message is-error" role="alert">
          <Warning size={18} weight="duotone" aria-hidden="true" />
          <span>
            <strong>{error.message}</strong>
            {error.correlationId ? (
              <small>关联编号：{error.correlationId}</small>
            ) : null}
          </span>
        </div>
      ) : null}
      {success ? (
        <div className="dispatch-invitation-message is-success" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{success}</span>
        </div>
      ) : null}

      <section className="dispatch-work-order-facts" aria-label="派工工单事实">
        <article>
          <span>风险</span>
          <strong>
            {workspace.workOrder.risk.severity === "safety_hazard"
              ? "安全危险"
              : workspace.workOrder.risk.priority}
          </strong>
          <small>
            {workspace.workOrder.device.status === "inactive_pending_inspection"
              ? "停用待检"
              : workspace.workOrder.device.status}
          </small>
        </article>
        <article>
          <span>设备</span>
          <strong>{workspace.workOrder.device.productModel}</strong>
          <small>{workspace.workOrder.device.location}</small>
        </article>
        <article>
          <span>访问窗口</span>
          <strong>
            {formatShanghaiDateTime(workspace.workOrder.plannedVisit.startsAt)}
          </strong>
          <small>
            至 {formatShanghaiDateTime(workspace.workOrder.plannedVisit.endsAt)}{" "}
            · Asia/Shanghai
          </small>
        </article>
        <article>
          <span>访问意图</span>
          <strong>{workspace.workOrder.accessIntent}</strong>
          <small>状态 V{workspace.workOrder.stateVersion}</small>
        </article>
      </section>

      {activeInvitation ? (
        <section
          className="dispatch-active-invitation"
          aria-label="当前有效派工邀请"
        >
          <header>
            <span>
              <span className="eyebrow">当前有效邀请</span>
              <h2>{activeInvitation.engineer.displayName} 正在确认</h2>
              <p>一张工单同一时刻只有一份有效邀请；撤回会保留本次尝试历史。</p>
            </span>
            <Badge tone={invitationTone(activeInvitation)}>
              {activeInvitation.status === "active"
                ? "等待明确决定"
                : activeInvitation.status}
            </Badge>
          </header>
          <div className="dispatch-active-invitation__details">
            <span>
              <Clock size={19} weight="duotone" aria-hidden="true" />
              <small>剩余时间</small>
              <InvitationCountdown
                expiresAt={activeInvitation.expiresAt}
                asOf={workspace.asOf}
                onExpired={() => setReloadKey((current) => current + 1)}
              />
            </span>
            <span>
              <MapPin size={19} weight="duotone" aria-hidden="true" />
              <small>匹配依据</small>
              <strong>{activeInvitation.matchingBasis.join(" · ")}</strong>
            </span>
            <span>
              <Clock size={19} weight="duotone" aria-hidden="true" />
              <small>到期时刻</small>
              <strong>
                {formatShanghaiDateTime(activeInvitation.expiresAt)}
              </strong>
            </span>
            <Button
              variant="secondary"
              onClick={() => {
                setError(undefined);
                setSuccess(undefined);
                setConfirmation("withdraw");
              }}
              disabled={Boolean(submitting)}
              aria-haspopup="dialog"
            >
              {submitting === "withdraw" ? (
                <SpinnerGap className="animate-spin" aria-hidden="true" />
              ) : (
                <XCircle aria-hidden="true" />
              )}
              撤回邀请
            </Button>
          </div>
        </section>
      ) : null}

      <section
        className="dispatch-candidate-ledger"
        aria-labelledby="dispatch-candidate-title"
      >
        <header>
          <span>
            <span className="eyebrow">候选清单</span>
            <h2 id="dispatch-candidate-title">硬约束先行</h2>
          </span>
          <small>按演示距离排序 · 不使用真实地图或路线数据</small>
        </header>
        <div className="dispatch-candidate-ledger__head" aria-hidden="true">
          <span>工程师 / 演示距离</span>
          <span>资格与时段</span>
          <span>匹配依据或不可选原因</span>
          <span>派工动作</span>
        </div>
        <div className="dispatch-candidate-ledger__rows">
          {workspace.candidates.map((candidate) => {
            const disabled = !candidate.eligible || Boolean(activeInvitation);
            return (
              <article
                className={candidate.eligible ? "is-eligible" : "is-ineligible"}
                key={candidate.id}
              >
                <span className="dispatch-candidate-person">
                  <strong>{candidate.displayName}</strong>
                  <small>
                    演示距离排序 #{candidate.demoDistance.order} ·{" "}
                    {candidate.demoDistance.label}
                  </small>
                </span>
                <span className="dispatch-candidate-qualification">
                  <strong>
                    {candidate.safetyQualification.validForPlannedVisit
                      ? "安全资格覆盖访问"
                      : "安全资格不覆盖访问"}
                  </strong>
                  <small>
                    有效至{" "}
                    {formatShanghaiDateTime(
                      candidate.safetyQualification.validUntil,
                    )}{" "}
                    · {candidate.workHours.label}{" "}
                    {candidate.workHours.startsAt.slice(0, 5)}–
                    {candidate.workHours.endsAt.slice(0, 5)}
                  </small>
                </span>
                <span className="dispatch-candidate-evidence">
                  {candidate.eligible ? (
                    <>
                      <Badge tone="success">可邀请</Badge>
                      <small>{candidate.matchingBasis.join(" · ")}</small>
                    </>
                  ) : (
                    <>
                      <Badge tone="danger">不可邀请</Badge>
                      <small>{candidateReasons(candidate)}</small>
                    </>
                  )}
                </span>
                <span className="dispatch-candidate-action">
                  <Button
                    onClick={() => {
                      setError(undefined);
                      setSuccess(undefined);
                      setCandidateToInvite(candidate);
                      setConfirmation("invite");
                    }}
                    disabled={disabled || Boolean(submitting)}
                    variant={candidate.eligible ? "default" : "secondary"}
                    aria-haspopup="dialog"
                  >
                    {submitting === "invite" ? (
                      <SpinnerGap className="animate-spin" aria-hidden="true" />
                    ) : (
                      <UserPlus aria-hidden="true" />
                    )}
                    {activeInvitation
                      ? "已有有效邀请"
                      : candidate.eligible
                        ? `邀请${candidate.displayName}`
                        : "不满足硬约束"}
                  </Button>
                </span>
              </article>
            );
          })}
        </div>
      </section>
      {confirmation === "invite" && candidateToInvite ? (
        <SlaCommandConfirmation
          title={`邀请${candidateToInvite.displayName}承接现场`}
          eyebrow="派工命令 · 提交前再次核对"
          objectLabel={`${workspace.workOrder.reference} · ${candidateToInvite.displayName}`}
          expectedVersion={workspace.workOrder.stateVersion}
          evidence={`已通过：${candidateToInvite.matchingBasis.join(" · ")}；访问窗口 ${formatShanghaiDateTime(workspace.workOrder.plannedVisit.startsAt)} 至 ${formatShanghaiDateTime(workspace.workOrder.plannedVisit.endsAt)}。`}
          consequence="确认后会创建一份限时派工尝试，并将工单转为等待工程师明确决定；同一工单同一时刻不能存在第二份有效邀请。"
          confirmLabel="确认发出邀请"
          pending={submitting === "invite"}
          errorMessage={error?.message}
          onClose={() => {
            setCandidateToInvite(undefined);
            setConfirmation(undefined);
          }}
          onConfirm={() => void invite(candidateToInvite)}
        />
      ) : null}
      {confirmation === "withdraw" && activeInvitation ? (
        <SlaCommandConfirmation
          title="撤回当前派工邀请"
          eyebrow="派工命令 · 提交前再次核对"
          objectLabel={`${workspace.workOrder.reference} · ${activeInvitation.engineer.displayName}`}
          expectedVersion={activeInvitation.stateVersion}
          evidence={`有效邀请将于 ${formatShanghaiDateTime(activeInvitation.expiresAt)} 到期；匹配依据：${activeInvitation.matchingBasis.join(" · ")}。`}
          consequence="确认后会结束当前有效邀请，工单回到待派工；本次派工尝试、版本和撤回事实仍会保留。"
          confirmLabel="确认撤回邀请"
          confirmVariant="danger"
          pending={submitting === "withdraw"}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void withdraw()}
        />
      ) : null}
    </section>
  );
}
