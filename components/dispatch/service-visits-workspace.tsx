"use client";

import {
  ArrowClockwise,
  CalendarDots,
  CaretRight,
  CheckCircle,
  Clock,
  ListBullets,
  ShieldWarning,
  SpinnerGap,
  UserSwitch,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { SlaClockPair } from "@/components/sla/sla-clock-pair";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  readDispatchWorkOrderDetail,
  readDispatchWorkOrders,
  scheduleServiceVisit,
  transferWorkOrder,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { safetyTransferGuardState } from "@/lib/service-visit-safety";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  DispatchWorkOrderContext,
  DispatchWorkOrderDetail,
  DispatchWorkOrderList,
} from "@/src/server/sandbox/types";

const workOrderStatusLabel: Record<string, string> = {
  pending_dispatch: "待派工",
  pending_engineer_acceptance: "待工程师接受",
  scheduled: "已排期",
  in_service: "服务中",
  suspended: "挂起",
  waiting_acceptance: "待服务验收",
  completed: "已完成",
  cancelled: "已取消",
};

function statusTone(status: string) {
  if (["in_service", "completed"].includes(status)) return "success" as const;
  if (["cancelled"].includes(status)) return "danger" as const;
  if (["pending_dispatch", "suspended"].includes(status))
    return "accent" as const;
  return "neutral" as const;
}

function fromShanghaiInput(value: string) {
  return `${value}:00+08:00`;
}

function fulfillmentResultLabel(
  result: DispatchWorkOrderContext["fulfillment"]["result"],
) {
  if (!result) return "尚未形成";
  if (result.type === "customer_cancelled") return "客户取消";
  if (result.type === "provider_rejected") return "服务商拒绝";
  return "远程解决";
}

function fulfillmentResultMeta(
  result: DispatchWorkOrderContext["fulfillment"]["result"],
) {
  return result
    ? `记录于 ${formatShanghaiDateTime(result.recordedAt)}`
    : "不等同于工单状态";
}

function customerConfirmationLabel(
  confirmation: DispatchWorkOrderContext["fulfillment"]["customerConfirmation"],
) {
  if (!confirmation) return "尚未确认";
  return confirmation.result === "accepted" ? "已验收" : "不适用";
}

function customerConfirmationMeta(
  confirmation: DispatchWorkOrderContext["fulfillment"]["customerConfirmation"],
) {
  if (!confirmation) return "客户确认独立保留";
  return confirmation.result === "accepted"
    ? `${confirmation.confirmedBy.displayName} · ${formatShanghaiDateTime(confirmation.confirmedAt)}`
    : "当前履约结果无需客户确认";
}

function WorkOrderRow({
  workOrder,
  selected,
  onSelect,
}: {
  workOrder: DispatchWorkOrderContext;
  selected: boolean;
  onSelect(): void;
}) {
  return (
    <button
      className={`service-work-order-row${selected ? " is-selected" : ""}`}
      type="button"
      onClick={onSelect}
      aria-current={selected ? "page" : undefined}
    >
      <span className="service-work-order-row__identity">
        <Badge tone={workOrder.risk.safetyHazard ? "danger" : "accent"}>
          {workOrder.risk.safetyHazard ? "安全" : "现场"}
        </Badge>
        <strong>{workOrder.reference}</strong>
        <small>{workOrder.site.name}</small>
      </span>
      <span>
        <small>工单状态</small>
        <Badge tone={statusTone(workOrder.status)}>
          {workOrderStatusLabel[workOrder.status] ?? workOrder.status}
        </Badge>
      </span>
      <span>
        <small>当前责任</small>
        <strong>
          {workOrder.currentResponsibility?.engineer.displayName ??
            "待重新邀请"}
        </strong>
      </span>
      <span>
        <small>下次访问</small>
        <strong>
          {workOrder.nextVisit
            ? formatShanghaiDateTime(workOrder.nextVisit.startsAt)
            : "尚未排期"}
        </strong>
      </span>
      <span className="service-work-order-row__outcome">
        <small>履约结果</small>
        <strong>{fulfillmentResultLabel(workOrder.fulfillment.result)}</strong>
        <small>{fulfillmentResultMeta(workOrder.fulfillment.result)}</small>
      </span>
      <span className="service-work-order-row__outcome">
        <small>客户确认</small>
        <strong>
          {customerConfirmationLabel(
            workOrder.fulfillment.customerConfirmation,
          )}
        </strong>
        <small>
          {customerConfirmationMeta(workOrder.fulfillment.customerConfirmation)}
        </small>
      </span>
      <CaretRight size={18} aria-hidden="true" />
    </button>
  );
}

