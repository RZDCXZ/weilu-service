"use client";

import {
  CheckCircle,
  ClockCountdown,
  PauseCircle,
  SealWarning,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import {
  formatServiceMinutes,
  formatServiceRequestDate,
} from "@/lib/service-request-api";
import { slaPauseReasonLabels } from "@/lib/sla-api";
import type {
  ServiceRequestDetail,
  ServiceSlaClock,
} from "@/src/server/sandbox/types";

const calendarLabels = {
  "standard-v1": "标准日历 · 周一至周六 09:00–18:00",
  "priority-v1": "优先日历 · 每日 08:00–22:00",
  "safety-24x7-v1": "安全日历 · 7×24 自然分钟",
} as const;

const statusLabels: Record<ServiceSlaClock["status"], string> = {
  on_track: "计时正常",
  warning: "已消耗 75%",
  paused: "恢复时钟已暂停",
  met: "已达标停止",
  breached: "已形成超时事实",
  cancelled: "已取消停止",
};

function fallbackClock(
  sla: ServiceRequestDetail["sla"],
  kind: "response" | "restoration",
): ServiceSlaClock | null {
  const restoration = kind === "restoration";
  const targetMinutes = restoration
    ? sla.restorationTargetMinutes
    : sla.responseTargetMinutes;
  const startedAt = restoration
    ? sla.restorationStartedAt
    : sla.responseStartedAt;
  const dueAt = restoration ? sla.restorationDueAt : sla.responseDueAt;
  const stoppedAt = restoration
    ? sla.restorationStoppedAt
    : sla.responseStoppedAt;
  const result = restoration ? sla.restorationResult : sla.responseResult;
  if (targetMinutes === null || !startedAt || !dueAt) return null;
  return {
    kind,
    targetMinutes,
    startedAt,
    calendarVersion: sla.appliedCalendarVersion,
    elapsedMinutes: 0,
    remainingMinutes: targetMinutes,
    pausedMinutes: 0,
    dueAt,
    status:
      result === "met"
        ? "met"
        : result === "breached"
          ? "breached"
          : result === "cancelled"
            ? "cancelled"
            : "on_track",
    warning: null,
    breach: null,
    result,
    stoppedAt,
    activePause: null,
  };
}

function ClockLedger({
  clock,
  label,
}: {
  clock: ServiceSlaClock;
  label: string;
}) {
  const Icon = clock.kind === "response" ? ClockCountdown : Wrench;
  const progress = Math.min(
    100,
    Math.round((clock.elapsedMinutes / clock.targetMinutes) * 100),
  );
  const awaitingWarningFact = clock.status === "warning" && !clock.warning;
  const awaitingBreachFact = clock.status === "breached" && !clock.breach;
  const statusLabel = awaitingBreachFact
    ? "已达 100% · 待固化"
    : awaitingWarningFact
      ? "已达 75% · 待固化"
      : statusLabels[clock.status];
  return (
    <article className={`sla-ledger sla-ledger--${clock.status}`}>
      <header>
        <div>
          <Icon size={22} weight="duotone" aria-hidden />
          <span>{label}</span>
        </div>
        <strong>{statusLabel}</strong>
      </header>
      <div className="sla-ledger__progress">
        <span style={{ width: `${progress}%` }} />
        <i aria-hidden />
      </div>
      <dl className="sla-ledger__metrics">
        <div>
          <dt>目标</dt>
          <dd>{formatServiceMinutes(clock.targetMinutes)}</dd>
        </div>
        <div>
          <dt>已计</dt>
          <dd>{formatServiceMinutes(clock.elapsedMinutes)}</dd>
        </div>
        <div>
          <dt>剩余</dt>
          <dd>{formatServiceMinutes(clock.remainingMinutes)}</dd>
        </div>
        <div>
          <dt>已暂停</dt>
          <dd>{formatServiceMinutes(clock.pausedMinutes)}</dd>
        </div>
      </dl>
      <dl className="sla-ledger__dates">
        <div>
          <dt>统一起算</dt>
          <dd>{formatServiceRequestDate(clock.startedAt)}</dd>
        </div>
        <div>
          <dt>当前截止</dt>
          <dd>{formatServiceRequestDate(clock.dueAt)}</dd>
        </div>
      </dl>
      {clock.warning || clock.breach ? (
        <div className="sla-ledger__events" aria-label={`${label}阈值事实`}>
          {clock.warning ? (
            <p>
              <Warning size={16} weight="fill" aria-hidden />
              <span>
                <strong>75% 预警</strong>
                {formatServiceRequestDate(clock.warning.occurredAt)} 形成
              </span>
            </p>
          ) : null}
          {clock.breach ? (
            <p>
              <SealWarning size={16} weight="fill" aria-hidden />
              <span>
                <strong>100% 超时 · 不可撤销</strong>
                {formatServiceRequestDate(clock.breach.occurredAt)}{" "}
                形成；后续履约不会删除
              </span>
            </p>
          ) : null}
        </div>
      ) : awaitingBreachFact ? (
        <p className="sla-ledger__quiet">
          <SealWarning size={16} weight="duotone" aria-hidden />
          已达 100% 阈值；后台任务将固化不可撤销超时事实
        </p>
      ) : awaitingWarningFact ? (
        <p className="sla-ledger__quiet">
          <Warning size={16} weight="duotone" aria-hidden />
          已达 75% 阈值；后台任务将固化预警事实
        </p>
      ) : (
        <p className="sla-ledger__quiet">
          <CheckCircle size={16} weight="duotone" aria-hidden />
          尚未形成 75% 预警或 100% 超时事实
        </p>
      )}
    </article>
  );
}

export function SlaClockPair({
  sla,
  title = "响应与恢复时限",
  eyebrow = "双 SLA 时钟 · 同一受理时刻起算",
}: {
  sla: ServiceRequestDetail["sla"];
  title?: string;
  eyebrow?: string;
}) {
  const titleId = useId();
  const response = sla.response ?? fallbackClock(sla, "response");
  const restoration = sla.restoration ?? fallbackClock(sla, "restoration");
  const pauses = sla.pauses ?? [];

  return (
    <section className="sla-clock-pair" aria-labelledby={titleId}>
      <header className="sla-clock-pair__header">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2 id={titleId}>{title}</h2>
        </div>
        <Badge className="sla-clock-pair__calendar">
          {calendarLabels[sla.appliedCalendarVersion]}
        </Badge>
      </header>
      <div className="sla-clock-pair__ledgers">
        {response ? <ClockLedger clock={response} label="首次响应" /> : null}
        {restoration ? (
          <ClockLedger clock={restoration} label="服务恢复" />
        ) : (
          <article className="sla-ledger sla-ledger--not-applicable">
            <header>
              <div>
                <Wrench size={22} weight="duotone" aria-hidden />
                <span>服务恢复</span>
              </div>
              <strong>不适用</strong>
            </header>
            <p>咨询维护只承诺首次响应，不启动恢复计时。</p>
          </article>
        )}
      </div>
      {pauses.length ? (
        <div className="sla-pause-ledger">
          <header>
            <PauseCircle size={19} weight="duotone" aria-hidden />
            <strong>恢复时钟暂停记录</strong>
            <span>响应时钟从不暂停</span>
          </header>
          <ol>
            {pauses.map((pause) => (
              <li key={pause.id}>
                <div>
                  <strong>{slaPauseReasonLabels[pause.reasonCode]}</strong>
                  <Badge
                    tone={
                      pause.status === "approved"
                        ? "accent"
                        : pause.status === "ended"
                          ? "success"
                          : pause.status === "rejected"
                            ? "danger"
                            : "neutral"
                    }
                  >
                    {pause.status === "pending"
                      ? "待主管审批"
                      : pause.status === "approved"
                        ? "暂停中"
                        : pause.status === "ended"
                          ? "已恢复计时"
                          : "已拒绝"}
                  </Badge>
                </div>
                <p>{pause.evidence}</p>
                <small>
                  {formatServiceRequestDate(pause.startsAt)} 起 · 申请人
                  {pause.requestedBy.displayName}
                  {pause.endedAt
                    ? ` · ${formatServiceRequestDate(pause.endedAt)} 恢复`
                    : ""}
                  {pause.rejectionReason
                    ? ` · 拒绝理由：${pause.rejectionReason}`
                    : ""}
                </small>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <details className="sla-policy-note">
        <summary>查看 SLA 口径</summary>
        <p>
          所有时间事实以 UTC 保存，按 Asia/Shanghai
          展示与计算。只有客户无法进入现场、客户主动改期、等待客户付费维修决定、外部供电故障可申请暂停恢复时钟，且必须由主管审批；响应时钟从不暂停。
        </p>
      </details>
    </section>
  );
}
