"use client";

import {
  ArrowRight,
  CheckCircle,
  Clock,
  MapPin,
  ShieldWarning,
  SpinnerGap,
  Warning,
  Wrench,
  XCircle,
} from "@phosphor-icons/react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { InvitationCountdown } from "@/components/dispatch/invitation-countdown";
import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  acceptDispatchInvitation,
  readEngineerDispatchInvitationWorkspace,
  rejectDispatchInvitation,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  DispatchInvitation,
  EngineerDispatchInvitationWorkspace,
} from "@/src/server/sandbox/types";

const defaultRejectionReason =
  "当前现场已有无法安全脱离的抢修任务，需要由其他合格工程师处理。";

function workOrderRisk(invitation: DispatchInvitation) {
  return invitation.workOrder.risk.safetyHazard ? "安全危险" : "现场服务";
}

function InvitationSummaryCard({
  invitation,
  asOf,
  selected,
  onOpen,
  onExpired,
}: {
  invitation: DispatchInvitation;
  asOf: string;
  selected: boolean;
  onOpen(): void;
  onExpired(): void;
}) {
  return (
    <button
      className={`engineer-invitation-summary${selected ? " is-selected" : ""}`}
      type="button"
      onClick={onOpen}
    >
      <span>
        <Badge
          tone={invitation.workOrder.risk.safetyHazard ? "danger" : "accent"}
        >
          {workOrderRisk(invitation)}
        </Badge>
        <strong>{invitation.workOrder.reference}</strong>
        <small>
          {invitation.workOrder.device.productModel} ·{" "}
          {invitation.workOrder.site.name}
        </small>
      </span>
      <span>
        <small>剩余时间</small>
        <InvitationCountdown
          expiresAt={invitation.expiresAt}
          asOf={asOf}
          onExpired={onExpired}
        />
        <ArrowRight size={18} aria-hidden="true" />
      </span>
    </button>
  );
}

export function EngineerDispatchInvitationWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: "WL-ENG01" | "WL-ENG02";
  onNavigate(screen: string): void;
}) {
  const [workspace, setWorkspace] =
    useState<EngineerDispatchInvitationWorkspace>();
  const [selectedInvitationId, setSelectedInvitationId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [submitting, setSubmitting] = useState<"accept" | "reject">();
  const [confirmation, setConfirmation] = useState<"accept" | "reject">();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState(
    defaultRejectionReason,
  );
  const [rejectionError, setRejectionError] = useState<string>();
  const rejectFieldRef = useRef<HTMLTextAreaElement>(null);
  const acceptKeyRef = useRef<string | undefined>(undefined);
  const acceptFingerprintRef = useRef<string | undefined>(undefined);
  const rejectKeyRef = useRef<string | undefined>(undefined);
  const rejectFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void readEngineerDispatchInvitationWorkspace(controller.signal)
      .then((result) => {
        if (!active) return;
        setWorkspace(result);
        setSelectedInvitationId((current) =>
          result.pending.some((invitation) => invitation.id === current)
            ? current
            : result.pending[0]?.id,
        );
        setError(undefined);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(
          normalizeApiError(
            cause,
            "engineer_dispatch_invitation_list_failed",
            "暂时无法读取待接受派工",
          ),
        );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setReloadKey((current) => current + 1),
      15_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!rejectOpen) return;
    const frame = window.requestAnimationFrame(() =>
      rejectFieldRef.current?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [rejectOpen]);

  const selectedInvitation = workspace?.pending.find(
    (invitation) => invitation.id === selectedInvitationId,
  );

  async function accept() {
    if (!workspace || !selectedInvitation) return;
    const payload = { expectedVersion: selectedInvitation.stateVersion };
    setSubmitting("accept");
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await acceptDispatchInvitation(
        sandbox,
        selectedInvitation.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            acceptKeyRef,
            acceptFingerprintRef,
            payload,
          ),
        },
      );
      setWorkspace((current) => {
        if (!current) return current;
        return {
          ...current,
          pending: current.pending.filter(
            (invitation) => invitation.id !== selectedInvitation.id,
          ),
          currentResponsibilities: result.currentResponsibility
            ? [
                {
                  ...result.currentResponsibility,
                  workOrder: result.workOrder,
                },
                ...current.currentResponsibilities.filter(
                  (responsibility) =>
                    responsibility.id !== result.currentResponsibility?.id,
                ),
              ]
            : current.currentResponsibilities,
        };
      });
      setSelectedInvitationId(undefined);
      setSuccess(
        result.replayed
          ? "已返回原接受结果；当前现场责任没有重复建立。"
          : "已明确接受派工。当前现场责任已确认，请继续安全现场流程。",
      );
      setConfirmation(undefined);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "dispatch_invitation_accept_failed",
          "派工接受暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  function requestRejectConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !selectedInvitation) return;
    const reason = rejectionReason.trim();
    if (reason.length < 5) {
      setRejectionError("请填写至少 5 个字的真实拒绝原因，调度才能继续派工。");
      rejectFieldRef.current?.focus();
      return;
    }
    setError(undefined);
    setSuccess(undefined);
    setRejectionError(undefined);
    setConfirmation("reject");
  }

  async function reject() {
    if (!workspace || !selectedInvitation) return;
    const reason = rejectionReason.trim();
    if (reason.length < 5) {
      setConfirmation(undefined);
      setRejectionError("请填写至少 5 个字的真实拒绝原因，调度才能继续派工。");
      rejectFieldRef.current?.focus();
      return;
    }
    const payload = {
      expectedVersion: selectedInvitation.stateVersion,
      reason,
    };
    setSubmitting("reject");
    setError(undefined);
    setSuccess(undefined);
    setRejectionError(undefined);
    try {
      const result = await rejectDispatchInvitation(
        sandbox,
        selectedInvitation.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            rejectKeyRef,
            rejectFingerprintRef,
            payload,
          ),
        },
      );
      setWorkspace((current) =>
        current
          ? {
              ...current,
              pending: current.pending.filter(
                (invitation) => invitation.id !== selectedInvitation.id,
              ),
            }
          : current,
      );
      setSelectedInvitationId(undefined);
      setRejectOpen(false);
      setRejectionReason(defaultRejectionReason);
      setConfirmation(undefined);
      setSuccess(
        result.replayed
          ? "已返回原拒绝结果，理由与尝试历史保持不变。"
          : "已拒绝派工并保存原因；工单将由调度重新安排。",
      );
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "dispatch_invitation_reject_failed",
          "派工拒绝暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  if (loading) {
    return (
      <section
        className="engineer-invitation-workspace engineer-invitation-loading"
        aria-live="polite"
      >
        <SpinnerGap className="animate-spin" size={25} aria-hidden="true" />
        正在读取本人待接受的派工…
      </section>
    );
  }

  const pending = workspace?.pending ?? [];
  const currentResponsibilities = workspace?.currentResponsibilities ?? [];

  return (
    <section
      className={`engineer-invitation-workspace engineer-invitation-workspace--${screenId.toLowerCase()}`}
    >
      <header className="engineer-invitation-header">
        <div>
          <div className="engineer-invitation-meta">
            <span>{screenId}</span>
            <Badge tone={pending.length > 0 ? "accent" : "neutral"}>
              {pending.length > 0
                ? `${pending.length} 项待决定`
                : "当前无待决定"}
            </Badge>
          </div>
          <span className="eyebrow">陈川 / 工程师</span>
          <h1>{screenId === "WL-ENG01" ? "今日工作台" : "派工邀请详情"}</h1>
          <p>只显示本人待接受的邀请与已确认责任。系统不会自动认领现场工作。</p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setLoading(true);
            setReloadKey((current) => current + 1);
          }}
          disabled={Boolean(submitting)}
        >
          <Clock size={18} aria-hidden="true" /> 刷新状态
        </Button>
      </header>

      {error ? (
        <div className="engineer-invitation-message is-error" role="alert">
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
        <div className="engineer-invitation-message is-success" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{success}</span>
        </div>
      ) : null}

      {screenId === "WL-ENG01" ? (
        <>
          <section
            className="engineer-invitation-overview"
            aria-label="今日待办摘要"
          >
            <article>
              <span>待明确接受</span>
              <strong>{pending.length}</strong>
              <small>必须由本人在线决定</small>
            </article>
            <article>
              <span>当前现场责任</span>
              <strong>{currentResponsibilities.length}</strong>
              <small>已接受的工单才会出现</small>
            </article>
            <article>
              <span>安全提醒</span>
              <strong>
                {pending.some((item) => item.workOrder.risk.safetyHazard)
                  ? "优先处理"
                  : "持续核对"}
              </strong>
              <small>安全邀请不代表可跳过现场隔离</small>
            </article>
          </section>
          <section
            className="engineer-invitation-list"
            aria-labelledby="engineer-pending-title"
          >
            <header>
              <span>
                <span className="eyebrow">待明确决定</span>
                <h2 id="engineer-pending-title">我的派工邀请</h2>
              </span>
              <small>剩余时间到零后将由服务器核对过期事实</small>
            </header>
            {pending.length > 0 ? (
              <div>
                {pending.map((invitation) => (
                  <InvitationSummaryCard
                    asOf={workspace?.asOf ?? new Date().toISOString()}
                    invitation={invitation}
                    key={invitation.id}
                    selected={invitation.id === selectedInvitationId}
                    onOpen={() => {
                      setSelectedInvitationId(invitation.id);
                      onNavigate("WL-ENG02");
                    }}
                    onExpired={() => setReloadKey((current) => current + 1)}
                  />
                ))}
              </div>
            ) : (
              <div className="engineer-invitation-empty">
                <CheckCircle size={25} weight="duotone" aria-hidden="true" />
                <strong>没有待接受邀请</strong>
                <span>新的合格邀请会在此显示；不会自动认领任何工单。</span>
              </div>
            )}
          </section>
        </>
      ) : null}

      {screenId === "WL-ENG02" && selectedInvitation ? (
        <section
          className="engineer-invitation-detail"
          aria-labelledby="engineer-invitation-detail-title"
        >
          <header>
            <span>
              <Badge
                tone={
                  selectedInvitation.workOrder.risk.safetyHazard
                    ? "danger"
                    : "accent"
                }
              >
                {workOrderRisk(selectedInvitation)}
              </Badge>
              <h2 id="engineer-invitation-detail-title">
                {selectedInvitation.workOrder.reference} ·{" "}
                {selectedInvitation.workOrder.device.productModel}
              </h2>
              <p>
                {selectedInvitation.workOrder.site.name} ·{" "}
                {selectedInvitation.workOrder.site.address}
              </p>
            </span>
            <span className="engineer-invitation-clock">
              <small>剩余时间</small>
              <InvitationCountdown
                asOf={workspace?.asOf ?? new Date().toISOString()}
                expiresAt={selectedInvitation.expiresAt}
                onExpired={() => setReloadKey((current) => current + 1)}
              />
            </span>
          </header>

          {selectedInvitation.workOrder.risk.safetyHazard ? (
            <aside className="engineer-invitation-safety" role="alert">
              <ShieldWarning size={24} weight="fill" aria-hidden="true" />
              <span>
                <strong>安全危险：接受后先完成物理隔离，再进行诊断</strong>
                <small>
                  设备停用待检，不代表远程断电；安全资格已由派工时重新核验。
                </small>
              </span>
            </aside>
          ) : null}

          <div className="engineer-invitation-facts">
            <article>
              <MapPin size={19} weight="duotone" aria-hidden="true" />
              <span>
                <small>站点与设备位置</small>
                <strong>{selectedInvitation.workOrder.site.name}</strong>
                <em>{selectedInvitation.workOrder.device.location}</em>
              </span>
            </article>
            <article>
              <Clock size={19} weight="duotone" aria-hidden="true" />
              <span>
                <small>计划访问</small>
                <strong>
                  {formatShanghaiDateTime(
                    selectedInvitation.workOrder.plannedVisit.startsAt,
                  )}
                </strong>
                <em>
                  至{" "}
                  {formatShanghaiDateTime(
                    selectedInvitation.workOrder.plannedVisit.endsAt,
                  )}
                </em>
              </span>
            </article>
            <article>
              <Wrench size={19} weight="duotone" aria-hidden="true" />
              <span>
                <small>访问意图</small>
                <strong>{selectedInvitation.workOrder.accessIntent}</strong>
                <em>设备 {selectedInvitation.workOrder.device.productModel}</em>
              </span>
            </article>
            <article>
              <CheckCircle size={19} weight="duotone" aria-hidden="true" />
              <span>
                <small>匹配依据</small>
                <strong>{selectedInvitation.matchingBasis.join(" · ")}</strong>
                <em>邀请时限 {selectedInvitation.timeoutMinutes} 分钟</em>
              </span>
            </article>
          </div>

          {rejectOpen ? (
            <form
              className="engineer-rejection-form"
              onSubmit={requestRejectConfirmation}
            >
              <label htmlFor="engineer-dispatch-rejection-reason">
                <span>拒绝原因</span>
                <textarea
                  aria-describedby="engineer-dispatch-rejection-help"
                  aria-invalid={Boolean(rejectionError)}
                  id="engineer-dispatch-rejection-reason"
                  maxLength={600}
                  onChange={(event) => {
                    setRejectionReason(event.target.value);
                    setRejectionError(undefined);
                  }}
                  ref={rejectFieldRef}
                  rows={4}
                  value={rejectionReason}
                />
                <small id="engineer-dispatch-rejection-help">
                  请记录真实的现场限制。拒绝会保留原因并让调度重新派工。
                </small>
                {rejectionError ? (
                  <small className="is-field-error">{rejectionError}</small>
                ) : null}
              </label>
              <div>
                <Button
                  disabled={Boolean(submitting)}
                  onClick={() => {
                    setRejectOpen(false);
                    setRejectionError(undefined);
                  }}
                  variant="secondary"
                >
                  继续查看邀请
                </Button>
                <Button
                  disabled={Boolean(submitting)}
                  type="submit"
                  variant="danger"
                  aria-haspopup="dialog"
                >
                  {submitting === "reject" ? (
                    <SpinnerGap className="animate-spin" aria-hidden="true" />
                  ) : (
                    <XCircle aria-hidden="true" />
                  )}
                  继续核对拒绝
                </Button>
              </div>
            </form>
          ) : (
            <div className="engineer-invitation-actions">
              <Button
                disabled={Boolean(submitting)}
                onClick={() => {
                  setError(undefined);
                  setSuccess(undefined);
                  setConfirmation("accept");
                }}
                size="lg"
                aria-haspopup="dialog"
              >
                {submitting === "accept" ? (
                  <SpinnerGap className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle weight="fill" aria-hidden="true" />
                )}
                明确接受派工
              </Button>
              <Button
                disabled={Boolean(submitting)}
                onClick={() => setRejectOpen(true)}
                size="lg"
                variant="secondary"
              >
                <XCircle aria-hidden="true" />
                带原因拒绝
              </Button>
              <small>接受会建立唯一当前责任；系统不会替你自动认领。</small>
            </div>
          )}
        </section>
      ) : null}

      {screenId === "WL-ENG02" && !selectedInvitation ? (
        <section className="engineer-invitation-empty">
          <CheckCircle size={28} weight="duotone" aria-hidden="true" />
          <h2>没有待接受邀请</h2>
          <p>已确认的现场责任会继续保留在今日工作台。</p>
          <Button variant="secondary" onClick={() => onNavigate("WL-ENG01")}>
            返回今日工作台
          </Button>
        </section>
      ) : null}

      {currentResponsibilities.length > 0 ? (
        <section
          className="engineer-current-responsibilities"
          aria-labelledby="engineer-current-responsibilities-title"
        >
          <header>
            <span>
              <span className="eyebrow">已确认责任</span>
              <h2 id="engineer-current-responsibilities-title">当前现场工作</h2>
            </span>
            <Badge tone="success">{currentResponsibilities.length} 项</Badge>
          </header>
          {currentResponsibilities.map((responsibility) => (
            <article key={responsibility.id}>
              <CheckCircle size={20} weight="fill" aria-hidden="true" />
              <span>
                <strong>{responsibility.workOrder.reference}</strong>
                <small>
                  {responsibility.workOrder.site.name} · 已于{" "}
                  {formatShanghaiDateTime(responsibility.acceptedAt)} 确认
                </small>
              </span>
              <Badge tone="success">当前责任</Badge>
            </article>
          ))}
        </section>
      ) : null}
      {confirmation && selectedInvitation ? (
        <SlaCommandConfirmation
          title={confirmation === "accept" ? "确认接受派工" : "确认拒绝派工"}
          eyebrow="派工命令 · 提交前再次核对"
          objectLabel={`${selectedInvitation.workOrder.reference} · ${selectedInvitation.workOrder.site.name}`}
          expectedVersion={selectedInvitation.stateVersion}
          evidence={
            confirmation === "accept"
              ? `匹配依据：${selectedInvitation.matchingBasis.join(" · ")}；访问窗口 ${formatShanghaiDateTime(selectedInvitation.workOrder.plannedVisit.startsAt)} 至 ${formatShanghaiDateTime(selectedInvitation.workOrder.plannedVisit.endsAt)}。`
              : `拒绝原因：${rejectionReason.trim()}`
          }
          consequence={
            confirmation === "accept"
              ? "确认后会结束本次待接受邀请、建立唯一当前现场责任，并将工单转为已排期；这不替代任何现场安全隔离。"
              : "确认后会保留填写的真实拒绝原因、结束本次派工尝试并让工单回到待派工；该历史不会被直接改写。"
          }
          confirmLabel={
            confirmation === "accept" ? "确认接受派工" : "确认拒绝并保存原因"
          }
          confirmVariant={confirmation === "reject" ? "danger" : "default"}
          pending={submitting === confirmation}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() =>
            void (confirmation === "accept" ? accept() : reject())
          }
        />
      ) : null}
    </section>
  );
}