function HistoryGroup({ detail }: { detail: DispatchWorkOrderDetail }) {
  return (
    <div className="service-work-order-history">
      <section>
        <header>
          <span>访问历史</span>
          <small>{detail.visits.length} 次</small>
        </header>
        {detail.visits.length ? (
          detail.visits.map((visit) => (
            <article key={visit.id}>
              <span>
                <strong>
                  {formatShanghaiDateTime(visit.scheduledWindow.startsAt)}
                </strong>
                <small>{visit.purpose}</small>
                {visit.physicalIsolationQualificationHandoff ? (
                  <small>
                    资格到期受控交接 · 主管已于{" "}
                    {formatShanghaiDateTime(
                      visit.physicalIsolationQualificationHandoff.recordedAt,
                    )}
                    记录；继任者须在新访问完成首次隔离。
                  </small>
                ) : null}
              </span>
              <Badge tone={statusTone(visit.status)}>
                {visit.status === "reassigned"
                  ? "已转派"
                  : visit.status === "in_service"
                    ? "服务中"
                    : visit.status === "completed"
                      ? "已离场"
                      : "已排期"}
              </Badge>
            </article>
          ))
        ) : (
          <p>尚未创建服务访问。</p>
        )}
      </section>
      <section>
        <header>
          <span>派工与转派历史</span>
          <small>
            {detail.invitationHistory.length} 次派工 ·{" "}
            {detail.transferHistory.length} 次转派
          </small>
        </header>
        {[...detail.invitationHistory].reverse().map((invitation) => (
          <article key={invitation.id}>
            <span>
              <strong>{invitation.engineer.displayName}</strong>
              <small>
                {formatShanghaiDateTime(invitation.invitedAt)} · 派工邀请
              </small>
            </span>
            <Badge
              tone={invitation.status === "accepted" ? "success" : "neutral"}
            >
              {invitation.status === "accepted" ? "已接受" : invitation.status}
            </Badge>
          </article>
        ))}
        {detail.transferHistory.map((transfer) => (
          <article key={transfer.id}>
            <span>
              <strong>{transfer.previousEngineer.displayName}</strong>
              <small>
                {formatShanghaiDateTime(transfer.transferredAt)} ·{" "}
                {transfer.authority === "supervisor" ? "主管" : "调度"}
                结束旧责任
              </small>
            </span>
            <Badge tone="accent">已转派</Badge>
          </article>
        ))}
        {!detail.invitationHistory.length && !detail.transferHistory.length ? (
          <p>暂无派工历史。</p>
        ) : null}
      </section>
    </div>
  );
}

