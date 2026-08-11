"use client";

import {
  ArrowRight,
  Check,
  PauseCircle,
  SealWarning,
  SpinnerGap,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { SlaClockPair } from "@/components/sla/sla-clock-pair";
import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  formatServiceRequestDate,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import {
  decideServiceSlaPause,
  endServiceSlaPause,
  readSlaSupervision,
  slaPauseReasonLabels,
} from "@/lib/sla-api";
import type { SlaSupervision } from "@/src/server/sandbox/types";

function riskLabel(item: SlaSupervision["items"][number]) {
  const clocks = [item.sla.response, item.sla.restoration].filter(Boolean);
  if (clocks.some((clock) => clock?.status === "breached")) return "已超时";
  if (clocks.some((clock) => clock?.status === "warning")) return "75% 预警";
  if (clocks.some((clock) => clock?.status === "paused")) return "恢复已暂停";
  if (item.sla.pauses?.some((pause) => pause.status === "pending")) {
    return "待审批";
  }
  return "计时正常";
}

function decisionPause(item: SlaSupervision["items"][number]) {
  return item.sla.pauses?.find((pause) =>
    ["pending", "approved"].includes(pause.status),
  );
}

export function SlaSupervisionWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [supervision, setSupervision] = useState<SlaSupervision>();
  const [selectedRequestId, setSelectedRequestId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [rejectionReason, setRejectionReason] = useState("");
  const [pendingCommand, setPendingCommand] = useState<
    "approve" | "reject" | "end"
  >();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      void readSlaSupervision(controller.signal)
        .then((result) => {
          setSupervision(result);
          setSelectedRequestId((current) =>
            result.items.some((item) => item.request.id === current)
              ? current
              : result.items[0]?.request.id,
          );
          setError(undefined);
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          setError(
            normalizeApiError(
              caught,
              "sla_supervision_failed",
              "暂时无法读取 SLA 监督事实",
            ),
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    });
    return () => controller.abort();
  }, [reloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  const selected = supervision?.items.find(
    (item) => item.request.id === selectedRequestId,
  );
  const pause = selected ? decisionPause(selected) : undefined;

  const requestCommand = (command: "approve" | "reject" | "end") => {
    if (!pause) return;
    const reason = rejectionReason.trim();
    if (command === "reject" && (reason.length < 5 || reason.length > 600)) {
      setError({
        error: "invalid_sla_pause_rejection",
        message: "拒绝暂停时请填写 5–600 个字的可核验理由。",
      });
      return;
    }
    setError(undefined);
    setPendingCommand(command);
  };

  const runCommand = async (command: "approve" | "reject" | "end") => {
    if (!pause) return;
    const reason = rejectionReason.trim();
    const payload = {
      command,
      pauseId: pause.id,
      expectedVersion: pause.stateVersion,
      rejectionReason: command === "reject" ? reason : null,
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      commandKeyRef,
      commandFingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      const result =
        command === "end"
          ? await endServiceSlaPause(sandbox, pause.id, {
              idempotencyKey,
              expectedVersion: pause.stateVersion,
            })
          : await decideServiceSlaPause(sandbox, pause.id, command, {
              idempotencyKey,
              expectedVersion: pause.stateVersion,
              rejectionReason: command === "reject" ? reason : null,
            });
      setSuccess(
        result.replayed
          ? "已返回原命令结果。"
          : command === "approve"
            ? "暂停申请已批准，恢复时钟按证据区间暂停。"
            : command === "reject"
              ? "暂停申请已拒绝，恢复时钟未扣除该区间。"
              : "恢复时钟已从当前时刻恢复计时。",
      );
      setRejectionReason("");
      setPendingCommand(undefined);
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      setReloadKey((current) => current + 1);
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        "sla_pause_command_failed",
        "暂停命令暂时无法提交，请安全重试",
      );
      setError(normalized);
      if (
        normalized.error === "sla_pause_changed" ||
        normalized.error === "identity_changed"
      ) {
        setPendingCommand(undefined);
        setReloadKey((current) => current + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !supervision) {
    return (
      <div className="sla-supervision sla-supervision--loading" role="status">
        <SpinnerGap className="service-request-spinner" aria-hidden />
        正在读取 SLA 监督事实…
      </div>
    );
  }

  if (!supervision) {
    return (
      <div className="sla-supervision sla-supervision--empty">
        <Warning size={36} weight="duotone" aria-hidden />
        <h1>SLA 监督暂时不可用</h1>
        <p role="alert">{error?.message}</p>
        <Button onClick={() => setReloadKey((current) => current + 1)}>
          重试读取
        </Button>
      </div>
    );
  }

  return (
    <div className="sla-supervision">
      <header className="sla-supervision__header">
        <div>
          <div className="sla-supervision__meta">
            <span>WL-SUP02</span>
            <Badge tone="accent">
              {supervision.identity.displayName} / 主管
            </Badge>
          </div>
          <span className="eyebrow">
            服务监督 · 风险、暂停与不可撤销事实同屏
          </span>
          <h1>SLA 风险账本</h1>
          <p>
            以 Asia/Shanghai
            日历查看双时钟；主管只审批有据暂停，不能用服务商内部延误停止计时。
          </p>
        </div>
        <small>更新于 {formatServiceRequestDate(supervision.asOf)}</small>
      </header>

      <dl className="sla-supervision__counts" aria-label="SLA 监督摘要">
        <div>
          <dt>待审批</dt>
          <dd>{supervision.counts.pendingApprovals}</dd>
        </div>
        <div>
          <dt>暂停中</dt>
          <dd>{supervision.counts.activePauses}</dd>
        </div>
        <div>
          <dt>75% 预警</dt>
          <dd>{supervision.counts.warnings}</dd>
        </div>
        <div>
          <dt>不可撤销超时</dt>
          <dd>{supervision.counts.breaches}</dd>
        </div>
      </dl>

      {error ? (
        <p className="sla-command-message is-error" role="alert">
          <Warning size={16} weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}
      {success ? (
        <p className="sla-command-message is-success" role="status">
          {success}
        </p>
      ) : null}

      {supervision.items.length ? (
        <div className="sla-supervision__layout">
          <section className="sla-supervision__queue" aria-label="SLA 风险列表">
            <header>
              <span>风险请求</span>
              <small>{supervision.items.length} 条</small>
            </header>
            <div>
              {supervision.items.map((item) => {
                const currentPause = decisionPause(item);
                return (
                  <button
                    key={item.request.id}
                    type="button"
                    className={
                      item.request.id === selectedRequestId ? "is-selected" : ""
                    }
                    aria-pressed={item.request.id === selectedRequestId}
                    onClick={() => {
                      setSelectedRequestId(item.request.id);
                      setError(undefined);
                      setSuccess(undefined);
                    }}
                  >
                    <span>
                      <strong>{item.request.reference}</strong>
                      <Badge
                        tone={
                          riskLabel(item) === "已超时"
                            ? "danger"
                            : currentPause
                              ? "accent"
                              : "neutral"
                        }
                      >
                        {riskLabel(item)}
                      </Badge>
                    </span>
                    <b>{item.customer.displayName}</b>
                    <small>
                      {item.site.name} · {item.device.serialNumber}
                    </small>
                    <span>
                      <small>当前责任：{item.currentResponsibility}</small>
                      <ArrowRight size={15} aria-hidden />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {selected ? (
            <div className="sla-supervision__detail">
              <header>
                <div>
                  <span className="eyebrow">
                    {selected.customer.displayName} · {selected.site.name}
                  </span>
                  <h2>{selected.request.reference}</h2>
                </div>
                {selected.sla.response?.breach ||
                selected.sla.restoration?.breach ? (
                  <span className="sla-supervision__immutable">
                    <SealWarning size={17} weight="fill" aria-hidden />
                    超时事实不可撤销
                  </span>
                ) : null}
              </header>
              <SlaClockPair
                sla={selected.sla}
                title="当前请求双 SLA"
                eyebrow={`第 ${selected.sla.cycleNumber} 周期 · ${selected.currentResponsibility}`}
              />

              {pause?.status === "pending" ? (
                <section className="sla-approval-panel">
                  <header>
                    <div>
                      <span className="eyebrow">恢复时钟暂停审批</span>
                      <h3>{slaPauseReasonLabels[pause.reasonCode]}</h3>
                    </div>
                    <Badge tone="accent">待审批</Badge>
                  </header>
                  <blockquote>{pause.evidence}</blockquote>
                  <small>
                    {pause.requestedBy.displayName} 申请 ·
                    {formatServiceRequestDate(pause.requestedAt)}
                  </small>
                  <label>
                    拒绝理由
                    <textarea
                      rows={3}
                      value={rejectionReason}
                      onChange={(event) =>
                        setRejectionReason(event.target.value)
                      }
                      placeholder="仅拒绝时必填；说明证据缺口或原因不成立。"
                    />
                  </label>
                  <div>
                    <Button
                      onClick={() => requestCommand("approve")}
                      disabled={submitting}
                      aria-haspopup="dialog"
                    >
                      <Check size={17} aria-hidden /> 批准暂停
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => requestCommand("reject")}
                      disabled={submitting}
                      aria-haspopup="dialog"
                    >
                      <X size={17} aria-hidden /> 拒绝申请
                    </Button>
                  </div>
                </section>
              ) : pause?.status === "approved" ? (
                <section className="sla-approval-panel sla-approval-panel--active">
                  <PauseCircle size={22} weight="duotone" aria-hidden />
                  <div>
                    <strong>恢复时钟正在暂停</strong>
                    <p>现场条件恢复后结束暂停；响应时钟始终继续。</p>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => requestCommand("end")}
                    disabled={submitting}
                    aria-haspopup="dialog"
                  >
                    结束暂停
                  </Button>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="sla-supervision--empty">
          <Check size={32} weight="bold" aria-hidden />
          <h2>当前没有进行中的 SLA 请求</h2>
          <p>新的服务请求、预警或暂停申请会进入这里。</p>
        </div>
      )}
      {selected && pause && pendingCommand ? (
        <SlaCommandConfirmation
          title={
            pendingCommand === "approve"
              ? "批准恢复时钟暂停"
              : pendingCommand === "reject"
                ? "拒绝恢复时钟暂停"
                : "结束恢复时钟暂停"
          }
          objectLabel={selected.request.reference}
          expectedVersion={pause.stateVersion}
          evidence={
            pendingCommand === "reject"
              ? `${slaPauseReasonLabels[pause.reasonCode]}：${rejectionReason.trim()}`
              : `${slaPauseReasonLabels[pause.reasonCode]}：${pause.evidence}`
          }
          consequence={
            pendingCommand === "approve"
              ? "批准后只按证据区间扣除恢复 SLA；响应 SLA 始终继续。若审批前已越过 100%，命令会被拒绝。"
              : pendingCommand === "reject"
                ? "拒绝后该区间不从恢复 SLA 扣除，时钟继续消耗；理由进入审计事实。"
                : "暂停区间在当前时刻结束，恢复 SLA 继续消耗；既有预警和超时事实不会改写。"
          }
          confirmLabel={
            pendingCommand === "approve"
              ? "确认批准暂停"
              : pendingCommand === "reject"
                ? "确认拒绝申请"
                : "确认结束暂停"
          }
          pending={submitting}
          errorMessage={error?.message}
          onClose={() => setPendingCommand(undefined)}
          onConfirm={() => void runCommand(pendingCommand)}
        />
      ) : null}
    </div>
  );
}
