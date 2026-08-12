"use client";

import {
  ArrowClockwise,
  CalendarDots,
  CheckCircle,
  Clock,
  MapPin,
  ShieldWarning,
  SpinnerGap,
  Timer,
  UserSwitch,
  Warning,
  WifiSlash,
  Wrench,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  readEngineerCurrentServiceVisitWorkspace,
  recordServiceVisitArrival,
  recordServiceVisitDeparture,
  requestWorkOrderTransfer,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { onlineOnlyFormalActionState } from "@/lib/formal-action-connectivity";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  EngineerCurrentServiceVisitWorkspace,
  ServiceVisit,
} from "@/src/server/sandbox/types";

function visitStateLabel(visit: ServiceVisit) {
  if (visit.status === "in_service") return "服务中";
  if (visit.status === "completed") return "已离场";
  if (visit.status === "reassigned") return "已转派";
  return "待到场";
}

function visitTone(visit: ServiceVisit) {
  if (visit.status === "in_service" || visit.status === "completed") {
    return "success" as const;
  }
  if (visit.status === "reassigned") return "danger" as const;
  return "accent" as const;
}

export function EngineerServiceVisitWorkspace({
  sandbox,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  onNavigate?(screen: string): void;
}) {
  const [workspace, setWorkspace] =
    useState<EngineerCurrentServiceVisitWorkspace>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmation, setConfirmation] = useState<
    "arrive" | "depart" | "transfer"
  >();
  const [submitting, setSubmitting] = useState<
    "arrive" | "depart" | "transfer"
  >();
  const [transferReason, setTransferReason] = useState(
    "当前现场条件需要调度协调，由其他合格工程师继续后续访问。",
  );
  const [online, setOnline] = useState(true);
  const arrivalKeyRef = useRef<string | undefined>(undefined);
  const arrivalFingerprintRef = useRef<string | undefined>(undefined);
  const departureKeyRef = useRef<string | undefined>(undefined);
  const departureFingerprintRef = useRef<string | undefined>(undefined);
  const transferKeyRef = useRef<string | undefined>(undefined);
  const transferFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      void readEngineerCurrentServiceVisitWorkspace(controller.signal)
        .then((nextWorkspace) => {
          if (!active) return;
          setWorkspace(nextWorkspace);
          setError(undefined);
        })
        .catch((cause: unknown) => {
          if (!active || controller.signal.aborted) return;
          setError(
            normalizeApiError(
              cause,
              "engineer_current_service_visit_failed",
              "暂时无法读取当前服务访问",
            ),
          );
        })
        .finally(() => active && setLoading(false));
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  useEffect(() => {
    const syncOnlineStatus = () => setOnline(window.navigator.onLine);
    syncOnlineStatus();
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);
    return () => {
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  const visit = workspace?.currentVisit;
  const previousVisitIsolation = visit
    ? workspace?.existingVisits.find(
        (existingVisit) =>
          existingVisit.workOrder.id === visit.workOrder.id &&
          existingVisit.physicalIsolation,
      )?.physicalIsolation
    : null;
  const physicalIsolationCompleted = Boolean(
    visit?.physicalIsolation ?? previousVisitIsolation,
  );
  const arrivalAction = onlineOnlyFormalActionState("arrival", online);

  async function submitArrival() {
    if (!visit) return;
    if (!arrivalAction.canSubmit) {
      setConfirmation(undefined);
      setError({
        error: "service_visit_offline",
        message: arrivalAction.incompleteMessage,
      });
      return;
    }
    const payload = { expectedVersion: visit.stateVersion };
    setSubmitting("arrive");
    setError(undefined);
    try {
      const result = await recordServiceVisitArrival(sandbox, visit.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          arrivalKeyRef,
          arrivalFingerprintRef,
          payload,
        ),
      });
      setSuccess(
        result.replayed
          ? "已返回原到场事实，不会重复记录。"
          : "已记录到场，工单已进入服务中。",
      );
      setConfirmation(undefined);
      setReloadKey((key) => key + 1);
      if (result.visit.workOrder.risk.safetyHazard) {
        onNavigate?.("WL-ENG08");
      }
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "service_visit_arrive_failed",
          "到场记录暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  async function submitDeparture() {
    if (!visit) return;
    const payload = { expectedVersion: visit.stateVersion };
    setSubmitting("depart");
    setError(undefined);
    try {
      const result = await recordServiceVisitDeparture(sandbox, visit.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          departureKeyRef,
          departureFingerprintRef,
          payload,
        ),
      });
      setSuccess(
        result.replayed
          ? "已返回原离场事实，不会重复记录。"
          : "已记录离场；实际服务分钟已作为履约事实保留。",
      );
      setConfirmation(undefined);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "service_visit_depart_failed",
          "离场记录暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  async function submitTransferRequest() {
    if (!visit) return;
    const payload = {
      expectedVersion: visit.workOrder.stateVersion,
      reason: transferReason.trim(),
    };
    setSubmitting("transfer");
    setError(undefined);
    try {
      const result = await requestWorkOrderTransfer(
        sandbox,
        visit.workOrder.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            transferKeyRef,
            transferFingerprintRef,
            payload,
          ),
        },
      );
      setSuccess(
        result.replayed
          ? "已返回原转派申请，不会重复创建。"
          : "已提交转派申请；你没有指定继任者，SLA 将继续按原履约周期计算。",
      );
      setConfirmation(undefined);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "service_transfer_request_failed",
          "转派申请暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(undefined);
    }
  }

  if (loading && !workspace) {
    return (
      <section
        className="engineer-service-visit-workspace engineer-service-visit-empty"
        aria-live="polite"
      >
        <SpinnerGap className="animate-spin" size={26} aria-hidden="true" />
        正在读取当前服务访问…
      </section>
    );
  }

  return (
    <section className="engineer-service-visit-workspace">
      <header className="engineer-service-visit-header">
        <div>
          <div className="engineer-service-visit-meta">
            <span>WL-ENG07</span>
            <Badge tone="accent">当前服务访问</Badge>
          </div>
          <span className="eyebrow">工程师 · 仅自己的当前访问可操作</span>
          <h1>现场访问工作台</h1>
          <p>到场、离场和实际服务分钟都是履约事实；正式动作必须在线提交。</p>
        </div>
        <Button
          variant="secondary"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <ArrowClockwise size={17} aria-hidden="true" />
          刷新
        </Button>
      </header>

      {error ? (
        <div className="engineer-service-visit-message is-error" role="alert">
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
        <div
          className="engineer-service-visit-message is-success"
          role="status"
        >
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{success}</span>
        </div>
      ) : null}

      {visit ? (
        <>
          <article className="engineer-service-visit-current">
            <header>
              <div>
                <Badge
                  tone={visit.workOrder.risk.safetyHazard ? "danger" : "accent"}
                >
                  {visit.workOrder.risk.safetyHazard ? "安全访问" : "现场服务"}
                </Badge>
                <span className="eyebrow">{visit.workOrder.reference}</span>
                <h2>{visit.purpose}</h2>
                <p>
                  {visit.workOrder.device.productModel} ·{" "}
                  {visit.workOrder.site.name}
                </p>
              </div>
              <Badge tone={visitTone(visit)}>{visitStateLabel(visit)}</Badge>
            </header>

            {visit.safetyBoundary ? (
              <aside className="engineer-service-visit-safety" role="alert">
                <ShieldWarning size={22} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>进入现场前先完成物理隔离</strong>
                  <small>{visit.safetyBoundary}</small>
                </span>
              </aside>
            ) : null}

            <div className="engineer-service-visit-facts">
              <article>
                <CalendarDots size={20} aria-hidden="true" />
                <span>
                  <small>预约窗口</small>
                  <strong>
                    {formatShanghaiDateTime(visit.scheduledWindow.startsAt)} –{" "}
                    {formatShanghaiDateTime(visit.scheduledWindow.endsAt)
                      .split(" ")
                      .at(-1)}
                  </strong>
                </span>
              </article>
              <article>
                <MapPin size={20} aria-hidden="true" />
                <span>
                  <small>客户时间窗口</small>
                  <strong>
                    {formatShanghaiDateTime(visit.customerWindow.startsAt)} –{" "}
                    {formatShanghaiDateTime(visit.customerWindow.endsAt)
                      .split(" ")
                      .at(-1)}
                  </strong>
                </span>
              </article>
              <article>
                <Wrench size={20} aria-hidden="true" />
                <span>
                  <small>客户症状</small>
                  <strong>{visit.customerSymptoms.join("、")}</strong>
                </span>
              </article>
              <article>
                <Timer size={20} aria-hidden="true" />
                <span>
                  <small>履约事实</small>
                  <strong>
                    {visit.arrivedAt
                      ? `已到场 ${formatShanghaiDateTime(visit.arrivedAt)}`
                      : "尚未到场"}
                  </strong>
                </span>
              </article>
            </div>
          </article>

          <section
            className="engineer-service-visit-actions"
            aria-label="当前服务访问操作"
          >
            {visit.status === "scheduled" ? (
              <Button
                disabled={!arrivalAction.canSubmit}
                onClick={() => setConfirmation("arrive")}
              >
                <Clock size={18} aria-hidden="true" />
                {arrivalAction.buttonLabel}
              </Button>
            ) : null}
            {visit.status === "in_service" &&
            visit.workOrder.risk.safetyHazard &&
            !physicalIsolationCompleted ? (
              <Button onClick={() => onNavigate?.("WL-ENG08")}>
                <ShieldWarning size={18} aria-hidden="true" />
                完成物理隔离
              </Button>
            ) : visit.status === "in_service" ? (
              <Button onClick={() => setConfirmation("depart")}>
                <CheckCircle size={18} aria-hidden="true" />
                记录离场
              </Button>
            ) : null}
            {visit.status === "in_service" &&
            visit.workOrder.risk.safetyHazard &&
            physicalIsolationCompleted ? (
              <Button
                variant="secondary"
                onClick={() => onNavigate?.("WL-ENG08")}
              >
                <ShieldWarning size={18} aria-hidden="true" />
                查看或更正首次隔离
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onClick={() => setConfirmation("transfer")}
            >
              <UserSwitch size={18} aria-hidden="true" />
              申请转派
            </Button>
          </section>
          {visit.status === "scheduled" && !online ? (
            <aside
              className="engineer-service-visit-message is-error"
              role="alert"
            >
              <WifiSlash size={18} weight="duotone" aria-hidden="true" />
              <span>
                <strong>离线：仅能查看当前访问</strong>
                <small>
                  恢复联网后再记录到场；当前不会生成或补填到场时间。
                </small>
              </span>
            </aside>
          ) : null}

          <section className="engineer-service-visit-transfer">
            <header>
              <div>
                <span className="eyebrow">工程师申请，不指定继任者</span>
                <h3>需要转派？</h3>
              </div>
            </header>
            <p>
              只能提交原因。调度或主管会根据现场是否开始和安全边界决定后续处理。
            </p>
            <label>
              转派原因
              <textarea
                value={transferReason}
                onChange={(event) => setTransferReason(event.target.value)}
              />
            </label>
          </section>
        </>
      ) : (
        <section className="engineer-service-visit-empty">
          <CalendarDots size={30} weight="duotone" aria-hidden="true" />
          <h2>当前没有可操作的服务访问</h2>
          <p>已完成、已转派和未开始的后续访问都会保留在服务访问历史中。</p>
        </section>
      )}

      <section className="engineer-service-visit-history">
        <header>
          <div>
            <span className="eyebrow">既有访问</span>
            <h2>同一工单的访问历史</h2>
          </div>
          <small>{workspace?.existingVisits.length ?? 0} 次</small>
        </header>
        {workspace?.existingVisits.length ? (
          workspace.existingVisits.map((existingVisit) => (
            <article key={existingVisit.id}>
              <span>
                <strong>
                  {formatShanghaiDateTime(
                    existingVisit.scheduledWindow.startsAt,
                  )}
                </strong>
                <small>{existingVisit.purpose}</small>
              </span>
              <Badge tone={visitTone(existingVisit)}>
                {visitStateLabel(existingVisit)}
              </Badge>
            </article>
          ))
        ) : (
          <p>当前工单尚无既有访问。</p>
        )}
      </section>

      {confirmation === "arrive" && visit ? (
        <SlaCommandConfirmation
          title="确认记录到场"
          objectLabel={`${visit.workOrder.reference} · ${visit.workOrder.site.name}`}
          expectedVersion={visit.stateVersion}
          evidence={`本次访问目的：${visit.purpose}`}
          consequence="将写入到场履约事实，工单进入服务中；重复提交只返回同一结果。"
          confirmLabel="确认记录到场"
          pending={submitting === "arrive"}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void submitArrival()}
        />
      ) : null}
      {confirmation === "depart" && visit ? (
        <SlaCommandConfirmation
          title="确认记录离场"
          objectLabel={`${visit.workOrder.reference} · ${visit.workOrder.site.name}`}
          expectedVersion={visit.stateVersion}
          evidence="当前服务访问已完成本阶段现场工作。"
          consequence="将写入离场和实际服务分钟；若没有下一次已排期访问，工单会回到挂起等待后续履约。"
          confirmLabel="确认记录离场"
          pending={submitting === "depart"}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void submitDeparture()}
        />
      ) : null}
      {confirmation === "transfer" && visit ? (
        <SlaCommandConfirmation
          title="确认申请转派"
          objectLabel={`${visit.workOrder.reference} · 当前责任 ${workspace?.identity.displayName ?? "工程师"}`}
          expectedVersion={visit.workOrder.stateVersion}
          evidence={transferReason.trim()}
          consequence="这只会形成转派申请，不指定继任者、不结束当前责任，也不暂停 SLA。"
          confirmLabel="确认提交转派申请"
          pending={submitting === "transfer"}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void submitTransferRequest()}
        />
      ) : null}
    </section>
  );
}