function WorkOrderTimeline({ detail }: { detail: DispatchWorkOrderDetail }) {
  return (
    <section className="dispatch-timeline-section service-work-order-timeline">
      <header>
        <div>
          <span className="eyebrow">独立业务事实</span>
          <h2>服务请求时间线</h2>
        </div>
        <small>{detail.timeline.length} 条</small>
      </header>
      {detail.timeline.length ? (
        <ol>
          {[...detail.timeline].reverse().map((event) => (
            <li key={event.id}>
              <span aria-hidden="true" />
              <div>
                <strong>{event.summary}</strong>
                <small>
                  {formatShanghaiDateTime(event.occurredAt)} ·{" "}
                  {event.actorKey ?? "系统"}
                </small>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="service-work-order-timeline__empty">暂无业务时间线。</p>
      )}
    </section>
  );
}

export function DispatchServiceVisitsWorkspace({
  sandbox,
  screenId,
  initialWorkOrderId,
  onNavigate,
  onOpenRoleSwitcher,
}: {
  sandbox: SandboxResponse;
  screenId: "WL-DSP05" | "WL-DSP06" | "WL-DSP08" | "WL-DSP09" | "WL-SUP06";
  initialWorkOrderId?: string;
  onNavigate(screen: string, routeState?: { workOrderId?: string }): void;
  onOpenRoleSwitcher(): void;
}) {
  const [list, setList] = useState<DispatchWorkOrderList>();
  const [detail, setDetail] = useState<DispatchWorkOrderDetail>();
  const [selectedId, setSelectedId] = useState<string | undefined>(
    initialWorkOrderId,
  );
  const selectedIdRef = useRef<string | undefined>(initialWorkOrderId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [scheduleOpen, setScheduleOpen] = useState(screenId === "WL-DSP08");
  const [transferOpen, setTransferOpen] = useState(screenId === "WL-DSP09");
  const [confirm, setConfirm] = useState<"schedule" | "transfer">();
  const [submitting, setSubmitting] = useState<"schedule" | "transfer">();
  const [purpose, setPurpose] = useState("现场诊断、风险复核与功能测试");
  const [startsAt, setStartsAt] = useState("2026-08-12T10:00");
  const [endsAt, setEndsAt] = useState("2026-08-12T12:00");
  const [windowStartsAt, setWindowStartsAt] = useState("2026-08-12T09:00");
  const [windowEndsAt, setWindowEndsAt] = useState("2026-08-12T13:00");
  const [transferReason, setTransferReason] = useState(
    "当前现场责任需结束并重新邀请符合全部硬约束的工程师。",
  );
  const scheduleKeyRef = useRef<string | undefined>(undefined);
  const scheduleFingerprintRef = useRef<string | undefined>(undefined);
  const transferKeyRef = useRef<string | undefined>(undefined);
  const transferFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      void readDispatchWorkOrders(controller.signal)
        .then(async (nextList) => {
          if (!active) return;
          setList(nextList);
          const nextSelected =
            nextList.workOrders.find(
              (workOrder) => workOrder.id === initialWorkOrderId,
            ) ??
            nextList.workOrders.find(
              (workOrder) => workOrder.id === selectedIdRef.current,
            ) ??
            nextList.workOrders[0];
          selectedIdRef.current = nextSelected?.id;
          setSelectedId(nextSelected?.id);
          if (nextSelected) {
            const nextDetail = await readDispatchWorkOrderDetail(
              nextSelected.id,
              controller.signal,
            );
            if (active) setDetail(nextDetail);
          } else if (active) {
            setDetail(undefined);
          }
          if (active) setError(undefined);
        })
        .catch((cause: unknown) => {
          if (!active || controller.signal.aborted) return;
          setError(
            normalizeApiError(
              cause,
              "dispatch_work_order_list_failed",
              "暂时无法读取服务工单列表",
            ),
          );
        })
        .finally(() => active && setLoading(false));
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    initialWorkOrderId,
    reloadKey,
    sandbox.identityRevision,
    sandbox.sandboxId,
  ]);

  const selectedWorkOrder = useMemo(
    () => list?.workOrders.find((workOrder) => workOrder.id === selectedId),
    [list, selectedId],
  );
  const isSupervisor = sandbox.currentIdentity.identityKey === "supervisor";
  const safetyQualificationExpiresAt =
    detail?.workOrder.currentResponsibility?.engineer
      .safetyQualificationExpiresAt ?? null;
  const safetyTransferGuard = safetyTransferGuardState({
    safetyHazard:
      selectedWorkOrder?.risk.safetyHazard === true &&
      detail?.workOrder.id === selectedWorkOrder.id,
    visits: detail?.visits ?? [],
    isSupervisor,
    safetyQualificationExpiresAt,
    asOf: detail?.asOf ?? null,
  });
  const safetyArrivalAwaitingFirstIsolation =
    safetyTransferGuard.awaitingFirstIsolation;
  const safetyQualificationHandoffAvailable =
    safetyTransferGuard.qualificationHandoffAvailable;
  const safetyQualificationHandoffAlreadyRecorded =
    safetyTransferGuard.qualificationHandoffAlreadyRecorded;
  const listOnly = screenId === "WL-DSP05";

  async function selectWorkOrder(workOrderId: string) {
    selectedIdRef.current = workOrderId;
    setSelectedId(workOrderId);
    setLoading(true);
    try {
      const nextDetail = await readDispatchWorkOrderDetail(workOrderId);
      setDetail(nextDetail);
      setError(undefined);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "dispatch_work_order_detail_failed",
          "暂时无法读取服务工单详情",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitSchedule() {
    if (!selectedWorkOrder) return;
    const payload = {
      expectedVersion: selectedWorkOrder.stateVersion,
      startsAt: fromShanghaiInput(startsAt),
      endsAt: fromShanghaiInput(endsAt),
      customerWindowStartsAt: fromShanghaiInput(windowStartsAt),
      customerWindowEndsAt: fromShanghaiInput(windowEndsAt),
      purpose: purpose.trim(),
    };
    setSubmitting("schedule");
    setError(undefined);
    try {
      const result = await scheduleServiceVisit(sandbox, selectedWorkOrder.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          scheduleKeyRef,
          scheduleFingerprintRef,
          payload,
        ),
      });
      setSuccess(
        result.replayed
          ? "已返回原服务访问排期，未重复创建访问。"
          : `已安排 ${formatShanghaiDateTime(result.visit.scheduledWindow.startsAt)} 的服务访问。`,
      );
      setConfirm(undefined);
      setScheduleOpen(false);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "service_visit_schedule_failed",
          "服务访问暂时无法安排，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  async function submitTransfer() {
    if (!selectedWorkOrder) return;
    const payload = {
      expectedVersion: selectedWorkOrder.stateVersion,
      reason: transferReason.trim(),
    };
    setSubmitting("transfer");
    setError(undefined);
    try {
      const result = await transferWorkOrder(sandbox, selectedWorkOrder.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          transferKeyRef,
          transferFingerprintRef,
          payload,
        ),
      });
      setSuccess(
        result.replayed
          ? "已返回原转派结果，旧责任未被重复结束。"
          : "已结束旧责任；工单回到待派工并保留原服务请求与履约周期。",
      );
      setConfirm(undefined);
      setTransferOpen(false);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "service_work_order_transfer_failed",
          "服务转派暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  if (loading && !list) {
    return (
      <section
        className="service-work-order-workspace service-work-order-empty"
        aria-live="polite"
      >
        <SpinnerGap className="animate-spin" size={26} aria-hidden="true" />
        正在核对工单、当前责任与访问历史…
      </section>
    );
  }

  return (
    <section className="service-work-order-workspace">
      <header className="service-work-order-header">
        <div>
          <div className="service-work-order-meta">
            <span>{screenId}</span>
            <Badge tone="accent">工单履约</Badge>
          </div>
          <span className="eyebrow">调度 · 工单、访问与当前责任分开表达</span>
          <h1>
            {screenId === "WL-DSP05"
              ? "服务工单列表"
              : screenId === "WL-DSP08"
                ? "服务访问排期"
                : screenId === "WL-DSP09"
                  ? "受控转派"
                  : screenId === "WL-SUP06"
                    ? "工单监督与例外"
                    : "服务工单事实详情"}
          </h1>
          <p>
            一次访问只关联一名当前负责工程师。转派不创建新工单、不暂停
            SLA，并回到合格工程师邀请流程。
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <ArrowClockwise size={17} aria-hidden="true" />
          刷新事实
        </Button>
      </header>

      {error ? (
        <div className="service-work-order-message is-error" role="alert">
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
        <div className="service-work-order-message is-success" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{success}</span>
        </div>
      ) : null}

      <div
        className={`service-work-order-layout${listOnly ? " is-list-only" : ""}`}
      >
        <aside className="service-work-order-list" aria-label="服务工单列表">
          <header>
            <span>工单</span>
            <small>{list?.workOrders.length ?? 0} 条当前范围记录</small>
          </header>
          <div>
            {list?.workOrders.length ? (
              list.workOrders.map((workOrder) => (
                <WorkOrderRow
                  key={workOrder.id}
                  workOrder={workOrder}
                  selected={workOrder.id === selectedId}
                  onSelect={() =>
                    listOnly
                      ? onNavigate("WL-DSP06", { workOrderId: workOrder.id })
                      : void selectWorkOrder(workOrder.id)
                  }
                />
              ))
            ) : (
              <p className="service-work-order-list__empty">
                当前范围内没有服务工单。
              </p>
            )}
          </div>
        </aside>

        {!listOnly ? (
          <main className="service-work-order-detail" aria-live="polite">
            {selectedWorkOrder && detail ? (
              <>
                <header>
                  <div>
                    <div className="service-work-order-detail__meta">
                      <Badge
                        tone={
                          selectedWorkOrder.risk.safetyHazard
                            ? "danger"
                            : "accent"
                        }
                      >
                        {selectedWorkOrder.risk.safetyHazard
                          ? "安全危险"
                          : "现场服务"}
                      </Badge>
                      <Badge tone={statusTone(selectedWorkOrder.status)}>
                        {workOrderStatusLabel[selectedWorkOrder.status] ??
                          selectedWorkOrder.status}
                      </Badge>
                    </div>
                    <span className="eyebrow">
                      {selectedWorkOrder.reference}
                    </span>
                    <h2>
                      {selectedWorkOrder.device.productModel} ·{" "}
                      {selectedWorkOrder.site.name}
                    </h2>
                    <p>{selectedWorkOrder.site.address}</p>
                  </div>
                  <div className="service-work-order-detail__actions">
                    {screenId === "WL-DSP06" ? (
                      <Button
                        variant="ghost"
                        onClick={() => onNavigate("WL-DSP05")}
                      >
                        返回工单列表
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      disabled={
                        !selectedWorkOrder.currentResponsibility || isSupervisor
                      }
                      onClick={() =>
                        onNavigate("WL-DSP08", {
                          workOrderId: selectedWorkOrder.id,
                        })
                      }
                    >
                      <CalendarDots size={17} aria-hidden="true" />
                      安排访问
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={
                        !selectedWorkOrder.currentResponsibility ||
                        (safetyArrivalAwaitingFirstIsolation &&
                          !safetyQualificationHandoffAvailable)
                      }
                      onClick={() =>
                        isSupervisor
                          ? setTransferOpen(true)
                          : onNavigate("WL-DSP09", {
                              workOrderId: selectedWorkOrder.id,
                            })
                      }
                    >
                      <UserSwitch size={17} aria-hidden="true" />
                      转派
                    </Button>
                  </div>
                </header>

                {selectedWorkOrder.risk.safetyHazard ? (
                  <aside className="service-work-order-safety" role="alert">
                    <ShieldWarning
                      size={22}
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>安全边界优先于效率</strong>
                      <small>
                        {safetyQualificationHandoffAvailable
                          ? `当前工程师的安全资格已于 ${formatShanghaiDateTime(
                              safetyQualificationExpiresAt ?? detail.asOf,
                            )} 到期。主管可保留未完成访问与到期事实，受控转派给合格工程师；继任者仍须在新的现场访问完成首次隔离。`
                          : "停用待检，不代表远程断电。安全或现场开始后的常规转派仅主管可做；若已到场但首次物理隔离尚未提交，任何角色都必须先完成隔离，不能结束当前责任。"}
                      </small>
                    </span>
                  </aside>
                ) : null}

                <div className="service-work-order-facts">
                  <article>
                    <span>当前负责工程师</span>
                    <strong>
                      {selectedWorkOrder.currentResponsibility?.engineer
                        .displayName ?? "待重新邀请"}
                    </strong>
                    <small>唯一当前责任</small>
                  </article>
                  <article>
                    <span>下次访问</span>
                    <strong>
                      {selectedWorkOrder.nextVisit
                        ? formatShanghaiDateTime(
                            selectedWorkOrder.nextVisit.startsAt,
                          )
                        : "尚未排期"}
                    </strong>
                    <small>{selectedWorkOrder.visitCount} 次服务访问</small>
                  </article>
                  <article>
                    <span>履约结果</span>
                    <strong>
                      {fulfillmentResultLabel(detail.fulfillment.result)}
                    </strong>
                    <small>
                      {fulfillmentResultMeta(detail.fulfillment.result)}
                    </small>
                  </article>
                  <article>
                    <span>客户确认</span>
                    <strong>
                      {customerConfirmationLabel(
                        detail.fulfillment.customerConfirmation,
                      )}
                    </strong>
                    <small>
                      {customerConfirmationMeta(
                        detail.fulfillment.customerConfirmation,
                      )}
                    </small>
                  </article>
                </div>

                <SlaClockPair
                  sla={detail.sla}
                  title="响应与恢复 SLA"
                  eyebrow="独立时钟 · 转派不会暂停或重置"
                />

                {scheduleOpen ? (
                  <section className="service-visit-schedule-form">
                    <header>
                      <div>
                        <span className="eyebrow">
                          WL-DSP08 · 仅当前负责工程师
                        </span>
                        <h3>安排下一次服务访问</h3>
                      </div>
                      <Button
                        variant="ghost"
                        onClick={() => setScheduleOpen(false)}
                      >
                        收起
                      </Button>
                    </header>
                    <div className="service-visit-schedule-form__grid">
                      <label>
                        客户时间窗口开始
                        <input
                          type="datetime-local"
                          value={windowStartsAt}
                          onChange={(event) =>
                            setWindowStartsAt(event.target.value)
                          }
                        />
                      </label>
                      <label>
                        客户时间窗口结束
                        <input
                          type="datetime-local"
                          value={windowEndsAt}
                          onChange={(event) =>
                            setWindowEndsAt(event.target.value)
                          }
                        />
                      </label>
                      <label>
                        预约到场
                        <input
                          type="datetime-local"
                          value={startsAt}
                          onChange={(event) => setStartsAt(event.target.value)}
                        />
                      </label>
                      <label>
                        预约离场
                        <input
                          type="datetime-local"
                          value={endsAt}
                          onChange={(event) => setEndsAt(event.target.value)}
                        />
                      </label>
                    </div>
                    <label>
                      访问目的
                      <textarea
                        value={purpose}
                        onChange={(event) => setPurpose(event.target.value)}
                      />
                    </label>
                    <div className="service-visit-schedule-form__notice">
                      <Clock size={18} aria-hidden="true" />
                      将在提交时重新检查工作时段、不可用例外、既有访问冲突及客户时间窗口。
                    </div>
                    <Button
                      disabled={
                        purpose.trim().length < 5 ||
                        !selectedWorkOrder.currentResponsibility
                      }
                      onClick={() => setConfirm("schedule")}
                    >
                      <CalendarDots size={17} aria-hidden="true" />
                      提交服务访问排期
                    </Button>
                  </section>
                ) : null}

                {transferOpen ? (
                  <section className="service-work-order-transfer-form">
                    <header>
                      <div>
                        <span className="eyebrow">WL-DSP09 · 结束旧责任</span>
                        <h3>提交转派</h3>
                      </div>
                      <Button
                        variant="ghost"
                        onClick={() => setTransferOpen(false)}
                      >
                        收起
                      </Button>
                    </header>
                    <p>
                      {safetyQualificationHandoffAvailable
                        ? "当前工程师在本次安全现场的资格已失效。主管可保留到场、资格截止时间和交接原因后受控转派；继任合格工程师必须在新的现场访问完成首次物理隔离。"
                        : safetyQualificationHandoffAlreadyRecorded &&
                            safetyArrivalAwaitingFirstIsolation
                          ? "本工单已经保留过一次不可变的资格到期交接事实。为防止链式转派推迟首次物理隔离，继任工程师必须先在当前现场完成隔离。"
                          : safetyArrivalAwaitingFirstIsolation
                            ? "本次安全工单已有到场事实但首次物理隔离尚未提交。为保持首次访问的当前责任、确认人和证据一致，任何角色均不能转派；请先由当前工程师记录物理隔离。"
                            : isSupervisor
                              ? "主管可在安全场景或现场开始后受控转派；系统会结束旧责任并回到邀请流程。"
                              : selectedWorkOrder.risk.safetyHazard ||
                                  selectedWorkOrder.status === "in_service"
                                ? "当前边界需要主管身份。调度不能在此场景提交转派。"
                                : "调度仅能在现场开始前转派；系统会结束旧责任并回到邀请流程。"}
                    </p>
                    <label>
                      转派原因
                      <textarea
                        value={transferReason}
                        onChange={(event) =>
                          setTransferReason(event.target.value)
                        }
                      />
                    </label>
                    <Button
                      variant="danger"
                      disabled={
                        transferReason.trim().length < 5 ||
                        (safetyArrivalAwaitingFirstIsolation &&
                          !safetyQualificationHandoffAvailable) ||
                        (!isSupervisor &&
                          (selectedWorkOrder.risk.safetyHazard ||
                            selectedWorkOrder.status === "in_service"))
                      }
                      onClick={() => setConfirm("transfer")}
                    >
                      <UserSwitch size={17} aria-hidden="true" />
                      结束旧责任并重新派工
                    </Button>
                    {!isSupervisor &&
                    (selectedWorkOrder.risk.safetyHazard ||
                      selectedWorkOrder.status === "in_service") &&
                    !safetyArrivalAwaitingFirstIsolation ? (
                      <Button variant="secondary" onClick={onOpenRoleSwitcher}>
                        切换主管身份处理
                      </Button>
                    ) : null}
                  </section>
                ) : null}

                <HistoryGroup detail={detail} />
                <WorkOrderTimeline detail={detail} />
              </>
            ) : (
              <div className="service-work-order-empty">
                <ListBullets size={26} weight="duotone" aria-hidden="true" />
                <strong>选择一张工单查看事实详情</strong>
                <span>列表、派工、访问和履约结果会以独立维度保留。</span>
              </div>
            )}
          </main>
        ) : null}
      </div>

      {confirm === "schedule" && selectedWorkOrder ? (
        <SlaCommandConfirmation
          title="确认服务访问排期"
          objectLabel={`${selectedWorkOrder.reference} · ${selectedWorkOrder.currentResponsibility?.engineer.displayName ?? "无当前工程师"}`}
          expectedVersion={selectedWorkOrder.stateVersion}
          evidence={`${purpose.trim()}；${startsAt.replace("T", " ")} 至 ${endsAt.replace("T", " ")}`}
          consequence="将为唯一当前负责工程师创建一次服务访问，并重新核验客户窗口与所有冲突。"
          confirmLabel="确认安排服务访问"
          pending={submitting === "schedule"}
          errorMessage={error?.message}
          onClose={() => setConfirm(undefined)}
          onConfirm={() => void submitSchedule()}
        />
      ) : null}
      {confirm === "transfer" && selectedWorkOrder ? (
        <SlaCommandConfirmation
          title="确认结束旧责任并转派"
          objectLabel={`${selectedWorkOrder.reference} · ${selectedWorkOrder.currentResponsibility?.engineer.displayName ?? "无当前工程师"}`}
          expectedVersion={selectedWorkOrder.stateVersion}
          evidence={transferReason.trim()}
          consequence="旧责任和未完成访问将保留为历史；工单回到待派工，不创建新工单或 SLA 周期。"
          confirmLabel="确认转派并回到邀请流程"
          confirmVariant="danger"
          pending={submitting === "transfer"}
          errorMessage={error?.message}
          onClose={() => setConfirm(undefined)}
          onConfirm={() => void submitTransfer()}
        />
      ) : null}
    </section>
  );
}
